import crypto from 'crypto';
import { env } from '../config/env.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const SESSION_SETUP_OR_CLEANUP_PATHS = new Set(['/api/auth/login', '/api/auth/2fa/verify', '/api/auth/logout']);
const CSRF_COOKIE_NAME = 'paradigm_csrf';

function parseCookies(req) {
  return Object.fromEntries((req.get('cookie') || '').split(';').flatMap((part) => {
    const separator = part.indexOf('=');
    if (separator < 0) return [];
    const name = part.slice(0, separator).trim();
    try {
      return [[name, decodeURIComponent(part.slice(separator + 1).trim())]];
    } catch {
      return [];
    }
  }));
}

function csrfCookie(token) {
  const parts = [
    `${CSRF_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `SameSite=${env.auth.cookieSameSite}`,
    `Max-Age=${Math.floor(env.auth.sessionTtlMs / 1000)}`
  ];
  if (env.auth.cookieSecure) parts.push('Secure');
  return parts.join('; ');
}

export function clearCsrfCookie() {
  const parts = [
    `${CSRF_COOKIE_NAME}=`,
    'Path=/',
    `SameSite=${env.auth.cookieSameSite}`,
    'Max-Age=0'
  ];
  if (env.auth.cookieSecure) parts.push('Secure');
  return parts.join('; ');
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left || ''));
  const rightBuffer = Buffer.from(String(right || ''));
  return leftBuffer.length === rightBuffer.length
    && leftBuffer.length > 0
    && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

export function issueCsrfToken(req, res) {
  const existing = parseCookies(req)[CSRF_COOKIE_NAME];
  const token = existing && /^[a-f0-9]{64}$/i.test(existing)
    ? existing
    : crypto.randomBytes(32).toString('hex');
  res.append('Set-Cookie', csrfCookie(token));
  res.setHeader('X-CSRF-Token', token);
  return token;
}

export function csrfProtection(req, res, next) {
  if (
    SAFE_METHODS.has(req.method)
    || !req.path.startsWith('/api')
    || SESSION_SETUP_OR_CLEANUP_PATHS.has(req.path)
  ) return next();

  const cookies = parseCookies(req);
  // CSRF is a cookie-authentication threat. Bearer-only API clients do not
  // implicitly attach credentials and therefore do not need a CSRF token.
  if (!cookies[env.auth.sessionCookieName]) return next();

  if (!safeEqual(cookies[CSRF_COOKIE_NAME], req.get('x-csrf-token'))) {
    res.status(403).json({ code: 'CSRF_TOKEN_INVALID', error: 'The security token is missing or invalid. Refresh the page and try again.' });
    return;
  }

  next();
}
