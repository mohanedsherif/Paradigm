import {
  deletePortalResource,
  getNotifications,
  getPortalResource,
  patchPortalResource,
  postNotificationAction,
  postPortalResource,
  putPortalResource,
} from '@shared/services/api.js';

const prefix = 'account-manager';

function unwrap(response) {
  return response?.data ?? response ?? null;
}

function withQuery(path, params = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
  });
  const serialized = query.toString();
  return `${path}${serialized ? `?${serialized}` : ''}`;
}

async function get(path, params, options) {
  return unwrap(await getPortalResource(withQuery(`${prefix}/${path}`, params), options));
}

async function post(path, payload) {
  return unwrap(await postPortalResource(`${prefix}/${path}`, payload));
}

async function patch(path, payload) {
  return unwrap(await patchPortalResource(`${prefix}/${path}`, payload));
}

async function put(path, payload) {
  return unwrap(await putPortalResource(`${prefix}/${path}`, payload));
}

async function del(path) {
  return unwrap(await deletePortalResource(`${prefix}/${path}`));
}

export const accountManagerApi = {
  getDashboard: (options = {}) => get('dashboard', {}, options),
  getNavigationSummary: (options = {}) => get('navigation-summary', {}, options),

  listTasks: (params = {}) => get('tasks', params),
  getTask: (taskId) => get(`tasks/${encodeURIComponent(taskId)}`),
  updateTask: (taskId, payload) => patch(`tasks/${encodeURIComponent(taskId)}`, payload),
  completeTask: (taskId) => post(`tasks/${encodeURIComponent(taskId)}/complete`, {}),
  reopenTask: (taskId) => post(`tasks/${encodeURIComponent(taskId)}/reopen`, {}),
  listTaskAttachments: (taskId) => get(`tasks/${encodeURIComponent(taskId)}/attachments`),
  uploadTaskAttachment: (taskId, payload) => post(`tasks/${encodeURIComponent(taskId)}/attachments`, payload),
  deleteTaskAttachment: (taskId, attachmentId) => del(`tasks/${encodeURIComponent(taskId)}/attachments/${encodeURIComponent(attachmentId)}`),

  listClients: (params = {}) => get('clients', params),
  createClient: (payload) => post('clients', payload),
  getClient: (clientId) => get(`clients/${encodeURIComponent(clientId)}`),
  listEvents: (params = {}) => get('events', params),
  createEvent: (payload) => post('events', payload),
  getEvent: (eventId) => get(`events/${encodeURIComponent(eventId)}`),
  updateEvent: (eventId, payload) => patch(`events/${encodeURIComponent(eventId)}`, payload),
  getEventWorkspace: (eventId) => get(`events/${encodeURIComponent(eventId)}/workspace`),

  getMedia: (mediaId) => get(`media/${encodeURIComponent(mediaId)}`),
  listMedia: (params = {}) => get('media', params),
  listMediaEvents: (params = {}) => get('media/events', params),
  searchMediaSemantically: (payload) => post('media/semantic-search', payload),

  listPackages: (params = {}) => get('packages', params),
  getPackage: (packageId) => get(`packages/${encodeURIComponent(packageId)}`),
  markPackageViewed: (packageId) => post(`packages/${encodeURIComponent(packageId)}/view`, {}),
  approvePackage: (packageId) => post(`packages/${encodeURIComponent(packageId)}/approve`, {}),
  requestPackageChanges: (packageId, payload) => post(`packages/${encodeURIComponent(packageId)}/request-changes`, payload),
  approvePackageItem: (packageId, itemId) => post(`packages/${encodeURIComponent(packageId)}/items/${encodeURIComponent(itemId)}/approve`, {}),
  rejectPackageItem: (packageId, itemId, payload) => post(`packages/${encodeURIComponent(packageId)}/items/${encodeURIComponent(itemId)}/reject`, payload),
  addPackageItemFeedback: (packageId, itemId, payload) => post(`packages/${encodeURIComponent(packageId)}/items/${encodeURIComponent(itemId)}/feedback`, payload),

  listStudioRequests: (params = {}) => get('studio-requests', params),
  createStudioRequest: (payload) => post('studio-requests', payload),
  getStudioRequest: (requestId) => get(`studio-requests/${encodeURIComponent(requestId)}`),
  updateStudioRequest: (requestId, payload) => patch(`studio-requests/${encodeURIComponent(requestId)}`, payload),
  submitStudioRequest: (requestId) => post(`studio-requests/${encodeURIComponent(requestId)}/submit`, {}),
  approveStudioRequest: (requestId, payload = {}) => post(`studio-requests/${encodeURIComponent(requestId)}/approve`, payload),
  requestStudioRequestChanges: (requestId, payload) => post(`studio-requests/${encodeURIComponent(requestId)}/request-changes`, payload),
  listStudioRequestMessages: (requestId) => get(`studio-requests/${encodeURIComponent(requestId)}/messages`),
  addStudioRequestMessage: (requestId, payload) => post(`studio-requests/${encodeURIComponent(requestId)}/messages`, payload),

  listFeedback: (params = {}) => get('feedback', params),
  getFeedback: (feedbackId) => get(`feedback/${encodeURIComponent(feedbackId)}`),
  createFeedback: (payload) => post('feedback', payload),
  updateFeedback: (feedbackId, payload) => patch(`feedback/${encodeURIComponent(feedbackId)}`, payload),
  reopenFeedback: (feedbackId) => post(`feedback/${encodeURIComponent(feedbackId)}/reopen`, {}),

  listPhotoUpdates: (params = {}) => get('photo-updates', params),
  createPhotoUpdate: (payload) => post('photo-updates', payload),
  getPhotoUpdate: (requestId) => get(`photo-updates/${encodeURIComponent(requestId)}`),
  updatePhotoUpdate: (requestId, payload) => patch(`photo-updates/${encodeURIComponent(requestId)}`, payload),

  createPhotographerUploadLink: (payload) => post('photographer-uploads', payload),
  getPhotographerUploadBatch: (batchId) => get(`photographer-uploads/${encodeURIComponent(batchId)}`),
  retryPhotographerUploadBatch: (batchId) => post(`photographer-uploads/${encodeURIComponent(batchId)}/retry`, {}),

  listPhotographerTasks: (params = {}) => get('photographer-tasks', params),
  createPhotographerTask: (payload) => post('photographer-tasks', payload),
  getPhotographerTask: (taskId) => get(`photographer-tasks/${encodeURIComponent(taskId)}`),
  updatePhotographerTask: (taskId, payload) => patch(`photographer-tasks/${encodeURIComponent(taskId)}`, payload),
  listPhotographerTaskMessages: (taskId) => get(`photographer-tasks/${encodeURIComponent(taskId)}/messages`),
  addPhotographerTaskMessage: (taskId, payload) => post(`photographer-tasks/${encodeURIComponent(taskId)}/messages`, payload),
  startPhotographyReview: (taskId) => post(`photographer-tasks/${encodeURIComponent(taskId)}/review/start`, {}),
  approvePhotographyDelivery: (taskId, payload) => post(`photographer-tasks/${encodeURIComponent(taskId)}/review/approve`, payload),
  requestPhotographyChanges: (taskId, payload) => post(`photographer-tasks/${encodeURIComponent(taskId)}/review/request-changes`, payload),
  startPhotographySelfEdit: (taskId) => post(`photographer-tasks/${encodeURIComponent(taskId)}/review/edit-myself`, {}),
  regeneratePhotographerTaskLink: (taskId) => post(`photographer-tasks/${encodeURIComponent(taskId)}/link/regenerate`, {}),
  disablePhotographerTaskLink: (taskId) => post(`photographer-tasks/${encodeURIComponent(taskId)}/link/disable`, {}),
  extendPhotographerTaskLink: (taskId, expiresAt) => post(`photographer-tasks/${encodeURIComponent(taskId)}/link/extend`, { expiresAt }),
  changePhotographyMediaCategory: (taskId, payload) => post(`photographer-tasks/${encodeURIComponent(taskId)}/media/category`, payload),
  approvePhotographyMedia: (taskId, payload) => post(`photographer-tasks/${encodeURIComponent(taskId)}/media/approve`, payload),
  approveAndOrganizePhotographyMedia: (taskId, payload) => post(`photographer-tasks/${encodeURIComponent(taskId)}/media/approve-and-organize`, payload),
  removePhotographyMedia: (taskId, payload) => post(`photographer-tasks/${encodeURIComponent(taskId)}/media/remove`, payload),
  redetectPhotographyMedia: (taskId, payload) => post(`photographer-tasks/${encodeURIComponent(taskId)}/media/redetect`, payload),
  photographerTaskThumbnailUrl: (taskId, mediaId, size = 'small') => `/api/${prefix}/photographer-tasks/${encodeURIComponent(taskId)}/media/${encodeURIComponent(mediaId)}/thumbnail?size=${encodeURIComponent(size)}`,
  photographerTaskPreviewUrl: (taskId, mediaId) => `/api/${prefix}/photographer-tasks/${encodeURIComponent(taskId)}/media/${encodeURIComponent(mediaId)}/preview`,
  updatePhotographyMediaMetadata: (taskId, mediaId, payload) => patch(`photographer-tasks/${encodeURIComponent(taskId)}/media/${encodeURIComponent(mediaId)}`, payload),
  listPhotographyUploadActivity: (params = {}) => get('photography/upload-activity', params),
  listPhotographyUploadCategories: () => get('photography/upload-categories'),
  createPhotographyEventUpload: (payload) => post('photography/event-uploads', payload),
  uploadPhotographyEventFileChunk: (batchId, mediaId, payload) => put(`photography/event-uploads/${encodeURIComponent(batchId)}/files/${encodeURIComponent(mediaId)}/chunk`, payload),

  listProposals: (params = {}) => get('proposals', params),
  createProposal: (payload) => post('proposals', payload),
  getProposal: (proposalId) => get(`proposals/${encodeURIComponent(proposalId)}`),
  updateProposal: (proposalId, payload) => patch(`proposals/${encodeURIComponent(proposalId)}`, payload),
  addProposalMedia: (proposalId, payload) => post(`proposals/${encodeURIComponent(proposalId)}/media`, payload),

  listRequests: (params = {}) => get('requests', params),
  listTeam: (params = {}) => get('team', params),
  getTeamMember: (userId) => get(`team/${encodeURIComponent(userId)}`),
  updateTeamMemberAvailability: (userId, payload) => patch(`team/${encodeURIComponent(userId)}/availability`, payload),

  async listNotifications(params = {}) {
    return unwrap(await getNotifications(params));
  },
  async openNotification(notificationId) {
    return unwrap(await postNotificationAction(`${encodeURIComponent(notificationId)}/open`));
  },
};

export function asAccountManagerList(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.rows)) return payload.rows;
  if (Array.isArray(payload?.assets)) return payload.assets;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
}
