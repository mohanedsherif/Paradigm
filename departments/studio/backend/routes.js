import { Router } from 'express';
import { insertRows, listRows } from '../../../shared/backend/services/dataStore.service.js';
import { getDatabasePool } from '../../../shared/backend/db/client.js';
import { requireAnyRole, requirePermission } from '../../../shared/backend/middleware/auth.middleware.js';
import {
  createTask,
  getTasksForUser,
  listDepartmentMedia,
  updateMediaAsset,
  updateTask
} from '../../../shared/backend/services/portalData.service.js';
import {
  createProductionTask,
  createTaskMessage,
  deleteProductionTask,
  getProductionTask,
  listProductionStudioEmployees,
  listProductionTasks,
  listTaskMessages,
  listProductionNotifications,
  markAllProductionNotificationsRead,
  markProductionNotificationRead,
  updateTaskChecklistItem,
  updateProductionTask
} from '../../../shared/backend/services/productionTaskWorkflow.service.js';
import {
  createStudioAdminTask,
  createStudioAdminAnnouncement,
  createStudioTicket,
  createStudioTicketMessage,
  createStudioTaskVersion,
  deleteStudioAdminTask,
  getReviewReadyVersions,
  getStudioAdminNavigationSummary,
  getStudioAdminTask,
  getStudioMediaLibrary,
  getStudioProgressOverview,
  getStudioTeamOverview,
  listStudioAdminAnnouncements,
  listStudioTickets,
  listStudioTasksForEmployee,
  listStudioActivityLogs,
  listStudioAdminTasks,
  listStudioEmployees,
  reassignStudioAdminTask,
  publishStudioAdminAnnouncement,
  archiveStudioAdminAnnouncement,
  reviewStudioTaskVersion,
  updateStudioTicket,
  updateStudioAdminTask,
  updateStudioTaskWorkflow
} from '../../../shared/backend/services/studioAdmin.service.js';
import {
  listStudioAdminRequests,
  getStudioAdminRequestWorkspace,
  createStudioRequestTask,
  createStudioRequestVersion,
  sendStudioRequestVersion
} from '../../../shared/backend/services/studioRequestWorkspace.service.js';
import {
  archiveStudioMedia,
  archiveOneDriveMedia,
  bulkUpdateStudioMetadata,
  createStudioMediaVersion,
  createStudioNote,
  createStudioPackage,
  createStudioUploadBatch,
  getStudioNavigationSummary,
  getStudioMediaDetail,
  getStudioMediaPreviewUrl,
  getStudioWorkload,
  fulfillStudioPhotoUpdateItem,
  listStudioAnnouncementsForEmployee,
  listStudioArchive,
  listStudioEvents,
  listStudioMedia,
  listStudioNotes,
  listStudioNotifications,
  listStudioPhotoUpdates,
  listStudioPackages,
  listStudioReviews,
  listStudioUploadBatches,
  markAllStudioNotificationsRead,
  markStudioAnnouncementRead,
  markStudioNotificationRead,
  restoreStudioMedia,
  retryPackagePublishDocuments,
  reviewStudioPackage,
  transitionStudioPackage,
  updateStudioMediaMetadata,
  updateStudioNote
} from '../../../shared/backend/services/studioPortal.service.js';
import {
  createEventAreaCategory,
  createWorkSubmission,
  getWorkSubmission,
  listEventAreaCategories,
  previewSubmissionDestination,
  retryWorkSubmissionFile,
  updateEventAreaCategory
} from '../../../shared/backend/services/studioSubmission.service.js';
import { createStudioEventUpload, uploadStudioEventFileChunk } from '../../../shared/backend/services/studioEventUpload.service.js';
import {
  createStudioAdminEvent,
  getStudioAdminEvent,
  getStudioAdminEventDetail,
  listStudioAdminEvents,
  updateStudioAdminEvent
} from '../../../shared/backend/services/studioEvent.service.js';
import { getStudioAdminDashboardData, getStudioEmployeeDashboardData } from '../../../shared/backend/services/studioDashboard.service.js';
import { asyncHandler, data } from '../../../shared/backend/portals/shared.js';
import { bootstrapConnectedStudioFolders, getStudioStorageStatus, reconcileStudioStorage, testStudioStorageConnection } from '../../../shared/backend/services/studioStorageOperations.service.js';
import { changeRequestStatus } from '../../../shared/backend/services/requestConversation.service.js';
import { signStudioMediaLinks } from '../../../shared/backend/services/mediaAccess.service.js';

const router = Router();
const studioRoles = ['studio', 'studio_admin'];

