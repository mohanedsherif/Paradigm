import { useAuth } from '@shared/auth/AuthProvider.jsx';

export function PermissionGate({ permission, children, fallback = null }) {
  const { user } = useAuth();
  const permissions = user?.permissions || [];

  if (permissions.includes('*') || permissions.includes(permission)) {
    return children;
  }

  return fallback;
}
