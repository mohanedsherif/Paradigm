import { useTranslation } from 'react-i18next';

export function LoadingState({ label }) {
  const { t } = useTranslation();
  return (
    <main className="portal-center">
      <div className="loading-state">
        <span className="loading-dot" />
        <strong>{label || t('common.loading')}</strong>
      </div>
    </main>
  );
}
