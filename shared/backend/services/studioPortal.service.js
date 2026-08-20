import crypto from 'crypto';
import { env } from '../config/env.js';
import { insertRows, listRows, updateRows } from './dataStore.service.js';
import { writeAuditLog } from './audit.service.js';
import { createNotification } from './notification.service.js';
import { findWorkflowTransitionPath } from './accountManagerWorkflow.service.js';
import {
  buildEditablePackageRevision,
  buildEditablePackageRevisionItem,
  canAccessAccountManagerPackage,
  canPerformAccountManagerPackageReview,
  packageMediaEligibility,
  verifyDriveItemBinding
} from './workflowSecurity.policy.js';
import { OneDriveStorageService } from './storage/OneDriveStorageService.js';
import { ensureFinalDeliveryFolder } from './folderStructure.service.js';

const PACKAGE_TRANSITIONS = {
  draft: ['in_preparation', 'ready_for_studio_review', 'archived', 'cancelled'],
  in_preparation: ['ready_for_studio_review', 'archived', 'cancelled'],
  ready_for_studio_review: ['changes_requested_by_studio_manager', 'studio_approved', 'cancelled'],
  changes_requested_by_studio_manager: ['in_preparation', 'cancelled'],
  studio_approved: ['published_to_account_manager', 'archived'],
  published_to_account_manager: ['viewed_by_account_manager', 'changes_requested_by_account_manager', 'approved_by_account_manager', 'republished'],
  viewed_by_account_manager: ['changes_requested_by_account_manager', 'approved_by_account_manager'],
  changes_requested_by_account_manager: ['in_preparation'],
  republished: ['viewed_by_account_manager', 'changes_requested_by_account_manager', 'approved_by_account_manager'],
  approved_by_account_manager: ['delivered'],
  delivered: ['archived'],
  archived: [],
  cancelled: []
};

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function nowIso() {
  return new Date().toISOString();
}

function isStudioManager(actor) {
  return ['super_admin', 'studio_admin'].includes(actor?.role);
}

function toArray(value) {
  return Array.isArray(value) ? value : [];
}

function userName(userId) {
  const user = listRows('users', { filters: [{ column: 'id', value: userId }], single: true }).data;
  return user?.name || user?.email || (userId ? `User ${userId}` : 'Unassigned');
}

function clientName(clientId) {
  return listRows('clients', { filters: [{ column: 'id', value: clientId }], single: true }).data?.name || 'Unknown client';
}

function eventName(eventId) {
  return listRows('events', { filters: [{ column: 'id', value: eventId }], single: true }).data?.name || 'Unknown event';
}

function actorEventIds(actor) {
  if (isStudioManager(actor)) return null;
  const assignedEvents = new Set(toArray(actor.assignedEventIds).map(String));
  for (const assignment of listRows('studio_event_assignments').data) {
    if (String(assignment.userId) === String(actor.id)) assignedEvents.add(String(assignment.eventId));
  }
  for (const task of listRows('tasks').data) {
    if (
      task.department === 'studio'
      && String(task.assigneeUserId || task.assignedTo) === String(actor.id)
      && task.eventId
    ) {
      assignedEvents.add(String(task.eventId));
    }
  }
  return assignedEvents;
}

function canAccessEvent(actor, eventId) {
  if (isStudioManager(actor)) return true;
  return actorEventIds(actor).has(String(eventId));
}

function assertEventAccess(actor, eventId) {
  if (!canAccessEvent(actor, eventId)) throw createError('You do not have permission to access this Studio event.', 403);
}

export function assertStudioEventAccess(actor, eventId) {
  assertEventAccess(actor, eventId);
}

function mediaVisibleTo(actor, media) {
  if (isStudioManager(actor)) return true;
  return String(media.assignedTo) === String(actor.id) || canAccessEvent(actor, media.eventId);
}

function packageVisibleTo(actor, prPackage) {
  if (isStudioManager(actor)) return true;
  return String(prPackage.studioOwnerId) === String(actor.id) || canAccessEvent(actor, prPackage.eventId);
}

function sanitizeName(value) {
  return String(value || '')
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, ' ')
    .slice(0, 160);
}

function storagePath({ client, event, eventDate, folder, fileName }) {
  const date = eventDate || 'undated';
  return `Clients/${sanitizeName(client)}/${sanitizeName(event)}/${date}/${folder}/${sanitizeName(fileName)}`;
}

function checksumForFile(file) {
  return file.checksum || crypto
    .createHash('sha256')
    .update(`${file.name || file.fileName || ''}:${file.size || file.fileSize || 0}:${file.lastModified || ''}`)
    .digest('hex');
}

function normalizeStatus(status) {
  return String(status || '').trim().toLowerCase().replaceAll(' ', '_').replaceAll('-', '_');
}

function enrichMedia(media) {
  const versions = listRows('studio_media_versions').data
    .filter((version) => String(version.mediaAssetId) === String(media.id))
    .sort((a, b) => Number(a.versionNumber) - Number(b.versionNumber));
  const metadata = listRows('studio_media_metadata').data
    .filter((item) => String(item.mediaAssetId) === String(media.id));
  const batch = listRows('studio_upload_batches', { filters: [{ column: 'id', value: media.uploadBatchId }], single: true }).data;

  return {
    ...media,
    clientName: media.sourceClientName || (media.clientId ? clientName(media.clientId) : 'OneDrive'),
    eventName: media.sourceEventName || (media.eventId ? eventName(media.eventId) : 'Saved media'),
    assignedEmployee: userName(media.assignedTo),
    uploadedByName: userName(media.createdBy),
    uploadBatchName: batch?.name || '',
    versions,
    metadata,
    currentVersion: versions.find((version) => String(version.id) === String(media.currentVersionId)) || versions.at(-1) || null,
    previewUrl: (media.oneDriveItemId || versions.some((version) => version.oneDriveItemId))
      ? `/api/studio/media/${encodeURIComponent(media.id)}/preview`
      : ''
  };
}

function getMediaForActor(mediaId, actor) {
  const media = listRows('studio_media_assets', { filters: [{ column: 'id', value: mediaId }], single: true }).data;
  if (!media || !mediaVisibleTo(actor, media)) throw createError('Media asset not found.', 404);
  return media;
}

function getPackageForActor(packageId, actor) {
  const prPackage = listRows('studio_pr_packages', { filters: [{ column: 'id', value: packageId }], single: true }).data;
  if (!prPackage || !packageVisibleTo(actor, prPackage)) throw createError('PR package not found.', 404);
  return prPackage;
}

function packageVersions(packageId) {
  return listRows('studio_pr_package_versions').data
    .filter((version) => String(version.packageId) === String(packageId))
    .sort((left, right) => Number(left.versionNumber) - Number(right.versionNumber));
}

function packageVersionItems(packageVersionId) {
  return listRows('studio_pr_package_items').data
    .filter((item) => String(item.packageVersionId) === String(packageVersionId))
    .sort((left, right) => Number(left.position) - Number(right.position));
}

function assertPackageVersionCanBePublished(prPackage, currentVersion) {
  if (!currentVersion || String(currentVersion.packageId) !== String(prPackage.id)) {
    throw createError('Package version was not found.', 409);
  }
  if (currentVersion.immutable) {
    throw createError('Published package versions cannot be modified or published again.', 409);
  }

  const items = packageVersionItems(currentVersion.id);
  // A Studio Request delivery (e.g. a proposal or design file) carries its own generic
  // `attachments` list rather than picked media-library items - see createStudioPackage's
  // studioRequestId branch - so it satisfies the "must contain something to deliver" rule
  // without going through the media-item pipeline.
  if (items.length === 0 && !(Array.isArray(currentVersion.attachments) && currentVersion.attachments.length)) {
    throw createError('Package must contain at least one media item.', 409);
  }

  for (const item of items) {
    const mediaVersion = listRows('studio_media_versions', {
      filters: [{ column: 'id', value: item.mediaVersionId }],
      single: true
    }).data;
    const media = mediaVersion
      ? listRows('studio_media_assets', {
          filters: [{ column: 'id', value: mediaVersion.mediaAssetId }],
          single: true
        }).data
      : null;
    const eligibility = packageMediaEligibility(prPackage, mediaVersion, media);
    if (!eligibility.eligible) {
      throw createError(`Package item ${item.id} does not reference approved media for this event.`, 409);
    }
  }

  return items;
}

function createEditablePackageRevision(prPackage, publishedVersion, actor, timestamp) {
  if (!publishedVersion?.immutable) {
    throw createError('Only an immutable published version can be revised.', 409);
  }

  const versions = packageVersions(prPackage.id);
  const nextVersionNumber = Math.max(0, ...versions.map((version) => Number(version.versionNumber) || 0)) + 1;
  const revision = insertRows('studio_pr_package_versions', buildEditablePackageRevision(publishedVersion, {
    versionNumber: nextVersionNumber,
    actorId: actor.id,
    createdById: prPackage.studioOwnerId || actor.id,
    timestamp
  })).data[0];

  for (const item of packageVersionItems(publishedVersion.id)) {
    insertRows('studio_pr_package_items', buildEditablePackageRevisionItem(item, revision.id));
  }

  return revision;
}

function audit(actor, action, entityType, entityId, detail, metadata = {}) {
  writeAuditLog({
    actorUserId: actor?.id || null,
    action,
    resource: `${entityType}/${entityId}`,
    status: 'success',
    detail,
    metadata
  });
}

