import { Router } from 'express';
import { requireAnyRole, requirePermission } from '../../../shared/backend/middleware/auth.middleware.js';
import {
  createAdminUser,
  createManagedRole,
  deleteAdminUser,
  deleteManagedRole,
  getAdminDashboard,
  createAdminTask,
  listAdminTasks,
  listAuditLogs,
  listAdminUsers,
  listClients,
  listDepartments,
  listEvents,
  listManagedRoles,
  updateAdminTask,
  updateAdminUser,
  updateManagedRole
} from '../../../shared/backend/services/adminPostgres.service.js';
import {
  getMicrosoftIntegrationSettings,
  migrateMicrosoftIntegrationSecrets,
  updateMicrosoftIntegrationSettings
} from '../../../shared/backend/services/integrationSettings.service.js';
import { asyncHandler, data } from '../../../shared/backend/portals/shared.js';
import { migrateOneDriveConnectionSecrets } from '../../../shared/backend/services/oneDrive.service.js';

const router = Router();

router.get('/admin/dashboard', requireAnyRole(['super_admin']), asyncHandler(async (req, res) => {
  data(res, await getAdminDashboard(req.user));
}));

router.get('/admin/users', requireAnyRole(['super_admin']), requirePermission('users.create'), asyncHandler(async (_req, res) => {
  data(res, await listAdminUsers());
}));

router.get('/admin/tasks', requireAnyRole(['super_admin']), requirePermission('tasks.create'), asyncHandler(async (_req, res) => {
  data(res, await listAdminTasks());
}));

router.post('/admin/tasks', requireAnyRole(['super_admin']), requirePermission('tasks.create'), asyncHandler(async (req, res) => {
  data(res, await createAdminTask(req.body, req.user), 201);
}));

router.patch('/admin/tasks/:id', requireAnyRole(['super_admin']), requirePermission('tasks.create'), asyncHandler(async (req, res) => {
  data(res, await updateAdminTask(req.params.id, req.body, req.user));
}));

router.post('/admin/users', requireAnyRole(['super_admin']), requirePermission('users.create'), asyncHandler(async (req, res) => {
  data(res, await createAdminUser(req.body, req.user), 201);
}));

router.patch('/admin/users/:id', requireAnyRole(['super_admin']), requirePermission('users.edit'), asyncHandler(async (req, res) => {
  data(res, await updateAdminUser(req.params.id, req.body, req.user));
}));

router.delete('/admin/users/:id', requireAnyRole(['super_admin']), requirePermission('users.delete'), asyncHandler(async (req, res) => {
  data(res, await deleteAdminUser(req.params.id, req.user));
}));

router.get('/admin/clients', requireAnyRole(['super_admin']), requirePermission('users.create'), asyncHandler(async (_req, res) => {
  data(res, await listClients());
}));

router.get('/admin/events', requireAnyRole(['super_admin']), requirePermission('users.create'), asyncHandler(async (_req, res) => {
  data(res, await listEvents());
}));

router.get('/admin/roles', requireAnyRole(['super_admin']), requirePermission('roles.manage'), asyncHandler(async (_req, res) => {
  data(res, await listManagedRoles());
}));

router.post('/admin/roles', requireAnyRole(['super_admin']), requirePermission('roles.manage'), asyncHandler(async (req, res) => {
  data(res, await createManagedRole(req.body, req.user), 201);
}));

router.patch('/admin/roles/:id', requireAnyRole(['super_admin']), requirePermission('roles.manage'), asyncHandler(async (req, res) => {
  data(res, await updateManagedRole(req.params.id, req.body, req.user));
}));

router.delete('/admin/roles/:id', requireAnyRole(['super_admin']), requirePermission('roles.manage'), asyncHandler(async (req, res) => {
  data(res, await deleteManagedRole(req.params.id, req.user));
}));

router.get('/admin/departments', requireAnyRole(['super_admin']), requirePermission('departments.manage'), asyncHandler((_req, res) => {
  data(res, listDepartments());
}));

router.post('/admin/departments', requireAnyRole(['super_admin']), requirePermission('departments.manage'), asyncHandler((req, res) => {
  data(res, {
    id: req.body.id,
    name: req.body.name,
    key: req.body.key,
    lead: req.body.lead || '',
    status: req.body.status || 'active'
  }, 201);
}));

router.patch('/admin/departments/:id', requireAnyRole(['super_admin']), requirePermission('departments.manage'), asyncHandler((req, res) => {
  data(res, { id: req.params.id, ...req.body });
}));

router.delete('/admin/departments/:id', requireAnyRole(['super_admin']), requirePermission('departments.manage'), asyncHandler((req, res) => {
  data(res, { id: req.params.id, deleted: true });
}));

router.get('/admin/security', requireAnyRole(['super_admin']), requirePermission('security.manage'), asyncHandler((_req, res) => {
  data(res, { twoFactorEnabled: false, passwordMinLength: 10, passwordComplexity: 'strong' });
}));

router.patch('/admin/security', requireAnyRole(['super_admin']), requirePermission('security.manage'), asyncHandler((req, res) => {
  data(res, { ...req.body, updatedAt: new Date().toISOString() });
}));

router.get('/admin/integrations', requireAnyRole(['super_admin']), requirePermission('integrations.manage'), asyncHandler((_req, res) => {
  data(res, []);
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

router.get('/admin/logs', requireAnyRole(['super_admin']), requirePermission('logs.view_all'), asyncHandler(async (_req, res) => {
  data(res, await listAuditLogs());
}));

router.get('/admin/logs/export', requireAnyRole(['super_admin']), requirePermission('logs.export'), asyncHandler(async (_req, res) => {
  data(res, { format: 'json', rows: await listAuditLogs() });
}));

export default router;
