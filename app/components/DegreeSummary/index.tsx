import { Fragment } from 'react';
import { FormattedDate, FormattedMessage, useIntl } from 'react-intl';

import DegreeStatusBadge, { statusModifier } from '~/components/DegreeStatusBadge';
import type { DegreeProgressData, DegreeSubject } from '~/data/degree-progress-schema';
import { currentYear, nextUp, STATUS_ORDER, subjectAnchor } from '~/utils/degree';
import { getClassMaker } from '~/utils/utils';

const BLOCK = 'degree-summary';
const getClasses = getClassMaker(BLOCK);

// Fixed zone so SSR (Worker, UTC) and the browser render the same date — no hydration drift.
export const DEGREE_TIME_ZONE = 'America/Argentina/Cordoba';

type DegreeSummaryProps = {
  progress: DegreeProgressData;
  /** Computed in the loader (server clock) so render stays pure. */
  stale?: boolean;
};

function SubjectLinks({ subjects }: { subjects: DegreeSubject[] }) {
  return (
    <>
      {subjects.map((s, i) => (
        <Fragment key={s.code}>
          {i > 0 && (
            <span aria-hidden="true" className={getClasses('sep')}>
              ·
            </span>
          )}
          <a href={`#${subjectAnchor(s.code)}`} className={getClasses('code-link')} title={s.name}>
            {s.code}
          </a>
        </Fragment>
      ))}
    </>
  );
}

export default function DegreeSummary({ progress, stale = false }: DegreeSummaryProps) {
  const { formatMessage, formatNumber } = useIntl();
  const { summary } = progress;
  const year = currentYear(progress);
  const { finals, inReview } = nextUp(progress);

  return (
    <section className={getClasses()} aria-labelledby={`${BLOCK}-headline`}>
      <p id={`${BLOCK}-headline`} className={getClasses('headline')}>
        {year === null ? (
          <FormattedMessage id="DEGREE_COMPLETED" values={{ total: summary.total }} />
        ) : (
          <FormattedMessage
            id="DEGREE_HEADLINE"
            values={{
              year,
              years: progress.years.length,
              approved: summary.approved,
              total: summary.total,
              finals: finals.length,
            }}
          />
        )}
      </p>

      <p className={getClasses('meta')}>
        {summary.average !== null && (
          <>
            <span className={getClasses('average')}>
              <FormattedMessage
                id="DEGREE_AVERAGE"
                values={{ average: formatNumber(summary.average, { maximumFractionDigits: 2 }) }}
              />
            </span>
            <span aria-hidden="true" className={getClasses('sep')}>
              ·
            </span>
          </>
        )}
        <span
          className={
            stale
              ? `${getClasses('synced')} ${getClasses('synced', 'stale')}`
              : getClasses('synced')
          }
        >
          <FormattedMessage
            id="DEGREE_SYNCED"
            values={{
              date: (
                <FormattedDate
                  value={progress.syncedAt}
                  dateStyle="medium"
                  timeZone={DEGREE_TIME_ZONE}
                />
              ),
            }}
          />
          {stale && (
            <>
              {' '}
              (<FormattedMessage id="DEGREE_STALE" />)
            </>
          )}
        </span>
      </p>

      {/* One square per subject, grouped by semester — the GitHub-graph signature. The strip
          is a single image for assistive tech; the legend + sentence carry the same data. */}
      <div
        className={getClasses('strip')}
        role="img"
        aria-label={formatMessage(
          { id: 'DEGREE_STRIP_LABEL' },
          {
            approved: summary.approved,
            regular: summary.regular,
            regularityPending: summary.regularityPending,
            blocked: summary.blocked,
          }
        )}
      >
        {progress.years.flatMap((y) =>
          y.semesters.map((sem) => (
            <span key={sem.semester} className={getClasses('strip-group')}>
              {sem.subjects.map((s) => (
                <span
                  key={s.code}
                  className={`${getClasses('cell')} ${getClasses('cell', statusModifier(s.status))}`}
                  title={`${s.code} · ${s.name}`}
                />
              ))}
            </span>
          ))
        )}
      </div>

      <ul className={getClasses('legend')}>
        {STATUS_ORDER.filter((status) => summary[status] > 0).map((status) => (
          <li key={status}>
            <DegreeStatusBadge status={status} suffix={String(summary[status])} />
          </li>
        ))}
      </ul>

      {(finals.length > 0 || inReview.length > 0) && (
        <div className={getClasses('next')}>
          {finals.length > 0 && (
            <p className={getClasses('next-row')}>
              <span className={getClasses('next-label')}>
                <FormattedMessage id="DEGREE_NEXT_FINALS" />
              </span>{' '}
              <SubjectLinks subjects={finals} />
            </p>
          )}
          {inReview.length > 0 && (
            <p className={getClasses('next-row')}>
              <span className={getClasses('next-label')}>
                <FormattedMessage id="DEGREE_NEXT_REVIEW" />
              </span>{' '}
              <SubjectLinks subjects={inReview} />
            </p>
          )}
        </div>
      )}
    </section>
  );
}
