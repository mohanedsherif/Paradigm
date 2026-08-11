// Client-side fallback used only until the server responds to POST
// /api/notifications/:id/open with an authorized `destination` (see
// notification.service.js: authorizeNotificationOpen). Shared by
// NotificationBell.jsx and NotificationsPage.jsx so both resolve a click the
// same way.
export function resolveNotificationDestination(item) {
  if (item.destination) return item.destination;
  if (item.actionUrl) return item.actionUrl;
  if (item.resourceType === 'announcement') return '/';
  if (item.resourceType === 'package') return `/account-manager/packages/${item.resourceId}`;
  if (item.resourceType === 'studio_request') return `/account-manager/studio-requests/${item.resourceId}?tab=conversation`;
  if (item.resourceType === 'feedback') return `/account-manager/feedback/${item.resourceId}`;
  if (item.resourceType === 'photo_update') return `/account-manager/photo-updates/${item.resourceId}`;
  if (item.resourceType === 'photographer_task') return `/account-manager/photographer-tasks/${item.resourceId}`;
  if (item.resourceType === 'proposal') return `/account-manager/proposals/${item.resourceId}`;
  if (item.resourceType === 'event') return `/account-manager/events/${item.resourceId}`;
  if (item.resourceType === 'upload_batch') return '/studio/uploads';
  if (item.type?.includes('ONEDRIVE')) return '/studio-admin/uploads';
  return `/studio/tasks/${item.resourceId}`;
}
