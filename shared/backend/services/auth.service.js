import crypto from 'crypto';
import { getDatabasePool } from '../db/client.js';
import { getRoleConfig, toSafeUser } from '../config/permissions.js';
import { verifyPassword } from './password.service.js';
import { env } from '../config/env.js';

const loginAttempts = new Map();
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
function database() {
  const pool = getDatabasePool();
  if (!pool) {
    console.error('Authentication database unavailable: DATABASE_URL is not configured.');
    throw failure('Authentication is temporarily unavailable.', 503, 'AUTH_DATABASE_UNAVAILABLE');
  }
  return pool;
}
async function authQuery(sql, params = []) {
  try {
    return await database().query(sql, params);
  } catch (error) {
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
function attemptKey(identifier, ipAddress) { return `${String(ipAddress || 'unknown')}:${normalizeIdentifier(identifier) || 'unknown'}`; }
function assertLoginAllowed(identifier, ipAddress) {
  const attempt = loginAttempts.get(attemptKey(identifier, ipAddress));
  if (attempt?.blockedUntil > Date.now()) throw failure('Too many sign-in attempts. Please try again later.', 429, 'AUTH_RATE_LIMITED');
}
function recordLoginFailure(identifier, ipAddress) {
  const key = attemptKey(identifier, ipAddress); const now = Date.now(); const previous = loginAttempts.get(key);
  const count = previous && now - previous.firstFailureAt < env.auth.loginWindowMs ? previous.count + 1 : 1;
  loginAttempts.set(key, { count, firstFailureAt: count === 1 ? now : previous.firstFailureAt, blockedUntil: count >= env.auth.loginMaxAttempts ? now + env.auth.loginBlockMs : 0 });
}
function clearLoginFailures(identifier, ipAddress) { loginAttempts.delete(attemptKey(identifier, ipAddress)); }

function profileQuery(whereClause) {
  return `select p.id, p.legacy_user_id, p.username, p.email, p.first_name, p.last_name, p.department, p.status,
    p.password_hash, p.last_login_at, r.key as role,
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
    role: row.role, department: row.department, status: row.status, disabled: row.status !== 'ACTIVE',
    permissions: row.permissions?.includes('*') ? ['*'] : row.permissions || []
  };
}

export function getBearerToken(req) {
  const match = /^Bearer\s+(.+)$/i.exec(req.get('authorization') || ''); return match?.[1] || '';
}

export async function login(identifier, password, ipAddress, rememberMe = false) {
  if (!String(identifier || '').trim() || typeof password !== 'string' || !password) throw failure('Email and password are required.', 400, 'AUTH_REQUIRED_FIELDS');
  assertLoginAllowed(identifier, ipAddress);
  const normalized = normalizeIdentifier(identifier);
  const { rows } = await authQuery(profileQuery('lower(p.email) = $1 or lower(coalesce(p.username, \'\')) = $1'), [normalized]);
  const row = rows[0]; const user = toApplicationUser(row);
  if (!row || !user || !verifyPassword(password, row.password_hash)) {
    recordLoginFailure(identifier, ipAddress); throw failure('Invalid email or password.', 401, 'AUTH_INVALID_CREDENTIALS');
  }
  if (user.status !== 'ACTIVE') throw failure('This account is disabled. Contact your administrator.', 403, 'AUTH_ACCOUNT_INACTIVE');
  const token = crypto.randomBytes(32).toString('hex'); const ttlMs = rememberMe ? env.auth.rememberSessionTtlMs : env.auth.sessionTtlMs;
  await authQuery('insert into public.security_sessions(profile_id,token_hash,expires_at,ip_address) values($1,$2,$3,$4)', [user.profileId || user.id, digestSessionToken(token), new Date(Date.now() + ttlMs).toISOString(), ipAddress || null]);
  await authQuery('update public.profiles set last_login_at = now(), updated_at = now() where id = $1', [user.profileId || user.id]);
  clearLoginFailures(identifier, ipAddress);
  return { token, user: toSafeUser(user), expiresInMs: ttlMs };
}

export async function getUserForToken(token) {
  if (!token) return null;
  const { rows } = await authQuery(profileQuery('p.id = (select profile_id from public.security_sessions where token_hash = $1 and revoked_at is null and expires_at > now() order by created_at desc limit 1)'), [digestSessionToken(token)]);
  return toApplicationUser(rows[0]);
}

export async function logout(token) {
  if (!token) return;
  await authQuery('update public.security_sessions set revoked_at = now() where token_hash = $1 and revoked_at is null', [digestSessionToken(token)]);
}

export async function refreshSession(token) {
  const user = await getUserForToken(token); if (!user) return null;
  await authQuery('update public.security_sessions set last_seen_at = now(), expires_at = $2 where token_hash = $1 and revoked_at is null', [digestSessionToken(token), new Date(Date.now() + env.auth.sessionTtlMs).toISOString()]);
  return user;
}
