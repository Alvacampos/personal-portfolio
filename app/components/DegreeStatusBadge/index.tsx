import { useIntl } from 'react-intl';

import type { DegreeSubjectStatus } from '~/data/degree-progress-schema';
import { SUBJECT_STATUS_MESSAGE } from '~/utils/degree';
import { getClassMaker } from '~/utils/utils';

const BLOCK = 'degree-status';
const getClasses = getClassMaker(BLOCK);

export const statusModifier = (status: DegreeSubjectStatus) =>
  status === 'regularityPending' ? 'regularity-pending' : status;

type DegreeStatusBadgeProps = {
  status: DegreeSubjectStatus;
  /** Official UBP wording, exposed as a tooltip next to the plain-language label. */
  officialStatus?: string | null;
  /** Appended after the label, e.g. a count in the legend. */
  suffix?: string;
};

// Status = icon SHAPE + text + colour (never colour alone — §12.3): filled ● passed,
// ◕ final pending, ◑ in review, ○ not started.
export default function DegreeStatusBadge({
  status,
  officialStatus = null,
  suffix = '',
}: DegreeStatusBadgeProps) {
  const { formatMessage } = useIntl();
  const label = formatMessage({ id: SUBJECT_STATUS_MESSAGE[status] });
  return (
    <span
      className={`${getClasses()} ${getClasses('', statusModifier(status))}`}
      title={officialStatus && officialStatus !== label ? officialStatus : undefined}
    >
      <span className={getClasses('icon')} aria-hidden="true" />
      <span className={getClasses('label')}>
        {label}
        {suffix && <span className={getClasses('suffix')}>{suffix}</span>}
      </span>
    </span>
  );
}

/** "New" tag for subjects that changed since the visitor's last visit (§18). */
export function NewBadge() {
  const { formatMessage } = useIntl();
  return (
    <span className="degree-new-badge" title={formatMessage({ id: 'DEGREE_NEW_HINT' })}>
      {formatMessage({ id: 'DEGREE_NEW' })}
    </span>
  );
}
