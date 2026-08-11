// Central catalogue for the notification system. New notification types are
// added here first so notification.service.js, the email job, and the
// frontend all agree on what exists — task assignment is the first type
// actually wired end-to-end; the rest are reserved for later use (§9).
export const NOTIFICATION_TYPES = Object.freeze({
  TASK_ASSIGNED: 'TASK_ASSIGNED',
  TASK_UNASSIGNED: 'TASK_UNASSIGNED',
  TASK_UPDATED: 'TASK_UPDATED',
  TASK_COMPLETED: 'TASK_COMPLETED',
  TASK_REOPENED: 'TASK_REOPENED',
  TASK_DUE_SOON: 'TASK_DUE_SOON',
  TASK_OVERDUE: 'TASK_OVERDUE',
  COMMENT_ADDED: 'COMMENT_ADDED',
  MENTION: 'MENTION',
  STUDIO_REQUEST_CREATED: 'STUDIO_REQUEST_CREATED',
  STUDIO_REQUEST_UPDATED: 'STUDIO_REQUEST_UPDATED',
  PROPOSAL_SUBMITTED: 'PROPOSAL_SUBMITTED',
  PROPOSAL_APPROVED: 'PROPOSAL_APPROVED',
  PROPOSAL_REJECTED: 'PROPOSAL_REJECTED',
  PHOTO_UPLOAD_COMPLETED: 'PHOTO_UPLOAD_COMPLETED',
  PHOTO_REVIEW_REQUIRED: 'PHOTO_REVIEW_REQUIRED',
  MEDIA_APPROVED: 'MEDIA_APPROVED',
  MEDIA_CHANGES_REQUESTED: 'MEDIA_CHANGES_REQUESTED',
  EVENT_UPDATED: 'EVENT_UPDATED',
  ACCOUNT_MANAGER_REQUEST: 'ACCOUNT_MANAGER_REQUEST',
  SYSTEM_ANNOUNCEMENT: 'SYSTEM_ANNOUNCEMENT'
});

export const NOTIFICATION_PRIORITIES = Object.freeze(['LOW', 'NORMAL', 'HIGH', 'URGENT']);

// Critical/security notification types users can never opt out of in-app,
// even once per-type preference toggles exist for everything else (§15).
export const NON_OPTIONAL_NOTIFICATION_TYPES = new Set([NOTIFICATION_TYPES.SYSTEM_ANNOUNCEMENT]);
