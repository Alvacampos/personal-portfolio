import { z } from 'zod';

// Read-side contract for the UBP degree snapshot stored in KV (`ubp:degree-progress:v1`).
// The writer is the sync Worker (app/utils/ubp/transform.ts → `DegreeProgress`); this schema
// re-validates on read so a malformed or stale-shaped value renders the empty state instead of
// crashing the route. Keep both in step — `degree-progress-schema.test.ts` round-trips a
// transform() output through this schema.

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
/** Academic term "TT/YYYY" (01 = Mar–Jul, 02 = Aug–Dec). */
const period = z.string().regex(/^\d{2}\/\d{4}$/, 'Expected TT/YYYY');

export const SUBJECT_STATUSES = [
  'approved',
  'regular',
  'regularityPending',
  'blocked',
  'unknown',
] as const;
export const RESULT_STATUSES = [
  'approved',
  'failed',
  'pendingReview',
  'pending',
  'unknown',
] as const;

const evaluation = z.object({
  name: z.string().min(1),
  kind: z.enum(['partial', 'other']),
  required: z.boolean(),
  period: z
    .string()
    .regex(/^\d{2}\/\d{4}$/)
    .nullable(),
  window: z.object({ from: isoDay.nullable(), to: isoDay.nullable() }),
  result: z.object({
    status: z.enum(RESULT_STATUSES),
    score: z.number().nullable(),
    label: z.string().nullable(),
  }),
});

const subject = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  duration: z.string().nullable(),
  status: z.enum(SUBJECT_STATUSES),
  officialStatus: z.string().nullable(),
  finalGrade: z
    .object({ grade: z.number().nullable(), label: z.string().nullable(), date: isoDay.nullable() })
    .nullable(),
  evaluations: z.array(evaluation),
});

const count = z.number().int().nonnegative();

export const DegreeProgressSchema = z.object({
  _schema: z.object({ version: z.literal(1) }),
  syncedAt: z.iso.datetime(),
  plan: z.object({
    name: z.string().min(1),
    planYear: z.number().int().nullable(),
    modality: z.string().nullable(),
    code: z.string().nullable(),
    semesters: z.number().int().positive(),
    monthsPerSemester: z.number().int().positive(),
    // Added after v1 shipped: nullish so snapshots written before still parse.
    entryPeriod: period.nullish().default(null),
  }),
  summary: z.object({
    total: count,
    approved: count,
    regular: count,
    regularityPending: count,
    blocked: count,
    unknown: count,
    average: z.number().nullable(),
    averageWithDeferrals: z.number().nullable(),
  }),
  years: z
    .array(
      z.object({
        year: z.number().int().positive(),
        semesters: z.array(
          z.object({
            semester: z.number().int().positive(),
            period: period.nullish().default(null),
            subjects: z.array(subject).min(1),
          })
        ),
      })
    )
    .min(1),
});

export type DegreeProgressData = z.infer<typeof DegreeProgressSchema>;
export type DegreeSubject =
  DegreeProgressData['years'][number]['semesters'][number]['subjects'][number];
export type DegreeEvaluation = DegreeSubject['evaluations'][number];
export type DegreeSubjectStatus = (typeof SUBJECT_STATUSES)[number];
export type DegreeResultStatus = (typeof RESULT_STATUSES)[number];

/** Never throws: an invalid snapshot logs and degrades to `null` (route shows the empty state). */
export function parseDegreeProgress(value: unknown): DegreeProgressData | null {
  if (value === null || value === undefined) return null;
  const result = DegreeProgressSchema.safeParse(value);
  if (result.success) return result.data;
  console.error(
    `degree-progress: KV snapshot failed validation — ${result.error.issues
      .slice(0, 3)
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ')}`
  );
  return null;
}
