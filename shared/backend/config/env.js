import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../../..');

function parseEnvFile(contents) {
  return contents.split(/\r?\n/).reduce((values, line) => {
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith('#')) {
      return values;
    }

    const separatorIndex = trimmed.indexOf('=');
    if (separatorIndex === -1) {
      return values;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    const rawValue = trimmed.slice(separatorIndex + 1).trim();
    const quoted =
      (rawValue.startsWith('"') && rawValue.endsWith('"')) ||
      (rawValue.startsWith("'") && rawValue.endsWith("'"));

    values[key] = quoted ? rawValue.slice(1, -1) : rawValue;
    return values;
  }, {});
}

function loadEnvFiles() {
  const candidates = [
    path.join(projectRoot, '.env'),
    path.join(projectRoot, '.env.local')
  ];

  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) {
      continue;
    }

    const values = parseEnvFile(fs.readFileSync(candidate, 'utf8'));

    for (const [key, value] of Object.entries(values)) {
      if (key === 'NODE_ENV') {
        continue;
      }

      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  }
}

if (process.env.NODE_ENV !== 'production') loadEnvFiles();

// A production process with no DATABASE_URL silently falls back to ephemeral,
// per-instance persistence elsewhere in the stack (see dataStore.service.js).
// Refuse to start rather than let that happen invisibly behind a passing
// healthcheck.
if (process.env.NODE_ENV === 'production' && !process.env.DATABASE_URL) {
  console.error(
    'FATAL: NODE_ENV=production requires DATABASE_URL to be set. Refusing to start against ephemeral/local persistence in production.'
  );
  process.exit(1);
}

// Single source of truth for "should this process talk to Postgres or the
// ephemeral local/JSON fallback": keyed on DATABASE_URL presence, never on
// NODE_ENV alone. Every service that branches between a Postgres-backed path
// and a local/in-memory path should import this instead of re-checking
// NODE_ENV, so a misconfigured NODE_ENV can't silently strand a real
// DATABASE_URL-backed deployment on ephemeral storage.
export const usingPostgres = Boolean(process.env.DATABASE_URL);

