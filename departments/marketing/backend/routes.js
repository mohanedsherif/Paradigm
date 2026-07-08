import { Router } from 'express';
import { requireAnyRole, requirePermission } from '../../../shared/backend/middleware/auth.middleware.js';
import { createRequest, createTask, getDashboard, getTasksForUser, listMedia } from '../../../shared/backend/services/portalData.service.js';
import { updateRows } from '../../../shared/backend/services/localDatabase.service.js';
import { asyncHandler, data } from '../../../shared/backend/portals/shared.js';

const router = Router();

router.get('/marketing/dashboard', requireAnyRole(['marketing']), asyncHandler((req, res) => {
  data(res, getDashboard(req.user, 'marketing'));
}));

router.get('/marketing/media', requireAnyRole(['marketing']), requirePermission('media.view_marketing'), asyncHandler((_req, res) => {
  data(res, listMedia());
}));

router.post('/marketing/media/upload', requireAnyRole(['marketing']), requirePermission('media.upload_marketing'), asyncHandler((req, res) => {
  data(res, createTask({ title: req.body.title || 'Process uploaded marketing media', department: 'marketing', assigneeRole: 'marketing' }, req.user), 201);
}));

router.patch('/marketing/media/:id', requireAnyRole(['marketing']), requirePermission('media.edit_marketing'), asyncHandler((req, res) => {
  data(res, updateRows('assets', [{ column: 'id', value: req.params.id }], req.body).data[0]);
}));

router.post('/marketing/requests/studio', requireAnyRole(['marketing']), requirePermission('requests.create_studio'), asyncHandler((req, res) => {
  data(res, createRequest(req.body, req.user), 201);
}));

router.get('/marketing/tasks', requireAnyRole(['marketing']), requirePermission('tasks.view_assigned'), asyncHandler((req, res) => {
  data(res, getTasksForUser(req.user));
}));

router.get('/marketing/published-assets', requireAnyRole(['marketing']), requirePermission('media.publish_marketing'), asyncHandler((_req, res) => {
  data(res, listMedia().assets.filter((asset) => asset.status === 'Ready'));
}));

export default router;
