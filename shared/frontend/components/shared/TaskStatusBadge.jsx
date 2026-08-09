import { useTranslation } from 'react-i18next';

// Single source of truth for the Studio task-status vocabulary (spec: New, Unassigned,
// Assigned, In Progress, Waiting for Information, Review, Changes Requested, Ready for
// Delivery, Completed, Cancelled). Reuses the existing .studio-chip-- classes so these
// badges match the ones already shown on the Tasks / Team Tasks pages.
const STATUS_CLASS = {
  unassigned: 'studio-chip--pending',
  assigned: 'studio-chip--assigned',
  in_progress: 'studio-chip--in-progress',
  ready_for_review: 'studio-chip--ready-for-review',
  changes_requested: 'studio-chip--changes-requested',
  ready_for_delivery: 'studio-chip--ready-for-delivery',
  completed: 'studio-chip--completed',
  cancelled: 'studio-chip--cancelled'
};

const STATUS_FALLBACK_LABEL = {
  unassigned: 'Unassigned',
  assigned: 'Assigned',
  in_progress: 'In Progress',
  ready_for_review: 'Review',
  changes_requested: 'Changes Requested',
  ready_for_delivery: 'Ready for Delivery',
  completed: 'Completed',
  cancelled: 'Cancelled'
};

export function TaskStatusBadge({ status }) {
  const { t } = useTranslation();
  const key = STATUS_CLASS[status] ? status : 'assigned';
  return (
    <span className={`studio-chip ${STATUS_CLASS[key]}`}>
      {t(`studioDashboard.status.${key}`, STATUS_FALLBACK_LABEL[key])}
    </span>
  );
}
