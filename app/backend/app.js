import express from 'express';
import fs from 'fs';
import path from 'path';
import authRoutes from '../../shared/backend/routes/auth.routes.js';
import databaseRoutes from '../../shared/backend/routes/database.routes.js';
import healthRoutes from '../../shared/backend/routes/health.routes.js';
import integrationsRoutes from '../../shared/backend/routes/integrations.routes.js';
import mediaRoutes from '../../shared/backend/routes/media.routes.js';
import mediaPublicRoutes from '../../shared/backend/routes/mediaPublic.routes.js';
import messageRoutes from '../../shared/backend/routes/message.routes.js';
import portalRoutes from '../../shared/backend/routes/portal.routes.js';
import preferencesRoutes from '../../shared/backend/routes/preferences.routes.js';
import onboardingRoutes from '../../shared/backend/routes/onboarding.routes.js';
import storageRoutes from '../../shared/backend/routes/storage.routes.js';
import workflowRoutes from '../../shared/backend/routes/workflow.routes.js';
import omiMeetingRoutes from '../../shared/backend/routes/omiMeeting.routes.js';
import publicReviewRoutes from '../../shared/backend/routes/publicReview.routes.js';
import systemLogsRoutes from '../../shared/backend/routes/systemLogs.routes.js';
import systemQueueRoutes from '../../shared/backend/routes/systemQueue.routes.js';
import requestConversationRoutes from '../../shared/backend/routes/requestConversation.routes.js';
import announcementRoutes from '../../shared/backend/routes/announcement.routes.js';
import { getOneDriveCallback } from '../../shared/backend/controllers/oneDrive.controller.js';
import { requireAnyRole, requireAuth } from '../../shared/backend/middleware/auth.middleware.js';
import { errorHandler } from '../../shared/backend/middleware/error.middleware.js';
import { notFound } from '../../shared/backend/middleware/notFound.middleware.js';
import { requestContextMiddleware } from '../../shared/backend/middleware/requestContext.middleware.js';
import { dataStoreWriteBarrier } from '../../shared/backend/middleware/dataStoreWriteBarrier.middleware.js';
import { csrfProtection } from '../../shared/backend/middleware/csrf.middleware.js';
import { buildContentSecurityPolicy } from '../../shared/backend/middleware/securityHeaders.middleware.js';
import { env, usingPostgres } from '../../shared/backend/config/env.js';

const app = express();
app.set('trust proxy', 1);
const allowedOrigins = new Set([env.frontendUrl].filter(Boolean));
if (!env.realDeployment) {
  allowedOrigins.add('http://localhost:5173');
  allowedOrigins.add('http://127.0.0.1:5173');
  allowedOrigins.add('http://localhost:5174');
  allowedOrigins.add('http://127.0.0.1:5174');
}

// Built once at boot from static config, not per-request.
const contentSecurityPolicy = buildContentSecurityPolicy(env, { devOrigins: [...allowedOrigins] });

function isAllowedOrigin(origin, req) {
  if (!origin) return true;
  if (allowedOrigins.has(origin)) return true;

  try {
    const originUrl = new URL(origin);
    return originUrl.host === req.get('host');
  } catch {
    return false;
  }
}

app.use((req, res, next) => {
  const origin = req.get('origin');
  const originAllowed = isAllowedOrigin(origin, req);

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', contentSecurityPolicy);
  if (env.realDeployment) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  if (origin && originAllowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }

  if (origin && !originAllowed && req.path.startsWith('/api')) {
    res.status(403).json({ code: 'ORIGIN_NOT_ALLOWED', error: 'This request origin is not allowed.' });
    return;
  }

  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Idempotency-Key, X-CSRF-Token');
  res.setHeader('Access-Control-Expose-Headers', 'X-CSRF-Token');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');

  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }

  next();
});
app.use(requestContextMiddleware);
app.use(express.json({ limit: process.env.JSON_BODY_LIMIT || '20mb' }));
app.use(csrfProtection);
app.use(dataStoreWriteBarrier);

function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

app.use('/api', healthRoutes);
app.use('/api', messageRoutes);
app.use('/api', authRoutes);
// Sensitive operational diagnostics have their own isolated, Super-Admin-only
// route namespace. It is intentionally not part of any departmental router.
app.use('/api', requireAuth, systemLogsRoutes);
app.use('/api', requireAuth, systemQueueRoutes);
// Capability-signed media links and public review links must be mounted before
// routers that install a catch-all authentication middleware.
app.use('/api', mediaPublicRoutes);
app.use('/api', publicReviewRoutes);
app.use('/api', preferencesRoutes);
app.use('/api', requireAuth, onboardingRoutes);
app.use('/api', workflowRoutes);
app.use('/api', requireAuth, requestConversationRoutes);
app.use('/api', requireAuth, announcementRoutes);
app.use('/api', omiMeetingRoutes);
app.get('/api/integrations/onedrive/callback', asyncHandler(getOneDriveCallback));
app.use('/api', storageRoutes);
app.use('/api', portalRoutes);
app.use('/api', requireAuth, mediaRoutes);
app.use('/api', requireAuth, requireAnyRole(['super_admin']), integrationsRoutes);
// Generic /api/db/:table CRUD is a local-development convenience only: it has
// no application caller, bypasses every business-rule validation the real
// admin/service layer enforces, and returns raw rows (including password
// hashes) for any table. Never mount it when a real database is configured.
if (!usingPostgres) {
  app.use('/api', requireAuth, requireAnyRole(['super_admin']), databaseRoutes);
}

if (fs.existsSync(env.frontendDist)) {
  const assetsDirectory = `${path.join(env.frontendDist, 'assets')}${path.sep}`;
  app.use(express.static(env.frontendDist, {
    setHeaders(res, filePath) {
      if (filePath.startsWith(assetsDirectory)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else if (path.extname(filePath) === '.html') {
        res.setHeader('Cache-Control', 'no-cache');
      }
    }
  }));

  app.get('*', (_req, res) => {
    res.sendFile(path.join(env.frontendDist, 'index.html'));
  });
}

app.use(notFound);
app.use(errorHandler);

export default app;
