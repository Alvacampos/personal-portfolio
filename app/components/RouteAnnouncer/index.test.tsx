import { act, render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

import RouteAnnouncer from './index';

function setup() {
  const Page = ({ title }: { title: string }) => {
    document.title = title;
    return (
      <>
        <RouteAnnouncer />
        <main id="main-content" tabIndex={-1}>
          {title}
        </main>
      </>
    );
  };
  const router = createMemoryRouter(
    [
      { path: '/', element: <Page title="Home — Site" /> },
      { path: '/degree', element: <Page title="Degree progress — Site" /> },
    ],
    { initialEntries: ['/'] }
  );
  render(<RouterProvider router={router} />);
  return router;
}

const announcer = () => document.querySelector('.route-announcer') as HTMLElement;

describe('RouteAnnouncer', () => {
  it('stays silent on the initial load', () => {
    setup();
    expect(announcer()).toBeEmptyDOMElement();
  });

  it('announces the new page title and moves focus to <main> after navigation', async () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame'] });
    const router = setup();
    await act(() => router.navigate('/degree'));
    await act(() => vi.advanceTimersToNextFrame());
    expect(announcer()).toHaveTextContent('Degree progress — Site');
    expect(document.activeElement).toBe(document.getElementById('main-content'));
    vi.useRealTimers();
  });

  it('ignores search-only changes such as ?lang=', async () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame'] });
    const router = setup();
    await act(() => router.navigate('/?lang=es'));
    await act(() => vi.advanceTimersToNextFrame());
    expect(announcer()).toBeEmptyDOMElement();
    vi.useRealTimers();
  });
});
