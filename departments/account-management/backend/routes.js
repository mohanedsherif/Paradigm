import { Router } from 'express';
import { requireAnyRole, requirePermission } from '../../../shared/backend/middleware/auth.middleware.js';
import {
  addStudyComment,
  listAssignedStudies
} from '../../../shared/backend/services/portalData.service.js';
import { asyncHandler, data } from '../../../shared/backend/portals/shared.js';
import {
  completeAccountManagerTask,
  createAccountManagerClient,
  createAccountManagerEvent,
  deleteAccountManagerTaskAttachment,
  getAccountManagerClient,
  getAccountManagerDashboard,
  getAccountManagerEvent,
  getAccountManagerEventWorkspace,
  getAccountManagerDepartmentMedia,
  getAccountManagerDepartmentMediaAccess,
  getAccountManagerDepartmentMediaThumbnail,
  getAccountManagerMedia,
  getAccountManagerMediaAccess,
  getAccountManagerMediaThumbnail,
  getAccountManagerNavigationSummary,
  getAccountManagerTask,
  getAccountManagerTaskAttachmentContent,
  listAccountManagerClients,
  listAccountManagerDepartmentEvents,
  listAccountManagerDepartmentMedia,
  listAccountManagerEvents,
  listAccountManagerMedia,
  listAccountManagerTaskAttachments,
  listAccountManagerTasks,
  reopenAccountManagerTask,
  searchAccountManagerMediaSemantically,
  updateAccountManagerClient,
  updateAccountManagerEvent,
  updateAccountManagerTask,
  uploadAccountManagerTaskAttachment
} from '../../../shared/backend/services/accountManagerCore.service.js';
import {
  createAccountManagerFeedback,
  createAccountManagerPhotoUpdate,
  createAccountManagerStudioRequest,
  createAccountManagerStudioRequestMessage,
  getAccountManagerFeedback,
  getAccountManagerPhotoUpdate,
  getAccountManagerStudioRequest,
  listAccountManagerFeedback,
  listAccountManagerPhotoUpdates,
  listAccountManagerRequests,
  listAccountManagerStudioRequestMessages,
  listAccountManagerStudioRequests,
  reopenAccountManagerFeedback,
  submitAccountManagerStudioRequest,
  approveAccountManagerStudioRequest,
  requestAccountManagerStudioRequestChanges,
  updateAccountManagerFeedback,
  updateAccountManagerPhotoUpdate,
  updateAccountManagerStudioRequest
} from '../../../shared/backend/services/accountManagerRequests.service.js';
import {
  addAccountManagerProposalMedia,
  approveAccountManagerPhotographyMedia,
  approveAndOrganizeAccountManagerPhotographyMedia,
  approveAccountManagerPhotographyDelivery,
  changeAccountManagerPhotographyMediaCategory,
  createAccountManagerPhotographerTask,
  createAccountManagerPhotographerTaskMessage,
  createAccountManagerPhotographerUpload,
  createAccountManagerPhotographyEventUpload,
  createAccountManagerProposal,
  disableAccountManagerPhotographerTaskLink,
  extendAccountManagerPhotographerTaskLink,
  getAccountManagerPhotographerTaskWithAi,
  getAccountManagerPhotographerUpload,
  getAccountManagerPhotographyMediaPreview,
  getAccountManagerPhotographyMediaThumbnail,
  getAccountManagerPhotographyTaskMediaSummary,
  getAccountManagerPhotographyUploadActivity,
  getAccountManagerProposal,
  getAccountManagerTeamMember,
  listAccountManagerPhotographerTaskMessages,
  listAccountManagerPhotographerTasks,
  listAccountManagerPhotographyTaskMedia,
  listAccountManagerPhotographyUploadCategories,
  listAccountManagerProposals,
  listAccountManagerTeam,
  redetectAccountManagerPhotographyMedia,
  regenerateAccountManagerPhotographerTaskLink,
  removeAccountManagerPhotographyMedia,
  requestAccountManagerPhotographyChanges,
  retryAccountManagerPhotographerUpload,
  startAccountManagerPhotographyReview,
  startAccountManagerPhotographySelfEdit,
  updateAccountManagerPhotographyMediaMetadata,
  updateAccountManagerAvailability,
  updateAccountManagerPhotographerTask,
  updateAccountManagerProposal,
  uploadAccountManagerPhotographyEventFileChunk
} from '../../../shared/backend/services/accountManagerCommercial.service.js';
import {
  enqueuePhotographerTaskOrganization,
  getPhotographerTaskOrganizationStatus
} from '../../../shared/backend/services/photographerOrganization.service.js';
import {
  approveAccountManagerPackage,
  approveAccountManagerPackageItem,
  createAccountManagerPackageItemFeedback,
  getAccountManagerPackage,
  listAccountManagerPackages,
  rejectAccountManagerPackageItem,
  requestAccountManagerPackageChanges,
  viewAccountManagerPackage
} from '../../../shared/backend/services/accountManagerPackage.service.js';
import {
  archiveAccountManagerAdminAnnouncement,
  archiveAccountManagerAdminClient,
  archiveAccountManagerAdminEvent,
  archiveAccountManagerAdminTask,
  assignAccountManagerAdminClient,
  assignAccountManagerAdminEvent,
  createAccountManagerAdminClient,
  createAccountManagerAdminEvent,
  completeAccountManagerAdminTask,
  createAccountManagerAdminAnnouncement,
  createAccountManagerAdminPhotographerTask,
  createAccountManagerAdminTask,
  escalateAccountManagerAdminStudioRequest,
  getAccountManagerAdminActivity,
  getAccountManagerAdminClient,
  getAccountManagerAdminDashboard,
  getAccountManagerAdminEventWorkspace,
  createAccountManagerAdminMediaShareLink,
  getAccountManagerAdminMediaAccess,
  getAccountManagerAdminMediaThumbnail,
  getAccountManagerAdminNavigationSummary,
  getAccountManagerAdminProgress,
  getAccountManagerAdminPackage,
  getAccountManagerAdminPhotoUpdate,
  getAccountManagerAdminPhotographerTask,
  assertAccountManagerAdminPhotographerTaskAccess,
  getAccountManagerAdminProposal,
  getAccountManagerAdminReports,
  exportAccountManagerAdminReport,
  getAccountManagerAdminTask,
  getAccountManagerAdminTeam,
  getAccountManagerAdminTeamPerformance,
  exportAccountManagerAdminTeamPerformance,
  getAccountManagerAdminTeamMember,
  getAccountManagerAdminStudioRequest,
  listAccountManagerAdminAnnouncements,
  listAccountManagerAdminAssignments,
  listAccountManagerAdminClients,
  listAccountManagerAdminEvents,
  listAccountManagerAdminMedia,
  listAccountManagerAdminNotifications,
  listAccountManagerAdminPackages,
  listAccountManagerAdminPhotoUpdates,
  listAccountManagerAdminPhotographerTasks,
  listAccountManagerAdminProposals,
  listAccountManagerAdminStudioRequests,
  listAccountManagerAdminTasks,
  listAccountManagerAdminUploads,
  publishAccountManagerAdminAnnouncement,
  rebalanceAccountManagerAdminWorkload,
  reassignAccountManagerAdminProposal,
  reassignAccountManagerPackageReviewer,
  reassignAccountManagerAdminClient,
  reassignAccountManagerAdminEvent,
  reassignAccountManagerAdminPhotographerTask,
  regenerateAccountManagerAdminPhotographerTaskLink,
  revokeAccountManagerAdminPhotographerTaskLink,
  reopenAccountManagerAdminTask,
  retryAccountManagerAdminEventOneDrive,
  retryAccountManagerAdminUpload,
  retryAccountManagerAdminPhotographerTask,
  remindAccountManagerPackageReviewer,
  searchAccountManagerAdminMediaSemantically,
  updateAccountManagerAdminAnnouncement,
  updateAccountManagerAdminClient,
  updateAccountManagerAdminEvent,
  updateAccountManagerAdminTask,
  updateAccountManagerAdminTeamMember,
} from '../../../shared/backend/services/accountManagerAdmin.service.js';
import { searchOneDriveMedia } from '../../../shared/backend/services/oneDriveMediaSearch.service.js';
import { createRateLimiter } from '../../../shared/backend/middleware/rateLimit.middleware.js';

