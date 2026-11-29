import { describe, expect, it } from 'vitest';

import { DEGREE_PROGRESS_FIXTURE as F } from '~/data/degree-progress-fixture';
import type { DegreeProgressData } from '~/data/degree-progress-schema';

import {
  currentActivities,
  currentYear,
  isSemesterOpenByDefault,
  isStale,
  nextUp,
  parsePeriod,
  semesterStats,
  subjectAnchor,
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

  it('flags snapshots older than three days as stale', () => {
    const synced = Date.parse(F.syncedAt);
    expect(isStale(F.syncedAt, synced + 3 * 86_400_000)).toBe(false);
    expect(isStale(F.syncedAt, synced + 4 * 86_400_000)).toBe(true);
  });

  it('builds stable anchors for deep links', () => {
    expect(subjectAnchor('S-AD')).toBe('subject-s-ad');
  });
});
