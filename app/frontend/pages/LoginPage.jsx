import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher, ThemeSwitcher } from '../components/PreferenceSwitchers.jsx';

export function LoginPage({
  email,
  password,
  error,
  isSubmitting,
  onEmailChange,
  onPasswordChange,
  onSubmit
}) {
  const { t } = useTranslation();
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);

  return (
    <main className="auth-shell">
      <section className="auth-hero">
        <div className="auth-preferences"><LanguageSwitcher /><ThemeSwitcher /></div>
        <p className="eyebrow">{t('auth.access')}</p>
        <h1>{t('auth.headline')}</h1>
        <p className="lead">
          {t('auth.description')}
        </p>

        <div className="auth-hero__cards">
          <article>
            <strong>Operational clarity</strong>
            <p>Track what is ready, what needs review, and what deserves featured placement at a glance.</p>
          </article>
          <article>
            <strong>Team rhythm</strong>
            <p>Built for internal teams managing live events, campaign references, and final delivery handoff.</p>
          </article>
        </div>

      </section>

      <section className="auth-panel" aria-label={t('auth.signIn')}>
        <div className="auth-panel__intro">
          <p className="eyebrow">{t('auth.welcome')}</p>
          <h2>{t('auth.signIn')}</h2>
          <p className="subtle-copy">Use your assigned employee account to continue into the matching portal.</p>
        </div>

        <form className="stack-form" onSubmit={onSubmit}>
          <label className="field">
            <span>{t('auth.email')}</span>
            <input
              autoComplete="email"
              type="email"
              value={email}
              onChange={(event) => onEmailChange(event.target.value)}
              placeholder="name@paradigm.example"
              required
            />
          </label>

          <label className="checkbox-field">
            <input name="rememberMe" type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} />
            <span>{t('auth.remember')}</span>
          </label>

          <p className="subtle-copy">Password recovery is managed by your System Admin.</p>

          <label className="field">
            <span>{t('auth.password')}</span>
            <div className="password-field">
              <input
                autoComplete="current-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => onPasswordChange(event.target.value)}
                placeholder="Enter your password"
                required
              />
              <button
                className="password-toggle"
                type="button"
                aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((current) => !current)}
              >
                {showPassword ? (
                  <svg aria-hidden="true" viewBox="0 0 24 24">
                    <path d="M3 3l18 18" />
                    <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
                    <path d="M9.9 5.2A9.3 9.3 0 0 1 12 5c5.4 0 8.8 5 9.7 6.5a1 1 0 0 1 0 1A19 19 0 0 1 19 16" />
                    <path d="M6.5 6.8A18 18 0 0 0 2.3 11.5a1 1 0 0 0 0 1C3.2 14 6.6 19 12 19a9.5 9.5 0 0 0 4.1-.9" />
                  </svg>
                ) : (
                  <svg aria-hidden="true" viewBox="0 0 24 24">
                    <path d="M2.3 11.5a1 1 0 0 0 0 1C3.2 14 6.6 19 12 19s8.8-5 9.7-6.5a1 1 0 0 0 0-1C20.8 10 17.4 5 12 5s-8.8 5-9.7 6.5Z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </div>
          </label>

          {error ? <p className="message message--warning">{error}</p> : null}

          <button className="primary-button primary-button--full" type="submit" disabled={isSubmitting}>
            {isSubmitting ? t('auth.signingIn') : t('auth.signIn')}
          </button>
        </form>
      </section>
    </main>
  );
}
