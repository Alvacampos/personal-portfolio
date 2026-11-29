import { FormattedMessage, useIntl } from 'react-intl';
import type { LoaderFunctionArgs, MetaFunction } from 'react-router';
import { data, isRouteErrorResponse, Link, useLoaderData, useRouteError } from 'react-router';

import Card from '~/components/Card';
import { EDUCATION } from '~/data/loaded';
import { type Locale, pickLocale } from '~/intl';
import { mergeRouteMeta } from '~/utils/meta';
import { passLoaderHeaders } from '~/utils/route-headers';
import { formatDate, getClassMaker, localized } from '~/utils/utils';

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
    title: `${args.loaderData?.data?.title ?? 'Education'} — Gonzalo Alvarez Campos`,
    description: args.loaderData?.data?.summary ?? 'Education detail.',
    // Detail page inherits the parent section's OG.
    ogImage: 'education',
  });

const BLOCK = 'education-id-route';
const getClasses = getClassMaker(BLOCK);

const SLUG_MAP: Record<string, 'degree' | 'associateDegree'> = {
  degree: 'degree',
  'associate-degree': 'associateDegree',
};

export async function loader({ params, request }: LoaderFunctionArgs) {
  const slug = params?.slug;
  const key = slug ? SLUG_MAP[slug] : undefined;
  if (!key) throw new Response(`Education entry not found: ${slug}`, { status: 404 });

  const locale: Locale = pickLocale(request);
  const raw = EDUCATION[key];
  // Cloudflare Workers freeze Date at module init, so the YYYY-MM
  // compare has to run in the loader (same pattern as education._index).
  const now = new Date();
  const todayYearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const payload = {
    title: localized(raw, 'title', locale),
    startLabel: formatDate(raw.startDate, '', undefined, locale),
    endLabel: formatDate(raw.endDate, '', undefined, locale),
    institution: raw.institution,
    summary: localized(raw, 'summary', locale),
    description: localized(raw, 'description', locale),
    skills: raw.skills,
    inProgress: raw.endDate > todayYearMonth,
    // Only the bachelor's has a live UBP sync behind it (/degree).
    hasLiveProgress: key === 'degree',
  };

  return data(
    { data: payload },
    {
      headers: {
        'Cache-Control': 'public, max-age=3600, s-maxage=86400',
        Vary: 'Accept-Language, Cookie',
      },
    }
  );
}

export { passLoaderHeaders as headers };

export function ErrorBoundary() {
  const error = useRouteError();
  console.error(error);
  const status = isRouteErrorResponse(error) ? error.status : 'Error';
  return (
    <div className={getClasses('error')}>
      <p className={getClasses('error-code')}>{status}</p>
      <h1 className={getClasses('error-title')}>
        <FormattedMessage id="ERROR_EDUCATION_TITLE" />
      </h1>
      <p className={getClasses('error-body')}>
        <FormattedMessage id="ERROR_EDUCATION_BODY" />
      </p>
      <Link to="/education" className={getClasses('error-action')}>
        <span aria-hidden="true">←</span> <FormattedMessage id="BACK_TO_EDUCATION" />
      </Link>
    </div>
  );
}

export default function EducationDetail() {
  const { data } = useLoaderData<typeof loader>();
  const { formatMessage } = useIntl();
  const {
    title,
    startLabel,
    endLabel,
    institution,
    description,
    skills,
    inProgress,
    hasLiveProgress,
  } = data;

  return (
    <div className={getClasses()}>
      <Link to="/education" className={getClasses('back-link')}>
        <span aria-hidden="true">←</span> <FormattedMessage id="BACK_TO_EDUCATION" />
      </Link>
      <h1 className={getClasses('title')}>{title}</h1>
      <p className={getClasses('meta')}>
        <span>
          {startLabel} <span className={getClasses('date-arrow')}>→</span> {endLabel}
        </span>
        <span aria-hidden className={getClasses('meta-sep')}>
          ·
        </span>
        <span>{institution}</span>
        {inProgress && (
          <>
            <span aria-hidden className={getClasses('meta-sep')}>
              ·
            </span>
            <span
              className={getClasses('in-progress-badge')}
              aria-label={formatMessage({ id: 'CURRENTLY_STUDYING' })}
            >
              <span className={getClasses('in-progress-dot')} aria-hidden="true" />
              <FormattedMessage id="CURRENTLY_STUDYING" />
            </span>
          </>
        )}
      </p>
      {hasLiveProgress && (
        <Link to="/degree" className={getClasses('live-link')}>
          <FormattedMessage id="DEGREE_LIVE_PROGRESS_LINK" /> <span aria-hidden="true">→</span>
        </Link>
      )}
      <div className={getClasses('bottom-grid')}>
        <div className={getClasses('description')}>
          <Card title={formatMessage({ id: 'DESCRIPTION' })} texts={[description]} />
        </div>
        {skills && skills.length > 0 && (
          <div className={getClasses('skills')}>
            <Card title={formatMessage({ id: 'SKILLS' })}>
              <div className={getClasses('skill-groups')}>
                <div className={getClasses('skill-group')}>
                  <h3 className={getClasses('skill-group-title')}>
                    <FormattedMessage id="TOPICS" />
                  </h3>
                  <ul className={getClasses('skill-group-list')}>
                    {skills.map((name) => (
                      <li key={name} className={getClasses('skill-group-chip')}>
                        {name}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
