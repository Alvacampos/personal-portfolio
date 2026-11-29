import { FormattedMessage } from 'react-intl';
import type { LoaderFunctionArgs, MetaFunction } from 'react-router';
import { data, Link, useLoaderData } from 'react-router';

import AcademicActivities from '~/components/AcademicActivities';
import DegreeSummary from '~/components/DegreeSummary';
import DegreeTree from '~/components/DegreeTree';
import { parseDegreeProgress } from '~/data/degree-progress-schema';
import { isStale } from '~/utils/degree';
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
      'Live progress of my B.S. in Artificial Intelligence at Universidad Blas Pascal: study plan, grades and current evaluations, synced from the student portal.',
    ogImage: 'education',
  });

const BLOCK = 'degree-route';
const getClasses = getClassMaker(BLOCK);

// Read-only: the snapshot is written by the separate sync Worker (workers/ubp-sync.ts).
// Nothing a visitor sends can trigger a UBP login (§14.2 S7).
export async function loader({ context }: LoaderFunctionArgs) {
  const { env } = getCloudflare(context);
  let snapshot: unknown = null;
  try {
    snapshot = await readDegreeSnapshot(env.RATELIMIT_KV);
  } catch (err) {
    console.error(`degree: KV read failed — ${(err as Error).message}`);
  }
  const progress = parseDegreeProgress(snapshot);
  return data(
    // `stale` uses the server clock here so render stays deterministic across SSR/hydration.
    { progress, stale: progress ? isStale(progress.syncedAt, Date.now()) : false },
    {
      headers: {
        // Short TTL: the cron refreshes twice a day; HTML is privatized by the Worker anyway.
        'Cache-Control': 'public, max-age=300, s-maxage=3600',
        Vary: 'Accept-Language, Cookie',
      },
    }
  );
}

export { passLoaderHeaders as headers };

export default function Degree() {
  const { progress, stale } = useLoaderData<typeof loader>();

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

      {progress ? (
        <>
          <DegreeSummary progress={progress} stale={stale} />
          <AcademicActivities progress={progress} />
          <DegreeTree progress={progress} />
        </>
      ) : (
        <section className={getClasses('empty')} aria-labelledby={`${BLOCK}-empty-title`}>
          <h2 id={`${BLOCK}-empty-title`} className={getClasses('empty-title')}>
            <span className={getClasses('empty-dot')} aria-hidden="true" />
            <FormattedMessage id="DEGREE_EMPTY_TITLE" />
          </h2>
          <p className={getClasses('empty-body')}>
            <FormattedMessage id="DEGREE_EMPTY_BODY" />
          </p>
        </section>
      )}
    </div>
  );
}