export const env = {
  // Keep the default aligned with the Vite development proxy and local API client.
  // Hosted platforms provide PORT explicitly.
  port: Number(process.env.PORT) || 3001,
  host: process.env.HOST || '0.0.0.0',
  frontendDist: path.resolve(__dirname, '../../../frontend/dist'),
  frontendUrl: process.env.FRONTEND_URL || 'https://paradigm-frontend-production.up.railway.app',
  publicApiUrl: process.env.PUBLIC_API_URL || 'https://paradigm-backend-production.up.railway.app',
  databaseUrl: process.env.DATABASE_URL || '',
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY || '',
  // Server-only. Never serialize this value or pass it to frontend code.
  supabaseSecretKey: process.env.SUPABASE_SECRET_KEY || '',
  supabaseJwksUrl: process.env.SUPABASE_JWKS_URL || '',
  secureStorageKey: process.env.STORAGE_ENCRYPTION_KEY || process.env.APP_ENCRYPTION_KEY || '',
  auth: {
    sessionTtlMs: Number(process.env.AUTH_SESSION_TTL_MS) || 8 * 60 * 60 * 1000,
    rememberSessionTtlMs: Number(process.env.AUTH_REMEMBER_SESSION_TTL_MS) || 30 * 24 * 60 * 60 * 1000,
    sessionCookieName: process.env.AUTH_SESSION_COOKIE_NAME || 'paradigm_session',
    cookieSecure: process.env.AUTH_COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production',
    cookieSameSite: process.env.AUTH_COOKIE_SAME_SITE || (process.env.NODE_ENV === 'production' ? 'none' : 'lax'),
    loginMaxAttempts: Number(process.env.AUTH_LOGIN_MAX_ATTEMPTS) || 5,
    loginWindowMs: Number(process.env.AUTH_LOGIN_WINDOW_MS) || 15 * 60 * 1000,
    loginBlockMs: Number(process.env.AUTH_LOGIN_BLOCK_MS) || 15 * 60 * 1000,
    loginIpMaxAttempts: Number(process.env.AUTH_LOGIN_IP_MAX_ATTEMPTS) || 10,
    twoFactorIpMaxAttempts: Number(process.env.AUTH_2FA_IP_MAX_ATTEMPTS) || 20
  },
  oneDriveClientId: process.env.AZURE_CLIENT_ID || process.env.ONEDRIVE_CLIENT_ID || '',
  oneDriveClientSecret: process.env.AZURE_CLIENT_SECRET || process.env.ONEDRIVE_CLIENT_SECRET || '',
  oneDriveTenantId: process.env.AZURE_TENANT_ID || process.env.ONEDRIVE_TENANT_ID || 'common',
  oneDriveScopes:
    process.env.ONEDRIVE_SCOPES || process.env.AZURE_SCOPES || 'Files.ReadWrite.All offline_access User.Read',
  oneDriveRedirectUri: process.env.AZURE_REDIRECT_URI || process.env.ONEDRIVE_REDIRECT_URI || '',
  graphBaseUrl: process.env.MICROSOFT_GRAPH_BASE_URL || process.env.GRAPH_BASE_URL || 'https://graph.microsoft.com/v1.0',
  microsoftMailSender: process.env.AZURE_MAIL_SENDER || process.env.MICROSOFT_MAIL_SENDER || '',
  microsoft: {
    tenantId: process.env.MICROSOFT_TENANT_ID || process.env.AZURE_TENANT_ID || process.env.ONEDRIVE_TENANT_ID || '',
    clientId: process.env.MICROSOFT_CLIENT_ID || process.env.AZURE_CLIENT_ID || process.env.ONEDRIVE_CLIENT_ID || '',
    clientSecret: process.env.MICROSOFT_CLIENT_SECRET || process.env.AZURE_CLIENT_SECRET || process.env.ONEDRIVE_CLIENT_SECRET || '',
    clientCertificatePath: process.env.MICROSOFT_CLIENT_CERTIFICATE_PATH || '',
    clientCertificateThumbprint: process.env.MICROSOFT_CLIENT_CERTIFICATE_THUMBPRINT || '',
    siteHostname: process.env.MICROSOFT_SITE_HOSTNAME || '',
    sitePath: process.env.MICROSOFT_SITE_PATH || '',
    siteId: process.env.MICROSOFT_SITE_ID || '',
    driveId: process.env.MICROSOFT_DRIVE_ID || '',
    libraryName: process.env.MICROSOFT_LIBRARY_NAME || '',
    rootFolderName: process.env.MICROSOFT_ROOT_FOLDER_NAME || 'Paradigm-Studio',
    graphBaseUrl: process.env.MICROSOFT_GRAPH_BASE_URL || process.env.GRAPH_BASE_URL || 'https://graph.microsoft.com/v1.0',
    authMode: process.env.MICROSOFT_AUTH_MODE || 'client_secret'
  },
  oneDriveUpload: {
    mode: process.env.ONEDRIVE_UPLOAD_MODE || 'direct_upload_session',
    chunkSizeBytes: Number(process.env.ONEDRIVE_UPLOAD_CHUNK_SIZE_BYTES) || 10 * 1024 * 1024,
    maxConcurrentUploads: Number(process.env.ONEDRIVE_MAX_CONCURRENT_UPLOADS) || 3,
    requestTimeoutMs: Number(process.env.ONEDRIVE_REQUEST_TIMEOUT_MS) || 60_000,
    maxRetries: Number(process.env.ONEDRIVE_MAX_RETRIES) || 5,
    dryRun: process.env.ONEDRIVE_DRY_RUN === 'true'
  },
  clip: {
    endpoint: process.env.CLIP_EMBEDDING_ENDPOINT || '',
    port: Number(process.env.CLIP_EMBEDDING_PORT) || null,
    apiKey: process.env.CLIP_EMBEDDING_API_KEY || '',
    modelName: process.env.CLIP_EMBEDDING_MODEL_NAME || 'open_clip',
    modelVersion: process.env.CLIP_EMBEDDING_MODEL_VERSION || 'ViT-L-14:openai',
    embeddingSpace: process.env.CLIP_EMBEDDING_SPACE || 'ViT-L-14:openai',
    dimensions: Number(process.env.CLIP_EMBEDDING_DIMENSIONS) || 768,
    requestTimeoutMs: Number(process.env.CLIP_EMBEDDING_REQUEST_TIMEOUT_MS) || 120_000
  },
  mediaSearch: {
    vectorWeight: Number(process.env.VECTOR_WEIGHT) || 0.7,
    detectionWeight: Number(process.env.DETECTION_WEIGHT) || 0.2,
    metadataWeight: Number(process.env.METADATA_WEIGHT) || 0.1,
    candidateMultiplier: Number(process.env.SEARCH_CANDIDATE_MULTIPLIER) || 4
  },
  omi: {
    enabled: process.env.OMI_ENABLED === 'true',
    provider: process.env.OMI_PROVIDER === 'mock' ? 'mock' : 'developer_api',
    apiBaseUrl: process.env.OMI_API_BASE_URL || 'https://api.omi.me',
    clientId: process.env.OMI_CLIENT_ID || '',
    clientSecret: process.env.OMI_CLIENT_SECRET || '',
    redirectUri: process.env.OMI_REDIRECT_URI || '',
    webhookSecret: process.env.OMI_WEBHOOK_SECRET || '',
    tokenEncryptionKey: process.env.OMI_TOKEN_ENCRYPTION_KEY || '',
    devApiKey: process.env.OMI_DEV_API_KEY || '',
    transcriptRetentionDays: Math.min(3650, Math.max(1, Number(process.env.OMI_TRANSCRIPT_RETENTION_DAYS) || 365)),
    requestTimeoutMs: Math.min(120_000, Math.max(1_000, Number(process.env.OMI_REQUEST_TIMEOUT_MS) || 30_000))
  }
};

