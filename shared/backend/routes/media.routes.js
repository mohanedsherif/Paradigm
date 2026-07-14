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
import { getWorkspace } from '../controllers/mediaWorkspace.controller.js';
import { requireAnyRole } from '../middleware/auth.middleware.js';

const router = Router();

// This is the legacy cross-department media workspace. Account Managers must
// use the assignment- and publication-scoped /account-manager/media API.
router.use(requireAnyRole(['manager', 'studio', 'studio_admin', 'marketing']));

router.get('/media/workspace', getWorkspace);
router.post('/media/folders', postFolder);
router.patch('/media/folders/:folderId', patchFolder);
router.post('/media/assets', postAsset);
router.patch('/media/assets/:assetId', patchAsset);
router.put('/media/assets/:assetId/tags', putAssetTags);
router.post('/media/sync-jobs', postSyncJob);
router.patch('/media/sync-jobs/:syncJobId', patchSyncJob);

export default router;