function withSignedTaskMediaLinks(task, actor) {
  if (!task) return task;
  return {
    ...task,
    mediaFiles: Array.isArray(task.mediaFiles) ? task.mediaFiles.map((file) => signStudioMediaLinks(file, actor)) : task.mediaFiles
  };
}

function withSignedVersionMediaLinks(version, actor) {
  if (!version) return version;
  return {
    ...version,
    files: Array.isArray(version.files) ? version.files.map((file) => signStudioMediaLinks(file, actor)) : version.files
  };
}
const usesProductionTasks = () => Boolean(getDatabasePool());
const connectionErrorCodes = new Set(['EACCES', 'ECONNREFUSED', 'ECONNRESET', 'ENETUNREACH', 'EHOSTUNREACH', 'ETIMEDOUT']);
let localTaskFallbackActive = false;

function isConnectionError(error) {
  if (connectionErrorCodes.has(error?.code)) return true;
  return Array.isArray(error?.errors) && error.errors.some(isConnectionError);
}

async function taskPersistence(productionWork, localWork) {
  if (!usesProductionTasks() || localTaskFallbackActive) return localWork();
  try {
    return await productionWork();
  } catch (error) {
    if (process.env.NODE_ENV !== 'production' && isConnectionError(error)) {
      localTaskFallbackActive = true;
      return localWork();
    }
    throw error;
  }
}

function assertLocalTaskAccess(task, actor) {
  if (actor.role === 'studio_admin') return;
  if (String(task.assignedTo || task.assigneeUserId || '') !== String(actor.id)) {
    const error = new Error('You do not have permission to access this task.');
    error.status = 403;
    error.code = 'TASK_ACCESS_DENIED';
    throw error;
  }
}

async function listLocalTaskMessages(taskId, actor) {
  const task = await getStudioAdminTask(taskId);
  assertLocalTaskAccess(task, actor);
  const users = new Map(listRows('users').data.map((user) => [String(user.id), user]));
  return listRows('task_messages').data
    .filter((message) => String(message.taskId) === String(task.id) && !message.deletedAt)
    .sort((left, right) => String(left.createdAt || left.created_at).localeCompare(String(right.createdAt || right.created_at)))
    .map((message) => {
      const sender = users.get(String(message.senderUserId));
      return {
        ...message,
        senderName: sender?.name || sender?.email || 'System',
        senderRole: sender?.role || '',
        messageType: message.messageType || 'TEXT',
        content: message.content || '',
        attachments: message.attachments || []
      };
    });
}

async function createLocalTaskMessage(taskId, payload, actor) {
  const task = await getStudioAdminTask(taskId);
  assertLocalTaskAccess(task, actor);
  const content = String(payload.content || '').trim();
  if (!content) {
    const error = new Error('Message content is required.');
    error.status = 400;
    error.code = 'TASK_MESSAGE_REQUIRED';
    throw error;
  }
  if (payload.replyToMessageId) {
    const replyExists = listRows('task_messages').data.some((message) => (
      String(message.id) === String(payload.replyToMessageId)
      && String(message.taskId) === String(task.id)
    ));
    if (!replyExists) {
      const error = new Error('Reply target was not found in this task conversation.');
      error.status = 404;
      error.code = 'TASK_REPLY_NOT_FOUND';
      throw error;
    }
  }
  const message = insertRows('task_messages', {
    taskId: task.id,
    senderUserId: actor.id,
    content,
    messageType: 'TEXT',
    replyToMessageId: payload.replyToMessageId || null,
    createdAt: new Date().toISOString(),
    attachments: []
  }).data[0];
  return {
    ...message,
    senderName: actor.name || actor.email,
    senderRole: actor.role
  };
}

router.get('/studio/dashboard', requireAnyRole(studioRoles), requirePermission('studio.dashboard.view'), asyncHandler(async (req, res) => {
  data(res, await getStudioEmployeeDashboardData(req.user));
}));

router.get('/studio/announcements', requireAnyRole(studioRoles), requirePermission('studio.dashboard.view'), asyncHandler((req, res) => {
  data(res, listStudioAnnouncementsForEmployee(req.user));
}));

router.post('/studio/announcements/:id/read', requireAnyRole(studioRoles), requirePermission('studio.dashboard.view'), asyncHandler((req, res) => {
  data(res, markStudioAnnouncementRead(req.params.id, req.user));
}));

router.get('/studio/navigation-summary', requireAnyRole(studioRoles), requirePermission('studio.dashboard.view'), asyncHandler((req, res) => {
  data(res, getStudioNavigationSummary(req.user));
}));

