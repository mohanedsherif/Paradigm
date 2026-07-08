import { Router } from 'express';
import { getMe, postLogin, postLogout } from '../controllers/auth.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';

const router = Router();

function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

router.post('/auth/login', asyncHandler(postLogin));
router.get('/auth/me', requireAuth, asyncHandler(getMe));
router.post('/auth/logout', requireAuth, asyncHandler(postLogout));

export default router;
