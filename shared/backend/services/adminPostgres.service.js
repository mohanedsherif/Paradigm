import { getDatabasePool, withTransaction } from '../db/client.js';
import { getManagedRoles, getRolePermissions, roles, toSafeUser } from '../config/permissions.js';
import { hashPassword } from './password.service.js';
import { getAdminSetting, validatePasswordAgainstPolicy } from './adminSettings.service.js';
import { normalizeStoredImage } from '../utils/storedImage.js';

const SYSTEM_ROLE_KEYS = new Set(Object.keys(roles));
const CUSTOM_ROLES_KEY = 'custom_roles';
const SYSTEM_ROLE_OVERRIDES_KEY = 'system_role_overrides';

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function database() {
  const pool = getDatabasePool();
  if (!pool) {
    const error = createError('PostgreSQL/Supabase persistence is required for the admin portal.', 503);
    error.code = 'ADMIN_DATABASE_UNAVAILABLE';
    throw error;
  }
  return pool;
}

function splitName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] || 'User',
    lastName: parts.slice(1).join(' ') || null
  };
}

function initialsFor(firstName, lastName, fallback = 'U') {
  return [firstName, lastName].filter(Boolean).map((part) => String(part)[0]).join('').slice(0, 2).toUpperCase() || fallback;
}

function rolePortal(key) {
  return key === 'studio_admin' ? 'studio-admin'
    : key === 'account_manager' ? 'account-manager'
      : key === 'account_manager_admin' ? 'account-manager-admin'
        : key === 'super_admin' ? 'admin'
          : key;
}

function normalizeStatus(disabled) {
  return disabled ? 'DISABLED' : 'ACTIVE';
}

function toUserDto(row) {
  const firstName = row.first_name || '';
  const lastName = row.last_name || '';
  const name = [firstName, lastName].filter(Boolean).join(' ') || row.username || row.email;
  const role = row.role || '';
  return {
    id: row.id,
    profileId: row.id,
    legacyUserId: row.legacy_user_id || null,
    username: row.username || '',
    email: row.email || '',
    name,
    firstName,
    lastName,
    role,
    department: row.department || '',
    disabled: row.status !== 'ACTIVE',
    status: row.status,
    initials: initialsFor(firstName, lastName),
    avatarUrl: row.avatar_url || '',
    assignedClientIds: [],
    assignedEventIds: [],
    created_at: row.created_at ? new Date(row.created_at).toISOString() : null,
    updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    permissions: getRolePermissions(role)
  };
}

function toTaskStatus(status) {
  const value = String(status || '').toUpperCase();
  if (value === 'IN_PROGRESS') return 'in_progress';
  if (value === 'DONE') return 'completed';
  if (value === 'SUBMITTED') return 'completed';
  if (value === 'ASSIGNED' || value === 'PENDING') return 'open';
  return value.toLowerCase() || 'open';
}

function toDbTaskStatus(status) {
  const value = String(status || '').trim().toLowerCase();
  if (value === 'in_progress') return 'IN_PROGRESS';
  if (value === 'completed' || value === 'done') return 'DONE';
  if (value === 'cancelled') return 'CANCELLED';
  return 'ASSIGNED';
}