router.get('/studio/workload', requireAnyRole(studioRoles), requirePermission('tasks.view_studio_team'), asyncHandler((req, res) => {
  data(res, getStudioWorkload(req.user));
}));

router.get('/studio/activity', requireAnyRole(studioRoles), requirePermission('logs.view_studio'), asyncHandler((_req, res) => {
  data(res, listStudioActivityLogs());
}));

router.get('/studio/events', requireAnyRole(studioRoles), requirePermission('studio.events.view_assigned'), asyncHandler((req, res) => {
  data(res, listStudioEvents(req.user));
}));

router.get('/studio/tasks', requireAnyRole(studioRoles), requirePermission('tasks.view_assigned'), asyncHandler(async (req, res) => {
  data(res, await taskPersistence(
    () => listProductionTasks(req.user, 'assigned'),
    () => listStudioTasksForEmployee(req.user)
  ));
}));

router.get('/studio/tasks/:taskId', requireAnyRole(studioRoles), requirePermission('tasks.view_assigned'), asyncHandler(async (req, res) => {
  const task = await taskPersistence(
    async () => {
      const authorizedTask = await getProductionTask(req.params.taskId, req.user);
      return getStudioAdminTask(authorizedTask.id);
    },
    async () => {
      const localTask = await getStudioAdminTask(req.params.taskId);
      assertLocalTaskAccess(localTask, req.user);
      return localTask;
    }
  );
  data(res, withSignedTaskMediaLinks(task, req.user));
}));

router.get('/studio/tasks/:taskId/messages', requireAnyRole(studioRoles), requirePermission('tasks.view_assigned'), asyncHandler(async (req, res) => {
  data(res, await taskPersistence(
    () => listTaskMessages(req.params.taskId, req.user, req.query),
    () => listLocalTaskMessages(req.params.taskId, req.user)
  ));
}));

router.post('/studio/tasks/:taskId/messages', requireAnyRole(studioRoles), requirePermission('studio.tasks.comment'), asyncHandler(async (req, res) => {
  data(res, await taskPersistence(
    () => createTaskMessage(req.params.taskId, req.body, req.user),
    () => createLocalTaskMessage(req.params.taskId, req.body, req.user)
  ), 201);
}));

router.get('/studio/event-area-categories', requireAnyRole(studioRoles), requirePermission('tasks.view_assigned'), asyncHandler((_req, res) => {
  data(res, listEventAreaCategories());
}));

router.get('/studio/tasks/:taskId/submissions', requireAnyRole(studioRoles), requirePermission('tasks.view_assigned'), asyncHandler(async (req, res) => {
  const task = await getStudioAdminTask(req.params.taskId);
  if (req.user.role === 'studio' && String(task.assignedTo || task.assigneeUserId) !== String(req.user.profileId || req.user.id)) throw Object.assign(new Error('You are not assigned to this Studio task.'), { status: 403 });
  data(res, listRows('work_submissions').data.filter((item) => String(item.taskId) === String(task.id)));
}));

router.get('/studio/tasks/:taskId/submissions/destination-preview', requireAnyRole(studioRoles), requirePermission('tasks.view_assigned'), asyncHandler(async (req, res) => {
  data(res, await previewSubmissionDestination(req.params.taskId, { ...req.query, categoryIds: String(req.query.categoryIds || '').split(',').filter(Boolean) }, req.user));
}));

router.post('/studio/tasks/:taskId/submissions', requireAnyRole(studioRoles), requirePermission('tasks.update_status'), asyncHandler(async (req, res) => {
  data(res, await createWorkSubmission(req.params.taskId, req.body, req.user), 201);
}));

router.get('/studio/submissions/:submissionId', requireAnyRole(studioRoles), requirePermission('tasks.view_assigned'), asyncHandler(async (req, res) => {
  data(res, await getWorkSubmission(req.params.submissionId, req.user));
}));

router.post('/studio/submissions/:submissionId/files/:fileId/retry', requireAnyRole(studioRoles), requirePermission('tasks.update_status'), asyncHandler(async (req, res) => {
  data(res, await retryWorkSubmissionFile(req.params.submissionId, req.params.fileId, req.body, req.user));
}));

