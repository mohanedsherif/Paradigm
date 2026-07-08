import crypto from 'crypto';
import { deleteRows, listRows, upsertRow } from './localDatabase.service.js';
import { createSyncJob } from './mediaCrud.service.js';
import { env } from '../config/env.js';

const CONNECTION_SETTING_KEY = 'onedrive_connection';
const STATE_SETTING_KEY = 'onedrive_oauth_state';

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function getRedirectUri() {
  return env.oneDriveRedirectUri || `${env.publicApiUrl}/api/integrations/onedrive/callback`;
}

function getTokenEndpoint() {
  return `https://login.microsoftonline.com/${encodeURIComponent(env.oneDriveTenantId)}/oauth2/v2.0/token`;
}

function getAuthorizeEndpoint() {
  return `https://login.microsoftonline.com/${encodeURIComponent(env.oneDriveTenantId)}/oauth2/v2.0/authorize`;
}

function requireOneDriveConfig() {
  if (!env.oneDriveClientId || !env.oneDriveClientSecret) {
    throw createError(
      'OneDrive is not configured yet. Add ONEDRIVE_CLIENT_ID and ONEDRIVE_CLIENT_SECRET on the backend first.',
      400
    );
  }
}

function getSetting(key) {
  return listRows('app_settings', {
    filters: [{ column: 'key', value: key }],
    single: true
  }).data;
}

function setSetting(key, value) {
  return upsertRow(
    'app_settings',
    {
      key,
      value: JSON.stringify(value)
    },
    'key'
  ).data[0];
}

function deleteSetting(key) {
  return deleteRows('app_settings', [{ column: 'key', value: key }]).data;
}

function readJsonSetting(key) {
  const row = getSetting(key);

  if (!row?.value) {
    return null;
  }

  try {
    return JSON.parse(row.value);
  } catch (_error) {
    return null;
  }
}

function toConnectionSummary(connection) {
  if (!connection) {
    return {
      provider: 'OneDrive',
      connected: false,
      status: 'not_connected'
    };
  }

  return {
    provider: 'OneDrive',
    connected: true,
    status: 'connected',
    connectedAt: connection.connectedAt,
    expiresAt: connection.expiresAt,
    scope: connection.scope,
    account: connection.account,
    drive: connection.drive
  };
}

async function requestMicrosoftToken(code) {
  const response = await fetch(getTokenEndpoint(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.oneDriveClientId,
      client_secret: env.oneDriveClientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: getRedirectUri()
    })
  });

  const payload = await response.json();

  if (!response.ok) {
    const details = payload.error_description || payload.error || 'Token exchange failed.';
    throw createError(`Microsoft token exchange failed: ${details}`, 502);
  }

  return payload;
}

async function requestMicrosoftProfile(accessToken) {
  const headers = { Authorization: `Bearer ${accessToken}` };

  const [profileResponse, driveResponse] = await Promise.all([
    fetch('https://graph.microsoft.com/v1.0/me?$select=displayName,userPrincipalName', { headers }),
    fetch('https://graph.microsoft.com/v1.0/me/drive?$select=id,driveType,webUrl', { headers })
  ]);

  const [profilePayload, drivePayload] = await Promise.all([
    profileResponse.json(),
    driveResponse.json()
  ]);

  if (!profileResponse.ok) {
    const details = profilePayload.error?.message || 'Unable to read Microsoft profile.';
    throw createError(`Microsoft Graph profile request failed: ${details}`, 502);
  }

  if (!driveResponse.ok) {
    const details = drivePayload.error?.message || 'Unable to read OneDrive details.';
    throw createError(`Microsoft Graph drive request failed: ${details}`, 502);
  }

  return {
    account: {
      displayName: profilePayload.displayName || 'Microsoft user',
      email: profilePayload.userPrincipalName || ''
    },
    drive: {
      id: drivePayload.id,
      driveType: drivePayload.driveType,
      webUrl: drivePayload.webUrl
    }
  };
}

function buildFrontendRedirect(result, message = '') {
  const url = new URL(env.frontendUrl);
  url.searchParams.set('onedrive', result);

  if (message) {
    url.searchParams.set('message', message);
  }

  return url.toString();
}

export function getOneDriveFailureRedirect(message) {
  return buildFrontendRedirect('error', message);
}

export function getOneDriveConnection() {
  return toConnectionSummary(readJsonSetting(CONNECTION_SETTING_KEY));
}

export function getOneDriveAuthorizeUrl() {
  requireOneDriveConfig();

  const state = crypto.randomBytes(24).toString('hex');
  setSetting(STATE_SETTING_KEY, { state, createdAt: new Date().toISOString() });

  const url = new URL(getAuthorizeEndpoint());
  url.searchParams.set('client_id', env.oneDriveClientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', getRedirectUri());
  url.searchParams.set('response_mode', 'query');
  url.searchParams.set('scope', env.oneDriveScopes);
  url.searchParams.set('state', state);

  return url.toString();
}

export async function completeOneDriveAuthorization({ code, state, error, errorDescription }) {
  if (error) {
    return buildFrontendRedirect('error', errorDescription || error);
  }

  if (!code || !state) {
    throw createError('Missing OneDrive authorization code or state.', 400);
  }

  const pendingState = readJsonSetting(STATE_SETTING_KEY);

  if (!pendingState?.state || pendingState.state !== state) {
    throw createError('OneDrive sign-in state did not match. Please try connecting again.', 400);
  }

  const tokenPayload = await requestMicrosoftToken(code);
  const microsoftProfile = await requestMicrosoftProfile(tokenPayload.access_token);
  const expiresAt = new Date(Date.now() + Number(tokenPayload.expires_in || 0) * 1000).toISOString();

  setSetting(CONNECTION_SETTING_KEY, {
    provider: 'OneDrive',
    connectedAt: new Date().toISOString(),
    expiresAt,
    scope: tokenPayload.scope,
    accessToken: tokenPayload.access_token,
    refreshToken: tokenPayload.refresh_token || '',
    account: microsoftProfile.account,
    drive: microsoftProfile.drive
  });

  deleteSetting(STATE_SETTING_KEY);

  createSyncJob({
    source: 'OneDrive',
    status: 'completed',
    tone: 'blue',
    title: 'OneDrive connected',
    detail: `${microsoftProfile.account.displayName} connected a OneDrive workspace.`,
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    processedCount: 1
  });

  return buildFrontendRedirect('connected');
}

export function disconnectOneDrive() {
  const current = readJsonSetting(CONNECTION_SETTING_KEY);

  deleteSetting(CONNECTION_SETTING_KEY);
  deleteSetting(STATE_SETTING_KEY);

  createSyncJob({
    source: 'OneDrive',
    status: 'completed',
    tone: 'amber',
    title: 'OneDrive disconnected',
    detail: current?.account?.displayName
      ? `${current.account.displayName} disconnected the OneDrive workspace.`
      : 'The OneDrive workspace connection was removed.',
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    processedCount: 0
  });

  return { disconnected: true };
}
