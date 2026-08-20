import { Router } from 'express';
import { requireAuth } from '../middleware/auth.middleware.js';
import { createRateLimiter } from '../middleware/rateLimit.middleware.js';
import {
  acknowledgeAnnouncement,
  archiveAnnouncement,
  createAnnouncement,
  dismissAnnouncementBanner,
  getAnnouncement,
  getAnnouncementAudienceOptions,
  getAnnouncementAnalytics,
  listAnnouncementsForUser,
  listManagedAnnouncements,
  previewAnnouncementAudience,
  publishAnnouncement,
  updateAnnouncement
} from '../services/announcement.service.js';

const router = Router();
const asyncHandler = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const publishLimiter = createRateLimiter({ scope: 'announcement-publish', windowMs: 60_000, max: 20 });

router.use(requireAuth);
router.get('/announcements', asyncHandler(async (req, res) => res.json({ data: await listAnnouncementsForUser(req.user, req.query) })));
router.get('/announcements/manage', asyncHandler(async (req, res) => res.json({ data: await listManagedAnnouncements(req.user, req.query) })));
router.get('/announcements/audience-options', asyncHandler(async (req, res) => res.json({ data: await getAnnouncementAudienceOptions(req.user) })));
router.post('/announcements/preview', asyncHandler(async (req, res) => res.json({ data: await previewAnnouncementAudience(req.user, req.body || {}) })));
router.post('/announcements/audience-preview', asyncHandler(async (req, res) => res.json({ data: await previewAnnouncementAudience(req.user, req.body || {}) })));
router.post('/announcements', publishLimiter, asyncHandler(async (req, res) => res.status(201).json({ data: await createAnnouncement(req.user, req.body || {}) })));
router.patch('/announcements/:id', publishLimiter, asyncHandler(async (req, res) => res.json({ data: await updateAnnouncement(req.user, req.params.id, req.body || {}) })));
router.post('/announcements/:id/publish', publishLimiter, asyncHandler(async (req, res) => res.json({ data: await publishAnnouncement(req.user, req.params.id) })));
router.post('/announcements/:id/archive', publishLimiter, asyncHandler(async (req, res) => res.json({ data: await archiveAnnouncement(req.user, req.params.id) })));
router.get('/announcements/:id/analytics', asyncHandler(async (req, res) => res.json({ data: await getAnnouncementAnalytics(req.user, req.params.id, { pendingOnly: req.query.pending === 'true' }) })));
router.post('/announcements/:id/acknowledge', asyncHandler(async (req, res) => res.json({ data: await acknowledgeAnnouncement(req.user, req.params.id) })));
router.post('/announcements/:id/dismiss-banner', asyncHandler(async (req, res) => res.json({ data: await dismissAnnouncementBanner(req.user, req.params.id) })));
router.get('/announcements/:id', asyncHandler(async (req, res) => res.json({ data: await getAnnouncement(req.user, req.params.id) })));

export default router;
