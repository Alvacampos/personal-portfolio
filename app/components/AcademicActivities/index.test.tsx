import { describe, expect, it } from 'vitest';

import { renderWithProviders, screen, within } from '~/../test/test-utils';
import { DEGREE_PROGRESS_FIXTURE as F } from '~/data/degree-progress-fixture';

import AcademicActivities from './index';

describe('AcademicActivities', () => {
  it('lists the current term evaluations with what they unlock', () => {
    renderWithProviders(<AcademicActivities progress={F} />);
    expect(screen.getByText(/Term 2 · 2026/)).toBeInTheDocument();
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(6);

    const aa = within(rows[0]);
    expect(aa.getByRole('link', { name: 'AA' })).toHaveAttribute('href', '#subject-aa');
    expect(aa.getByText('7/10')).toBeInTheDocument();
    expect(aa.getByText('Final pending')).toBeInTheDocument();
  });

  it('shows the closing date for evaluations still open', () => {
    renderWithProviders(<AcademicActivities progress={F} />);
    const pln = within(screen.getByRole('link', { name: 'PLN' }).closest('li')!);
    expect(pln.getByText('Awaiting grading')).toBeInTheDocument();
    expect(pln.getByText(/closes Dec 15/)).toBeInTheDocument();
  });

  it('renders an empty message when there are no evaluations', () => {
    const none = {
      ...F,
      years: F.years.map((y) => ({
        ...y,
        semesters: y.semesters.map((s) => ({
          ...s,
          subjects: s.subjects.map((x) => ({ ...x, evaluations: [] })),
        })),
      })),
    };
    renderWithProviders(<AcademicActivities progress={none} />);
    expect(screen.getByText(/No evaluations recorded/)).toBeInTheDocument();
  });
});