router.patch('/studio/tasks/:id/status', requireAnyRole(studioRoles), requirePermission('tasks.update_status'), asyncHandler(async (req, res) => {
  const updated = await taskPersistence(
    () => updateProductionTask(req.params.id, { status: req.body.status || 'in_progress' }, req.user, { requireAssigned: true }),
    () => updateStudioTaskWorkflow(req.params.id, { status: req.body.status || 'in_progress' }, req.user)
  );
  const linkedRequestId = updated.sourceRequestId || updated.requestId || updated.accountManagerRequestId;
  const taskStatus = String(updated.status || '').toLowerCase();
  const requestStatus = ({ in_progress: 'in_progress', waiting_for_account_manager: 'waiting_for_information', waiting_for_information: 'waiting_for_information', ready_for_review: 'ready_for_account_manager_review' })[taskStatus];
  if (linkedRequestId && requestStatus) changeRequestStatus(req.user, linkedRequestId, requestStatus, `Linked Studio task ${updated.taskNumber || updated.id} moved to ${taskStatus.replaceAll('_', ' ')}.`);
  data(res, updated);
}));

router.patch('/studio/tasks/:taskId/checklist/:itemId', requireAnyRole(studioRoles), requirePermission('tasks.update_status'), asyncHandler(async (req, res) => {
  data(res, await taskPersistence(
    () => updateTaskChecklistItem(req.params.taskId, req.params.itemId, req.body, req.user),
    () => {
      const error = new Error('Persistent task checklists require the PostgreSQL task migration.');
      error.status = 503;
      error.code = 'TASK_CHECKLIST_DATABASE_REQUIRED';
      throw error;
    }
  ));
}));

router.post('/studio/tasks/:id/versions', requireAnyRole(studioRoles), requirePermission('tasks.update_status'), asyncHandler(async (req, res) => {
  data(res, await createStudioTaskVersion(req.params.id, req.body, req.user), 201);
}));

router.get('/studio/tickets', requireAnyRole(studioRoles), requirePermission('tasks.view_assigned'), asyncHandler((req, res) => {
  data(res, listStudioTickets(req.user));
}));

router.post('/studio/tickets', requireAnyRole(studioRoles), requirePermission('tasks.view_assigned'), asyncHandler((req, res) => {
  data(res, createStudioTicket(req.body, req.user), 201);
}));

router.patch('/studio/tickets/:id', requireAnyRole(studioRoles), requirePermission('tasks.view_assigned'), asyncHandler((req, res) => {
  data(res, updateStudioTicket(req.params.id, req.body, req.user));
}));

router.post('/studio/tickets/:id/messages', requireAnyRole(studioRoles), requirePermission('tasks.view_assigned'), asyncHandler((req, res) => {
  data(res, createStudioTicketMessage(req.params.id, req.body, req.user), 201);
}));

router.get('/studio/uploads', requireAnyRole(studioRoles), requirePermission('studio.uploads.view'), asyncHandler((req, res) => {
  data(res, listStudioUploadBatches(req.user));
}));

router.post('/studio/uploads', requireAnyRole(studioRoles), requirePermission('media.upload'), asyncHandler((req, res) => {
  data(res, createStudioUploadBatch(req.body, req.user), 201);
}));

router.post('/studio/event-uploads', requireAnyRole(studioRoles), requirePermission('media.upload'), asyncHandler(async (req, res) => {
  data(res, await createStudioEventUpload(req.body || {}, req.user), 201);
}));

router.put('/studio/event-uploads/:batchId/files/:mediaId/chunk', requireAnyRole(studioRoles), requirePermission('media.upload'), asyncHandler(async (req, res) => {
  data(res, await uploadStudioEventFileChunk(req.params.batchId, req.params.mediaId, req.body || {}, req.user));
}));

router.post('/studio/uploads/:id/retry', requireAnyRole(studioRoles), requirePermission('media.upload'), asyncHandler((req, res) => {
  const error = new Error('This batch contains local metadata only and has no uploaded file bytes to retry. Reselect files in a work submission or use the photographer upload flow.');
  error.status = 409;
  throw error;
}));

router.get('/studio/media', requireAnyRole(studioRoles), requirePermission('media.view_studio'), asyncHandler((req, res) => {
  data(res, listStudioMedia(req.user, req.query));
}));

router.get('/studio/media/:id', requireAnyRole(studioRoles), requirePermission('media.view_studio'), asyncHandler((req, res) => {
  data(res, getStudioMediaDetail(req.params.id, req.user));
}));

router.get('/studio/media/:id/preview', requireAnyRole(studioRoles), requirePermission('media.view_studio'), asyncHandler(async (req, res) => {
  const url = await getStudioMediaPreviewUrl(req.params.id, req.user);
  res.setHeader('Cache-Control', 'private, no-store');
  res.redirect(302, url);
}));