function toDbPriority(priority) {
  const value = String(priority || 'medium').trim().toUpperCase();
  return ['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(value) ? value : 'MEDIUM';
}

function toTaskDto(row) {
  const assigneeName = [row.assignee_first_name, row.assignee_last_name].filter(Boolean).join(' ');
  const creatorName = [row.creator_first_name, row.creator_last_name].filter(Boolean).join(' ');
  return {
    id: row.id,
    title: row.title,
    description: row.description || '',
    department: row.assignee_department || '',
    assigneeRole: row.assignee_role || '',
    assigneeUserId: row.assigned_to || '',
    assignedTo: row.assigned_to || '',
    assignedEmployeeName: assigneeName,
    assignedEmployeeEmail: row.assignee_email || '',
    createdByUserId: row.assigned_by || '',
    createdByName: creatorName || row.creator_email || '',
    status: toTaskStatus(row.status),
    priority: String(row.priority || 'MEDIUM').toLowerCase(),
    dueDate: row.due_at ? new Date(row.due_at).toISOString().slice(0, 10) : '',
    created_at: row.created_at ? new Date(row.created_at).toISOString() : null,
    updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : null
  };
}

function taskSelect(where = 'true') {
  return `
    select
      t.*,
      assignee.email as assignee_email,
      assignee.department as assignee_department,
      assignee.first_name as assignee_first_name,
      assignee.last_name as assignee_last_name,
      assignee_role.key as assignee_role,
      creator.email as creator_email,
      creator.first_name as creator_first_name,
      creator.last_name as creator_last_name
    from public.tasks t
    left join public.profiles assignee on assignee.id = t.assigned_to
    left join public.roles assignee_role on assignee_role.id = assignee.role_id
    left join public.profiles creator on creator.id = t.assigned_by
    where ${where}
  `;
}

async function getRoleId(client, key) {
  const { rows } = await client.query('select id from public.roles where key = $1 limit 1', [key]);
  if (!rows[0]) throw createError('Role not found.', 404);
  return rows[0].id;
}

export async function getAdminDashboard(actor) {
  const db = database();
  const [usersResult, tasksResult, mediaResult] = await Promise.all([
    db.query(`select count(*)::int as total, count(*) filter (where status <> 'ACTIVE')::int as disabled from public.profiles`),
    db.query(`select count(*)::int as total, count(*) filter (where status in ('PENDING','ASSIGNED'))::int as open, count(*) filter (where status = 'IN_PROGRESS')::int as in_progress, count(*) filter (where status = 'DONE')::int as completed from public.tasks`),
    db.query(`select count(*)::int as total, count(*) filter (where status = 'ACTIVE')::int as ready from public.media`)
  ]);
  const users = usersResult.rows[0] || {};
  const tasks = tasksResult.rows[0] || {};
  const media = mediaResult.rows[0] || {};

  return {
    user: toSafeUser(actor),
    portal: 'admin',
    permissions: getRolePermissions(actor.role),
    cards: [
      { label: 'Open tasks', value: String(tasks.open || 0), note: 'Tasks waiting for action' },
      { label: 'Users', value: String(users.total || 0), note: 'Production accounts in PostgreSQL' },
      { label: 'Roles', value: String(Object.keys(getManagedRoles()).length), note: 'System and custom role definitions' },
      { label: 'Media ready', value: String(media.ready || 0), note: 'Assets prepared for publishing' }
    ],
    taskSummary: {
      total: tasks.total || 0,
      open: tasks.open || 0,
      inProgress: tasks.in_progress || 0,
      completed: tasks.completed || 0
    },
    mediaSummary: {
      totalAssets: media.total || 0,
      ready: media.ready || 0,
      review: Math.max(0, (media.total || 0) - (media.ready || 0)),
      featured: 0
    },
    totalUsers: users.total || 0,
    disabledUsers: users.disabled || 0,
    roles: Object.keys(getManagedRoles()).length
  };
}

export async function listAdminUsers() {
  const { rows } = await database().query(`
    select p.*, r.key as role
    from public.profiles p
    left join public.roles r on r.id = p.role_id
    order by p.created_at desc, p.email asc
  `);
  return rows.map(toUserDto);
}

export async function createAdminUser(payload, actor) {
  const name = String(payload.name || [payload.firstName, payload.lastName].filter(Boolean).join(' ')).trim();
  const { firstName, lastName } = splitName(name || payload.username || payload.email);
  const email = String(payload.email || '').trim().toLowerCase();
  const username = String(payload.username || email.split('@')[0] || '').trim().toLowerCase();
  if (!email) throw createError('Email is required.');
  if (!username) throw createError('A user with this username already exists.', 409);
  const password = payload.password || 'ChangeMe123!';
  const policyResult = validatePasswordAgainstPolicy(password, await getAdminSetting('password_policy'), { email, username });
  if (!policyResult.valid) throw createError(`Password policy failed: ${policyResult.failures.join(' ')}`, 422);
  const avatarUrl = normalizeStoredImage(payload.avatarUrl ?? payload.avatar ?? payload.imageUrl, 'Profile image', { createError });

  return withTransaction(async (client) => {
    const duplicate = await client.query(
      `select id from public.profiles where lower(email) = $1 or lower(coalesce(username, '')) = $2 limit 1`,
      [email, username]
    );
    if (duplicate.rowCount) {
      const exactEmail = await client.query('select id from public.profiles where lower(email) = $1 limit 1', [email]);
      throw createError(exactEmail.rowCount ? 'A user with this email already exists.' : 'A user with this username already exists.', 409);
    }

    const roleId = await getRoleId(client, payload.role || 'studio');
    const { rows } = await client.query(`
      insert into public.profiles (username, password_hash, first_name, last_name, email, role_id, department, status, avatar_url)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      returning *
    `, [
      username,
      hashPassword(password),
      firstName,
      lastName,
      email,
      roleId,
      payload.department || 'studio',
      normalizeStatus(Boolean(payload.disabled)),
      avatarUrl || null
    ]);
    await writeAdminAudit(client, actor, 'users.create', 'profile', rows[0].id, null, { email });
    const users = await client.query(`select p.*, r.key as role from public.profiles p left join public.roles r on r.id = p.role_id where p.id = $1`, [rows[0].id]);
    return toUserDto(users.rows[0]);
  });
}

export async function updateAdminUser(userId, payload, actor) {
  return withTransaction(async (client) => {
    const current = await client.query(`select p.*, r.key as role from public.profiles p left join public.roles r on r.id = p.role_id where p.id = $1 limit 1`, [userId]);
    if (!current.rowCount) throw createError('User not found.', 404);
    const currentUser = current.rows[0];
    if (currentUser.role === 'super_admin' && payload.disabled === true) {
      const activeAdmins = await client.query(`
        select count(*)::int as count
        from public.profiles p
        join public.roles r on r.id = p.role_id
        where r.key = 'super_admin' and p.status = 'ACTIVE' and p.id <> $1
      `, [userId]);
      if ((activeAdmins.rows[0]?.count || 0) === 0) throw createError('Cannot disable the last active Super Admin.', 409);
    }

    const nextName = String(payload.name || '').trim();
    const names = nextName ? splitName(nextName) : { firstName: payload.firstName, lastName: payload.lastName };
    const roleId = payload.role ? await getRoleId(client, payload.role) : null;
    if (payload.email) {
      const duplicate = await client.query('select id from public.profiles where lower(email) = $1 and id <> $2 limit 1', [String(payload.email).trim().toLowerCase(), userId]);
      if (duplicate.rowCount) throw createError('A user with this email already exists.', 409);
    }
    if (payload.username) {
      const duplicate = await client.query('select id from public.profiles where lower(username) = $1 and id <> $2 limit 1', [String(payload.username).trim().toLowerCase(), userId]);
      if (duplicate.rowCount) throw createError('A user with this username already exists.', 409);
    }
    if (payload.password) {
      const policyResult = validatePasswordAgainstPolicy(payload.password, await getAdminSetting('password_policy'), {
        email: payload.email || currentUser.email,
        username: payload.username || currentUser.username
      });
      if (!policyResult.valid) throw createError(`Password policy failed: ${policyResult.failures.join(' ')}`, 422);
    }
    const hasAvatarChange = payload.avatarUrl !== undefined || payload.avatar !== undefined || payload.imageUrl !== undefined;
    const avatarUrl = hasAvatarChange
      ? normalizeStoredImage(payload.avatarUrl ?? payload.avatar ?? payload.imageUrl, 'Profile image', { createError })
      : null;

    await client.query(`
      update public.profiles set
        username = coalesce($2, username),
        email = coalesce($3, email),
        first_name = coalesce($4, first_name),
        last_name = coalesce($5, last_name),
        role_id = coalesce($6, role_id),
        department = coalesce($7, department),
        status = coalesce($8::public.user_status, status),
        password_hash = coalesce($9, password_hash),
        avatar_url = case when $10::boolean then $11 else avatar_url end,
        updated_at = now()
      where id = $1
    `, [
      userId,
      payload.username ? String(payload.username).trim().toLowerCase() : null,
      payload.email ? String(payload.email).trim().toLowerCase() : null,
      names.firstName || null,
      names.lastName === undefined ? null : names.lastName,
      roleId,
      payload.department || null,
      payload.disabled === undefined ? null : normalizeStatus(Boolean(payload.disabled)),
      payload.password ? hashPassword(payload.password) : null,
      hasAvatarChange,
      avatarUrl || null
    ]);
    // Revoke active sessions whenever the credential changes OR the account
    // is disabled — a disabled account must not keep working for up to the
    // 30-day "remember me" session TTL just because only status changed.
    if (payload.password || payload.disabled === true) {
      await client.query(
        'update public.security_sessions set revoked_at = now() where profile_id = $1 and revoked_at is null',
        [userId]
      );
    }
    const auditPayload = payload.password ? { ...payload, password: '[REDACTED]' } : payload;
    await writeAdminAudit(client, actor, 'users.update', 'profile', userId, currentUser, auditPayload);
    const updated = await client.query(`select p.*, r.key as role from public.profiles p left join public.roles r on r.id = p.role_id where p.id = $1`, [userId]);
    return toUserDto(updated.rows[0]);
  });
}

export async function deleteAdminUser(userId, actor) {
  return withTransaction(async (client) => {
    const current = await client.query(`select p.*, r.key as role from public.profiles p left join public.roles r on r.id = p.role_id where p.id = $1 limit 1`, [userId]);
    if (!current.rowCount) throw createError('User not found.', 404);
    if (current.rows[0].role === 'super_admin') {
      const activeAdmins = await client.query(`
        select count(*)::int as count
        from public.profiles p
        join public.roles r on r.id = p.role_id
        where r.key = 'super_admin' and p.status = 'ACTIVE' and p.id <> $1
      `, [userId]);
      if ((activeAdmins.rows[0]?.count || 0) === 0) throw createError('Cannot delete the last active Super Admin.', 409);
    }
    await client.query('delete from public.profiles where id = $1', [userId]);
    await writeAdminAudit(client, actor, 'users.delete', 'profile', userId, current.rows[0], null);
    return { id: userId, deleted: true };
  });
}

export async function listAdminTasks() {
  const { rows } = await database().query(`${taskSelect()} order by t.created_at desc`);
  return rows.map(toTaskDto);
}

export async function createAdminTask(payload, actor) {
  const assigneeId = payload.assigneeUserId || payload.assignedTo;
  if (!assigneeId) throw createError('Please choose an employee for this task.');
  return withTransaction(async (client) => {
    const assignee = await client.query('select id, status from public.profiles where id = $1 limit 1', [assigneeId]);
    if (!assignee.rowCount) throw createError('Selected employee was not found.', 404);
    if (assignee.rows[0].status !== 'ACTIVE') throw createError('Selected employee is disabled and cannot receive tasks.', 409);
    const status = toDbTaskStatus(payload.status);
    const { rows } = await client.query(`
      insert into public.tasks (title, description, assigned_by, assigned_to, status, priority, due_at, completed_at)
      values ($1, $2, $3, $4, $5, $6, $7, case when $5 = 'DONE' then now() else null end)
      returning *
    `, [
      String(payload.title || 'New task').trim(),
      String(payload.description || '').trim() || null,
      actor.profileId || actor.id,
      assigneeId,
      status,
      toDbPriority(payload.priority),
      payload.dueDate || payload.dueAt || null
    ]);
    await writeAdminAudit(client, actor, 'tasks.create', 'task', rows[0].id, null, payload);
    const refreshed = await client.query(`${taskSelect('t.id = $1')} limit 1`, [rows[0].id]);
    return toTaskDto(refreshed.rows[0]);
  });
}

export async function updateAdminTask(taskId, payload, actor) {
  return withTransaction(async (client) => {
    const current = await client.query(`${taskSelect('t.id = $1')} limit 1`, [taskId]);
    if (!current.rowCount) throw createError('Task not found.', 404);
    let assigneeId = payload.assigneeUserId || payload.assignedTo || null;
    if (assigneeId) {
      const assignee = await client.query('select id, status from public.profiles where id = $1 limit 1', [assigneeId]);
      if (!assignee.rowCount) throw createError('Selected employee was not found.', 404);
      if (assignee.rows[0].status !== 'ACTIVE') throw createError('Selected employee is disabled and cannot receive tasks.', 409);
    }
    const status = payload.status ? toDbTaskStatus(payload.status) : null;
    await client.query(`
      update public.tasks set
        title = coalesce($2, title),
        description = coalesce($3, description),
        assigned_to = coalesce($4, assigned_to),
        status = coalesce($5::public.task_status, status),
        priority = coalesce($6::public.task_priority, priority),
        due_at = coalesce($7, due_at),
        completed_at = case when $5 = 'DONE' then coalesce(completed_at, now()) when $5 is not null and $5 <> 'DONE' then null else completed_at end,
        updated_at = now()
      where id = $1
    `, [
      taskId,
      payload.title ? String(payload.title).trim() : null,
      payload.description !== undefined ? String(payload.description || '').trim() : null,
      assigneeId,
      status,
      payload.priority ? toDbPriority(payload.priority) : null,
      payload.dueDate || payload.dueAt || null
    ]);
    await writeAdminAudit(client, actor, 'tasks.update', 'task', taskId, current.rows[0], payload);
    const updated = await client.query(`${taskSelect('t.id = $1')} limit 1`, [taskId]);
    return toTaskDto(updated.rows[0]);
  });
}

export async function listClients() {
  const { rows } = await database().query('select id, name, company_name, email, phone, status, created_at, updated_at from public.clients order by created_at desc, name asc');
  return rows;
}

export async function listEvents() {
  const { rows } = await database().query(`
    select e.id, e.name, e.location, e.event_date, e.status, e.created_at, e.updated_at, c.name as client_name
    from public.events e
    left join public.clients c on c.id = e.client_id
    order by e.event_date desc nulls last, e.created_at desc
  `);
  return rows;
}

export function listDepartments() {
  return [
    { id: 'dept-studio', name: 'Studio', key: 'studio', lead: 'Studio Admin', status: 'active' },
    { id: 'dept-account', name: 'Account Management', key: 'account_management', lead: 'Account Manager Admin', status: 'active' },
    { id: 'dept-management', name: 'Management', key: 'management', lead: 'Operations Manager', status: 'active' },
    { id: 'dept-it', name: 'IT', key: 'it', lead: 'Super Admin', status: 'active' }
  ];
}

async function readSettingJson(client, key) {
  const { rows } = await client.query('select value from public.system_settings where key = $1 limit 1', [key]);
  return rows[0]?.value || {};
}

async function writeSettingJson(client, key, value, actor) {
  await client.query(`
    insert into public.system_settings (key, category, value, updated_by, updated_at)
    values ($1, 'SECURITY', $2::jsonb, $3, now())
    on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()
  `, [key, JSON.stringify(value), actor?.profileId || actor?.id || null]);
}

export async function listManagedRoles() {
  const client = await database().connect();
  try {
    const customRoles = await readSettingJson(client, CUSTOM_ROLES_KEY);
    const overrides = await readSettingJson(client, SYSTEM_ROLE_OVERRIDES_KEY);
    return {
      ...getManagedRoles(),
      ...overrides,
      ...customRoles
    };
  } finally {
    client.release();
  }
}

function normalizeManagedRole(payload, options = {}) {
  const key = String(payload.key || payload.id || '').trim();
  if (!key) throw createError('Role key is required.');
  if (!/^[a-z0-9_]+$/.test(key)) throw createError('Role key can only contain lowercase letters, numbers, and underscores.');
  return {
    id: key,
    key,
    label: String(payload.label || key).trim(),
    portal: String(payload.portal || 'admin').trim(),
    dashboardPath: String(payload.dashboardPath || `/${payload.portal || 'admin'}/dashboard`).trim(),
    permissions: Array.isArray(payload.permissions) ? [...new Set(payload.permissions)] : [],
    inherits: Array.isArray(payload.inherits) ? [...new Set(payload.inherits)] : [],
    isSystem: Boolean(options.isSystem),
    status: payload.status === 'disabled' ? 'disabled' : 'active',
    updatedAt: new Date().toISOString().slice(0, 10),
    updatedBy: payload.updatedBy || 'admin@paradigm.it'
  };
}

export async function createManagedRole(payload, actor) {
  return withTransaction(async (client) => {
    const customRoles = await readSettingJson(client, CUSTOM_ROLES_KEY);
    const role = normalizeManagedRole({ ...payload, updatedBy: actor.email }, { isSystem: false });
    if (SYSTEM_ROLE_KEYS.has(role.key) || customRoles[role.key]) throw createError('Role key already exists.', 409);
    customRoles[role.key] = role;
    await writeSettingJson(client, CUSTOM_ROLES_KEY, customRoles, actor);
    await writeAdminAudit(client, actor, 'roles.create', 'role', null, null, role);
    return role;
  });
}

export async function updateManagedRole(roleKey, payload, actor) {
  return withTransaction(async (client) => {
    if (SYSTEM_ROLE_KEYS.has(roleKey)) {
      const overrides = await readSettingJson(client, SYSTEM_ROLE_OVERRIDES_KEY);
      const currentRole = (await listManagedRoles())[roleKey] || getManagedRoles()[roleKey];
      const role = normalizeManagedRole({ ...currentRole, ...payload, key: roleKey, updatedBy: actor.email }, { isSystem: true });
      overrides[roleKey] = role;
      await writeSettingJson(client, SYSTEM_ROLE_OVERRIDES_KEY, overrides, actor);
      await writeAdminAudit(client, actor, 'roles.update', 'role', null, currentRole, role);
      return role;
    }
    const customRoles = await readSettingJson(client, CUSTOM_ROLES_KEY);
    if (!customRoles[roleKey]) throw createError('Custom role not found.', 404);
    const role = normalizeManagedRole({ ...customRoles[roleKey], ...payload, key: roleKey, updatedBy: actor.email }, { isSystem: false });
    customRoles[roleKey] = role;
    await writeSettingJson(client, CUSTOM_ROLES_KEY, customRoles, actor);
    await writeAdminAudit(client, actor, 'roles.update', 'role', null, customRoles[roleKey], role);
    return role;
  });
}

export async function deleteManagedRole(roleKey, actor) {
  return withTransaction(async (client) => {
    if (SYSTEM_ROLE_KEYS.has(roleKey)) throw createError('System roles are protected and cannot be deleted.', 409);
    const customRoles = await readSettingJson(client, CUSTOM_ROLES_KEY);
    if (!customRoles[roleKey]) throw createError('Custom role not found.', 404);
    const deleted = customRoles[roleKey];
    delete customRoles[roleKey];
    await writeSettingJson(client, CUSTOM_ROLES_KEY, customRoles, actor);
    await writeAdminAudit(client, actor, 'roles.delete', 'role', null, deleted, null);
    return { id: roleKey, deleted: true };
  });
}

export async function listAuditLogs() {
  const { rows } = await database().query(`
    select id, actor_user_id as "actorUserId", action, entity_type as resource, 'info' as status,
      coalesce(new_values->>'detail', '') as detail, created_at as "occurredAt"
    from public.audit_logs
    order by created_at desc
    limit 500
  `);
  return rows;
}

async function writeAdminAudit(client, actor, action, entityType, entityId = null, oldValues = null, newValues = null) {
  await client.query(`
    insert into public.audit_logs (actor_user_id, action, entity_type, entity_id, old_values, new_values)
    values ($1, $2, $3, $4, $5::jsonb, $6::jsonb)
  `, [
    actor?.profileId || actor?.id || null,
    action,
    entityType,
    entityId,
    JSON.stringify(oldValues || null),
    JSON.stringify(newValues || null)
  ]);
}
