import { writeAuditLog } from './audit.service.js';
import { createNotification } from './notification.service.js';

export function recordAccountManagerAction({ actor, action, resourceType, resourceId, previous = null, next = null, detail = '', metadata = {}, status = 'success' }) {
  return writeAuditLog({
    actorUserId: actor?.id || null,
    action,
    resource: `${resourceType}/${resourceId}`,
    status,
    detail,
    metadata: { ...metadata, previous, next }
  });
}

export function notifyAccountManagerResource({ userId, type, translationKey, translationParamsJson = {}, resourceType, resourceId, priority = 'NORMAL', eventKey }) {
  if (!userId) return null;
  return createNotification({
    userId,
    type,
    translationKey,
    translationParamsJson,
    resourceType,
    resourceId,
    priority,
    eventKey
  });
}
