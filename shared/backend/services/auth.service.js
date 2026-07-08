import crypto from 'crypto';
import { deleteRows, insertRows, listRows } from './localDatabase.service.js';
import { toSafeUser } from '../config/permissions.js';
import { writeAuditLog } from './audit.service.js';
import { verifyPassword } from './password.service.js';

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

const legacyEmailAliases = {
  'admin@paradigm.local': 'admin@paradigm.it',
  'studio@paradigm.local': 'studio@paradigm.studio',
  'studio.admin@paradigm.local': 'studio.admin@paradigm.studio',
  'manager@paradigm.local': 'manager@paradigm.management',
  'marketing@paradigm.local': 'marketing@paradigm.marketing',
  'account.manager@paradigm.local': 'account.manager@paradigm.accounts',
  'account.admin@paradigm.local': 'account.admin@paradigm.accounts'
};

const canonicalEmailAliases = Object.fromEntries(
  Object.entries(legacyEmailAliases).flatMap(([legacyEmail, currentEmail]) => [
    [legacyEmail, currentEmail],
    [currentEmail, currentEmail]
  ])
);

function normalizeIdentifier(identifier) {
  const normalized = String(identifier || '').trim().toLowerCase();
  return canonicalEmailAliases[normalized] || normalized;
}

function findUserByIdentifier(identifier) {
  const normalized = normalizeIdentifier(identifier);
  if (!normalized) return null;

  return listRows('users').data.find((user) => (
    normalizeIdentifier(user.email) === normalized
    || String(user.username || '').toLowerCase() === normalized
  )) || null;
}

function findUserById(userId) {
  return listRows('users', {
    filters: [{ column: 'id', value: Number(userId) }],
    single: true
  }).data;
}

export function getBearerToken(req) {
  const header = req.get('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1] || '';
}

export function login(identifier, password) {
  const user = findUserByIdentifier(identifier);

  if (!user || !verifyPassword(password, user.password)) {
    writeAuditLog({
      action: 'auth.login_failed',
      resource: 'auth',
      status: 'warning',
      detail: `Login failed for ${identifier || 'unknown user'}.`
    });
    throw createError('Invalid email or password.', 401);
  }

  if (user.disabled) {
    writeAuditLog({
      actorUserId: user.id,
      action: 'auth.login_disabled',
      resource: 'auth',
      status: 'warning',
      detail: 'Disabled user attempted to log in.'
    });
    throw createError('This account is disabled. Contact your administrator.', 403);
  }

  const token = crypto.randomBytes(32).toString('hex');
  const session = insertRows('sessions', {
    token,
    userId: user.id,
    createdAt: new Date().toISOString(),
    lastSeenAt: new Date().toISOString()
  }).data[0];

  writeAuditLog({
    actorUserId: user.id,
    action: 'auth.login',
    resource: 'auth',
    status: 'success',
    detail: 'User logged in.'
  });

  return { token: session.token, user: toSafeUser(user) };
}

export function logout(token, userId = null) {
  if (token) {
    deleteRows('sessions', [{ column: 'token', value: token }]);
  }

  writeAuditLog({
    actorUserId: userId,
    action: 'auth.logout',
    resource: 'auth',
    status: 'info',
    detail: 'User logged out.'
  });
}

export function getUserForToken(token) {
  if (!token) return null;

  const session = listRows('sessions', {
    filters: [{ column: 'token', value: token }],
    single: true
  }).data;

  if (!session) return null;
  const user = findUserById(session.userId);
  if (!user || user.disabled) return null;
  return user;
}
