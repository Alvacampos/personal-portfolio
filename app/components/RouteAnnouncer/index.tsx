import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';

/**
 * Client-side navigation is silent by default: React Router swaps the page but focus stays
 * on the clicked link and screen readers hear nothing. After each route change (pathname
 * only — not ?lang= toggles or in-page #hash links) this announces the new page title in a
 * polite live region and, when focus isn't already inside the content, moves it to <main>.
 *
 * - In-page controls that change the path (admin calendar prev/next month, year/month
 *   navigation) keep their focus, so repeated keyboard presses don't get yanked away.
 * - Compares against the previous pathname (not a "first run" flag) so React StrictMode's
 *   double-invoked effects in dev can't announce the initial load.
 */
export default function RouteAnnouncer({ mainId = 'main-content' }: { mainId?: string }) {
  const { pathname } = useLocation();
  const [message, setMessage] = useState('');
  const previous = useRef(pathname);

  useEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    // Next frame: <Meta> has committed the new <title> by then.
    const frame = requestAnimationFrame(() => {
      setMessage(document.title);
      const main = document.getElementById(mainId);
      const active = document.activeElement;
      const focusInContent = !!main && !!active && active !== main && main.contains(active);
      if (main && !focusInContent) main.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname, mainId]);

  return (
    // aria-live (no role="status"): announces without adding a second "status" region
    // next to pages' own (e.g. /degree's live-sync line).
    <div className="visually-hidden route-announcer" aria-live="polite" aria-atomic="true">
      {message}
    </div>
  );
}
