import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
import { ParadigmLogoLockup } from '../ParadigmLogoLockup.jsx';
import { RoleBadge } from './RoleBadge.jsx';

function NavIcon({ label }) {
  const lower = label.toLowerCase();
  const icon = lower.includes('dashboard') ? 'grid'
    : lower.includes('user') ? 'user'
      : lower.includes('role') || lower.includes('permission') ? 'shield'
        : lower.includes('security') || lower.includes('password') || lower.includes('2fa') ? 'lock'
          : lower.includes('integration') || lower.includes('microsoft') || lower.includes('google') ? 'plug'
            : lower.includes('log') ? 'list'
              : 'dot';

  return (
    <svg aria-hidden="true" className="portal-nav-icon" viewBox="0 0 24 24">
      {icon === 'grid' ? <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" /> : null}
      {icon === 'user' ? <path d="M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4Zm-7 8a7 7 0 0 1 14 0" /> : null}
      {icon === 'shield' ? <path d="M12 3 5 6v5c0 4.4 2.8 8.4 7 10 4.2-1.6 7-5.6 7-10V6z" /> : null}
      {icon === 'lock' ? <path d="M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z" /> : null}
      {icon === 'plug' ? <path d="M8 3v5M16 3v5M7 8h10v4a5 5 0 0 1-10 0zM12 17v4" /> : null}
      {icon === 'list' ? <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" /> : null}
      {icon === 'dot' ? <circle cx="12" cy="12" r="4" /> : null}
    </svg>
  );
}

export function AppShell({ config }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const currentNav = config.nav.find((item) => item[1] === location.pathname) || config.nav[0];

  return (
    <div
      className={`portal-shell ${collapsed ? 'portal-shell--collapsed' : ''} ${mobileMenuOpen ? 'portal-shell--mobile-menu-open' : ''}`}
      style={{ '--portal-accent': config.accent }}
    >
      <aside className="portal-sidebar">
        <div className="portal-brand">
          <div>
            <ParadigmLogoLockup compact className="portal-brand__logo" />
            <strong>{config.title}</strong>
          </div>
          <button
            className="portal-collapse-button"
            type="button"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setCollapsed((current) => !current)}
          >
            {collapsed ? '>' : '<'}
          </button>
          <button
            className="portal-mobile-menu-button"
            type="button"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((current) => !current)}
          >
            <span />
            <span />
            <span />
          </button>
        </div>
        <div className="portal-menu-panel">
          <nav className="portal-nav" aria-label={`${config.title} navigation`}>
            {config.nav.map(([label, path]) => (
              <NavLink key={path} to={path} onClick={() => setMobileMenuOpen(false)}>
                <span><NavIcon label={label} /></span>
                <b>{label}</b>
              </NavLink>
            ))}
          </nav>
          <div className="portal-mobile-account">
            <div className="avatar">{user?.initials || 'U'}</div>
            <div>
              <strong>{user?.name}</strong>
              <span>{user?.email}</span>
            </div>
            <button className="text-button" type="button" onClick={logout}>
              Log out
            </button>
          </div>
        </div>
      </aside>

      <main className="portal-main">
        <header className="portal-topbar">
          <div>
            <p className="eyebrow">{config.title}</p>
            <h1>{currentNav?.[0] || config.title}</h1>
          </div>
          <div className="portal-user">
            <div className="avatar">{user?.initials || 'U'}</div>
            <div>
              <strong>{user?.name}</strong>
              <span>{user?.email}</span>
            </div>
            <RoleBadge role={user?.role} />
            <button className="text-button" type="button" onClick={logout}>
              Log out
            </button>
          </div>
        </header>

        <Outlet />
      </main>
    </div>
  );
}
