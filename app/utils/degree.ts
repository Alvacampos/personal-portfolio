import type {
  DegreeEvaluation,
  DegreeProgressData,
  DegreeResultStatus,
  DegreeSubject,
  DegreeSubjectStatus,
} from '~/data/degree-progress-schema';

// Pure view-model derivations for the /degree route. Everything the UI "computes" lives here
// so it's unit-testable and identical on server + client (no Date.now() — `now` is passed in).

export type DegreeSemester = DegreeProgressData['years'][number]['semesters'][number];

/**
 * Where the shown data came from (§17): `syncing` = painted from the last copy while the live
 * read is in flight; `live` = straight from UBP; `error` / `blocked` / `disabled` = the live
 * read failed, login is paused after a failure, or the Worker isn't configured — showing the
 * last copy.
 */
export type DegreeSyncState =
  'syncing' | 'live' | 'error' | 'unrecognized' | 'blocked' | 'disabled';

/** What `/degree/live` returns (§18 F2): the live read, or the last copy + why it isn't live. */
export type LiveView = {
  sync: DegreeSyncState;
  progress: DegreeProgressData | null;
  fetchedAt: string | null;
  /** Client clock when this view arrived — anchors the relative "checked … ago" (render stays pure). */
  receivedAt?: number;
};

export const allSubjects = (p: DegreeProgressData): DegreeSubject[] =>
  p.years.flatMap((y) => y.semesters.flatMap((s) => s.subjects));

const IN_FLIGHT: ReadonlySet<DegreeSubjectStatus> = new Set(['regular', 'regularityPending']);

/**
 * The year being studied: the first year that still has a subject in flight or not yet
 * started. `null` once everything is approved.
 */
export function currentYear(p: DegreeProgressData): number | null {
  const pending = (y: DegreeProgressData['years'][number]) =>
    y.semesters.some((s) => s.subjects.some((x) => x.status !== 'approved'));
  const inFlight = p.years.find((y) =>
    y.semesters.some((s) => s.subjects.some((x) => IN_FLIGHT.has(x.status)))
  );
  return (inFlight ?? p.years.find(pending))?.year ?? null;
}

