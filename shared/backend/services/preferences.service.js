import { insertRows, listRows, updateRows } from './localDatabase.service.js';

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
  const found = listRows('user_preferences', { filters: [{ column: 'userId', value: userId }], single: true }).data;
  if (found) return found;
  return insertRows('user_preferences', { userId, ...DEFAULTS, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }).data[0];
}

export function updatePreferences(userId, patch = {}) {
  if (patch.themePreference !== undefined && !THEMES.has(patch.themePreference)) throw failure('INVALID_THEME_PREFERENCE', 'Invalid theme preference.', [...THEMES]);
  if (patch.languagePreference !== undefined && !LANGUAGES.has(patch.languagePreference)) throw failure('INVALID_LANGUAGE_PREFERENCE', 'Invalid language preference.', [...LANGUAGES]);
  const current = getPreferences(userId);
  const allowed = ['themePreference', 'languagePreference', 'timezone', 'dateFormatPreference', 'notificationSoundEnabled'];
  const next = Object.fromEntries(Object.entries(patch).filter(([key]) => allowed.includes(key)));
  return updateRows('user_preferences', [{ column: 'id', value: current.id }], { ...next, updatedAt: new Date().toISOString() }).data[0];
}

export function getNotificationPreferences(userId) {
  return listRows('notification_preferences', { filters: [{ column: 'userId', value: userId }] }).data;
}

export function updateNotificationPreferences(userId, preferences) {
  if (!Array.isArray(preferences)) throw failure('INVALID_NOTIFICATION_PREFERENCES', 'Notification preferences must be an array.', []);
  return preferences.map((item) => {
    if (!item.notificationType) throw failure('INVALID_NOTIFICATION_TYPE', 'Notification type is required.', []);
    const current = listRows('notification_preferences', { filters: [{ column: 'userId', value: userId }, { column: 'notificationType', value: item.notificationType }], single: true }).data;
    const patch = { userId, notificationType: item.notificationType, inAppEnabled: item.inAppEnabled !== false, emailEnabled: Boolean(item.emailEnabled), updatedAt: new Date().toISOString() };
    return current ? updateRows('notification_preferences', [{ column: 'id', value: current.id }], patch).data[0] : insertRows('notification_preferences', patch).data[0];
  });
}
