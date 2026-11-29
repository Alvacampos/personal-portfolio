import { describe, expect, it } from 'vitest';

import { DEGREE_PROGRESS_FIXTURE as F } from '~/data/degree-progress-fixture';
import type { DegreeProgressData } from '~/data/degree-progress-schema';

import {
  activitiesDigest,
  addTerms,
  changedSince,
  currentActivities,
  currentYear,
  evaluationLabel,
  isSemesterOpenByDefault,
  nextUp,
  parsePeriod,
  plannedCompletion,
  semesterStats,
  semesterTerm,
  sortActivities,
  subjectAnchor,
  subjectSignatures,
  termRange,
} from './degree';

const withStatuses = (status: 'approved' | 'blocked'): DegreeProgressData => ({
  ...F,
  years: F.years.map((y) => ({
    ...y,
    semesters: y.semesters.map((s) => ({
      ...s,
      subjects: s.subjects.map((x) => ({ ...x, status })),
    })),
  })),
});

describe('degree view-model', () => {
  it('currentYear is the first year with work in flight', () => {
    expect(currentYear(F)).toBe(1);
    expect(currentYear(withStatuses('approved'))).toBeNull();
    expect(currentYear(withStatuses('blocked'))).toBe(1);
  });

  it('nextUp splits finals to take from coursework in review', () => {
    const { finals, inReview } = nextUp(F);
    expect(finals.map((s) => s.code)).toEqual(['AA', 'TDVM']);
    expect(inReview.map((s) => s.code)).toEqual(['PLN']);
  });

  it('semesterStats counts and averages final grades', () => {
    const [s1, s2] = F.years[0].semesters;
    expect(semesterStats(s1)).toMatchObject({ total: 6, approved: 6, allApproved: true });
    expect(semesterStats(s1).average).toBe(7.8);
    expect(semesterStats(s2)).toMatchObject({ approved: 3, allApproved: false, average: 8.3 });
    expect(semesterStats(F.years[1].semesters[0])).toMatchObject({
      allBlocked: true,
      average: null,
    });
  });

  it('collapses only fully-passed semesters', () => {
    expect(F.years.flatMap((y) => y.semesters.map(isSemesterOpenByDefault))).toEqual([
      false,
      true,
      true,
    ]);
  });

  it('currentActivities keeps only the latest course period', () => {
    const older: DegreeProgressData = {
      ...F,
      years: [
        {
          ...F.years[0],
          semesters: [
            {
              ...F.years[0].semesters[0],
              subjects: [
                {
                  ...F.years[0].semesters[0].subjects[0],
                  evaluations: [
                    { ...F.years[0].semesters[1].subjects[0].evaluations[0], period: '01/2026' },
                  ],
                },
              ],
            },
            F.years[0].semesters[1],
          ],
        },
      ],
    };
    const { period, rows } = currentActivities(older);
    expect(period).toBe('02/2026');
    expect(rows).toHaveLength(6);
    expect(parsePeriod('02/2026')).toEqual({ term: 2, year: 2026 });
  });

  it('builds stable anchors for deep links', () => {
    expect(subjectAnchor('S-AD')).toBe('subject-s-ad');
  });

  it('maps terms to month ranges and plans future ones from the entry term', () => {
    expect(termRange('01/2026')).toEqual({ year: 2026, fromMonth: 2, toMonth: 6 });
    expect(termRange('02/2026')).toEqual({ year: 2026, fromMonth: 7, toMonth: 11 });
    expect(addTerms('01/2026', 2)).toBe('01/2027');
    expect(addTerms('02/2026', 1)).toBe('01/2027');
    const [s3] = F.years[1].semesters;
    expect(semesterTerm(F, s3)).toEqual({ period: '01/2027', planned: true });
    expect(semesterTerm(F, F.years[0].semesters[1])).toEqual({ period: '02/2026', planned: false });
    expect(plannedCompletion(F)).toEqual({ year: 2027, month: 6 });
    expect(semesterTerm({ ...F, plan: { ...F.plan, entryPeriod: null } }, s3)).toBeNull();
  });

  it('shortens partial labels and keeps anything else raw', () => {
    expect(evaluationLabel('Ev. Parcial N° 2')).toEqual({ id: 'DEGREE_EVAL_PARTIAL', number: 2 });
    expect(evaluationLabel('Trabajo Práctico Final')).toBeNull();
  });

  it('orders activities by urgency and digests them', () => {
    const { rows } = currentActivities(F);
    expect(sortActivities(rows).map((r) => r.subject.code)).toEqual([
      'PLN',
      'AA',
      'TDVM',
      'BD',
      'S-AD',
      'VC',
    ]);
    expect(activitiesDigest(rows)).toEqual({ awaiting: 1, graded: 5, average: 7.8 });
  });

  it('detects subjects changed since the last visit (nothing on a first visit)', () => {
    const before = subjectSignatures(F);
    expect(changedSince(null, before).size).toBe(0);
    const after = structuredClone(F);
    after.years[0].semesters[1].subjects[2].evaluations[0].result = {
      status: 'approved',
      score: 8,
      label: 'Aprobado (8.00)',
    };
    expect([...changedSince(before, subjectSignatures(after))]).toEqual(['PLN']);
  });
});