const router = Router();
const accountManagerRoles = ['account_manager', 'account_manager_admin'];
const accountManager = requireAnyRole(accountManagerRoles);
const accountManagerMedia = requireAnyRole(['account_manager']);
// CLIP text-embedding + pgvector search is far more expensive than other
// account-manager reads, matching the rate limit already applied to the
// account-manager-admin semantic search route below.
const accountManagerMediaSearchLimiter = createRateLimiter({ scope: 'account-manager-media-semantic-search', windowMs: 60_000, max: 60 });

router.get('/account-manager/dashboard', accountManager, requirePermission('account_manager.dashboard.view'), asyncHandler((req, res) => {
  data(res, getAccountManagerDashboard(req.user));
}));

router.get('/account-manager/navigation-summary', accountManager, requirePermission('account_manager.navigation_summary.view'), asyncHandler((req, res) => {
  data(res, getAccountManagerNavigationSummary(req.user));
}));

router.get('/account-manager/tasks', accountManager, requirePermission('account_manager.tasks.view'), asyncHandler((req, res) => {
  data(res, listAccountManagerTasks(req.user, req.query));
}));
router.get('/account-manager/tasks/:taskId', accountManager, requirePermission('account_manager.tasks.view'), asyncHandler((req, res) => {
  data(res, getAccountManagerTask(req.user, req.params.taskId));
}));
router.patch('/account-manager/tasks/:taskId', accountManager, requirePermission('account_manager.tasks.update'), asyncHandler((req, res) => {
  data(res, updateAccountManagerTask(req.user, req.params.taskId, req.body || {}));
}));
router.post('/account-manager/tasks/:taskId/complete', accountManager, requirePermission('account_manager.tasks.complete'), asyncHandler((req, res) => {
  data(res, completeAccountManagerTask(req.user, req.params.taskId));
}));
router.post('/account-manager/tasks/:taskId/reopen', accountManager, requirePermission('account_manager.tasks.update'), asyncHandler((req, res) => {
  data(res, reopenAccountManagerTask(req.user, req.params.taskId));
}));
router.get('/account-manager/tasks/:taskId/attachments', accountManager, requirePermission('account_manager.tasks.view'), asyncHandler((req, res) => {
  data(res, listAccountManagerTaskAttachments(req.user, req.params.taskId));
}));
router.post('/account-manager/tasks/:taskId/attachments', accountManager, requirePermission('account_manager.tasks.update'), asyncHandler((req, res) => {
  data(res, uploadAccountManagerTaskAttachment(req.user, req.params.taskId, req.body || {}), 201);
}));
router.get('/account-manager/tasks/:taskId/attachments/:attachmentId/:mode(preview|download)', accountManager, requirePermission('account_manager.tasks.view'), asyncHandler((req, res) => {
  const file = getAccountManagerTaskAttachmentContent(req.user, req.params.taskId, req.params.attachmentId);
  res.set('Content-Type', file.contentType || 'application/octet-stream');
  res.set('Content-Disposition', `${req.params.mode === 'preview' ? 'inline' : 'attachment'}; filename="${encodeURIComponent(file.fileName)}"`);
  res.send(file.body);
}));
router.delete('/account-manager/tasks/:taskId/attachments/:attachmentId', accountManager, requirePermission('account_manager.tasks.update'), asyncHandler((req, res) => {
  data(res, deleteAccountManagerTaskAttachment(req.user, req.params.taskId, req.params.attachmentId));
}));

router.get('/account-manager/clients', accountManager, requirePermission('account_manager.clients.view_assigned'), asyncHandler((req, res) => {
  data(res, listAccountManagerClients(req.user, req.query));
}));
router.post('/account-manager/clients', accountManager, requirePermission('account_manager.clients.create'), asyncHandler((req, res) => {
  data(res, createAccountManagerClient(req.user, req.body || {}), 201);
}));
router.get('/account-manager/clients/:clientId', accountManager, requirePermission('account_manager.clients.view_assigned'), asyncHandler((req, res) => {
  data(res, getAccountManagerClient(req.user, req.params.clientId));
}));
router.patch('/account-manager/clients/:clientId', accountManager, requirePermission('account_manager.clients.manage_assigned'), asyncHandler((req, res) => {
  data(res, updateAccountManagerClient(req.user, req.params.clientId, req.body || {}));
}));

router.get('/account-manager/events', accountManager, requirePermission('account_manager.events.view_assigned'), asyncHandler((req, res) => {
  data(res, listAccountManagerEvents(req.user, req.query));
}));
router.post('/account-manager/events', accountManager, requirePermission('account_manager.events.create'), asyncHandler((req, res) => {
  data(res, createAccountManagerEvent(req.user, req.body || {}), 201);
}));
router.get('/account-manager/events/:eventId/workspace', accountManager, requirePermission('account_manager.events.view_assigned'), asyncHandler((req, res) => {
  data(res, getAccountManagerEventWorkspace(req.user, req.params.eventId));
}));
router.get('/account-manager/events/:eventId/media', accountManagerMedia, requirePermission('account_manager.media.view_published'), asyncHandler((req, res) => {
  data(res, listAccountManagerDepartmentMedia(req.user, { ...req.query, eventId: req.params.eventId }));
}));
router.get('/account-manager/events/:eventId', accountManager, requirePermission('account_manager.events.view_assigned'), asyncHandler((req, res) => {
  data(res, getAccountManagerEvent(req.user, req.params.eventId));
}));
router.patch('/account-manager/events/:eventId', accountManager, requirePermission('account_manager.events.update'), asyncHandler((req, res) => {
  data(res, updateAccountManagerEvent(req.user, req.params.eventId, req.body || {}));
}));

