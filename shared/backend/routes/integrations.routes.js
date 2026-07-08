import { Router } from 'express';
import {
  deleteOneDriveConnection,
  getOneDriveAuthorizeUrlResponse,
  getOneDriveCallback,
  getOneDriveStatus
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
router.delete('/integrations/onedrive', deleteOneDriveConnection);

export default router;
