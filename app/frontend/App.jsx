import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { AuthProvider, useAuth } from '@shared/auth/AuthProvider.jsx';
import { ProtectedRoute, RoleRedirect } from '@shared/auth/ProtectedRoute.jsx';
import { canAccessPath, departmentPortalConfigs, getDashboardPath } from '@departments/registry.js';
import { LoadingState } from '@shared/components/shared/LoadingState.jsx';
import { ParadigmLogoLockup } from '@shared/components/ParadigmLogoLockup.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { PreferencesProvider } from './providers/PreferencesProvider.jsx';
import { NotificationProvider } from './providers/NotificationProvider.jsx';
import { OnboardingProvider } from '@shared/onboarding/OnboardingProvider.jsx';
import { PwaProvider } from './providers/PwaProvider.jsx';

const PortalPage = lazy(() => import('@shared/portals/PortalPage.jsx').then((module) => ({ default: module.PortalPage })));
const SystemLogsPage = lazy(() => import('@departments/admin/frontend/pages/SystemLogsPage.jsx').then((module) => ({ default: module.SystemLogsPage })));
const SystemQueuePage = lazy(() => import('@departments/admin/frontend/pages/SystemQueuePage.jsx').then((module) => ({ default: module.SystemQueuePage })));
const PublicPhotographerUploadPage = lazy(() => import('@departments/account-management/frontend/pages/PublicPhotographerUploadPage.jsx'));
const AppShell = lazy(() => import('@shared/components/shared/AppShell.jsx').then((module) => ({ default: module.AppShell })));
const SideRays = lazy(() => import('@shared/components/SideRays.jsx').then((module) => ({ default: module.SideRays })));
const superAdminSystemConfig = { ...departmentPortalConfigs.admin, key: 'admin' };

function DeferredBackground() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;

    const enable = () => setReady(true);
    if ('requestIdleCallback' in window) {
      const idleId = window.requestIdleCallback(enable, { timeout: 1500 });
      return () => window.cancelIdleCallback(idleId);
    }

    const timeoutId = window.setTimeout(enable, 500);
    return () => window.clearTimeout(timeoutId);
  }, []);

  if (!ready) return null;

  return (
    <Suspense fallback={null}>
      <SideRays
        className="app-background-rays"
        speed={2.1}
        rayColor1="#00E5A3"
        rayColor2="#38BDF8"
        intensity={1.9}
        spread={2.15}
        origin="top-right"
        tilt={-8}
        saturation={1.45}
        blend={0.7}
        falloff={1.55}
        opacity={0.8}
      />
    </Suspense>
  );
}

const loginErrorKeys = {
  AUTH_DATABASE_UNAVAILABLE: 'auth.errors.databaseUnavailable',
  AUTH_REQUIRED_FIELDS: 'auth.errors.required',
  AUTH_INVALID_CREDENTIALS: 'auth.errors.invalidCredentials',
  AUTH_RATE_LIMITED: 'auth.errors.tooManyAttempts',
  RATE_LIMITED: 'auth.errors.tooManyAttempts',
  AUTH_ACCOUNT_INACTIVE: 'auth.errors.disabled',
  AUTH_2FA_EMAIL_UNAVAILABLE: 'auth.errors.twoFactorEmailUnavailable',
  AUTH_2FA_EXPIRED: 'auth.errors.twoFactorExpired',
  AUTH_2FA_INVALID: 'auth.errors.twoFactorInvalid',
  AUTH_2FA_RATE_LIMITED: 'auth.errors.twoFactorRateLimited',
  'Email and password are required.': 'auth.errors.required',
  'Invalid email or password.': 'auth.errors.invalidCredentials',
  'Too many sign-in attempts. Please try again later.': 'auth.errors.tooManyAttempts',
  'This account is disabled. Contact your administrator.': 'auth.errors.disabled',
  'This account does not have an active role. Contact your administrator.': 'auth.errors.inactiveRole'
};

