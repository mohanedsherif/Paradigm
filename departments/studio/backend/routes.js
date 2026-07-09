import { Router } from 'express';
import { requireAnyRole, requirePermission } from '../../../shared/backend/middleware/auth.middleware.js';
import {
  createTask,
  getDashboard,
  getTasksForUser,
  listDepartmentMedia,
  updateMediaAsset,
  updateTask
} from '../../../shared/backend/services/portalData.service.js';
import {
  createStudioAdminTask,
  createStudioChatMessage,
  createStudioTaskVersion,
  getStudioChatWorkspace,
  getReviewReadyVersions,
  getStudioAdminTask,
  getStudioMediaLibrary,
  getStudioProgressOverview,
  getStudioTeamOverview,
  listStudioTasksForEmployee,
  listStudioActivityLogs,
  listStudioAdminTasks,
  listStudioEmployees,
  reassignStudioAdminTask,
  reviewStudioTaskVersion,
  updateStudioAdminTask,
  updateStudioTaskWorkflow
} from '../../../shared/backend/services/studioAdmin.service.js';
import { asyncHandler, data } from '../../../shared/backend/portals/shared.js';

const router = Router();

router.get('/studio/dashboard', requireAnyRole(['studio']), asyncHandler((req, res) => {
  data(res, getDashboard(req.user, 'studio'));
}));

router.get('/studio/tasks', requireAnyRole(['studio']), requirePermission('tasks.view_assigned'), asyncHandler((req, res) => {
  data(res, listStudioTasksForEmployee(req.user));
}));

router.patch('/studio/tasks/:id/status', requireAnyRole(['studio']), requirePermission('tasks.update_status'), asyncHandler((req, res) => {
  data(res, updateStudioTaskWorkflow(req.params.id, { status: req.body.status || 'in_progress', progressPercentage: req.body.progressPercentage }, req.user));
}));

router.post('/studio/tasks/:id/versions', requireAnyRole(['studio']), requirePermission('tasks.update_status'), asyncHandler((req, res) => {
  data(res, createStudioTaskVersion(req.params.id, req.body, req.user), 201);
}));

router.get('/studio/chat', requireAnyRole(['studio']), requirePermission('tasks.view_assigned'), asyncHandler((req, res) => {
  data(res, getStudioChatWorkspace(req.user));
}));

router.post('/studio/chat/messages', requireAnyRole(['studio']), requirePermission('tasks.view_assigned'), asyncHandler((req, res) => {
  data(res, createStudioChatMessage(req.body, req.user), 201);
}));

router.get('/studio/media', requireAnyRole(['studio']), requirePermission('media.view_studio'), asyncHandler((_req, res) => {
  data(res, listDepartmentMedia('studio'));
}));

router.post('/studio/media/upload', requireAnyRole(['studio']), requirePermission('media.upload'), asyncHandler((req, res) => {
  data(res, createTask({ title: req.body.title || 'Process uploaded studio media', department: 'studio', assigneeRole: 'studio' }, req.user), 201);
}));

router.patch('/studio/media/:id', requireAnyRole(['studio']), requirePermission('media.edit'), asyncHandler((req, res) => {
  data(res, updateMediaAsset(req.params.id, req.body, req.user, { scope: 'studio' }));
}));

router.post('/studio/media/:id/prepare-pr', requireAnyRole(['studio']), requirePermission('media.prepare_pr'), asyncHandler((req, res) => {
  data(res, updateMediaAsset(req.params.id, { status: 'Review', prPreparedAt: new Date().toISOString() }, req.user, { scope: 'studio' }));
}));

router.post('/studio/media/:id/publish-account-manager', requireAnyRole(['studio']), requirePermission('media.publish_to_account_manager'), asyncHandler((req, res) => {
  data(res, updateMediaAsset(req.params.id, { publishedToAccountManagerAt: new Date().toISOString() }, req.user, { scope: 'studio' }));
}));