function ensureStudioPortalSeed() {
  // Portal reads must be side-effect free in every normal environment. Demo
  // records are available only when a developer explicitly opts in.
  if (String(process.env.PARADIGM_ENABLE_DEMO_SEED || '').toLowerCase() !== 'true') return;
  // Configuration validation blocks this before boot. Keep this check at the
  // execution point as a second guard for embedded callers and future scripts.
  if (env.realDeployment) {
    throw new Error('PARADIGM_ENABLE_DEMO_SEED cannot run in staging or production.');
  }

  if (listRows('studio_media_assets').data.length > 0) {
    const hasPublishedPackage = listRows('studio_pr_packages').data.some((item) => (
      ['published_to_account_manager', 'viewed_by_account_manager', 'republished', 'approved_by_account_manager'].includes(item.status)
    ));
    if (!hasPublishedPackage) {
      const existingPackage = listRows('studio_pr_packages').data[0];
      const existingVersion = existingPackage
        ? listRows('studio_pr_package_versions').data.find((version) => String(version.packageId) === String(existingPackage.id))
        : null;
      if (existingPackage && existingVersion) {
        const timestamp = nowIso();
        updateRows('studio_pr_package_versions', [{ column: 'id', value: existingVersion.id }], {
          status: 'published_to_account_manager',
          immutable: true,
          approvedAt: existingVersion.approvedAt || timestamp,
          publishedAt: timestamp,
          studioMessage: existingVersion.studioMessage || 'Approved Studio package ready for Account Manager review.'
        });
        updateRows('studio_pr_packages', [{ column: 'id', value: existingPackage.id }], {
          status: 'published_to_account_manager',
          publishedAt: timestamp,
          secureToken: existingPackage.secureToken || crypto.randomBytes(24).toString('hex'),
          allowDownload: true,
          allowPreview: true,
          updatedAt: timestamp
        });
      }
    }
    return;
  }

  const timestamp = nowIso();
  const users = listRows('users').data;
  const studioEmployee = users.find((user) => user.role === 'studio') || users[0];
  const studioManager = users.find((user) => user.role === 'studio_admin') || studioEmployee;
  const accountManager = users.find((user) => user.role === 'account_manager') || users[0];
  const clients = listRows('clients').data;
  const events = listRows('events').data;
  const event = events[0];
  const client = clients.find((item) => String(item.id) === String(event?.clientId)) || clients[0];

  if (!event || !client) return;

  insertRows('studio_event_assignments', {
    eventId: event.id,
    userId: studioEmployee.id,
    role: 'editor',
    assignedBy: studioManager.id,
    assignedAt: timestamp
  });

  const batch = insertRows('studio_upload_batches', {
    eventId: event.id,
    clientId: client.id,
    name: 'Desert Ceremony raw arrival',
    uploadedBy: studioEmployee.id,
    assignedTo: studioEmployee.id,
    totalFiles: 4,
    completedFiles: 3,
    failedFiles: 1,
    duplicateFiles: 1,
    status: 'completed_with_errors',
    oneDriveSyncStatus: 'warning',
    thumbnailStatus: 'completed',
    aiProcessingStatus: 'queued',
    startedAt: '2026-07-10T08:10:00.000Z',
    completedAt: '2026-07-10T08:42:00.000Z'
  }).data[0];

  const files = [
    ['DSC_1042.jpg', 'image/jpeg', 6240, 4160, 'selected', 'approved', true],
    ['DSC_1188.jpg', 'image/jpeg', 6240, 4160, 'processing', 'pending', false],
    ['CEREMONY_RECAP.mov', 'video/quicktime', 3840, 2160, 'waiting_for_review', 'pending', true]
  ];

  for (const [fileName, mimeType, width, height, processingStatus, approvalStatus, selected] of files) {
    const media = insertRows('studio_media_assets', {
      eventId: event.id,
      clientId: client.id,
      uploadBatchId: batch.id,
      originalFileName: fileName,
      mediaType: mimeType.startsWith('video') ? 'video' : 'image',
      mimeType,
      width,
      height,
      duration: mimeType.startsWith('video') ? 74 : null,
      fileSize: mimeType.startsWith('video') ? 338_210_000 : 18_420_000,
      checksum: checksumForFile({ fileName, fileSize: width * height }),
      perceptualHash: crypto.createHash('sha1').update(fileName).digest('hex').slice(0, 16),
      captureDate: '2026-05-14T18:30:00.000Z',
      photographer: 'Nour El-Din',
      orientation: width > height ? 'landscape' : 'portrait',
      status: 'active',
      processingStatus,
      approvalStatus,
      publishingStatus: 'not_published',
      selected,
      favorite: fileName === 'DSC_1042.jpg',
      assignedTo: studioEmployee.id,
      createdBy: studioEmployee.id,
      oneDriveSyncStatus: 'synced',
      createdAt: timestamp,
      updatedAt: timestamp
    }).data[0];

    const version = insertRows('studio_media_versions', {
      mediaAssetId: media.id,
      versionNumber: 1,
      versionType: 'original',
      parentVersionId: null,
      oneDriveDriveId: 'demo-drive',
      oneDriveItemId: `demo-${media.id}`,
      oneDrivePath: storagePath({
        client: client.name,
        event: event.name,
        eventDate: event.date || event.eventDate,
        folder: '01_Raw',
        fileName
      }),
      fileName,
      fileSize: media.fileSize,
      checksum: media.checksum,
      width,
      height,
      duration: media.duration,
      changeDescription: 'Immutable raw upload',
      createdBy: studioEmployee.id,
      createdAt: timestamp,
      isCurrent: true,
      isFinal: false,
      approvalStatus,
      publishedStatus: 'not_published'
    }).data[0];

    updateRows('studio_media_assets', [{ column: 'id', value: media.id }], {
      originalVersionId: version.id,
      currentVersionId: version.id
    });

    insertRows('studio_media_metadata', [
      { mediaAssetId: media.id, fieldKey: 'caption', fieldValue: fileName === 'DSC_1042.jpg' ? 'Keynote arrival moment with sponsor branding.' : '', source: 'human', confidence: 1, confirmedBy: studioEmployee.id, confirmedAt: timestamp, createdAt: timestamp, updatedAt: timestamp },
      { mediaAssetId: media.id, fieldKey: 'usageRights', fieldValue: 'client_delivery_allowed', source: 'human', confidence: 1, confirmedBy: studioEmployee.id, confirmedAt: timestamp, createdAt: timestamp, updatedAt: timestamp },
      { mediaAssetId: media.id, fieldKey: 'aiTags', fieldValue: 'conference, stage, branding', source: 'ai_suggestion', confidence: 0.82, confirmedBy: null, confirmedAt: null, createdAt: timestamp, updatedAt: timestamp }
    ]);
  }

  const mediaVersions = listRows('studio_media_versions').data.slice(0, 2);
  const prPackage = insertRows('studio_pr_packages', {
    eventId: event.id,
    clientId: client.id,
    name: 'Desert Ceremony PR shortlist',
    accountManagerId: accountManager.id,
    studioOwnerId: studioEmployee.id,
    currentVersionId: null,
    status: 'ready_for_studio_review',
    priority: 'high',
    deadline: '2026-07-15',
    description: 'Hero selects for account manager preview.',
    internalNotes: 'Keep sponsor signage visible where possible.',
    createdBy: studioEmployee.id,
    createdAt: timestamp,
    updatedAt: timestamp
  }).data[0];

  const packageVersion = insertRows('studio_pr_package_versions', {
    packageId: prPackage.id,
    versionNumber: 1,
    status: 'ready_for_studio_review',
    description: 'First review set',
    studioMessage: 'Initial PR shortlist ready for Studio Manager review.',
    exportConfiguration: { preset: 'press_release', watermark: false },
    immutable: false,
    createdBy: studioEmployee.id,
    createdAt: timestamp,
    submittedAt: timestamp,
    approvedAt: null,
    publishedAt: null
  }).data[0];

  updateRows('studio_pr_packages', [{ column: 'id', value: prPackage.id }], { currentVersionId: packageVersion.id });

  mediaVersions.forEach((version, index) => {
    insertRows('studio_pr_package_items', {
      packageVersionId: packageVersion.id,
      mediaVersionId: version.id,
      position: index + 1,
      selectionType: index === 0 ? 'hero' : 'secondary',
      caption: index === 0 ? 'Opening ceremony hero frame.' : 'Audience engagement.',
      altText: 'Event media preview',
      deliveryNote: '',
      approvalStatus: 'pending'
    });
  });

  insertRows('studio_review_requests', {
    packageVersionId: packageVersion.id,
    packageId: prPackage.id,
    requestedBy: studioEmployee.id,
    assignedTo: studioManager.id,
    status: 'open',
    deadline: '2026-07-13',
    generalComment: 'Please check captions and hero order.',
    createdAt: timestamp,
    completedAt: null
  });

  insertRows('studio_internal_notes', {
    entityType: 'pr_package',
    entityId: prPackage.id,
    authorId: studioEmployee.id,
    content: 'Sponsor logo visibility is required on the first three images.',
    visibility: 'studio_private',
    priority: 'normal',
    pinned: true,
    resolved: false,
    createdAt: timestamp,
    updatedAt: timestamp
  });

  insertRows('notifications', [
    {
      userId: studioManager.id,
      type: 'package_submitted_for_review',
      title: 'PR package waiting for review',
      message: 'Desert Ceremony PR shortlist needs Studio Manager approval.',
      resourceType: 'pr_package',
      resourceId: prPackage.id,
      readAt: null,
      createdAt: timestamp
    },
    {
      userId: studioEmployee.id,
      type: 'upload_failed',
      title: 'One file failed during upload',
      message: 'Retry the failed Desert Ceremony upload from Upload Activity.',
      resourceType: 'upload_batch',
      resourceId: batch.id,
      readAt: null,
      createdAt: timestamp
    }
  ]);
}

function visibleTasks(actor) {
  const tasks = listRows('tasks').data.filter((task) => task.department === 'studio');
  if (isStudioManager(actor)) return tasks;
  return tasks.filter((task) => String(task.assigneeUserId || task.assignedTo) === String(actor.id));
}

function visibleMedia(actor) {
  ensureStudioPortalSeed();
  return listRows('studio_media_assets').data.filter((media) => mediaVisibleTo(actor, media));
}

function visiblePackages(actor) {
  ensureStudioPortalSeed();
  return listRows('studio_pr_packages').data.filter((item) => packageVisibleTo(actor, item));
}

