import { Fragment } from 'react';
import { FormattedDate, FormattedMessage, FormattedRelativeTime, useIntl } from 'react-intl';

import DegreeStatusBadge, { statusModifier } from '~/components/DegreeStatusBadge';
import type { DegreeProgressData, DegreeSubject } from '~/data/degree-progress-schema';
import {
  currentYear,
  type DegreeSyncState,
  nextUp,
  plannedCompletion,
  STATUS_ORDER,
  subjectAnchor,
} from '~/utils/degree';
import { getClassMaker } from '~/utils/utils';

const BLOCK = 'degree-summary';
const getClasses = getClassMaker(BLOCK);

// Fixed zone so SSR (Worker, UTC) and the browser render the same date — no hydration drift.
export const DEGREE_TIME_ZONE = 'America/Argentina/Cordoba';

type DegreeSummaryProps = {
  progress: DegreeProgressData;
  /** Where the data came from — see DegreeSyncState. */
  sync?: DegreeSyncState;
  /** ISO time the shown data was read from UBP (defaults to the snapshot's syncedAt). */
  fetchedAt?: string | null;
  /** Client time the live view arrived (for the relative "checked … ago"). */
  receivedAt?: number;
  /** A background re-read is in flight (data stays on screen). */
  refreshing?: boolean;
  /** Subjects changed since this browser's last visit. */
  changes?: number;
};

const SYNC_MESSAGE: Record<DegreeSyncState, string> = {
  syncing: 'DEGREE_SYNC_SYNCING',
  live: 'DEGREE_SYNC_LIVE',
  error: 'DEGREE_SYNC_ERROR',
  blocked: 'DEGREE_SYNC_BLOCKED',
  disabled: 'DEGREE_SYNC_DISABLED',
  unrecognized: 'DEGREE_SYNC_UNRECOGNIZED',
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
          {/* Full name first, code as a tag (§16 E1). */}
          <a href={`#${subjectAnchor(s.code)}`} className={getClasses('subject-link')}>
            <span lang="es">{s.name}</span> <span className={getClasses('code')}>{s.code}</span>
          </a>
        </Fragment>
      ))}
    </>
  );
}

export default function DegreeSummary({
  progress,
  sync = 'live',
  fetchedAt = null,
  receivedAt = 0,
  refreshing = false,
  changes = 0,
}: DegreeSummaryProps) {
  const { formatMessage, formatNumber, formatDate } = useIntl();
  const { summary } = progress;
  const absolute = (iso: string) =>
    formatDate(iso, { dateStyle: 'medium', timeStyle: 'short', timeZone: DEGREE_TIME_ZONE });
  const year = currentYear(progress);
  const { finals, inReview } = nextUp(progress);
  const completion = year === null ? null : plannedCompletion(progress);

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
        {completion && (
          <>
            <span className={getClasses('completion')}>
              <FormattedMessage
                id="DEGREE_PLANNED_COMPLETION"
                values={{
                  date: (
                    <FormattedDate
                      value={Date.UTC(completion.year, completion.month, 15)}
                      month="short"
                      year="numeric"
                      timeZone="UTC"
                    />
                  ),
                }}
              />
            </span>
            <span aria-hidden="true" className={getClasses('sep')}>
              ·
            </span>
          </>
        )}
        {/* Live status; polite live region so the Syncing → Live swap is announced. */}
        <span
          className={`${getClasses('synced')} ${getClasses('synced', sync)}`}
          role="status"
          aria-live="polite"
        >
          {(sync === 'syncing' || refreshing) && (
            <span className={getClasses('pulse')} aria-hidden="true" />
          )}
          <FormattedMessage
            id={SYNC_MESSAGE[sync]}
            values={{
              date:
                sync === 'live' && fetchedAt && receivedAt ? (
                  // Client-only (the live read happens after hydration), so a relative time
                  // can't drift between SSR and hydration. Absolute time on hover.
                  <span title={absolute(fetchedAt)}>
                    <FormattedRelativeTime
                      value={Math.min(0, Math.round((Date.parse(fetchedAt) - receivedAt) / 1000))}
                      numeric="auto"
                      updateIntervalInSeconds={10}
                    />
                  </span>
                ) : (
                  <FormattedDate
                    value={fetchedAt ?? progress.syncedAt}
                    dateStyle="medium"
                    timeStyle="short"
                    timeZone={DEGREE_TIME_ZONE}
                  />
                ),
            }}
          />
        </span>
      </p>

      {changes > 0 && (
        <p className={getClasses('changes')}>
          <span className={getClasses('new-dot')} aria-hidden="true" />
          <FormattedMessage id="DEGREE_CHANGES_SINCE_VISIT" values={{ count: changes }} />
        </p>
      )}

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
          y.semesters.map((sem, i) => (
            // Labelled groups (S1 · S2 · S3) with a wider gap between years (§16 B3).
            <span
              key={sem.semester}
              className={
                i === 0 && y.year > 1
                  ? `${getClasses('strip-group')} ${getClasses('strip-group', 'new-year')}`
                  : getClasses('strip-group')
              }
            >
              <span className={getClasses('strip-cells')}>
                {sem.subjects.map((s) => (
                  <span
                    key={s.code}
                    className={`${getClasses('cell')} ${getClasses('cell', statusModifier(s.status))}`}
                    title={`${s.code} · ${s.name}`}
                  />
                ))}
              </span>
              <span className={getClasses('strip-label')}>
                <FormattedMessage id="DEGREE_SEMESTER_SHORT" values={{ semester: sem.semester }} />
              </span>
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
