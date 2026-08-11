import assert from 'node:assert/strict';
import test from 'node:test';
import { requireAnyRole, requirePermission } from '../middleware/auth.middleware.js';

function invoke(middleware, user) {
  return new Promise((resolve) => middleware({ user, originalUrl: '/api/super-admin/system/logs' }, {}, (error) => resolve(error || null)));
}

test('system logs role gate rejects every non-Super-Admin role with 403', async () => {
  for (const role of ['studio', 'studio_admin', 'manager', 'account_manager', 'account_manager_admin', 'photographer']) {
    const error = await invoke(requireAnyRole(['super_admin']), { role, permissions: ['system.logs.read'] });
    assert.equal(error?.status, 403, `${role} must not access system logs`);
  }
});

test('system logs permission gate requires the dedicated read permission', async () => {
  const denied = await invoke(requirePermission('system.logs.read'), { role: 'super_admin', permissions: [] });
  assert.equal(denied?.status, 403);
  const allowed = await invoke(requirePermission('system.logs.read'), { role: 'super_admin', permissions: ['system.logs.read'] });
  assert.equal(allowed, null);
});

test('central queue uses a Super-Admin-only role gate and dedicated permission', async () => {
  const roleDenied = await invoke(requireAnyRole(['super_admin']), { role: 'account_manager_admin', permissions: ['system.queue.read'] });
  assert.equal(roleDenied?.status, 403);
  const permissionDenied = await invoke(requirePermission('system.queue.read'), { role: 'super_admin', permissions: [] });
  assert.equal(permissionDenied?.status, 403);
  const allowed = await invoke(requirePermission('system.queue.read'), { role: 'super_admin', permissions: ['system.queue.read'] });
  assert.equal(allowed, null);
});
