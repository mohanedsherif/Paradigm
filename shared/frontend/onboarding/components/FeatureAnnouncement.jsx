import { useTranslation } from 'react-i18next';
import { completeOnboardingGuide } from '@shared/services/api.js';
import { useOnboarding } from '../OnboardingProvider.jsx';

// Reusable one-time "New Feature" banner. Pass a stable, versioned
// featureKey (e.g. "media-search-v1") — once the viewer dismisses or
// acknowledges it, it is stored server-side under guide key
// `feature:<featureKey>` and never shown again. Bumping the version in the
// featureKey re-introduces the announcement for a new release.
export function FeatureAnnouncement({ featureKey, titleKey, title, messageKey, message, onShowMe }) {
  const { t } = useTranslation();
  const onboarding = useOnboarding();
  if (!onboarding?.loaded) return null;

  const guideKey = `feature:${featureKey}`;
  const status = onboarding.progress[guideKey]?.status;
  if (status === 'completed' || status === 'dismissed') return null;

  function acknowledge() {
    void completeOnboardingGuide(guideKey, { guideVersion: 1 }).then(() => onboarding.refresh()).catch(() => {});
  }

  return (
    <div className="onboarding-feature-announcement" role="status">
      <span className="onboarding-feature-badge">{t('onboarding.feature.badge', 'NEW')}</span>
      <div className="onboarding-feature-copy">
        <strong>{t(titleKey, { defaultValue: title })}</strong>
        <p>{t(messageKey, { defaultValue: message })}</p>
      </div>
      <div className="onboarding-feature-actions">
        {onShowMe ? <button type="button" className="text-button" onClick={() => { onShowMe(); acknowledge(); }}>{t('onboarding.feature.showMe', 'Show Me')}</button> : null}
        <button type="button" className="text-button" onClick={acknowledge}>{t('onboarding.feature.gotIt', 'Got It')}</button>
      </div>
    </div>
  );
}