export function getStudioDashboard(actor) {
  ensureStudioPortalSeed();
  const tasks = visibleTasks(actor);
  const media = visibleMedia(actor);
  const packages = visiblePackages(actor);
  const uploads = listStudioUploadBatches(actor);
  const reviews = listStudioReviews(actor);
  const notifications = listStudioNotifications(actor);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);

  return {
    scope: isStudioManager(actor) ? 'department' : 'assigned',
    summary: {
      assignedEvents: new Set(media.map((item) => item.eventId)).size,
      activeTasks: tasks.filter((task) => !['completed', 'approved', 'cancelled'].includes(task.status)).length,
      mediaWaitingForProcessing: media.filter((item) => ['processing', 'queued', 'waiting_for_review'].includes(item.processingStatus)).length,
      packagesWaitingForReview: packages.filter((item) => item.status === 'ready_for_studio_review').length,
      revisionRequests: packages.filter((item) => item.status === 'changes_requested_by_account_manager').length,
      upcomingDeadlines: tasks.filter((task) => task.dueDate || task.deadline).length,
      overdueTasks: tasks.filter((task) => {
        const deadline = task.dueDate || task.deadline;
        return deadline && new Date(deadline) < today && !['completed', 'approved', 'cancelled'].includes(task.status);
      }).length,
      completedThisMonth: tasks.filter((task) => task.completedAt && new Date(task.completedAt) >= monthStart).length,
      oneDriveSyncProblems: media.filter((item) => item.oneDriveSyncStatus && item.oneDriveSyncStatus !== 'synced').length,
      failedUploads: uploads.reduce((sum, batch) => sum + Number(batch.failedFiles || 0), 0)
    },
    activeTasks: tasks.slice(0, 8),
    recentUploads: uploads.slice(0, 6),
    packagesAwaitingReview: packages.filter((item) => item.status === 'ready_for_studio_review').slice(0, 6),
    recentFeedback: reviews.flatMap((review) => review.comments || []).slice(0, 6),
    uploadActivity: uploads.slice(0, 6),
    teamWorkload: isStudioManager(actor) ? getStudioWorkload(actor).employees : [],
    upcomingDeadlines: tasks.filter((task) => task.dueDate || task.deadline).slice(0, 8),
    recentActivity: listRows('studio_activity_logs').data.slice(0, 8),
    unreadNotifications: notifications.filter((item) => !item.readAt).length
  };
}

export function getStudioNavigationSummary(actor) {
  ensureStudioPortalSeed();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tasks = visibleTasks(actor);
  const uploads = listStudioUploadBatches(actor);
  const packages = visiblePackages(actor);
  const notifications = listStudioNotifications(actor);
  const accessibleTicketIds = new Set(
    listRows('studio_tickets').data
      .filter((ticket) => isStudioManager(actor)
        || String(ticket.createdByUserId) === String(actor.id)
        || String(ticket.assignedEmployeeId) === String(actor.id)
        || toArray(ticket.participants).map(String).includes(String(actor.id)))
      .map((ticket) => String(ticket.id))
  );
  const unreadTicketMessages = listRows('studio_ticket_messages').data.filter((message) => (
    accessibleTicketIds.has(String(message.ticketId))
      && String(message.senderUserId) !== String(actor.id)
      && !toArray(message.readBy || message.readByUserIds).map(String).includes(String(actor.id))
  )).length;
  const activeConversationIds = new Set(listRows('request_conversation_members').data.filter((member) => String(member.userId) === String(actor.id) && !member.leftAt).map((member) => String(member.conversationId)));
  const unreadRequestMessages = listRows('request_messages').data.filter((message) => activeConversationIds.has(String(message.conversationId)) && String(message.senderId || '') !== String(actor.id) && !(message.readBy || []).map(String).includes(String(actor.id))).length;
  const activeTasks = tasks.filter((task) => !['completed', 'approved', 'cancelled'].includes(task.status));

  return {
    activeTasks: activeTasks.length,
    overdueTasks: activeTasks.filter((task) => {
      const deadline = task.dueDate || task.deadline;
      return deadline && new Date(deadline) < today;
    }).length,
    reviewRequests: packages.filter((item) => ['changes_requested_by_studio_manager', 'changes_requested_by_account_manager'].includes(item.status)).length,
    unreadTicketMessages: unreadTicketMessages + unreadRequestMessages,
    failedUploads: uploads.reduce((total, batch) => total + Number(batch.failedFiles || 0), 0),
    unreadNotifications: notifications.filter((item) => !item.readAt).length
  };
}

export function getStudioWorkload(actor) {
  if (!isStudioManager(actor)) return { employees: [] };
  const users = listRows('users').data.filter((user) => user.department === 'studio' && !user.disabled);
  const tasks = visibleTasks(actor);
  return {
    employees: users.map((user) => {
      const employeeTasks = tasks.filter((task) => String(task.assigneeUserId || task.assignedTo) === String(user.id));
      return {
        id: user.id,
        name: user.name,
        role: user.role,
        activeTasks: employeeTasks.filter((task) => !['completed', 'approved', 'cancelled'].includes(task.status)).length,
        completedTasks: employeeTasks.filter((task) => ['completed', 'approved'].includes(task.status)).length,
        readyForReview: employeeTasks.filter((task) => task.status === 'ready_for_review').length,
        workloadCapacity: Math.min(100, employeeTasks.length * 18)
      };
    })
  };
}

export function listStudioEvents(actor) {
  ensureStudioPortalSeed();
  const events = listRows('events').data.filter((event) => canAccessEvent(actor, event.id));
  const media = visibleMedia(actor);
  return events.map((event) => ({
    ...event,
    clientName: clientName(event.clientId),
    assignedMediaCount: media.filter((item) => String(item.eventId) === String(event.id)).length
  }));
}

export function listStudioUploadBatches(actor) {
  ensureStudioPortalSeed();
  return listRows('studio_upload_batches').data
    .filter((batch) => canAccessEvent(actor, batch.eventId) || String(batch.assignedTo) === String(actor.id) || String(batch.uploadedBy) === String(actor.id))
    .map((batch) => {
      const oneDriveStatus = batch.oneDriveSyncStatus || '';
      const isLocalOnly = ['registered', 'not_uploaded'].includes(oneDriveStatus);

      return {
        ...batch,
        status: isLocalOnly && batch.status === 'completed' ? 'registered_locally' : batch.status,
        oneDriveSyncStatus: isLocalOnly ? 'not_uploaded' : oneDriveStatus,
        clientName: clientName(batch.clientId),
        eventName: eventName(batch.eventId),
        uploaderName: userName(batch.uploadedBy),
        assignedEmployee: userName(batch.assignedTo),
        progress: isLocalOnly ? 0 : batch.totalFiles ? Math.round((Number(batch.completedFiles || 0) / Number(batch.totalFiles)) * 100) : 0
      };
    })
    .sort((a, b) => String(b.startedAt || b.created_at).localeCompare(String(a.startedAt || a.created_at)));
}

export function createStudioUploadBatch(payload, actor) {
  const eventId = payload.eventId;
  assertEventAccess(actor, eventId);
  const event = listRows('events', { filters: [{ column: 'id', value: eventId }], single: true }).data;
  if (!event) throw createError('Event not found.', 404);

  const clientId = payload.clientId || event.clientId;
  const files = toArray(payload.files);
  const timestamp = nowIso();
  const existingChecksums = new Set(listRows('studio_media_assets').data.map((media) => media.checksum).filter(Boolean));
  let duplicateFiles = 0;

  const batch = insertRows('studio_upload_batches', {
    eventId,
    clientId,
    name: sanitizeName(payload.name || payload.batchName || 'Studio upload batch'),
    uploadedBy: actor.id,
    assignedTo: payload.assignedTo || actor.id,
    totalFiles: files.length,
    completedFiles: 0,
    failedFiles: 0,
    duplicateFiles: 0,
    status: files.length ? 'processing' : 'queued',
    oneDriveSyncStatus: 'queued',
    thumbnailStatus: 'queued',
    aiProcessingStatus: 'queued',
    embeddingStatus: 'queued',
    startedAt: timestamp,
    completedAt: null
  }).data[0];

  for (const file of files) {
    const fileName = sanitizeName(file.name || file.fileName || 'uploaded-file');
    const checksum = checksumForFile(file);
    const duplicate = existingChecksums.has(checksum);
    if (duplicate) duplicateFiles += 1;

    const media = insertRows('studio_media_assets', {
      eventId,
      clientId,
      uploadBatchId: batch.id,
      originalFileName: fileName,
      mediaType: String(file.type || file.mimeType || '').startsWith('video') ? 'video' : 'image',
      mimeType: file.type || file.mimeType || 'application/octet-stream',
      width: file.width || null,
      height: file.height || null,
      duration: file.duration || null,
      fileSize: file.size || file.fileSize || 0,
      checksum,
      perceptualHash: '',
      captureDate: payload.eventDate || event.date || null,
      photographer: payload.photographer || '',
      orientation: file.orientation || '',
      status: duplicate ? 'duplicate_review' : 'active',
      processingStatus: duplicate ? 'duplicate_detected' : 'queued',
      approvalStatus: 'pending',
      publishingStatus: 'not_published',
      selected: false,
      favorite: false,
      assignedTo: payload.assignedTo || actor.id,
      createdBy: actor.id,
      oneDriveSyncStatus: 'queued',
      createdAt: timestamp,
      updatedAt: timestamp
    }).data[0];

    const version = insertRows('studio_media_versions', {
      mediaAssetId: media.id,
      versionNumber: 1,
      versionType: 'original',
      parentVersionId: null,
      oneDriveDriveId: payload.oneDriveDriveId || '',
      oneDriveItemId: payload.oneDriveItemId || '',
      oneDrivePath: storagePath({
        client: clientName(clientId),
        event: event.name,
        eventDate: event.date || payload.eventDate,
        folder: '01_Raw',
        fileName
      }),
      fileName,
      fileSize: media.fileSize,
      checksum,
      width: media.width,
      height: media.height,
      duration: media.duration,
      changeDescription: 'Immutable raw upload registration',
      createdBy: actor.id,
      createdAt: timestamp,
      isCurrent: true,
      isFinal: false,
      approvalStatus: 'pending',
      publishedStatus: 'not_published'
    }).data[0];

    updateRows('studio_media_assets', [{ column: 'id', value: media.id }], {
      originalVersionId: version.id,
      currentVersionId: version.id
    });
  }

  const completedFiles = files.length - duplicateFiles;
  const updated = updateRows('studio_upload_batches', [{ column: 'id', value: batch.id }], {
    completedFiles,
    duplicateFiles,
    status: duplicateFiles ? 'registered_with_duplicates' : 'registered_locally',
    oneDriveSyncStatus: 'not_uploaded',
    completedAt: nowIso()
  }).data[0];

  audit(actor, 'studio.upload.create', 'studio_upload_batches', batch.id, `Registered ${files.length} file metadata records locally.`);
  return updated;
}

