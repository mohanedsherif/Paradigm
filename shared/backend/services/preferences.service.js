import { insertRows, listRows, updateRows } from './localDatabase.service.js';
import { getDatabasePool } from '../db/client.js';

export const THEMES = new Set(['LIGHT', 'DARK', 'SYSTEM']);
export const LANGUAGES = new Set(['en', 'ar']);
const DEFAULTS = { themePreference: 'SYSTEM', languagePreference: 'en', timezone: 'Africa/Cairo', dateFormatPreference: 'locale', notificationSoundEnabled: true };

function failure(code, message, allowedValues) {
  const error = new Error(message);
  error.status = 400;
  error.code = code;
  error.details = { allowedValues };
  return error;
}

export function getPreferences(userId) {
  if (process.env.NODE_ENV === 'production') return getPostgresPreferences(userId);
  const id = localUserId(userId);
  const found = listRows('user_preferences', { filters: [{ column: 'userId', value: id }], single: true }).data;
  if (found) return found;
  return insertRows('user_preferences', { userId: id, ...DEFAULTS, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }).data[0];
}

export function updatePreferences(userId, patch = {}) {
  if (process.env.NODE_ENV === 'production') return updatePostgresPreferences(userId, patch);
  if (patch.themePreference !== undefined && !THEMES.has(patch.themePreference)) throw failure('INVALID_THEME_PREFERENCE', 'Invalid theme preference.', [...THEMES]);
  if (patch.languagePreference !== undefined && !LANGUAGES.has(patch.languagePreference)) throw failure('INVALID_LANGUAGE_PREFERENCE', 'Invalid language preference.', [...LANGUAGES]);
  const current = getPreferences(userId);
  const allowed = ['themePreference', 'languagePreference', 'timezone', 'dateFormatPreference', 'notificationSoundEnabled'];
  const next = Object.fromEntries(Object.entries(patch).filter(([key]) => allowed.includes(key)));
  return updateRows('user_preferences', [{ column: 'id', value: current.id }], { ...next, updatedAt: new Date().toISOString() }).data[0];
}

export function getNotificationPreferences(userId) {
  if (process.env.NODE_ENV === 'production') return getPostgresNotificationPreferences(userId);
  return listRows('notification_preferences', { filters: [{ column: 'userId', value: userId }] }).data;
}

export function updateNotificationPreferences(userId, preferences) {
  if (process.env.NODE_ENV === 'production') return updatePostgresNotificationPreferences(userId, preferences);
  if (!Array.isArray(preferences)) throw failure('INVALID_NOTIFICATION_PREFERENCES', 'Notification preferences must be an array.', []);
  return preferences.map((item) => {
    if (!item.notificationType) throw failure('INVALID_NOTIFICATION_TYPE', 'Notification type is required.', []);
    const current = listRows('notification_preferences', { filters: [{ column: 'userId', value: userId }, { column: 'notificationType', value: item.notificationType }], single: true }).data;
    const patch = { userId, notificationType: item.notificationType, inAppEnabled: item.inAppEnabled !== false, emailEnabled: Boolean(item.emailEnabled), updatedAt: new Date().toISOString() };
    return current ? updateRows('notification_preferences', [{ column: 'id', value: current.id }], patch).data[0] : insertRows('notification_preferences', patch).data[0];
  });
}

function database() {
  const db = getDatabasePool();
  if (!db) {
    const error = new Error('PostgreSQL/Supabase persistence is required for user preferences.');
    error.status = 503;
    error.code = 'PREFERENCES_DATABASE_UNAVAILABLE';
    throw error;
  }
  return db;
}

function profileId(user) {
  return user?.profileId || user?.id || user;
}

function localUserId(user) {
  return user?.legacyUserId || user?.id || user;
}

function settingKey(userId) {
  return `user_preferences:${profileId(userId)}`;
}

function normalizePreferences(value = {}) {
  return {
    ...DEFAULTS,
    ...value,
    themePreference: THEMES.has(value.themePreference) ? value.themePreference : DEFAULTS.themePreference,
    languagePreference: LANGUAGES.has(value.languagePreference) ? value.languagePreference : DEFAULTS.languagePreference
  };
}

