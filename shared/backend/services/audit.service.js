import { insertRows } from './localDatabase.service.js';

export function writeAuditLog({ actorUserId = null, action, resource = '', status = 'info', detail = '', metadata = {} }) {
  return insertRows('audit_log', {
    actorUserId,
    action,
    resource,
    status,
    detail,
    metadata,
    occurredAt: new Date().toISOString()
  }).data[0];
}
