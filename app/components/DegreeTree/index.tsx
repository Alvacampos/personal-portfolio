import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';

import { EvaluationName } from '~/components/AcademicActivities';
import DegreeStatusBadge, { NewBadge } from '~/components/DegreeStatusBadge';
import type {
  DegreeEvaluation,
  DegreeProgressData,
  DegreeSubject,
} from '~/data/degree-progress-schema';
import {
  currentYear,
  type DegreeSemester,
  isSemesterOpenByDefault,
  RESULT_STATUS_MESSAGE,
  semesterStats,
  semesterTerm,
  subjectAnchor,
  termRange,
} from '~/utils/degree';
import { getClassMaker } from '~/utils/utils';

const BLOCK = 'degree-tree';
const getClasses = getClassMaker(BLOCK);

type DegreeTreeProps = {
  progress: DegreeProgressData;
  /** Subject codes changed since the visitor's last visit. */
  changed?: Set<string>;
};

/** "Mar – Jul 2026", or "planned · Mar – Jul 2027" for a semester not started yet (§16 C1). */
function SemesterTerm({
  progress,
  semester,
}: {
  progress: DegreeProgressData;
  semester: DegreeSemester;
}) {
  const { formatDate } = useIntl();
  const term = semesterTerm(progress, semester);
  const range = term ? termRange(term.period) : null;
  if (!term || !range) return null;
  const month = (m: number) =>
    formatDate(Date.UTC(range.year, m, 15), { month: 'short', timeZone: 'UTC' });
  const text = (
    <FormattedMessage
      id="DEGREE_TERM_RANGE"
      values={{ from: month(range.fromMonth), to: month(range.toMonth), year: range.year }}
    />
  );
  return (
    <span className={getClasses('hint')}>
      {term.planned ? <FormattedMessage id="DEGREE_TERM_PLANNED" values={{ range: text }} /> : text}
    </span>
  );
}

/** Tiny passed/total bar next to a year or semester count (§16 C4). Decorative. */
function MiniBar({ approved, total }: { approved: number; total: number }) {
  const style = { '--progress': `${total ? (approved / total) * 100 : 0}%` } as CSSProperties;
  return <span className={getClasses('bar')} style={style} aria-hidden="true" />;
}

function EvaluationChip({ evaluation }: { evaluation: DegreeEvaluation }) {
  const { formatMessage, formatNumber } = useIntl();
  const { status, score } = evaluation.result;
  const result =
    status === 'approved' && score !== null
      ? formatMessage(
          { id: 'DEGREE_SCORE' },
          { score: formatNumber(score, { maximumFractionDigits: 2 }) }
        )
      : formatMessage({ id: RESULT_STATUS_MESSAGE[status] });
  return (
    <li className={`${getClasses('chip')} ${getClasses('chip', status)}`}>
      <EvaluationName name={evaluation.name} />
      <span className={getClasses('chip-result')}>
        {status === 'approved' && <span aria-hidden="true">✓ </span>}
        {result}
      </span>
    </li>
  );
}

function SubjectRow({ subject, isNew }: { subject: DegreeSubject; isNew: boolean }) {
  const { formatMessage, formatNumber } = useIntl();
  return (
    <li id={subjectAnchor(subject.code)} className={getClasses('subject')} tabIndex={-1}>
      <div className={getClasses('subject-row')}>
        <span className={getClasses('code')}>{subject.code}</span>
        <span className={getClasses('name')}>
          <span lang="es">{subject.name}</span> {isNew && <NewBadge />}
        </span>
        <span className={getClasses('status')}>
          <DegreeStatusBadge status={subject.status} officialStatus={subject.officialStatus} />
          {subject.status === 'approved' && subject.finalGrade?.grade != null && (
            // A filled pill, so a final never reads like a partial (§16 C2).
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
        {subject.evaluations.length > 0 && (
          <ul
            className={getClasses('chips')}
            aria-label={formatMessage({ id: 'DEGREE_EVALUATIONS_LABEL' })}
          >
            {subject.evaluations.map((evaluation, i) => (
              <EvaluationChip key={`${evaluation.name}-${i}`} evaluation={evaluation} />
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

export default function DegreeTree({ progress, changed = new Set<string>() }: DegreeTreeProps) {
  const { formatNumber } = useIntl();
  const rootRef = useRef<HTMLElement>(null);
  const [allOpen, setAllOpen] = useState(false);
  const activeYear = currentYear(progress);

  // "Next up" / activity links (`#subject-aa`) may point into a collapsed <details>. Open the
  // chain, scroll, and move focus there so keyboard + screen-reader users land too (§16 E2).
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
      target.focus({ preventScroll: true });
    };
    reveal();
    window.addEventListener('hashchange', reveal);
    return () => window.removeEventListener('hashchange', reveal);
  }, []);

  const toggleAll = () => {
    const next = !allOpen;
    rootRef.current?.querySelectorAll('details').forEach((d) => {
      d.open = next;
    });
    setAllOpen(next);
  };

  return (
    <section ref={rootRef} className={getClasses()} aria-labelledby={`${BLOCK}-title`}>
      <div className={getClasses('heading')}>
        <h2 id={`${BLOCK}-title`} className={getClasses('title')}>
          <FormattedMessage id="DEGREE_PLAN_TITLE" />
        </h2>
        <button type="button" className={getClasses('toggle-all')} onClick={toggleAll}>
          <FormattedMessage id={allOpen ? 'DEGREE_COLLAPSE_ALL' : 'DEGREE_EXPAND_ALL'} />
        </button>
      </div>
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
                    <MiniBar approved={approved} total={subjects.length} />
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
                            <SemesterTerm progress={progress} semester={sem} />
                            <span className={getClasses('count')}>
                              <MiniBar approved={stats.approved} total={stats.total} />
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
                              <SubjectRow key={s.code} subject={s} isNew={changed.has(s.code)} />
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
