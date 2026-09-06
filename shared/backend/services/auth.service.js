import crypto from 'crypto';
import { getDatabasePool } from '../db/client.js';
import { getRoleConfig, getRolePermissions, toSafeUser } from '../config/permissions.js';
import { verifyPassword } from './password.service.js';
import { env } from '../config/env.js';
import { getAdminSetting } from './adminSettings.service.js';
import { recordSystemLog } from './systemLog.service.js';

const loginAttempts = new Map();
const twoFactorChallenges = new Map();
const legacyEmailAliases = {
  'admin@paradigm.local': 'admin@paradigm.it',
  'studio@paradigm.local': 'studio@paradigm.studio',
  'studio.admin@paradigm.local': 'studio.admin@paradigm.studio',
  'manager@paradigm.local': 'manager@paradigm.management',
  'account.manager@paradigm.local': 'account.manager@paradigm.accounts',
  'account.admin@paradigm.local': 'account.admin@paradigm.accounts'
};

function failure(message, status = 400, code = 'AUTH_FAILED') {
  const error = new Error(message); error.status = status; error.code = code; error.expose = true; return error;
}
// The client always receives a generic 401 (by design — a specific reason
// would let an attacker enumerate accounts). recordSystemLog() is the durable
// audit trail, but it writes silently to Postgres whenever DATABASE_URL is
// configured (the normal local setup) — a failed login produces zero visible
// terminal output. That opacity, not any defect in the auth logic itself, is
// what makes a real login failure indistinguishable from "no session yet" or
// a misconfigured environment while developing locally. This is a
// same-process, stdout-only breadcrumb: it never reaches a client, is never
// written in a real deployment, and never includes the password.
function devAuthLog(message, details) {
  if (env.realDeployment) return;
  console.warn(`[auth] ${message}`, details || '');
}
function localAuthFallbackAllowed() {
  // Only ever fall back to the legacy JSON store when no real database is
  // configured at all. A configured-but-unreachable DATABASE_URL must fail
  // closed (503), never silently drop to default seeded credentials.
  return !process.env.DATABASE_URL && process.env.NODE_ENV !== 'production' && process.env.AUTH_LEGACY_JSON_FALLBACK !== 'false';
}
async function developmentDataStore() {
  return import('./dataStore.service.js');
}
function database() {
  const pool = getDatabasePool();
  if (!pool) {
    if (localAuthFallbackAllowed()) return null;
    console.error('Authentication database unavailable: DATABASE_URL is not configured.');
    throw failure('Authentication is temporarily unavailable.', 503, 'AUTH_DATABASE_UNAVAILABLE');
  }
  return pool;
}
async function authQuery(sql, params = []) {
  try {
    const pool = database();
    if (!pool) throw failure('Authentication database is using local development fallback.', 503, 'AUTH_DATABASE_FALLBACK');
    return await pool.query(sql, params);
  } catch (error) {
    if (error?.code === 'AUTH_DATABASE_FALLBACK') throw error;
    if (error?.expose) throw error;
    console.error('Authentication database query failed.', {
      code: error?.code,
      message: error?.message
    });
    throw failure('Authentication is temporarily unavailable.', 503, 'AUTH_DATABASE_UNAVAILABLE');
  }
}
function normalizeIdentifier(identifier) {
  const value = String(identifier || '').trim().toLowerCase();
  return legacyEmailAliases[value] || value;
}
function digestSessionToken(token) { return crypto.createHash('sha256').update(String(token || '')).digest('hex'); }
function digestCode(code) { return crypto.createHash('sha256').update(String(code || '')).digest('hex'); }
function attemptKeys(identifier, ipAddress) {
  const normalized = normalizeIdentifier(identifier) || 'unknown';
  return [`identity:${normalized}`, `ip-identity:${String(ipAddress || 'unknown')}:${normalized}`];
}
function assertLoginAllowed(identifier, ipAddress) {
  const now = Date.now();
  if ([...loginAttempts.values()].some((attempt) => attempt.expiresAt <= now) || loginAttempts.size > 10_000) {
    for (const [key, attempt] of loginAttempts) if (attempt.expiresAt <= now) loginAttempts.delete(key);
  }
  if (attemptKeys(identifier, ipAddress).some((key) => loginAttempts.get(key)?.blockedUntil > now)) {
    throw failure('Too many sign-in attempts. Please try again later.', 429, 'AUTH_RATE_LIMITED');
  }
}
function recordLoginFailure(identifier, ipAddress) {
  const now = Date.now();
  for (const key of attemptKeys(identifier, ipAddress)) {
    const previous = loginAttempts.get(key);
    const count = previous && now - previous.firstFailureAt < env.auth.loginWindowMs ? previous.count + 1 : 1;
    loginAttempts.set(key, {
      count,
      firstFailureAt: count === 1 ? now : previous.firstFailureAt,
      blockedUntil: count >= env.auth.loginMaxAttempts ? now + env.auth.loginBlockMs : 0,
      expiresAt: now + Math.max(env.auth.loginWindowMs, env.auth.loginBlockMs)
    });
  }
}
function clearLoginFailures(identifier, ipAddress) { attemptKeys(identifier, ipAddress).forEach((key) => loginAttempts.delete(key)); }

