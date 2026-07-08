import { Router } from 'express';
import { requireAnyRole, requirePermission } from '../../../shared/backend/middleware/auth.middleware.js';
import { createTask, getDashboard, getTasksForUser, listMedia, updateTask } from '../../../shared/backend/services/portalData.service.js';
import { listRows } from '../../../shared/backend/services/localDatabase.service.js';
import { asyncHandler, data } from '../../../shared/backend/portals/shared.js';

const router = Router();

router.get('/manager/dashboard', requireAnyRole(['manager']), asyncHandler((req, res) => {
  data(res, getDashboard(req.user, 'manager'));
}));

router.get('/manager/departments', requireAnyRole(['manager']), requirePermission('departments.view_all'), asyncHandler((_req, res) => {
  data(res, listRows('departments').data);
}));

router.get('/manager/tasks', requireAnyRole(['manager']), requirePermission('tasks.view_all'), asyncHandler((req, res) => {
  data(res, getTasksForUser(req.user, 'all'));
}));

router.post('/manager/tasks', requireAnyRole(['manager']), requirePermission('tasks.create'), asyncHandler((req, res) => {
  data(res, createTask(req.body, req.user), 201);
}));

router.patch('/manager/tasks/:id', requireAnyRole(['manager']), requirePermission('tasks.assign_any_department'), asyncHandler((req, res) => {
  data(res, updateTask(req.params.id, req.body, req.user));
}));

router.get('/manager/reports', requireAnyRole(['manager']), requirePermission('reports.view'), asyncHandler((_req, res) => {
  data(res, { departments: listRows('departments').data.length, tasks: listRows('tasks').data.length, media: listMedia().summary });
}));

router.get('/manager/media-overview', requireAnyRole(['manager']), requirePermission('media.view_all_departments'), asyncHandler((_req, res) => {
  data(res, listMedia());
}));

export default router;
