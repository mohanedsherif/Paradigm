import { lazy, Suspense, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AuthProvider, useAuth } from '@shared/auth/AuthProvider.jsx';
import { ProtectedRoute, RoleRedirect } from '@shared/auth/ProtectedRoute.jsx';
import { SideRays } from '@shared/components/SideRays.jsx';
import { AppShell } from '@shared/components/shared/AppShell.jsx';
import { canAccessPath, departmentPortalConfigs, getDashboardPath } from '@departments/registry.js';
import { LoadingState } from '@shared/components/shared/LoadingState.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { PreferencesProvider } from './providers/PreferencesProvider.jsx';
import { NotificationProvider } from './providers/NotificationProvider.jsx';

const PortalPage = lazy(() => import('@shared/portals/PortalPage.jsx').then((module) => ({ default: module.PortalPage })));
const PublicPhotographerUploadPage = lazy(() => import('@departments/account-management/frontend/pages/PublicPhotographerUploadPage.jsx'));

function LoginRoute() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (loading) return <LoadingState label="Checking session" />;
  if (user) return <Navigate to={getDashboardPath(user)} replace />;

  async function handleLogin(event) {
    event.preventDefault();
    setIsSubmitting(true);
    setError('');

    try {
      const nextUser = await login(email, password, Boolean(new FormData(event.currentTarget).get('rememberMe')));
      const canonicalDashboard = getDashboardPath(nextUser);
      const previousPath = location.state?.from;
      const destination = (
        nextUser?.role !== 'super_admin' && canAccessPath(nextUser, previousPath)
      ) ? previousPath : canonicalDashboard;
      navigate(destination, { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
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
      onSubmit={handleLogin}
    />
  );
}

function UnauthorizedPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  if (loading) return <LoadingState label="Checking access" />;
  if (!user) return <Navigate to="/login" replace />;

  return (
    <main className="portal-center">
      <section className="unauthorized-card">
        <p className="eyebrow">Unauthorized</p>
        <h1>You do not have permission to access this page.</h1>
        <button className="primary-button" type="button" onClick={() => navigate(getDashboardPath(user), { replace: true })}>
          Go to my dashboard
        </button>
      </section>
    </main>
  );
}

function SessionExpiredPage() {
  return (
    <main className="portal-center">
      <section className="unauthorized-card">
        <p className="eyebrow">Session Expired</p>
        <h1>Your session has ended. Please sign in again.</h1>
        <a className="primary-button" href="/login">Go to sign in</a>
      </section>
    </main>
  );
}

function PortalRoutes({ configKey }) {
  const config = { ...departmentPortalConfigs[configKey], key: configKey };

  return (
    <Route
      path={`${config.prefix}/*`}
      element={(
        <ProtectedRoute allowedRoles={config.allowedRoles} config={config}>
          <AppShell config={config} />
        </ProtectedRoute>
      )}
    >
      <Route index element={<Navigate to="dashboard" replace />} />
      <Route
        path="*"
        element={(
          <Suspense fallback={<LoadingState label="Loading workspace" />}>
            <PortalPage config={config} />
          </Suspense>
        )}
      />
    </Route>
  );
}

export default function App() {
  return (
    <div className="app-frame">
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
      <div className="app-content">
        <BrowserRouter>
          <AuthProvider>
            <PreferencesProvider><NotificationProvider><Routes>
              <Route path="/" element={<RoleRedirect />} />
              <Route path="/login" element={<LoginRoute />} />
              <Route path="/photographer-upload/:publicToken" element={<Suspense fallback={<LoadingState label="Loading secure upload" />}><PublicPhotographerUploadPage /></Suspense>} />
              <Route path="/unauthorized" element={<UnauthorizedPage />} />
              <Route path="/access-denied" element={<UnauthorizedPage />} />
              <Route path="/session-expired" element={<SessionExpiredPage />} />
              <>{PortalRoutes({ configKey: 'studio' })}</>
              <>{PortalRoutes({ configKey: 'studioAdmin' })}</>
              <>{PortalRoutes({ configKey: 'manager' })}</>
              <>{PortalRoutes({ configKey: 'marketing' })}</>
              <>{PortalRoutes({ configKey: 'accountManager' })}</>
              <>{PortalRoutes({ configKey: 'accountManagerAdmin' })}</>
              <>{PortalRoutes({ configKey: 'admin' })}</>
              <Route path="*" element={<RoleRedirect />} />
            </Routes></NotificationProvider></PreferencesProvider>
          </AuthProvider>
        </BrowserRouter>
      </div>
    </div>
  );
}
