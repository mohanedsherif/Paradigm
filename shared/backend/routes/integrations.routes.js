import { Router } from 'express';
import {
  deleteOneDriveConnection,
  getOneDriveFiles,
  getOneDriveAuthorizeUrlResponse,
  getOneDriveCallback,
  getOneDriveStatus,
  postOneDriveSmallUpload,
  postOneDriveUploadSession,
  putOneDriveUploadSessionChunk
} from '../controllers/oneDrive.controller.js';

const router = Router();

function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

router.get('/integrations/onedrive', getOneDriveStatus);
router.get('/integrations/onedrive/authorize-url', getOneDriveAuthorizeUrlResponse);
router.get('/integrations/onedrive/callback', asyncHandler(getOneDriveCallback));
router.get('/integrations/onedrive/files', asyncHandler(getOneDriveFiles));
router.post('/integrations/onedrive/files/upload', asyncHandler(postOneDriveSmallUpload));
router.post('/integrations/onedrive/files/upload-session', asyncHandler(postOneDriveUploadSession));
router.put('/integrations/onedrive/files/upload-session', asyncHandler(putOneDriveUploadSessionChunk));
router.delete('/integrations/onedrive', deleteOneDriveConnection);

export default router;
