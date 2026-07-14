import crypto from 'crypto';
import { deleteRows, insertRows, listRows, updateRows } from './localDatabase.service.js';
import { getRoleConfig, toSafeUser } from '../config/permissions.js';
import { writeAuditLog } from './audit.service.js';
import { verifyPassword } from './password.service.js';
import { env } from '../config/env.js';

const loginAttempts = new Map();
let legacySessionsPurged = false;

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

function digestSessionToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function purgeLegacyPlaintextSessions() {
  if (legacySessionsPurged) return;
  legacySessionsPurged = true;
  const legacySessions = listRows('sessions').data.filter((session) => session.token && !session.tokenHash);
  for (const session of legacySessions) {
    deleteRows('sessions', [{ column: 'id', value: session.id }]);
  }
  if (legacySessions.length) {
    writeAuditLog({
      action: 'auth.legacy_sessions_invalidated',
      resource: 'auth/sessions',
      status: 'warning',
      detail: `Invalidated ${legacySessions.length} legacy plaintext session(s).`
    });
  }
}

function findSessionForToken(token) {
  if (!token) return null;
  const tokenHash = digestSessionToken(token);
  const expected = Buffer.from(tokenHash);
  return listRows('sessions').data.find((session) => {
    if (!session.tokenHash) return false;
    const stored = Buffer.from(String(session.tokenHash));
    return stored.length === expected.length && crypto.timingSafeEqual(stored, expected);
  }) || null;
}

export function getBearerToken(req) {
  const header = req.get('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1] || '';
}

function attemptKey(identifier, ipAddress) {
  return `${String(ipAddress || 'unknown')}:${normalizeIdentifier(identifier) || 'unknown'}`;
}

function assertLoginAllowed(identifier, ipAddress) {
  const attempt = loginAttempts.get(attemptKey(identifier, ipAddress));
  if (attempt?.blockedUntil && attempt.blockedUntil > Date.now()) {
    throw createError('Too many sign-in attempts. Please try again later.', 429);
  }
}

function recordLoginFailure(identifier, ipAddress) {
  const key = attemptKey(identifier, ipAddress);
  const now = Date.now();
  const previous = loginAttempts.get(key);
  const count = previous && now - previous.firstFailureAt < env.auth.loginWindowMs ? previous.count + 1 : 1;
  loginAttempts.set(key, {
    count,
    firstFailureAt: count === 1 ? now : previous.firstFailureAt,
    blockedUntil: count >= env.auth.loginMaxAttempts ? now + env.auth.loginBlockMs : 0
  });
}

function clearLoginFailures(identifier, ipAddress) {
  loginAttempts.delete(attemptKey(identifier, ipAddress));
}

export function login(identifier, password, ipAddress, rememberMe = false) {
  purgeLegacyPlaintextSessions();
  const normalizedIdentifier = String(identifier || '').trim();
  if (!normalizedIdentifier || typeof password !== 'string' || !password) {
    throw createError('Email and password are required.', 400);
  }

  assertLoginAllowed(normalizedIdentifier, ipAddress);
  const user = findUserByIdentifier(identifier);

  if (!user || !verifyPassword(password, user.password)) {
    recordLoginFailure(normalizedIdentifier, ipAddress);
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

  if (!getRoleConfig(user.role)) {
    recordLoginFailure(normalizedIdentifier, ipAddress);
    throw createError('This account does not have an active role. Contact your administrator.', 403);
  }

  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const ttlMs = rememberMe ? env.auth.rememberSessionTtlMs : env.auth.sessionTtlMs;
  const session = insertRows('sessions', {
    tokenHash: digestSessionToken(token),
    userId: user.id,
    createdAt: now.toISOString(),
    lastSeenAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + ttlMs).toISOString()
  }).data[0];
  clearLoginFailures(normalizedIdentifier, ipAddress);

  writeAuditLog({
    actorUserId: user.id,
    action: 'auth.login',
    resource: 'auth',
    status: 'success',
    detail: 'User logged in.'
  });

  return { token, user: toSafeUser(user), expiresInMs: ttlMs };
}

export function logout(token, userId = null) {
  purgeLegacyPlaintextSessions();
  const session = findSessionForToken(token);
  if (session) deleteRows('sessions', [{ column: 'id', value: session.id }]);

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
  purgeLegacyPlaintextSessions();

  const session = findSessionForToken(token);

  if (!session) return null;
  if (session.expiresAt && new Date(session.expiresAt).getTime() <= Date.now()) {
    deleteRows('sessions', [{ column: 'id', value: session.id }]);
    return null;
  }
  const user = findUserById(session.userId);
  if (!user || user.disabled || !getRoleConfig(user.role)) return null;
  return user;
}

export function refreshSession(token) {
  const user = getUserForToken(token);
  if (!user) return null;
  const session = findSessionForToken(token);
  if (!session) return null;
  const now = new Date();
  updateRows('sessions', [{ column: 'id', value: session.id }], {
    lastSeenAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + env.auth.sessionTtlMs).toISOString()
  });
  return user;
}
