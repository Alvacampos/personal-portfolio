// Dedicated UBP degree Worker (wrangler.ubp-sync.jsonc) — live-on-render edition (§17).
//
// The site Worker calls this one through a private service binding (`UBP_SYNC`) on every
// /degree render. All requests go to ONE Durable Object, which holds the UBP session in its
// private storage (never KV, never the site Worker, never the browser), reuses it like a
// browser does, re-logs-in only when UBP expires it, and coalesces concurrent views.
//
// Why a separate Worker (§14.2 S1): it holds the institutional ADFS password; the site Worker
// bundles the auto-merged npm tree. This Worker imports only app/utils/ubp/* (zero npm deps,
// ESLint-enforced) plus the runtime's `cloudflare:workers`.
//
// No public surface: `workers_dev` / `preview_urls` are off and there are no routes, so `fetch`
// is reachable only through the service binding.

import { DurableObject } from 'cloudflare:workers';

import { LiveDegreeSource, type LiveResult } from '../app/utils/ubp/live';

type SyncEnv = {
  DEGREE_KV: KVNamespace;
  DEGREE_LIVE: DurableObjectNamespace<DegreeLive>;
  UBP_USER?: string;
  UBP_PASSWORD?: string;
};

export class DegreeLive extends DurableObject<SyncEnv> {
  private readonly source: LiveDegreeSource;

  constructor(ctx: DurableObjectState, env: SyncEnv) {
    super(ctx, env);
    this.source = new LiveDegreeSource({
      storage: ctx.storage,
      kv: env.DEGREE_KV,
      credentials: { user: env.UBP_USER?.trim(), password: env.UBP_PASSWORD },
    });
  }

  read(): Promise<LiveResult> {
    return this.source.get();
  }
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/live')
      return new Response('Not found', { status: 404 });
    // A single named instance = a single session + natural request coalescing.
    const stub = env.DEGREE_LIVE.get(env.DEGREE_LIVE.idFromName('degree'));
    return Response.json(await stub.read(), { headers: { 'Cache-Control': 'no-store' } });
  },
} satisfies ExportedHandler<SyncEnv>;
