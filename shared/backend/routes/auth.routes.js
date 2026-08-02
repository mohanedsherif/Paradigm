import { Router } from 'express';
import { getMe, postLogin, postLogout, postRefresh, postVerifyTwoFactor } from '../controllers/auth.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { createRateLimiter } from '../middleware/rateLimit.middleware.js';
import { env } from '../config/env.js';

const router = Router();

function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

const loginRateLimiter = createRateLimiter({ scope: 'auth-login', windowMs: env.auth.loginWindowMs, max: env.auth.loginIpMaxAttempts });
const twoFactorRateLimiter = createRateLimiter({ scope: 'auth-2fa', windowMs: env.auth.loginWindowMs, max: env.auth.twoFactorIpMaxAttempts });

router.post('/auth/login', loginRateLimiter, asyncHandler(postLogin));
router.post('/auth/2fa/verify', twoFactorRateLimiter, asyncHandler(postVerifyTwoFactor));
router.post('/auth/refresh', requireAuth, asyncHandler(postRefresh));
router.get('/auth/me', requireAuth, asyncHandler(getMe));
router.post('/auth/logout', requireAuth, asyncHandler(postLogout));

export default router;
