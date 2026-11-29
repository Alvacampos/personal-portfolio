import { describe, expect, it } from 'vitest';

import { renderWithProviders, screen } from '~/../test/test-utils';

import DegreeStatusBadge from './index';

describe('DegreeStatusBadge', () => {
  it.each([
    ['approved', 'Passed', 'degree-status--approved'],
    ['regular', 'Final pending', 'degree-status--regular'],
    ['regularityPending', 'Coursework in review', 'degree-status--regularity-pending'],
    ['blocked', 'Not started', 'degree-status--blocked'],
  ] as const)('%s → "%s" with a shape modifier', (status, label, modifier) => {
    renderWithProviders(<DegreeStatusBadge status={status} />);
    const text = screen.getByText(label);
    expect(text.closest('.degree-status')).toHaveClass(modifier);
  });

  it('exposes the official wording as a tooltip only when it differs', () => {
    renderWithProviders(<DegreeStatusBadge status="regular" officialStatus="Regular" />);
    expect(screen.getByTitle('Regular')).toBeInTheDocument();
  });

  it('renders a suffix (legend counts)', () => {
    renderWithProviders(<DegreeStatusBadge status="approved" suffix="9" />);
    expect(screen.getByText('9')).toBeInTheDocument();
  });
});
