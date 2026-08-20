const WORKFLOWS = {
  task: {
    initial: 'not_started',
    statuses: new Set([
      'not_started', 'in_progress', 'waiting_for_studio', 'waiting_for_photographer',
      'waiting_for_client', 'waiting_for_review', 'changes_requested', 'blocked',
      'overdue', 'completed', 'approved', 'delivered', 'cancelled', 'archived'
    ]),
    transitions: {
      not_started: ['in_progress', 'blocked', 'cancelled', 'archived', 'completed'],
      in_progress: ['waiting_for_studio', 'waiting_for_photographer', 'waiting_for_client', 'waiting_for_review', 'blocked', 'completed', 'cancelled'],
      waiting_for_studio: ['in_progress', 'changes_requested', 'blocked', 'completed', 'cancelled'],
      waiting_for_photographer: ['in_progress', 'blocked', 'completed', 'cancelled'],
      waiting_for_client: ['in_progress', 'blocked', 'completed', 'cancelled'],
      waiting_for_review: ['in_progress', 'changes_requested', 'approved', 'completed', 'cancelled'],
      changes_requested: ['in_progress', 'waiting_for_review', 'blocked', 'completed', 'cancelled'],
      blocked: ['in_progress', 'cancelled', 'archived'],
      overdue: ['in_progress', 'blocked', 'completed', 'cancelled'],
      completed: ['in_progress', 'archived'],
      approved: ['delivered', 'in_progress', 'archived'],
      delivered: ['archived'],
      cancelled: ['not_started', 'archived'],
      archived: []
    }
  },
  event: {
    initial: 'draft',
    statuses: new Set([
      'draft', 'confirmed', 'photographer_assigned', 'images_received', 'studio_requested',
      'studio_in_progress', 'waiting_for_account_manager', 'changes_requested', 'approved',
      'delivered', 'completed', 'cancelled', 'archived'
    ]),
    transitions: {
      draft: ['confirmed', 'cancelled', 'archived'],
      confirmed: ['photographer_assigned', 'images_received', 'studio_requested', 'cancelled'],
      photographer_assigned: ['images_received', 'studio_requested', 'cancelled'],
      images_received: ['studio_requested', 'studio_in_progress', 'cancelled'],
      studio_requested: ['studio_in_progress', 'waiting_for_account_manager', 'cancelled'],
      studio_in_progress: ['waiting_for_account_manager', 'changes_requested', 'approved', 'cancelled'],
      waiting_for_account_manager: ['studio_in_progress', 'changes_requested', 'approved', 'cancelled'],
      changes_requested: ['studio_in_progress', 'waiting_for_account_manager', 'approved', 'cancelled'],
      approved: ['delivered', 'completed', 'archived'],
      delivered: ['completed', 'archived'],
      completed: ['archived'],
      cancelled: ['draft', 'archived'],
      archived: []
    }
  },
  studio_request: {
    initial: 'draft',
    statuses: new Set([
      'draft', 'new', 'submitted', 'received_by_studio', 'assigned', 'in_progress',
      'waiting_for_account_manager', 'waiting_for_information', 'waiting_for_review', 'ready_for_account_manager_review',
      'changes_requested', 'approved', 'completed', 'closed', 'cancelled', 'archived'
    ]),
    transitions: {
      draft: ['new', 'submitted', 'cancelled'],
      new: ['assigned', 'cancelled'],
      submitted: ['received_by_studio', 'cancelled'],
      received_by_studio: ['assigned', 'in_progress', 'waiting_for_account_manager', 'cancelled'],
      assigned: ['in_progress', 'waiting_for_account_manager', 'waiting_for_information', 'cancelled'],
      in_progress: ['waiting_for_account_manager', 'waiting_for_information', 'waiting_for_review', 'ready_for_account_manager_review', 'completed', 'cancelled'],
      waiting_for_account_manager: ['in_progress', 'cancelled'],
      waiting_for_information: ['in_progress', 'cancelled'],
      waiting_for_review: ['changes_requested', 'completed', 'cancelled'],
      ready_for_account_manager_review: ['changes_requested', 'approved', 'cancelled'],
      changes_requested: ['in_progress', 'waiting_for_review', 'ready_for_account_manager_review', 'cancelled'],
      approved: ['closed'],
      completed: ['archived'],
      closed: ['approved', 'in_progress', 'archived'],
      cancelled: ['draft', 'archived'],
      archived: []
    }
  },
  feedback: {
    initial: 'open',
    statuses: new Set(['open', 'sent_to_studio', 'studio_responded', 'resolved', 'reopened', 'cancelled']),
    transitions: {
      open: ['sent_to_studio', 'studio_responded', 'resolved', 'cancelled'],
      sent_to_studio: ['studio_responded', 'resolved', 'cancelled'],
      studio_responded: ['resolved', 'reopened', 'cancelled'],
      resolved: ['reopened'],
      reopened: ['sent_to_studio', 'studio_responded', 'resolved', 'cancelled'],
      cancelled: ['reopened']
    }
  },
  photo_update: {
    initial: 'draft',
    statuses: new Set(['draft', 'submitted', 'accepted', 'in_progress', 'ready_for_review', 'changes_requested', 'completed', 'cancelled', 'archived']),
    transitions: {
      draft: ['submitted', 'cancelled'],
      submitted: ['accepted', 'cancelled'],
      accepted: ['in_progress', 'cancelled'],
      in_progress: ['ready_for_review', 'cancelled'],
      ready_for_review: ['changes_requested', 'completed', 'cancelled'],
      changes_requested: ['in_progress', 'ready_for_review', 'cancelled'],
      completed: ['archived'],
      cancelled: ['draft', 'archived'],
      archived: []
    }
  },
  photographer_task: {
    initial: 'draft',
    statuses: new Set([
      'draft', 'link_generated', 'waiting_for_upload', 'uploading', 'submitted',
      'processing', 'partially_ready', 'ready', 'failed', 'revoked',
      'under_review', 'changes_requested', 'resubmitted', 'am_editing',
      'approved', 'completed', 'cancelled', 'expired', 'archived',
      'assigned', 'accepted', 'in_progress'
    ]),
    transitions: {
      draft: ['link_generated', 'waiting_for_upload', 'assigned', 'cancelled'],
      link_generated: ['waiting_for_upload', 'cancelled', 'expired'],
      waiting_for_upload: ['uploading', 'cancelled', 'expired'],
      uploading: ['submitted', 'resubmitted', 'cancelled'],
      submitted: ['processing', 'under_review', 'cancelled'],
      processing: ['partially_ready', 'ready', 'failed', 'under_review', 'cancelled'],
      partially_ready: ['processing', 'ready', 'failed', 'under_review', 'cancelled'],
      ready: ['under_review', 'approved', 'completed', 'cancelled'],
      failed: ['processing', 'partially_ready', 'cancelled'],
      revoked: ['waiting_for_upload', 'archived'],
      under_review: ['changes_requested', 'am_editing', 'approved', 'cancelled'],
      changes_requested: ['uploading', 'resubmitted', 'cancelled'],
      resubmitted: ['under_review', 'cancelled'],
      am_editing: ['under_review', 'approved', 'cancelled'],
      approved: ['completed'],
      completed: ['archived'],
      cancelled: ['draft', 'archived'],
      expired: ['link_generated', 'waiting_for_upload', 'archived'],
      assigned: ['accepted', 'in_progress', 'waiting_for_upload', 'cancelled'],
      accepted: ['in_progress', 'uploading', 'cancelled'],
      in_progress: ['uploading', 'submitted', 'cancelled'],
      archived: []
    }
  },
  proposal: {
    initial: 'draft',
    statuses: new Set(['draft', 'in_progress', 'ready_for_review', 'approved', 'delivered', 'archived']),
    transitions: {
      draft: ['in_progress', 'ready_for_review', 'archived'],
      in_progress: ['ready_for_review', 'archived'],
      ready_for_review: ['in_progress', 'approved', 'archived'],
      approved: ['delivered', 'archived'],
      delivered: ['archived'],
      archived: []
    }
  }
};