router.patch('/studio/media/:id/metadata', requireAnyRole(studioRoles), requirePermission('media.edit'), asyncHandler((req, res) => {
  data(res, updateStudioMediaMetadata(req.params.id, req.body, req.user));
}));

router.post('/studio/media/bulk-metadata', requireAnyRole(studioRoles), requirePermission('studio.metadata.bulk_edit'), asyncHandler((req, res) => {
  data(res, bulkUpdateStudioMetadata(req.body, req.user));
}));

router.post('/studio/media/:id/versions', requireAnyRole(studioRoles), requirePermission('studio.media.version_create'), asyncHandler(async (req, res) => {
  data(res, await createStudioMediaVersion(req.params.id, req.body, req.user), 201);
}));

router.get('/studio/photo-updates', requireAnyRole(studioRoles), requirePermission('studio.reviews.view'), asyncHandler((req, res) => {
  data(res, listStudioPhotoUpdates(req.user));
}));

router.post('/studio/photo-updates/:requestId/items/:itemId/versions', requireAnyRole(studioRoles), requirePermission('studio.media.version_create'), asyncHandler(async (req, res) => {
  data(res, await fulfillStudioPhotoUpdateItem(req.params.requestId, req.params.itemId, req.body || {}, req.user), 201);
}));

router.post('/studio/media/:id/archive', requireAnyRole(studioRoles), requirePermission('media.edit'), asyncHandler((req, res) => {
  data(res, archiveStudioMedia(req.params.id, req.body, req.user));
}));

router.post('/studio/media/:id/restore', requireAnyRole(studioRoles), requirePermission('media.edit'), asyncHandler((req, res) => {
  data(res, restoreStudioMedia(req.params.id, req.user));
}));

router.get('/studio/pr-packages', requireAnyRole(studioRoles), requirePermission('media.prepare_pr'), asyncHandler((req, res) => {
  data(res, listStudioPackages(req.user));
}));

router.post('/studio/pr-packages', requireAnyRole(studioRoles), requirePermission('studio.packages.create'), asyncHandler((req, res) => {
  data(res, createStudioPackage(req.body, req.user), 201);
}));

router.post('/studio/pr-packages/:id/submit-review', requireAnyRole(studioRoles), requirePermission('studio.packages.submit_review'), asyncHandler((req, res) => {
  data(res, transitionStudioPackage(req.params.id, 'ready_for_studio_review', req.user, req.body));
}));

router.post('/studio/pr-packages/:id/approve', requireAnyRole(['studio_admin']), requirePermission('studio.packages.review'), asyncHandler((req, res) => {
  data(res, transitionStudioPackage(req.params.id, 'studio_approved', req.user, req.body));
}));

router.post('/studio/pr-packages/:id/publish', requireAnyRole(['studio_admin']), requirePermission('studio.packages.publish'), asyncHandler((req, res) => {
  data(res, transitionStudioPackage(req.params.id, 'published_to_account_manager', req.user, req.body));
}));

router.get('/studio/reviews', requireAnyRole(studioRoles), requirePermission('studio.reviews.view'), asyncHandler((req, res) => {
  data(res, listStudioReviews(req.user));
}));

router.post('/studio/reviews/:id/complete', requireAnyRole(['studio_admin']), requirePermission('studio.packages.review'), asyncHandler((req, res) => {
  data(res, reviewStudioPackage(req.params.id, req.body, req.user));
}));

router.get('/studio/notes', requireAnyRole(studioRoles), requirePermission('notes.create_internal'), asyncHandler((req, res) => {
  data(res, listStudioNotes(req.user));
}));

router.post('/studio/notes', requireAnyRole(studioRoles), requirePermission('notes.create_internal'), asyncHandler((req, res) => {
  data(res, createStudioNote(req.body, req.user), 201);
}));

router.patch('/studio/notes/:id', requireAnyRole(studioRoles), requirePermission('notes.create_internal'), asyncHandler((req, res) => {
  data(res, updateStudioNote(req.params.id, req.body, req.user));
}));

router.get('/studio/notifications', requireAnyRole(studioRoles), requirePermission('studio.notifications.manage'), asyncHandler(async (req, res) => {
  data(res, await listProductionNotifications(req.user, req.query));
}));

router.post('/studio/notifications/:id/read', requireAnyRole(studioRoles), requirePermission('studio.notifications.manage'), asyncHandler(async (req, res) => {
  data(res, await markProductionNotificationRead(req.params.id, req.user));
}));

router.post('/studio/notifications/read-all', requireAnyRole(studioRoles), requirePermission('studio.notifications.manage'), asyncHandler(async (req, res) => {
  data(res, await markAllProductionNotificationsRead(req.user));
}));

