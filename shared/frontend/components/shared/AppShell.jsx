import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import {
  LayoutGrid, TrendingUp, Calendar, Zap, ListChecks, Users, UserPlus,
  Briefcase, Building2, Inbox, Box, Image, Camera, Upload, Clipboard,
  Megaphone, BarChart3, Activity, Bell, Shuffle, Images, PieChart, Eye,
  List, SlidersHorizontal, Send, StickyNote, Circle, User, Shield, Lock,
  Plug, Ticket, Sparkles, Mail, Layers, Settings, Key,
} from 'lucide-react';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
import { getPortalResource } from '@shared/services/api.js';
import { canAccessPortal, getDashboardPath } from '@departments/registry.js';
import { ParadigmLogoLockup } from '../ParadigmLogoLockup.jsx';
import { RoleBadge } from './RoleBadge.jsx';
import { ThemeSwitcher, LanguageSwitcher } from '@app/components/PreferenceSwitchers.jsx';
import { NotificationBell } from '@app/components/NotificationBell.jsx';
import { usePreferences } from '@app/providers/PreferencesProvider.jsx';
import { isProductionFeatureActive } from '@shared/config/productionNavigation.js';
import { PwaInstallAction } from '@app/providers/PwaProvider.jsx';
import { HelpMenu } from '@shared/onboarding/components/HelpMenu.jsx';
import { WelcomeModal } from '@shared/onboarding/components/WelcomeModal.jsx';

const NAV_ICON_COMPONENTS = {
  grid: LayoutGrid,
  trend: TrendingUp,
  calendar: Calendar,
  bolt: Zap,
  tasks: ListChecks,
  users: Users,
  'user-plus': UserPlus,
  briefcase: Briefcase,
  building: Building2,
  inbox: Inbox,
  cube: Box,
  image: Image,
  camera: Camera,
  upload: Upload,
  clipboard: Clipboard,
  megaphone: Megaphone,
  bars: BarChart3,
  pulse: Activity,
  bell: Bell,
  shuffle: Shuffle,
  media: Images,
  chart: PieChart,
  eye: Eye,
  list: List,
  sliders: SlidersHorizontal,
  send: Send,
  note: StickyNote,
  circle: Circle,
  user: User,
  shield: Shield,
  lock: Lock,
  plug: Plug,
  ticket: Ticket,
  spark: Sparkles,
  mail: Mail,
  layers: Layers,
  gear: Settings,
  key: Key,
};