router.get('/account-manager/media', accountManagerMedia, requirePermission('account_manager.media.view_published'), asyncHandler((req, res) => {
  data(res, listAccountManagerDepartmentMedia(req.user, req.query));
}));
router.get('/account-manager/media/events', accountManagerMedia, requirePermission('account_manager.media.view_published'), asyncHandler((req, res) => {
  data(res, listAccountManagerDepartmentEvents(req.user, req.query));
}));
router.post('/account-manager/media/semantic-search', accountManagerMedia, requirePermission('account_manager.media.view_published'), accountManagerMediaSearchLimiter, asyncHandler(async (req, res) => {
  data(res, await searchAccountManagerMediaSemantically(req.user, req.body || {}));
}));
router.get('/account-manager/media/:mediaId/preview', accountManagerMedia, requirePermission('account_manager.media.view_published'), asyncHandler(async (req, res) => {
  const reference = await getAccountManagerDepartmentMediaAccess(req.user, req.params.mediaId, 'preview');
  res.setHeader('Cache-Control', 'private, no-store');
  res.redirect(302, reference.url);
}));
router.get('/account-manager/media/:mediaId/thumbnail', accountManagerMedia, requirePermission('account_manager.media.view_published'), asyncHandler(async (req, res) => {
  const url = await getAccountManagerDepartmentMediaThumbnail(req.user, req.params.mediaId, req.query.size);
  if (!url) return res.sendStatus(404);
  res.setHeader('Cache-Control', 'private, no-store');
  return res.redirect(302, url);
}));
router.get('/account-manager/media/:mediaId/download', accountManagerMedia, requirePermission('account_manager.media.download'), asyncHandler(async (req, res) => {
  const reference = await getAccountManagerMediaAccess(req.user, req.params.mediaId, 'download');
  res.setHeader('Cache-Control', 'private, no-store');
  res.redirect(302, reference.url);
}));
router.get('/account-manager/media/:mediaId', accountManagerMedia, requirePermission('account_manager.media.view_published'), asyncHandler((req, res) => {
  data(res, getAccountManagerDepartmentMedia(req.user, req.params.mediaId));
}));

router.get('/account-manager/packages', accountManager, requirePermission('account_manager.packages.view'), asyncHandler((req, res) => {
  data(res, listAccountManagerPackages(req.user));
}));
router.get('/account-manager/packages/:packageId', accountManager, requirePermission('account_manager.packages.view'), asyncHandler((req, res) => {
  data(res, getAccountManagerPackage(req.user, req.params.packageId));
}));
router.post('/account-manager/packages/:packageId/view', accountManager, requirePermission('account_manager.packages.view'), asyncHandler((req, res) => {
  data(res, viewAccountManagerPackage(req.user, req.params.packageId));
}));
router.post('/account-manager/packages/:packageId/approve', accountManager, requirePermission('account_manager.packages.approve'), asyncHandler(async (req, res) => {
  data(res, await approveAccountManagerPackage(req.user, req.params.packageId));
}));
router.post('/account-manager/packages/:packageId/request-changes', accountManager, requirePermission('account_manager.packages.request_changes'), asyncHandler((req, res) => {
  data(res, requestAccountManagerPackageChanges(req.user, req.params.packageId, req.body || {}));
}));
router.post('/account-manager/packages/:packageId/items/:itemId/approve', accountManager, requirePermission('account_manager.packages.approve'), asyncHandler((req, res) => {
  data(res, approveAccountManagerPackageItem(req.user, req.params.packageId, req.params.itemId));
}));
router.post('/account-manager/packages/:packageId/items/:itemId/reject', accountManager, requirePermission('account_manager.packages.request_changes'), asyncHandler((req, res) => {
  data(res, rejectAccountManagerPackageItem(req.user, req.params.packageId, req.params.itemId, req.body || {}));
}));
router.post('/account-manager/packages/:packageId/items/:itemId/feedback', accountManager, requirePermission('account_manager.feedback.create'), asyncHandler((req, res) => {
  data(res, createAccountManagerPackageItemFeedback(req.user, req.params.packageId, req.params.itemId, req.body || {}), 201);
}));

router.get('/account-manager/studio-requests', accountManager, requirePermission('account_manager.studio_requests.view_own'), asyncHandler((req, res) => {
  data(res, listAccountManagerStudioRequests(req.user, req.query));
}));
router.post('/account-manager/studio-requests', accountManager, requirePermission('account_manager.studio_requests.create'), asyncHandler((req, res) => {
  data(res, createAccountManagerStudioRequest(req.user, req.body || {}), 201);
}));
router.get('/account-manager/studio-requests/:requestId', accountManager, requirePermission('account_manager.studio_requests.view_own'), asyncHandler((req, res) => {
  data(res, getAccountManagerStudioRequest(req.user, req.params.requestId));
}));
router.patch('/account-manager/studio-requests/:requestId', accountManager, requirePermission('account_manager.studio_requests.create'), asyncHandler((req, res) => {
  data(res, updateAccountManagerStudioRequest(req.user, req.params.requestId, req.body || {}));
}));
router.post('/account-manager/studio-requests/:requestId/submit', accountManager, requirePermission('account_manager.studio_requests.create'), asyncHandler((req, res) => {
  data(res, submitAccountManagerStudioRequest(req.user, req.params.requestId));
}));
router.post('/account-manager/studio-requests/:requestId/approve', accountManager, requirePermission('account_manager.studio_requests.review'), asyncHandler(async (req, res) => {
  data(res, await approveAccountManagerStudioRequest(req.user, req.params.requestId, req.body || {}));
}));
router.post('/account-manager/studio-requests/:requestId/request-changes', accountManager, requirePermission('account_manager.studio_requests.review'), asyncHandler((req, res) => {
  data(res, requestAccountManagerStudioRequestChanges(req.user, req.params.requestId, req.body || {}));
}));
router.get('/account-manager/studio-requests/:requestId/messages', accountManager, requirePermission('account_manager.studio_requests.message'), asyncHandler((req, res) => {
  data(res, listAccountManagerStudioRequestMessages(req.user, req.params.requestId, req.query));
}));
router.post('/account-manager/studio-requests/:requestId/messages', accountManager, requirePermission('account_manager.studio_requests.message'), asyncHandler((req, res) => {
  data(res, createAccountManagerStudioRequestMessage(req.user, req.params.requestId, req.body || {}), 201);
}));

