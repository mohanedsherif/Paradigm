import { Router } from 'express';
import { getSignedMediaDownload, getSignedMediaPreview } from '../controllers/mediaAccess.controller.js';

const router = Router();

function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

router.get('/media/:mediaId/preview', asyncHandler(getSignedMediaPreview));
router.get('/media/:mediaId/download', asyncHandler(getSignedMediaDownload));

export default router;