export const ACTIVE_TASK_STATUSES = new Set([
  'not_started', 'in_progress', 'waiting_for_studio', 'waiting_for_photographer',
  'waiting_for_client', 'waiting_for_review', 'changes_requested', 'blocked', 'overdue'
]);
export const COMPLETED_TASK_STATUSES = new Set(['completed', 'approved', 'delivered']);

export function normalizeStatusCode(value) {
  return String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

export function workflowInitial(type) {
  return WORKFLOWS[type]?.initial || '';
}

export function assertWorkflowStatus(type, status) {
  const code = normalizeStatusCode(status);
  const workflow = WORKFLOWS[type];
  if (!workflow || !workflow.statuses.has(code)) {
    const error = new Error(`Invalid ${type} status.`);
    error.code = 'INVALID_STATUS';
    error.status = 400;
    throw error;
  }
  return code;
}

export function assertWorkflowTransition(type, currentStatus, nextStatus, { allowSame = true } = {}) {
  const current = assertWorkflowStatus(type, currentStatus || workflowInitial(type));
  const next = assertWorkflowStatus(type, nextStatus);
  if ((allowSame && current === next) || (WORKFLOWS[type].transitions[current] || []).includes(next)) return next;
  const error = new Error(`Cannot move ${type} from ${current} to ${next}.`);
  error.code = 'INVALID_STATUS_TRANSITION';
  error.status = 409;
  throw error;
}

export function findWorkflowTransitionPath(type, currentStatus, targetStatus) {
  const current = assertWorkflowStatus(type, currentStatus || workflowInitial(type));
  const target = assertWorkflowStatus(type, targetStatus);
  if (current === target) return [];

  const workflow = WORKFLOWS[type];
  const queue = [{ status: current, path: [] }];
  const visited = new Set([current]);
  while (queue.length) {
    const candidate = queue.shift();
    for (const next of workflow.transitions[candidate.status] || []) {
      if (visited.has(next)) continue;
      const path = [...candidate.path, next];
      if (next === target) return path;
      visited.add(next);
      queue.push({ status: next, path });
    }
  }
  return null;
}

export function isEventBusinessInformationLocked(status) {
  return !['draft', 'confirmed', 'photographer_assigned', 'images_received'].includes(normalizeStatusCode(status));
}