router.get('/studio/archive', requireAnyRole(studioRoles), requirePermission('studio.archive.view'), asyncHandler((req, res) => {
  data(res, listStudioArchive(req.user));
}));

router.post('/studio/archive', requireAnyRole(studioRoles), requirePermission('media.edit'), asyncHandler(async (req, res) => {
  data(res, await archiveOneDriveMedia(req.body || {}, req.user), 201);
}));

router.get('/studio-admin/dashboard', requireAnyRole(['studio_admin']), requirePermission('studio.dashboard.view_all'), asyncHandler(async (req, res) => {
  data(res, await getStudioAdminDashboardData(req.user));
}));

router.get('/studio-admin/events', requireAnyRole(['studio_admin']), requirePermission('studio.events.view_all'), asyncHandler((_req, res) => {
  data(res, listStudioAdminEvents());
}));

router.post('/studio-admin/events', requireAnyRole(['studio_admin']), requirePermission('studio.tasks.assign'), asyncHandler(async (req, res) => {
  data(res, await createStudioAdminEvent(req.body, req.user), 201);
}));

router.get('/studio-admin/events/:eventId', requireAnyRole(['studio_admin']), requirePermission('studio.events.view_all'), asyncHandler((req, res) => {
  data(res, getStudioAdminEvent(req.params.eventId));
}));

router.get('/studio-admin/events/:eventId/detail', requireAnyRole(['studio_admin']), requirePermission('studio.events.view_all'), asyncHandler((req, res) => {
  data(res, getStudioAdminEventDetail(req.params.eventId, req.user));
}));

router.patch('/studio-admin/events/:eventId', requireAnyRole(['studio_admin']), requirePermission('studio.tasks.assign'), asyncHandler((req, res) => {
  data(res, updateStudioAdminEvent(req.params.eventId, req.body, req.user));
}));

router.get('/studio-admin/event-area-categories', requireAnyRole(['studio_admin']), requirePermission('studio.team.manage'), asyncHandler((_req, res) => {
  data(res, listEventAreaCategories({ includeInactive: true }));
}));

router.post('/studio-admin/event-area-categories', requireAnyRole(['studio_admin']), requirePermission('studio.team.manage'), asyncHandler((req, res) => {
  data(res, createEventAreaCategory(req.body, req.user), 201);
}));

router.patch('/studio-admin/event-area-categories/:categoryId', requireAnyRole(['studio_admin']), requirePermission('studio.team.manage'), asyncHandler((req, res) => {
  data(res, updateEventAreaCategory(req.params.categoryId, req.body));
}));

router.get('/studio-admin/navigation-summary', requireAnyRole(['studio_admin']), requirePermission('studio.dashboard.view_all'), asyncHandler((req, res) => {
  data(res, getStudioAdminNavigationSummary(req.user));
}));

router.get('/studio-admin/storage/status', requireAnyRole(['studio_admin']), asyncHandler((_req, res) => {
  data(res, getStudioStorageStatus());
}));

router.post('/studio-admin/storage/test', requireAnyRole(['studio_admin']), asyncHandler(async (_req, res) => {
  data(res, await testStudioStorageConnection());
}));

router.post('/studio-admin/storage/bootstrap-connected', requireAnyRole(['studio_admin']), asyncHandler(async (req, res) => {
  data(res, await bootstrapConnectedStudioFolders(req.user));
}));

router.post('/studio-admin/storage/reconcile', requireAnyRole(['studio_admin']), asyncHandler(async (req, res) => {
  data(res, await reconcileStudioStorage(req.body, req.user));
}));

router.get('/studio-admin/uploads', requireAnyRole(['studio_admin']), requirePermission('studio.uploads.view'), asyncHandler((req, res) => {
  data(res, listStudioUploadBatches(req.user));
}));

router.post('/studio-admin/uploads/:id/retry', requireAnyRole(['studio_admin']), requirePermission('studio.uploads.manage'), asyncHandler((req, res) => {
  const error = new Error('This batch contains local metadata only and has no uploaded file bytes to retry. Reselect files in a work submission or use the photographer upload flow.');
  error.status = 409;
  throw error;
}));

router.get('/studio-admin/team/tasks', requireAnyRole(['studio_admin']), requirePermission('tasks.view_studio_team'), asyncHandler(async (req, res) => {
  data(res, await taskPersistence(
    () => listProductionTasks(req.user, 'all'),
    () => listStudioAdminTasks()
  ));
}));

