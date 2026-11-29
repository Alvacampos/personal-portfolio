// Pure transform: raw UBP API responses → the public `DegreeProgress` snapshot.
//
// Privacy: a field WHITELIST. Nothing from the raw payloads reaches the output unless it's
// copied explicitly below — no encrypted ids, user ids, document numbers, book/record numbers.

import type { RawActivityGroup, RawCareer, RawCurriculum, RawExam, RawSubject } from './client.ts';

export const DEGREE_SCHEMA_VERSION = 1;

export type SubjectStatus = 'approved' | 'regular' | 'regularityPending' | 'blocked' | 'unknown';
export type ResultStatus = 'approved' | 'failed' | 'pendingReview' | 'pending' | 'unknown';

export type EvaluationResult = { status: ResultStatus; score: number | null; label: string | null };

export type Evaluation = {
  name: string;
  kind: 'partial' | 'other';
  required: boolean;
  /** Course period from the activity group title, e.g. "02/2026" (term / year). */
  period: string | null;
  window: { from: string | null; to: string | null };
  result: EvaluationResult;
};

export type Subject = {
  code: string;
  name: string;
  duration: string | null;
  status: SubjectStatus;
  officialStatus: string | null;
  finalGrade: { grade: number | null; label: string | null; date: string | null } | null;
  evaluations: Evaluation[];
};

export type DegreeProgress = {
  _schema: { version: number };
  syncedAt: string;
  plan: {
    name: string;
    planYear: number | null;
    modality: string | null;
    code: string | null;
    semesters: number;
    monthsPerSemester: number;
    /** Entry term "TT/YYYY" — anchors planned terms of not-started semesters. */
    entryPeriod: string | null;
  };
  summary: Record<SubjectStatus, number> & {
    total: number;
    average: number | null;
    averageWithDeferrals: number | null;
  };
  years: {
    year: number;
    /** `period`: the term the semester was taken, "TT/YYYY"; null when not started yet. */
    semesters: { semester: number; period: string | null; subjects: Subject[] }[];
  }[];
};

export type RawDegreeInput = {
  careerInfo?: RawCareer | null;
  subjects: RawSubject[];
  curriculum?: RawCurriculum | null;
  examsByCode?: Record<string, RawExam[]>;
  activities?: RawActivityGroup[] | null;
};

const STATUS_MAP: Record<string, SubjectStatus> = {
  A: 'approved',
  R: 'regular',
  RP: 'regularityPending',
  NPC: 'blocked',
};

const SMALL_WORDS = new Set([
  'de',
  'del',
  'la',
  'las',
  'los',
  'el',
  'y',
  'e',
  'en',
  'para',
  'con',
  'a',
  'por',
]);
const KEEP_UPPER = new Set(['IA', 'NLP', 'AI', 'ML', 'UBP']);

