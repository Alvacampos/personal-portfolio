// Dedicated UBP degree-sync Worker (wrangler.ubp-sync.jsonc).
//
// Why a separate Worker (docs/degree-section-investigation.md §14.2 S1): it holds the
// student's institutional ADFS password. The public site Worker bundles the full npm tree
// (React, react-router, … — Dependabot auto-merges patch/minor bumps); keeping the secret
// out of that isolate means a compromised dependency can't read it. This Worker imports
// only app/utils/ubp/* (Web APIs, zero npm deps — enforced by ESLint).
//
// No public surface: `workers_dev` / `preview_urls` are off and `fetch` always 404s, so a
// sync can only start from the Cron Trigger.

import { runDegreeSync, type SyncEnv } from '../app/utils/ubp/sync';

export default {
  async fetch() {
    return new Response('Not found', { status: 404 });
  },
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runDegreeSync(env));
  },
} satisfies ExportedHandler<SyncEnv>;