function NavIcon({ label, icon: preferredIcon }) {
  const lower = `${preferredIcon || ''} ${label}`.toLowerCase();
  const iconAliases = {
    dashboard: 'grid',
    departments: 'trend',
    progress: 'trend',
    events: 'bolt',
    event: 'bolt',
    tasks: 'tasks',
    task: 'tasks',
    team: 'users',
    assignTask: 'user-plus',
    assignments: 'briefcase',
    clientsEvents: 'briefcase',
    clients: 'building',
    client: 'building',
    studioRequests: 'inbox',
    requests: 'inbox',
    packages: 'cube',
    published: 'cube',
    photoUpdates: 'image',
    updates: 'image',
    photographerUploads: 'upload',
    photographerTasks: 'camera',
    proposals: 'clipboard',
    feedback: 'note',
    notifications: 'bell',
    reports: 'bars',
    activity: 'pulse',
    archive: 'inbox',
    trash: 'inbox',
  };
  const namedIcons = new Set(['grid', 'trend', 'calendar', 'bolt', 'tasks', 'users', 'user-plus', 'briefcase', 'building', 'inbox', 'cube', 'image', 'camera', 'upload', 'clipboard', 'megaphone', 'bars', 'pulse', 'bell', 'shuffle', 'media', 'chart', 'eye', 'list', 'sliders', 'send', 'note', 'user', 'shield', 'lock', 'plug', 'ticket', 'spark', 'circle', 'mail', 'layers', 'gear', 'key']);
  const preferred = String(preferredIcon || '');
  const explicitIcon = iconAliases[preferred] || iconAliases[preferred.toLowerCase()] || (namedIcons.has(preferred.toLowerCase()) ? preferred.toLowerCase() : '');
  const icon = explicitIcon || (lower.includes('dashboard') ? 'grid'
    : lower.includes('department') || lower.includes('progress') ? 'trend'
      : lower.includes('calendar') ? 'calendar'
        : lower.includes('event') ? 'bolt'
          : lower.includes('reassign') ? 'shuffle'
            : lower.includes('assign') ? 'user-plus'
              : lower.includes('team management') || lower.includes('team') ? 'users'
                : lower.includes('photographer task') ? 'camera'
                  : lower.includes('task') ? 'tasks'
                    : lower.includes('client') && lower.includes('assignment') ? 'briefcase'
                      : lower.includes('client') ? 'building'
                        : lower.includes('studio request') || lower.includes('request') || lower.includes('ticket') ? 'inbox'
                          : lower.includes('package') ? 'cube'
                            : lower.includes('photo') || lower.includes('image') ? 'image'
                              : lower.includes('media') ? 'media'
                                : lower.includes('review') ? 'eye'
                                  : lower.includes('log') ? 'list'
                                    : lower.includes('upload') ? 'upload'
                                      : lower.includes('metadata') ? 'sliders'
                                        : lower.includes('publish') ? 'send'
                                          : lower.includes('proposal') || lower.includes('studies') ? 'clipboard'
                                            : lower.includes('announcement') ? 'megaphone'
                                              : lower.includes('report') ? 'bars'
                                                : lower.includes('notification') ? 'bell'
                                                  : lower.includes('activity') ? 'pulse'
                                                    : lower.includes('note') || lower.includes('feedback') ? 'note'
                                                      : lower.includes('user') ? 'user'
                                                        : lower.includes('permission') ? 'key'
                                                          : lower.includes('role') ? 'shield'
                                                          : lower.includes('security') || lower.includes('password') || lower.includes('2fa') ? 'lock'
                                                            : lower.includes('integration') || lower.includes('microsoft') || lower.includes('google') ? 'plug'
                                                              : lower.includes('email') ? 'mail'
                                                                : lower.includes('queue') ? 'layers'
                                                                  : lower.includes('configuration') ? 'gear'
                                                                    : 'circle');

  const LucideIcon = NAV_ICON_COMPONENTS[icon] || Circle;
  return <LucideIcon aria-hidden="true" className="portal-nav-icon" size={20} strokeWidth={1.75} />;
}

function normalizeNavigation(nav) {
  if (nav.some((entry) => Array.isArray(entry.items))) {
    return nav.map((section) => ({ ...section, items: section.items.map((item) => ({ ...item, section })) }));
  }

  return Object.values(nav.reduce((groups, entry) => {
    const [label, route, section = 'Navigation', permission, labelKey, sectionLabelKey] = entry;
    const key = sectionLabelKey || section;
    groups[key] ||= { id: key, label: section, labelKey: sectionLabelKey, items: [] };
    groups[key].items.push({ id: route, label, route, permission, labelKey, routeMatcher: (pathname) => pathname === route || pathname.startsWith(`${route}/`) });
    return groups;
  }, {}));
}

function UserAvatar({ user, ...rest }) {
  return (
    <div className="avatar" aria-hidden="true" {...rest}>
      {user?.avatarUrl ? <img src={user.avatarUrl} alt="" /> : (user?.initials || 'U')}
    </div>
  );
}

function AccountPanel({ user, collapsed, mobile, navigate, logout, t, config }) {
  const role = user?.roleLabel || user?.role || t('accountManager.profile.accountManager');
  const availability = user?.availability || (user?.disabled ? 'unavailable' : 'available');
  const status = t(`accountManager.status.${String(availability).toUpperCase()}`, { defaultValue: availability });
  const profileTitle = `${user?.name || ''}\n${role}\n${user?.email || ''}`;

  if (config.key !== 'accountManager') return (
      <div className={`portal-account-panel ${mobile ? 'portal-mobile-account' : 'portal-desktop-account'}`} title={collapsed ? profileTitle : undefined}>
      <UserAvatar user={user} />
      <div className="portal-account-copy"><strong>{user?.name}</strong><span className="portal-account-role">{role}</span><span className="portal-account-email" title={user?.email}>{user?.email}</span></div>
      <PwaInstallAction className="text-button pwa-install-action" />
      <button className="text-button portal-logout-button" type="button" onClick={logout} title={collapsed ? t('common.logout') : undefined}>
        <svg aria-hidden="true" className="portal-logout-button__icon" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg>
        <span className="portal-logout-button__label">{t('common.logout')}</span>
      </button>
    </div>
  );

  return (
    <div className={`portal-account-panel ${mobile ? 'portal-mobile-account' : 'portal-desktop-account'}`} title={collapsed ? profileTitle : undefined}>
      <UserAvatar user={user} />
      <div className="portal-account-copy">
        <strong>{user?.name}</strong>
        <span className="portal-account-role">{role}</span>
        <span className="portal-account-email" title={user?.email}>{user?.email}</span>
        <span className="portal-account-status"><i aria-hidden="true" />{status}</span>
      </div>
      <details className="portal-profile-menu">
        <summary aria-label={t('accountManager.profile.openMenu')} title={t('accountManager.profile.openMenu')}>•••</summary>
        <div className="portal-profile-menu__panel">
          <button type="button" onClick={() => navigate(`/${config.prefix}/dashboard#profile`)}>{t('accountManager.profile.viewProfile')}</button>
          <div className="portal-profile-menu__preference"><span>{t('common.language')}</span><LanguageSwitcher /></div>
          <div className="portal-profile-menu__preference"><span>{t('common.theme')}</span><ThemeSwitcher /></div>
          <button type="button" onClick={() => navigate(`/${config.prefix}/notifications`)}>{t('accountManager.profile.notificationPreferences')}</button>
          <PwaInstallAction />
          <button className="portal-profile-menu__logout" type="button" onClick={logout}>{t('common.logout')}</button>
        </div>
      </details>
    </div>
  );
}

