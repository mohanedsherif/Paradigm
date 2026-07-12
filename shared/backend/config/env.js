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
      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  }
}

loadEnvFiles();

export const env = {
  port: Number(process.env.PORT) || 3002,
  host: process.env.HOST || '0.0.0.0',
  frontendDist: path.resolve(__dirname, '../../../frontend/dist'),
  frontendUrl: process.env.FRONTEND_URL || 'https://paradigm-frontend-production.up.railway.app',
  publicApiUrl: process.env.PUBLIC_API_URL || 'https://paradigm-backend-production.up.railway.app',
  oneDriveClientId: process.env.AZURE_CLIENT_ID || process.env.ONEDRIVE_CLIENT_ID || '',
  oneDriveClientSecret: process.env.AZURE_CLIENT_SECRET || process.env.ONEDRIVE_CLIENT_SECRET || '',
  oneDriveTenantId: process.env.AZURE_TENANT_ID || process.env.ONEDRIVE_TENANT_ID || 'common',
  oneDriveScopes:
    process.env.ONEDRIVE_SCOPES || process.env.AZURE_SCOPES || 'Files.ReadWrite.All offline_access User.Read',
  oneDriveRedirectUri: process.env.AZURE_REDIRECT_URI || process.env.ONEDRIVE_REDIRECT_URI || '',
  graphBaseUrl: process.env.GRAPH_BASE_URL || 'https://graph.microsoft.com/v1.0',
  microsoftMailSender: process.env.AZURE_MAIL_SENDER || process.env.MICROSOFT_MAIL_SENDER || ''
};
