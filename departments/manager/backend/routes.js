import { Router } from 'express';
import { requireAnyRole, requirePermission } from '../../../shared/backend/middleware/auth.middleware.js';
import { listMedia } from '../../../shared/backend/services/portalData.service.js';
import {
  createProductionTask,
  getProductionDashboard,
  listProductionTasks,
  updateProductionTask
} from '../../../shared/backend/services/productionTaskWorkflow.service.js';
import { listRows } from '../../../shared/backend/services/localDatabase.service.js';
import { asyncHandler, data } from '../../../shared/backend/portals/shared.js';

const router = Router();

router.get('/manager/dashboard', requireAnyRole(['manager']), asyncHandler(async (req, res) => {
  data(res, await getProductionDashboard(req.user, 'manager'));
}));

router.get('/manager/departments', requireAnyRole(['manager']), requirePermission('departments.view_all'), asyncHandler((_req, res) => {
  data(res, listRows('departments').data);
}));

router.get('/manager/tasks', requireAnyRole(['manager']), requirePermission('tasks.view_all'), asyncHandler(async (req, res) => {
  data(res, await listProductionTasks(req.user, 'all'));
}));

router.post('/manager/tasks', requireAnyRole(['manager']), requirePermission('tasks.create'), asyncHandler(async (req, res) => {
  data(res, await createProductionTask(req.body, req.user), 201);
}));

router.patch('/manager/tasks/:id', requireAnyRole(['manager']), requirePermission('tasks.assign_any_department'), asyncHandler(async (req, res) => {
  data(res, await updateProductionTask(req.params.id, req.body, req.user));
}));

router.get('/manager/reports', requireAnyRole(['manager']), requirePermission('reports.view'), asyncHandler((_req, res) => {
  data(res, { departments: listRows('departments').data.length, tasks: listRows('tasks').data.length, media: listMedia().summary });
}));

router.get('/manager/media-overview', requireAnyRole(['manager']), requirePermission('media.view_all_departments'), asyncHandler((_req, res) => {
  data(res, listMedia());
}));

export default router;
