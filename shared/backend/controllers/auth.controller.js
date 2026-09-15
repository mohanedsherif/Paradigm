import { env } from '../config/env.js';
import { getBearerToken, login, logout, refreshSession, verifyTwoFactorChallenge } from '../services/auth.service.js';
import { clearCsrfCookie, issueCsrfToken } from '../middleware/csrf.middleware.js';

function sessionCookie(token, maxAge = env.auth.sessionTtlMs) {
  const parts = [
    `${env.auth.sessionCookieName}=${encodeURIComponent(token || '')}`,
    'Path=/',
    'HttpOnly',
    `SameSite=${env.auth.cookieSameSite}`,
    `Max-Age=${Math.floor(maxAge / 1000)}`
  ];
  if (env.auth.cookieSecure) parts.push('Secure');
  return parts.join('; ');
}

function requestToken(req) {
  const cookieHeader = req.get('cookie') || '';
  const cookie = cookieHeader.split(';').map((item) => item.trim()).find((item) => item.startsWith(`${env.auth.sessionCookieName}=`));
  return getBearerToken(req) || (cookie ? decodeURIComponent(cookie.slice(env.auth.sessionCookieName.length + 1)) : '');
}

export async function postLogin(req, res) {
  const result = await login(req.body.email || req.body.username, req.body.password, req.ip, req.body.rememberMe === true);
  if (result.requiresTwoFactor) {
    res.status(202).json({ data: result });
    return;
  }
  res.setHeader('Set-Cookie', sessionCookie(result.token, result.expiresInMs));
  issueCsrfToken(req, res);
  res.status(201).json({ data: { user: result.user } });
}

export async function postVerifyTwoFactor(req, res) {
  const result = await verifyTwoFactorChallenge(req.body.challengeId, req.body.code, req.ip);
  res.setHeader('Set-Cookie', sessionCookie(result.token, result.expiresInMs));
  issueCsrfToken(req, res);
  res.status(201).json({ data: { user: result.user } });
}

export function getMe(req, res) {
  issueCsrfToken(req, res);
  res.json({ data: req.safeUser });
}

export async function postLogout(req, res) {
  const token = requestToken(req);
  res.setHeader('Set-Cookie', [sessionCookie('', 0), clearCsrfCookie()]);
  if (token) await logout(token);
  res.json({ data: { ok: true } });
}

export async function postRefresh(req, res) {
  const token = requestToken(req);
  const user = await refreshSession(token);
  if (!user) {
    const error = new Error('Session expired. Please sign in again.');
    error.status = 401;
    throw error;
  }
  res.setHeader('Set-Cookie', sessionCookie(token));
  issueCsrfToken(req, res);
  res.json({ data: { user: req.safeUser } });
}