router.get('/account-manager/feedback', accountManager, requirePermission('account_manager.packages.view'), asyncHandler((req, res) => {
  data(res, listAccountManagerFeedback(req.user, req.query));
}));
router.post('/account-manager/feedback', accountManager, requirePermission('account_manager.feedback.create'), asyncHandler((req, res) => {
  data(res, createAccountManagerFeedback(req.user, req.body || {}), 201);
}));
router.get('/account-manager/feedback/:feedbackId', accountManager, requirePermission('account_manager.packages.view'), asyncHandler((req, res) => {
  data(res, getAccountManagerFeedback(req.user, req.params.feedbackId));
}));
router.patch('/account-manager/feedback/:feedbackId', accountManager, requirePermission('account_manager.feedback.update'), asyncHandler((req, res) => {
  data(res, updateAccountManagerFeedback(req.user, req.params.feedbackId, req.body || {}));
}));
router.post('/account-manager/feedback/:feedbackId/reopen', accountManager, requirePermission('account_manager.feedback.update'), asyncHandler((req, res) => {
  data(res, reopenAccountManagerFeedback(req.user, req.params.feedbackId));
}));

router.get('/account-manager/photo-updates', accountManager, requirePermission('account_manager.photo_updates.view_own'), asyncHandler((req, res) => {
  data(res, listAccountManagerPhotoUpdates(req.user, req.query));
}));
router.post('/account-manager/photo-updates', accountManager, requirePermission('account_manager.photo_updates.create'), asyncHandler((req, res) => {
  data(res, createAccountManagerPhotoUpdate(req.user, req.body || {}), 201);
}));
router.get('/account-manager/photo-updates/:requestId', accountManager, requirePermission('account_manager.photo_updates.view_own'), asyncHandler((req, res) => {
  data(res, getAccountManagerPhotoUpdate(req.user, req.params.requestId));
}));
router.patch('/account-manager/photo-updates/:requestId', accountManager, requirePermission('account_manager.photo_updates.create'), asyncHandler((req, res) => {
  data(res, updateAccountManagerPhotoUpdate(req.user, req.params.requestId, req.body || {}));
}));

router.get('/account-manager/photographer-tasks', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler((req, res) => {
  data(res, listAccountManagerPhotographerTasks(req.user, req.query));
}));
router.post('/account-manager/photographer-tasks', accountManager, requirePermission('account_manager.photographer_tasks.create'), asyncHandler(async (req, res) => {
  data(res, await createAccountManagerPhotographerTask(req.user, req.body || {}), 201);
}));
router.get('/account-manager/photographer-tasks/:taskId', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler(async (req, res) => {
  data(res, await getAccountManagerPhotographerTaskWithAi(req.user, req.params.taskId));
}));
router.patch('/account-manager/photographer-tasks/:taskId', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler((req, res) => {
  data(res, updateAccountManagerPhotographerTask(req.user, req.params.taskId, req.body || {}));
}));
router.get('/account-manager/photographer-tasks/:taskId/messages', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler((req, res) => {
  data(res, listAccountManagerPhotographerTaskMessages(req.user, req.params.taskId, req.query));
}));
router.post('/account-manager/photographer-tasks/:taskId/messages', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler((req, res) => {
  data(res, createAccountManagerPhotographerTaskMessage(req.user, req.params.taskId, req.body || {}), 201);
}));
router.post('/account-manager/photographer-tasks/:taskId/review/start', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler((req, res) => {
  data(res, startAccountManagerPhotographyReview(req.user, req.params.taskId));
}));
router.post('/account-manager/photographer-tasks/:taskId/review/approve', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler((req, res) => {
  data(res, approveAccountManagerPhotographyDelivery(req.user, req.params.taskId, req.body || {}));
}));
router.post('/account-manager/photographer-tasks/:taskId/review/request-changes', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler((req, res) => {
  data(res, requestAccountManagerPhotographyChanges(req.user, req.params.taskId, req.body || {}));
}));
router.post('/account-manager/photographer-tasks/:taskId/review/edit-myself', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler((req, res) => {
  data(res, startAccountManagerPhotographySelfEdit(req.user, req.params.taskId));
}));
router.post('/account-manager/photographer-tasks/:taskId/link/regenerate', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler(async (req, res) => {
  data(res, await regenerateAccountManagerPhotographerTaskLink(req.user, req.params.taskId));
}));
router.post('/account-manager/photographer-tasks/:taskId/link/disable', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler((req, res) => {
  data(res, disableAccountManagerPhotographerTaskLink(req.user, req.params.taskId));
}));
router.post('/account-manager/photographer-tasks/:taskId/link/extend', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler((req, res) => {
  data(res, extendAccountManagerPhotographerTaskLink(req.user, req.params.taskId, req.body || {}));
}));
router.post('/account-manager/photographer-tasks/:taskId/media/category', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler(async (req, res) => {
  data(res, await changeAccountManagerPhotographyMediaCategory(req.user, req.params.taskId, req.body || {}));
}));
router.post('/account-manager/photographer-tasks/:taskId/media/approve', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler((req, res) => {
  data(res, approveAccountManagerPhotographyMedia(req.user, req.params.taskId, req.body || {}));
}));
router.post('/account-manager/photographer-tasks/:taskId/media/approve-and-organize', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler(async (req, res) => {
  data(res, await approveAndOrganizeAccountManagerPhotographyMedia(req.user, req.params.taskId, req.body || {}));
}));
router.post('/account-manager/photographer-tasks/:taskId/media/remove', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler(async (req, res) => {
  data(res, await removeAccountManagerPhotographyMedia(req.user, req.params.taskId, req.body || {}));
}));
router.post('/account-manager/photographer-tasks/:taskId/media/redetect', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler(async (req, res) => {
  data(res, await redetectAccountManagerPhotographyMedia(req.user, req.params.taskId, req.body || {}));
}));
router.get('/account-manager/photographer-tasks/:taskId/media/:mediaId/thumbnail', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler(async (req, res) => {
  const thumbnail = await getAccountManagerPhotographyMediaThumbnail(req.user, req.params.taskId, req.params.mediaId, req.query.size);
  res.setHeader('Cache-Control', 'private, no-store');
  res.redirect(302, thumbnail.url);
}));
router.get('/account-manager/photographer-tasks/:taskId/media/:mediaId/preview', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler(async (req, res) => {
  const preview = await getAccountManagerPhotographyMediaPreview(req.user, req.params.taskId, req.params.mediaId);
  res.setHeader('Cache-Control', 'private, no-store');
  res.redirect(302, preview.url);
}));
router.patch('/account-manager/photographer-tasks/:taskId/media/:mediaId', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler((req, res) => {
  data(res, updateAccountManagerPhotographyMediaMetadata(req.user, req.params.taskId, req.params.mediaId, req.body || {}));
}));
router.get('/account-manager/photography/upload-activity', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler((req, res) => {
  data(res, getAccountManagerPhotographyUploadActivity(req.user, req.query));
}));
router.get('/account-manager/photography/upload-categories', accountManager, requirePermission('account_manager.photographer_uploads.create'), asyncHandler((_req, res) => {
  data(res, listAccountManagerPhotographyUploadCategories());
}));
router.post('/account-manager/photography/event-uploads', accountManager, requirePermission('account_manager.photographer_uploads.create'), asyncHandler(async (req, res) => {
  data(res, await createAccountManagerPhotographyEventUpload(req.user, req.body || {}), 201);
}));
router.put('/account-manager/photography/event-uploads/:batchId/files/:mediaId/chunk', accountManager, requirePermission('account_manager.photographer_uploads.create'), asyncHandler(async (req, res) => {
  data(res, await uploadAccountManagerPhotographyEventFileChunk(req.user, req.params.batchId, req.params.mediaId, req.body || {}));
}));
router.get('/account-manager/photography/tasks', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler((req, res) => {
  data(res, listAccountManagerPhotographerTasks(req.user, req.query));
}));
router.post('/account-manager/photography/tasks', accountManager, requirePermission('account_manager.photographer_tasks.create'), asyncHandler(async (req, res) => {
  data(res, await createAccountManagerPhotographerTask(req.user, req.body || {}), 201);
}));
router.get('/account-manager/photography/tasks/:taskId', accountManager, requirePermission('account_manager.photographer_tasks.manage'), asyncHandler(async (req, res) => {
  data(res, await getAccountManagerPhotographerTaskWithAi(req.user, req.params.taskId));
}));

