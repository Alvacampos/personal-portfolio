import { describe, expect, it } from 'vitest';

import { renderWithProviders, screen } from '~/../test/test-utils';
import { DEGREE_PROGRESS_FIXTURE as F } from '~/data/degree-progress-fixture';

import DegreeSummary from './index';

describe('DegreeSummary', () => {
  it('leads with the one-sentence status', () => {
    renderWithProviders(<DegreeSummary progress={F} />);
    expect(
      screen.getByText('Year 1 of 2 · 9 of 19 subjects passed · 2 finals to take')
    ).toBeInTheDocument();
    expect(screen.getByText('Average 7.9/10')).toBeInTheDocument();
  });

  it('links each pending final into the tree', () => {
    renderWithProviders(<DegreeSummary progress={F} />);
    expect(
      screen.getByRole('link', { name: 'Aprendizaje Automático (Machine Learning) AA' })
    ).toHaveAttribute('href', '#subject-aa');
    expect(screen.getByRole('link', { name: /Técnicas de Diseño.* TDVM/ })).toHaveAttribute(
      'href',
      '#subject-tdvm'
    );
    expect(screen.getByRole('link', { name: /Procesamiento.* PLN/ })).toHaveAttribute(
      'href',
      '#subject-pln'
    );
  });

  it('labels the strip by semester and shows the planned completion', () => {
    renderWithProviders(<DegreeSummary progress={F} />);
    expect(['S1', 'S2', 'S3'].map((l) => screen.getByText(l))).toHaveLength(3);
    // Entry 01/2026 + 3 semesters → last term 01/2027 (Mar–Jul) → Jul 2027.
    expect(screen.getByText('Planned completion Jul 2027')).toBeInTheDocument();
  });

  it('exposes the cell strip as one labelled image', () => {
    renderWithProviders(<DegreeSummary progress={F} />);
    expect(
      screen.getByRole('img', {
        name: '9 passed, 2 with the final pending, 1 in review, 7 not started',
      })
    ).toBeInTheDocument();
  });

  it('states where the data came from', () => {
    const fetchedAt = '2026-11-29T15:30:00.000Z';
    const { rerender } = renderWithProviders(
      <DegreeSummary
        progress={F}
        sync="live"
        fetchedAt={fetchedAt}
        receivedAt={Date.parse(fetchedAt) + 120_000}
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent('Live from UBP · checked 2 minutes ago');
    expect(screen.getByTitle(/Nov 29, 2026/)).toBeInTheDocument();
    rerender(<DegreeSummary progress={F} sync="syncing" />);
    expect(screen.getByRole('status')).toHaveTextContent(/^Syncing with UBP… · showing data from/);
    rerender(<DegreeSummary progress={F} sync="error" />);
    expect(screen.getByRole('status')).toHaveTextContent(/^Couldn't reach UBP/);
    rerender(<DegreeSummary progress={F} sync="unrecognized" />);
    expect(screen.getByRole('status')).toHaveTextContent(
      /^UBP returned data we don't understand yet/
    );
  });

  it('counts updates since the last visit', () => {
    renderWithProviders(<DegreeSummary progress={F} changes={2} />);
    expect(screen.getByText('2 updates since your last visit')).toBeInTheDocument();
  });

  it('switches to the completed sentence once everything is passed', () => {
    const done = {
      ...F,
      years: F.years.map((y) => ({
        ...y,
        semesters: y.semesters.map((s) => ({
          ...s,
          subjects: s.subjects.map((x) => ({ ...x, status: 'approved' as const })),
        })),
      })),
    };
    renderWithProviders(<DegreeSummary progress={done} />);
    expect(screen.getByText('Completed · all 19 subjects passed')).toBeInTheDocument();
    expect(screen.queryByText('Finals to take:')).not.toBeInTheDocument();
  });
});
