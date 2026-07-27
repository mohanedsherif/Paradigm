#!/usr/bin/env node
// One-time importer. It is idempotent on legacy_source/legacy_id metadata and never deletes JSON.
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { fileURLToPath } from 'node:url';
import '../shared/backend/config/env.js';
import { getRolePermissions, roles } from '../shared/backend/config/permissions.js';
import { isPasswordHashed } from '../shared/backend/services/password.service.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = process.env.LEGACY_DATABASE_FILE || path.join(root, 'shared/backend/data/database.json');
const report = { source, totals: {}, successful: {}, duplicates: {}, failed: {}, warnings: [] };
const count = (group, key) => { report[group][key] = (report[group][key] || 0) + 1; };
const idMap = { users: new Map(), clients: new Map(), events: new Map() };

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
const database = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const legacy = JSON.parse(await fs.readFile(source, 'utf8'));
const roleAliases = { admin: 'super_admin', studio_employee: 'studio' };
const productionRoles = new Set(['studio', 'studio_admin', 'manager', 'account_manager', 'account_manager_admin', 'super_admin']);
const canonicalRole = (value) => roleAliases[String(value || '').trim().toLowerCase()] || String(value || '').trim().toLowerCase();

async function importRows(name, rows, fn) {
  for (const row of rows || []) {
    count('totals', name);
    try { await fn(row); count('successful', name); }
    catch (error) { count('failed', name); report.warnings.push(`${name}:${row.id ?? 'unknown'}: ${error.message}`); }
  }
}

