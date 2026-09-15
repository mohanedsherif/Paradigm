import assert from 'node:assert/strict';
import test from 'node:test';
import { csrfProtection, issueCsrfToken } from '../middleware/csrf.middleware.js';
import { clearRateLimitBuckets, createRateLimiter } from '../middleware/rateLimit.middleware.js';
import { env } from '../config/env.js';

function request({ method = 'POST', path = '/api/example', cookie = '', csrf = '', ip = '127.0.0.1' } = {}) {
  const headers = { cookie, 'x-csrf-token': csrf };
  return {
    method,
    path,
    ip,
    socket: {},
    get(name) { return headers[String(name).toLowerCase()] || ''; }
  };
}

function response() {
  const headers = new Map();
  return {
    statusCode: 200,
    payload: null,
    setHeader(name, value) { headers.set(name.toLowerCase(), value); },
    append(name, value) {
      const key = name.toLowerCase();
      const current = headers.get(key);
      headers.set(key, current ? [...(Array.isArray(current) ? current : [current]), value] : value);
    },
    getHeader(name) { return headers.get(name.toLowerCase()); },
    status(value) { this.statusCode = value; return this; },
    json(value) { this.payload = value; return this; }
  };
}

test('CSRF protection rejects cookie-authenticated mutations without a matching token', () => {
  const req = request({ cookie: `${env.auth.sessionCookieName}=session` });
  const res = response();
  let continued = false;
  csrfProtection(req, res, () => { continued = true; });
  assert.equal(continued, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.payload.code, 'CSRF_TOKEN_INVALID');
});

test('issued CSRF token permits the matching cookie and request header', () => {
  const issueRequest = request();
  const issueResponse = response();
  const token = issueCsrfToken(issueRequest, issueResponse);
  assert.match(token, /^[a-f0-9]{64}$/);

  const req = request({
    cookie: `${env.auth.sessionCookieName}=session; paradigm_csrf=${token}`,
    csrf: token
  });
  let continued = false;
  csrfProtection(req, response(), () => { continued = true; });
  assert.equal(continued, true);
});

test('session setup and cleanup ignore a stale session cookie', () => {
  for (const path of ['/api/auth/login', '/api/auth/2fa/verify', '/api/auth/logout']) {
    let continued = false;
    csrfProtection(request({ path, cookie: `${env.auth.sessionCookieName}=expired-session` }), response(), () => {
      continued = true;
    });
    assert.equal(continued, true, `${path} should reach its own validation or cleanup handler`);
  }
});

test('auth route limiter applies across identifiers from the same IP', () => {
  clearRateLimitBuckets();
  const limiter = createRateLimiter({ scope: 'test-auth', windowMs: 60_000, max: 2 });
  const statuses = [];
  for (let index = 0; index < 3; index += 1) {
    const res = response();
    limiter(request({ ip: '203.0.113.10' }), res, () => {});
    statuses.push(res.statusCode);
  }
  assert.deepEqual(statuses, [200, 200, 429]);
});
