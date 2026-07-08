import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const env = {
  port: Number(process.env.PORT) || 3001,
  host: process.env.HOST || '127.0.0.1',
  frontendDist: path.resolve(__dirname, '../../../frontend/dist'),
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  publicApiUrl: process.env.PUBLIC_API_URL || `http://localhost:${Number(process.env.PORT) || 3001}`,
  oneDriveClientId: process.env.ONEDRIVE_CLIENT_ID || '',
  oneDriveClientSecret: process.env.ONEDRIVE_CLIENT_SECRET || '',
  oneDriveTenantId: process.env.ONEDRIVE_TENANT_ID || 'common',
  oneDriveScopes: process.env.ONEDRIVE_SCOPES || 'offline_access Files.Read Files.Read.All User.Read',
  oneDriveRedirectUri: process.env.ONEDRIVE_REDIRECT_URI || ''
};
