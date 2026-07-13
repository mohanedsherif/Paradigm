import { Router } from 'express';
import { roles } from '../../../shared/backend/config/permissions.js';
import { requireAnyRole, requirePermission } from '../../../shared/backend/middleware/auth.middleware.js';
import {
  createAdminAssignedTask,
  createAdminUser,
  createManagedRole,
  deleteAdminUser,
  deleteManagedRole,
  getDashboard,
  getRedactedSettings,
  getTasksForUser,
  listAdminUsers,
  listManagedRoles,
  updateAdminAssignedTask,
  updateAdminUser,
  updateManagedRole
} from '../../../shared/backend/services/portalData.service.js';
import {
  getMicrosoftIntegrationSettings,
  migrateMicrosoftIntegrationSecrets,
  updateMicrosoftIntegrationSettings
} from '../../../shared/backend/services/integrationSettings.service.js';
import { deleteRows, insertRows, listRows, updateRows } from '../../../shared/backend/services/localDatabase.service.js';
import { asyncHandler, data } from '../../../shared/backend/portals/shared.js';
import { migrateOneDriveConnectionSecrets } from '../../../shared/backend/services/oneDrive.service.js';

const router = Router();

router.get('/admin/dashboard', requireAnyRole(['super_admin']), asyncHandler((req, res) => {
  data(res, {
    ...getDashboard(req.user, 'admin'),
    totalUsers: listRows('users').data.length,
    disabledUsers: listRows('users').data.filter((user) => user.disabled).length,
    roles: Object.keys(roles).length
  });
}));

router.get('/admin/users', requireAnyRole(['super_admin']), requirePermission('users.create'), asyncHandler((_req, res) => {
  data(res, listAdminUsers());
}));

router.get('/admin/tasks', requireAnyRole(['super_admin']), requirePermission('tasks.create'), asyncHandler((req, res) => {
  data(res, getTasksForUser(req.user, 'all'));
}));

router.post('/admin/tasks', requireAnyRole(['super_admin']), requirePermission('tasks.create'), asyncHandler((req, res) => {
  data(res, createAdminAssignedTask(req.body, req.user), 201);
}));

router.patch('/admin/tasks/:id', requireAnyRole(['super_admin']), requirePermission('tasks.create'), asyncHandler((req, res) => {
  data(res, updateAdminAssignedTask(req.params.id, req.body, req.user));
}));

router.post('/admin/users', requireAnyRole(['super_admin']), requirePermission('users.create'), asyncHandler((req, res) => {
  data(res, createAdminUser(req.body, req.user), 201);
}));

router.patch('/admin/users/:id', requireAnyRole(['super_admin']), requirePermission('users.edit'), asyncHandler((req, res) => {
  data(res, updateAdminUser(req.params.id, req.body, req.user));
}));

router.delete('/admin/users/:id', requireAnyRole(['super_admin']), requirePermission('users.delete'), asyncHandler((req, res) => {
  data(res, deleteAdminUser(req.params.id, req.user));
}));

router.get('/admin/clients', requireAnyRole(['super_admin']), requirePermission('users.create'), asyncHandler((_req, res) => {
  data(res, listRows('clients').data);
}));

router.get('/admin/events', requireAnyRole(['super_admin']), requirePermission('users.create'), asyncHandler((_req, res) => {
  data(res, listRows('events').data);
}));

router.get('/admin/roles', requireAnyRole(['super_admin']), requirePermission('roles.manage'), asyncHandler((_req, res) => {
  data(res, listManagedRoles());
}));

router.post('/admin/roles', requireAnyRole(['super_admin']), requirePermission('roles.manage'), asyncHandler((req, res) => {
  data(res, createManagedRole(req.body, req.user), 201);
}));

router.patch('/admin/roles/:id', requireAnyRole(['super_admin']), requirePermission('roles.manage'), asyncHandler((req, res) => {
  data(res, updateManagedRole(req.params.id, req.body, req.user));
}));

router.delete('/admin/roles/:id', requireAnyRole(['super_admin']), requirePermission('roles.manage'), asyncHandler((req, res) => {
  data(res, deleteManagedRole(req.params.id, req.user));
}));

router.get('/admin/departments', requireAnyRole(['super_admin']), requirePermission('departments.manage'), asyncHandler((_req, res) => {
  data(res, listRows('departments').data);
}));

router.post('/admin/departments', requireAnyRole(['super_admin']), requirePermission('departments.manage'), asyncHandler((req, res) => {
  data(res, insertRows('departments', {
    id: req.body.id,
    name: req.body.name,
    key: req.body.key,
    lead: req.body.lead || '',
    status: req.body.status || 'active'
  }).data[0], 201);
}));

router.patch('/admin/departments/:id', requireAnyRole(['super_admin']), requirePermission('departments.manage'), asyncHandler((req, res) => {
  data(res, updateRows('departments', [{ column: 'id', value: req.params.id }], req.body).data[0]);
}));

router.delete('/admin/departments/:id', requireAnyRole(['super_admin']), requirePermission('departments.manage'), asyncHandler((req, res) => {
  data(res, deleteRows('departments', [{ column: 'id', value: req.params.id }]).data[0] || { id: req.params.id, deleted: true });
}));

router.get('/admin/security', requireAnyRole(['super_admin']), requirePermission('security.manage'), asyncHandler((_req, res) => {
  data(res, { twoFactorEnabled: false, passwordMinLength: 10, passwordComplexity: 'strong' });
}));

router.patch('/admin/security', requireAnyRole(['super_admin']), requirePermission('security.manage'), asyncHandler((req, res) => {
  data(res, { ...req.body, updatedAt: new Date().toISOString() });
}));

router.get('/admin/integrations', requireAnyRole(['super_admin']), requirePermission('integrations.manage'), asyncHandler((_req, res) => {
  data(res, getRedactedSettings());
}));

router.get('/admin/integrations/microsoft', requireAnyRole(['super_admin']), requirePermission('integrations.manage'), asyncHandler((_req, res) => {
  data(res, getMicrosoftIntegrationSettings());
}));

router.post('/admin/integrations/microsoft/migrate-secrets', requireAnyRole(['super_admin']), requirePermission('integrations.manage'), asyncHandler((_req, res) => {
  data(res, {
    integration: migrateMicrosoftIntegrationSecrets(),
    delegatedConnection: migrateOneDriveConnectionSecrets()
  });
}));

router.patch('/admin/integrations/:provider', requireAnyRole(['super_admin']), requirePermission('integrations.manage'), asyncHandler((req, res) => {
  if (req.params.provider === 'microsoft') {
    data(res, updateMicrosoftIntegrationSettings(req.body));
    return;
  }

  data(res, { provider: req.params.provider, configured: true, secrets: '[redacted]', updatedAt: new Date().toISOString() });
}));

router.get('/admin/logs', requireAnyRole(['super_admin']), requirePermission('logs.view_all'), asyncHandler((_req, res) => {
  data(res, listRows('audit_log', { order: { column: 'occurredAt', ascending: false } }).data);
}));

router.get('/admin/logs/export', requireAnyRole(['super_admin']), requirePermission('logs.export'), asyncHandler((_req, res) => {
  data(res, { format: 'json', rows: listRows('audit_log').data });
}));

export default router;