router.post('/account-manager/photographer-uploads', accountManager, requirePermission('account_manager.photographer_uploads.create'), asyncHandler(async (req, res) => {
  data(res, await createAccountManagerPhotographerUpload(req.user, req.body || {}), 201);
}));
router.get('/account-manager/photographer-uploads/:batchId', accountManager, requirePermission('account_manager.photographer_uploads.create'), asyncHandler((req, res) => {
  data(res, getAccountManagerPhotographerUpload(req.user, req.params.batchId));
}));
router.post('/account-manager/photographer-uploads/:batchId/retry', accountManager, requirePermission('account_manager.photographer_uploads.create'), asyncHandler(async (req, res) => {
  data(res, await retryAccountManagerPhotographerUpload(req.user, req.params.batchId));
}));

router.get('/account-manager/proposals', accountManager, requirePermission('account_manager.proposals.manage'), asyncHandler((req, res) => {
  data(res, listAccountManagerProposals(req.user, req.query));
}));
router.post('/account-manager/proposals', accountManager, requirePermission('account_manager.proposals.create'), asyncHandler((req, res) => {
  data(res, createAccountManagerProposal(req.user, req.body || {}), 201);
}));
router.get('/account-manager/proposals/:proposalId', accountManager, requirePermission('account_manager.proposals.manage'), asyncHandler((req, res) => {
  data(res, getAccountManagerProposal(req.user, req.params.proposalId));
}));
router.patch('/account-manager/proposals/:proposalId', accountManager, requirePermission('account_manager.proposals.manage'), asyncHandler((req, res) => {
  data(res, updateAccountManagerProposal(req.user, req.params.proposalId, req.body || {}));
}));
router.post('/account-manager/proposals/:proposalId/media', accountManager, requirePermission('account_manager.proposals.manage'), asyncHandler((req, res) => {
  data(res, addAccountManagerProposalMedia(req.user, req.params.proposalId, req.body || {}), 201);
}));

router.get('/account-manager/requests', accountManager, requirePermission('account_manager.requests.view_own'), asyncHandler((req, res) => {
  data(res, listAccountManagerRequests(req.user, req.query));
}));

router.get('/account-manager/team', accountManager, requirePermission('account_manager.team.view'), asyncHandler((req, res) => {
  data(res, listAccountManagerTeam(req.user, req.query));
}));
router.get('/account-manager/team/:userId', accountManager, requirePermission('account_manager.team.view'), asyncHandler((req, res) => {
  data(res, getAccountManagerTeamMember(req.user, req.params.userId));
}));
router.patch('/account-manager/team/:userId/availability', accountManager, requirePermission('account_manager.team.manage'), asyncHandler((req, res) => {
  data(res, updateAccountManagerAvailability(req.user, req.params.userId, req.body || {}));
}));

// Compatibility aliases retained for existing Account Manager pages while the
// portal migrates to the canonical resource APIs above.
router.get('/account-manager/studies', accountManager, requirePermission('studies.view'), asyncHandler((req, res) => data(res, listAssignedStudies(req.user))));
router.post('/account-manager/studies/:id/comments', accountManager, requirePermission('studies.comment'), asyncHandler((req, res) => data(res, addStudyComment(req.params.id, req.body, req.user), 201)));
router.post('/account-manager/request-from-studio', accountManager, requirePermission('requests.create_studio'), asyncHandler((req, res) => data(res, createAccountManagerStudioRequest(req.user, req.body || {}), 201)));
router.post('/account-manager/photographer-upload', accountManager, requirePermission('media.upload_photographer'), asyncHandler(async (req, res) => data(res, await createAccountManagerPhotographerUpload(req.user, req.body || {}), 201)));
router.post('/account-manager/photo-update-requests', accountManager, requirePermission('photo_updates.request'), asyncHandler((req, res) => data(res, createAccountManagerPhotoUpdate(req.user, req.body || {}), 201)));

const accountManagerAdmin = requireAnyRole(['account_manager_admin']);
const adminGet = (path, permission, handler) => router.get(path, accountManagerAdmin, requirePermission(permission), asyncHandler(async (req, res) => data(res, await handler(req))));
// CLIP text-embedding + pgvector search is far more expensive than the other
// admin-portal reads above, so it gets its own bound in addition to the
// permission check.
const adminSemanticSearchRateLimiter = createRateLimiter({ scope: 'account-manager-admin-semantic-search', windowMs: 60_000, max: 60 });

adminGet('/account-manager-admin/navigation-summary', 'account_manager_admin.navigation_summary.view', (req) => getAccountManagerAdminNavigationSummary(req.user));
adminGet('/account-manager-admin/dashboard', 'account_manager_admin.dashboard.view', (req) => getAccountManagerAdminDashboard(req.user));
adminGet('/account-manager-admin/progress', 'account_manager_admin.progress.view', (req) => getAccountManagerAdminProgress(req.user, req.query));

