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
import { postSemanticMediaSearch } from '../controllers/mediaSemanticSearch.controller.js';
import { getWorkspace } from '../controllers/mediaWorkspace.controller.js';
import { requireAnyRole } from '../middleware/auth.middleware.js';

const router = Router();
const semanticMediaRoles = ['super_admin', 'manager', 'studio', 'studio_admin', 'account_manager', 'account_manager_admin'];

function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

// This is the legacy cross-department media workspace. Account Managers must
// use the assignment- and publication-scoped /account-manager/media API.
router.post('/media/search/semantic', requireAnyRole(semanticMediaRoles), asyncHandler(postSemanticMediaSearch));
router.post('/media/search', requireAnyRole(semanticMediaRoles), asyncHandler(postSemanticMediaSearch));
router.post('/media/:mediaId/access-links', requireAnyRole(semanticMediaRoles), asyncHandler(postMediaAccessLinks));

router.use(requireAnyRole(['manager', 'studio', 'studio_admin']));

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
