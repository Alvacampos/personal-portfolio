// Orchestrates one UBP sync: login → fetch → transform → sanity-check → sign out.
//
// Runs ONLY in the dedicated sync Worker (workers/ubp-sync.ts, its own wrangler config and
// Cron Trigger) and the local CLI (scripts/ubp/sync.mjs). The public site Worker never
// imports this file and never holds the UBP credentials (docs/degree-section-investigation.md
// §14.2 S1). Keep app/utils/ubp/* free of npm imports — ESLint enforces it.

import { AdfsError } from './adfs.ts';
import { createUbpClient, type RawExam } from './client.ts';
import { DEGREE_KV_KEY } from './store.ts';
import { type DegreeProgress, transform } from './transform.ts';

export type UbpCredentials = { user: string; password: string };

/** Optional calls fail soft: a partial-but-correct snapshot beats no snapshot. */
async function optional<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (err) {
    console.warn(`ubp: ${label} skipped — ${(err as Error).message}`);
    return undefined;
  }
}

export async function fetchDegreeProgress(
  { user, password }: UbpCredentials,
  { onRaw }: { onRaw?: (raw: unknown) => void | Promise<void> } = {}
): Promise<DegreeProgress> {
  const ubp = createUbpClient();
  await ubp.login(user, password);
  try {
    // Ids are encrypted per session — always resolve them inside this session.
    const careers = await ubp.careers();
    const career = careers?.[0];
    if (!career?.id) throw new Error('ubp: careers list is empty');

    const [careerInfo, subjects, curriculum, activities] = await Promise.all([
      optional('career/info', () => ubp.careerInfo(career.id)),
      ubp.subjects(career.id),
      optional('career/curriculum', () => ubp.curriculum(career.id)),
      optional('acadactivities/list', () => ubp.activities()),
    ]);

    // Exams only exist for subjects that were taken (approved / regular / pending).
    const examsByCode: Record<string, RawExam[]> = {};
    for (const s of subjects.filter((x) => ['A', 'R', 'RP'].includes(x.status))) {
      const rows = await optional(`career/exams ${s.subjectCode}`, () => ubp.exams(s.encryptedId));
      if (rows) examsByCode[s.subjectCode] = rows;
    }

    const raw = { careerInfo: careerInfo ?? career, subjects, curriculum, examsByCode, activities };
    await onRaw?.(raw);
    return transform(raw, { syncedAt: new Date().toISOString() });
  } finally {
    await optional('signout', () => ubp.signOut());
  }
}

/**
 * S4: refuse to overwrite a good snapshot with a well-formed but wrong one — e.g. UBP renamed
 * a status code (→ `unknown`) or returned an empty plan. The previous KV value stays, and the
 * page's staleness hint surfaces the broken sync. Returns the reason, or null when plausible.
 */
export function implausibleReason(data: DegreeProgress): string | null {
  if (data.summary.total === 0) return 'no subjects';
  if (data.summary.unknown > 0) return `${data.summary.unknown} subjects with an unknown status`;
  if (data.years.length === 0) return 'no years';
  return null;
}

// ── Cron entrypoint ──────────────────────────────────────────────────────────

/** Set when a login attempt fails after the password was sent; pauses the cron (lockout). */
export const AUTH_BLOCK_KV_KEY = 'ubp:auth-blocked';
const AUTH_BLOCK_TTL_SECONDS = 24 * 60 * 60;

export type SyncEnv = { DEGREE_KV: KVNamespace; UBP_USER?: string; UBP_PASSWORD?: string };

/** Never throws: every outcome is logged, the previous snapshot survives any failure. */
export async function runDegreeSync(env: SyncEnv): Promise<void> {
  if (!env.UBP_USER || !env.UBP_PASSWORD) {
    console.info('ubp: UBP_USER / UBP_PASSWORD not set — degree sync disabled');
    return;
  }
  const blocked = await env.DEGREE_KV.get(AUTH_BLOCK_KV_KEY);
  if (blocked) {
    console.warn(
      `ubp: sync paused since ${blocked} — login failed after sending the password. ` +
        `Check the account, update the secret, then delete KV key ${AUTH_BLOCK_KV_KEY}.`
    );
    return;
  }
  try {
    const data = await fetchDegreeProgress({ user: env.UBP_USER, password: env.UBP_PASSWORD });
    const reason = implausibleReason(data);
    if (reason) {
      console.error(`ubp: snapshot rejected (${reason}) — keeping the previous one`);
      return;
    }
    await env.DEGREE_KV.put(DEGREE_KV_KEY, JSON.stringify(data));
    const s = data.summary;
    console.info(`ubp: synced — ${s.approved}/${s.total} approved, ${s.regular} regular`);
  } catch (err) {
    if (err instanceof AdfsError && err.kind === 'credentials') {
      await env.DEGREE_KV.put(AUTH_BLOCK_KV_KEY, new Date().toISOString(), {
        expirationTtl: AUTH_BLOCK_TTL_SECONDS,
      });
    }
    console.error(`ubp: sync failed — ${(err as Error).message}`);
  }
}
