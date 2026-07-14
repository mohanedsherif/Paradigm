import express from 'express';
import fs from 'fs';
import path from 'path';
import authRoutes from '../../shared/backend/routes/auth.routes.js';
import databaseRoutes from '../../shared/backend/routes/database.routes.js';
import healthRoutes from '../../shared/backend/routes/health.routes.js';
import integrationsRoutes from '../../shared/backend/routes/integrations.routes.js';
import mediaRoutes from '../../shared/backend/routes/media.routes.js';
import messageRoutes from '../../shared/backend/routes/message.routes.js';
import portalRoutes from '../../shared/backend/routes/portal.routes.js';
import preferencesRoutes from '../../shared/backend/routes/preferences.routes.js';
import storageRoutes from '../../shared/backend/routes/storage.routes.js';
import { getOneDriveCallback } from '../../shared/backend/controllers/oneDrive.controller.js';
import { requireAnyRole, requireAuth } from '../../shared/backend/middleware/auth.middleware.js';
import { errorHandler } from '../../shared/backend/middleware/error.middleware.js';
import { notFound } from '../../shared/backend/middleware/notFound.middleware.js';
import { env } from '../../shared/backend/config/env.js';

const app = express();
const allowedOrigins = new Set([
  env.frontendUrl,
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5174'
]);

app.use(express.json({ limit: '350mb' }));
app.use((req, res, next) => {
  const origin = req.get('origin');

  if (origin && allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }

  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Idempotency-Key');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');

  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }

  next();
});

function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

app.use('/api', healthRoutes);
app.use('/api', messageRoutes);
app.use('/api', authRoutes);
app.use('/api', preferencesRoutes);
app.get('/api/integrations/onedrive/callback', asyncHandler(getOneDriveCallback));
app.use('/api', storageRoutes);
app.use('/api', portalRoutes);
app.use('/api', requireAuth, mediaRoutes);
app.use('/api', requireAuth, requireAnyRole(['super_admin']), integrationsRoutes);
app.use('/api', requireAuth, requireAnyRole(['super_admin']), databaseRoutes);

if (fs.existsSync(env.frontendDist)) {
  app.use(express.static(env.frontendDist));

  app.get('*', (_req, res) => {
    res.sendFile(path.join(env.frontendDist, 'index.html'));
  });
}

app.use(notFound);
app.use(errorHandler);

export default app;
