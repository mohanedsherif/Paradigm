import { useTranslation } from 'react-i18next';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
import { useOnboarding } from '../OnboardingProvider.jsx';
import { getProductTourForRole } from '../config/tourRegistry.js';

export function WelcomeModal() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const onboarding = useOnboarding();
  if (!onboarding?.showWelcome || !user) return null;

  const tour = getProductTourForRole(user.role);

  return (
    <div className="onboarding-welcome-backdrop" role="presentation">
      <div className="onboarding-welcome-modal" role="dialog" aria-modal="true" aria-labelledby="onboarding-welcome-title">
        <p className="onboarding-eyebrow">{t('onboarding.welcome.eyebrow', 'Welcome to Paradigm')}</p>
        <h2 id="onboarding-welcome-title">{t('onboarding.welcome.title', 'Welcome to Paradigm 👋')}</h2>
        <p className="onboarding-welcome-body">{t('onboarding.welcome.body', "Let's get you familiar with your workspace. We'll show you the most important features for your role and how to complete your daily work.")}</p>
        {tour ? <p className="onboarding-welcome-estimate">{t('onboarding.welcome.estimate', 'Estimated tour: {{minutes}} minutes', { minutes: tour.estimatedMinutes })}</p> : null}
        <div className="onboarding-welcome-actions">
          <button type="button" className="secondary-button" onClick={onboarding.dismissWelcome}>
            {t('onboarding.welcome.exploreMyself', 'Explore Myself')}
          </button>
          {tour ? (
            <button type="button" className="primary-button" onClick={onboarding.startWelcomeTour}>
              {t('onboarding.welcome.startTour', 'Start Tour')}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
