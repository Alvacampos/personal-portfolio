// One-shot UBP sync: login → fetch → transform → sign out. Used by the local CLI
// (scripts/ubp/sync.mjs). Production reads live on render via live.ts in the sync Worker's
// Durable Object (§17). Keep app/utils/ubp/* free of npm imports — ESLint enforces it.

import { createUbpClient, type RawExam } from './client.ts';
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
