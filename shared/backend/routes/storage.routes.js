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

const router = Router();

function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

const managerRoles = ['super_admin', 'manager', 'studio_admin', 'account_manager_admin'];

router.get('/storage/config', requireAuth, requireAnyRole(['super_admin']), getStorageConfig);
router.post('/storage/bootstrap', requireAuth, requireAnyRole(['super_admin']), asyncHandler(postStorageBootstrap));
router.post('/events/:eventId/storage/provision', requireAuth, requireAnyRole(managerRoles), asyncHandler(postEventStorageProvision));
router.post('/events/:eventId/photographer-upload-requests', requireAuth, requireAnyRole(managerRoles), asyncHandler(postPhotographerUploadRequest));
router.get('/events/:eventId/photographer-upload-requests', requireAuth, requireAnyRole(managerRoles), getPhotographerUploadRequests);
router.get('/photographer-upload-requests/:requestId', requireAuth, requireAnyRole(managerRoles), getPhotographerUploadRequestResponse);
router.post('/photographer-upload-requests/:requestId/revoke', requireAuth, requireAnyRole(managerRoles), postPhotographerUploadRequestRevoke);
router.post('/photographer-upload-requests/:requestId/resend', requireAuth, requireAnyRole(managerRoles), postPhotographerUploadRequestResend);
router.post('/photographer-upload-requests/:requestId/extend', requireAuth, requireAnyRole(managerRoles), postPhotographerUploadRequestExtend);
router.get('/photographer-upload-requests/:requestId/progress', requireAuth, requireAnyRole(managerRoles), getPhotographerUploadRequestProgress);

router.get('/public/photographer-upload/:publicToken', getPublicPhotographerUploadContext);
router.post('/public/photographer-upload/:publicToken/files', asyncHandler(postPublicPhotographerUploadFile));
router.patch('/public/photographer-upload/:publicToken/files/:mediaFileId/progress', patchPublicPhotographerUploadProgress);
router.post('/public/photographer-upload/:publicToken/files/:mediaFileId/complete', asyncHandler(postPublicPhotographerUploadComplete));
router.post('/public/photographer-upload/:publicToken/files/:mediaFileId/content', asyncHandler(postPublicPhotographerUploadSmallFile));
router.post('/public/photographer-upload/:publicToken/submit', postPublicPhotographerSubmit);

export default router;