function profileQuery(whereClause) {
  return `select p.id, p.legacy_user_id, p.username, p.email, p.first_name, p.last_name, p.department, p.status,
    p.password_hash, p.last_login_at, p.avatar_url, r.key as role,
    coalesce(array_agg(distinct perm.key) filter (where perm.key is not null), '{}') as permissions
    from public.profiles p
    join public.roles r on r.id = p.role_id
    left join public.role_permissions rp on rp.role_id = r.id
    left join public.permissions perm on perm.id = rp.permission_id
    where ${whereClause}
    group by p.id, r.key`;
}

function toApplicationUser(row) {
  if (!row || !getRoleConfig(row.role)) return null;
  const legacyUserId = row.legacy_user_id && /^\d+$/.test(String(row.legacy_user_id))
    ? Number(row.legacy_user_id)
    : row.legacy_user_id;
  return {
    id: legacyUserId || row.id, profileId: row.id, legacyUserId, username: row.username, email: row.email,
    name: [row.first_name, row.last_name].filter(Boolean).join(' ') || row.username || row.email,
    initials: [row.first_name, row.last_name].filter(Boolean).map((part) => part[0]).join('').slice(0, 2).toUpperCase(),
    avatarUrl: row.avatar_url || null,
    role: row.role, department: row.department, status: row.status, disabled: row.status !== 'ACTIVE',
    permissions: row.permissions?.includes('*') ? ['*'] : row.permissions || []
  };
}

function toLocalApplicationUser(row) {
  if (!row || !getRoleConfig(row.role)) return null;
  return {
    id: row.id,
    profileId: row.id,
    legacyUserId: row.id,
    username: row.username,
    email: row.email,
    name: row.name || row.username || row.email,
    initials: row.initials || String(row.name || row.username || row.email || '').slice(0, 2).toUpperCase(),
    avatarUrl: row.avatarUrl || null,
    role: row.role,
    department: row.department,
    status: row.disabled ? 'DISABLED' : 'ACTIVE',
    disabled: Boolean(row.disabled),
    permissions: getRolePermissions(row.role)
  };
}

async function findLocalUser(identifier) {
  const { listRows } = await developmentDataStore();
  const normalized = normalizeIdentifier(identifier);
  return listRows('users').data.find((user) => (
    normalizeIdentifier(user.email) === normalized
    || normalizeIdentifier(user.username) === normalized
  )) || null;
}

async function createLocalSession(user, ipAddress, rememberMe = false) {
  const { insertRows, updateRows } = await developmentDataStore();
  const token = crypto.randomBytes(32).toString('hex');
  const ttlMs = rememberMe ? env.auth.rememberSessionTtlMs : env.auth.sessionTtlMs;
  insertRows('sessions', {
    userId: user.id,
    profileId: user.profileId || user.id,
    tokenHash: digestSessionToken(token),
    expiresAt: new Date(Date.now() + ttlMs).toISOString(),
    ipAddress: ipAddress || null,
    revokedAt: null,
    lastSeenAt: new Date().toISOString()
  });
  updateRows('users', [{ column: 'id', value: user.id }], { lastLoginAt: new Date().toISOString() });
  return { token, user: toSafeUser(user), expiresInMs: ttlMs };
}

async function loginLocal(identifier, password, ipAddress, rememberMe = false) {
  const row = await findLocalUser(identifier);
  const user = toLocalApplicationUser(row);
  if (!row || !user || !verifyPassword(password, row.password)) {
    recordLoginFailure(identifier, ipAddress);
    await recordSystemLog({ level: 'WARN', category: 'AUTHENTICATION', service: 'auth', action: 'login.failed', message: 'Failed login attempt.', statusCode: 401, metadata: { identifier: String(identifier || '').trim().toLowerCase().slice(0, 254), ipAddress: String(ipAddress || '') } });
    devAuthLog('login failed (local JSON backend)', { identifier: normalizeIdentifier(identifier), reason: !row ? 'no matching user in database.json' : !user ? 'user has no recognized role' : 'incorrect password' });
    throw failure('Invalid email or password.', 401, 'AUTH_INVALID_CREDENTIALS');
  }
  if (user.disabled) {
    await recordSystemLog({ level: 'WARN', category: 'SECURITY', service: 'auth', action: 'login.disabled_account', message: 'Login denied for disabled account.', user, statusCode: 403 });
    devAuthLog('login denied — account disabled (local JSON backend)', { identifier: normalizeIdentifier(identifier) });
    throw failure('This account is disabled. Contact your administrator.', 403, 'AUTH_ACCOUNT_INACTIVE');
  }
  clearLoginFailures(identifier, ipAddress);
  const result = await createLocalSession(user, ipAddress, rememberMe);
  await recordSystemLog({ level: 'INFO', category: 'AUTHENTICATION', service: 'auth', action: 'login.succeeded', message: 'User authenticated.', user, statusCode: 201 });
  devAuthLog('login succeeded (local JSON backend)', { identifier: normalizeIdentifier(identifier), role: user.role });
  return result;
}

