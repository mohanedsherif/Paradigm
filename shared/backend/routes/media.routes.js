import { Router } from 'express';
import {
  patchAsset,
  patchFolder,
  patchSyncJob,
  postAsset,
  postFolder,
  postSyncJob,
  putAssetTags
} from '../controllers/mediaCrud.controller.js';
import { getOneDriveMediaSearch } from '../controllers/oneDriveMediaSearch.controller.js';
import { postMediaAccessLinks } from '../controllers/mediaAccess.controller.js';
import { patchMediaCategory, postSemanticMediaSearch } from '../controllers/mediaSemanticSearch.controller.js';
import { getWorkspace } from '../controllers/mediaWorkspace.controller.js';
import { requireAnyPermission, requireAnyRole } from '../middleware/auth.middleware.js';

const router = Router();
const internalMediaRoles = ['manager', 'studio', 'studio_admin'];
const internalMediaPermissions = ['media.view_all_departments', 'media.view_studio', 'studio.media.view_all'];

function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

// This is the legacy cross-department media workspace. Account Managers must
// use the assignment- and publication-scoped /account-manager/media API.
router.post('/media/search/semantic', requireAnyRole(internalMediaRoles), requireAnyPermission(internalMediaPermissions), asyncHandler(postSemanticMediaSearch));
router.post('/media/search', requireAnyRole(internalMediaRoles), requireAnyPermission(internalMediaPermissions), asyncHandler(postSemanticMediaSearch));
router.patch('/media/:mediaId/category', requireAnyRole(['studio_admin', 'manager']), requireAnyPermission(['media.view_studio', 'media.view_all_departments', 'studio.media.view_all']), asyncHandler(patchMediaCategory));
router.post('/media/:mediaId/access-links', requireAnyRole(internalMediaRoles), requireAnyPermission(internalMediaPermissions), asyncHandler(postMediaAccessLinks));

router.use(requireAnyRole(internalMediaRoles), requireAnyPermission(internalMediaPermissions));

router.get('/onedrive/search', asyncHandler(getOneDriveMediaSearch));
router.get('/media/workspace', getWorkspace);
router.post('/media/folders', postFolder);
router.patch('/media/folders/:folderId', patchFolder);
router.post('/media/assets', postAsset);
router.patch('/media/assets/:assetId', patchAsset);
router.put('/media/assets/:assetId/tags', putAssetTags);
router.post('/media/sync-jobs', postSyncJob);
router.patch('/media/sync-jobs/:syncJobId', patchSyncJob);

export default router;