async function getPostgresPreferences(userId) {
  const id = profileId(userId);
  const { rows } = await database().query('select value, created_at, updated_at from public.system_settings where key = $1 limit 1', [settingKey(id)]);
  const row = rows[0];
  return {
    id: settingKey(id),
    userId: id,
    ...normalizePreferences(row?.value || {}),
    createdAt: row?.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null
  };
}

async function updatePostgresPreferences(userId, patch = {}) {
  if (patch.themePreference !== undefined && !THEMES.has(patch.themePreference)) throw failure('INVALID_THEME_PREFERENCE', 'Invalid theme preference.', [...THEMES]);
  if (patch.languagePreference !== undefined && !LANGUAGES.has(patch.languagePreference)) throw failure('INVALID_LANGUAGE_PREFERENCE', 'Invalid language preference.', [...LANGUAGES]);
  const current = await getPostgresPreferences(userId);
  const allowed = ['themePreference', 'languagePreference', 'timezone', 'dateFormatPreference', 'notificationSoundEnabled'];
  const next = normalizePreferences({
    ...current,
    ...Object.fromEntries(Object.entries(patch).filter(([key]) => allowed.includes(key)))
  });
  const id = profileId(userId);
  const { rows } = await database().query(`
    insert into public.system_settings (key, category, value, updated_by, updated_at)
    values ($1, 'LOCALIZATION', $2::jsonb, $3, now())
    on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()
    returning value, created_at, updated_at
  `, [settingKey(id), JSON.stringify(next), id]);
  return {
    id: settingKey(id),
    userId: id,
    ...normalizePreferences(rows[0]?.value || next),
    createdAt: rows[0]?.created_at ? new Date(rows[0].created_at).toISOString() : null,
    updatedAt: rows[0]?.updated_at ? new Date(rows[0].updated_at).toISOString() : null
  };
}

async function getPostgresNotificationPreferences(userId) {
  const id = profileId(userId);
  const { rows } = await database().query('select * from public.notification_preferences where user_id = $1 limit 1', [id]);
  const row = rows[0];
  if (!row) return [];
  return [
    { userId: id, notificationType: 'task_assignment', inAppEnabled: row.task_assignment, emailEnabled: row.email_enabled },
    { userId: id, notificationType: 'task_update', inAppEnabled: row.task_update, emailEnabled: row.email_enabled },
    { userId: id, notificationType: 'deadline_reminder', inAppEnabled: row.deadline_reminder, emailEnabled: row.email_enabled },
    { userId: id, notificationType: 'announcement', inAppEnabled: row.announcement, emailEnabled: row.email_enabled }
  ];
}

async function updatePostgresNotificationPreferences(userId, preferences) {
  if (!Array.isArray(preferences)) throw failure('INVALID_NOTIFICATION_PREFERENCES', 'Notification preferences must be an array.', []);
  const id = profileId(userId);
  const patch = { in_app_enabled: true, email_enabled: false, task_assignment: true, task_update: true, deadline_reminder: true, announcement: true };
  for (const item of preferences) {
    if (!item.notificationType) throw failure('INVALID_NOTIFICATION_TYPE', 'Notification type is required.', []);
    const column = String(item.notificationType).replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
    if (['task_assignment', 'task_update', 'deadline_reminder', 'announcement'].includes(column)) {
      patch[column] = item.inAppEnabled !== false;
    }
    if (item.emailEnabled !== undefined) patch.email_enabled = Boolean(item.emailEnabled);
  }
  await database().query(`
    insert into public.notification_preferences (user_id, in_app_enabled, email_enabled, task_assignment, task_update, deadline_reminder, announcement, updated_at)
    values ($1, $2, $3, $4, $5, $6, $7, now())
    on conflict (user_id) do update set
      in_app_enabled = excluded.in_app_enabled,
      email_enabled = excluded.email_enabled,
      task_assignment = excluded.task_assignment,
      task_update = excluded.task_update,
      deadline_reminder = excluded.deadline_reminder,
      announcement = excluded.announcement,
      updated_at = now()
  `, [id, patch.in_app_enabled, patch.email_enabled, patch.task_assignment, patch.task_update, patch.deadline_reminder, patch.announcement]);
  return getPostgresNotificationPreferences(id);
}
