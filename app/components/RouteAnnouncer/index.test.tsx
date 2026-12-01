import { act, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { createMemoryRouter, Link, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

import RouteAnnouncer from './index';

function setup({ strict = false } = {}) {
  const Page = ({ title }: { title: string }) => {
    document.title = title;
    return (
      <>
        <RouteAnnouncer />
        <main id="main-content" tabIndex={-1}>
          {title}
          {/* An in-content control that changes the path, like calendar prev/next. */}
          <Link to="/degree">next</Link>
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
  const tree = <RouterProvider router={router} />;
  render(strict ? <StrictMode>{tree}</StrictMode> : tree);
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

  it('stays silent on the initial load under StrictMode (double-invoked effects)', async () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame'] });
    setup({ strict: true });
    await act(() => vi.advanceTimersToNextFrame());
    expect(announcer()).toBeEmptyDOMElement();
    vi.useRealTimers();
  });

  it('keeps focus on an in-content control that triggered the navigation', async () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame'] });
    const router = setup();
    const link = document.querySelector('main a') as HTMLAnchorElement;
    link.focus();
    await act(() => router.navigate('/degree'));
    await act(() => vi.advanceTimersToNextFrame());
    expect(announcer()).toHaveTextContent('Degree progress — Site');
    expect(document.activeElement?.tagName).toBe('A');
    vi.useRealTimers();
  });
});