function TopbarPreferenceButtons({ t, showNotifications = false }) {
  const { theme, language, setTheme, setLanguage } = usePreferences();
  const nextTheme = theme === 'DARK' ? 'LIGHT' : 'DARK';
  const nextLanguage = language === 'ar' ? 'en' : 'ar';

  return (
    <div className="portal-icon-controls" aria-label={t('common.preferences')}>
      <button
        className="portal-icon-button"
        type="button"
        onClick={() => setTheme(nextTheme)}
        aria-label={theme === 'DARK' ? t('common.light') : t('common.dark')}
        title={theme === 'DARK' ? t('common.light') : t('common.dark')}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="M21 14.6A8.5 8.5 0 0 1 9.4 3 7 7 0 1 0 21 14.6Z" />
        </svg>
      </button>
      <button
        className="portal-icon-button"
        type="button"
        onClick={() => setLanguage(nextLanguage)}
        aria-label={t('common.language')}
        title={language === 'ar' ? 'English' : 'العربية'}
      >
        <span className="portal-icon-button__emoji" aria-hidden="true">🌐</span>
      </button>
      {showNotifications ? <span data-tour="notifications-bell"><NotificationBell /></span> : null}
      <HelpMenu />
    </div>
  );
}

export function AppShell({ config }) {
  const { user, logout } = useAuth();
  const { t } = useTranslation();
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
  const hasPortalAccess = canAccessPortal(user, config);
  const navGroups = useMemo(() => normalizeNavigation(config.nav), [config.nav]);
  const permissions = useMemo(() => new Set(user?.permissions || []), [user?.permissions]);
  const visibleGroups = useMemo(() => {
    return navGroups.map((section) => ({
      ...section,
      items: section.items.filter((item) => !item.hidden
        && !(config.key === 'studioAdmin' && item.route === '/studio-admin/events')
        && !(config.key === 'studioAdmin' && item.route === '/studio-admin/reviews')
        && !(config.key === 'studioAdmin' && item.route === '/studio-admin/publications')
        && isProductionFeatureActive(config.key, item.route)
        && (!item.permission || permissions.has('*') || permissions.has(item.permission)))
    })).filter((section) => section.items.length);
  }, [navGroups, permissions]);
  const visibleNav = useMemo(() => visibleGroups.flatMap((section) => section.items), [visibleGroups]);
  const currentNav = [...visibleNav]
    .sort((left, right) => right.route.length - left.route.length)
    .find((item) => (item.routeMatcher || ((pathname) => pathname === item.route || pathname.startsWith(`${item.route}/`)))(location.pathname)) || null;
  const portalTitle = config.titleKey ? t(config.titleKey, { defaultValue: config.title }) : config.title;
  const navLabel = (item) => item?.labelKey ? t(item.labelKey, { defaultValue: item.label }) : item?.label;

  useEffect(() => {
    setCollapsed(window.localStorage.getItem(sidebarStorageKey) === 'true');
  }, [sidebarStorageKey]);

  useEffect(() => {
    window.localStorage.setItem(sidebarStorageKey, String(collapsed));
  }, [collapsed, sidebarStorageKey]);

  useEffect(() => {
    if (!hasPortalAccess) return undefined;
    const endpoint = config.key === 'studioAdmin'
      ? 'studio-admin/navigation-summary'
      : config.key === 'studio'
        ? 'studio/navigation-summary'
        : config.key === 'accountManager'
          ? 'account-manager/navigation-summary'
          : config.navigationSummaryEndpoint || null;
    if (!endpoint) return undefined;
    let cancelled = false;
    const refresh = () => getPortalResource(endpoint, { forceRefresh: true })
      .then((response) => !cancelled && setNavigationSummary(response.data || {}))
      .catch(() => !cancelled && setNavigationSummary({}));
    refresh();
    const interval = window.setInterval(refresh, 30_000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, [config.key, hasPortalAccess, location.pathname]);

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

  function badgeFor(item) {
    const label = item.label;
    const path = item.route;
    const count = (...values) => values.reduce((sum, value) => sum + (Number(value) || 0), 0);
    if (item.badge) {
      const value = count(...item.badge.keys.map((key) => navigationSummary[key]));
      if (!value) return null;
      const urgent = count(...(item.badge.urgentKeys || []).map((key) => navigationSummary[key])) > 0;
      const badgeLabel = t(item.badge.labelKey, { count: value, defaultValue: `${value} items require attention` });
      const accessibleLabel = urgent ? `${t('accountManager.badges.urgent')}: ${badgeLabel}` : badgeLabel;
      return <em className={`portal-nav-badge ${urgent ? 'portal-nav-badge--urgent' : ''}`} aria-label={accessibleLabel} title={accessibleLabel}>{value > 99 ? '99+' : value}</em>;
    }
    const map = config.key === 'studioAdmin' ? {
      'Team Tasks': { value: navigationSummary.activeTasks, urgent: navigationSummary.overdueTasks },
      'Review Queue': { value: navigationSummary.mediaWaitingReview + navigationSummary.revisionRequests, urgent: navigationSummary.revisionRequests },
      'PR Approvals': { value: navigationSummary.packagesWaitingApproval, urgent: navigationSummary.packagesWaitingApproval },
      Tickets: { value: navigationSummary.unreadTicketMessages + navigationSummary.urgentTickets, urgent: navigationSummary.urgentTickets },
      Requests: { value: navigationSummary.unreadTicketMessages + navigationSummary.urgentTickets, urgent: navigationSummary.urgentTickets },
      'Upload Activity': { value: navigationSummary.failedUploads, warning: navigationSummary.failedUploads },
      'OneDrive Status': { value: navigationSummary.oneDriveErrors, warning: navigationSummary.oneDriveErrors },
      Announcements: { value: navigationSummary.scheduledAnnouncements }
    } : config.key === 'accountManager' ? {
      '/account-manager/tasks': { value: navigationSummary.activeTasks, urgent: navigationSummary.overdueTasks },
      '/account-manager/packages': { value: count(navigationSummary.newPublishedPackages, navigationSummary.packagesWaitingReview), urgent: navigationSummary.packagesWaitingReview },
      '/account-manager/studio-requests': { value: count(navigationSummary.activeStudioRequests, navigationSummary.studioRequestsNeedInfo), urgent: navigationSummary.studioRequestsNeedInfo },
      '/account-manager/photo-updates': { value: count(navigationSummary.openPhotoUpdates, navigationSummary.photoUpdatesWaitingConfirmation), urgent: navigationSummary.photoUpdatesWaitingConfirmation },
      '/account-manager/feedback': { value: count(navigationSummary.unresolvedFeedback, navigationSummary.newFeedbackResponses), urgent: navigationSummary.unresolvedFeedback },
      '/account-manager/photographer-tasks': { value: navigationSummary.activePhotographerTasks, urgent: navigationSummary.overduePhotographerTasks },
      '/account-manager/requests': { value: navigationSummary.unreadRequestActivity },
      '/account-manager/notifications': { value: navigationSummary.unreadNotifications }
    } : {
      'My Tasks': { value: navigationSummary.activeTasks, urgent: navigationSummary.overdueTasks },
      'Review Requests': { value: navigationSummary.reviewRequests, urgent: navigationSummary.reviewRequests },
      Tickets: { value: navigationSummary.unreadTicketMessages },
      Requests: { value: navigationSummary.unreadTicketMessages },
      'Upload Activity': { value: navigationSummary.failedUploads, warning: navigationSummary.failedUploads },
      Notifications: { value: navigationSummary.unreadNotifications },
    };
    if (!['studio', 'studioAdmin', 'accountManager'].includes(config.key)) return null;
    const badge = config.key === 'accountManager' ? map[path] : map[label];
    if (!badge?.value) return null;
    return <em className={`portal-nav-badge ${badge.urgent ? 'portal-nav-badge--urgent' : ''} ${badge.warning ? 'portal-nav-badge--warning' : ''}`}>{badge.value > 99 ? '99+' : badge.value}</em>;
  }

  function primaryAction() {
    const actions = {
      media: ['Upload Media', '/studio/upload'],
      upload: ['View Upload Activity', '/studio/uploads'],
      pr: ['Create Package', '/studio/pr'],
      tickets: ['Create Ticket', '/studio/tickets'],
      'studio-requests': ['Create Studio Request', '/account-manager/studio-requests/new', 'account_manager.studio_requests.create']
    };
    const action = config.key === 'studio'
      ? actions[currentNav?.route?.split('/').pop()]
      : config.key === 'accountManager' && currentNav?.route?.includes('/studio-requests')
        ? actions['studio-requests']
        : null;
    if (action?.[2] && !(permissions.has('*') || permissions.has(action[2]))) return null;
    return action ? <button className="primary-button portal-header-action" data-tour="primary-action" type="button" onClick={() => navigate(action[1])}>{action[0]}</button> : null;
  }

  if (!hasPortalAccess) {
    return <Navigate to={getDashboardPath(user)} replace />;
  }

  return (
    <div
      ref={shellRef}
      className={`portal-shell portal-shell--${config.key} ${collapsed ? 'portal-shell--collapsed' : ''} ${mobileMenuOpen ? 'portal-shell--mobile-menu-open' : ''}`}
      style={{ '--portal-accent': config.accent }}
    >
      <WelcomeModal />
      <aside className="portal-sidebar" data-tour="sidebar">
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
        <div ref={drawerRef} className="portal-menu-panel" role={mobileMenuOpen ? 'dialog' : undefined} aria-modal={mobileMenuOpen || undefined} aria-label={`${portalTitle} navigation`}>
          <div className="portal-nav-section"><span>{t('navigation.workspace')}</span><strong>{portalTitle}</strong></div>
          <button className="portal-drawer-close" type="button" onClick={() => setMobileMenuOpen(false)}>{t('common.close')}</button>
          <nav className="portal-nav" aria-label={`${portalTitle} navigation`}>
            {visibleGroups.map((section) => <div className="portal-nav-group" key={section.id} aria-labelledby={`portal-nav-section-${section.id}`}>
              <span className="portal-nav-group__label" id={`portal-nav-section-${section.id}`}>{section.labelKey ? t(section.labelKey, { defaultValue: section.label }) : section.label}</span>
              {section.items.map((item) => (
                <NavLink key={item.route} to={item.route} data-tour={`nav-${item.route}`} className={() => (currentNav?.id === item.id ? 'active' : undefined)} aria-current={currentNav?.id === item.id ? 'page' : undefined} onClick={() => setMobileMenuOpen(false)} title={collapsed ? navLabel(item) : undefined}>
                  <span><NavIcon label={item.label} icon={item.icon} /></span>
                  <div className="portal-nav-copy"><b>{navLabel(item)}</b>{badgeFor(item)}</div>
                </NavLink>
              ))}
            </div>)}
          </nav>
          <AccountPanel user={user} mobile navigate={navigate} logout={logout} t={t} config={config} />
        </div>
        <AccountPanel user={user} collapsed={collapsed} navigate={navigate} logout={logout} t={t} config={config} />
      </aside>

      <main className="portal-main">
        <header className="portal-topbar">
          <div>
            <p className="eyebrow">{portalTitle}</p>
            <h1>{navLabel(currentNav) || portalTitle}</h1>
            <p className="portal-breadcrumbs">{portalTitle} <span>/</span> {navLabel(currentNav) || portalTitle}</p>
          </div>
          {primaryAction()}
          <div className="portal-user">
            <TopbarPreferenceButtons t={t} showNotifications={isProductionFeatureActive(config.key, `/${config.prefix}/notifications`)} />
            <UserAvatar user={user} />
            <div>
              <strong>{user?.name}</strong>
              <span>{user?.email}</span>
            </div>
            <RoleBadge role={user?.role} />
            <PwaInstallAction className="text-button pwa-install-action" />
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
