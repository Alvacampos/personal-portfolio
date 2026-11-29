import { describe, expect, it, vi } from 'vitest';

import { DEGREE_PROGRESS_FIXTURE } from './degree-progress-fixture';
import { parseDegreeProgress } from './degree-progress-schema';

describe('parseDegreeProgress', () => {
  it('accepts the synthetic fixture unchanged', () => {
    expect(parseDegreeProgress(DEGREE_PROGRESS_FIXTURE)).toEqual(DEGREE_PROGRESS_FIXTURE);
  });

  it('keeps the fixture summary consistent with its subjects', () => {
    const subjects = DEGREE_PROGRESS_FIXTURE.years.flatMap((y) =>
      y.semesters.flatMap((s) => s.subjects)
    );
    const count = (status: string) => subjects.filter((s) => s.status === status).length;
    const { summary } = DEGREE_PROGRESS_FIXTURE;
    expect(summary.total).toBe(subjects.length);
    expect([summary.approved, summary.regular, summary.regularityPending, summary.blocked]).toEqual(
      [count('approved'), count('regular'), count('regularityPending'), count('blocked')]
    );
  });

  it('returns null for an empty KV value', () => {
    expect(parseDegreeProgress(null)).toBeNull();
  });

  it('returns null (and logs) for a malformed snapshot instead of throwing', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(parseDegreeProgress({ ...DEGREE_PROGRESS_FIXTURE, years: [] })).toBeNull();
    expect(parseDegreeProgress({ ...DEGREE_PROGRESS_FIXTURE, _schema: { version: 2 } })).toBeNull();
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });
});
