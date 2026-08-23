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
import {
  getAdminSetting,
  getSecurityOverview,
  updateAdminSetting,
  updateEmailTemplate
} from '../../../shared/backend/services/adminSettings.service.js';
import { buildEmailTemplateMessage, sendMicrosoftMail } from '../../../shared/backend/services/microsoftMail.service.js';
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

// Departments are a fixed, structural part of this application (each one maps
// to its own router, portal config, and RBAC department key throughout the
// codebase - see departments/registry.js) and are not a dynamic, persisted
// table. These endpoints used to echo the request body back with a 200/201 as
// if the change had been saved, which silently misled an operator into
// believing a create/edit/delete had persisted when nothing was ever written.
// Fail honestly instead until real dynamic departments are actually built.
function departmentsNotSupported(_req, res) {
  res.status(501).json({
    code: 'DEPARTMENTS_NOT_EDITABLE',
    error: 'Departments are fixed by this application\'s design and cannot be created, edited, or removed.'
  });
}

router.post('/admin/departments', requireAnyRole(['super_admin']), requirePermission('departments.manage'), departmentsNotSupported);
router.patch('/admin/departments/:id', requireAnyRole(['super_admin']), requirePermission('departments.manage'), departmentsNotSupported);
router.delete('/admin/departments/:id', requireAnyRole(['super_admin']), requirePermission('departments.manage'), departmentsNotSupported);

router.get('/admin/security', requireAnyRole(['super_admin']), requirePermission('security.manage'), asyncHandler(async (_req, res) => {
  data(res, await getSecurityOverview());
}));

router.patch('/admin/security', requireAnyRole(['super_admin']), requirePermission('security.manage'), asyncHandler(async (req, res) => {
  const [twoFactor, passwordPolicy] = await Promise.all([
    req.body.twoFactor ? updateAdminSetting('two_factor', req.body.twoFactor, req.user) : getAdminSetting('two_factor'),
    req.body.passwordPolicy ? updateAdminSetting('password_policy', req.body.passwordPolicy, req.user) : getAdminSetting('password_policy')
  ]);
  data(res, { twoFactor, passwordPolicy, updatedAt: new Date().toISOString() });
}));

router.get('/admin/2fa', requireAnyRole(['super_admin']), requirePermission('security.manage'), asyncHandler(async (_req, res) => {
  data(res, await getAdminSetting('two_factor'));
}));

router.patch('/admin/2fa', requireAnyRole(['super_admin']), requirePermission('security.manage'), asyncHandler(async (req, res) => {
  data(res, await updateAdminSetting('two_factor', req.body, req.user));
}));

router.get('/admin/password-policy', requireAnyRole(['super_admin']), requirePermission('security.manage'), asyncHandler(async (_req, res) => {
  data(res, await getAdminSetting('password_policy'));
}));

router.patch('/admin/password-policy', requireAnyRole(['super_admin']), requirePermission('security.manage'), asyncHandler(async (req, res) => {
  data(res, await updateAdminSetting('password_policy', req.body, req.user));
}));

router.get('/admin/notifications', requireAnyRole(['super_admin']), requirePermission('notifications.manage'), asyncHandler(async (_req, res) => {
  data(res, await getAdminSetting('notification_settings'));
}));

router.patch('/admin/notifications', requireAnyRole(['super_admin']), requirePermission('notifications.manage'), asyncHandler(async (req, res) => {
  data(res, await updateAdminSetting('notification_settings', req.body, req.user));
}));

router.get('/admin/email-templates', requireAnyRole(['super_admin']), requirePermission('email_templates.manage'), asyncHandler(async (_req, res) => {
  data(res, await getAdminSetting('email_templates'));
}));

router.patch('/admin/email-templates/:templateId', requireAnyRole(['super_admin']), requirePermission('email_templates.manage'), asyncHandler(async (req, res) => {
  data(res, await updateEmailTemplate(req.params.templateId, req.body, req.user));
}));

router.post('/admin/email-templates/:templateId/test', requireAnyRole(['super_admin']), requirePermission('email_templates.manage'), asyncHandler(async (req, res) => {
  const message = await buildEmailTemplateMessage(req.params.templateId, {
    name: req.user.name || req.user.email,
    code: '123456',
    ttlMinutes: 10,
    modeLabel: 'New task assigned',
    taskTitle: 'Template preview task',
    taskDescription: 'This is a test message from Paradigm.',
    assigneeName: req.user.name || req.user.email,
    actorName: req.user.name || req.user.email,
    ...(req.body.variables || {})
  });
  data(res, await sendMicrosoftMail({ to: req.body.to || req.user.email, ...message }));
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