adminGet('/account-manager-admin/tasks', 'account_manager_admin.tasks.view_all', (req) => listAccountManagerAdminTasks(req.user, req.query));
adminGet('/account-manager-admin/tasks/:taskId', 'account_manager_admin.tasks.view_all', (req) => getAccountManagerAdminTask(req.user, req.params.taskId));
router.post('/account-manager-admin/tasks', accountManagerAdmin, requirePermission('account_manager_admin.tasks.create'), asyncHandler(async (req, res) => data(res, await createAccountManagerAdminTask(req.user, req.body || {}), 201)));
router.patch('/account-manager-admin/tasks/:taskId', accountManagerAdmin, requirePermission('account_manager_admin.tasks.reassign'), asyncHandler(async (req, res) => data(res, await updateAccountManagerAdminTask(req.user, req.params.taskId, req.body || {}))));
router.post('/account-manager-admin/tasks/:taskId/assign', accountManagerAdmin, requirePermission('account_manager_admin.tasks.assign'), asyncHandler(async (req, res) => data(res, await updateAccountManagerAdminTask(req.user, req.params.taskId, req.body || {}))));
router.post('/account-manager-admin/tasks/:taskId/reassign', accountManagerAdmin, requirePermission('account_manager_admin.tasks.reassign'), asyncHandler(async (req, res) => data(res, await updateAccountManagerAdminTask(req.user, req.params.taskId, req.body || {}))));
router.post('/account-manager-admin/tasks/:taskId/complete', accountManagerAdmin, requirePermission('account_manager_admin.tasks.complete'), asyncHandler((req, res) => data(res, completeAccountManagerAdminTask(req.user, req.params.taskId))));
router.post('/account-manager-admin/tasks/:taskId/reopen', accountManagerAdmin, requirePermission('account_manager_admin.tasks.reopen'), asyncHandler((req, res) => data(res, reopenAccountManagerAdminTask(req.user, req.params.taskId, req.body || {}))));
router.post('/account-manager-admin/tasks/:taskId/archive', accountManagerAdmin, requirePermission('account_manager_admin.tasks.archive'), asyncHandler((req, res) => data(res, archiveAccountManagerAdminTask(req.user, req.params.taskId))));

adminGet('/account-manager-admin/team', 'account_manager_admin.team.view', (req) => getAccountManagerAdminTeam(req.user, req.query));
adminGet('/account-manager-admin/team-performance', 'account_manager_admin.team.view', (req) => getAccountManagerAdminTeamPerformance(req.user, req.query));
adminGet('/account-manager-admin/team/:userId', 'account_manager_admin.team.view', (req) => getAccountManagerAdminTeamMember(req.user, req.params.userId, req.query));
adminGet('/account-manager-admin/team/:userId/workload', 'account_manager_admin.team.workload', (req) => getAccountManagerAdminTeamMember(req.user, req.params.userId, req.query));
router.patch('/account-manager-admin/team/:userId/availability', accountManagerAdmin, requirePermission('account_manager_admin.team.manage'), asyncHandler((req, res) => data(res, updateAccountManagerAdminTeamMember(req.user, req.params.userId, req.body || {}))));
router.post('/account-manager-admin/team/:userId/rebalance', accountManagerAdmin, requirePermission('account_manager_admin.tasks.reassign'), asyncHandler(async (req, res) => data(res, await rebalanceAccountManagerAdminWorkload(req.user, req.params.userId, req.body || {}))));

adminGet('/account-manager-admin/assignments', 'account_manager_admin.clients.view_all', (req) => listAccountManagerAdminAssignments(req.user, req.query));
router.post('/account-manager-admin/clients/:clientId/assign', accountManagerAdmin, requirePermission('account_manager_admin.clients.assign'), asyncHandler((req, res) => data(res, assignAccountManagerAdminClient(req.user, req.params.clientId, req.body || {}))));
router.post('/account-manager-admin/clients/:clientId/reassign', accountManagerAdmin, requirePermission('account_manager_admin.clients.reassign'), asyncHandler((req, res) => data(res, reassignAccountManagerAdminClient(req.user, req.params.clientId, req.body || {}))));
router.post('/account-manager-admin/events/:eventId/assign', accountManagerAdmin, requirePermission('account_manager_admin.events.assign'), asyncHandler((req, res) => data(res, assignAccountManagerAdminEvent(req.user, req.params.eventId, req.body || {}))));
router.post('/account-manager-admin/events/:eventId/reassign', accountManagerAdmin, requirePermission('account_manager_admin.events.reassign'), asyncHandler((req, res) => data(res, reassignAccountManagerAdminEvent(req.user, req.params.eventId, req.body || {}))));