export function listStudioMedia(actor, query = {}) {
  ensureStudioPortalSeed();
  let media = visibleMedia(actor);
  const search = String(query.search || '').toLowerCase();

  if (query.eventId) media = media.filter((item) => String(item.eventId) === String(query.eventId));
  if (query.status) media = media.filter((item) => item.status === query.status || item.processingStatus === query.status || item.approvalStatus === query.status);
  if (query.archived === 'true') media = media.filter((item) => item.archivedAt);
  if (query.deleted === 'true') media = media.filter((item) => item.deletedAt);
  if (!query.includeArchived) media = media.filter((item) => !item.archivedAt);
  if (!query.includeDeleted) media = media.filter((item) => !item.deletedAt);
  if (search) {
    media = media.filter((item) => [
      item.originalFileName,
      item.photographer,
      clientName(item.clientId),
      eventName(item.eventId)
    ].some((value) => String(value || '').toLowerCase().includes(search)));
  }

  const total = media.length;
  const limit = Math.min(Number(query.limit || 60), 200);
  const offset = Math.max(Number(query.offset || 0), 0);

  return {
    assets: media.slice(offset, offset + limit).map(enrichMedia),
    pagination: {
      total,
      limit,
      offset,
      hasMore: offset + limit < total
    }
  };
}

export function getStudioMediaDetail(mediaId, actor) {
  return enrichMedia(getMediaForActor(mediaId, actor));
}

export async function getStudioMediaPreviewUrl(mediaId, actor, { storageService = new OneDriveStorageService() } = {}) {
  const media = enrichMedia(getMediaForActor(mediaId, actor));
  const version = media.currentVersion;
  const driveId = media.oneDriveDriveId || version?.oneDriveDriveId;
  const itemId = media.oneDriveItemId || version?.oneDriveItemId;
  if (!driveId || !itemId) throw createError('This media item does not have an uploaded OneDrive file yet.', 409);
  const url = await storageService.getPreview(driveId, itemId);
  if (!url) throw createError('A preview is not available for this media item.', 404);
  return url;
}

export function updateStudioMediaMetadata(mediaId, payload, actor) {
  const media = getMediaForActor(mediaId, actor);
  const fields = payload.fields && typeof payload.fields === 'object' ? payload.fields : {};
  const timestamp = nowIso();

  for (const [fieldKey, fieldValue] of Object.entries(fields)) {
    const current = listRows('studio_media_metadata').data
      .find((item) => String(item.mediaAssetId) === String(media.id) && item.fieldKey === fieldKey && item.source !== 'ai_suggestion');
    if (current) {
      updateRows('studio_media_metadata', [{ column: 'id', value: current.id }], {
        fieldValue,
        source: 'human',
        confidence: 1,
        confirmedBy: actor.id,
        confirmedAt: timestamp,
        updatedAt: timestamp
      });
    } else {
      insertRows('studio_media_metadata', {
        mediaAssetId: media.id,
        fieldKey,
        fieldValue,
        source: 'human',
        confidence: 1,
        confirmedBy: actor.id,
        confirmedAt: timestamp,
        createdAt: timestamp,
        updatedAt: timestamp
      });
    }
  }

  audit(actor, 'studio.metadata.update', 'studio_media_assets', media.id, 'Updated Studio media metadata.', { fields: Object.keys(fields) });
  return getStudioMediaDetail(media.id, actor);
}

export function bulkUpdateStudioMetadata(payload, actor) {
  const ids = toArray(payload.mediaIds);
  const updated = ids.map((id) => updateStudioMediaMetadata(id, { fields: payload.fields || {} }, actor));
  return { updatedCount: updated.length, assets: updated };
}

export async function createStudioMediaVersion(mediaId, payload, actor, {
  storageService = new OneDriveStorageService()
} = {}) {
  const media = getMediaForActor(mediaId, actor);
  const currentVersions = listRows('studio_media_versions').data.filter((version) => String(version.mediaAssetId) === String(media.id));
  const requestedParent = payload.parentVersionId
    ? currentVersions.find((version) => String(version.id) === String(payload.parentVersionId))
    : null;
  if (payload.parentVersionId && !requestedParent) throw createError('Parent media version not found.', 404);
  const parent = requestedParent || currentVersions.find((version) => String(version.id) === String(media.currentVersionId)) || currentVersions.at(-1);
  const eventFolders = listRows('event_storage_folders', { filters: [{ column: 'event_id', value: media.eventId }], single: true }).data;
  const driveId = String(payload.oneDriveDriveId || eventFolders?.drive_id || '').trim();
  const itemId = String(payload.oneDriveItemId || '').trim();
  const parentItemId = String(payload.oneDriveParentItemId || '').trim();
  if (!driveId || !itemId || !parentItemId) {
    throw createError('A drive ID, item ID, and parent item ID are required for a new media version.', 400);
  }
  if (eventFolders?.drive_id && String(eventFolders.drive_id) !== driveId) {
    throw createError('Media version storage does not belong to this event.', 403);
  }
  const allowedParentIds = new Set([
    eventFolders?.studio_folder_item_id,
    eventFolders?.approved_folder_item_id,
    eventFolders?.deliverables_folder_item_id,
    media.oneDriveParentItemId,
    media.parentItemId,
    parent?.oneDriveParentItemId,
    parent?.parentItemId
  ].filter(Boolean).map(String));
  if (!allowedParentIds.has(parentItemId)) {
    throw createError('Media version storage folder is not authorized for this event.', 403);
  }
  const fileName = sanitizeName(payload.fileName || media.originalFileName);
  if (!fileName) throw createError('A valid media file name is required.', 400);
  let providerItem;
  try {
    providerItem = await storageService.getItem(driveId, itemId);
  } catch (_error) {
    throw createError('The media provider item could not be verified.', 409);
  }
  const verification = verifyDriveItemBinding(providerItem, {
    driveId,
    itemId,
    parentItemId,
    name: fileName,
    size: providerItem?.size,
    sha256: payload.checksum
  });
  if (!verification.valid || providerItem?.malware) {
    throw createError('The media provider item does not match the authorized version destination.', 409);
  }
  if (payload.isFinal && !isStudioManager(actor)) {
    throw createError('Only a Studio Manager can mark a media version final.', 403);
  }
  const versionNumber = currentVersions.length + 1;
  const timestamp = nowIso();

  for (const version of currentVersions) {
    if (version.isCurrent) updateRows('studio_media_versions', [{ column: 'id', value: version.id }], { isCurrent: false });
  }

  const version = insertRows('studio_media_versions', {
    mediaAssetId: media.id,
    versionNumber,
    versionType: payload.versionType || `edit_v${versionNumber - 1}`,
    parentVersionId: parent?.id || null,
    oneDriveDriveId: driveId,
    oneDriveItemId: itemId,
    oneDriveParentItemId: parentItemId,
    oneDrivePath: storagePath({
      client: clientName(media.clientId),
      event: eventName(media.eventId),
      eventDate: payload.eventDate || media.captureDate,
      folder: payload.isFinal ? '05_Final' : '03_Edited',
      fileName
    }),
    fileName,
    fileSize: Number(providerItem.size),
    checksum: verification.remoteSha256 || payload.checksum || '',
    storageVerificationStatus: 'verified',
    storageVerifiedAt: timestamp,
    providerETag: providerItem.eTag || '',
    width: payload.width || media.width,
    height: payload.height || media.height,
    duration: payload.duration || media.duration,
    changeDescription: payload.changeDescription || 'Edited version',
    createdBy: actor.id,
    createdAt: timestamp,
    isCurrent: true,
    isFinal: Boolean(payload.isFinal),
    approvalStatus: payload.isFinal ? 'approved' : 'pending',
    publishedStatus: 'not_published'
  }).data[0];

  updateRows('studio_media_assets', [{ column: 'id', value: media.id }], {
    currentVersionId: version.id,
    approvalStatus: version.approvalStatus,
    updatedAt: timestamp,
    ...(payload.isFinal ? { finalVersionId: version.id } : {})
  });

  audit(actor, 'studio.media.version_create', 'studio_media_assets', media.id, `Created version ${version.versionNumber}.`);
  return getStudioMediaDetail(media.id, actor);
}

function studioPhotoUpdateItem(requestId, itemId, actor) {
  const request = listRows('photo_update_requests', { filters: [{ column: 'id', value: requestId }], single: true }).data;
  const item = listRows('photo_update_items', { filters: [{ column: 'id', value: itemId }], single: true }).data;
  if (!request || !item || String(item.photoUpdateRequestId) !== String(request.id)) {
    throw createError('Photo update item not found.', 404);
  }
  const originalVersion = listRows('studio_media_versions', { filters: [{ column: 'id', value: item.mediaVersionId }], single: true }).data;
  if (!originalVersion) throw createError('Photo update source version not found.', 404);
  const media = getMediaForActor(originalVersion.mediaAssetId, actor);
  if (String(media.eventId) !== String(request.eventId)) throw createError('Photo update item not found.', 404);
  return { request, item, originalVersion, media };
}

function transitionStudioPhotoUpdate(request, targetStatus) {
  const path = findWorkflowTransitionPath('photo_update', normalizeStatus(request.status || 'submitted'), targetStatus);
  if (!path) throw createError(`Photo update cannot move from ${request.status} to ${targetStatus}.`, 409);
  let current = request;
  for (const status of path) {
    current = updateRows('photo_update_requests', [{ column: 'id', value: request.id }], { status, updatedAt: nowIso() }).data[0];
  }
  return current;
}

function studioPhotoUpdateDto(request, actor) {
  const items = listRows('photo_update_items').data
    .filter((item) => String(item.photoUpdateRequestId) === String(request.id))
    .flatMap((item) => {
      const version = listRows('studio_media_versions', { filters: [{ column: 'id', value: item.mediaVersionId }], single: true }).data;
      if (!version) return [];
      const media = listRows('studio_media_assets', { filters: [{ column: 'id', value: version.mediaAssetId }], single: true }).data;
      if (!media || !mediaVisibleTo(actor, media)) return [];
      return [{
        id: item.id,
        mediaVersionId: item.mediaVersionId,
        replacementVersionId: item.replacementVersionId || null,
        fileName: version.fileName || media.originalFileName || 'Media item',
        reason: item.reason || '',
        annotationJson: item.annotationJson || null,
        status: item.status || 'open',
        mediaAssetId: media.id
      }];
    });
  return {
    id: request.id,
    requestNumber: request.requestNumber || `PUR-${request.id}`,
    eventId: request.eventId,
    eventName: eventName(request.eventId),
    reason: request.reason || '',
    instructions: request.instructions || '',
    priority: request.priority || 'normal',
    deadline: request.deadline || '',
    status: normalizeStatus(request.status),
    items,
    createdAt: request.createdAt || request.created_at,
    updatedAt: request.updatedAt || request.updated_at || null
  };
}

