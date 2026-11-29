// Unattended ADFS login for the UBP portal: drives fs.ubp.edu.ar's forms-auth page the
// way a browser does. The miUBP ADFS client rejects the OAuth `password` grant (MSIS9622),
// so this is the only credential path that works (verified live 2026-11-28).
//
//   GET  /adfs/oauth2/authorize?response_type=id_token…  → HTML login form
//   POST form action { UserName, Password, AuthMethod }   → 302 + MSISAuth cookies
//   follow 302s (with cookies)                            → redirect_uri#id_token=…
//
// Only `fetch` + Web APIs: runs in Cloudflare Workers and in Node ≥ 22.

export const ADFS_ORIGIN = 'https://fs.ubp.edu.ar';
export const ADFS_CLIENT_ID = '45ccd0c0-2a68-4a78-9082-573c2621242f';
const REDIRECT_URI = 'https://miubp3.ubp.edu.ar/auth/complete';
const MAX_HOPS = 8;

export class AdfsError extends Error {
  /**
   * `credentials` — the password was submitted and did NOT yield a token (wrong password,
   * expired-password / change-password page, MFA, consent error…). Every such outcome may
   * count toward AD lockout, so callers must stop retrying automatically.
   * `uncertain` — a network error / timeout AFTER the password was sent: ADFS may or may not
   * have counted it as a failed attempt, so callers pause too (shorter than `credentials`).
   * `flow` — failed before the password was sent (no form, network). Safe to retry later.
   */
  readonly kind: 'credentials' | 'uncertain' | 'flow';

  constructor(kind: 'credentials' | 'uncertain' | 'flow', message: string) {
    super(`adfs: ${message}`);
    this.kind = kind;
  }
}

const decodeHtml = (s: string) =>
  s.replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));

/** Returns the ADFS id_token (JWT, ~1 h) that `/api/auth/complete` exchanges for a session. */
export async function adfsLogin(
  user: string,
  password: string,
  userAgent: string
): Promise<string> {
  const jar = new Map<string, string>();
  const go = async (url: URL, init: RequestInit = {}) => {
    const res = await fetch(url, {
      ...init,
      redirect: 'manual',
      headers: {
        'User-Agent': userAgent,
        Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
        ...(init.headers as Record<string, string> | undefined),
      },
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      jar.set(pair.slice(0, i).trim(), pair.slice(i + 1));
    }
    return res;
  };

  const authorize = new URL('/adfs/oauth2/authorize', ADFS_ORIGIN);
  authorize.search = new URLSearchParams({
    response_type: 'id_token',
    client_id: ADFS_CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    nonce: crypto.randomUUID(),
    state: crypto.randomUUID(),
    'client-request-id': crypto.randomUUID(),
  }).toString();

  const page = await go(authorize);
  const html = await page.text();
  const action = /<form[^>]*id="loginForm"[^>]*action="([^"]+)"/i.exec(html)?.[1];
  if (!action) throw new AdfsError('flow', `no login form (HTTP ${page.status})`);
  const formAction = action; // narrowed copy for the nested submit function

  // From here on the password has been submitted: any non-token outcome is `credentials`, and
  // a transport failure is `uncertain` (§18 F1) — never a silently retryable plain Error.
  try {
    return await submitAndFollow();
  } catch (err) {
    if (err instanceof AdfsError) throw err;
    throw new AdfsError('uncertain', `network error after login: ${(err as Error).message}`);
  }

  async function submitAndFollow(): Promise<string> {
    let res = await go(new URL(decodeHtml(formAction), ADFS_ORIGIN), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        UserName: user,
        Password: password,
        AuthMethod: 'FormsAuthentication',
      }).toString(),
    });

    for (let hop = 0; hop < MAX_HOPS; hop += 1) {
      const location = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && location) {
        const next = new URL(location, ADFS_ORIGIN);
        if (next.href.startsWith(REDIRECT_URI)) {
          const params = new URLSearchParams(next.hash.slice(1) || next.search.slice(1));
          const token = params.get('id_token');
          if (token) return token;
          throw new AdfsError(
            'credentials',
            `redirect without id_token (${params.get('error') ?? '?'})`
          );
        }
        res = await go(next);
        continue;
      }
      const body = await res.text();
      const error = /id="errorText"[^>]*>([^<]+)</i.exec(body)?.[1]?.trim();
      if (error) throw new AdfsError('credentials', decodeHtml(error));
      if (/name="(VerificationCode|otp|Mfa)/i.test(body)) {
        throw new AdfsError('credentials', 'MFA challenge — unattended login impossible');
      }
      // e.g. the expired-password / change-password page (portal flow `isExpiredPwd`).
      throw new AdfsError('credentials', `no token after login (HTTP ${res.status})`);
    }
    throw new AdfsError('credentials', 'too many redirects after login');
  }
}