adminGet('/account-manager-admin/clients', 'account_manager_admin.clients.view_all', (req) => listAccountManagerAdminClients(req.user, req.query));
router.post('/account-manager-admin/clients', accountManagerAdmin, requirePermission('account_manager_admin.clients.create'), asyncHandler(async (req, res) => data(res, createAccountManagerAdminClient(req.user, req.body || {}), 201)));
adminGet('/account-manager-admin/clients/:clientId', 'account_manager_admin.clients.view_all', (req) => getAccountManagerAdminClient(req.user, req.params.clientId));
router.patch('/account-manager-admin/clients/:clientId', accountManagerAdmin, requirePermission('account_manager_admin.clients.update'), asyncHandler(async (req, res) => data(res, updateAccountManagerAdminClient(req.user, req.params.clientId, req.body || {}))));
router.post('/account-manager-admin/clients/:clientId/archive', accountManagerAdmin, requirePermission('account_manager_admin.clients.archive'), asyncHandler(async (req, res) => data(res, archiveAccountManagerAdminClient(req.user, req.params.clientId, req.body || {}))));
adminGet('/account-manager-admin/events', 'account_manager_admin.events.view_all', (req) => listAccountManagerAdminEvents(req.user, req.query));
router.post('/account-manager-admin/events', accountManagerAdmin, requirePermission('account_manager_admin.events.create'), asyncHandler(async (req, res) => data(res, await createAccountManagerAdminEvent(req.user, req.body || {}), 201)));
adminGet('/account-manager-admin/events/:eventId', 'account_manager_admin.events.view_all', (req) => getAccountManagerAdminEventWorkspace(req.user, req.params.eventId));
adminGet('/account-manager-admin/events/:eventId/workspace', 'account_manager_admin.events.view_all', (req) => getAccountManagerAdminEventWorkspace(req.user, req.params.eventId));
router.patch('/account-manager-admin/events/:eventId', accountManagerAdmin, requirePermission('account_manager_admin.events.update'), asyncHandler(async (req, res) => data(res, updateAccountManagerAdminEvent(req.user, req.params.eventId, req.body || {}))));
router.post('/account-manager-admin/events/:eventId/archive', accountManagerAdmin, requirePermission('account_manager_admin.events.archive'), asyncHandler(async (req, res) => data(res, archiveAccountManagerAdminEvent(req.user, req.params.eventId, req.body || {}))));
router.post('/account-manager-admin/events/:eventId/onedrive/retry', accountManagerAdmin, requirePermission('account_manager_admin.events.update'), asyncHandler(async (req, res) => data(res, await retryAccountManagerAdminEventOneDrive(req.user, req.params.eventId))));
adminGet('/account-manager-admin/media', 'account_manager_admin.media.view_department', (req) => listAccountManagerAdminMedia(req.user, req.query));
adminGet('/account-manager-admin/media/search', 'account_manager_admin.media.view_department', (req) => searchOneDriveMedia({
  q: req.query.q,
  folderId: req.query.folderId,
  category: req.query.category,
  date: req.query.date,
  dateFrom: req.query.dateFrom,
  dateTo: req.query.dateTo,
  month: req.query.month,
  page: req.query.page,
  limit: req.query.limit,
  cursor: req.query.cursor,
  imagesOnly: true,
}));
router.get(
  '/account-manager-admin/media/search/semantic',
  adminSemanticSearchRateLimiter,
  accountManagerAdmin,
  requirePermission('account_manager_admin.media.view_department'),
  asyncHandler(async (req, res) => data(res, await searchAccountManagerAdminMediaSemantically(req.user, {
    query: req.query.q,
    limit: req.query.limit,
    category: req.query.category,
    location: req.query.location,
    dateFrom: req.query.dateFrom,
    dateTo: req.query.dateTo,
    fileType: req.query.fileType,
    mediaPhase: req.query.mediaPhase,
    mediaGroup: req.query.mediaGroup,
    mediaType: req.query.mediaType,
    approvalStatus: req.query.approvalStatus,
    designVersion: req.query.designVersion,
    year: req.query.year,
    month: req.query.month,
  }))),
);
router.get('/account-manager-admin/media/:mediaId/preview', accountManagerAdmin, requirePermission('account_manager_admin.media.view_department'), asyncHandler(async (req, res) => {
  const reference = await getAccountManagerAdminMediaAccess(req.user, req.params.mediaId, 'preview');
  res.setHeader('Cache-Control', 'private, no-store');
  res.redirect(302, reference.url);
}));
router.get('/account-manager-admin/media/:mediaId/thumbnail', accountManagerAdmin, requirePermission('account_manager_admin.media.view_department'), asyncHandler(async (req, res) => {
  const url = await getAccountManagerAdminMediaThumbnail(req.user, req.params.mediaId, req.query.size);
  if (!url) return res.sendStatus(404);
  res.setHeader('Cache-Control', 'private, no-store');
  return res.redirect(302, url);
}));
router.post('/account-manager-admin/media/:mediaId/share-link', accountManagerAdmin, requirePermission('account_manager_admin.media.view_department'), asyncHandler(async (req, res) => data(res, await createAccountManagerAdminMediaShareLink(req.user, req.params.mediaId))));
adminGet('/account-manager-admin/studio-requests', 'account_manager_admin.studio_requests.view_all', (req) => listAccountManagerAdminStudioRequests(req.user, req.query));
adminGet('/account-manager-admin/studio-requests/:requestId', 'account_manager_admin.studio_requests.view_all', (req) => getAccountManagerAdminStudioRequest(req.user, req.params.requestId));
router.post('/account-manager-admin/studio-requests/:requestId/escalate', accountManagerAdmin, requirePermission('account_manager_admin.studio_requests.escalate'), asyncHandler((req, res) => data(res, escalateAccountManagerAdminStudioRequest(req.user, req.params.requestId, req.body || {}))));
adminGet('/account-manager-admin/packages', 'account_manager_admin.packages.view_all', (req) => listAccountManagerAdminPackages(req.user, req.query));
adminGet('/account-manager-admin/packages/:packageId', 'account_manager_admin.packages.view_all', (req) => getAccountManagerAdminPackage(req.user, req.params.packageId));
router.post('/account-manager-admin/packages/:packageId/remind-reviewer', accountManagerAdmin, requirePermission('account_manager_admin.packages.monitor'), asyncHandler((req, res) => data(res, remindAccountManagerPackageReviewer(req.user, req.params.packageId))));
router.post('/account-manager-admin/packages/:packageId/reassign-reviewer', accountManagerAdmin, requirePermission('account_manager_admin.packages.reassign_review'), asyncHandler((req, res) => data(res, reassignAccountManagerPackageReviewer(req.user, req.params.packageId, req.body || {}))));
adminGet('/account-manager-admin/photo-updates', 'account_manager_admin.photo_updates.view_all', (req) => listAccountManagerAdminPhotoUpdates(req.user, req.query));
adminGet('/account-manager-admin/photo-updates/:requestId', 'account_manager_admin.photo_updates.view_all', (req) => getAccountManagerAdminPhotoUpdate(req.user, req.params.requestId));
adminGet('/account-manager-admin/photographer-tasks', 'account_manager_admin.photographer_tasks.view_all', (req) => listAccountManagerAdminPhotographerTasks(req.user, req.query));
router.post('/account-manager-admin/photographer-tasks', accountManagerAdmin, requirePermission('account_manager_admin.photographer_tasks.create'), asyncHandler(async (req, res) => {
  data(res, await createAccountManagerAdminPhotographerTask(req.user, req.body || {}), 201);
}));
// The detail response intentionally omits the full media[] array — a large
// event can have thousands of high-resolution photos, and shipping them all
// in one response is exactly the payload-size problem this route used to
// have. Use GET .../media (paginated) and GET .../media-summary instead.
adminGet('/account-manager-admin/photographer-tasks/:taskId', 'account_manager_admin.photographer_tasks.view_all', async (req) => {
  const { media, ...detail } = await getAccountManagerAdminPhotographerTask(req.user, req.params.taskId);
  return { ...detail, mediaCount: Array.isArray(media) ? media.length : 0 };
});
router.post('/account-manager-admin/photographer-tasks/:taskId/media/category', accountManagerAdmin, requirePermission('account_manager_admin.photographer_tasks.manage'), asyncHandler(async (req, res) => {
  data(res, await changeAccountManagerPhotographyMediaCategory(req.user, req.params.taskId, req.body || {}));
}));
router.post('/account-manager-admin/photographer-tasks/:taskId/review/start', accountManagerAdmin, requirePermission('account_manager_admin.photographer_tasks.manage'), asyncHandler((req, res) => {
  data(res, startAccountManagerPhotographyReview(req.user, req.params.taskId));
}));
router.post('/account-manager-admin/photographer-tasks/:taskId/media/approve', accountManagerAdmin, requirePermission('account_manager_admin.photographer_tasks.manage'), asyncHandler((req, res) => {
  data(res, approveAccountManagerPhotographyMedia(req.user, req.params.taskId, req.body || {}));
}));
router.post('/account-manager-admin/photographer-tasks/:taskId/media/approve-and-organize', accountManagerAdmin, requirePermission('account_manager_admin.photographer_tasks.manage'), asyncHandler(async (req, res) => {
  data(res, await approveAndOrganizeAccountManagerPhotographyMedia(req.user, req.params.taskId, req.body || {}));
}));
router.get('/account-manager-admin/photographer-tasks/:taskId/media/:mediaId/preview', accountManagerAdmin, requirePermission('account_manager_admin.photographer_tasks.view_all'), asyncHandler(async (req, res) => {
  assertAccountManagerAdminPhotographerTaskAccess(req.user, req.params.taskId);
  const reference = await getAccountManagerMediaAccess(req.user, `raw:${req.params.mediaId}`, 'preview');
  res.setHeader('Cache-Control', 'private, no-store');
  res.redirect(302, reference.url);
}));
router.get('/account-manager-admin/photographer-tasks/:taskId/media/:mediaId/thumbnail', accountManagerAdmin, requirePermission('account_manager_admin.photographer_tasks.view_all'), asyncHandler(async (req, res) => {
  assertAccountManagerAdminPhotographerTaskAccess(req.user, req.params.taskId);
  const thumbnail = await getAccountManagerPhotographyMediaThumbnail(req.user, req.params.taskId, req.params.mediaId, req.query.size);
  res.setHeader('Cache-Control', 'private, no-store');
  res.redirect(302, thumbnail.url);
}));
router.get('/account-manager-admin/photographer-tasks/:taskId/media', accountManagerAdmin, requirePermission('account_manager_admin.photographer_tasks.view_all'), asyncHandler(async (req, res) => {
  assertAccountManagerAdminPhotographerTaskAccess(req.user, req.params.taskId);
  data(res, await listAccountManagerPhotographyTaskMedia(req.user, req.params.taskId, req.query));
}));
router.get('/account-manager-admin/photographer-tasks/:taskId/media-summary', accountManagerAdmin, requirePermission('account_manager_admin.photographer_tasks.view_all'), asyncHandler(async (req, res) => {
  assertAccountManagerAdminPhotographerTaskAccess(req.user, req.params.taskId);
  data(res, getAccountManagerPhotographyTaskMediaSummary(req.user, req.params.taskId));
}));
router.post('/account-manager-admin/photographer-tasks/:taskId/organize', accountManagerAdmin, requirePermission('account_manager_admin.photographer_tasks.manage'), asyncHandler(async (req, res) => {
  assertAccountManagerAdminPhotographerTaskAccess(req.user, req.params.taskId);
  data(res, await enqueuePhotographerTaskOrganization(req.user, req.params.taskId, req.body || {}), 202);
}));
router.get('/account-manager-admin/photographer-tasks/:taskId/organization-status', accountManagerAdmin, requirePermission('account_manager_admin.photographer_tasks.view_all'), asyncHandler(async (req, res) => {
  assertAccountManagerAdminPhotographerTaskAccess(req.user, req.params.taskId);
  data(res, await getPhotographerTaskOrganizationStatus(req.user, req.params.taskId));
}));
router.post('/account-manager-admin/photographer-tasks/:taskId/link/regenerate', accountManagerAdmin, requirePermission('account_manager_admin.photographer_tasks.manage'), asyncHandler(async (req, res) => data(res, await regenerateAccountManagerAdminPhotographerTaskLink(req.user, req.params.taskId))));
router.post('/account-manager-admin/photographer-tasks/:taskId/link/revoke', accountManagerAdmin, requirePermission('account_manager_admin.photographer_tasks.manage'), asyncHandler((req, res) => data(res, revokeAccountManagerAdminPhotographerTaskLink(req.user, req.params.taskId))));
router.post('/account-manager-admin/photographer-tasks/:taskId/reassign', accountManagerAdmin, requirePermission('account_manager_admin.photographer_tasks.manage'), asyncHandler((req, res) => data(res, reassignAccountManagerAdminPhotographerTask(req.user, req.params.taskId, req.body || {}))));
router.post('/account-manager-admin/photographer-tasks/:taskId/retry', accountManagerAdmin, requirePermission('account_manager_admin.photographer_tasks.manage'), asyncHandler((req, res) => data(res, retryAccountManagerAdminPhotographerTask(req.user, req.params.taskId))));
adminGet('/account-manager-admin/uploads', 'account_manager_admin.uploads.manage', (req) => listAccountManagerAdminUploads(req.user, req.query));
router.post('/account-manager-admin/uploads/:batchId/retry', accountManagerAdmin, requirePermission('account_manager_admin.uploads.manage'), asyncHandler((req, res) => data(res, retryAccountManagerAdminUpload(req.user, req.params.batchId))));
adminGet('/account-manager-admin/proposals', 'account_manager_admin.proposals.view_all', (req) => listAccountManagerAdminProposals(req.user, req.query));
adminGet('/account-manager-admin/proposals/:proposalId', 'account_manager_admin.proposals.view_all', (req) => getAccountManagerAdminProposal(req.user, req.params.proposalId));
router.post('/account-manager-admin/proposals/:proposalId/reassign', accountManagerAdmin, requirePermission('account_manager_admin.proposals.reassign'), asyncHandler((req, res) => data(res, reassignAccountManagerAdminProposal(req.user, req.params.proposalId, req.body || {}))));

