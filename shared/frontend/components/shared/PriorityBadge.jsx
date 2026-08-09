import { useTranslation } from 'react-i18next';

const PRIORITY_CLASS = {
  low: 'studio-chip--priority-low',
  normal: 'studio-chip--priority-medium',
  medium: 'studio-chip--priority-medium',
  high: 'studio-chip--priority-high',
  urgent: 'studio-chip--priority-urgent'
};

const PRIORITY_FALLBACK_LABEL = {
  low: 'Low',
  normal: 'Normal',
  medium: 'Normal',
  high: 'High',
  urgent: 'Urgent'
};

export function PriorityBadge({ priority }) {
  const { t } = useTranslation();
  const key = String(priority || 'normal').toLowerCase();
  const className = PRIORITY_CLASS[key] || PRIORITY_CLASS.normal;
  const label = PRIORITY_FALLBACK_LABEL[key] || PRIORITY_FALLBACK_LABEL.normal;
  return (
    <span className={`studio-chip ${className}`}>
      {t(`studioDashboard.priority.${key}`, label)}
    </span>
  );
}
