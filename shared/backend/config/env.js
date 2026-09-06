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

      if (key === 'DATABASE_URL' && String(process.env.PARADIGM_USE_LOCAL_DATA || '').toLowerCase() === 'true') {
        continue;
      }

      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  }
}

if (process.env.NODE_ENV !== 'production') loadEnvFiles();

const REAL_DEPLOYMENT_ENVIRONMENTS = new Set(['staging', 'production']);

function configured(value) {
  return String(value || '').trim();
}

function invalidEnvironment(message) {
  const error = new Error(`FATAL: ${message} Application startup aborted.`);
  error.code = 'ENVIRONMENT_CONFIGURATION_INVALID';
  return error;
}

export function isRealDeployment(values = process.env) {
  const explicitEnvironment = configured(values.PARADIGM_ENV).toLowerCase();
  if (REAL_DEPLOYMENT_ENVIRONMENTS.has(explicitEnvironment)) return true;
  // CI runs production-mode browser checks against loopback URLs. It is not a
  // deploy target and must not be mistaken for staging/production solely from
  // NODE_ENV. An explicit PARADIGM_ENV always takes precedence.
  return values.CI !== 'true' && values.NODE_ENV === 'production';
}

export function normalizeHttpUrl(value, variableName, { requireApiPath = false } = {}) {
  const raw = configured(value);
  if (!raw) throw invalidEnvironment(`${variableName} is required.`);

  let url;
  try {
    url = new URL(raw);
  } catch {
    throw invalidEnvironment(`${variableName} must be a valid absolute HTTP(S) URL.`);
  }

  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw invalidEnvironment(`${variableName} must be a valid absolute HTTP(S) URL without credentials.`);
  }
  if (requireApiPath && !(url.pathname === '/api' || url.pathname.startsWith('/api/'))) {
    throw invalidEnvironment(`${variableName} must include the /api path.`);
  }

  url.pathname = url.pathname.replace(/\/+$/, '') || (requireApiPath ? '/api' : '/');
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

export function validateRuntimeEnvironment(values = process.env) {
  const realDeployment = isRealDeployment(values);
  const paradigmEnvironment = configured(values.PARADIGM_ENV).toLowerCase();

  if (!realDeployment) {
    return { realDeployment: false, paradigmEnvironment: paradigmEnvironment || 'local' };
  }
  if (values.NODE_ENV !== 'production') {
    throw invalidEnvironment('NODE_ENV must be production for staging and production deployments.');
  }
  if (paradigmEnvironment && !REAL_DEPLOYMENT_ENVIRONMENTS.has(paradigmEnvironment)) {
    throw invalidEnvironment('PARADIGM_ENV must be staging or production when NODE_ENV=production.');
  }
  if (configured(values.PARADIGM_ENABLE_DEMO_SEED).toLowerCase() === 'true') {
    throw invalidEnvironment('PARADIGM_ENABLE_DEMO_SEED cannot be enabled in staging or production.');
  }

  const databaseUrl = configured(values.DATABASE_URL);
  if (!databaseUrl) throw invalidEnvironment('DATABASE_URL is required.');
  let database;
  try {
    database = new URL(databaseUrl);
  } catch {
    throw invalidEnvironment('DATABASE_URL must be a valid PostgreSQL connection string.');
  }
  if (!['postgres:', 'postgresql:'].includes(database.protocol) || !database.hostname || !database.pathname || database.pathname === '/') {
    throw invalidEnvironment('DATABASE_URL must be a valid PostgreSQL connection string.');
  }

  const storageKey = configured(values.STORAGE_ENCRYPTION_KEY);
  // The encryption implementation derives an AES-256 key from this value.
  // Requiring at least 32 UTF-8 bytes preserves existing deployments while
  // preventing short placeholder/passphrase values from reaching storage code.
  if (Buffer.byteLength(storageKey, 'utf8') < 32) {
    throw invalidEnvironment('STORAGE_ENCRYPTION_KEY is missing or invalid (use at least 32 UTF-8 bytes).');
  }

  const frontendUrl = normalizeHttpUrl(values.FRONTEND_URL, 'FRONTEND_URL');
  const publicApiUrl = normalizeHttpUrl(values.PUBLIC_API_URL, 'PUBLIC_API_URL', { requireApiPath: true });
  for (const [name, url] of [['FRONTEND_URL', frontendUrl], ['PUBLIC_API_URL', publicApiUrl]]) {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname)) {
      throw invalidEnvironment(`${name} must use a public HTTPS origin in staging and production.`);
    }
  }

  if (paradigmEnvironment === 'staging') {
    const productionHosts = configured(values.PARADIGM_PRODUCTION_DATABASE_HOSTS)
      .split(',').map((host) => host.trim().toLowerCase()).filter(Boolean);
    if (productionHosts.includes(database.hostname.toLowerCase())) {
      throw invalidEnvironment('Staging DATABASE_URL points at a host listed in PARADIGM_PRODUCTION_DATABASE_HOSTS.');
    }
  }

  return {
    realDeployment: true,
    paradigmEnvironment: paradigmEnvironment || 'production',
    databaseUrl,
    storageKey,
    frontendUrl,
    publicApiUrl
  };
}