export function listStudioPhotoUpdates(actor) {
  return listRows('photo_update_requests').data
    .filter((request) => !['draft', 'cancelled', 'archived'].includes(normalizeStatus(request.status)))
    .map((request) => studioPhotoUpdateDto(request, actor))
    .filter((request) => request.items.length > 0)
    .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
}

export async function fulfillStudioPhotoUpdateItem(requestId, itemId, payload = {}, actor, options = {}) {
  const { request, item, originalVersion, media } = studioPhotoUpdateItem(requestId, itemId, actor);
  const currentStatus = normalizeStatus(request.status || 'submitted');
  if (!['submitted', 'accepted', 'in_progress', 'changes_requested'].includes(currentStatus)) {
    throw createError(`Photo update cannot be fulfilled from ${currentStatus}.`, 409);
  }
  const fileName = sanitizeName(payload.fileName || media.originalFileName);
  if (!fileName) throw createError('Replacement file name is required.', 400);
  const detail = await createStudioMediaVersion(media.id, {
    ...payload,
    fileName,
    parentVersionId: item.replacementVersionId || originalVersion.id,
    versionType: 'photo_update',
    changeDescription: payload.changeDescription || request.instructions || item.reason || 'Photo update replacement',
    isFinal: false
  }, actor, options);
  const replacementVersion = detail.currentVersion;
  if (!replacementVersion || String(replacementVersion.id) === String(originalVersion.id)) {
    throw createError('Replacement media version was not created.', 409);
  }
  const timestamp = nowIso();
  updateRows('photo_update_items', [{ column: 'id', value: item.id }], {
    replacementVersionId: replacementVersion.id,
    status: 'ready_for_review',
    updatedAt: timestamp
  });
  const remaining = listRows('photo_update_items').data.filter((candidate) => (
    String(candidate.photoUpdateRequestId) === String(request.id)
    && String(candidate.id) !== String(item.id)
    && !candidate.replacementVersionId
  ));
  const updatedRequest = transitionStudioPhotoUpdate(request, remaining.length ? 'in_progress' : 'ready_for_review');
  audit(actor, 'studio.photo_update.version_create', 'photo_update_requests', request.id, 'Created a replacement media version for photo-update review.', {
    photoUpdateItemId: item.id,
    sourceVersionId: originalVersion.id,
    replacementVersionId: replacementVersion.id
  });
  if (!remaining.length) {
    createNotification({
      userId: request.createdBy ?? request.requestedByUserId,
      type: 'PHOTO_UPDATE_READY_FOR_REVIEW',
      translationKey: 'notifications.photoUpdateReadyForReview',
      translationParamsJson: { requestNumber: request.requestNumber || `PUR-${request.id}` },
      resourceType: 'photo_update',
      resourceId: request.id,
      priority: request.priority === 'urgent' ? 'URGENT' : 'IMPORTANT',
      eventKey: `photo-update-ready:${request.id}:${replacementVersion.id}`
    });
  }
  return studioPhotoUpdateDto(updatedRequest, actor);
}

export function archiveStudioMedia(mediaId, payload, actor) {
  const media = getMediaForActor(mediaId, actor);
  const updated = updateRows('studio_media_assets', [{ column: 'id', value: media.id }], {
    archivedAt: nowIso(),
    archivedBy: actor.id,
    archiveReason: payload.reason || '',
    favorite: true
  }).data[0];
  audit(actor, 'studio.media.archive', 'studio_media_assets', media.id, 'Archived media asset.');
  return enrichMedia(updated);
}

export async function archiveOneDriveMedia(payload, actor, { storageService = new OneDriveStorageService() } = {}) {
  const driveId = String(payload.driveId || '').trim();
  const itemId = String(payload.itemId || payload.id || '').trim();
  if (!driveId || !itemId) throw createError('OneDrive drive and item IDs are required.');

  const directMatches = listRows('studio_media_assets').data.filter((item) => (
    item.oneDriveDriveId === driveId && item.oneDriveItemId === itemId
  ));
  const versionMatches = listRows('studio_media_versions').data
    .filter((version) => version.oneDriveDriveId === driveId && version.oneDriveItemId === itemId)
    .map((version) => listRows('studio_media_assets', { filters: [{ column: 'id', value: version.mediaAssetId }], single: true }).data)
    .filter(Boolean);
  const existing = [...directMatches, ...versionMatches].find((item) => mediaVisibleTo(actor, item));
  if (existing) {
    return archiveStudioMedia(existing.id, { reason: payload.reason || 'Saved from the OneDrive Media Library' }, actor);
  }

  const verified = await storageService.getItem(driveId, itemId);
  if (!verified?.id || verified.folder) throw createError('Only verified OneDrive files can be saved to Archive.');
  const timestamp = nowIso();
  const mimeType = verified.file?.mimeType || payload.mimeType || 'application/octet-stream';
  const media = insertRows('studio_media_assets', {
    eventId: null,
    clientId: null,
    originalFileName: verified.name || payload.name || 'OneDrive media',
    generatedFileName: verified.name || payload.name || 'OneDrive media',
    mediaType: String(mimeType).startsWith('video/') ? 'video' : 'image',
    mimeType,
    fileSize: Number(verified.size || payload.size || 0),
    categoryName: String(payload.category || '').trim(),
    sourceEventName: String(payload.event || '').trim(),
    sourceLocation: String(payload.location || '').trim(),
    sourceWebUrl: verified.webUrl || payload.webUrl || '',
    status: 'active',
    processingStatus: 'available',
    approvalStatus: 'pending',
    publishingStatus: 'not_published',
    selected: false,
    favorite: true,
    assignedTo: actor.id,
    createdBy: actor.id,
    oneDriveDriveId: driveId,
    oneDriveItemId: itemId,
    oneDriveParentItemId: verified.parentReference?.id || '',
    oneDrivePath: String(payload.folderPath || '').trim(),
    oneDriveSyncStatus: 'synced',
    uploadStatus: 'completed',
    archivedAt: timestamp,
    archivedBy: actor.id,
    archiveReason: payload.reason || 'Saved from the OneDrive Media Library',
    createdAt: timestamp,
    updatedAt: timestamp
  }).data[0];
  const version = insertRows('studio_media_versions', {
    mediaAssetId: media.id,
    versionNumber: 1,
    versionType: 'original',
    parentVersionId: null,
    oneDriveDriveId: driveId,
    oneDriveItemId: itemId,
    oneDriveParentItemId: verified.parentReference?.id || '',
    oneDrivePath: String(payload.folderPath || '').trim(),
    fileName: verified.name || payload.name || 'OneDrive media',
    fileSize: Number(verified.size || payload.size || 0),
    changeDescription: 'Saved to employee Archive from OneDrive Media Library',
    createdBy: actor.id,
    createdAt: timestamp,
    isCurrent: true,
    isFinal: false,
    approvalStatus: 'pending',
    publishedStatus: 'not_published'
  }).data[0];
  const updated = updateRows('studio_media_assets', [{ column: 'id', value: media.id }], {
    originalVersionId: version.id,
    currentVersionId: version.id,
    updatedAt: timestamp
  }).data[0];
  audit(actor, 'studio.media.archive_onedrive', 'studio_media_assets', media.id, 'Saved OneDrive media to employee Archive.', { driveId, itemId });
  return enrichMedia(updated);
}

export function trashStudioMedia(mediaId, payload, actor) {
  const media = getMediaForActor(mediaId, actor);
  const updated = updateRows('studio_media_assets', [{ column: 'id', value: media.id }], {
    deletedAt: nowIso(),
    deletedBy: actor.id,
    deletionReason: payload.reason || ''
  }).data[0];
  audit(actor, 'studio.media.trash', 'studio_media_assets', media.id, 'Moved media asset to trash.');
  return enrichMedia(updated);
}

export function restoreStudioMedia(mediaId, actor) {
  const media = getMediaForActor(mediaId, actor);
  const updated = updateRows('studio_media_assets', [{ column: 'id', value: media.id }], {
    archivedAt: null,
    archivedBy: null,
    archiveReason: '',
    deletedAt: null,
    deletedBy: null,
    deletionReason: '',
    favorite: false
  }).data[0];
  audit(actor, 'studio.media.restore', 'studio_media_assets', media.id, 'Restored media asset.');
  return enrichMedia(updated);
}

function packageDetails(prPackage, actor) {
  const versions = listRows('studio_pr_package_versions').data
    .filter((version) => String(version.packageId) === String(prPackage.id))
    .sort((a, b) => Number(a.versionNumber) - Number(b.versionNumber));
  const currentVersion = versions.find((version) => String(version.id) === String(prPackage.currentVersionId)) || versions.at(-1) || null;
  const items = currentVersion
    ? listRows('studio_pr_package_items').data
      .filter((item) => String(item.packageVersionId) === String(currentVersion.id))
      .sort((a, b) => Number(a.position) - Number(b.position))
    : [];

  return {
    ...prPackage,
    clientName: clientName(prPackage.clientId),
    eventName: eventName(prPackage.eventId),
    accountManagerName: userName(prPackage.accountManagerId),
    studioOwnerName: userName(prPackage.studioOwnerId),
    versions,
    currentVersion,
    items,
    reviews: listStudioReviews(actor).filter((review) => String(review.packageId) === String(prPackage.id))
  };
}

export function listStudioPackages(actor) {
  ensureStudioPortalSeed();
  return visiblePackages(actor)
    .map((item) => packageDetails(item, actor))
    .sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));
}

