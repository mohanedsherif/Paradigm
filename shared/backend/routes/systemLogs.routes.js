import { Router } from 'express';
import { requireAnyRole, requirePermission } from '../middleware/auth.middleware.js';
import { data } from '../portals/shared.js';
import { exportSystemLogs, getSystemLog, getSystemLogSummary, listSystemLogs, recordSystemLog } from '../services/systemLog.service.js';

const router = Router();
const read = [requireAnyRole(['super_admin']), requirePermission('system.logs.read')];
const exportPermission = [requireAnyRole(['super_admin']), requirePermission('system.logs.export')];
const asyncHandler = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

router.get('/super-admin/system/logs/summary', ...read, asyncHandler(async (_req, res) => data(res, await getSystemLogSummary())));
router.get('/super-admin/system/logs/export', ...exportPermission, asyncHandler(async (req, res) => {
  const rows = await exportSystemLogs(req.query);
  await recordSystemLog({ level: 'INFO', category: 'AUDIT', service: 'admin-api', action: 'system.logs.exported', message: 'Super Admin exported system logs.', user: req.user, method: req.method, endpoint: req.originalUrl.split('?')[0], requestId: req.get('x-request-id'), metadata: { exportedCount: rows.length } });
  res.setHeader('Content-Disposition', `attachment; filename="paradigm-system-logs-${new Date().toISOString().slice(0, 10)}.json"`);
  res.type('application/json').send(JSON.stringify({ data: rows }));
}));
router.get('/super-admin/system/logs/:logId', ...read, asyncHandler(async (req, res) => {
  const entry = await getSystemLog(req.params.logId);
  await recordSystemLog({ level: 'INFO', category: 'AUDIT', service: 'admin-api', action: 'system.logs.details_opened', message: 'Super Admin opened sensitive system log details.', user: req.user, method: req.method, endpoint: req.originalUrl, metadata: { logId: entry.logId } });
  data(res, entry);
}));
router.get('/super-admin/system/logs', ...read, asyncHandler(async (req, res) => data(res, await listSystemLogs(req.query))));

export default router;
