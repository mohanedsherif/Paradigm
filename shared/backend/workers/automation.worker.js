import '../config/env.js';
import { verifyServiceStartup } from '../config/startup.js';
import { claimDueJob, completeJob, failJob, heartbeat, newWorkerId } from '../services/automationQueue.service.js';
import { deliverCalendarReminder } from '../services/calendarReminder.service.js';
import { sendNotificationEmailJob } from '../services/notificationEmailJob.service.js';
import { deliverTaskReminder } from '../services/taskReminderNotification.service.js';
import { registerGracefulShutdown } from '../utils/gracefulShutdown.js';
import { recordSystemLog } from '../services/systemLog.service.js';

const workerId = newWorkerId();
const handlers = new Map();
export function registerAutomationHandler(type, handler) { handlers.set(type, handler); }
registerAutomationHandler('CALENDAR_REMINDER', deliverCalendarReminder);
registerAutomationHandler('EMAIL_NOTIFICATION', sendNotificationEmailJob);
registerAutomationHandler('TASK_DUE_REMINDER', deliverTaskReminder);
registerAutomationHandler('TASK_OVERDUE_REMINDER', deliverTaskReminder);
export async function runAutomationWorkerOnce() {
  await heartbeat('automation', workerId); const job = await claimDueJob(workerId); if (!job) return false;
  try { const handler = handlers.get(job.job_type); if (!handler) throw new Error(`No handler registered for ${job.job_type}`); await handler(job); await completeJob(job.id); return true; }
  catch (error) { await recordSystemLog({ level: 'ERROR', category: 'QUEUE_ERROR', service: 'automation-worker', action: 'job.failed', message: 'Background job failed.', error, workerName: 'automation', jobId: job.id, metadata: { jobType: job.job_type } }); await failJob(job, error); return false; }
}
if (process.argv[1]?.endsWith('automation.worker.js')) {
  await verifyServiceStartup({ service: 'automation-worker' });
  let stopping = false;
  let currentCycle = Promise.resolve();
  const poll = async () => {
    currentCycle = (async () => {
      try { while (!stopping && await runAutomationWorkerOnce()) {} } catch (error) { await recordSystemLog({ level: 'CRITICAL', category: 'WORKER_ERROR', service: 'automation-worker', action: 'worker.failed', message: 'Automation worker failed.', error, workerName: 'automation' }); console.error('Automation worker failed', error); }
    })();
    await currentCycle;
    if (!stopping) setTimeout(poll, Number(process.env.AUTOMATION_POLL_MS) || 5000);
  };
  poll();
  registerGracefulShutdown({
    name: 'automation-worker',
    onShutdown: async () => { stopping = true; await currentCycle; }
  });
}