export function createStudioPackage(payload, actor) {
  assertEventAccess(actor, payload.eventId);
  const timestamp = nowIso();
  const prPackage = insertRows('studio_pr_packages', {
    eventId: payload.eventId,
    clientId: payload.clientId || listRows('events', { filters: [{ column: 'id', value: payload.eventId }], single: true }).data?.clientId,
    name: sanitizeName(payload.name || 'Untitled PR package'),
    accountManagerId: payload.accountManagerId || null,
    studioOwnerId: payload.studioOwnerId || actor.id,
    studioRequestId: payload.studioRequestId || null,
    currentVersionId: null,
    status: 'draft',
    priority: payload.priority || 'normal',
    deadline: payload.deadline || '',
    description: payload.description || '',
    internalNotes: payload.internalNotes || '',
    createdBy: actor.id,
    createdAt: timestamp,
    updatedAt: timestamp
  }).data[0];

  const version = insertRows('studio_pr_package_versions', {
    packageId: prPackage.id,
    versionNumber: 1,
    status: 'draft',
    description: payload.description || '',
    studioMessage: '',
    exportConfiguration: payload.exportConfiguration || { preset: 'press_release', watermark: false },
    attachments: toArray(payload.attachments),
    immutable: false,
    createdBy: actor.id,
    createdAt: timestamp,
    submittedAt: null,
    approvedAt: null,
    publishedAt: null
  }).data[0];

  for (const [index, mediaVersionId] of toArray(payload.mediaVersionIds).entries()) {
    insertRows('studio_pr_package_items', {
      packageVersionId: version.id,
      mediaVersionId,
      position: index + 1,
      selectionType: index === 0 ? 'hero' : 'secondary',
      caption: '',
      altText: '',
      deliveryNote: '',
      approvalStatus: 'pending'
    });
  }

  updateRows('studio_pr_packages', [{ column: 'id', value: prPackage.id }], { currentVersionId: version.id });
  audit(actor, 'studio.package.create', 'studio_pr_packages', prPackage.id, 'Created PR package.');
  return packageDetails({ ...prPackage, currentVersionId: version.id }, actor);
}

export function transitionStudioPackage(packageId, nextStatus, actor, payload = {}) {
  const prPackage = getPackageForActor(packageId, actor);
  const normalizedStatus = normalizeStatus(nextStatus);
  const allowed = PACKAGE_TRANSITIONS[prPackage.status] || [];
  if (!allowed.includes(normalizedStatus) && prPackage.status !== normalizedStatus) {
    throw createError(`Cannot move package from ${prPackage.status} to ${normalizedStatus}.`, 409);
  }

  if (['studio_approved', 'published_to_account_manager'].includes(normalizedStatus) && !isStudioManager(actor)) {
    throw createError('Only Studio Managers can approve or publish packages.', 403);
  }

  const timestamp = nowIso();
  const currentVersion = listRows('studio_pr_package_versions', { filters: [{ column: 'id', value: prPackage.currentVersionId }], single: true }).data;
  if (!currentVersion || String(currentVersion.packageId) !== String(prPackage.id)) {
    throw createError('Package version was not found.', 409);
  }
  const packagePatch = { status: normalizedStatus, updatedAt: timestamp };
  const versionPatch = { status: normalizedStatus };

  if (normalizedStatus === 'ready_for_studio_review') {
    if (currentVersion.immutable) throw createError('Published package versions cannot be submitted for review.', 409);
    versionPatch.submittedAt = timestamp;
    insertRows('studio_review_requests', {
      packageVersionId: currentVersion.id,
      packageId: prPackage.id,
      requestedBy: actor.id,
      assignedTo: payload.assignedTo || null,
      status: 'open',
      deadline: payload.deadline || prPackage.deadline || '',
      generalComment: payload.comment || '',
      createdAt: timestamp,
      completedAt: null
    });
  }

  if (normalizedStatus === 'studio_approved') {
    if (currentVersion.immutable) throw createError('Published package versions cannot be approved again.', 409);
    versionPatch.approvedAt = timestamp;
  }

  if (normalizedStatus === 'published_to_account_manager') {
    if (prPackage.status !== 'studio_approved') throw createError('Package must be Studio approved before publishing.', 409);
    if (!prPackage.accountManagerId) throw createError('Select an Account Manager before publishing.', 409);
    assertPackageVersionCanBePublished(prPackage, currentVersion);
    const isRevision = packageVersions(prPackage.id).some((version) => (
      String(version.id) !== String(currentVersion.id)
      && version.immutable
      && version.publishedAt
    ));
    const publishedStatus = isRevision ? 'republished' : 'published_to_account_manager';
    versionPatch.status = publishedStatus;
    versionPatch.publishedAt = timestamp;
    versionPatch.immutable = true;
    if (payload.studioMessage !== undefined) versionPatch.studioMessage = String(payload.studioMessage || '').trim();
    packagePatch.status = publishedStatus;
    packagePatch.secureToken = crypto.randomBytes(24).toString('hex');
    packagePatch.publishedBy = actor.id;
    packagePatch.publishedAt = timestamp;
    packagePatch.firstViewedAt = null;
    packagePatch.lastViewedAt = null;
    packagePatch.approvedAt = null;
    packagePatch.changesRequestedAt = null;
  }

  if (!currentVersion.immutable) {
    updateRows('studio_pr_package_versions', [{ column: 'id', value: currentVersion.id }], versionPatch);
  }
  const updated = updateRows('studio_pr_packages', [{ column: 'id', value: prPackage.id }], packagePatch).data[0];
  audit(actor, 'studio.package.transition', 'studio_pr_packages', prPackage.id, `Moved package to ${normalizedStatus}.`);
  if (normalizedStatus === 'published_to_account_manager') {
    const isRevision = packagePatch.status === 'republished';
    createNotification({
      userId: prPackage.accountManagerId,
      type: isRevision ? 'PACKAGE_REVISION_READY' : 'PACKAGE_PUBLISHED',
      translationKey: isRevision ? 'notifications.packageRevisionReady' : 'notifications.packagePublished',
      translationParamsJson: {
        packageName: prPackage.name,
        versionNumber: currentVersion.versionNumber,
        eventName: eventName(prPackage.eventId)
      },
      resourceType: 'package',
      resourceId: prPackage.id,
      priority: 'IMPORTANT',
      eventKey: `package-published:${prPackage.id}:version:${currentVersion.id}`
    });
  }
  return packageDetails(updated, actor);
}

// Deliberately bypasses packageVisibleTo/visiblePackages(actor) - the caller has already
// authorized the actor against the *request* (assertStudioRequestParticipant for the AM
// route, the studio_admin role gate for the Studio Admin route), and that event-based
// visibility check doesn't recognize an Account Manager's assignment to their own request.
export function listStudioPackagesForRequest(requestId) {
  if (!requestId) return [];
  return listRows('studio_pr_packages').data
    .filter((item) => String(item.studioRequestId || '') === String(requestId))
    .map((item) => {
      const versions = listRows('studio_pr_package_versions').data
        .filter((version) => String(version.packageId) === String(item.id))
        .sort((a, b) => Number(a.versionNumber) - Number(b.versionNumber));
      const currentVersion = versions.find((version) => String(version.id) === String(item.currentVersionId)) || versions.at(-1) || null;
      return { ...item, versions, currentVersion };
    })
    .sort((a, b) => Number(a.createdAt ? Date.parse(a.createdAt) : 0) - Number(b.createdAt ? Date.parse(b.createdAt) : 0));
}

// Studio Admin's single "Send Version to Account Manager" action condenses the
// package pipeline's three internal review gates (studio review -> studio approval ->
// publish) into one call, since a request-scoped delivery is always reviewed and sent
// by the same Studio Admin in one sitting rather than routed through a separate reviewer.
export function sendStudioPackageToAccountManager(packageId, actor, payload = {}) {
  transitionStudioPackage(packageId, 'ready_for_studio_review', actor, payload);
  transitionStudioPackage(packageId, 'studio_approved', actor, payload);
  return transitionStudioPackage(packageId, 'published_to_account_manager', actor, payload);
}

export function listStudioReviews(actor) {
  ensureStudioPortalSeed();
  const packages = visiblePackages(actor);
  const packageIds = new Set(packages.map((item) => String(item.id)));
  return listRows('studio_review_requests').data
    .filter((review) => packageIds.has(String(review.packageId)))
    .map((review) => ({
      ...review,
      packageName: packages.find((item) => String(item.id) === String(review.packageId))?.name || 'PR package',
      requestedByName: userName(review.requestedBy),
      assignedToName: userName(review.assignedTo),
      comments: listRows('studio_review_comments').data
        .filter((comment) => String(comment.reviewRequestId) === String(review.id))
        .map((comment) => ({ ...comment, authorName: userName(comment.authorId) }))
    }))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export function reviewStudioPackage(reviewId, payload, actor) {
  if (!isStudioManager(actor)) throw createError('Only Studio Managers can complete Studio reviews.', 403);
  const review = listRows('studio_review_requests', { filters: [{ column: 'id', value: reviewId }], single: true }).data;
  if (!review) throw createError('Review request not found.', 404);
  const action = payload.action || 'request_changes';
  const nextPackageStatus = action === 'approve' ? 'studio_approved' : 'changes_requested_by_studio_manager';
  updateRows('studio_review_requests', [{ column: 'id', value: review.id }], {
    status: action === 'approve' ? 'approved' : 'changes_requested',
    completedAt: nowIso()
  });
  if (payload.comment) {
    insertRows('studio_review_comments', {
      reviewRequestId: review.id,
      mediaAssetId: payload.mediaAssetId || null,
      authorId: actor.id,
      comment: payload.comment,
      status: 'open',
      createdAt: nowIso(),
      resolvedAt: null
    });
  }
  return transitionStudioPackage(review.packageId, nextPackageStatus, actor, payload);
}

export function listStudioNotes(actor) {
  ensureStudioPortalSeed();
  return listRows('studio_internal_notes').data
    .filter((note) => {
      if (isStudioManager(actor)) return true;
      return note.visibility !== 'studio_manager_only';
    })
    .map((note) => ({ ...note, authorName: userName(note.authorId) }))
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || String(b.createdAt).localeCompare(String(a.createdAt)));
}