export function getMicrosoftStorageConfig({ requireWriteTarget = false } = {}) {
  const config = {
    ...env.microsoft,
    upload: env.oneDriveUpload
  };
  const errors = [];
  const authMode = config.authMode;

  if (!config.tenantId) errors.push('MICROSOFT_TENANT_ID is required.');
  if (!config.clientId) errors.push('MICROSOFT_CLIENT_ID is required.');
  if (authMode === 'client_secret' && !config.clientSecret) errors.push('MICROSOFT_CLIENT_SECRET is required for MICROSOFT_AUTH_MODE=client_secret.');
  if (authMode === 'certificate' && (!config.clientCertificatePath || !config.clientCertificateThumbprint)) {
    errors.push('MICROSOFT_CLIENT_CERTIFICATE_PATH and MICROSOFT_CLIENT_CERTIFICATE_THUMBPRINT are required for certificate auth.');
  }
  if (!['client_secret', 'certificate', 'managed_identity'].includes(authMode)) {
    errors.push('MICROSOFT_AUTH_MODE must be client_secret, certificate, or managed_identity.');
  }
  if (requireWriteTarget && !config.driveId && !config.libraryName) {
    errors.push('Configure MICROSOFT_DRIVE_ID or MICROSOFT_LIBRARY_NAME before write operations.');
  }
  if (!Number.isInteger(config.upload.chunkSizeBytes) || config.upload.chunkSizeBytes % (320 * 1024) !== 0) {
    errors.push('ONEDRIVE_UPLOAD_CHUNK_SIZE_BYTES must be a multiple of 320 KiB.');
  }

  if (errors.length) {
    const error = new Error(`Microsoft storage configuration error: ${errors.join(' ')}`);
    error.code = 'STORAGE_CONFIGURATION_INVALID';
    error.status = 500;
    throw error;
  }

  return config;
}
