import { env } from '../config/env.js';
import { deleteRows, listRows, upsertRow } from './localDatabase.service.js';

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
  return listRows('app_settings', {
    filters: [{ column: 'key', value: key }],
    single: true
  }).data;
}

function readStoredValue(key) {
  return normalizeValue(readStoredSetting(key)?.value || '');
}

function writeStoredValue(key, value) {
  const normalized = normalizeValue(value);

  if (!normalized) {
    deleteRows('app_settings', [{ column: 'key', value: key }]);
    return null;
  }

  return upsertRow('app_settings', { key, value: normalized }, 'key').data[0];
}

export function getMicrosoftIntegrationConfig() {
  return {
    clientId: readStoredValue(MICROSOFT_SETTING_KEYS.clientId) || env.oneDriveClientId,
    tenantId: readStoredValue(MICROSOFT_SETTING_KEYS.tenantId) || env.oneDriveTenantId,
    clientSecret: readStoredValue(MICROSOFT_SETTING_KEYS.clientSecret) || env.oneDriveClientSecret,
    redirectUri: readStoredValue(MICROSOFT_SETTING_KEYS.redirectUri) || env.oneDriveRedirectUri,
    graphBaseUrl: readStoredValue(MICROSOFT_SETTING_KEYS.graphBaseUrl) || env.graphBaseUrl,
    scopes: readStoredValue(MICROSOFT_SETTING_KEYS.scopes) || env.oneDriveScopes,
    mailSender: readStoredValue(MICROSOFT_SETTING_KEYS.mailSender) || env.microsoftMailSender
  };
}

export function getMicrosoftIntegrationSettings() {
  const config = getMicrosoftIntegrationConfig();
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
    readyForOneDrive: Boolean(config.clientId && config.clientSecret),
    readyForMail: Boolean(config.clientId && config.clientSecret && config.tenantId && config.mailSender),
    missing
  };
}

export function updateMicrosoftIntegrationSettings(payload = {}) {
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
    writeStoredValue(MICROSOFT_SETTING_KEYS.clientSecret, payload.clientSecret);
  }

  if (payload.clearClientSecret === true) {
    deleteRows('app_settings', [{ column: 'key', value: MICROSOFT_SETTING_KEYS.clientSecret }]);
  }

  return getMicrosoftIntegrationSettings();
}
