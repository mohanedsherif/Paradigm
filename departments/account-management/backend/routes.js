import { Router } from 'express';
import { requireAnyRole, requirePermission } from '../../../shared/backend/middleware/auth.middleware.js';
import {
  addStudyComment,
  createPhotoUpdateRequest,
  createRequest,
  createTask,
  decidePhotoUpdateRequest,
  getDashboard,
  getTasksForUser,
  listAdminUsers,
  listAssignedClients,
  listAssignedEvents,
  listAssignedMedia,
  listAssignedStudies
} from '../../../shared/backend/services/portalData.service.js';
import { listRows } from '../../../shared/backend/services/localDatabase.service.js';
import {
  approveAccountManagerStudioPackage,
  getAccountManagerStudioPackage,
  listAccountManagerStudioPackages,
  requestAccountManagerStudioChanges
} from '../../../shared/backend/services/studioPortal.service.js';
import { asyncHandler, data } from '../../../shared/backend/portals/shared.js';

const router = Router();

router.get('/account-manager/dashboard', requireAnyRole(['account_manager']), asyncHandler((req, res) => {
  data(res, getDashboard(req.user, 'account-manager'));
}));

router.get('/account-manager/events', requireAnyRole(['account_manager']), requirePermission('events.view_assigned'), asyncHandler((req, res) => {
  data(res, listAssignedEvents(req.user));
}));

router.get('/account-manager/events/:id/media', requireAnyRole(['account_manager']), requirePermission('media.view_assigned'), asyncHandler((req, res) => {
  data(res, listAssignedMedia(req.user, { eventId: req.params.id }));
}));

router.get('/account-manager/studies', requireAnyRole(['account_manager']), requirePermission('studies.view'), asyncHandler((req, res) => {
  data(res, listAssignedStudies(req.user));
}));

router.get('/account-manager/tasks', requireAnyRole(['account_manager']), requirePermission('tasks.view_assigned'), asyncHandler((req, res) => {
  data(res, getTasksForUser(req.user));
}));

router.get('/account-manager/team', requireAnyRole(['account_manager']), requirePermission('tasks.view_assigned'), asyncHandler((_req, res) => {
  data(res, listAdminUsers()
    .filter((user) => user.department === 'account_management' && user.role === 'account_manager' && !user.disabled)
    .map(({ assignedClientIds = [], assignedEventIds = [], ...user }) => ({
      ...user,
      assignedClients: assignedClientIds.length,
      assignedEvents: assignedEventIds.length
    })));
}));

router.get('/account-manager/packages', requireAnyRole(['account_manager']), requirePermission('media.view_assigned'), asyncHandler((req, res) => {
  data(res, listAccountManagerStudioPackages(req.user));
}));

router.get('/account-manager/packages/:id', requireAnyRole(['account_manager']), requirePermission('media.view_assigned'), asyncHandler((req, res) => {
  data(res, getAccountManagerStudioPackage(req.params.id, req.user));
}));

router.post('/account-manager/packages/:id/approve', requireAnyRole(['account_manager']), requirePermission('media.view_assigned'), asyncHandler((req, res) => {
  data(res, approveAccountManagerStudioPackage(req.params.id, req.user));
}));

router.post('/account-manager/packages/:id/request-changes', requireAnyRole(['account_manager']), requirePermission('requests.create_studio'), asyncHandler((req, res) => {
  data(res, requestAccountManagerStudioChanges(req.params.id, req.body, req.user));
}));

router.post('/account-manager/studies/:id/comments', requireAnyRole(['account_manager']), requirePermission('studies.comment'), asyncHandler((req, res) => {
  data(res, addStudyComment(req.params.id, req.body, req.user), 201);
}));

router.post('/account-manager/studio-requests', requireAnyRole(['account_manager']), requirePermission('requests.create_studio'), asyncHandler((req, res) => {
  data(res, createRequest(req.body, req.user), 201);
}));

router.post('/account-manager/photographer-upload', requireAnyRole(['account_manager']), requirePermission('media.upload_photographer'), asyncHandler((req, res) => {
  data(res, createTask({ title: req.body.title || 'Review photographer upload', department: 'account_management', assigneeRole: 'account_manager' }, req.user), 201);
}));

router.post('/account-manager/photographer-tasks', requireAnyRole(['account_manager']), requirePermission('tasks.assign_photographer'), asyncHandler((req, res) => {
  data(res, createTask(req.body, req.user, { department: 'account_management' }), 201);
}));

router.post('/account-manager/photo-update-requests', requireAnyRole(['account_manager']), requirePermission('photo_updates.request'), asyncHandler((req, res) => {
  data(res, createPhotoUpdateRequest(req.body, req.user), 201);
}));

router.get('/account-manager/clients', requireAnyRole(['account_manager']), requirePermission('clients.view_assigned'), asyncHandler((req, res) => {
  data(res, listAssignedClients(req.user));
}));

router.get('/account-manager-admin/dashboard', requireAnyRole(['account_manager_admin']), asyncHandler((req, res) => {
  data(res, getDashboard(req.user, 'account-manager-admin'));
}));

router.get('/account-manager-admin/team', requireAnyRole(['account_manager_admin']), requirePermission('tasks.view_account_team'), asyncHandler((_req, res) => {
  data(res, listAdminUsers().filter((user) => user.department === 'account_management'));
}));

router.get('/account-manager-admin/tasks', requireAnyRole(['account_manager_admin']), requirePermission('tasks.view_account_team'), asyncHandler((req, res) => {
  data(res, getTasksForUser(req.user, 'department'));
}));

router.post('/account-manager-admin/tasks', requireAnyRole(['account_manager_admin']), requirePermission('tasks.assign_account_manager'), asyncHandler((req, res) => {
  data(res, createTask(req.body, req.user, { department: 'account_management', assigneeRole: 'account_manager' }), 201);
}));

router.get('/account-manager-admin/photo-update-requests', requireAnyRole(['account_manager_admin']), requirePermission('photo_updates.approve'), asyncHandler((_req, res) => {
  data(res, listRows('photo_update_requests').data);
}));

router.post('/account-manager-admin/photo-update-requests/:id/approve', requireAnyRole(['account_manager_admin']), requirePermission('photo_updates.approve'), asyncHandler((req, res) => {
  data(res, decidePhotoUpdateRequest(req.params.id, 'approve', req.user));
}));

router.post('/account-manager-admin/photo-update-requests/:id/reject', requireAnyRole(['account_manager_admin']), requirePermission('photo_updates.reject'), asyncHandler((req, res) => {
  data(res, decidePhotoUpdateRequest(req.params.id, 'reject', req.user));
}));

router.get('/account-manager-admin/approval-history', requireAnyRole(['account_manager_admin']), requirePermission('approvals.view_history'), asyncHandler((_req, res) => {
  data(res, listRows('approval_history').data);
}));

router.get('/account-manager-admin/activity-logs', requireAnyRole(['account_manager_admin']), requirePermission('logs.view_account_management'), asyncHandler((_req, res) => {
  data(res, listRows('audit_log').data.filter((entry) => String(entry.detail || '').toLowerCase().includes('account')));
}));

export default router;
