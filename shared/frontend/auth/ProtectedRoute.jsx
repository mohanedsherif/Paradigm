import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthProvider.jsx';
import { canAccessPortal, getDashboardPath } from '@departments/registry.js';
import { LoadingState } from '@shared/components/shared/LoadingState.jsx';
import { useTranslation } from 'react-i18next';

export function ProtectedRoute({ allowedRole, allowedRoles, config, children }) {
  const { t } = useTranslation();
  const { user, loading } = useAuth();
  const location = useLocation();
  const roles = allowedRoles || (allowedRole ? [allowedRole] : []);

  if (loading) {
    return <LoadingState label={t('access.checking')} />;
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (config && !canAccessPortal(user, config)) {
    return <Navigate to={getDashboardPath(user)} replace />;
  }

  if (roles.length && user.role !== 'super_admin' && !roles.includes(user.role)) {
    return <Navigate to={getDashboardPath(user)} replace />;
  }

  return children;
}

export function RoleRedirect() {
  const { t } = useTranslation();
  const { user, loading } = useAuth();

  if (loading) {
    return <LoadingState label={t('access.loadingPortal')} />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <Navigate to={getDashboardPath(user)} replace />;
}