export function createStudioNote(payload, actor) {
  const note = insertRows('studio_internal_notes', {
    entityType: payload.entityType || 'event',
    entityId: payload.entityId || '',
    authorId: actor.id,
    content: String(payload.content || '').trim(),
    visibility: payload.visibility || 'studio_private',
    priority: payload.priority || 'normal',
    pinned: Boolean(payload.pinned),
    resolved: false,
    createdAt: nowIso(),
    updatedAt: nowIso()
  }).data[0];
  audit(actor, 'studio.note.create', 'studio_internal_notes', note.id, 'Created internal Studio note.');
  return note;
}

export function updateStudioNote(noteId, payload, actor) {
  const note = listRows('studio_internal_notes', { filters: [{ column: 'id', value: noteId }], single: true }).data;
  if (!note) throw createError('Note not found.', 404);
  if (!isStudioManager(actor) && String(note.authorId) !== String(actor.id)) throw createError('You cannot edit this note.', 403);
  return updateRows('studio_internal_notes', [{ column: 'id', value: note.id }], {
    content: payload.content ?? note.content,
    visibility: payload.visibility ?? note.visibility,
    priority: payload.priority ?? note.priority,
    pinned: payload.pinned ?? note.pinned,
    resolved: payload.resolved ?? note.resolved,
    updatedAt: nowIso()
  }).data[0];
}

export function listStudioNotifications(actor) {
  ensureStudioPortalSeed();
  return listRows('notifications').data
    .filter((notification) => String(notification.userId) === String(actor.id))
    .sort((a, b) => String(b.createdAt || b.created_at).localeCompare(String(a.createdAt || a.created_at)));
}

export function markStudioNotificationRead(notificationId, actor) {
  const notification = listRows('notifications', { filters: [{ column: 'id', value: notificationId }], single: true }).data;
  if (!notification || String(notification.userId) !== String(actor.id)) throw createError('Notification not found.', 404);
  return updateRows('notifications', [{ column: 'id', value: notification.id }], { readAt: nowIso() }).data[0];
}

export function markAllStudioNotificationsRead(actor) {
  const notifications = listStudioNotifications(actor).filter((notification) => !notification.readAt);
  for (const notification of notifications) {
    updateRows('notifications', [{ column: 'id', value: notification.id }], { readAt: nowIso() });
  }
  return { updatedCount: notifications.length };
}

function announcementAudienceIncludes(announcement, actor) {
  const audienceType = String(announcement.audienceType || 'all_employees');
  if (audienceType === 'selected_users') {
    return (announcement.audienceUserIds || []).map(String).includes(String(actor.id));
  }
  if (audienceType === 'department') {
    return String(announcement.department || '') === String(actor.department || '');
  }
  return true;
}

// Announcement notifications route through createNotification with a non-UUID
// resourceId (dataStore announcement ids like "studio-announcement-1"), which the
// Postgres notifications table rejects (entity_id is a uuid column) -- that write
// fails silently today, so it cannot be used to track read state. This dedicated
// collection is the reliable read-tracking primitive instead.
export function listStudioAnnouncementsForEmployee(actor) {
  const reads = listRows('studio_announcement_reads').data
    .filter((item) => String(item.userId) === String(actor.id));
  const readAtByAnnouncement = new Map(reads.map((item) => [String(item.announcementId), item.readAt]));

  return listRows('studio_announcements').data
    .filter((announcement) => announcement.status === 'published' && announcementAudienceIncludes(announcement, actor))
    .map((announcement) => ({
      id: announcement.id,
      title: announcement.title,
      message: announcement.message || announcement.content,
      priority: announcement.priority || 'normal',
      publishedAt: announcement.publishedAt,
      isRead: readAtByAnnouncement.has(String(announcement.id)),
      readAt: readAtByAnnouncement.get(String(announcement.id)) || null
    }))
    .sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));
}

export function markStudioAnnouncementRead(announcementId, actor) {
  const announcement = listRows('studio_announcements', { filters: [{ column: 'id', value: announcementId }], single: true }).data;
  if (!announcement) throw createError('Announcement not found.', 404);

  const existing = listRows('studio_announcement_reads', {
    filters: [{ column: 'announcementId', value: announcementId }, { column: 'userId', value: actor.id }],
    single: true
  }).data;
  if (existing) return existing;

  return insertRows('studio_announcement_reads', {
    announcementId,
    userId: actor.id,
    readAt: nowIso()
  }).data[0];
}

export function listStudioArchive(actor) {
  return listStudioMedia(actor, { includeArchived: true }).assets.filter((media) => media.archivedAt);
}

export function listStudioTrash(actor) {
  return listStudioMedia(actor, { includeDeleted: true }).assets.filter((media) => media.deletedAt);
}

function accountManagerCanAccessPackage(actor, prPackage) {
  return canAccessAccountManagerPackage(actor, prPackage);
}

function accountManagerMediaAccessPath(mediaVersionId, action) {
  return `/api/account-manager/media/${encodeURIComponent(`published:${mediaVersionId}`)}/${action}`;
}

function accountManagerPackageExpired(prPackage) {
  const expiresAt = Date.parse(prPackage?.expiresAt || '');
  return Number.isFinite(expiresAt) && expiresAt <= Date.now();
}

function assertAccountManagerPackageNotExpired(prPackage) {
  if (!accountManagerPackageExpired(prPackage)) return;
  const error = createError('This published package has expired.', 410);
  error.code = 'PACKAGE_EXPIRED';
  throw error;
}

function accountManagerPackageDetails(prPackage) {
  const packageExpired = accountManagerPackageExpired(prPackage);
  const allowPreview = !packageExpired && prPackage.allowPreview !== false;
  const allowDownload = !packageExpired && prPackage.allowDownload === true;
  const versions = listRows('studio_pr_package_versions').data
    .filter((version) => String(version.packageId) === String(prPackage.id) && version.immutable)
    .sort((a, b) => Number(a.versionNumber) - Number(b.versionNumber));
  const currentVersion = versions.find((version) => String(version.id) === String(prPackage.currentVersionId)) || versions.at(-1) || null;
  const items = currentVersion
    ? listRows('studio_pr_package_items').data
      .filter((item) => String(item.packageVersionId) === String(currentVersion.id))
      .sort((a, b) => Number(a.position) - Number(b.position))
      .map((item) => {
        const version = listRows('studio_media_versions', { filters: [{ column: 'id', value: item.mediaVersionId }], single: true }).data;
        const media = version ? listRows('studio_media_assets', { filters: [{ column: 'id', value: version.mediaAssetId }], single: true }).data : null;
        return {
          id: item.id,
          mediaVersionId: version?.id || item.mediaVersionId,
          publicMediaId: version ? `published:${version.id}` : null,
          position: item.position,
          selectionType: item.selectionType,
          caption: item.caption,
          altText: item.altText,
          deliveryNote: item.deliveryNote,
          approvalStatus: item.approvalStatus,
          fileName: version?.fileName || media?.originalFileName || 'Media item',
          mediaType: media?.mediaType || 'image',
          approvalState: version?.approvalStatus || 'approved',
          allowPreview,
          allowDownload,
          previewUrl: version && allowPreview ? accountManagerMediaAccessPath(version.id, 'preview') : null,
          downloadUrl: version && allowDownload ? accountManagerMediaAccessPath(version.id, 'download') : null
        };
      })
    : [];

  return {
    id: prPackage.id,
    packageNumber: prPackage.packageNumber || prPackage.number || `PKG-${prPackage.id}`,
    name: prPackage.name,
    clientName: clientName(prPackage.clientId),
    eventName: eventName(prPackage.eventId),
    version: currentVersion?.versionNumber || null,
    status: packageExpired ? 'expired' : prPackage.status,
    publishedAt: prPackage.publishedAt || currentVersion?.publishedAt || null,
    studioMessage: currentVersion?.studioMessage || '',
    allowDownload,
    allowPreview,
    individualReviewEnabled: prPackage.individualReviewEnabled === true,
    expiresAt: prPackage.expiresAt || null,
    firstViewedAt: prPackage.firstViewedAt || null,
    lastViewedAt: prPackage.lastViewedAt || null,
    items,
    versions: versions.map((version) => ({
      id: version.id,
      versionNumber: version.versionNumber,
      status: version.status,
      publishedAt: version.publishedAt,
      description: version.description
    }))
  };
}

export function listAccountManagerStudioPackages(actor) {
  ensureStudioPortalSeed();
  return listRows('studio_pr_packages').data
    .filter((prPackage) => (
      accountManagerCanAccessPackage(actor, prPackage)
      && ['published_to_account_manager', 'viewed_by_account_manager', 'changes_requested_by_account_manager', 'republished', 'approved_by_account_manager', 'delivered'].includes(prPackage.status)
    ))
    .map(accountManagerPackageDetails)
    .sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));
}

export function getAccountManagerStudioPackage(packageId, actor) {
  const prPackage = listRows('studio_pr_packages', { filters: [{ column: 'id', value: packageId }], single: true }).data;
  if (!prPackage || !accountManagerCanAccessPackage(actor, prPackage)) throw createError('Package not found.', 404);
  if (!['published_to_account_manager', 'viewed_by_account_manager', 'changes_requested_by_account_manager', 'republished', 'approved_by_account_manager', 'delivered'].includes(prPackage.status)) {
    throw createError('Package not found.', 404);
  }
  return accountManagerPackageDetails(prPackage);
}

export function recordAccountManagerPackageView(packageId, actor) {
  const prPackage = listRows('studio_pr_packages', { filters: [{ column: 'id', value: packageId }], single: true }).data;
  if (!prPackage || !accountManagerCanAccessPackage(actor, prPackage)) throw createError('Package not found.', 404);
  if (!['published_to_account_manager', 'viewed_by_account_manager', 'changes_requested_by_account_manager', 'republished', 'approved_by_account_manager', 'delivered'].includes(prPackage.status)) {
    throw createError('Package not found.', 404);
  }
  const timestamp = nowIso();
  const firstView = !prPackage.firstViewedAt;
  const updated = updateRows('studio_pr_packages', [{ column: 'id', value: prPackage.id }], {
    status: firstView && (prPackage.status === 'published_to_account_manager' || prPackage.status === 'republished')
      ? 'viewed_by_account_manager'
      : prPackage.status,
    firstViewedAt: prPackage.firstViewedAt || timestamp,
    lastViewedAt: timestamp,
    updatedAt: timestamp
  }).data[0];
  audit(
    actor,
    'account_manager.package.view',
    'studio_pr_packages',
    prPackage.id,
    'Account Manager opened a published package.',
    { firstView }
  );
  return accountManagerPackageDetails(updated);
}

