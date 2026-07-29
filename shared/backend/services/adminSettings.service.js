import { getDatabasePool, withTransaction } from '../db/client.js';

const DEFAULT_TWO_FACTOR = {
  enabled: false,
  mode: 'email',
  requiredRoles: ['super_admin'],
  codeTtlMinutes: 10,
  issuerName: 'Paradigm'
};

const DEFAULT_PASSWORD_POLICY = {
  minLength: 10,
  requireUppercase: true,
  requireLowercase: true,
  requireNumber: true,
  requireSymbol: true,
  preventEmailParts: true,
  temporaryPasswordExpiryDays: 7,
  historyCount: 3
};

const DEFAULT_NOTIFICATION_SETTINGS = {
  inAppEnabled: true,
  emailEnabled: true,
  taskAssignments: true,
  announcements: true,
  securityAlerts: true,
  dailyDigest: false,
  digestHour: 9
};

const DEFAULT_EMAIL_TEMPLATES = [
  {
    id: 'task_assignment',
    name: 'Task assignment',
    subject: '{{modeLabel}}: {{taskTitle}}',
    html: '<p>Hello {{assigneeName}},</p><p>{{actorName}} assigned a task to you in Paradigm.</p><p><strong>{{taskTitle}}</strong></p><p>{{taskDescription}}</p><p>Please sign in to Paradigm to review the task details.</p>',
    text: 'Hello {{assigneeName}},\n\n{{actorName}} assigned a task to you in Paradigm.\n\nTask: {{taskTitle}}\n{{taskDescription}}\n\nPlease sign in to Paradigm to review the task details.',
    updatedAt: null
  },
  {
    id: 'two_factor_code',
    name: '2FA verification code',
    subject: 'Your Paradigm verification code',
    html: '<p>Hello {{name}},</p><p>Your Paradigm verification code is <strong>{{code}}</strong>.</p><p>This code expires in {{ttlMinutes}} minutes.</p>',
    text: 'Hello {{name}},\n\nYour Paradigm verification code is {{code}}.\n\nThis code expires in {{ttlMinutes}} minutes.',
    updatedAt: null
  }
];

const SETTING_META = {
  two_factor: { category: 'SECURITY', defaults: DEFAULT_TWO_FACTOR },
  password_policy: { category: 'SECURITY', defaults: DEFAULT_PASSWORD_POLICY },
  notification_settings: { category: 'NOTIFICATIONS', defaults: DEFAULT_NOTIFICATION_SETTINGS },
  email_templates: { category: 'NOTIFICATIONS', defaults: { templates: DEFAULT_EMAIL_TEMPLATES } }
};

function createError(message, status = 400, code = 'ADMIN_SETTINGS_ERROR') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  error.expose = true;
  return error;
}

function mergeSetting(key, value) {
  const defaults = SETTING_META[key]?.defaults || {};
  return { ...defaults, ...(value || {}) };
}

async function readLocalSetting(key) {
  const { listRows } = await import('./localDatabase.service.js');
  const row = listRows('app_settings', { filters: [{ column: 'key', value: key }], single: true }).data;
  if (!row?.value) return mergeSetting(key, {});
  try {
    return mergeSetting(key, JSON.parse(row.value));
  } catch (_error) {
    return mergeSetting(key, {});
  }
}

async function writeLocalSetting(key, value) {
  const { upsertRow } = await import('./localDatabase.service.js');
  const normalized = mergeSetting(key, value);
  upsertRow('app_settings', { key, value: JSON.stringify(normalized) }, 'key');
  return normalized;
}

async function readPostgresSetting(key) {
  const pool = getDatabasePool();
  if (!pool) return mergeSetting(key, {});
  const { rows } = await pool.query('select value from public.system_settings where key = $1 limit 1', [key]);
  return mergeSetting(key, rows[0]?.value || {});
}

async function writePostgresSetting(key, value, actor) {
  const pool = getDatabasePool();
  if (!pool) return mergeSetting(key, value);
  const normalized = mergeSetting(key, value);
  await withTransaction(async (client) => {
    await client.query(`
      insert into public.system_settings (key, category, value, updated_by, updated_at)
      values ($1, $2, $3::jsonb, $4, now())
      on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()
    `, [key, SETTING_META[key].category, JSON.stringify(normalized), actor?.profileId || actor?.id || null]);
  });
  return normalized;
}

export async function getAdminSetting(key) {
  if (!SETTING_META[key]) throw createError('Unknown admin setting.', 404, 'ADMIN_SETTING_NOT_FOUND');
  return process.env.NODE_ENV === 'production' ? readPostgresSetting(key) : await readLocalSetting(key);
}

export async function updateAdminSetting(key, payload, actor) {
  if (!SETTING_META[key]) throw createError('Unknown admin setting.', 404, 'ADMIN_SETTING_NOT_FOUND');
  return process.env.NODE_ENV === 'production' ? writePostgresSetting(key, payload, actor) : await writeLocalSetting(key, payload);
}

export async function getSecurityOverview() {
  const [twoFactor, passwordPolicy, notifications, emailTemplates] = await Promise.all([
    getAdminSetting('two_factor'),
    getAdminSetting('password_policy'),
    getAdminSetting('notification_settings'),
    getAdminSetting('email_templates')
  ]);
  return {
    twoFactorEnabled: Boolean(twoFactor.enabled),
    twoFactorMode: twoFactor.mode,
    passwordMinLength: passwordPolicy.minLength,
    passwordComplexity: [
      passwordPolicy.requireUppercase,
      passwordPolicy.requireLowercase,
      passwordPolicy.requireNumber,
      passwordPolicy.requireSymbol
    ].filter(Boolean).length >= 3 ? 'strong' : 'custom',
    notificationChannels: {
      inApp: Boolean(notifications.inAppEnabled),
      email: Boolean(notifications.emailEnabled)
    },
    emailTemplateCount: emailTemplates.templates?.length || 0
  };
}

export async function getEmailTemplate(templateId) {
  const settings = await getAdminSetting('email_templates');
  return (settings.templates || []).find((template) => template.id === templateId) || DEFAULT_EMAIL_TEMPLATES.find((template) => template.id === templateId);
}

export async function updateEmailTemplate(templateId, payload, actor) {
  const settings = await getAdminSetting('email_templates');
  const templates = settings.templates || [];
  const current = templates.find((template) => template.id === templateId);
  const next = {
    ...(current || { id: templateId, name: payload.name || templateId }),
    ...payload,
    id: templateId,
    updatedAt: new Date().toISOString()
  };
  return updateAdminSetting('email_templates', {
    templates: current
      ? templates.map((template) => (template.id === templateId ? next : template))
      : [...templates, next]
  }, actor);
}

export function validatePasswordAgainstPolicy(password, policy, user = {}) {
  const value = String(password || '');
  const failures = [];
  if (value.length < Number(policy.minLength || 0)) failures.push(`Use at least ${policy.minLength} characters.`);
  if (policy.requireUppercase && !/[A-Z]/.test(value)) failures.push('Add an uppercase letter.');
  if (policy.requireLowercase && !/[a-z]/.test(value)) failures.push('Add a lowercase letter.');
  if (policy.requireNumber && !/[0-9]/.test(value)) failures.push('Add a number.');
  if (policy.requireSymbol && !/[^A-Za-z0-9]/.test(value)) failures.push('Add a symbol.');
  if (policy.preventEmailParts && user.email) {
    const local = String(user.email).split('@')[0]?.toLowerCase();
    if (local && local.length >= 3 && value.toLowerCase().includes(local)) failures.push('Do not include the email username.');
  }
  return { valid: failures.length === 0, failures };
}