async function getLocalUserForToken(token) {
  if (!token) return null;
  const { listRows } = await developmentDataStore();
  const tokenHash = digestSessionToken(token);
  const now = Date.now();
  const session = [...listRows('sessions').data]
    .reverse()
    .find((item) => (
      item.tokenHash === tokenHash
      && !item.revokedAt
      && Date.parse(item.expiresAt || 0) > now
    ));
  if (!session) return null;
  const user = listRows('users', { filters: [{ column: 'id', value: session.userId ?? session.profileId }], single: true }).data;
  return toLocalApplicationUser(user);
}

async function createSession(user, ipAddress, rememberMe = false) {
  const token = crypto.randomBytes(32).toString('hex'); const ttlMs = rememberMe ? env.auth.rememberSessionTtlMs : env.auth.sessionTtlMs;
  await authQuery('insert into public.security_sessions(profile_id,token_hash,expires_at,ip_address) values($1,$2,$3,$4)', [user.profileId || user.id, digestSessionToken(token), new Date(Date.now() + ttlMs).toISOString(), ipAddress || null]);
  await authQuery('update public.profiles set last_login_at = now(), updated_at = now() where id = $1', [user.profileId || user.id]);
  return { token, user: toSafeUser(user), expiresInMs: ttlMs };
}

function twoFactorApplies(user, settings) {
  if (!settings?.enabled) return false;
  const roles = Array.isArray(settings.requiredRoles) ? settings.requiredRoles : [];
  return roles.length === 0 || roles.includes(user.role);
}

async function createTwoFactorChallenge(user, ipAddress, rememberMe) {
  const settings = await getAdminSetting('two_factor');
  if (!twoFactorApplies(user, settings)) return null;
  const code = String(crypto.randomInt(100000, 1000000));
  const ttlMinutes = Math.max(1, Number(settings.codeTtlMinutes || 10));
  const challengeId = crypto.randomBytes(24).toString('hex');
  twoFactorChallenges.set(challengeId, {
    user,
    rememberMe,
    ipAddress,
    codeHash: digestCode(code),
    expiresAt: Date.now() + ttlMinutes * 60 * 1000,
    attempts: 0
  });
  const { sendTwoFactorCodeEmail } = await import('./microsoftMail.service.js');
  const delivery = await sendTwoFactorCodeEmail({ user, code, ttlMinutes });
  if (delivery.skipped) {
    twoFactorChallenges.delete(challengeId);
    throw failure('Two-factor email could not be sent because Microsoft email is not configured.', 503, 'AUTH_2FA_EMAIL_UNAVAILABLE');
  }
  return { challengeId, method: 'email', destination: user.email };
}

export function getBearerToken(req) {
  const match = /^Bearer\s+(.+)$/i.exec(req.get('authorization') || ''); return match?.[1] || '';
}

