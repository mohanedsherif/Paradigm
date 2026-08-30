import { useTranslation } from 'react-i18next';

export function ErrorState({ message, onRetry }) {
  const { t } = useTranslation();
  return (
    <div className="error-state state-card">
      <strong>{t('common.errorTitle', 'Something went wrong')}</strong>
      <p>{message || t('common.errorMessage', 'This section could not load right now.')}</p>
      {onRetry ? (
        <button type="button" className="secondary-button" onClick={onRetry}>
          {t('common.retry', 'Retry')}
        </button>
      ) : null}
    </div>
  );
}
