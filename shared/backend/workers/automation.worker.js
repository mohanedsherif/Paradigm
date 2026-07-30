import '../config/env.js';
import { claimDueJob, completeJob, failJob, heartbeat, newWorkerId } from '../services/automationQueue.service.js';
import { deliverCalendarReminder } from '../services/calendarReminder.service.js';

const workerId = newWorkerId();
const handlers = new Map();
export function registerAutomationHandler(type, handler) { handlers.set(type, handler); }
registerAutomationHandler('CALENDAR_REMINDER', deliverCalendarReminder);
export async function runAutomationWorkerOnce() {
  await heartbeat('automation', workerId); const job = await claimDueJob(workerId); if (!job) return false;
  try { const handler = handlers.get(job.job_type); if (!handler) throw new Error(`No handler registered for ${job.job_type}`); await handler(job); await completeJob(job.id); return true; }
  catch (error) { await failJob(job, error); return false; }
}
if (process.argv[1]?.endsWith('automation.worker.js')) {
  const poll = async () => { try { while (await runAutomationWorkerOnce()) {} } catch (error) { console.error('Automation worker failed', error); } finally { setTimeout(poll, Number(process.env.AUTOMATION_POLL_MS) || 5000); } };
  poll();
}
