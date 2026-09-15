import { getPortalResource, patchPortalResource, postNotificationAction, postPortalResource } from '@shared/services/api.js';

const prefix = 'account-manager-admin';
const unwrap = (response) => response?.data ?? response ?? null;
const queryPath = (path, params = {}) => {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => { if (value !== undefined && value !== null && value !== '') query.set(key, String(value)); });
  return `${prefix}/${path}${query.size ? `?${query}` : ''}`;
};
const get = async (path, params = {}, options) => unwrap(await getPortalResource(queryPath(path, params), options));
const post = async (path, payload = {}) => unwrap(await postPortalResource(`${prefix}/${path}`, payload));
const patch = async (path, payload = {}) => unwrap(await patchPortalResource(`${prefix}/${path}`, payload));

export const accountManagerAdminApi = {
  dashboard: (options) => get('dashboard', {}, options),
  navigationSummary: (options) => get('navigation-summary', {}, options),
  progress: (params) => get('progress', params),
  tasks: (params) => get('tasks', params),
  task: (id) => get(`tasks/${encodeURIComponent(id)}`),
  createTask: (payload) => post('tasks', payload),
  updateTask: (id, payload) => patch(`tasks/${encodeURIComponent(id)}`, payload),
  completeTask: (id) => post(`tasks/${encodeURIComponent(id)}/complete`),
  reopenTask: (id, reason) => post(`tasks/${encodeURIComponent(id)}/reopen`, { reason }),
  archiveTask: (id) => post(`tasks/${encodeURIComponent(id)}/archive`),
  team: (params) => get('team', params),
  teamMember: (id) => get(`team/${encodeURIComponent(id)}`),
  updateAvailability: (id, payload) => patch(`team/${encodeURIComponent(id)}/availability`, payload),
  rebalanceWorkload: (id, payload) => post(`team/${encodeURIComponent(id)}/rebalance`, payload),
  teamPerformance: (params) => get('team-performance', params),
  exportTeamPerformance: (params) => get('team-performance/export', params),
  assignments: (params) => get('assignments', params),
  assignClient: (id, payload, reassign = false) => post(`clients/${encodeURIComponent(id)}/${reassign ? 'reassign' : 'assign'}`, payload),
  assignEvent: (id, payload, reassign = false) => post(`events/${encodeURIComponent(id)}/${reassign ? 'reassign' : 'assign'}`, payload),
  clients: (params) => get('clients', params),
  client: (id) => get(`clients/${encodeURIComponent(id)}`),
  createClient: (payload) => post('clients', payload),
  updateClient: (id, payload) => patch(`clients/${encodeURIComponent(id)}`, payload),
  archiveClient: (id, payload = {}) => post(`clients/${encodeURIComponent(id)}/archive`, payload),
  events: (params) => get('events', params),
  event: (id) => get(`events/${encodeURIComponent(id)}`),
  createEvent: (payload) => post('events', payload),
  updateEvent: (id, payload) => patch(`events/${encodeURIComponent(id)}`, payload),
  archiveEvent: (id, payload = {}) => post(`events/${encodeURIComponent(id)}/archive`, payload),
  retryEventOneDrive: (id) => post(`events/${encodeURIComponent(id)}/onedrive/retry`),
  media: (params) => get('media', params),
  createMediaShareLink: (id) => post(`media/${encodeURIComponent(id)}/share-link`),
  searchOneDriveMedia: (params) => get('media/search', params),
  searchSemanticMedia: ({ query, ...rest } = {}) => get('media/search/semantic', { ...rest, q: query }),
  studioRequests: (params) => get('studio-requests', params),
  studioRequest: (id) => get(`studio-requests/${encodeURIComponent(id)}`),
  escalateStudioRequest: (id, payload) => post(`studio-requests/${encodeURIComponent(id)}/escalate`, payload),
  packages: (params) => get('packages', params),
  package: (id) => get(`packages/${encodeURIComponent(id)}`),
  photoUpdates: (params) => get('photo-updates', params),
  photoUpdate: (id) => get(`photo-updates/${encodeURIComponent(id)}`),
  photographerTasks: (params) => get('photographer-tasks', params),
  photographerTask: (id) => get(`photographer-tasks/${encodeURIComponent(id)}`),
  createPhotographerTask: (payload) => post('photographer-tasks', payload),
  photographerTaskMedia: (id, params) => get(`photographer-tasks/${encodeURIComponent(id)}/media`, params),
  photographerTaskMediaSummary: (id) => get(`photographer-tasks/${encodeURIComponent(id)}/media-summary`),
  photographerTaskThumbnailUrl: (taskId, mediaId, size = 'medium') => `/api/${prefix}/photographer-tasks/${encodeURIComponent(taskId)}/media/${encodeURIComponent(mediaId)}/thumbnail?size=${encodeURIComponent(size)}`,
  photographerTaskPreviewUrl: (taskId, mediaId) => `/api/${prefix}/photographer-tasks/${encodeURIComponent(taskId)}/media/${encodeURIComponent(mediaId)}/preview`,
  organizePhotographerTaskEvent: (id, payload) => post(`photographer-tasks/${encodeURIComponent(id)}/organize`, payload),
  photographerTaskOrganizationStatus: (id) => get(`photographer-tasks/${encodeURIComponent(id)}/organization-status`),
  startPhotographyReview: (id) => post(`photographer-tasks/${encodeURIComponent(id)}/review/start`),
  changePhotographyMediaCategory: (id, payload) => post(`photographer-tasks/${encodeURIComponent(id)}/media/category`, payload),
  approvePhotographyMedia: (id, payload) => post(`photographer-tasks/${encodeURIComponent(id)}/media/approve`, payload),
  approveAndOrganizePhotographyMedia: (id, payload) => post(`photographer-tasks/${encodeURIComponent(id)}/media/approve-and-organize`, payload),
  regeneratePhotographerTaskLink: (id) => post(`photographer-tasks/${encodeURIComponent(id)}/link/regenerate`),
  revokePhotographerTaskLink: (id) => post(`photographer-tasks/${encodeURIComponent(id)}/link/revoke`),
  reassignPhotographerTask: (id, accountManagerId) => post(`photographer-tasks/${encodeURIComponent(id)}/reassign`, { accountManagerId }),
  retryPhotographerTask: (id) => post(`photographer-tasks/${encodeURIComponent(id)}/retry`),
  uploads: (params) => get('uploads', params),
  retryUpload: (id) => post(`uploads/${encodeURIComponent(id)}/retry`),
  proposals: (params) => get('proposals', params),
  proposal: (id) => get(`proposals/${encodeURIComponent(id)}`),
  announcements: (params) => get('announcements', params),
  createAnnouncement: (payload) => post('announcements', payload),
  updateAnnouncement: (id, payload) => patch(`announcements/${encodeURIComponent(id)}`, payload),
  publishAnnouncement: (id) => post(`announcements/${encodeURIComponent(id)}/publish`),
  archiveAnnouncement: (id) => post(`announcements/${encodeURIComponent(id)}/archive`),
  reports: (params) => get('reports', params),
  activity: (params) => get('activity', params),
  notifications: (params) => get('notifications', params),
  openNotification: async (id) => unwrap(await postNotificationAction(`${encodeURIComponent(id)}/open`)),
};

export function adminItems(payload) {
  if (Array.isArray(payload)) return payload;
  for (const key of ['items', 'rows', 'data', 'assets']) if (Array.isArray(payload?.[key])) return payload[key];
  return [];
}
