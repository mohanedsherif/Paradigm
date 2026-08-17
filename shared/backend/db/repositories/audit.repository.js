import { getDatabasePool } from '../client.js';

function database() {
  const db = getDatabasePool();
  if (!db) throw new Error('DATABASE_URL is required for audit log persistence.');
  return db;
}

export async function writeAuditLog(entry) {
  const db = database();
  const { rows } = await db.query(`insert into public.audit_logs (actor_user_id,action,entity_type,entity_id,old_values,new_values,ip_address,user_agent)
    values ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8) returning *`, [entry.actorUserId || null, entry.action, entry.entityType, entry.entityId || null, JSON.stringify(entry.oldValues || null), JSON.stringify(entry.newValues || null), entry.ipAddress || null, entry.userAgent || null]);
  return rows[0];
}
