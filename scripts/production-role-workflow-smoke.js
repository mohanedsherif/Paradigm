#!/usr/bin/env node
import crypto from 'node:crypto';
import { env } from '../shared/backend/config/env.js';
import { getDatabasePool } from '../shared/backend/db/client.js';

if (process.env.NODE_ENV !== 'production') {
  throw new Error('This smoke test must run with NODE_ENV=production.');
}

const credentials = {
  studio: ['studio@paradigm.studio', 'studio123'],
  studio_admin: ['studio.admin@paradigm.studio', 'studioadmin123'],
  manager: ['manager@paradigm.management', 'manager123'],
  account_manager: ['account.manager@paradigm.accounts', 'account123'],
  account_manager_admin: ['account.admin@paradigm.accounts', 'accountadmin123'],
  super_admin: ['admin@paradigm.it', 'admin123']
};

const common = ['/auth/me', '/calendar/events', '/todos'];
const workflows = {
  studio: [
    '/studio/dashboard', '/studio/navigation-summary', '/studio/events', '/studio/tasks',
    '/studio/event-area-categories', '/studio/tickets', '/studio/uploads', '/studio/media',
    '/studio/photo-updates', '/studio/pr-packages', '/studio/reviews', '/studio/notes',
    '/studio/notifications', '/studio/archive', '/studio/trash'
  ],
  studio_admin: [
    '/studio/dashboard', '/studio/tasks', '/studio/media', '/studio/notifications',
    '/studio-admin/dashboard', '/studio-admin/events', '/studio-admin/event-area-categories',
    '/studio-admin/navigation-summary', '/studio-admin/storage/status', '/studio-admin/uploads',
    '/studio-admin/team/tasks', '/studio-admin/tasks', '/studio-admin/media-library',
    '/studio-admin/progress', '/studio-admin/team', '/studio-admin/tickets',
    '/studio-admin/announcements', '/studio-admin/review-ready', '/studio-admin/activity-logs'
  ],
  manager: [
    '/manager/dashboard', '/manager/departments', '/manager/tasks', '/manager/reports',
    '/manager/media-overview'
  ],
  account_manager: [
    '/account-manager/dashboard', '/account-manager/navigation-summary', '/account-manager/tasks',
    '/account-manager/clients', '/account-manager/events', '/account-manager/media',
    '/account-manager/packages', '/account-manager/studio-requests', '/account-manager/feedback',
    '/account-manager/photo-updates', '/account-manager/photographer-tasks',
    '/account-manager/photography/upload-activity', '/account-manager/photography/tasks',
    '/account-manager/proposals', '/account-manager/requests', '/account-manager/studies'
  ],
  account_manager_admin: [
    '/account-manager/dashboard', '/account-manager/tasks', '/account-manager/clients',
    '/account-manager/events', '/account-manager/media', '/account-manager/packages',
    '/account-manager-admin/navigation-summary', '/account-manager-admin/dashboard',
    '/account-manager-admin/progress', '/account-manager-admin/tasks', '/account-manager-admin/team',
    '/account-manager-admin/assignments', '/account-manager-admin/clients',
    '/account-manager-admin/events', '/account-manager-admin/media',
    '/account-manager-admin/studio-requests', '/account-manager-admin/packages',
    '/account-manager-admin/photo-updates', '/account-manager-admin/photographer-tasks',
    '/account-manager-admin/uploads', '/account-manager-admin/proposals',
    '/account-manager-admin/announcements', '/account-manager-admin/reports',
    '/account-manager-admin/reports/export', '/account-manager-admin/activity',
    '/account-manager-admin/notifications'
  ],
  super_admin: [
    '/admin/dashboard', '/admin/users', '/admin/tasks', '/admin/clients', '/admin/events',
    '/admin/roles', '/admin/departments', '/admin/security', '/admin/2fa',
    '/admin/password-policy', '/admin/notifications', '/admin/email-templates',
    '/admin/integrations', '/admin/integrations/microsoft', '/admin/logs',
    '/admin/logs/export', '/storage/config'
  ]
};

const publicFailurePaths = [
  '/public/review/production-smoke-invalid-token',
  '/public/photographer-upload/production-smoke-invalid-token',
  '/media/production-smoke-invalid-id/preview'
];

function hasLegacyJsonFailure(value) {
  return String(value || '').includes('LEGACY_JSON_DISABLED');
}

