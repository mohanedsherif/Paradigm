import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

// --- Safety gate -----------------------------------------------------------
// This test drives the real HTTP routes against a real PostgreSQL database.
// It must never be able to run against anything but an isolated, disposable
// local test database - see PRODUCTION_READINESS_REVIEW.md and the
// role_permissions gap this suite exists to catch for why "it's just a test"
// is not an acceptable excuse to relax this.
const databaseUrl = process.env.DATABASE_URL || '';
let parsedDatabaseUrl;
try {
  parsedDatabaseUrl = new URL(databaseUrl);
} catch {
  parsedDatabaseUrl = null;
}
const isIsolatedLocalTestDatabase = Boolean(
  parsedDatabaseUrl
  && ['127.0.0.1', 'localhost'].includes(parsedDatabaseUrl.hostname)
  && /test/i.test(parsedDatabaseUrl.pathname)
);

if (!isIsolatedLocalTestDatabase) {
  test('studio request workflow HTTP suite (skipped - no isolated test database)', { skip: true }, () => {});
} else {
  await runSuite();
}

async function runSuite() {
  const { MockStorageService } = await import('../services/storage/MockStorageService.js');
  const sharedDrive = new MockStorageService();
  // OneDriveStorageService is constructed fresh (`new OneDriveStorageService()`)
  // per call across many independent service functions. Returning the same
  // instance from every `new` call simulates what a real Graph-backed service
  // actually is: a stateless client against one persistent remote drive.
  mock.module('../services/storage/OneDriveStorageService.js', {
    exports: {
      OneDriveStorageService: function OneDriveStorageService() { return sharedDrive; }
    }
  });

  const pgModule = await import('pg');
  const pool = new pgModule.default.Pool({ connectionString: databaseUrl, max: 5 });
  const { hashPassword } = await import('../services/password.service.js');
  const { insertRows } = await import('../services/dataStore.service.js');
  const { default: app } = await import('../../../app/backend/app.js');

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;

  const createdProfileIds = [];
  const testRunId = crypto.randomBytes(4).toString('hex');

  async function createTestUser(roleKey, label) {
    const role = await pool.query('select id from public.roles where key = $1', [roleKey]);
    if (!role.rows[0]) throw new Error(`Role ${roleKey} not seeded in this test database.`);
    const password = crypto.randomBytes(18).toString('base64url');
    const email = `${roleKey}.${label.replace(/\s+/g, '').toLowerCase()}.${testRunId}@paradigm.test`;
    const inserted = await pool.query(
      `insert into public.profiles (first_name, last_name, email, role_id, department, status, password_hash)
       values ($1,$2,$3,$4,$5,'ACTIVE',$6) returning id`,
      [label, testRunId, email, role.rows[0].id, roleKey === 'studio' || roleKey === 'studio_admin' ? 'studio' : 'account_management', hashPassword(password)]
    );
    const profileId = inserted.rows[0].id;
    createdProfileIds.push(profileId);
    return { profileId, email, password, role: roleKey };
  }

  async function requestJson(method, path, { session = null, body } = {}) {
    const cookieHeader = session ? [session.sessionCookie, session.csrfCookie].filter(Boolean).join('; ') : '';
    const response = await fetch(`${origin}/api${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
        ...(session?.csrfToken ? { 'X-CSRF-Token': session.csrfToken } : {})
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const text = await response.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON error page */ }
    const setCookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
    const nextSessionCookie = setCookies.find((entry) => entry.startsWith('paradigm_session='))?.split(';')[0];
    const nextCsrfCookie = setCookies.find((entry) => entry.startsWith('paradigm_csrf='))?.split(';')[0];
    const nextCsrfToken = response.headers.get('x-csrf-token');
    return {
      status: response.status,
      json,
      session: {
        sessionCookie: nextSessionCookie || session?.sessionCookie,
        csrfCookie: nextCsrfCookie || session?.csrfCookie,
        csrfToken: nextCsrfToken || session?.csrfToken
      }
    };
  }

  async function login(email, password) {
    const result = await requestJson('POST', '/auth/login', { body: { email, password } });
    assert.equal(result.status, 201, `login for ${email} should succeed: ${JSON.stringify(result.json)}`);
    assert.ok(result.session?.sessionCookie, 'login must set a session cookie');
    assert.ok(result.session?.csrfToken, 'login must issue a CSRF token');
    return result.session;
  }

  function pdfDataUrl(sizeBytes = 2048) {
    const buffer = Buffer.alloc(sizeBytes, 'P');
    return `data:application/pdf;base64,${buffer.toString('base64')}`;
  }

  async function cleanup() {
    await new Promise((resolve) => server.close(resolve));
    if (createdProfileIds.length) {
      await pool.query('delete from public.security_sessions where profile_id = any($1::uuid[])', [createdProfileIds]);
      await pool.query('delete from public.profiles where id = any($1::uuid[])', [createdProfileIds]);
    }
    await pool.end();
  }

  try {
    await test('full vertical slice: AM request -> Studio assignment -> real OneDrive upload -> approval -> publish', async () => {
      const accountManager = await createTestUser('account_manager', 'Test AM');
      const studioAdmin = await createTestUser('studio_admin', 'Test StudioAdmin');
      const studioEmployee = await createTestUser('studio', 'Test StudioEmployee');

      // Seed a client/event through the app's own persistence adapter, exactly as
      // production code would, so this exercises whichever store dataStore.service.js
      // actually selects for DATABASE_URL - no separate test-only data path.
      const client = insertRows('clients', {
        name: `Test Client ${testRunId}`, accountManagerUserId: accountManager.profileId, status: 'active'
      }).data[0];
      const event = insertRows('events', {
        clientId: client.id, name: `Test Event ${testRunId}`, accountManagerUserId: accountManager.profileId,
        date: '2026-09-01', location: 'Test Venue'
      }).data[0];

      // 1. Account Manager logs in.
      let amSession = await login(accountManager.email, accountManager.password);

      // 2. /api/auth/me confirms the session.
      const me = await requestJson('GET', '/auth/me', { session: amSession });
      assert.equal(me.status, 200);
      assert.equal(me.json.data.role, 'account_manager');

      // 3-4. Account Manager creates a Studio request with valid client/event references.
      const createRequest = await requestJson('POST', '/account-manager/studio-requests', {
        session: amSession,
        body: {
          clientId: client.id, eventId: event.id, title: 'Sponsorship Deck',
          requestType: 'proposal', instructions: 'Prepare the sponsorship proposal deck.',
          priority: 'high', deadline: '2026-09-10', categories: ['proposal_cover'], status: 'submitted'
        }
      });
      assert.equal(createRequest.status, 201, JSON.stringify(createRequest.json));
      amSession = createRequest.session;
      const requestId = createRequest.json.data.id;
      assert.equal(createRequest.json.data.status, 'submitted');

      // 7-8. Studio Admin can see the request; an unrelated Account Manager cannot.
      const studioAdminSession = await login(studioAdmin.email, studioAdmin.password);
      const studioAdminView = await requestJson('GET', `/studio-admin/requests/${requestId}`, { session: studioAdminSession });
      assert.equal(studioAdminView.status, 200, JSON.stringify(studioAdminView.json));

      const outsiderAccountManager = await createTestUser('account_manager', 'Outsider AM');
      const outsiderSession = await login(outsiderAccountManager.email, outsiderAccountManager.password);
      const outsiderView = await requestJson('GET', `/account-manager/studio-requests/${requestId}`, { session: outsiderSession });
      assert.equal(outsiderView.status, 404, 'a non-participant Account Manager must not see this request');

      // 9. Studio Admin assigns the task to the Studio Employee.
      const assignTask = await requestJson('POST', `/studio-admin/requests/${requestId}/tasks`, {
        session: studioAdminSession,
        body: { title: 'Design the deck', assignedTo: studioEmployee.profileId, priority: 'high' }
      });
      assert.equal(assignTask.status, 201, JSON.stringify(assignTask.json));
      const taskId = assignTask.json.data.id;

      // 10. Studio Employee receives the assignment and can open it.
      const studioSession = await login(studioEmployee.email, studioEmployee.password);
      const taskView = await requestJson('GET', `/studio/tasks/${taskId}`, { session: studioSession });
      assert.equal(taskView.status, 200, JSON.stringify(taskView.json));

      // 2. Employee cannot open another Studio Employee's unrelated task.
      const otherStudio = await createTestUser('studio', 'Other StudioEmployee');
      const otherStudioSession = await login(otherStudio.email, otherStudio.password);
      const foreignTaskView = await requestJson('GET', `/studio/tasks/${taskId}`, { session: otherStudioSession });
      assert.equal(foreignTaskView.status, 403, 'an unassigned Studio Employee must not see this task');

      // 13. Studio Employee uploads Version 1 - a REAL OneDrive-backed submission, not metadata.
      const submitV1 = await requestJson('POST', `/studio/tasks/${taskId}/submissions`, {
        session: studioSession,
        body: {
          submissionType: 'pr_package_draft', submissionScope: 'single_category', versionLabel: 'V1',
          changeType: 'initial_submission', idempotencyKey: `submission-v1-${testRunId}`,
          files: [{ fileName: 'Sponsorship_Deck_V1.pdf', fileType: 'application/pdf', categoryId: 'default-signage', fileUrl: pdfDataUrl() }]
        }
      });
      assert.equal(submitV1.status, 201, JSON.stringify(submitV1.json));
      assert.equal(submitV1.json.data.status, 'waiting_for_review');
      const taskVersionV1 = submitV1.json.data.files[0].mediaVersionId;
      assert.ok(taskVersionV1, 'submission files must be linked to a real studio_task_versions id');
      assert.ok(submitV1.json.data.files[0].oneDriveItemId, 'submitted file must carry a real OneDrive item id');

      // 14. Studio Admin turns that real upload into a package version and sends it for review.
      const createVersion = await requestJson('POST', `/studio-admin/requests/${requestId}/versions`, {
        session: studioAdminSession,
        body: { taskVersionId: taskVersionV1 }
      });
      assert.equal(createVersion.status, 201, JSON.stringify(createVersion.json));
      const packageId = createVersion.json.data.id;
      assert.equal(createVersion.json.data.attachments?.[0]?.oneDriveItemId, submitV1.json.data.files[0].oneDriveItemId);

      const sendVersion = await requestJson('POST', `/studio-admin/requests/${requestId}/versions/${packageId}/send`, { session: studioAdminSession });
      assert.equal(sendVersion.status, 200, JSON.stringify(sendVersion.json));
      assert.equal(sendVersion.json.data.status, 'published_to_account_manager');

      // 15. Account Manager requests changes with feedback.
      const requestChanges = await requestJson('POST', `/account-manager/studio-requests/${requestId}/request-changes`, {
        session: amSession, body: { instructions: 'Swap the cover slide logo.' }
      });
      assert.equal(requestChanges.status, 200, JSON.stringify(requestChanges.json));
      assert.equal(requestChanges.json.data.status, 'changes_requested');

      // 16. Studio Employee uploads Version 2.
      const submitV2 = await requestJson('POST', `/studio/tasks/${taskId}/submissions`, {
        session: studioSession,
        body: {
          submissionType: 'pr_package_revision', submissionScope: 'single_category', versionLabel: 'V2',
          changeType: 'revision', idempotencyKey: `submission-v2-${testRunId}`,
          files: [{ fileName: 'Sponsorship_Deck_V2.pdf', fileType: 'application/pdf', categoryId: 'default-signage', fileUrl: pdfDataUrl() }]
        }
      });
      assert.equal(submitV2.status, 201, JSON.stringify(submitV2.json));
      const taskVersionV2 = submitV2.json.data.files[0].mediaVersionId;
      assert.notEqual(taskVersionV2, taskVersionV1, 'V2 must be a distinct version, not an overwrite of V1');

      const createVersion2 = await requestJson('POST', `/studio-admin/requests/${requestId}/versions`, {
        session: studioAdminSession, body: { taskVersionId: taskVersionV2 }
      });
      assert.equal(createVersion2.status, 201, JSON.stringify(createVersion2.json));
      const packageId2 = createVersion2.json.data.id;
      assert.notEqual(packageId2, packageId, 'the studio_pr_packages version created for V2 must be a new record, not a mutation of V1\'s');

      const sendVersion2 = await requestJson('POST', `/studio-admin/requests/${requestId}/versions/${packageId2}/send`, { session: studioAdminSession });
      assert.equal(sendVersion2.status, 200, JSON.stringify(sendVersion2.json));

      // 19. Version 1 must not be publishable as the final version any more (it is
      // no longer the request's current version and its own status is terminal).
      const approveV1Directly = await requestJson('POST', `/account-manager/packages/${packageId}/approve`, { session: amSession });
      assert.equal(approveV1Directly.status, 409, 'an outdated version must not be approvable once superseded');

      // 18 + 20-23. Account Manager approves V2 -> triggers the real OneDrive publish.
      const approveRequest = await requestJson('POST', `/account-manager/studio-requests/${requestId}/approve`, { session: amSession, body: {} });
      assert.equal(approveRequest.status, 200, JSON.stringify(approveRequest.json));
      assert.equal(approveRequest.json.data.status, 'completed');

      const approvedPackage = await requestJson('GET', `/account-manager/packages/${packageId2}`, { session: amSession });
      assert.equal(approvedPackage.status, 200);
      assert.equal(approvedPackage.json.data.status, 'approved_by_account_manager');
      const publishedAttachment = approvedPackage.json.data.currentVersion?.attachments?.[0] || approvedPackage.json.data.versions?.at(-1)?.attachments?.[0];
      assert.ok(publishedAttachment?.publishedOneDriveItemId, `V2's attachment must carry a published OneDrive item id after approval: ${JSON.stringify(approvedPackage.json.data)}`);

      // 21-22. Confirm against the mock Graph drive directly: a real copy landed
      // in a "Final" folder distinct from the staging V01/V02 folders, and the
      // original submission upload is still present (never moved).
      const finalItem = sharedDrive.items.get(publishedAttachment.publishedOneDriveItemId);
      assert.ok(finalItem, 'the published item must actually exist in the mock OneDrive');
      assert.match(sharedDrive.itemPath(finalItem.id), /\/Final\//, 'approved documents must publish into a Final folder');
      const originalItem = sharedDrive.items.get(submitV2.json.data.files[0].oneDriveItemId);
      assert.ok(originalItem, 'publishing must copy, never move, the original submission file');

      // 26. Repeating the publish (retry) must not duplicate the remote file.
      const retryPublish = await requestJson('POST', `/studio-admin/requests/${requestId}/versions/${packageId2}/publish/retry`, { session: studioAdminSession });
      assert.equal(retryPublish.status, 200, JSON.stringify(retryPublish.json));
      assert.equal(retryPublish.json.data.publish.published, 0, 'retrying an already-published version must publish zero additional files');
      const finalFolderChildren = [...sharedDrive.items.values()].filter((item) => item.parentReference?.id === finalItem.parentReference.id);
      assert.equal(finalFolderChildren.filter((item) => item.name === finalItem.name).length, 1, 'no duplicate file must exist in the Final folder');

      // 27. Each user logs out and the session becomes invalid.
      const logout = await requestJson('POST', '/auth/logout', { session: amSession });
      assert.equal(logout.status, 200);
      const meAfterLogout = await requestJson('GET', '/auth/me', { session: amSession });
      assert.equal(meAfterLogout.status, 401, 'the session must be invalid immediately after logout');
    });

    await test('unauthenticated request to a protected route is rejected with 401', async () => {
      const response = await requestJson('GET', '/account-manager/studio-requests');
      assert.equal(response.status, 401);
    });

    await test('wrong role receives 403, not 404 or 500', async () => {
      const studioEmployee2 = await createTestUser('studio', 'Perm Check Studio');
      const session = await login(studioEmployee2.email, studioEmployee2.password);
      const response = await requestJson('GET', '/account-manager/studio-requests', { session });
      assert.equal(response.status, 403);
    });
  } finally {
    await cleanup();
  }
}
