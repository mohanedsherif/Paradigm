import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const env = {
  port: Number(process.env.PORT) || 3001,
  host: process.env.HOST || '0.0.0.0',
  frontendDist: path.resolve(__dirname, '../../../frontend/dist'),
  frontendUrl: process.env.FRONTEND_URL || 'https://paradigm-frontend-production.up.railway.app',
  publicApiUrl: process.env.PUBLIC_API_URL || 'https://paradigm-backend-production.up.railway.app',
  oneDriveClientId: process.env.ONEDRIVE_CLIENT_ID || '',
  oneDriveClientSecret: process.env.ONEDRIVE_CLIENT_SECRET || '',
  oneDriveTenantId: process.env.ONEDRIVE_TENANT_ID || 'common',
  oneDriveScopes: process.env.ONEDRIVE_SCOPES || 'offline_access Files.Read Files.Read.All User.Read',
  oneDriveRedirectUri: process.env.ONEDRIVE_REDIRECT_URI || ''
};