function LoginRoute() {
  const { t } = useTranslation();
  const { user, loading, login, verifyTwoFactor } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [twoFactorChallenge, setTwoFactorChallenge] = useState(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitInFlightRef = useRef(false);

  if (loading) return <LoadingState label={t('auth.checking')} />;
  if (user) {
    const previousPath = location.state?.from || window.sessionStorage.getItem('paradigm.returnTo');
    window.sessionStorage.removeItem('paradigm.returnTo');
    const destination = canAccessPath(user, previousPath) ? previousPath : getDashboardPath(user);
    return <Navigate to={destination} replace />;
  }

  async function handleLogin(event) {
    event.preventDefault();
    if (submitInFlightRef.current) return;
    submitInFlightRef.current = true;
    setIsSubmitting(true);
    setError('');

    try {
      const rememberMe = Boolean(new FormData(event.currentTarget).get('rememberMe'));
      const nextUser = twoFactorChallenge
        ? await verifyTwoFactor(twoFactorChallenge.challengeId, twoFactorCode)
        : await login(email, password, rememberMe);
      if (nextUser?.requiresTwoFactor) {
        setTwoFactorChallenge(nextUser);
        setPassword('');
        setTwoFactorCode('');
        return;
      }
      const canonicalDashboard = getDashboardPath(nextUser);
      const previousPath = location.state?.from || window.sessionStorage.getItem('paradigm.returnTo');
      window.sessionStorage.removeItem('paradigm.returnTo');
      const destination = canAccessPath(nextUser, previousPath) ? previousPath : canonicalDashboard;
      navigate(destination, { replace: true });
    } catch (requestError) {
      setError(t(loginErrorKeys[requestError.code] || loginErrorKeys[requestError.message] || 'apiErrors.generic'));
    } finally {
      submitInFlightRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <LoginPage
      email={email}
      password={password}
      error={error}
      isSubmitting={isSubmitting}
      onEmailChange={setEmail}
      onPasswordChange={setPassword}
      twoFactorChallenge={twoFactorChallenge}
      twoFactorCode={twoFactorCode}
      onTwoFactorCodeChange={setTwoFactorCode}
      onSubmit={handleLogin}
    />
  );
}

function UnauthorizedPage() {
  const { t } = useTranslation();
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  if (loading) return <LoadingState label={t('access.checking')} />;
  if (!user) return <Navigate to="/login" replace />;

  return (
    <main className="portal-center">
      <section className="unauthorized-card">
        <ParadigmLogoLockup compact />
        <p className="eyebrow">{t('access.unauthorized')}</p>
        <h1>{t('access.unauthorizedMessage')}</h1>
        <button className="primary-button" type="button" onClick={() => navigate(getDashboardPath(user), { replace: true })}>
          {t('access.goToDashboard')}
        </button>
      </section>
    </main>
  );
}

function PortalRoutes({ configKey, t }) {
  const config = { ...departmentPortalConfigs[configKey], key: configKey };

  return (
    <Route
      path={`${config.prefix}/*`}
      element={(
        <ProtectedRoute allowedRoles={config.allowedRoles} config={config}>
          <Suspense fallback={<LoadingState label={t('common.loadingWorkspace')} />}>
            <AppShell config={config} />
          </Suspense>
        </ProtectedRoute>
      )}
    >
      <Route index element={<Navigate to="dashboard" replace />} />
      <Route
        path="*"
        element={(
          <Suspense fallback={<LoadingState label={t('common.loadingWorkspace')} />}>
            <PortalPage config={config} />
          </Suspense>
        )}
      />
    </Route>
  );
}

export default function App() {
  const { t } = useTranslation();
  return (
    <div className="app-frame">
      <DeferredBackground />
      <div className="app-content">
        <PwaProvider><BrowserRouter>
          <AuthProvider>
            <PreferencesProvider><NotificationProvider><OnboardingProvider><Routes>
              <Route path="/" element={<RoleRedirect />} />
              <Route path="/login" element={<LoginRoute />} />
              <Route path="/photographer-upload/:publicToken" element={<Suspense fallback={<LoadingState label="Loading secure upload" />}><PublicPhotographerUploadPage /></Suspense>} />
              <Route path="/photographer/task/:publicToken" element={<Suspense fallback={<LoadingState label="Loading secure task" />}><PublicPhotographerUploadPage /></Suspense>} />
              <Route path="/unauthorized" element={<UnauthorizedPage />} />
              <Route path="/access-denied" element={<UnauthorizedPage />} />
              <>{PortalRoutes({ configKey: 'studio', t })}</>
              <>{PortalRoutes({ configKey: 'studioAdmin', t })}</>
              <>{PortalRoutes({ configKey: 'manager', t })}</>
              <>{PortalRoutes({ configKey: 'accountManager', t })}</>
              <>{PortalRoutes({ configKey: 'accountManagerAdmin', t })}</>
              <>{PortalRoutes({ configKey: 'admin', t })}</>
              <Route path="/super-admin/system" element={(
                <ProtectedRoute allowedRoles={['super_admin']}>
                  <Suspense fallback={<LoadingState label={t('common.loadingWorkspace')} />}><AppShell config={superAdminSystemConfig} /></Suspense>
                </ProtectedRoute>
              )}>
                <Route path="logs" element={<Suspense fallback={<LoadingState label={t('common.loadingWorkspace')} />}><SystemLogsPage /></Suspense>} />
                <Route path="queue" element={<Suspense fallback={<LoadingState label={t('common.loadingWorkspace')} />}><SystemQueuePage /></Suspense>} />
              </Route>
              <Route path="*" element={<RoleRedirect />} />
            </Routes></OnboardingProvider></NotificationProvider></PreferencesProvider>
          </AuthProvider>
        </BrowserRouter></PwaProvider>
      </div>
    </div>
  );
}
