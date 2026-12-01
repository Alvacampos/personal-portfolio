import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';

/**
 * Client-side navigation is silent by default: React Router swaps the page but focus stays
 * on the clicked link and screen readers hear nothing. After each route change (pathname
 * only — not ?lang= toggles or in-page #hash links) this moves focus to <main> and
 * announces the new page title in a polite live region. Skips the initial load, where the
 * browser already announces the document.
 */
export default function RouteAnnouncer({ mainId = 'main-content' }: { mainId?: string }) {
  const { pathname } = useLocation();
  const [message, setMessage] = useState('');
  const isFirst = useRef(true);

  useEffect(() => {
    if (isFirst.current) {
      isFirst.current = false;
      return;
    }
    // Next frame: <Meta> has committed the new <title> by then.
    const frame = requestAnimationFrame(() => {
      setMessage(document.title);
      document.getElementById(mainId)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname, mainId]);

  return (
    // aria-live (no role="status"): announces without adding a second "status" landmark
    // next to pages' own status regions (e.g. /degree's live-sync line).
    <div className="visually-hidden route-announcer" aria-live="polite" aria-atomic="true">
      {message}
    </div>
  );
}
