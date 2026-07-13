import { getBearerToken, getUserForToken } from '../services/auth.service.js';
import { getRoleConfig, hasPermission, toSafeUser } from '../config/permissions.js';
import { writeAuditLog } from '../services/audit.service.js';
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
  writeAuditLog({
    actorUserId: req.user?.id || null,
    action: 'auth.denied',
    resource: `${req.method} ${req.originalUrl}`,
    status: 'warning',
    detail: reason,
    metadata: {
      role: req.user?.role || null,
      path: req.originalUrl
    }
  });
}

export function requireAuth(req, _res, next) {
  const token = getBearerToken(req) || getCookieToken(req);
  const user = getUserForToken(token);

  if (!user) {
    logDenied(req, 'Authentication required.');
    next(createError('Authentication required.', 401));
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
    if (hasPermission(req.user?.role, permission)) {
      next();
      return;
    }

    logDenied(req, `Missing permission ${permission}.`);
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
