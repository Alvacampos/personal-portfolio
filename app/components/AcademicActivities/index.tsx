import { FormattedDate, FormattedMessage, useIntl } from 'react-intl';

import DegreeStatusBadge, { NewBadge } from '~/components/DegreeStatusBadge';
import { DEGREE_TIME_ZONE } from '~/components/DegreeSummary';
import type { DegreeProgressData } from '~/data/degree-progress-schema';
import {
  activitiesDigest,
  activityUrgency,
  currentActivities,
  evaluationLabel,
  parsePeriod,
  RESULT_STATUS_MESSAGE,
  sortActivities,
  subjectAnchor,
} from '~/utils/degree';
import { getClassMaker } from '~/utils/utils';

const BLOCK = 'academic-activities';
const getClasses = getClassMaker(BLOCK);

type AcademicActivitiesProps = {
  progress: DegreeProgressData;
  /** Subject codes changed since the visitor's last visit. */
  changed?: Set<string>;
};

/** "Ev. Parcial N° 1" → "Partial 1" / "Parcial 1"; the raw UBP name stays as a tooltip. */
export function EvaluationName({ name }: { name: string }) {
  const label = evaluationLabel(name);
  return label ? (
    <span title={name}>
      <FormattedMessage id={label.id} values={{ number: label.number }} />
    </span>
  ) : (
    <span lang="es">{name}</span>
  );
}

// "Actividades académicas": the current term's evaluations and what each one unlocks, most
// actionable first (§16 A1–A5). The same evaluations also appear as chips in DegreeTree.
export default function AcademicActivities({
  progress,
  changed = new Set<string>(),
}: AcademicActivitiesProps) {
  const { formatMessage, formatNumber } = useIntl();
  const { period, rows: unsorted } = currentActivities(progress);
  const rows = sortActivities(unsorted);
  const digest = activitiesDigest(rows);

  return (
    <section className={getClasses()} aria-labelledby={`${BLOCK}-title`}>
      <h2 id={`${BLOCK}-title`} className={getClasses('title')}>
        <FormattedMessage id="DEGREE_ACTIVITIES_TITLE" />
      </h2>
      {period && (
        <p className={getClasses('lead')}>
          <FormattedMessage
            id="DEGREE_ACTIVITIES_LEAD"
            values={{ period: formatMessage({ id: 'DEGREE_PERIOD' }, parsePeriod(period)) }}
          />
        </p>
      )}
      {rows.length === 0 ? (
        <p className={getClasses('empty')}>
          <FormattedMessage id="DEGREE_ACTIVITIES_EMPTY" />
        </p>
      ) : (
        <>
          <p className={getClasses('digest')}>
            <FormattedMessage
              id="DEGREE_ACTIVITIES_DIGEST"
              values={{ awaiting: digest.awaiting, graded: digest.graded }}
            />
            {digest.average !== null && (
              <>
                <span aria-hidden="true" className={getClasses('sep')}>
                  ·
                </span>
                <FormattedMessage
                  id="DEGREE_ACTIVITIES_AVERAGE"
                  values={{
                    average: formatNumber(digest.average, { maximumFractionDigits: 1 }),
                  }}
                />
              </>
            )}
          </p>
          <ul className={getClasses('list')}>
            {rows.map((row, i) => {
              const { subject, evaluation } = row;
              const { status, score } = evaluation.result;
              const open = status === 'pending' || status === 'pendingReview';
              const done = activityUrgency(row) === 2;
              return (
                <li
                  key={`${subject.code}-${evaluation.name}-${i}`}
                  className={
                    done ? `${getClasses('row')} ${getClasses('row', 'done')}` : getClasses('row')
                  }
                >
                  <a href={`#${subjectAnchor(subject.code)}`} className={getClasses('subject')}>
                    <span className={getClasses('subject-name')} lang="es">
                      {subject.name}
                    </span>
                    <span className={getClasses('code')}>{subject.code}</span>
                    {changed.has(subject.code) && <NewBadge />}
                  </a>
                  <span className={getClasses('evaluation')}>
                    <EvaluationName name={evaluation.name} />
                  </span>
                  <span className={getClasses('outcome')}>
                    <span className={`${getClasses('result')} ${getClasses('result', status)}`}>
                      {status === 'approved' && score !== null ? (
                        <>
                          <span aria-hidden="true">✓ </span>
                          <FormattedMessage
                            id="DEGREE_SCORE"
                            values={{ score: formatNumber(score, { maximumFractionDigits: 2 }) }}
                          />
                        </>
                      ) : (
                        <FormattedMessage id={RESULT_STATUS_MESSAGE[status]} />
                      )}
                      {open && evaluation.window.to && (
                        <span className={getClasses('closes')}>
                          <span className={getClasses('closes-sep')}> · </span>
                          <FormattedMessage
                            id="DEGREE_CLOSES"
                            values={{
                              date: (
                                <FormattedDate
                                  value={`${evaluation.window.to}T12:00:00Z`}
                                  day="numeric"
                                  month="short"
                                  timeZone={DEGREE_TIME_ZONE}
                                />
                              ),
                            }}
                          />
                        </span>
                      )}
                    </span>
                    <span className={getClasses('unlocks')}>
                      <span aria-hidden="true" className={getClasses('arrow')}>
                        →
                      </span>
                      <DegreeStatusBadge
                        status={subject.status}
                        officialStatus={subject.officialStatus}
                      />
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