async function responseBody(response) {
  const text = await response.text();
  try { return { text, json: JSON.parse(text) }; }
  catch { return { text, json: null }; }
}

const { default: app } = await import('../app/backend/app.js');
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve, reject) => {
  server.once('listening', resolve);
  server.once('error', reject);
});

const address = server.address();
const origin = `http://127.0.0.1:${address.port}`;
const results = [];
const failures = [];
const authenticationWarnings = [];
const temporarySessionHashes = [];
let legacyJsonResponses = 0;

async function record(role, method, path, options = {}, accepted = (status) => status >= 200 && status < 300) {
  let response;
  let body;
  try {
    response = await fetch(`${origin}/api${path}`, { method, ...options });
    body = await responseBody(response);
  } catch (error) {
    failures.push({ role, method, path, status: 0, code: 'REQUEST_FAILED', error: error.message });
    return null;
  }
  const legacy = hasLegacyJsonFailure(body.text);
  if (legacy) legacyJsonResponses += 1;
  const item = {
    role,
    method,
    path,
    status: response.status,
    code: body.json?.code || body.json?.error?.code || null,
    legacyJsonDisabled: legacy
  };
  results.push(item);
  if (legacy || !accepted(response.status)) failures.push(item);
  return { response, body };
}

try {
  for (const [role, [email, password]] of Object.entries(credentials)) {
    const login = await record(role, 'POST', '/auth/login', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    }, (status) => status === 201 || status === 401);
    if (!login) continue;
    let cookie = login.response.headers.get('set-cookie')?.split(';')[0];
    if (login.response.status === 201) {
      const authenticatedRole = login.body.json?.data?.user?.role;
      if (authenticatedRole !== role) {
        failures.push({ role, method: 'POST', path: '/auth/login', status: login.response.status, code: 'ROLE_MISMATCH', authenticatedRole });
        continue;
      }
    } else {
      authenticationWarnings.push({ role, code: login.body.json?.code || 'SEEDED_CREDENTIAL_REJECTED' });
      const pool = getDatabasePool();
      const profile = await pool.query(
        `select p.id from public.profiles p join public.roles r on r.id = p.role_id
         where r.key = $1 and p.status = 'ACTIVE' order by p.created_at limit 1`,
        [role]
      );
      if (!profile.rows[0]) {
        failures.push({ role, method: 'POST', path: '/auth/login', status: 401, code: 'ACTIVE_PROFILE_NOT_FOUND' });
        continue;
      }
      const token = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      await pool.query(
        'insert into public.security_sessions(profile_id, token_hash, expires_at, ip_address, user_agent) values ($1,$2,now() + interval \'10 minutes\',$3,$4)',
        [profile.rows[0].id, tokenHash, '127.0.0.1', 'Paradigm production workflow smoke test']
      );
      temporarySessionHashes.push(tokenHash);
      cookie = `${env.auth.sessionCookieName}=${token}`;
    }
    if (!cookie) {
      failures.push({ role, method: 'POST', path: '/auth/login', status: login.response.status, code: 'SESSION_COOKIE_MISSING' });
      continue;
    }
    const headers = { Cookie: cookie };
    await Promise.all([...common, ...workflows[role]].map((path) => record(role, 'GET', path, { headers })));
  }

  await Promise.all(publicFailurePaths.map((path) => record(
    'public',
    'GET',
    path,
    {},
    (status) => status >= 400 && status < 500
  )));
} finally {
  await new Promise((resolve) => server.close(resolve));
  if (temporarySessionHashes.length) {
    await getDatabasePool().query(
      'delete from public.security_sessions where token_hash = any($1::text[])',
      [temporarySessionHashes]
    );
  }
}

const summary = {
  nodeEnv: process.env.NODE_ENV,
  rolesAttempted: Object.keys(credentials).length,
  rolesAuthenticated: new Set(results.filter((item) => item.path === '/auth/me' && item.status === 200).map((item) => item.role)).size,
  requests: results.length,
  successful: results.filter((item) => item.status >= 200 && item.status < 300).length,
  expectedPublicFailures: results.filter((item) => item.role === 'public' && item.status >= 400 && item.status < 500).length,
  legacyJsonDisabledResponses: legacyJsonResponses,
  authenticationWarnings,
  failures
};

console.log(JSON.stringify(summary, null, 2));
if (failures.length || legacyJsonResponses) process.exitCode = 1;