export function nextUp(p: DegreeProgressData) {
  const subjects = allSubjects(p);
  return {
    finals: subjects.filter((s) => s.status === 'regular'),
    inReview: subjects.filter((s) => s.status === 'regularityPending'),
  };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function semesterStats(semester: DegreeSemester) {
  const grades = semester.subjects
    .map((s) => s.finalGrade?.grade)
    .filter((g): g is number => typeof g === 'number');
  return {
    total: semester.subjects.length,
    approved: semester.subjects.filter((s) => s.status === 'approved').length,
    allApproved: semester.subjects.every((s) => s.status === 'approved'),
    allBlocked: semester.subjects.every((s) => s.status === 'blocked'),
    average: grades.length ? round1(grades.reduce((a, b) => a + b, 0) / grades.length) : null,
  };
}

/**
 * Collapse only fully-passed semesters (one ✓ line). Not-started semesters stay open: their
 * year is already collapsed, so expanding the year should show the subjects in one click.
 */
export const isSemesterOpenByDefault = (semester: DegreeSemester) =>
  !semesterStats(semester).allApproved;

/** "02/2026" → sortable 202602. */
const periodKey = (period: string) => {
  const [term, year] = period.split('/').map(Number);
  return year * 100 + term;
};

export type ActivityRow = { subject: DegreeSubject; evaluation: DegreeEvaluation };

/**
 * Evaluations of the most recent course period present in the snapshot (UBP keeps older
 * ones around). Derived from the data, not the wall clock, so it never goes blank between terms.
 */
export function currentActivities(p: DegreeProgressData): {
  period: string | null;
  rows: ActivityRow[];
} {
  const rows = allSubjects(p).flatMap((subject) =>
    subject.evaluations.map((evaluation) => ({ subject, evaluation }))
  );
  const periods = rows.map((r) => r.evaluation.period).filter((x): x is string => !!x);
  if (periods.length === 0) return { period: null, rows };
  const period = periods.reduce((a, b) => (periodKey(b) > periodKey(a) ? b : a));
  return { period, rows: rows.filter((r) => r.evaluation.period === period) };
}

/** "02/2026" → { term: 2, year: 2026 } */
export function parsePeriod(period: string) {
  const [term, year] = period.split('/').map(Number);
  return { term, year };
}

/** Stable DOM id so "Next up" links can deep-link into the tree. */
export const subjectAnchor = (code: string) => `subject-${code.toLowerCase()}`;

/** react-intl ids for each subject / evaluation status. */
export const SUBJECT_STATUS_MESSAGE: Record<DegreeSubjectStatus, string> = {
  approved: 'DEGREE_STATUS_APPROVED',
  regular: 'DEGREE_STATUS_REGULAR',
  regularityPending: 'DEGREE_STATUS_REGULARITY_PENDING',
  blocked: 'DEGREE_STATUS_BLOCKED',
  unknown: 'DEGREE_STATUS_UNKNOWN',
};

export const RESULT_STATUS_MESSAGE: Record<DegreeResultStatus, string> = {
  approved: 'DEGREE_RESULT_APPROVED',
  failed: 'DEGREE_RESULT_FAILED',
  pendingReview: 'DEGREE_RESULT_PENDING_REVIEW',
  pending: 'DEGREE_RESULT_PENDING',
  unknown: 'DEGREE_RESULT_UNKNOWN',
};

/** Display order for legends / counts. */
export const STATUS_ORDER: DegreeSubjectStatus[] = [
  'approved',
  'regular',
  'regularityPending',
  'blocked',
];

// ── Terms (§16 C1 / B4) ─────────────────────────────────────────────────────

/** Argentine academic terms: 01 = March–July, 02 = August–December (0-based months). */
const TERM_MONTHS: Record<number, [number, number]> = { 1: [2, 6], 2: [7, 11] };

/** "02/2026" → { year: 2026, fromMonth: 7, toMonth: 11 } (0-based), or null. */
export function termRange(period: string | null | undefined) {
  if (!period) return null;
  const { term, year } = parsePeriod(period);
  const months = TERM_MONTHS[term];
  return months && Number.isFinite(year)
    ? { year, fromMonth: months[0], toMonth: months[1] }
    : null;
}

/** Term N semesters after `entry` ("01/2026" + 2 → "01/2027"), assuming one semester per term. */
export function addTerms(entry: string, n: number): string {
  const { term, year } = parsePeriod(entry);
  const index = year * 2 + (term - 1) + n;
  return `${String((index % 2) + 1).padStart(2, '0')}/${Math.floor(index / 2)}`;
}

/** The term a semester was taken, or — if not started — its planned term from the entry term. */
export function semesterTerm(
  progress: DegreeProgressData,
  semester: DegreeSemester
): { period: string; planned: boolean } | null {
  if (semester.period) return { period: semester.period, planned: false };
  if (!progress.plan.entryPeriod) return null;
  return { period: addTerms(progress.plan.entryPeriod, semester.semester - 1), planned: true };
}

/** Planned completion = end of the last semester's (actual or planned) term. */
export function plannedCompletion(progress: DegreeProgressData) {
  const last = progress.years.at(-1)?.semesters.at(-1);
  const term = last ? semesterTerm(progress, last) : null;
  const range = term ? termRange(term.period) : null;
  return range ? { year: range.year, month: range.toMonth } : null;
}

// ── Evaluations (§16 A2 / A3 / A5) ──────────────────────────────────────────

/** "Ev. Parcial N° 1" → { id: 'DEGREE_EVAL_PARTIAL', number: 1 }; anything else → raw name. */
export function evaluationLabel(name: string): { id: string; number: number } | null {
  const m = /parcial\D*(\d+)/i.exec(name);
  return m ? { id: 'DEGREE_EVAL_PARTIAL', number: Number(m[1]) } : null;
}

/** Most actionable first: ungraded → subject still needs its final → already passed. */
export function activityUrgency({ subject, evaluation }: ActivityRow): number {
  if (evaluation.result.status === 'pendingReview' || evaluation.result.status === 'pending')
    return 0;
  if (subject.status !== 'approved') return 1;
  return 2;
}

export function sortActivities(rows: ActivityRow[]): ActivityRow[] {
  return rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => activityUrgency(a.row) - activityUrgency(b.row) || a.i - b.i)
    .map(({ row }) => row);
}

export function activitiesDigest(rows: ActivityRow[]) {
  const scores = rows
    .filter((r) => r.evaluation.result.status === 'approved' && r.evaluation.result.score !== null)
    .map((r) => r.evaluation.result.score as number);
  return {
    awaiting: rows.filter((r) => activityUrgency(r) === 0).length,
    graded: rows.filter((r) => r.evaluation.result.status !== 'pending' && activityUrgency(r) !== 0)
      .length,
    average: scores.length ? round1(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
  };
}

// ── "New since your last visit" (§18) ───────────────────────────────────────

/** Per-subject fingerprint of what a visitor would notice changing. */
export function subjectSignatures(progress: DegreeProgressData): Record<string, string> {
  return Object.fromEntries(
    allSubjects(progress).map((s) => [
      s.code,
      [
        s.status,
        s.finalGrade?.grade ?? '',
        ...s.evaluations.map((e) => `${e.name}:${e.result.status}:${e.result.score ?? ''}`),
      ].join('|'),
    ])
  );
}

/** Codes whose signature differs from what this browser saw last time. Empty on a first visit. */
export function changedSince(
  previous: Record<string, string> | null,
  current: Record<string, string>
): Set<string> {
  if (!previous) return new Set();
  return new Set(Object.keys(current).filter((code) => previous[code] !== current[code]));
}
