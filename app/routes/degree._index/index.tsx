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
import { useChangesSinceLastVisit, useLiveDegree } from '~/utils/use-live-degree';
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

// Paints from the last copy in KV only; the browser then reads live data from `/degree/live`
// (§18 F2). The document completes immediately and bots never trigger a UBP read.
export async function loader({ context }: LoaderFunctionArgs) {
  const { env } = getCloudflare(context);
  let cached: DegreeProgressData | null = null;
  try {
    cached = parseDegreeProgress(await readDegreeSnapshot(env.RATELIMIT_KV));
  } catch (err) {
    console.error(`degree: KV read failed — ${(err as Error).message}`);
  }
  return data(
    { cached },
    { headers: { 'Cache-Control': 'private, no-store', Vary: 'Accept-Language, Cookie' } }
  );
}

export { passLoaderHeaders as headers };

function DegreeBody({
  progress,
  sync,
  fetchedAt = null,
  receivedAt = 0,
  refreshing = false,
  changed = new Set<string>(),
}: {
  progress: DegreeProgressData | null;
  sync: DegreeSyncState;
  fetchedAt?: string | null;
  receivedAt?: number;
  refreshing?: boolean;
  changed?: Set<string>;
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
      <DegreeSummary
        progress={progress}
        sync={sync}
        fetchedAt={fetchedAt}
        receivedAt={receivedAt}
        refreshing={refreshing}
        changes={changed.size}
      />
      <AcademicActivities progress={progress} changed={changed} />
      <DegreeTree progress={progress} changed={changed} />
    </>
  );
}

export default function Degree() {
  const { cached } = useLoaderData<typeof loader>();
  // One render tree updated in place (no Suspense swap), so expand/collapse state survives.
  const { view: result, refreshing } = useLiveDegree();
  // Fresh data wins; if UBP couldn't be read, keep showing the last copy we have.
  const progress = result?.progress ?? cached;
  const fetchedAt = result?.progress ? result.fetchedAt : (cached?.syncedAt ?? null);
  const changed = useChangesSinceLastVisit(progress);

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

      <DegreeBody
        progress={progress}
        sync={result?.sync ?? 'syncing'}
        fetchedAt={fetchedAt}
        receivedAt={result?.progress ? result.receivedAt : undefined}
        refreshing={refreshing && result !== null}
        changed={changed}
      />
    </div>
  );
}
