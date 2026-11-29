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

/** Days after which the snapshot is considered stale (cron runs every 12 h). */
export const STALE_AFTER_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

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

export function snapshotAgeDays(syncedAt: string, now: number): number {
  return Math.max(0, Math.floor((now - Date.parse(syncedAt)) / DAY_MS));
}

export const isStale = (syncedAt: string, now: number) =>
  snapshotAgeDays(syncedAt, now) > STALE_AFTER_DAYS;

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
