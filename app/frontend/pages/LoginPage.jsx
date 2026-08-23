import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ParadigmLogoLockup } from '@shared/components/ParadigmLogoLockup.jsx';
import { LanguageSwitcher } from '../components/PreferenceSwitchers.jsx';

export function LoginPage({
  email,
  password,
  error,
  isSubmitting,
  twoFactorChallenge,
  twoFactorCode,
  onEmailChange,
  onPasswordChange,
  onTwoFactorCodeChange,
  onSubmit
}) {
  const { t } = useTranslation();
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);

  return (
    <main className="auth-shell">
      <section className="auth-hero">
        <div className="auth-preferences"><LanguageSwitcher /></div>
        <ParadigmLogoLockup className="auth-hero__logo" />
        <p className="eyebrow">{t('auth.access')}</p>
        <h1>{t('auth.headline')}</h1>
        <p className="lead">
          {t('auth.description')}
        </p>

        <div className="auth-hero__cards">
          <article>
            <strong>{t('auth.operationalClarity')}</strong>
            <p>{t('auth.operationalClarityDescription')}</p>
          </article>
          <article>
            <strong>{t('auth.teamRhythm')}</strong>
            <p>{t('auth.teamRhythmDescription')}</p>
          </article>
        </div>

      </section>

      <section className="auth-panel" aria-label={t('auth.signIn')}>
        <div className="auth-panel__intro">
          <p className="eyebrow">{t('auth.welcome')}</p>
          <h2>{t('auth.signIn')}</h2>
          <p className="subtle-copy">{t('auth.accountInstruction')}</p>
        </div>

        <form className="stack-form" onSubmit={onSubmit}>
          {!twoFactorChallenge ? (
            <label className="field">
              <span>{t('auth.email')}</span>
              <input
                autoComplete="email"
                type="email"
                value={email}
                onChange={(event) => onEmailChange(event.target.value)}
                placeholder={t('auth.emailPlaceholder')}
                required
              />
            </label>
          ) : null}

          {!twoFactorChallenge ? <label className="checkbox-field">
            <input name="rememberMe" type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} />
            <span>{t('auth.remember')}</span>
          </label> : null}

          <p className="subtle-copy">{t('auth.passwordRecovery')}</p>

          {!twoFactorChallenge ? <label className="field">
            <span>{t('auth.password')}</span>
            <div className="password-field">
              <input
                autoComplete="current-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => onPasswordChange(event.target.value)}
                placeholder={t('auth.passwordPlaceholder')}
                dir="ltr"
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
          </label> : (
            <label className="field">
              <span>Verification code</span>
              <input
                autoComplete="one-time-code"
                inputMode="numeric"
                maxLength="6"
                value={twoFactorCode}
                onChange={(event) => onTwoFactorCodeChange(event.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6-digit code"
                required
                dir="ltr"
              />
              <small className="subtle-copy">Enter the code sent to {twoFactorChallenge.destination}.</small>
            </label>
          )}

          {error ? <p className="message message--warning">{error}</p> : null}

          <button className="primary-button primary-button--full" type="submit" disabled={isSubmitting}>
            {isSubmitting ? t('auth.signingIn') : (twoFactorChallenge ? 'Verify code' : t('auth.signIn'))}
          </button>
        </form>
      </section>
    </main>
  );
}
