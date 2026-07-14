import { Router } from 'express';
import {
  getPhotographerUploadRequestProgress,
  getPhotographerUploadRequestResponse,
  getPhotographerUploadRequests,
  getPublicPhotographerUploadContext,
  getStorageConfig,
  patchPublicPhotographerUploadProgress,
  postEventStorageProvision,
  postPhotographerUploadRequest,
  postPhotographerUploadRequestExtend,
  postPhotographerUploadRequestResend,
  postPhotographerUploadRequestRevoke,
  postPublicPhotographerSubmit,
  postPublicPhotographerUploadComplete,
  postPublicPhotographerUploadFile,
  postPublicPhotographerUploadSmallFile,
  postStorageBootstrap
} from '../controllers/storage.controller.js';
import { requireAnyRole, requireAuth } from '../middleware/auth.middleware.js';
import { createRateLimiter } from '../middleware/rateLimit.middleware.js';

const router = Router();

function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

const managerRoles = ['super_admin', 'manager', 'studio_admin', 'account_manager_admin'];
const uploadRequestCreatorRoles = [...managerRoles, 'account_manager'];
const publicUploadReadLimit = createRateLimiter({ scope: 'photographer-upload-read', windowMs: 15 * 60_000, max: 300 });
const publicUploadWriteLimit = createRateLimiter({ scope: 'photographer-upload-write', windowMs: 15 * 60_000, max: 1200 });

router.get('/storage/config', requireAuth, requireAnyRole(['super_admin']), getStorageConfig);
router.post('/storage/bootstrap', requireAuth, requireAnyRole(['super_admin']), asyncHandler(postStorageBootstrap));
router.post('/events/:eventId/storage/provision', requireAuth, requireAnyRole(managerRoles), asyncHandler(postEventStorageProvision));
router.post('/events/:eventId/photographer-upload-requests', requireAuth, requireAnyRole(uploadRequestCreatorRoles), asyncHandler(postPhotographerUploadRequest));
router.get('/events/:eventId/photographer-upload-requests', requireAuth, requireAnyRole(managerRoles), getPhotographerUploadRequests);
router.get('/photographer-upload-requests/:requestId', requireAuth, requireAnyRole(managerRoles), getPhotographerUploadRequestResponse);
router.post('/photographer-upload-requests/:requestId/revoke', requireAuth, requireAnyRole(managerRoles), postPhotographerUploadRequestRevoke);
router.post('/photographer-upload-requests/:requestId/resend', requireAuth, requireAnyRole(managerRoles), postPhotographerUploadRequestResend);
router.post('/photographer-upload-requests/:requestId/extend', requireAuth, requireAnyRole(managerRoles), postPhotographerUploadRequestExtend);
router.get('/photographer-upload-requests/:requestId/progress', requireAuth, requireAnyRole(managerRoles), getPhotographerUploadRequestProgress);

router.get('/public/photographer-upload/:publicToken', publicUploadReadLimit, getPublicPhotographerUploadContext);
router.post('/public/photographer-upload/:publicToken/files', publicUploadWriteLimit, asyncHandler(postPublicPhotographerUploadFile));
router.patch('/public/photographer-upload/:publicToken/files/:mediaFileId/progress', publicUploadWriteLimit, patchPublicPhotographerUploadProgress);
router.post('/public/photographer-upload/:publicToken/files/:mediaFileId/complete', publicUploadWriteLimit, asyncHandler(postPublicPhotographerUploadComplete));
router.post('/public/photographer-upload/:publicToken/files/:mediaFileId/content', publicUploadWriteLimit, asyncHandler(postPublicPhotographerUploadSmallFile));
router.post('/public/photographer-upload/:publicToken/submit', publicUploadWriteLimit, postPublicPhotographerSubmit);

export default router;