router.get('/studio-admin/tasks', requireAnyRole(['studio_admin']), requirePermission('tasks.view_studio_team'), asyncHandler(async (req, res) => {
  data(res, await taskPersistence(
    async () => ({
      tasks: await listProductionTasks(req.user, 'all'),
      employees: await listProductionStudioEmployees()
    }),
    () => ({ tasks: listStudioAdminTasks(), employees: listStudioEmployees() })
  ));
}));

router.post('/studio-admin/tasks', requireAnyRole(['studio_admin']), requirePermission('tasks.assign_studio'), asyncHandler(async (req, res) => {
  data(res, await taskPersistence(
    () => createProductionTask({
      ...req.body,
      assigneeUserId: req.body.assigneeUserId || req.body.assignedTo,
      instructions: req.body.instructions || req.body.notes,
      description: req.body.description || req.body.brief
    }, req.user),
    () => createStudioAdminTask(req.body, req.user)
  ), 201);
}));

router.get('/studio-admin/tasks/:id', requireAnyRole(['studio_admin']), requirePermission('tasks.view_studio_team'), asyncHandler(async (req, res) => {
  // Deliberately not routed through taskPersistence()/getProductionTask(): that
  // path returns the raw production DTO, which hardcodes versions/mediaFiles to
  // empty regardless of what was actually submitted. getStudioAdminTask() already
  // branches on Postgres vs. local storage internally and always merges in the
  // real studio_task_versions/studio_media_files records, so Studio Admin can
  // actually see what an employee submitted.
  const task = await getStudioAdminTask(req.params.id);
  data(res, withSignedTaskMediaLinks(task, req.user));
}));

router.patch('/studio-admin/tasks/:id', requireAnyRole(['studio_admin']), requirePermission('tasks.assign_studio'), asyncHandler(async (req, res) => {
  data(res, await taskPersistence(
    () => updateProductionTask(req.params.id, req.body, req.user),
    () => updateStudioAdminTask(req.params.id, req.body, req.user)
  ));
}));

router.delete('/studio-admin/tasks/:id', requireAnyRole(['studio_admin']), requirePermission('tasks.assign_studio'), asyncHandler(async (req, res) => {
  data(res, await taskPersistence(
    () => deleteProductionTask(req.params.id, req.user),
    () => deleteStudioAdminTask(req.params.id, req.user)
  ));
}));

router.patch('/studio-admin/tasks/:id/reassign', requireAnyRole(['studio_admin']), requirePermission('tasks.reassign_studio'), asyncHandler(async (req, res) => {
  data(res, await taskPersistence(
    () => updateProductionTask(req.params.id, {
      assignedTo: req.body.assignedTo || req.body.assigneeUserId
    }, req.user),
    () => reassignStudioAdminTask(req.params.id, req.body, req.user)
  ));
}));

router.get('/studio-admin/tasks/:taskId/messages', requireAnyRole(['studio_admin']), requirePermission('tasks.view_studio_team'), asyncHandler(async (req, res) => {
  data(res, await taskPersistence(
    () => listTaskMessages(req.params.taskId, req.user, req.query),
    () => listLocalTaskMessages(req.params.taskId, req.user)
  ));
}));

router.post('/studio-admin/tasks/:taskId/messages', requireAnyRole(['studio_admin']), requirePermission('studio.tasks.comment'), asyncHandler(async (req, res) => {
  data(res, await taskPersistence(
    () => createTaskMessage(req.params.taskId, req.body, req.user),
    () => createLocalTaskMessage(req.params.taskId, req.body, req.user)
  ), 201);
}));

router.post('/studio-admin/tasks/:id/versions', requireAnyRole(['studio_admin']), requirePermission('media.review_ready'), asyncHandler(async (req, res) => {
  data(res, await createStudioTaskVersion(req.params.id, req.body, req.user), 201);
}));

router.patch('/studio-admin/tasks/:taskId/versions/:versionId/review', requireAnyRole(['studio_admin']), requirePermission('media.review_ready'), asyncHandler(async (req, res) => {
  data(res, await reviewStudioTaskVersion(req.params.taskId, req.params.versionId, req.body, req.user));
}));

router.get('/studio-admin/media-library', requireAnyRole(['studio_admin']), requirePermission('media.view_studio'), asyncHandler((_req, res) => {
  data(res, getStudioMediaLibrary());
}));

router.get('/studio-admin/progress', requireAnyRole(['studio_admin']), requirePermission('tasks.view_studio_team'), asyncHandler((_req, res) => {
  data(res, getStudioProgressOverview());
}));