const client = await database.connect();
try {
  await client.query('begin');
  // The runtime reads permissions exclusively from these normalized tables.
  for (const [key, role] of Object.entries(roles)) {
    if (!productionRoles.has(key)) continue;
    await client.query('insert into public.roles(key,label) values($1,$2) on conflict(key) do update set label = excluded.label', [key, role.label]);
    for (const permission of getRolePermissions(key)) {
      await client.query('insert into public.permissions(key,description) values($1,$2) on conflict(key) do nothing', [permission, `Migrated permission for ${key}`]);
      await client.query(`insert into public.role_permissions(role_id,permission_id)
        select r.id,p.id from public.roles r cross join public.permissions p where r.key=$1 and p.key=$2
        on conflict do nothing`, [key, permission]);
    }
  }
  await importRows('users', legacy.users, async (row) => {
    const mappedRole = canonicalRole(row.role);
    if (row.role === 'marketing' || row.department === 'marketing') { count('duplicates', 'users'); report.warnings.push(`Skipped removed Marketing user ${row.email || row.id}`); return; }
    if (!productionRoles.has(mappedRole)) throw new Error(`unknown role ${row.role || 'missing'}`);
    if (!row.email || !isPasswordHashed(row.password)) throw new Error('email and hashed password are required');
    const existing = await client.query('select id from public.profiles where email = $1', [row.email]);
    const role = await client.query('select id from public.roles where key = $1', [mappedRole]);
    const names = String(row.name || row.username || 'Unknown').trim().split(/\s+/);
    if (existing.rowCount) {
      await client.query('update public.profiles set legacy_user_id=coalesce(legacy_user_id,$1), username=coalesce(username,$2), password_hash=coalesce(password_hash,$3), role_id=$4, department=$5, status=$6, updated_at=now() where id=$7', [String(row.id), row.username || null, row.password, role.rows[0]?.id, row.department || null, row.disabled ? 'DISABLED' : 'ACTIVE', existing.rows[0].id]);
      idMap.users.set(String(row.id), existing.rows[0].id); count('duplicates', 'users'); return;
    }
    const inserted = await client.query('insert into public.profiles (legacy_user_id,username,password_hash,first_name,last_name,email,role_id,department,status,created_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id', [String(row.id), row.username || null, row.password, names[0], names.slice(1).join(' ') || null, row.email, role.rows[0]?.id, row.department || null, row.disabled ? 'DISABLED' : 'ACTIVE', row.created_at || new Date().toISOString()]);
    idMap.users.set(String(row.id), inserted.rows[0].id);
  });
  await importRows('clients', legacy.clients, async (row) => {
    if (row.department === 'marketing') { count('duplicates', 'clients'); return; }
    const existing = await client.query("select id from public.clients where email is not distinct from $1 and name = $2", [row.email || null, row.name]);
    if (existing.rowCount) { idMap.clients.set(String(row.id), existing.rows[0].id); count('duplicates', 'clients'); return; }
    const inserted = await client.query('insert into public.clients (name,company_name,email,phone,status,account_manager_id,created_at) values ($1,$2,$3,$4,$5,$6,$7) returning id', [row.name || 'Unnamed client', row.company_name || row.companyName || null, row.email || null, row.phone || null, String(row.status || 'ACTIVE').toUpperCase(), idMap.users.get(String(row.accountManagerId || row.account_manager_id)) || null, row.created_at || new Date().toISOString()]);
    idMap.clients.set(String(row.id), inserted.rows[0].id);
  });
  await importRows('events', legacy.events, async (row) => {
    if (row.department === 'marketing') { count('duplicates', 'events'); return; }
    const existing = await client.query('select id from public.events where name = $1 and event_date is not distinct from $2::date', [row.name, row.eventDate || row.event_date || null]);
    if (existing.rowCount) { idMap.events.set(String(row.id), existing.rows[0].id); count('duplicates', 'events'); return; }
    const clientId = idMap.clients.get(String(row.clientId || row.client_id));
    if (!clientId) throw new Error('missing migrated client');
    const inserted = await client.query('insert into public.events (client_id,name,location,event_date,status,created_by,created_at) values ($1,$2,$3,$4,$5,$6,$7) returning id', [clientId, row.name || 'Untitled event', row.location || null, row.eventDate || row.event_date || null, String(row.status || 'PENDING').toUpperCase(), idMap.users.get(String(row.createdBy || row.created_by)) || null, row.created_at || new Date().toISOString()]);
    idMap.events.set(String(row.id), inserted.rows[0].id);
  });
  await importRows('tasks', legacy.tasks, async (row) => {
    if (row.department === 'marketing' || row.assigneeRole === 'marketing') { count('duplicates', 'tasks'); return; }
    const existing = await client.query('select id from public.tasks where title = $1 and created_at = $2::timestamptz', [row.title || 'Untitled task', row.created_at || new Date().toISOString()]);
    if (existing.rowCount) { count('duplicates', 'tasks'); return; }
    const statusMap = { open: 'PENDING', assigned: 'ASSIGNED', in_progress: 'IN_PROGRESS', done: 'DONE', completed: 'DONE', cancelled: 'CANCELLED' };
    const priorityMap = { low: 'LOW', normal: 'MEDIUM', medium: 'MEDIUM', high: 'HIGH', urgent: 'URGENT' };
    const status = statusMap[String(row.status || '').toLowerCase()] || 'PENDING';
    const priority = priorityMap[String(row.priority || '').toLowerCase()] || 'MEDIUM';
    await client.query('insert into public.tasks (event_id,title,description,assigned_by,assigned_to,status,priority,due_at,completed_at,created_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [idMap.events.get(String(row.eventId || row.event_id)) || null, row.title || 'Untitled task', row.description || null, idMap.users.get(String(row.createdBy || row.assignedBy)) || null, idMap.users.get(String(row.assigneeUserId || row.assignedTo)) || null, status, priority, row.dueDate || row.due_at || null, status === 'DONE' ? (row.completed_at || new Date().toISOString()) : null, row.created_at || new Date().toISOString()]);
  });
  await client.query('commit');
} catch (error) { await client.query('rollback'); throw error; }
finally { client.release(); await database.end(); }

console.log(JSON.stringify(report, null, 2));
