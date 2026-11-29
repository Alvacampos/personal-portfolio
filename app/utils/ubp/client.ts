// Minimal client for the UBP student-portal API (services.ubp.edu.ar), mirroring what the
// miUBP Angular app sends. Verified live 2026-11-28 — see docs/degree-section-investigation.md.
//
// Auth model, three layers, all required:
//   1. ADFS id_token (adfs.ts) → PUT /api/auth/complete → authUser { sessionKey, … }
//   2. The IIS/ASP.NET session cookie `miUBP` (HttpOnly) set on the API responses. The server
//      keys its session state on it; without it every call is "No se encontró una sesión
//      activa". (Chrome strips cookies from HAR exports, which hid this during the probe.)
//   3. X-Integrity-* headers: HMAC-SHA256(`METHOD|pathname+search|ts|nonce`, sessionKey).
//
// SERVER-ONLY: callers hold the student's credentials. Never import from client code.

import { adfsLogin } from './adfs.ts';

export const API_BASE = 'https://services.ubp.edu.ar';
const PORTAL_ORIGIN = 'https://miubp3.ubp.edu.ar';
// The session is bound to the UA sent at `complete` — keep it constant for the whole run.
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

const encoder = new TextEncoder();
const toHex = (buf: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Mirrors the portal's `buildHeaders(url, method)`. `nonce`/`now` injectable for tests. */
export async function signRequest(
  method: string,
  url: string,
  sessionKey: string,
  { now = Date.now(), nonce = toHex(crypto.getRandomValues(new Uint8Array(16))) } = {}
): Promise<Record<string, string>> {
  const { pathname, search } = new URL(url);
  const timestamp = String(now);
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(sessionKey),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const message = `${method.toUpperCase()}|${pathname}${search}|${timestamp}|${nonce}`;
  const signature = toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
  return {
    'X-Integrity-Nonce': nonce,
    'X-Integrity-Signature': signature,
    'X-Integrity-Timestamp': timestamp,
  };
}

export class UbpError extends Error {
  readonly step: string;
  readonly status: number;

  constructor(step: string, status: number, detail: string) {
    super(`${step} failed: HTTP ${status}${detail ? ` — ${detail}` : ''}`);
    this.step = step;
    this.status = status;
  }
}

/** UBP wraps errors as `{ Message: '{"text": "…"}' }`. */
function messageText(json: unknown): string {
  const raw = (json as { Message?: unknown } | null)?.Message;
  if (typeof raw !== 'string') return '';
  try {
    return String((JSON.parse(raw) as { text?: unknown }).text ?? raw).slice(0, 200);
  } catch {
    return raw.slice(0, 200);
  }
}

/**
 * A resumable portal session: what the browser keeps between reloads (the signing key in
 * localStorage + the HttpOnly `miUBP` cookie). SECRET — equivalent to being logged in as the
 * student. Only ever persisted in the sync Worker's Durable Object storage.
 */
export type UbpSession = {
  sessionKey: string;
  cookies: Record<string, string>;
  createdAt: number;
};

/**
 * The portal answers a dead/unknown session with 401/403 ("No se encontró una sesión activa"),
 * and a missing/rotated `miUBP` cookie with 400 "No se pudo determinar el origen de la
 * ejecución de la aplicación" (run 6). Both mean: log in again (§18 F3).
 */
export const isSessionExpired = (err: unknown) =>
  err instanceof UbpError &&
  (err.status === 401 ||
    err.status === 403 ||
    (err.status === 400 && /origen de la ejecuci/i.test(err.message)));

export function createUbpClient(resume?: UbpSession) {
  let sessionKey: string | null = resume?.sessionKey ?? null;
  let bearer: string | null = null;
  const cookies = new Map<string, string>(Object.entries(resume?.cookies ?? {}));
  let createdAt = resume?.createdAt ?? 0;

  async function request<T>(
    step: string,
    method: string,
    path: string,
    body?: unknown
  ): Promise<T> {
    const url = `${API_BASE}${path}`;
    const headers: Record<string, string> = {
      Accept: 'application/json, text/plain, */*',
      Origin: PORTAL_ORIGIN,
      Referer: `${PORTAL_ORIGIN}/`,
      'User-Agent': USER_AGENT,
      // Added by the portal's global HttpInterceptor; without them → "La solicitud no ha sido recibida".
      applicationId: 'miUBP',
      technologyId: 'ANGULAR',
      locale: 'es-AR',
      'Accept-Language': 'es-AR,es',
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (bearer && !sessionKey) headers.Authorization = `Bearer ${bearer}`;
    if (sessionKey) Object.assign(headers, await signRequest(method, url, sessionKey));
    if (cookies.size) headers.Cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');

    const res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1));
    }
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      // non-JSON body (e.g. IIS error page)
    }
    if (!res.ok) throw new UbpError(step, res.status, messageText(json));
    return (json && typeof json === 'object' && 'Data' in json ? json.Data : json) as T;
  }

  const post = <T>(step: string, path: string, body?: unknown) =>
    request<T>(step, 'POST', path, body);

  return {
    /** ADFS forms login → id_token → complete → sessionKey (+ session cookie via the jar). */
    async login(user: string, password: string) {
      bearer = await adfsLogin(user, password, USER_AGENT);
      const authUser = await request<{ sessionKey?: string }>(
        'complete',
        'PUT',
        '/api/auth/complete?no-loader=1',
        { tokenId: bearer, UPN: user, browser: USER_AGENT }
      );
      if (!authUser?.sessionKey) throw new UbpError('complete', 200, 'response has no sessionKey');
      sessionKey = authUser.sessionKey;
      createdAt = Date.now();
    },
    /** Snapshot of the live session so it can be resumed on the next request (no re-login). */
    exportSession(): UbpSession | null {
      return sessionKey ? { sessionKey, cookies: Object.fromEntries(cookies), createdAt } : null;
    },
    async signOut() {
      if (!sessionKey) return;
      await request('signout', 'DELETE', '/api/auth/signout?no-loader=1');
      sessionKey = null;
    },
    careers: () => post<RawCareer[]>('careers', '/api/career/careers?no-loader=1', {}),
    careerInfo: (id: string) => post<RawCareer>('career/info', '/api/career/info', { id }),
    subjects: (id: string) => post<RawSubject[]>('career/subjects', '/api/career/subjects', { id }),
    curriculum: (id: string) =>
      post<RawCurriculum>('career/curriculum', '/api/career/curriculum', { id }),
    /** `id` is the subject's `encryptedId` (per-session). */
    exams: (id: string) => post<RawExam[]>('career/exams', '/api/career/exams', { id }),
    /** The portal's resolver calls `list()` with no body. */
    activities: () => post<RawActivityGroup[]>('acadactivities/list', '/api/acadactivities/list'),
  };
}

export type UbpClient = ReturnType<typeof createUbpClient>;

// ── Raw response shapes (only the fields transform.ts reads; all verified live) ──

export type RawCareer = { id: string; careerName: string; careerCode: string };

export type RawSubject = {
  subjectCode: string;
  subjectName: string;
  semester: string; // "1" | "2" | "3"
  status: string; // A | R | RP | NPC
  statusText: string;
  duration: string; // "Semestral"
  rowNumber?: number;
  /** Course term, e.g. "202602". Echoes the current term for not-started subjects. */
  coursePeriod?: string | null;
  encryptedId: string;
};

export type RawCurriculum = {
  averageWithoutDeferrals: number | null;
  averageWithDeferrals: number | null;
  /** Entry term, e.g. "01/2026". */
  entryPeriod?: string | null;
};

export type RawExam = { date: string; grade: string; gradeText: string; approved: boolean };

export type RawActivityGroup = {
  code: string;
  subgroups?: {
    title: string; // "AA - (02/2026 A) - LIC.EN IA  - 2025 (D)"
    resources?: {
      name: string;
      startDate?: string | null;
      endDate?: string | null;
      detail?: { description: string | null; style: string | null }[];
    }[];
  }[];
};