router.get('/studio-admin/team', requireAnyRole(['studio_admin']), requirePermission('tasks.view_studio_team'), asyncHandler((_req, res) => {
  data(res, getStudioTeamOverview());
}));

router.get('/studio-admin/requests', requireAnyRole(['studio_admin']), requirePermission('tasks.view_studio_team'), asyncHandler(async (req, res) => {
  data(res, await listStudioAdminRequests(req.user, req.query));
}));

router.get('/studio-admin/requests/:id', requireAnyRole(['studio_admin']), requirePermission('tasks.view_studio_team'), asyncHandler(async (req, res) => {
  data(res, await getStudioAdminRequestWorkspace(req.user, req.params.id));
}));

router.post('/studio-admin/requests/:id/tasks', requireAnyRole(['studio_admin']), requirePermission('tasks.assign_studio'), asyncHandler(async (req, res) => {
  data(res, await createStudioRequestTask(req.user, req.params.id, req.body || {}), 201);
}));

router.post('/studio-admin/requests/:id/versions', requireAnyRole(['studio_admin']), requirePermission('studio.packages.create'), asyncHandler((req, res) => {
  data(res, createStudioRequestVersion(req.user, req.params.id, req.body || {}), 201);
}));

router.post('/studio-admin/requests/:id/versions/:versionId/send', requireAnyRole(['studio_admin']), requirePermission('studio.package.publish'), asyncHandler((req, res) => {
  data(res, sendStudioRequestVersion(req.user, req.params.id, req.params.versionId, req.body || {}));
}));

router.post('/studio-admin/requests/:id/versions/:versionId/publish/retry', requireAnyRole(['studio_admin']), requirePermission('studio.package.publish'), asyncHandler(async (req, res) => {
  data(res, await retryPackagePublishDocuments(req.params.versionId, req.user));
}));

router.get('/studio-admin/tickets', requireAnyRole(['studio_admin']), requirePermission('tasks.view_studio_team'), asyncHandler((req, res) => {
  data(res, listStudioTickets(req.user));
}));

router.post('/studio-admin/tickets', requireAnyRole(['studio_admin']), requirePermission('tasks.view_studio_team'), asyncHandler((req, res) => {
  data(res, createStudioTicket(req.body, req.user), 201);
}));

router.patch('/studio-admin/tickets/:id', requireAnyRole(['studio_admin']), requirePermission('tasks.view_studio_team'), asyncHandler((req, res) => {
  data(res, updateStudioTicket(req.params.id, req.body, req.user));
}));

router.post('/studio-admin/tickets/:id/messages', requireAnyRole(['studio_admin']), requirePermission('tasks.view_studio_team'), asyncHandler((req, res) => {
  data(res, createStudioTicketMessage(req.params.id, req.body, req.user), 201);
}));

router.get('/studio-admin/announcements', requireAnyRole(['studio_admin']), requirePermission('studio.announcements.create'), asyncHandler((_req, res) => {
  data(res, listStudioAdminAnnouncements());
}));

router.post('/studio-admin/announcements', requireAnyRole(['studio_admin']), requirePermission('studio.announcements.create'), asyncHandler((req, res) => {
  data(res, createStudioAdminAnnouncement(req.body || {}, req.user), 201);
}));

router.post('/studio-admin/announcements/:id/publish', requireAnyRole(['studio_admin']), requirePermission('studio.announcements.create'), asyncHandler((req, res) => {
  data(res, publishStudioAdminAnnouncement(req.params.id, req.user));
}));

router.post('/studio-admin/announcements/:id/archive', requireAnyRole(['studio_admin']), requirePermission('studio.announcements.create'), asyncHandler((req, res) => {
  data(res, archiveStudioAdminAnnouncement(req.params.id, req.user));
}));

router.get('/studio-admin/review-ready', requireAnyRole(['studio_admin']), requirePermission('media.review_ready'), asyncHandler((req, res) => {
  data(res, getReviewReadyVersions().map((version) => withSignedVersionMediaLinks(version, req.user)));
}));

router.get('/studio-admin/activity-logs', requireAnyRole(['studio_admin']), requirePermission('logs.view_studio'), asyncHandler((_req, res) => {
  data(res, listStudioActivityLogs());
}));

router.post('/studio-admin/media/:id/review-ready', requireAnyRole(['studio_admin']), requirePermission('media.review_ready'), asyncHandler((req, res) => {
  data(res, updateMediaAsset(req.params.id, { status: 'Ready', reviewedAt: new Date().toISOString() }, req.user, { scope: 'studio' }));
}));

export default router;
