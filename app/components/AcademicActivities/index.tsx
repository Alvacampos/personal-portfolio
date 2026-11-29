import { FormattedDate, FormattedMessage, useIntl } from 'react-intl';

import DegreeStatusBadge from '~/components/DegreeStatusBadge';
import { DEGREE_TIME_ZONE } from '~/components/DegreeSummary';
import type { DegreeProgressData } from '~/data/degree-progress-schema';
import {
  currentActivities,
  parsePeriod,
  RESULT_STATUS_MESSAGE,
  subjectAnchor,
} from '~/utils/degree';
import { getClassMaker } from '~/utils/utils';

const BLOCK = 'academic-activities';
const getClasses = getClassMaker(BLOCK);

type AcademicActivitiesProps = {
  progress: DegreeProgressData;
};

// "Actividades académicas": the current term's evaluations and what each one unlocks. The
// same evaluations also hang under their subject in DegreeTree; this is the compact,
// term-at-a-glance view (§11.3).
export default function AcademicActivities({ progress }: AcademicActivitiesProps) {
  const { formatMessage, formatNumber } = useIntl();
  const { period, rows } = currentActivities(progress);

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
        <ul className={getClasses('list')}>
          {rows.map(({ subject, evaluation }, i) => {
            const { status, score } = evaluation.result;
            const open = status === 'pending' || status === 'pendingReview';
            return (
              <li key={`${subject.code}-${evaluation.name}-${i}`} className={getClasses('row')}>
                <a href={`#${subjectAnchor(subject.code)}`} className={getClasses('code')}>
                  {subject.code}
                </a>
                <span className={getClasses('name')} lang="es">
                  {evaluation.name}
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
                        {' · '}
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
      )}
    </section>
  );
}
