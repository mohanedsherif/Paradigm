import { Router } from 'express';
import { requireAnyRole, requirePermission } from '../middleware/auth.middleware.js';
import { data } from '../portals/shared.js';
import { cancelSystemQueueJob, getSystemQueueJob, getSystemQueueSummary, getSystemWorkers, listSystemQueue, retrySystemQueueJob } from '../services/systemQueue.service.js';

const router = Router(); const asyncHandler = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const read = [requireAnyRole(['super_admin']), requirePermission('system.queue.read')];
router.get('/super-admin/system/queue/summary', ...read, asyncHandler(async (_req, res) => data(res, await getSystemQueueSummary())));
router.get('/super-admin/system/queue/workers', ...read, requirePermission('system.workers.read'), asyncHandler(async (_req, res) => data(res, await getSystemWorkers())));
router.post('/super-admin/system/queue/:jobId/retry', requireAnyRole(['super_admin']), requirePermission('system.queue.retry'), asyncHandler(async (req, res) => data(res, await retrySystemQueueJob(req.params.jobId, req.user))));
router.post('/super-admin/system/queue/:jobId/cancel', requireAnyRole(['super_admin']), requirePermission('system.queue.cancel'), asyncHandler(async (req, res) => data(res, await cancelSystemQueueJob(req.params.jobId, req.user))));
router.get('/super-admin/system/queue/:jobId', ...read, asyncHandler(async (req, res) => data(res, await getSystemQueueJob(req.params.jobId))));
router.get('/super-admin/system/queue', ...read, asyncHandler(async (req, res) => data(res, await listSystemQueue(req.query))));
export default router;
