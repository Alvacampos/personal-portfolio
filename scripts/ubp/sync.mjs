#!/usr/bin/env node
// Local live sync — same code path as the Worker's Cron Trigger (app/utils/ubp/sync.ts).
//
//   npm run ubp:sync                    # → .ubp-cache/degree-progress.json (gitignored)
//   npm run ubp:sync -- --out <path>    # write elsewhere
//   npm run ubp:sync -- --raw           # also dump raw responses → .ubp-cache/raw-sync.json
//
// Credentials: UBP_USER (full UPN) + UBP_PASSWORD in .env.ubp (gitignored). In production the
// same two values are Worker secrets — see docs/degree-section-investigation.md §7.

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { fetchDegreeProgress } from '../../app/utils/ubp/sync.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const CACHE = resolve(ROOT, '.ubp-cache');
const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const OUT = resolve(ROOT, outIdx >= 0 ? args[outIdx + 1] : '.ubp-cache/degree-progress.json');

try {
  process.loadEnvFile(resolve(ROOT, '.env.ubp'));
} catch {
  // fall back to the ambient environment
}
const user = process.env.UBP_USER?.trim();
const password = process.env.UBP_PASSWORD;
if (!user || !password) {
  console.error('✗ set UBP_USER and UBP_PASSWORD in .env.ubp');
  process.exit(1);
}

try {
  await mkdir(CACHE, { recursive: true });
  const data = await fetchDegreeProgress(
    { user, password },
    {
      onRaw: args.includes('--raw')
        ? (raw) => writeFile(resolve(CACHE, 'raw-sync.json'), JSON.stringify(raw, null, 2))
        : undefined,
    }
  );
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, `${JSON.stringify(data, null, 2)}\n`);
  const s = data.summary;
  console.info(
    `✓ ${OUT.replace(`${ROOT}/`, '')}: ${s.approved}/${s.total} approved · ${s.regular} regular · ` +
      `${s.regularityPending} reg. pending · ${s.blocked} blocked · avg ${s.average ?? '—'}`
  );
} catch (err) {
  console.error(`✗ ${err.message}`);
  process.exit(1);
}
