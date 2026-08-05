import { getBearerToken, getUserForToken } from '../services/auth.service.js';
import { getRoleConfig, toSafeUser } from '../config/permissions.js';
import { env } from '../config/env.js';

function getCookieToken(req) {
  const cookieHeader = req.get('cookie') || '';
  const cookie = cookieHeader.split(';').map((item) => item.trim()).find((item) => item.startsWith(`${env.auth.sessionCookieName}=`));
  return cookie ? decodeURIComponent(cookie.slice(env.auth.sessionCookieName.length + 1)) : '';
}

function createError(message, status = 403) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function logDenied(req, reason) {
  // Auth must still return the intended 401/403 when audit infrastructure is
  // unavailable. Auth audit persistence is added after the audit-log service
  // itself has been migrated; there is intentionally no JSON fallback here.
  console.warn(`Authentication denied: ${reason}`, { path: req.originalUrl, role: req.user?.role || null });
}

export async function requireAuth(req, _res, next) {
  const token = getBearerToken(req) || getCookieToken(req);
  let user;
  try {
    user = await getUserForToken(token);
  } catch (error) {
    next(error);
    return;
  }

  if (!user) {
    logDenied(req, 'Authentication required.');
    next(createError('Authentication required.', 401));
    return;
  }

  // Defense in depth: even if some write path forgets to revoke sessions on
  // disable (see adminPostgres.service.js updateUser), a disabled/inactive
  // account must never be able to use an already-issued session token.
  if (user.disabled) {
    logDenied(req, 'Account is disabled.');
    next(createError('This account is disabled. Contact your administrator.', 401));
    return;
  }

  req.authToken = token;
  req.user = user;
  req.safeUser = toSafeUser(user);
  next();
}

export function requireAnyRole(allowedRoles = []) {
  return (req, _res, next) => {
    if (req.user?.role === 'super_admin' || allowedRoles.includes(req.user?.role)) {
      next();
      return;
    }

    logDenied(req, `Role ${req.user?.role || 'unknown'} cannot access this resource.`);
    next(createError('You do not have permission to access this resource.', 403));
  };
}

export function requireRole(role) {
  return requireAnyRole([role]);
}

export function requirePermission(permission) {
  return (req, _res, next) => {
    const permissions = req.user?.permissions || [];
    if (permissions.includes('*') || permissions.includes(permission)) {
      next();
      return;
    }

    logDenied(req, `Missing permission ${permission}.`);
    next(createError('You do not have permission to perform this action.', 403));
  };
}

export function requireAnyPermission(allowedPermissions = []) {
  return (req, _res, next) => {
    const permissions = req.user?.permissions || [];
    if (permissions.includes('*') || allowedPermissions.some((permission) => permissions.includes(permission))) {
      next();
      return;
    }

    logDenied(req, `Missing every allowed permission: ${allowedPermissions.join(', ')}.`);
    next(createError('You do not have permission to perform this action.', 403));
  };
}

export function requirePortalAccess(portal) {
  return (req, _res, next) => {
    const userPortal = getRoleConfig(req.user?.role)?.portal;

    if (req.user?.role === 'super_admin' || userPortal === portal) {
      next();
      return;
    }

    logDenied(req, `Portal ${portal} is not available for role ${req.user?.role || 'unknown'}.`);
    next(createError('You do not have permission to access this portal.', 403));
  };
}

export function requireDepartmentAccess(departmentKey) {
  return (req, _res, next) => {
    if (req.user?.role === 'super_admin' || req.user?.role === 'manager' || req.user?.department === departmentKey) {
      next();
      return;
    }

    logDenied(req, `Department ${departmentKey} is not available for this user.`);
    next(createError('You do not have permission to access this department.', 403));
  };
}
