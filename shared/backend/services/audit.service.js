import { insertRows } from './localDatabase.service.js';
import { getRequestContext } from '../middleware/requestContext.middleware.js';

export function writeAuditLog({
  actorUserId = null,
  action,
  resource = '',
  status = 'info',
  detail = '',
  metadata = {},
  previousValue = null,
  newValue = null,
  requestId = ''
}) {
  const context = getRequestContext();
  return insertRows('audit_log', {
    actorUserId,
    action,
    resource,
    status,
    detail,
    metadata,
    previousValue,
    newValue,
    requestId: requestId || context.requestId || null,
    ipAddress: context.ipAddress || null,
    userAgent: context.userAgent || null,
    occurredAt: new Date().toISOString()
  }).data[0];
}