adminGet('/account-manager-admin/announcements', 'account_manager_admin.announcements.create', (req) => listAccountManagerAdminAnnouncements(req.user, req.query));
router.post('/account-manager-admin/announcements', accountManagerAdmin, requirePermission('account_manager_admin.announcements.create'), asyncHandler((req, res) => data(res, createAccountManagerAdminAnnouncement(req.user, req.body || {}), 201)));
router.patch('/account-manager-admin/announcements/:announcementId', accountManagerAdmin, requirePermission('account_manager_admin.announcements.create'), asyncHandler((req, res) => data(res, updateAccountManagerAdminAnnouncement(req.user, req.params.announcementId, req.body || {}))));
router.post('/account-manager-admin/announcements/:announcementId/publish', accountManagerAdmin, requirePermission('account_manager_admin.announcements.create'), asyncHandler((req, res) => data(res, publishAccountManagerAdminAnnouncement(req.user, req.params.announcementId))));
router.post('/account-manager-admin/announcements/:announcementId/archive', accountManagerAdmin, requirePermission('account_manager_admin.announcements.create'), asyncHandler((req, res) => data(res, archiveAccountManagerAdminAnnouncement(req.user, req.params.announcementId))));
adminGet('/account-manager-admin/reports', 'account_manager_admin.reports.view', (req) => getAccountManagerAdminReports(req.user, req.query));
adminGet('/account-manager-admin/reports/export', 'account_manager_admin.reports.export', (req) => exportAccountManagerAdminReport(req.user, req.query));
adminGet('/account-manager-admin/team-performance/export', 'account_manager_admin.reports.export', (req) => exportAccountManagerAdminTeamPerformance(req.user, req.query));
adminGet('/account-manager-admin/activity', 'account_manager_admin.activity.view', (req) => getAccountManagerAdminActivity(req.user, req.query));
adminGet('/account-manager-admin/notifications', 'account_manager_admin.notifications.view', (req) => listAccountManagerAdminNotifications(req.user, req.query));

// Legacy aliases keep saved links working without exposing their former raw rows.
adminGet('/account-manager-admin/photo-update-requests', 'account_manager_admin.photo_updates.view_all', (req) => listAccountManagerAdminPhotoUpdates(req.user, req.query));
adminGet('/account-manager-admin/activity-logs', 'account_manager_admin.activity.view', (req) => getAccountManagerAdminActivity(req.user, req.query));

export default router;
