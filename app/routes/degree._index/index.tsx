import { useEffect, useState } from 'react';
import { FormattedMessage } from 'react-intl';
import type { LoaderFunctionArgs, MetaFunction } from 'react-router';
import { data, Link, useLoaderData } from 'react-router';

import AcademicActivities from '~/components/AcademicActivities';
import DegreeSummary from '~/components/DegreeSummary';
import DegreeTree from '~/components/DegreeTree';
import { type DegreeProgressData, parseDegreeProgress } from '~/data/degree-progress-schema';
import type { DegreeSyncState } from '~/utils/degree';
import { getCloudflare } from '~/utils/load-context';
import { mergeRouteMeta } from '~/utils/meta';
import { passLoaderHeaders } from '~/utils/route-headers';
import { readDegreeSnapshot } from '~/utils/ubp/store';
import { getClassMaker } from '~/utils/utils';

import styles from './style.css?url';

export const links = () => [
  {
    rel: 'preload',
    href: '/fonts/monaspace/MonaspaceNeon-Regular.v2.woff2',
    as: 'font',
    type: 'font/woff2',
    crossOrigin: 'anonymous',
  },
  { rel: 'stylesheet', href: styles },
];

export const meta: MetaFunction<typeof loader> = (args) =>
  mergeRouteMeta(args, {
    title: 'Degree progress — Gonzalo Alvarez Campos',
    description:
      'Live progress of my B.S. in Artificial Intelligence at Universidad Blas Pascal: study plan, grades and current evaluations, straight from the student portal.',
    ogImage: 'education',
  });

const BLOCK = 'degree-route';
const getClasses = getClassMaker(BLOCK);

/** Hard ceiling for one live read (a re-login is ~5 s); past it, the cached copy stays. */
const LIVE_TIMEOUT_MS = 12_000;

type LiveView = {
  sync: DegreeSyncState;
  progress: DegreeProgressData | null;
  fetchedAt: string | null;
};

/** Ask the UBP Worker (service binding → Durable Object → UBP) for live data. Never throws. */
async function fetchLive(ubp: Fetcher | undefined): Promise<LiveView> {
  if (!ubp) return { sync: 'disabled', progress: null, fetchedAt: null };
  try {
    const res = await ubp.fetch('https://ubp-sync.internal/live', {
      signal: AbortSignal.timeout(LIVE_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { status?: string; progress?: unknown; fetchedAt?: string };
    const status = ['live', 'error', 'blocked', 'disabled'].includes(body.status ?? '')
      ? (body.status as DegreeSyncState)
      : 'error';
    return {
      sync: status,
      progress: parseDegreeProgress(body.progress ?? null),
      fetchedAt: body.fetchedAt ?? null,
    };
  } catch (err) {
    console.error(`degree: live read failed — ${(err as Error).message}`);
    return { sync: 'error', progress: null, fetchedAt: null };
  }
}

// Live on every render (§17): paint immediately from the last copy in KV, stream the fresh
// UBP data in (resolved client-side by useLiveResult). The UBP Worker's Durable Object holds the session and coalesces bursts, so a
// visitor can't make this log into UBP more than once per expired session.
export async function loader({ context }: LoaderFunctionArgs) {
  const { env } = getCloudflare(context);
  let cached: DegreeProgressData | null = null;
  try {
    cached = parseDegreeProgress(await readDegreeSnapshot(env.RATELIMIT_KV));
  } catch (err) {
    console.error(`degree: KV read failed — ${(err as Error).message}`);
  }
  return data(
    { cached, live: fetchLive(env.UBP_SYNC) },
    // Fresh per request — never cache a live view at the edge or in the browser.
    { headers: { 'Cache-Control': 'private, no-store', Vary: 'Accept-Language, Cookie' } }
  );
}

export { passLoaderHeaders as headers };

function DegreeBody({
  progress,
  sync,
  fetchedAt = null,
}: {
  progress: DegreeProgressData | null;
  sync: DegreeSyncState;
  fetchedAt?: string | null;
}) {
  if (!progress) {
    const syncing = sync === 'syncing';
    return (
      <section
        className={`${getClasses('empty')} ${getClasses('empty', syncing ? 'syncing' : 'error')}`}
        aria-labelledby={`${BLOCK}-empty-title`}
        aria-live="polite"
      >
        <h2 id={`${BLOCK}-empty-title`} className={getClasses('empty-title')}>
          <span className={getClasses('empty-dot')} aria-hidden="true" />
          <FormattedMessage id={syncing ? 'DEGREE_EMPTY_TITLE' : 'DEGREE_EMPTY_ERROR_TITLE'} />
        </h2>
        <p className={getClasses('empty-body')}>
          <FormattedMessage id={syncing ? 'DEGREE_EMPTY_BODY' : 'DEGREE_EMPTY_ERROR_BODY'} />
        </p>
      </section>
    );
  }
  return (
    <>
      <DegreeSummary progress={progress} sync={sync} fetchedAt={fetchedAt} />
      <AcademicActivities progress={progress} />
      <DegreeTree progress={progress} />
    </>
  );
}

/**
 * Resolves the streamed live read into state. Deliberately NOT <Suspense>/<Await>: swapping the
 * fallback for the resolved tree remounts it, which reset whatever the visitor had expanded or
 * collapsed the moment "Live" arrived. One render tree, updated in place, keeps that state.
 */
function useLiveResult(live: Promise<LiveView>): LiveView | null {
  const [result, setResult] = useState<LiveView | null>(null);
  useEffect(() => {
    let active = true;
    live.then(
      (r) => active && setResult(r),
      () => active && setResult({ sync: 'error', progress: null, fetchedAt: null })
    );
    return () => {
      active = false;
    };
  }, [live]);
  return result;
}

export default function Degree() {
  const { cached, live } = useLoaderData<typeof loader>();
  const result = useLiveResult(live);
  // Fresh data wins; if UBP couldn't be read, keep showing the last copy we have.
  const progress = result?.progress ?? cached;
  const fetchedAt = result?.progress ? result.fetchedAt : (cached?.syncedAt ?? null);

  return (
    <div className={getClasses()}>
      <header className={getClasses('header')}>
        <h1 className={getClasses('title')}>
          <FormattedMessage id="DEGREE_TITLE" />
        </h1>
        {progress && (
          <p className={getClasses('lead')}>
            <FormattedMessage
              id="DEGREE_LEAD"
              values={{
                plan: <span lang="es">{progress.plan.name}</span>,
                modality: <span lang="es">{progress.plan.modality ?? ''}</span>,
              }}
            />
          </p>
        )}
        <Link to="/education/degree" className={getClasses('about-link')}>
          <FormattedMessage id="DEGREE_ABOUT_LINK" /> <span aria-hidden="true">→</span>
        </Link>
      </header>

      <DegreeBody progress={progress} sync={result?.sync ?? 'syncing'} fetchedAt={fetchedAt} />
    </div>
  );
}
