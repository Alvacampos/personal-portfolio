// Augment the wrangler-generated Env with secret-only bindings.
// `worker-configuration.d.ts` is auto-generated from wrangler.jsonc,
// which doesn't declare secrets (they're set via `wrangler secret
// put`). Declaring them here keeps the route action typed without
// committing the secret values themselves.
declare global {
  interface Env {
    RESEND_API_KEY: string;
    // Optional on purpose: it is only required once TURNSTILE_SITE_KEY
    // (a wrangler.jsonc var) is non-empty. See app/utils/turnstile.ts.
    TURNSTILE_SECRET_KEY?: string;
    // Service binding to the UBP degree Worker (wrangler.jsonc `services`). Also emitted by
    // `npm run cf-typegen`; declared here with the same type so the two merge and a stale
    // generated file still typechecks.
    UBP_SYNC: Fetcher;
  }
}

export {};