/** "PROCESAMIENTO DE LENGUAJE NATURAL (NLP)" → "Procesamiento de Lenguaje Natural (NLP)" */
export function titleCaseEs(text: string | null | undefined): string {
  return String(text ?? '')
    .toLowerCase()
    .split(/(\s+|[()])/)
    .map((word, i) => {
      if (!word.trim() || word === '(' || word === ')') return word;
      const upper = word.toUpperCase();
      if (KEEP_UPPER.has(upper)) return upper;
      if (i > 0 && SMALL_WORDS.has(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join('');
}

/** "LICENCIATURA EN INTELIGENCIA ARTIFICIAL - 2025 (A distancia)" → parts */
export function parseCareerName(careerName: string | null | undefined) {
  const m = /^(.*?)\s*-\s*(\d{4})\s*(?:\((.*)\))?\s*$/.exec(String(careerName ?? ''));
  if (!m) return { name: titleCaseEs(careerName), planYear: null, modality: null };
  return { name: titleCaseEs(m[1]), planYear: Number(m[2]), modality: m[3] ?? null };
}

/** "Aprobado (10.00)" | "Para corregir" | "Desaprobado (3.00)" → structured result */
export function parseResultLabel(label: string | null | undefined): EvaluationResult | null {
  const text = String(label ?? '').trim();
  if (!text) return null;
  const lower = text.toLowerCase();
  const score = /\(\s*(\d+(?:[.,]\d+)?)\s*\)/.exec(text)?.[1];
  let status: ResultStatus = 'unknown';
  if (lower.startsWith('aprobad')) status = 'approved';
  else if (lower.startsWith('desaprobad') || lower.startsWith('reprobad')) status = 'failed';
  else if (lower.includes('corregir')) status = 'pendingReview';
  else if (lower.includes('pendiente') || lower.includes('sin entregar')) status = 'pending';
  return { status, score: score ? Number(score.replace(',', '.')) : null, label: text };
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(String(value).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** "202602" → "02/2026". */
export function toPeriod(coursePeriod: string | null | undefined): string | null {
  const m = /^(\d{4})(\d{2})$/.exec(String(coursePeriod ?? '').trim());
  return m ? `${m[2]}/${m[1]}` : null;
}

const mostCommon = (values: string[]): string | null => {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

const day = (iso: string | null | undefined) => (iso ? String(iso).slice(0, 10) : null);

/** Latest approved exam, from career/exams rows `{ date, grade: '8.00', gradeText, approved }`. */
export function finalGradeFromExams(rows: RawExam[] | undefined): Subject['finalGrade'] {
  const approved = (rows ?? []).filter((r) => r?.approved === true);
  if (approved.length === 0) return null;
  const last = [...approved].sort((a, b) => String(a.date).localeCompare(String(b.date))).at(-1)!;
  return { grade: toNumber(last.grade), label: last.gradeText ?? null, date: day(last.date) };
}

/**
 * acadactivities/list: groups → subgroups (one per course, title prefixed with the subject
 * code) → resources. The result is the `detail` entry carrying a `style` (its colour), e.g.
 * "Aprobado (10.00)". Subgroups outside the plan (COMP-INI, ESTR-VU, TALL-DISC — ingreso /
 * workshops) are dropped.
 */
export function evaluationsFromActivities(
  groups: RawActivityGroup[] | null | undefined,
  knownCodes: Iterable<string>
): Record<string, Evaluation[]> {
  const out: Record<string, Evaluation[]> = {};
  const codes = new Set(knownCodes);
  for (const group of groups ?? []) {
    for (const sub of group?.subgroups ?? []) {
      const title = String(sub?.title ?? '');
      const code = title.split(' - ')[0].trim();
      if (!codes.has(code)) continue;
      // "AA - (02/2026 A) - …" → "02/2026" (term / year of the course).
      const period = /\((\d{2}\/\d{4})\b/.exec(title)?.[1] ?? null;
      for (const res of sub.resources ?? []) {
        const detail = res.detail ?? [];
        const resultEntry = detail.find((d) => d?.style) ?? detail.at(-1);
        (out[code] ??= []).push({
          name: String(res.name ?? '').trim(),
          kind: /parcial/i.test(res.name ?? '') ? 'partial' : 'other',
          required: detail.some((d) => /obligatori/i.test(d?.description ?? '')),
          period,
          window: { from: day(res.startDate), to: day(res.endDate) },
          result: parseResultLabel(resultEntry?.description) ?? {
            status: 'pending',
            score: null,
            label: null,
          },
        });
      }
    }
  }
  return out;
}

export function transform(raw: RawDegreeInput, meta: { syncedAt: string }): DegreeProgress {
  const subjects = Array.isArray(raw.subjects) ? raw.subjects : [];
  if (subjects.length === 0) throw new Error('transform: no subjects in input');

  const career = parseCareerName(raw.careerInfo?.careerName);
  const evaluations = evaluationsFromActivities(
    raw.activities,
    subjects.map((s) => s.subjectCode)
  );
  const counts = {
    total: 0,
    approved: 0,
    regular: 0,
    regularityPending: 0,
    blocked: 0,
    unknown: 0,
  };
  const years = new Map<number, Map<number, Subject[]>>();
  const periods = new Map<number, string[]>();

  const ordered = [...subjects].sort(
    (a, b) => Number(a.semester) - Number(b.semester) || (a.rowNumber ?? 0) - (b.rowNumber ?? 0)
  );
  for (const s of ordered) {
    const semester = Number(s.semester);
    if (!Number.isInteger(semester) || semester < 1) {
      throw new Error(`transform: bad semester for ${s.subjectCode}`);
    }
    // 18-month completion program, 6-month semesters → year = ceil(semester / 2).
    const year = Math.ceil(semester / 2);
    const status = STATUS_MAP[s.status] ?? 'unknown';
    counts.total += 1;
    counts[status] += 1;

    const sems = years.get(year) ?? new Map<number, Subject[]>();
    years.set(year, sems);
    const list = sems.get(semester) ?? [];
    sems.set(semester, list);
    // Not-started subjects echo the current term, so only taken subjects date a semester.
    const period = toPeriod(s.coursePeriod);
    if (period && status !== 'blocked')
      periods.set(semester, [...(periods.get(semester) ?? []), period]);
    list.push({
      code: s.subjectCode,
      name: titleCaseEs(s.subjectName),
      duration: String(s.duration ?? '').toLowerCase() || null,
      status,
      officialStatus: s.statusText ?? null,
      finalGrade: finalGradeFromExams(raw.examsByCode?.[s.subjectCode]),
      evaluations: evaluations[s.subjectCode] ?? [],
    });
  }

  return {
    _schema: { version: DEGREE_SCHEMA_VERSION },
    syncedAt: meta.syncedAt,
    plan: {
      name: career.name,
      planYear: career.planYear,
      modality: career.modality,
      code: raw.careerInfo?.careerCode ?? null,
      semesters: Math.max(...subjects.map((s) => Number(s.semester))),
      monthsPerSemester: 6,
      entryPeriod: /^\d{2}\/\d{4}$/.test(raw.curriculum?.entryPeriod ?? '')
        ? raw.curriculum!.entryPeriod!
        : null,
    },
    summary: {
      ...counts,
      average: toNumber(raw.curriculum?.averageWithoutDeferrals),
      averageWithDeferrals: toNumber(raw.curriculum?.averageWithDeferrals),
    },
    years: [...years.entries()]
      .sort(([a], [b]) => a - b)
      .map(([year, sems]) => ({
        year,
        semesters: [...sems.entries()]
          .sort(([a], [b]) => a - b)
          .map(([semester, list]) => ({
            semester,
            period: mostCommon(periods.get(semester) ?? []),
            subjects: list,
          })),
      })),
  };
}