const runtimeValidation = validateRuntimeEnvironment();

function configuredAlias(values, primaryName, legacyName) {
  const primary = configured(values[primaryName]);
  const legacy = configured(values[legacyName]);
  if (primary && legacy && primary !== legacy) {
    throw invalidEnvironment(`${primaryName} and legacy ${legacyName} are both set with different values.`);
  }
  return primary || legacy;
}

/**
 * Supabase API credentials are optional in the current direct-PostgreSQL
 * architecture, but they must form one consistent project whenever supplied.
 * Legacy key names remain accepted to support self-hosted Supabase setups.
 */
export function validateSupabaseConfiguration(values = process.env, { required = false } = {}) {
  const url = configured(values.SUPABASE_URL);
  const publishableKey = configuredAlias(values, 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY');
  const secretKey = configuredAlias(values, 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY');
  const jwksUrl = configured(values.SUPABASE_JWKS_URL);
  const supplied = [url, publishableKey, secretKey, jwksUrl].filter(Boolean).length;

  if (!supplied) {
    if (required) throw invalidEnvironment('SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY, and SUPABASE_JWKS_URL are required.');
    return { configured: false, url: '', publishableKey: '', secretKey: '', jwksUrl: '', projectRef: '' };
  }
  if (supplied !== 4) {
    throw invalidEnvironment('SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY, and SUPABASE_JWKS_URL must be configured together.');
  }
  if (publishableKey.length < 20 || secretKey.length < 20) {
    throw invalidEnvironment('Supabase publishable and secret/service keys are invalid.');
  }

  const normalizedUrl = normalizeHttpUrl(url, 'SUPABASE_URL');
  const normalizedJwksUrl = normalizeHttpUrl(jwksUrl, 'SUPABASE_JWKS_URL');
  const supabaseUrl = new URL(normalizedUrl);
  const jwks = new URL(normalizedJwksUrl);
  const expectedJwksPath = '/auth/v1/.well-known/jwks.json';
  if (supabaseUrl.origin !== jwks.origin || jwks.pathname !== expectedJwksPath) {
    throw invalidEnvironment('SUPABASE_JWKS_URL must be the /auth/v1/.well-known/jwks.json endpoint for SUPABASE_URL.');
  }
  if (isRealDeployment(values) && (supabaseUrl.protocol !== 'https:' || ['localhost', '127.0.0.1', '::1'].includes(supabaseUrl.hostname))) {
    throw invalidEnvironment('SUPABASE_URL must use a public HTTPS origin in staging and production.');
  }

  const hostedProject = supabaseUrl.hostname.match(/^([a-z0-9-]+)\.supabase\.co$/i)?.[1] || '';
  const databaseUrl = configured(values.DATABASE_URL);
  let databaseProject = '';
  if (databaseUrl) {
    try {
      databaseProject = new URL(databaseUrl).hostname.match(/^db\.([a-z0-9-]+)\.supabase\.co$/i)?.[1] || '';
    } catch {
      // DATABASE_URL has its own validation in validateRuntimeEnvironment.
    }
  }
  if (hostedProject && databaseProject && hostedProject !== databaseProject) {
    throw invalidEnvironment('SUPABASE_URL and DATABASE_URL identify different Supabase projects.');
  }
  const configuredProjectRef = configured(values.PARADIGM_SUPABASE_PROJECT_REF);
  if (configuredProjectRef && hostedProject && configuredProjectRef !== hostedProject) {
    throw invalidEnvironment('PARADIGM_SUPABASE_PROJECT_REF does not match the SUPABASE_URL project reference.');
  }
  const forbiddenProjectRefs = configured(values.PARADIGM_FORBIDDEN_SUPABASE_PROJECT_REFS)
    .split(',').map((reference) => reference.trim()).filter(Boolean);
  if (hostedProject && forbiddenProjectRefs.includes(hostedProject)) {
    throw invalidEnvironment('SUPABASE_URL points to a project forbidden for this deployment environment.');
  }

  return {
    configured: true,
    url: normalizedUrl,
    publishableKey,
    secretKey,
    jwksUrl: normalizedJwksUrl,
    projectRef: hostedProject || configuredProjectRef
  };
}

const supabaseValidation = validateSupabaseConfiguration();

function normalizeOptionalHttpUrl(value) {
  const raw = configured(value);
  if (!raw) return '';
  try {
    return new URL(raw).toString().replace(/\/$/, '');
  } catch {
    return raw;
  }
}

function defaultCookieSameSite(validation) {
  if (!validation.realDeployment) return 'lax';
  const frontendOrigin = new URL(validation.frontendUrl).origin;
  const apiOrigin = new URL(validation.publicApiUrl).origin;
  return frontendOrigin === apiOrigin ? 'lax' : 'none';
}

// Single source of truth for "should this process talk to Postgres or the
// ephemeral local/JSON fallback": keyed on DATABASE_URL presence, never on
// NODE_ENV alone. Every service that branches between a Postgres-backed path
// and a local/in-memory path should import this instead of re-checking
// NODE_ENV, so a misconfigured NODE_ENV can't silently strand a real
// DATABASE_URL-backed deployment on ephemeral storage.
export const usingPostgres = Boolean(configured(process.env.DATABASE_URL));

export const env = {
  // Keep the default aligned with the Vite development proxy and local API client.
  // Hosted platforms provide PORT explicitly.
  port: Number(process.env.PORT) || 3001,
  host: process.env.HOST || '0.0.0.0',
  frontendDist: path.resolve(__dirname, '../../../frontend/dist'),
  realDeployment: runtimeValidation.realDeployment,
  paradigmEnvironment: runtimeValidation.paradigmEnvironment,
  frontendUrl: runtimeValidation.frontendUrl || normalizeOptionalHttpUrl(process.env.FRONTEND_URL),
  publicApiUrl: runtimeValidation.publicApiUrl || normalizeOptionalHttpUrl(process.env.PUBLIC_API_URL),
  databaseUrl: process.env.DATABASE_URL || '',
  supabase: supabaseValidation,
  supabaseUrl: supabaseValidation.url,
  supabasePublishableKey: supabaseValidation.publishableKey,
  // Server-only. Never serialize this value or pass it to frontend code.
  supabaseSecretKey: supabaseValidation.secretKey,
  supabaseJwksUrl: supabaseValidation.jwksUrl,
  // APP_ENCRYPTION_KEY is intentionally not accepted in real deployments: the
  // documented STORAGE_ENCRYPTION_KEY must be present before boot.
  secureStorageKey: process.env.STORAGE_ENCRYPTION_KEY || process.env.APP_ENCRYPTION_KEY || '',
  auth: {
    sessionTtlMs: Number(process.env.AUTH_SESSION_TTL_MS) || 8 * 60 * 60 * 1000,
    rememberSessionTtlMs: Number(process.env.AUTH_REMEMBER_SESSION_TTL_MS) || 30 * 24 * 60 * 60 * 1000,
    sessionCookieName: process.env.AUTH_SESSION_COOKIE_NAME || 'paradigm_session',
    cookieSecure: process.env.AUTH_COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production',
    cookieSameSite: process.env.AUTH_COOKIE_SAME_SITE || defaultCookieSameSite(runtimeValidation),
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
    vectorWeight: Number(process.env.VECTOR_WEIGHT) || 0.6,
    metadataWeight: Number(process.env.METADATA_WEIGHT) || 0.4,
    candidateMultiplier: Number(process.env.SEARCH_CANDIDATE_MULTIPLIER) || 4,
    minSimilarityDefault: Number.isFinite(Number(process.env.SEARCH_MIN_SIMILARITY)) ? Number(process.env.SEARCH_MIN_SIMILARITY) : 0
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

export function logStartupConfiguration(service) {
  const frontendOrigin = env.frontendUrl ? new URL(env.frontendUrl).origin : 'not configured';
  const publicApi = env.publicApiUrl || 'not configured';
  console.log(JSON.stringify({
    service,
    event: 'startup_configuration_validated',
    environment: env.paradigmEnvironment,
    nodeEnv: process.env.NODE_ENV || 'development',
    database: usingPostgres ? 'configured' : 'local development adapter',
    storageEncryption: env.secureStorageKey ? 'configured' : 'not configured',
    supabase: env.supabase.configured ? 'configured' : 'not configured',
    supabaseProjectRef: env.supabase.projectRef || undefined,
    frontendOrigin,
    publicApiUrl: publicApi,
    demoSeed: configured(process.env.PARADIGM_ENABLE_DEMO_SEED).toLowerCase() === 'true' ? 'enabled' : 'disabled'
  }));
}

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
  // certificate/managed_identity are declared modes but have no working token
  // acquisition implementation yet (see microsoftGraph.service.js). Fail at
  // startup/config-read time instead of letting the first Graph call surface
  // a confusing 501 deep in a photographer upload or worker cycle.
  if (authMode === 'certificate' || authMode === 'managed_identity') {
    errors.push(`MICROSOFT_AUTH_MODE=${authMode} is not yet implemented in this runtime. Use MICROSOFT_AUTH_MODE=client_secret.`);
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
