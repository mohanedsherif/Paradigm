import { useTranslation } from 'react-i18next';

export function EmptyState({ title, message }) {
  const { t } = useTranslation();
  return (
    <div className="empty-state">
      <strong>{title || t('empty.defaultTitle')}</strong>
      <p>{message || t('empty.defaultMessage')}</p>
    </div>
  );
}
