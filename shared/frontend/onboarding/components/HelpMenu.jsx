import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
import { useOnboarding } from '../OnboardingProvider.jsx';

const STATUS_MARK = { completed: '✓', in_progress: '●', dismissed: '○', not_started: '○' };

function GuideRow({ guide, status, onLaunch }) {
  const { t } = useTranslation();
  return (
    <button type="button" className="onboarding-help-guide-row" onClick={() => onLaunch(guide.key)}>
      <span className={`onboarding-status-mark onboarding-status-mark--${status}`} aria-hidden="true">{STATUS_MARK[status] || STATUS_MARK.not_started}</span>
      <span>{t(guide.titleKey, { defaultValue: guide.title })}</span>
    </button>
  );
}

export function HelpMenu() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const onboarding = useOnboarding();
  const [query, setQuery] = useState('');

  const guides = useMemo(() => {
    if (!onboarding) return [];
    const list = [...(onboarding.productTour ? [onboarding.productTour] : []), ...onboarding.workflowGuides];
    const needle = query.trim().toLowerCase();
    if (!needle) return list;
    return list.filter((guide) => `${guide.title} ${guide.description}`.toLowerCase().includes(needle));
  }, [onboarding, query]);

  if (!user || !onboarding) return null;

  const pageGuide = onboarding.pageGuides[0] || null;

  function launch(guideKey) {
    onboarding.startGuide(guideKey);
    document.activeElement?.blur?.();
    document.querySelector('.onboarding-help-menu[open]')?.removeAttribute('open');
  }

  return (
    <details className="portal-profile-menu onboarding-help-menu" data-tour="help-menu">
      <summary aria-label={t('onboarding.help.openMenu', 'Help')} title={t('onboarding.help.openMenu', 'Help')}>
        <span aria-hidden="true">?</span>
        <span className="onboarding-help-summary-label">{t('onboarding.help.label', 'Help')}</span>
      </summary>
      <div className="portal-profile-menu__panel onboarding-help-panel">
        <p className="onboarding-help-title">{t('onboarding.help.title', 'Help & Tutorials')}</p>
        <input
          type="search"
          className="onboarding-help-search"
          placeholder={t('onboarding.help.searchPlaceholder', 'Search guides…')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label={t('onboarding.help.searchPlaceholder', 'Search guides…')}
        />

        {onboarding.checklist.total ? (
          <div className="onboarding-help-section">
            <p className="onboarding-help-section-label">{t('onboarding.help.gettingStarted', 'Getting Started')}</p>
            <div className="onboarding-checklist-progress">
              <div className="onboarding-checklist-progress-track"><div className="onboarding-checklist-progress-fill" style={{ width: `${onboarding.checklist.percentComplete}%` }} /></div>
              <span>{t('onboarding.checklist.summary', '{{completed}} of {{total}} completed', onboarding.checklist)}</span>
            </div>
            {onboarding.checklist.items.map((item) => (
              <button key={item.key} type="button" className="onboarding-help-guide-row" onClick={() => launch(item.key)}>
                <span className={`onboarding-status-mark onboarding-status-mark--${item.status}`} aria-hidden="true">{STATUS_MARK[item.status] || STATUS_MARK.not_started}</span>
                <span>{t(item.titleKey, { defaultValue: item.title })}</span>
              </button>
            ))}
          </div>
        ) : null}

        <div className="onboarding-help-section">
          <p className="onboarding-help-section-label">{t('onboarding.help.workflows', 'Workflows')}</p>
          {guides.length ? guides.map((guide) => (
            <GuideRow key={guide.key} guide={guide} status={onboarding.progress[guide.key]?.status || 'not_started'} onLaunch={launch} />
          )) : <p className="onboarding-help-empty">{t('onboarding.help.noResults', 'No guides match your search.')}</p>}
        </div>

        <div className="onboarding-help-section onboarding-help-actions">
          {pageGuide ? (
            <button type="button" onClick={() => launch(pageGuide.key)}>{t('onboarding.help.learnThisPage', 'Learn This Page')}</button>
          ) : null}
          {onboarding.productTour ? (
            <button type="button" onClick={() => launch(onboarding.productTour.key)}>{t('onboarding.help.restartTour', 'Restart Product Tour')}</button>
          ) : null}
          <button type="button" onClick={() => { window.location.href = 'mailto:'; }}>{t('onboarding.help.contactIt', 'Contact IT / Support')}</button>
        </div>
      </div>
    </details>
  );
}
