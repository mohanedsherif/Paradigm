import { useTranslation } from 'react-i18next';

export function StatusBadge({ status, label }) {
  const { t } = useTranslation();
  const isOnline = status === 'online';
  const isChecking = status === 'checking';

  return (
    <div className="status-card">
      <span className={`dot ${isChecking ? 'checking' : isOnline ? 'online' : 'offline'}`} />
      <div>
        <strong>{label || t('statusBadge.apiConnection')}</strong>
        <p>{t(`connectionStatus.${String(status || '').toUpperCase()}`, { defaultValue: status })}</p>
      </div>
    </div>
  );
}