export async function login(identifier, password, ipAddress, rememberMe = false) {
  if (!String(identifier || '').trim() || typeof password !== 'string' || !password) throw failure('Email and password are required.', 400, 'AUTH_REQUIRED_FIELDS');
  assertLoginAllowed(identifier, ipAddress);
  const normalized = normalizeIdentifier(identifier);
  let rows;
  try {
    ({ rows } = await authQuery(profileQuery('lower(p.email) = $1 or lower(coalesce(p.username, \'\')) = $1'), [normalized]));
  } catch (error) {
    if (error?.code !== 'AUTH_DATABASE_FALLBACK' && !localAuthFallbackAllowed()) throw error;
    if (error?.code !== 'AUTH_DATABASE_FALLBACK') {
      console.warn('Authentication is using local development fallback because PostgreSQL is unavailable.', { code: error?.code });
    }
    devAuthLog('DATABASE_URL is not configured — authenticating against the local JSON fallback (database.json), not PostgreSQL', { identifier: normalized });
    return loginLocal(identifier, password, ipAddress, rememberMe);
  }
  const row = rows[0]; const user = toApplicationUser(row);
  if (!row || !user || !verifyPassword(password, row.password_hash)) {
    recordLoginFailure(identifier, ipAddress);
    await recordSystemLog({ level: 'WARN', category: 'AUTHENTICATION', service: 'auth', action: 'login.failed', message: 'Failed login attempt.', statusCode: 401, metadata: { identifier: String(identifier || '').trim().toLowerCase().slice(0, 254), ipAddress: String(ipAddress || '') } });
    devAuthLog('login failed (PostgreSQL backend)', { identifier: normalized, reason: !row ? 'no matching profiles row for this email/username' : !user ? 'profile has no recognized role' : 'incorrect password' });
    throw failure('Invalid email or password.', 401, 'AUTH_INVALID_CREDENTIALS');
  }
  if (user.status !== 'ACTIVE') {
    await recordSystemLog({ level: 'WARN', category: 'SECURITY', service: 'auth', action: 'login.disabled_account', message: 'Login denied for disabled account.', user, statusCode: 403 });
    devAuthLog('login denied — account disabled (PostgreSQL backend)', { identifier: normalized, status: user.status });
    throw failure('This account is disabled. Contact your administrator.', 403, 'AUTH_ACCOUNT_INACTIVE');
  }
  clearLoginFailures(identifier, ipAddress);
  const challenge = await createTwoFactorChallenge(user, ipAddress, rememberMe);
  if (challenge) return { requiresTwoFactor: true, ...challenge };
  const result = await createSession(user, ipAddress, rememberMe);
  await recordSystemLog({ level: 'INFO', category: 'AUTHENTICATION', service: 'auth', action: 'login.succeeded', message: 'User authenticated.', user, statusCode: 201 });
  devAuthLog('login succeeded (PostgreSQL backend)', { identifier: normalized, role: user.role });
  return result;
}

export async function verifyTwoFactorChallenge(challengeId, code, ipAddress) {
  const challenge = twoFactorChallenges.get(String(challengeId || ''));
  if (!challenge || challenge.expiresAt < Date.now()) {
    if (challenge) twoFactorChallenges.delete(challengeId);
    throw failure('Verification code expired. Please sign in again.', 401, 'AUTH_2FA_EXPIRED');
  }
  if (challenge.attempts >= 5) {
    twoFactorChallenges.delete(challengeId);
    throw failure('Too many verification attempts. Please sign in again.', 429, 'AUTH_2FA_RATE_LIMITED');
  }
  challenge.attempts += 1;
  if (digestCode(code) !== challenge.codeHash) throw failure('Invalid verification code.', 401, 'AUTH_2FA_INVALID');
  twoFactorChallenges.delete(challengeId);
  return createSession(challenge.user, ipAddress || challenge.ipAddress, challenge.rememberMe);
}

export async function getUserForToken(token) {
  if (!token) return null;
  let rows;
  try {
    ({ rows } = await authQuery(profileQuery('p.id = (select profile_id from public.security_sessions where token_hash = $1 and revoked_at is null and expires_at > now() order by created_at desc limit 1)'), [digestSessionToken(token)]));
  } catch (error) {
    if (error?.code !== 'AUTH_DATABASE_FALLBACK' && !localAuthFallbackAllowed()) throw error;
    return getLocalUserForToken(token);
  }
  return toApplicationUser(rows[0]);
}

export async function logout(token) {
  if (!token) return;
  try {
    await authQuery('update public.security_sessions set revoked_at = now() where token_hash = $1 and revoked_at is null', [digestSessionToken(token)]);
  } catch (error) {
    if (error?.code !== 'AUTH_DATABASE_FALLBACK' && !localAuthFallbackAllowed()) throw error;
    const { updateRows } = await developmentDataStore();
    updateRows('sessions', [{ column: 'tokenHash', value: digestSessionToken(token) }], { revokedAt: new Date().toISOString() });
  }
}

export async function refreshSession(token) {
  const user = await getUserForToken(token); if (!user) return null;
  try {
    await authQuery('update public.security_sessions set last_seen_at = now(), expires_at = $2 where token_hash = $1 and revoked_at is null', [digestSessionToken(token), new Date(Date.now() + env.auth.sessionTtlMs).toISOString()]);
  } catch (error) {
    if (error?.code !== 'AUTH_DATABASE_FALLBACK' && !localAuthFallbackAllowed()) throw error;
    const { updateRows } = await developmentDataStore();
    updateRows('sessions', [{ column: 'tokenHash', value: digestSessionToken(token) }], {
      lastSeenAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + env.auth.sessionTtlMs).toISOString()
    });
  }
  return user;
}
