import { describe, expect, it } from 'vitest';

import { fireEvent, renderWithProviders, screen, within } from '~/../test/test-utils';
import { DEGREE_PROGRESS_FIXTURE as F } from '~/data/degree-progress-fixture';

import DegreeTree from './index';

const detailsFor = (summaryText: RegExp) =>
  screen.getByText(summaryText, { selector: 'span' }).closest('details') as HTMLDetailsElement;

describe('DegreeTree', () => {
  it('groups years → semesters → subjects', () => {
    renderWithProviders(<DegreeTree progress={F} />);
    expect(screen.getByRole('heading', { name: 'Study plan' })).toBeInTheDocument();
    expect(screen.getByText('Year 1')).toBeInTheDocument();
    expect(screen.getByText('Semester 3')).toBeInTheDocument();
    expect(
      screen.getAllByRole('listitem').filter((li) => li.id.startsWith('subject-'))
    ).toHaveLength(19);
  });

  it('opens the current year and in-flight semesters, collapses the rest', () => {
    renderWithProviders(<DegreeTree progress={F} />);
    expect(detailsFor(/^Year 1$/).open).toBe(true);
    expect(detailsFor(/^Year 2$/).open).toBe(false);
    expect(detailsFor(/^Semester 1$/).open).toBe(false);
    expect(detailsFor(/^Semester 2$/).open).toBe(true);
    expect(screen.getByText('Unlocks after Year 1')).toBeInTheDocument();
  });

  it('shows plain-language status, final grade and evaluations per subject', () => {
    renderWithProviders(<DegreeTree progress={F} />);
    const bd = within(document.getElementById('subject-bd')!);
    expect(bd.getByText('Passed')).toBeInTheDocument();
    expect(bd.getByText('Final 8/10')).toBeInTheDocument();
    expect(bd.getByText('9/10')).toBeInTheDocument();

    const pln = within(document.getElementById('subject-pln')!);
    expect(pln.getByText('Coursework in review')).toBeInTheDocument();
    expect(pln.getByText('Awaiting grading')).toBeInTheDocument();
    // Official UBP wording stays available as a tooltip.
    expect(pln.getByTitle('Regularidad pend.')).toBeInTheDocument();
  });

  it('does not show a final grade for subjects that are not passed', () => {
    renderWithProviders(<DegreeTree progress={F} />);
    expect(
      within(document.getElementById('subject-aa')!).queryByText(/^Final \d/)
    ).not.toBeInTheDocument();
  });

  it('dates each semester: real term when taken, planned term otherwise', () => {
    renderWithProviders(<DegreeTree progress={F} />);
    expect(screen.getByText('Mar – Jul 2026')).toBeInTheDocument();
    expect(screen.getByText('Aug – Dec 2026')).toBeInTheDocument();
    expect(screen.getByText('planned · Mar – Jul 2027')).toBeInTheDocument();
  });

  it('shows evaluations as chips and the final grade as a pill', () => {
    renderWithProviders(<DegreeTree progress={F} />);
    const bd = within(document.getElementById('subject-bd')!);
    expect(bd.getByRole('list', { name: 'Evaluations' })).toHaveTextContent('Midterm exam 1✓ 9/10');
    expect(bd.getByText('Final 8/10')).toHaveClass('degree-tree__grade');
  });

  it('expands and collapses everything', () => {
    renderWithProviders(<DegreeTree progress={F} />);
    const all = () => [...document.querySelectorAll('details')].map((d) => d.open);
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(all().every(Boolean)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(all().some(Boolean)).toBe(false);
  });

  it('marks subjects changed since the last visit as New', () => {
    renderWithProviders(<DegreeTree progress={F} changed={new Set(['PLN'])} />);
    expect(within(document.getElementById('subject-pln')!).getByText('New')).toBeInTheDocument();
    expect(within(document.getElementById('subject-aa')!).queryByText('New')).toBeNull();
  });
});
