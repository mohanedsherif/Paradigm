import { getDatabasePool } from '../db/client.js';

export async function deliverCalendarReminder(job) {
  const database = getDatabasePool();
  if (!database) throw new Error('DATABASE_URL is required for calendar reminders.');
  const eventId = job.entity_id || job.payload?.eventId;
  const { rows } = await database.query(`
    select id, title, starts_at, created_by, assigned_to, reminder_minutes, completed_at
    from public.calendar_events
    where id = $1
    limit 1
  `, [eventId]);
  const event = rows[0];
  if (!event || event.completed_at || event.reminder_minutes === null) return;
  const recipients = [...new Set([event.created_by, event.assigned_to].filter(Boolean))];
  for (const userId of recipients) {
    await database.query(`
      insert into public.notifications (user_id, type, title, message, entity_type, entity_id)
      values ($1, 'CALENDAR_REMINDER', $2, $3, 'calendar_event', $4)
    `, [
      userId,
      event.title,
      `${event.title} starts at ${new Date(event.starts_at).toISOString()}.`,
      event.id,
    ]);
  }
}