router.get('/studio-admin/dashboard', requireAnyRole(['studio_admin']), asyncHandler((req, res) => {
  data(res, getDashboard(req.user, 'studio-admin'));
}));

router.get('/studio-admin/team/tasks', requireAnyRole(['studio_admin']), requirePermission('tasks.view_studio_team'), asyncHandler((req, res) => {
  data(res, listStudioAdminTasks());
}));

router.get('/studio-admin/tasks', requireAnyRole(['studio_admin']), requirePermission('tasks.view_studio_team'), asyncHandler((_req, res) => {
  data(res, {
    tasks: listStudioAdminTasks(),
    employees: listStudioEmployees()
  });
}));

router.post('/studio-admin/tasks', requireAnyRole(['studio_admin']), requirePermission('tasks.assign_studio'), asyncHandler((req, res) => {
  data(res, createStudioAdminTask(req.body, req.user), 201);
}));

router.get('/studio-admin/tasks/:id', requireAnyRole(['studio_admin']), requirePermission('tasks.view_studio_team'), asyncHandler((req, res) => {
  data(res, getStudioAdminTask(req.params.id));
}));

router.patch('/studio-admin/tasks/:id', requireAnyRole(['studio_admin']), requirePermission('tasks.assign_studio'), asyncHandler((req, res) => {
  data(res, updateStudioAdminTask(req.params.id, req.body, req.user));
}));

router.patch('/studio-admin/tasks/:id/reassign', requireAnyRole(['studio_admin']), requirePermission('tasks.reassign_studio'), asyncHandler((req, res) => {
  data(res, reassignStudioAdminTask(req.params.id, req.body, req.user));
}));

router.post('/studio-admin/tasks/:id/versions', requireAnyRole(['studio_admin']), requirePermission('media.review_ready'), asyncHandler((req, res) => {
  data(res, createStudioTaskVersion(req.params.id, req.body, req.user), 201);
}));

router.patch('/studio-admin/tasks/:taskId/versions/:versionId/review', requireAnyRole(['studio_admin']), requirePermission('media.review_ready'), asyncHandler((req, res) => {
  data(res, reviewStudioTaskVersion(req.params.taskId, req.params.versionId, req.body, req.user));
}));

router.get('/studio-admin/media-library', requireAnyRole(['studio_admin']), requirePermission('media.view_studio'), asyncHandler((_req, res) => {
  data(res, getStudioMediaLibrary());
}));

router.get('/studio-admin/progress', requireAnyRole(['studio_admin']), requirePermission('tasks.view_studio_team'), asyncHandler((_req, res) => {
  data(res, getStudioProgressOverview());
}));

router.get('/studio-admin/team', requireAnyRole(['studio_admin']), requirePermission('tasks.view_studio_team'), asyncHandler((_req, res) => {
  data(res, getStudioTeamOverview());
}));

router.get('/studio-admin/chat', requireAnyRole(['studio_admin']), requirePermission('tasks.view_studio_team'), asyncHandler((req, res) => {
  data(res, getStudioChatWorkspace(req.user));
}));

router.post('/studio-admin/chat/messages', requireAnyRole(['studio_admin']), requirePermission('tasks.view_studio_team'), asyncHandler((req, res) => {
  data(res, createStudioChatMessage(req.body, req.user), 201);
}));

router.get('/studio-admin/review-ready', requireAnyRole(['studio_admin']), requirePermission('media.review_ready'), asyncHandler((_req, res) => {
  data(res, getReviewReadyVersions());
}));

router.get('/studio-admin/activity-logs', requireAnyRole(['studio_admin']), requirePermission('logs.view_studio'), asyncHandler((_req, res) => {
  data(res, listStudioActivityLogs());
}));

router.post('/studio-admin/media/:id/review-ready', requireAnyRole(['studio_admin']), requirePermission('media.review_ready'), asyncHandler((req, res) => {
  data(res, updateMediaAsset(req.params.id, { status: 'Ready', reviewedAt: new Date().toISOString() }, req.user, { scope: 'studio' }));
}));

export default router;