// Only attachments carrying a real OneDrive reference (populated by
// resolveTaskVersionAttachments, see studioRequestWorkspace.service.js) are
// publishable. Plain name/size metadata attachments (no underlying file) are
// silently skipped rather than failing the approval - not every request type
// has an uploaded document to publish.
function publishableAttachments(version) {
  return toArray(version?.attachments).filter((attachment) => (
    attachment && attachment.oneDriveDriveId && attachment.oneDriveItemId && !attachment.publishedOneDriveItemId
  ));
}

async function publishAttachmentToFinalFolder(storageService, driveRoot, event, attachment) {
  const categoryFolderName = String(attachment.oneDrivePath || '').split('/').filter(Boolean).at(-2) || 'Other';
  const { categoryFolder } = await ensureFinalDeliveryFolder(storageService, {
    driveId: attachment.oneDriveDriveId,
    rootItemId: driveRoot.id,
    eventName: event?.name || event?.eventName,
    eventDate: event?.date || event?.eventDate,
    location: event?.location || 'Location',
    category: { folderName: categoryFolderName }
  });
  const fileName = String(attachment.oneDrivePath || attachment.name || 'file').split('/').filter(Boolean).at(-1) || attachment.name || 'file';

  // Idempotency/reconciliation: a prior attempt may have copied the file into
  // the Final folder and then failed before this attachment was marked
  // published (crash, database write failure, etc). Check the destination
  // before copying again rather than blindly retrying the Graph write.
  const children = await storageService.getFolderChildren(attachment.oneDriveDriveId, categoryFolder.id);
  const existing = children.find((child) => !child.folder && child.name === fileName);
  const item = existing || await storageService.copyItem(attachment.oneDriveDriveId, attachment.oneDriveItemId, categoryFolder.id, fileName);
  if (!item?.id) throw Object.assign(new Error('OneDrive did not confirm the publish copy.'), { code: 'PUBLISH_VERIFICATION_FAILED' });

  return {
    ...attachment,
    publishedOneDriveDriveId: attachment.oneDriveDriveId,
    publishedOneDriveItemId: item.id,
    publishedOneDriveParentItemId: categoryFolder.id,
    publishedOneDrivePath: [categoryFolder.path, fileName].filter(Boolean).join('/'),
    publishedAt: nowIso()
  };
}

// Copies (never moves) each real, OneDrive-backed attachment on the approved
// version into a stable "Final" folder - separate from the Studio Employee's
// per-version staging folders - so the original submission history stays
// intact. Never throws: a Graph outage must not undo an Account Manager's
// approval decision, which is why callers always complete the status
// transition regardless of this function's outcome and surface the result
// (and audit/notify) alongside it instead.
async function publishApprovedPackageDocuments(prPackage, version, actor, { storageService = new OneDriveStorageService() } = {}) {
  const pending = publishableAttachments(version);
  if (!pending.length) return { attempted: 0, published: 0, failed: 0, status: 'skipped' };

  const event = listRows('events', { filters: [{ column: 'id', value: prPackage.eventId }], single: true }).data;
  let driveRoot;
  const publishedAttachments = [];
  const failures = [];
  try {
    const inspection = await storageService.testConnection({ dryRun: false });
    driveRoot = inspection.rootItem;
    for (const attachment of pending) {
      try {
        publishedAttachments.push(await publishAttachmentToFinalFolder(storageService, driveRoot, event, attachment));
      } catch (error) {
        failures.push({ attachment, error });
      }
    }
  } catch (error) {
    failures.push(...pending.map((attachment) => ({ attachment, error })));
  }

  if (publishedAttachments.length) {
    const byId = new Map(publishedAttachments.map((item) => [item.sourceMediaFileId || item.name, item]));
    const mergedAttachments = toArray(version.attachments).map((attachment) => (
      byId.get(attachment.sourceMediaFileId || attachment.name) || attachment
    ));
    updateRows('studio_pr_package_versions', [{ column: 'id', value: version.id }], { attachments: mergedAttachments });
  }

  const status = failures.length === 0 ? 'completed' : publishedAttachments.length ? 'partial' : 'failed';
  updateRows('studio_pr_packages', [{ column: 'id', value: prPackage.id }], {
    publishToOneDriveStatus: status,
    publishToOneDriveAt: status === 'completed' ? nowIso() : prPackage.publishToOneDriveAt || null
  });

  if (publishedAttachments.length) {
    audit(actor, 'account_manager.package.documents_published', 'studio_pr_packages', prPackage.id, `Published ${publishedAttachments.length} approved document(s) to OneDrive.`, { status });
  }
  if (failures.length) {
    // Redact: only the safe error code/message ever reaches audit metadata, never a stack trace or Graph token.
    audit(actor, 'account_manager.package.documents_publish_failed', 'studio_pr_packages', prPackage.id, `${failures.length} approved document(s) failed to publish to OneDrive.`, {
      errors: failures.map(({ error }) => ({ code: error.code || 'PUBLISH_FAILED', message: error.expose ? error.message : 'OneDrive publish failed.' }))
    });
    if (prPackage.accountManagerId) {
      createNotification({
        userId: prPackage.accountManagerId,
        type: 'PACKAGE_PUBLISH_FAILED',
        translationKey: 'notifications.packagePublishFailed',
        translationParamsJson: { packageName: prPackage.name },
        resourceType: 'package',
        resourceId: prPackage.id,
        priority: 'IMPORTANT',
        eventKey: `package-publish-failed:${prPackage.id}:${version.id}`
      });
    }
  }

  return { attempted: pending.length, published: publishedAttachments.length, failed: failures.length, status };
}

export async function retryPackagePublishDocuments(packageId, actor, { storageService = new OneDriveStorageService() } = {}) {
  const prPackage = listRows('studio_pr_packages', { filters: [{ column: 'id', value: packageId }], single: true }).data;
  if (!prPackage || !packageVisibleTo(actor, prPackage)) throw createError('Package not found.', 404);
  if (!['approved_by_account_manager', 'delivered'].includes(prPackage.status)) {
    throw createError('Only an approved package can have its OneDrive publish retried.', 409);
  }
  const version = listRows('studio_pr_package_versions', { filters: [{ column: 'id', value: prPackage.currentVersionId }], single: true }).data;
  if (!version) throw createError('Package version was not found.', 409);
  const result = await publishApprovedPackageDocuments(prPackage, version, actor, { storageService });
  return { package: accountManagerPackageDetails(listRows('studio_pr_packages', { filters: [{ column: 'id', value: prPackage.id }], single: true }).data), publish: result };
}

export async function approveAccountManagerStudioPackage(packageId, actor, { storageService = new OneDriveStorageService() } = {}) {
  const prPackage = listRows('studio_pr_packages', { filters: [{ column: 'id', value: packageId }], single: true }).data;
  if (!prPackage || !accountManagerCanAccessPackage(actor, prPackage)) throw createError('Package not found.', 404);
  assertAccountManagerPackageNotExpired(prPackage);
  if (!canPerformAccountManagerPackageReview(prPackage.status)) {
    throw createError(`Package cannot be approved from ${prPackage.status}.`, 409);
  }
  const publishedVersion = listRows('studio_pr_package_versions', {
    filters: [{ column: 'id', value: prPackage.currentVersionId }],
    single: true
  }).data;
  if (!publishedVersion?.immutable) throw createError('Only a published immutable package version can be approved.', 409);
  const updated = updateRows('studio_pr_packages', [{ column: 'id', value: prPackage.id }], {
    status: 'approved_by_account_manager',
    approvedAt: nowIso(),
    updatedAt: nowIso()
  }).data[0];
  audit(actor, 'account_manager.package.approve', 'studio_pr_packages', prPackage.id, 'Account Manager approved Studio package.');
  await publishApprovedPackageDocuments(updated, publishedVersion, actor, { storageService });
  return accountManagerPackageDetails(listRows('studio_pr_packages', { filters: [{ column: 'id', value: prPackage.id }], single: true }).data);
}

export function requestAccountManagerStudioChanges(packageId, payload = {}, actor) {
  const prPackage = listRows('studio_pr_packages', { filters: [{ column: 'id', value: packageId }], single: true }).data;
  if (!prPackage || !accountManagerCanAccessPackage(actor, prPackage)) throw createError('Package not found.', 404);
  assertAccountManagerPackageNotExpired(prPackage);
  if (!canPerformAccountManagerPackageReview(prPackage.status)) {
    throw createError(`Package changes cannot be requested from ${prPackage.status}.`, 409);
  }
  const timestamp = nowIso();
  const publishedVersion = listRows('studio_pr_package_versions', {
    filters: [{ column: 'id', value: prPackage.currentVersionId }],
    single: true
  }).data;
  if (!publishedVersion?.immutable) throw createError('Only a published immutable package version can be revised.', 409);

  if (payload.mediaAssetId) {
    const packageContainsAsset = packageVersionItems(publishedVersion.id).some((item) => {
      const mediaVersion = listRows('studio_media_versions', {
        filters: [{ column: 'id', value: item.mediaVersionId }],
        single: true
      }).data;
      return String(mediaVersion?.mediaAssetId) === String(payload.mediaAssetId);
    });
    if (!packageContainsAsset) throw createError('Package media item not found.', 404);
  }

  const revision = createEditablePackageRevision(prPackage, publishedVersion, actor, timestamp);
  const updated = updateRows('studio_pr_packages', [{ column: 'id', value: prPackage.id }], {
    status: 'changes_requested_by_account_manager',
    currentVersionId: revision.id,
    changesRequestedAt: timestamp,
    updatedAt: timestamp
  }).data[0];
  insertRows('studio_review_comments', {
    reviewRequestId: null,
    packageId: prPackage.id,
    packageVersionId: publishedVersion.id,
    revisionVersionId: revision.id,
    mediaAssetId: payload.mediaAssetId || null,
    authorId: actor.id,
    comment: String(payload.comment || 'Changes requested by Account Manager.').trim(),
    status: 'open',
    createdAt: timestamp,
    resolvedAt: null
  });
  audit(actor, 'account_manager.package.request_changes', 'studio_pr_packages', prPackage.id, 'Account Manager requested package changes.');
  return accountManagerPackageDetails(updated);
}
