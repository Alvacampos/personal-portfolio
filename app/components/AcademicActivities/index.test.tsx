import { describe, expect, it } from 'vitest';

import { renderWithProviders, screen, within } from '~/../test/test-utils';
import { DEGREE_PROGRESS_FIXTURE as F } from '~/data/degree-progress-fixture';

import AcademicActivities from './index';

describe('AcademicActivities', () => {
  it('titles rows with the full subject name and a short evaluation label', () => {
    renderWithProviders(<AcademicActivities progress={F} />);
    expect(screen.getByText(/Term 2 · 2026/)).toBeInTheDocument();
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(6);
    const aa = within(
      screen
        .getByRole('link', { name: /Aprendizaje Automático \(Machine Learning\) AA/ })
        .closest('li')!
    );
    expect(aa.getByRole('link')).toHaveAttribute('href', '#subject-aa');
    expect(aa.getByTitle('Ev. Parcial N° 1')).toHaveTextContent('Midterm exam 1');
    expect(aa.getByText('7/10')).toBeInTheDocument();
    expect(aa.getByText('Final pending')).toBeInTheDocument();
  });

  it('sorts by urgency and dims subjects already passed', () => {
    renderWithProviders(<AcademicActivities progress={F} />);
    const rows = screen.getAllByRole('listitem');
    // Awaiting grading first, then finals still pending, then history.
    expect(within(rows[0]).getByText('PLN')).toBeInTheDocument();
    expect(rows.slice(1, 3).map((r) => within(r).getByRole('link').textContent)).toEqual([
      expect.stringContaining('AA'),
      expect.stringContaining('TDVM'),
    ]);
    expect(rows[0]).not.toHaveClass('academic-activities__row--done');
    expect(rows[5]).toHaveClass('academic-activities__row--done');
  });

  it('summarises the term in one line', () => {
    renderWithProviders(<AcademicActivities progress={F} />);
    expect(screen.getByText(/1 awaiting grading · 5 graded/)).toHaveTextContent(
      /^1 awaiting grading · 5 graded·avg 7\.8\/10$/
    );
  });

  it('shows the closing date for evaluations still open', () => {
    renderWithProviders(<AcademicActivities progress={F} />);
    const pln = within(screen.getAllByRole('listitem')[0]);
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

  it('marks rows whose subject changed since the last visit', () => {
    renderWithProviders(<AcademicActivities progress={F} changed={new Set(['AA'])} />);
    const rows = screen.getAllByRole('listitem');
    expect(within(rows[1]).getByText('New')).toBeInTheDocument();
    expect(within(rows[0]).queryByText('New')).toBeNull();
  });
});
