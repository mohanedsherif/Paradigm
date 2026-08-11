// automation_jobs handler for jobType 'EMAIL_NOTIFICATION'. Runs on the
// automation worker (shared/backend/workers/automation.worker.js), which
// already provides retry/backoff (automationQueue.service.js: failJob) and
// Super Admin visibility (systemQueue.service.js unions automation_jobs) —
// this handler only needs to do the send and throw on failure.
import { listRows } from './dataStore.service.js';
import { sendTaskAssignmentEmail } from './microsoftMail.service.js';

function resolveRecipient(userId) {
  return listRows('users', { filters: [{ column: 'id', value: userId }], single: true }).data;
}

const templates = new Map([
  ['task_assignment', async (job, recipient) => sendTaskAssignmentEmail({
    task: job.payload.task,
    assignee: recipient,
    actor: job.payload.actor,
    mode: job.payload.mode,
    client: job.payload.client,
    event: job.payload.event,
    actionUrl: job.payload.actionUrl
  })]
]);

export async function sendNotificationEmailJob(job) {
  const payload = job.payload || {};
  const send = templates.get(payload.template);
  if (!send) throw new Error(`No email template handler registered for "${payload.template}".`);

  const recipient = resolveRecipient(payload.recipientUserId);
  if (!recipient) throw new Error(`Notification email recipient ${payload.recipientUserId} was not found.`);

  const result = await send(job, recipient);
  if (result?.skipped) return; // disabled by admin setting / preferences / unconfigured mail — not a failure
}
