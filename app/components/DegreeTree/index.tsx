import { useEffect, useRef } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';

import DegreeStatusBadge from '~/components/DegreeStatusBadge';
import type {
  DegreeEvaluation,
  DegreeProgressData,
  DegreeSubject,
} from '~/data/degree-progress-schema';
import {
  currentYear,
  isSemesterOpenByDefault,
  RESULT_STATUS_MESSAGE,
  semesterStats,
  subjectAnchor,
} from '~/utils/degree';
import { getClassMaker } from '~/utils/utils';

const BLOCK = 'degree-tree';
const getClasses = getClassMaker(BLOCK);

type DegreeTreeProps = {
  progress: DegreeProgressData;
};

function EvaluationResult({ evaluation }: { evaluation: DegreeEvaluation }) {
  const { formatMessage, formatNumber } = useIntl();
  const { status, score } = evaluation.result;
  const text =
    status === 'approved' && score !== null
      ? formatMessage(
          { id: 'DEGREE_SCORE' },
          { score: formatNumber(score, { maximumFractionDigits: 2 }) }
        )
      : formatMessage({ id: RESULT_STATUS_MESSAGE[status] });
  return (
    <span className={`${getClasses('result')} ${getClasses('result', status)}`}>
      {status === 'approved' && <span aria-hidden="true">✓ </span>}
      {text}
      {status === 'approved' && score !== null && (
        <span className={getClasses('sr-only')}>
          {' '}
          ({formatMessage({ id: RESULT_STATUS_MESSAGE.approved })})
        </span>
      )}
    </span>
  );
}

function SubjectRow({ subject }: { subject: DegreeSubject }) {
  const { formatNumber } = useIntl();
  return (
    <li id={subjectAnchor(subject.code)} className={getClasses('subject')}>
      <div className={getClasses('subject-row')}>
        <span className={getClasses('code')}>{subject.code}</span>
        <span className={getClasses('name')} lang="es">
          {subject.name}
        </span>
        <span className={getClasses('status')}>
          <DegreeStatusBadge status={subject.status} officialStatus={subject.officialStatus} />
          {subject.status === 'approved' && subject.finalGrade?.grade != null && (
            <span className={getClasses('grade')}>
              <FormattedMessage
                id="DEGREE_FINAL_GRADE"
                values={{
                  grade: formatNumber(subject.finalGrade.grade, { maximumFractionDigits: 2 }),
                }}
              />
            </span>
          )}
        </span>
      </div>
      {subject.evaluations.length > 0 && (
        <ul className={getClasses('evaluations')}>
          {subject.evaluations.map((evaluation, i) => (
            <li key={`${evaluation.name}-${i}`} className={getClasses('evaluation')}>
              <span className={getClasses('evaluation-name')} lang="es">
                {evaluation.name}
              </span>
              <EvaluationResult evaluation={evaluation} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export default function DegreeTree({ progress }: DegreeTreeProps) {
  const { formatNumber } = useIntl();
  const rootRef = useRef<HTMLElement>(null);
  const activeYear = currentYear(progress);

  // "Next up" links (`#subject-aa`) may point into a collapsed <details>. Browsers don't
  // reliably auto-open ancestors on fragment navigation, so open the chain and scroll.
  useEffect(() => {
    const reveal = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id) return;
      const target = document.getElementById(id);
      if (!target || !rootRef.current?.contains(target)) return;
      for (
        let d = target.parentElement?.closest('details');
        d;
        d = d.parentElement?.closest('details')
      ) {
        d.open = true;
      }
      target.scrollIntoView({ block: 'center' });
    };
    reveal();
    window.addEventListener('hashchange', reveal);
    return () => window.removeEventListener('hashchange', reveal);
  }, []);

  return (
    <section ref={rootRef} className={getClasses()} aria-labelledby={`${BLOCK}-title`}>
      <h2 id={`${BLOCK}-title`} className={getClasses('title')}>
        <FormattedMessage id="DEGREE_PLAN_TITLE" />
      </h2>
      <ul className={getClasses('years')}>
        {progress.years.map((y) => {
          const subjects = y.semesters.flatMap((s) => s.subjects);
          const approved = subjects.filter((s) => s.status === 'approved').length;
          const allBlocked = subjects.every((s) => s.status === 'blocked');
          return (
            <li key={y.year} className={getClasses('year')}>
              <details open={y.year === activeYear} className={getClasses('node')}>
                <summary className={getClasses('summary')}>
                  <span className={getClasses('summary-title')}>
                    <FormattedMessage id="DEGREE_YEAR" values={{ year: y.year }} />
                  </span>
                  <span className={getClasses('count')}>
                    <FormattedMessage
                      id="DEGREE_PASSED_COUNT"
                      values={{ approved, total: subjects.length }}
                    />
                  </span>
                  {allBlocked && y.year > 1 && (
                    <span className={getClasses('hint')}>
                      <FormattedMessage id="DEGREE_UNLOCKS_AFTER" values={{ year: y.year - 1 }} />
                    </span>
                  )}
                </summary>
                <ul className={getClasses('semesters')}>
                  {y.semesters.map((sem) => {
                    const stats = semesterStats(sem);
                    return (
                      <li key={sem.semester} className={getClasses('semester')}>
                        <details open={isSemesterOpenByDefault(sem)} className={getClasses('node')}>
                          <summary className={getClasses('summary')}>
                            <span className={getClasses('summary-title')}>
                              <FormattedMessage
                                id="DEGREE_SEMESTER"
                                values={{ semester: sem.semester }}
                              />
                            </span>
                            <span className={getClasses('hint')}>
                              <FormattedMessage
                                id="DEGREE_SEMESTER_MONTHS"
                                values={{ months: progress.plan.monthsPerSemester }}
                              />
                            </span>
                            <span className={getClasses('count')}>
                              <FormattedMessage
                                id="DEGREE_PASSED_COUNT"
                                values={{ approved: stats.approved, total: stats.total }}
                              />
                              {stats.allApproved && <span aria-hidden="true"> ✓</span>}
                            </span>
                            {stats.average !== null && (
                              <span className={getClasses('hint')}>
                                <FormattedMessage
                                  id="DEGREE_SEMESTER_AVERAGE"
                                  values={{
                                    average: formatNumber(stats.average, {
                                      maximumFractionDigits: 1,
                                    }),
                                  }}
                                />
                              </span>
                            )}
                          </summary>
                          <ul className={getClasses('subjects')}>
                            {sem.subjects.map((s) => (
                              <SubjectRow key={s.code} subject={s} />
                            ))}
                          </ul>
                        </details>
                      </li>
                    );
                  })}
                </ul>
              </details>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
