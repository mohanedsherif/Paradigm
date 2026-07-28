import { env } from '../config/env.js';
import { deleteRows, listRows, upsertRow } from './localDatabase.service.js';
import { decryptSensitiveValue, encryptSensitiveValue, getSensitiveStorageStatus } from './secureValue.service.js';

const MICROSOFT_SETTING_KEYS = {
  clientId: 'azure_client_id',
  tenantId: 'azure_tenant_id',
  clientSecret: 'azure_client_secret',
  redirectUri: 'azure_redirect_uri',
  graphBaseUrl: 'graph_base_url',
  scopes: 'azure_scopes',
  mailSender: 'azure_mail_sender'
};

function normalizeValue(value) {
  return String(value || '').trim();
}

function readStoredSetting(key) {
  if (process.env.NODE_ENV === 'production') return null;
  return listRows('app_settings', {
    filters: [{ column: 'key', value: key }],
    single: true
  }).data;
}

function readStoredValue(key, { sensitive = false } = {}) {
  const value = normalizeValue(readStoredSetting(key)?.value || '');
  return sensitive && value ? decryptSensitiveValue(value) : value;
}

function writeStoredValue(key, value, { sensitive = false } = {}) {
  if (process.env.NODE_ENV === 'production') return null;
  const normalized = normalizeValue(value);

  if (!normalized) {
    deleteRows('app_settings', [{ column: 'key', value: key }]);
    return null;
  }

  return upsertRow('app_settings', { key, value: sensitive ? encryptSensitiveValue(normalized) : normalized }, 'key').data[0];
}

export function getMicrosoftIntegrationConfig() {
  return {
    clientId: readStoredValue(MICROSOFT_SETTING_KEYS.clientId) || env.oneDriveClientId,
    tenantId: readStoredValue(MICROSOFT_SETTING_KEYS.tenantId) || env.oneDriveTenantId,
    clientSecret: readStoredValue(MICROSOFT_SETTING_KEYS.clientSecret, { sensitive: true }) || env.oneDriveClientSecret,
    redirectUri: readStoredValue(MICROSOFT_SETTING_KEYS.redirectUri) || env.oneDriveRedirectUri,
    graphBaseUrl: readStoredValue(MICROSOFT_SETTING_KEYS.graphBaseUrl) || env.graphBaseUrl,
    scopes: readStoredValue(MICROSOFT_SETTING_KEYS.scopes) || env.oneDriveScopes,
    mailSender: readStoredValue(MICROSOFT_SETTING_KEYS.mailSender) || env.microsoftMailSender
  };
}

export function getMicrosoftIntegrationSettings() {
  const config = getMicrosoftIntegrationConfig();
  const clientSecretRow = readStoredSetting(MICROSOFT_SETTING_KEYS.clientSecret);
  const missing = [
    ['clientId', 'Azure Client ID'],
    ['tenantId', 'Azure Tenant ID'],
    ['graphBaseUrl', 'Graph Base URL']
  ].filter(([key]) => !config[key]).map(([, label]) => label);

  return {
    provider: 'microsoft',
    clientId: config.clientId,
    tenantId: config.tenantId,
    redirectUri: config.redirectUri,
    graphBaseUrl: config.graphBaseUrl,
    scopes: config.scopes,
    mailSender: config.mailSender,
    hasClientSecret: Boolean(config.clientSecret),
    secretStorage: getSensitiveStorageStatus(clientSecretRow?.value),
    readyForOneDrive: Boolean(config.clientId && config.clientSecret),
    readyForMail: Boolean(config.clientId && config.clientSecret && config.tenantId && config.mailSender),
    missing
  };
}

export function updateMicrosoftIntegrationSettings(payload = {}) {
  if (process.env.NODE_ENV === 'production') {
    return getMicrosoftIntegrationSettings();
  }

  const updates = {
    [MICROSOFT_SETTING_KEYS.clientId]: payload.clientId,
    [MICROSOFT_SETTING_KEYS.tenantId]: payload.tenantId,
    [MICROSOFT_SETTING_KEYS.redirectUri]: payload.redirectUri,
    [MICROSOFT_SETTING_KEYS.graphBaseUrl]: payload.graphBaseUrl,
    [MICROSOFT_SETTING_KEYS.scopes]: payload.scopes,
    [MICROSOFT_SETTING_KEYS.mailSender]: payload.mailSender
  };

  Object.entries(updates).forEach(([key, value]) => {
    if (value !== undefined) {
      writeStoredValue(key, value);
    }
  });

  if (typeof payload.clientSecret === 'string' && payload.clientSecret.trim()) {
    writeStoredValue(MICROSOFT_SETTING_KEYS.clientSecret, payload.clientSecret, { sensitive: true });
  }

  if (payload.clearClientSecret === true) {
    deleteRows('app_settings', [{ column: 'key', value: MICROSOFT_SETTING_KEYS.clientSecret }]);
  }

  return getMicrosoftIntegrationSettings();
}

export function migrateMicrosoftIntegrationSecrets() {
  if (process.env.NODE_ENV === 'production') {
    return { migrated: 0, secretStorage: getSensitiveStorageStatus('') };
  }

  const row = readStoredSetting(MICROSOFT_SETTING_KEYS.clientSecret);
  if (!row?.value) return { migrated: 0, secretStorage: getSensitiveStorageStatus('') };
  if (!getSensitiveStorageStatus(row.value).needsMigration) return { migrated: 0, secretStorage: getSensitiveStorageStatus(row.value) };
  writeStoredValue(MICROSOFT_SETTING_KEYS.clientSecret, row.value, { sensitive: true });
  const migrated = readStoredSetting(MICROSOFT_SETTING_KEYS.clientSecret)?.value;
  return { migrated: 1, secretStorage: getSensitiveStorageStatus(migrated) };
}
