import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
import { getPortalResource } from '@shared/services/api.js';
import { ParadigmLogoLockup } from '../ParadigmLogoLockup.jsx';
import { RoleBadge } from './RoleBadge.jsx';
import { LanguageSwitcher } from '@app/components/PreferenceSwitchers.jsx';
import { NotificationBell } from '@app/components/NotificationBell.jsx';
import {
  translatePortalBreadcrumb,
  translatePortalNavigation,
  translatePortalSection,
  translatePortalTitle
} from '@app/i18n/portal.js';
import { useLocaleFormat } from '@app/i18n/format.js';

function NavIcon({ label }) {
  const lower = label.toLowerCase();
  const icon = lower.includes('dashboard') ? 'grid'
    : lower.includes('team') || lower.includes('task') ? 'tasks'
      : lower.includes('ticket') ? 'ticket'
      : lower.includes('assign') ? 'spark'
        : lower.includes('reassign') ? 'shuffle'
          : lower.includes('media') ? 'media'
            : lower.includes('progress') ? 'chart'
              : lower.includes('review') ? 'eye'
                : lower.includes('log') ? 'list'
                  : lower.includes('upload') ? 'upload'
                    : lower.includes('metadata') ? 'sliders'
                      : lower.includes('publish') ? 'send'
                        : lower.includes('note') ? 'note'
                          : lower.includes('user') ? 'user'
                            : lower.includes('role') || lower.includes('permission') ? 'shield'
                              : lower.includes('security') || lower.includes('password') || lower.includes('2fa') ? 'lock'
                                : lower.includes('integration') || lower.includes('microsoft') || lower.includes('google') ? 'plug'
                                  : 'circle';

  return (
    <svg aria-hidden="true" className="portal-nav-icon" viewBox="0 0 24 24">
      {icon === 'grid' ? <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" /> : null}
      {icon === 'tasks' ? <path d="M9 6h11M9 12h11M9 18h11M4 6l1.5 1.5L7.5 5M4 12l1.5 1.5L7.5 11M4 18l1.5 1.5L7.5 17" /> : null}
      {icon === 'ticket' ? <path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3a2 2 0 0 0 0-4V7ZM9 9h6M9 15h6" /> : null}
      {icon === 'spark' ? <path d="M12 4l1.6 3.9L17 9.5l-3.4 1.6L12 15l-1.6-3.9L7 9.5l3.4-1.6L12 4ZM19 16l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8.8-1.9ZM6 15l1 2.5L9.5 18 7 19l-1 2.5L5 19l-2.5-1 2.5-.5L6 15Z" /> : null}
      {icon === 'shuffle' ? <path d="M16 4h4v4M20 4l-6 6M4 7h5l3 3M20 20h-4v-4M20 20l-6-6M4 17h5l3-3" /> : null}
      {icon === 'media' ? <path d="M4 6h16v12H4zM8 10a1.5 1.5 0 1 0 0 .01ZM20 15l-4.5-4.5L9 17" /> : null}
      {icon === 'chart' ? <path d="M4 19h16M7 15l3-3 3 2 4-6" /> : null}
      {icon === 'eye' ? <path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12ZM12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" /> : null}
      {icon === 'user' ? <path d="M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4Zm-7 8a7 7 0 0 1 14 0" /> : null}
      {icon === 'shield' ? <path d="M12 3 5 6v5c0 4.4 2.8 8.4 7 10 4.2-1.6 7-5.6 7-10V6z" /> : null}
      {icon === 'lock' ? <path d="M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z" /> : null}
      {icon === 'plug' ? <path d="M8 3v5M16 3v5M7 8h10v4a5 5 0 0 1-10 0zM12 17v4" /> : null}
      {icon === 'list' ? <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" /> : null}
      {icon === 'upload' ? <path d="M12 16V5M8 9l4-4 4 4M5 19h14" /> : null}
      {icon === 'sliders' ? <path d="M4 6h6M14 6h6M10 6a2 2 0 1 0 0 .01ZM4 12h10M18 12h2M14 12a2 2 0 1 0 0 .01ZM4 18h2M10 18h10M8 18a2 2 0 1 0 0 .01Z" /> : null}
      {icon === 'send' ? <path d="M4 12 20 4l-4 16-4.5-6L4 12Z" /> : null}
      {icon === 'note' ? <path d="M7 4h10l3 3v13H7zM14 4v4h4M9 12h6M9 16h6" /> : null}
      {icon === 'circle' ? <circle cx="12" cy="12" r="4" /> : null}
    </svg>
  );
}

export function AppShell({ config }) {
  const { t } = useTranslation();
  const { number } = useLocaleFormat();
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const sidebarStorageKey = useMemo(
    () => `paradigm.sidebar.${user?.id || user?.email || 'guest'}.${config.key}.collapsed`,
    [config.key, user?.email, user?.id]
  );
  const [collapsed, setCollapsed] = useState(() => window.localStorage.getItem(sidebarStorageKey) === 'true');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [navigationSummary, setNavigationSummary] = useState({});
  const shellRef = useRef(null);
  const menuButtonRef = useRef(null);
  const drawerRef = useRef(null);
  const currentNav = [...config.nav]
    .sort((left, right) => right[1].length - left[1].length)
    .find((item) => location.pathname === item[1] || location.pathname.startsWith(`${item[1]}/`))
    || config.nav[0];
  const portalTitle = translatePortalTitle(t, config);
  const portalBreadcrumb = translatePortalBreadcrumb(t, config);
  const currentNavLabel = translatePortalNavigation(
    t,
    config,
    currentNav?.[0] || config.title,
    currentNav?.[1] || `/${config.prefix}/dashboard`
  );
  const navGroups = useMemo(() => config.nav.reduce((groups, item) => {
    const section = item[2] || 'Navigation';
    (groups[section] ||= []).push(item);
    return groups;
  }, {}), [config.nav]);

  useEffect(() => {
    setCollapsed(window.localStorage.getItem(sidebarStorageKey) === 'true');
  }, [sidebarStorageKey]);

  useEffect(() => {
    window.localStorage.setItem(sidebarStorageKey, String(collapsed));
  }, [collapsed, sidebarStorageKey]);

  useEffect(() => {
    const endpoint = config.key === 'studioAdmin'
      ? 'studio-admin/navigation-summary'
      : config.key === 'studio'
        ? 'studio/navigation-summary'
        : null;
    if (!endpoint) return undefined;
    let cancelled = false;
    const refresh = () => getPortalResource(endpoint, { forceRefresh: true })
      .then((response) => !cancelled && setNavigationSummary(response.data || {}))
      .catch(() => !cancelled && setNavigationSummary({}));
    refresh();
    const interval = window.setInterval(refresh, 30_000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, [config.key, location.pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    document.body.style.overflow = 'hidden';
    window.setTimeout(() => drawerRef.current?.querySelector('button, a[href]')?.focus(), 0);

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false);
        return;
      }

      if (event.key !== 'Tab') return;

      const focusable = shellRef.current?.querySelectorAll(
        '.portal-sidebar a[href], .portal-sidebar button:not([disabled])'
      );
      const nodes = Array.from(focusable || []).filter((node) => node.offsetParent !== null);
      if (!nodes.length) return;

      const first = nodes[0];
      const last = nodes[nodes.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
      menuButtonRef.current?.focus();
    };
  }, [mobileMenuOpen]);

  function badgeFor(label) {
    const map = config.key === 'studioAdmin' ? {
      'Team Tasks': { value: navigationSummary.activeTasks, urgent: navigationSummary.overdueTasks },
      'Review Queue': { value: navigationSummary.mediaWaitingReview + navigationSummary.revisionRequests, urgent: navigationSummary.revisionRequests },
      'PR Approvals': { value: navigationSummary.packagesWaitingApproval, urgent: navigationSummary.packagesWaitingApproval },
      Tickets: { value: navigationSummary.unreadTicketMessages + navigationSummary.urgentTickets, urgent: navigationSummary.urgentTickets },
      'Upload Activity': { value: navigationSummary.failedUploads, warning: navigationSummary.failedUploads },
      'OneDrive Status': { value: navigationSummary.oneDriveErrors, warning: navigationSummary.oneDriveErrors },
      Announcements: { value: navigationSummary.scheduledAnnouncements }
    } : {
      'My Tasks': { value: navigationSummary.activeTasks, urgent: navigationSummary.overdueTasks },
      'Review Requests': { value: navigationSummary.reviewRequests, urgent: navigationSummary.reviewRequests },
      Tickets: { value: navigationSummary.unreadTicketMessages },
      'Upload Activity': { value: navigationSummary.failedUploads, warning: navigationSummary.failedUploads },
      Notifications: { value: navigationSummary.unreadNotifications },
      Trash: { value: navigationSummary.trashItems }
    };
    if (config.key !== 'studio' && config.key !== 'studioAdmin') return null;
    const badge = map[label];
    if (!badge?.value) return null;
    return <em className={`portal-nav-badge ${badge.urgent ? 'portal-nav-badge--urgent' : ''} ${badge.warning ? 'portal-nav-badge--warning' : ''}`}>{badge.value > 99 ? `${number(99)}+` : number(badge.value)}</em>;
  }

  function primaryAction() {
    const actions = {
      media: ['portalActions.uploadMedia', '/studio/upload'],
      upload: ['portalActions.viewUploadActivity', '/studio/uploads'],
      tasks: ['portalActions.openCurrentTask', '/studio/tasks'],
      pr: ['portalActions.createPackage', '/studio/pr'],
      tickets: ['portalActions.createTicket', '/studio/tickets']
    };
    const action = config.key === 'studio' ? actions[currentNav?.[1]?.split('/').pop()] : null;
    return action ? <button className="primary-button portal-header-action" type="button" onClick={() => navigate(action[1])}>{t(action[0])}</button> : null;
  }

  return (
    <div
      ref={shellRef}
      className={`portal-shell ${collapsed ? 'portal-shell--collapsed' : ''} ${mobileMenuOpen ? 'portal-shell--mobile-menu-open' : ''}`}
      style={{ '--portal-accent': config.accent }}
    >
      <aside className="portal-sidebar">
        <div className="portal-brand">
          <div>
            <ParadigmLogoLockup compact className="portal-brand__logo" />
            <strong>{portalTitle}</strong>
          </div>
          <button
            className="portal-collapse-button"
            type="button"
            aria-label={t(collapsed ? 'common.expandSidebar' : 'common.collapseSidebar')}
            onClick={() => setCollapsed((current) => !current)}
          >
            <svg aria-hidden="true" className="portal-nav-icon" viewBox="0 0 24 24">
              {collapsed ? <path d="m9 6 6 6-6 6" /> : <path d="m15 6-6 6 6 6" />}
            </svg>
          </button>
          <button
            ref={menuButtonRef}
            className="portal-mobile-menu-button"
            type="button"
            aria-label={t(mobileMenuOpen ? 'common.closeNavigation' : 'common.openNavigation')}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((current) => !current)}
          >
            <span />
            <span />
            <span />
          </button>
        </div>
        <div ref={drawerRef} className="portal-menu-panel" role={mobileMenuOpen ? 'dialog' : undefined} aria-modal={mobileMenuOpen || undefined} aria-label={t('navigation.portalNavigation', { portal: portalTitle })}>
          <div className="portal-nav-section"><span>{t('navigation.workspace')}</span><strong>{portalTitle}</strong></div>
          <button className="portal-drawer-close" type="button" onClick={() => setMobileMenuOpen(false)}>{t('common.closeMenu')}</button>
          <nav className="portal-nav" aria-label={t('navigation.portalNavigation', { portal: portalTitle })}>
            {Object.entries(navGroups).map(([section, items]) => <div className="portal-nav-group" key={section}>
              <span className="portal-nav-group__label">{translatePortalSection(t, config, section)}</span>
              {items.map(([label, path]) => {
                const translatedLabel = translatePortalNavigation(t, config, label, path);
                return (
                  <NavLink key={path} to={path} onClick={() => setMobileMenuOpen(false)} title={collapsed ? translatedLabel : undefined}>
                    <span><NavIcon label={label} /></span>
                    <div className="portal-nav-copy"><b>{translatedLabel}</b>{badgeFor(label)}</div>
                  </NavLink>
                );
              })}
            </div>)}
          </nav>
          <div className="portal-account-panel portal-mobile-account">
            <div className="avatar">{user?.initials || 'U'}</div>
            <div>
              <strong dir="auto">{user?.name}</strong>
              <span dir="ltr">{user?.email}</span>
            </div>
            <button className="text-button" type="button" onClick={logout}>
              {t('common.logout')}
            </button>
            <div className="portal-mobile-tools">
              <NotificationBell />
              <LanguageSwitcher />
            </div>
          </div>
        </div>
        <div className="portal-account-panel portal-desktop-account">
          <div className="avatar">{user?.initials || 'U'}</div>
          <div>
            <strong dir="auto">{user?.name}</strong>
            <span dir="ltr">{user?.email}</span>
          </div>
          <button className="text-button" type="button" onClick={logout} title={t('common.logout')}>
            <span className={collapsed ? 'sr-only' : ''}>{t('common.logout')}</span>
            {collapsed ? (
              <svg aria-hidden="true" className="portal-nav-icon" viewBox="0 0 24 24">
                <path d="M10 17l5-5-5-5M15 12H3M21 4v16" />
              </svg>
            ) : null}
          </button>
        </div>
      </aside>

      <main className="portal-main">
        <header className="portal-topbar">
          <div>
            <p className="eyebrow">{portalTitle}</p>
            <h1>{currentNavLabel}</h1>
            <p className="portal-breadcrumbs">
              <bdi dir="auto">{portalBreadcrumb}</bdi>
              <span aria-hidden="true" dir="ltr">/</span>
              <bdi dir="auto">{currentNavLabel}</bdi>
            </p>
          </div>
          {primaryAction()}
          <div className="portal-user">
            <NotificationBell />
            <LanguageSwitcher />
            <div className="avatar">{user?.initials || 'U'}</div>
            <div>
              <strong dir="auto">{user?.name}</strong>
              <span dir="ltr">{user?.email}</span>
            </div>
            <RoleBadge role={user?.role} />
            <button className="text-button" type="button" onClick={logout}>
              {t('common.logout')}
            </button>
          </div>
        </header>

        <Outlet />
      </main>
    </div>
  );
}
