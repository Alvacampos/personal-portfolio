import type { LoaderFunctionArgs } from 'react-router';

import { parseDegreeProgress } from '~/data/degree-progress-schema';
import type { DegreeSyncState, LiveView } from '~/utils/degree';
import { getCloudflare } from '~/utils/load-context';
import { isOverLimit } from '~/utils/rate-limit';

// GET /degree/live — resource route the /degree page calls from the browser after hydration
// (§18 F2). Keeping the live read out of the document means the HTML completes in ~50 ms and
// crawlers / link previews (no JS) never trigger a UBP read. UBP load is still capped by the
// UBP Worker's Durable Object (≥ 10 s between reads, backoff on failures).

/** Hard ceiling for one live read (a re-login is ~5 s); past it, the client keeps the copy. */
const LIVE_TIMEOUT_MS = 12_000;
/** Per hashed IP. The page refreshes every 60 s while visible (+ on tab focus) → ~60–90/h. */
const LIVE_RATE_LIMIT_PER_HOUR = 240;
const HEADERS = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' };
const STATES: DegreeSyncState[] = ['live', 'error', 'unrecognized', 'blocked', 'disabled'];

/** Ask the UBP Worker (service binding → Durable Object → UBP). Never throws. */
async function fetchLive(ubp: Fetcher | undefined): Promise<LiveView> {
  if (!ubp) return { sync: 'disabled', progress: null, fetchedAt: null };
  try {
    const res = await ubp.fetch('https://ubp-sync.internal/live', {
      signal: AbortSignal.timeout(LIVE_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { status?: string; progress?: unknown; fetchedAt?: string };
    return {
      sync: STATES.includes(body.status as DegreeSyncState)
        ? (body.status as DegreeSyncState)
        : 'error',
      progress: parseDegreeProgress(body.progress ?? null),
      fetchedAt: body.fetchedAt ?? null,
    };
  } catch (err) {
    console.error(`degree: live read failed — ${(err as Error).message}`);
    return { sync: 'error', progress: null, fetchedAt: null };
  }
}

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env, ctx } = getCloudflare(context);
  const ip = request.headers.get('CF-Connecting-IP') ?? 'local-dev';
  if (
    await isOverLimit({
      kv: env.RATELIMIT_KV,
      ctx,
      purpose: 'degree-live',
      ip,
      limit: LIVE_RATE_LIMIT_PER_HOUR,
    })
  ) {
    return Response.json({ sync: 'error', progress: null, fetchedAt: null } satisfies LiveView, {
      status: 429,
      headers: { ...HEADERS, 'Retry-After': '3600' },
    });
  }
  return Response.json(await fetchLive(env.UBP_SYNC), { headers: HEADERS });
}
