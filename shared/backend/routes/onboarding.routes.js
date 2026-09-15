import { Router } from 'express';
import { requireAuth } from '../middleware/auth.middleware.js';
import {
  completeOnboardingGuide,
  dismissOnboardingGuide,
  listOnboardingProgress,
  startOnboardingGuide,
  updateOnboardingProgress
} from '../services/onboarding.service.js';

const router = Router();
const asyncHandler = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

// Every handler below reads/writes only req.user's own onboarding rows — there
// is no :userId param on this router, so there is no cross-user id to spoof.
router.get('/me/onboarding', requireAuth, asyncHandler(async (req, res) => res.json({ data: await listOnboardingProgress(req.user) })));
router.post('/me/onboarding/:guideKey/start', requireAuth, asyncHandler(async (req, res) => res.json({ data: await startOnboardingGuide(req.user, req.params.guideKey, req.body) })));
router.patch('/me/onboarding/:guideKey/progress', requireAuth, asyncHandler(async (req, res) => res.json({ data: await updateOnboardingProgress(req.user, req.params.guideKey, req.body) })));
router.post('/me/onboarding/:guideKey/complete', requireAuth, asyncHandler(async (req, res) => res.json({ data: await completeOnboardingGuide(req.user, req.params.guideKey, req.body) })));
router.post('/me/onboarding/:guideKey/dismiss', requireAuth, asyncHandler(async (req, res) => res.json({ data: await dismissOnboardingGuide(req.user, req.params.guideKey, req.body) })));

export default router;
