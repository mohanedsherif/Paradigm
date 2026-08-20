const templates = Object.freeze({
  TASK_ASSIGNED: { title: 'New Task Assigned', message: (p) => `${p.taskTitle || p.taskNumber || 'A task'} was assigned to you.` },
  TASK_UNASSIGNED: { title: 'Task Reassigned', message: (p) => `${p.taskTitle || p.taskNumber || 'A task'} is no longer assigned to you.` },
  TASK_REOPENED: { title: 'Task Reopened', message: (p) => `${p.taskTitle || p.taskNumber || 'A task'} was reopened and needs attention.` },
  TASK_DUE_SOON: { title: 'Task Due Soon', message: (p) => `${p.taskTitle || p.taskNumber || 'A task'} is due within 24 hours.` },
  TASK_OVERDUE: { title: 'Task Overdue', message: (p) => `${p.taskTitle || p.taskNumber || 'A task'} is overdue.` },
  EVENT_ASSIGNED: { title: 'Event Assigned', message: (p) => `You were assigned to ${p.eventName || 'an event'}.` },
  EVENT_UPDATED: { title: 'Event Updated', message: (p) => `${p.eventName || 'An event'} has an important update.` },
  STUDIO_REQUEST_SUBMITTED: { title: 'New Studio Request', message: (p) => `${p.requestNumber || 'A Studio request'} — ${p.title || 'review the request details'}.` },
  STUDIO_REQUEST_VERSION_READY: { title: 'Studio Version Ready', message: (p) => `${p.requestNumber || 'A Studio request'} has a new version ready for review.` },
  STUDIO_REQUEST_CHANGES_REQUESTED: { title: 'Studio Revision Requested', message: (p) => `${p.requestNumber || 'A Studio request'} needs changes.` },
  STUDIO_REQUEST_APPROVED: { title: 'Studio Request Approved', message: (p) => `${p.requestNumber || 'A Studio request'} was approved.` },
  PHOTOGRAPHER_TASK_ASSIGNED: { title: 'Photography Task Assigned', message: (p) => `${p.taskNumber || 'A photography task'} for ${p.eventName || 'an event'} was assigned.` },
  PHOTOGRAPHER_UPLOAD_COMPLETED: { title: 'Photographer Upload Completed', message: (p) => `${p.eventName || 'Event'} photos finished uploading.` },
  PHOTOGRAPHER_PROCESSING_ISSUE: { title: 'Photography Upload Needs Attention', message: (p) => `${p.taskNumber || 'A photography upload'} encountered a processing issue.` },
  PHOTO_REVIEW_REQUIRED: { title: 'Photos Ready for Review', message: (p) => `${p.count ? `${p.count} photos` : 'Photos'} are ready for review.` },
  PACKAGE_PUBLISHED: { title: 'Package Ready for Review', message: (p) => `${p.packageName || 'A Studio package'} is ready for review.` },
  PACKAGE_REVISION_READY: { title: 'Package Revision Ready', message: (p) => `${p.packageName || 'A Studio package'} has a new revision.` },
  PACKAGE_FEEDBACK_CREATED: { title: 'New Package Feedback', message: (p) => `New feedback was received for ${p.packageName || 'a package'}.` },
  PROPOSAL_REVIEW_REQUIRED: { title: 'Proposal Needs Review', message: (p) => `${p.proposalName || 'A proposal'} is ready for review.` },
  PROPOSAL_APPROVED: { title: 'Proposal Approved', message: (p) => `${p.proposalName || 'A proposal'} was approved.` },
  ANNOUNCEMENT_PUBLISHED: { title: 'New Announcement', message: (p) => p.title || 'A new announcement was published.' }
});

function humanize(value) {
  return String(value || 'Notification').toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function notificationCopy(input = {}) {
  const params = input.translationParamsJson || input.templateData || {};
  const template = templates[input.type];
  return {
    title: input.title || template?.title || humanize(input.type),
    message: input.message || template?.message?.(params) || 'Open Paradigm to review this update.'
  };
}

export const NOTIFICATION_TEMPLATE_NAMES = Object.freeze(Object.keys(templates));
