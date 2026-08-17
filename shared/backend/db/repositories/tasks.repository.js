import { getDatabasePool } from '../client.js';

function database() {
  const db = getDatabasePool();
  if (!db) throw new Error('DATABASE_URL is required for task persistence.');
  return db;
}

export async function createTask(input) {
  const db = database();
  const { rows } = await db.query(`insert into public.tasks (event_id,title,description,assigned_by,assigned_to,status,priority,due_at)
    values ($1,$2,$3,$4,$5,$6,$7,$8) returning *`, [input.eventId || null, input.title, input.description || null, input.assignedBy || null, input.assignedTo || null, input.status || 'PENDING', input.priority || 'MEDIUM', input.dueAt || null]);
  return rows[0];
}

export async function updateTask(id, patch) {
  const db = database();
  const { rows } = await db.query(`update public.tasks set status = coalesce($2,status), priority = coalesce($3,priority), due_at = coalesce($4,due_at),
    completed_at = case when $2 = 'DONE' then now() else completed_at end, updated_at = now() where id = $1 returning *`, [id, patch.status || null, patch.priority || null, patch.dueAt || null]);
  return rows[0] || null;
}
