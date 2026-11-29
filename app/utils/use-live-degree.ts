import { useCallback, useEffect, useRef, useState } from 'react';

import type { DegreeProgressData } from '~/data/degree-progress-schema';
import { changedSince, type LiveView, subjectSignatures } from '~/utils/degree';

/** Re-read while the page stays open and visible (§18 improvement). UBP load is capped by the DO. */
export const LIVE_REFRESH_MS = 60_000;
const SYNC_STATES = new Set(['live', 'error', 'unrecognized', 'blocked', 'disabled']);

/**
 * Live UBP data, fetched by the browser after hydration from `/degree/live` (§18 F2) — so the
 * HTML document completes immediately and no-JS clients (crawlers, link previews) never reach
 * UBP. Refreshes when the tab becomes visible again and every minute while it is visible.
 * The endpoint validates the payload server-side (Zod), so it isn't re-parsed here.
 */
export function useLiveDegree(endpoint = '/degree/live') {
  const [view, setView] = useState<LiveView | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const inflight = useRef(false);

  const load = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    setRefreshing(true);
    try {
      const res = await fetch(endpoint, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as Partial<LiveView>;
      setView({
        sync: SYNC_STATES.has(body.sync ?? '') ? (body.sync as LiveView['sync']) : 'error',
        progress: body.progress ?? null,
        fetchedAt: body.fetchedAt ?? null,
        receivedAt: Date.now(),
      });
    } catch {
      // Keep whatever we showed last; just flag that this read failed.
      setView((prev) => ({
        sync: 'error',
        progress: prev?.progress ?? null,
        fetchedAt: prev?.fetchedAt ?? null,
        receivedAt: prev?.receivedAt,
      }));
    } finally {
      inflight.current = false;
      setRefreshing(false);
    }
  }, [endpoint]);

  useEffect(() => {
    // First read deferred one tick: keeps state updates out of the effect body.
    const first = setTimeout(() => void load(), 0);
    const visible = () => document.visibilityState === 'visible';
    const onVisibility = () => {
      if (visible()) void load();
    };
    const timer = setInterval(() => {
      if (visible()) void load();
    }, LIVE_REFRESH_MS);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [load]);

  return { view, refreshing };
}

const SEEN_KEY = 'degree:last-seen';
/** This tab-session's baseline, so highlights survive reloads within the same visit. */
const VISIT_BASELINE_KEY = 'degree:visit-baseline';

/**
 * The snapshot to compare against for this visit: pinned once per tab session (sessionStorage)
 * from what was seen on the previous visit (localStorage). Without the pin, the save on
 * `pagehide` during a reload would overwrite the baseline and wipe the highlights.
 */
function visitBaseline(): Record<string, string> | null {
  try {
    const pinned = sessionStorage.getItem(VISIT_BASELINE_KEY);
    if (pinned !== null) return JSON.parse(pinned) as Record<string, string> | null;
    const previous = localStorage.getItem(SEEN_KEY);
    sessionStorage.setItem(VISIT_BASELINE_KEY, previous ?? 'null');
    return previous ? (JSON.parse(previous) as Record<string, string>) : null;
  } catch {
    return null; // private mode / blocked storage → behave like a first visit
  }
}

/**
 * Subjects that changed since this browser last showed the page (§18 improvement). Per viewer,
 * browser storage only — nothing is stored server-side or shared. What was shown is remembered
 * when the visitor leaves (tab hidden / pagehide); the comparison baseline is pinned per tab
 * session, so highlights survive reloads within the same visit and reset on the next one.
 */
export function useChangesSinceLastVisit(progress: DegreeProgressData | null): Set<string> {
  const [changed, setChanged] = useState<Set<string>>(() => new Set());
  const baseline = useRef<Record<string, string> | null | undefined>(undefined);
  const latest = useRef<Record<string, string> | null>(null);

  useEffect(() => {
    if (!progress) return;
    if (baseline.current === undefined) baseline.current = visitBaseline();
    const current = subjectSignatures(progress);
    latest.current = current;
    setChanged(changedSince(baseline.current, current));
  }, [progress]);

  useEffect(() => {
    const save = () => {
      if (!latest.current) return;
      try {
        localStorage.setItem(SEEN_KEY, JSON.stringify(latest.current));
      } catch {
        /* storage unavailable — highlights just won't persist */
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') save();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', save);
    return () => {
      save();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', save);
    };
  }, []);

  return changed;
}
