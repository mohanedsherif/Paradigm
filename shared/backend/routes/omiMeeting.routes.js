import { Router } from 'express';
import { requireAnyRole, requireAuth, requirePermission } from '../middleware/auth.middleware.js';
import { createRateLimiter } from '../middleware/rateLimit.middleware.js';
import { asyncHandler, data } from '../portals/shared.js';
import {
  acceptCalendarProposal, addClientKnowledge, approveMeetingReview, bulkCalendarProposalDecision,
  assertOmiEnabled,
  connectOmiDevelopment, createApprovedMeetingTasks, createStudioBrief, disconnectOmi,
  editCalendarProposal, getClientKnowledge, getMeeting, getMeetingAudioReference, getMeetingReport,
  getOmiStatus, listMeetings, rejectCalendarProposal, renderMeetingReportHtml, saveMeetingDraft,
  searchMeetingMedia, syncOmiConversations
} from '../services/omiMeeting.service.js';

const router = Router();
const roles = requireAnyRole(['account_manager', 'account_manager_admin']);
const limiter = createRateLimiter({ windowMs: 60_000, max: 30, scope: 'omi-meeting-intelligence' });
const omiPaths = ['/integrations/omi', '/meetings', '/calendar-proposals', '/clients/:clientId/knowledge'];
router.use(omiPaths, requireAuth, roles, limiter);

router.get('/integrations/omi/status', asyncHandler(async (req, res) => data(res, await getOmiStatus(req.user))));
router.use(omiPaths, (_req, _res, next) => {
  try { assertOmiEnabled(); next(); } catch (error) { next(error); }
});
router.post('/integrations/omi/connect-development', requirePermission('account_manager.omi.connect'), asyncHandler(async (req, res) => data(res, await connectOmiDevelopment(req.user), 201)));
router.post('/integrations/omi/disconnect', requirePermission('account_manager.omi.connect'), asyncHandler(async (req, res) => data(res, await disconnectOmi(req.user))));
router.post('/integrations/omi/sync', requirePermission('account_manager.meetings.import'), asyncHandler(async (req, res) => data(res, await syncOmiConversations(req.user, req.body || {}))));

router.get('/meetings', requirePermission('account_manager.meetings.view'), asyncHandler(async (req, res) => data(res, await listMeetings(req.user, req.query))));
router.get('/meetings/:meetingId', requirePermission('account_manager.meetings.view'), asyncHandler(async (req, res) => data(res, await getMeeting(req.user, req.params.meetingId))));
router.patch('/meetings/:meetingId/review', requirePermission('account_manager.meetings.review'), asyncHandler(async (req, res) => data(res, await saveMeetingDraft(req.user, req.params.meetingId, req.body || {}))));
router.post('/meetings/:meetingId/approve', requirePermission('account_manager.meetings.review'), asyncHandler(async (req, res) => data(res, await approveMeetingReview(req.user, req.params.meetingId, req.body || {}))));
router.post('/meetings/:meetingId/create-tasks', requirePermission('account_manager.meetings.create_tasks'), asyncHandler(async (req, res) => data(res, await createApprovedMeetingTasks(req.user, req.params.meetingId, req.body || {}), 201)));
router.post('/meetings/:meetingId/create-studio-brief', requirePermission('account_manager.meetings.review'), asyncHandler(async (req, res) => data(res, await createStudioBrief(req.user, req.params.meetingId, req.body || {}), 201)));
router.post('/meetings/:meetingId/search-media', requirePermission('account_manager.media.view_published'), asyncHandler(async (req, res) => data(res, await searchMeetingMedia(req.user, req.params.meetingId, req.body || {}))));
router.get('/meetings/:meetingId/report', requirePermission('account_manager.meetings.view'), asyncHandler(async (req, res) => {
  if (req.query.download === '1') {
    const html = await renderMeetingReportHtml(req.user, req.params.meetingId);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="meeting-report-${req.params.meetingId}.html"`);
    res.send(html);
    return;
  }
  data(res, await getMeetingReport(req.user, req.params.meetingId));
}));
router.get('/meetings/:meetingId/audio', requirePermission('account_manager.meetings.view'), asyncHandler(async (req, res) => {
  const reference = await getMeetingAudioReference(req.user, req.params.meetingId);
  res.setHeader('Cache-Control', 'private, no-store');
  res.redirect(302, reference.url);
}));
router.get('/meetings/:meetingId/calendar-proposals', requirePermission('account_manager.meetings.view'), asyncHandler(async (req, res) => data(res, (await getMeeting(req.user, req.params.meetingId)).calendarProposals)));

router.patch('/calendar-proposals/:proposalId', requirePermission('account_manager.meetings.review'), asyncHandler(async (req, res) => data(res, await editCalendarProposal(req.user, req.params.proposalId, req.body || {}))));
router.post('/calendar-proposals/:proposalId/accept', requirePermission('calendar.create'), asyncHandler(async (req, res) => data(res, await acceptCalendarProposal(req.user, req.params.proposalId, req.body || {}), 201)));
router.post('/calendar-proposals/:proposalId/reject', requirePermission('account_manager.meetings.review'), asyncHandler(async (req, res) => data(res, await rejectCalendarProposal(req.user, req.params.proposalId, req.body || {}))));
router.post('/calendar-proposals/accept-bulk', requirePermission('calendar.create'), asyncHandler(async (req, res) => data(res, await bulkCalendarProposalDecision(req.user, req.body || {}, 'accept'))));
router.post('/calendar-proposals/reject-bulk', requirePermission('account_manager.meetings.review'), asyncHandler(async (req, res) => data(res, await bulkCalendarProposalDecision(req.user, req.body || {}, 'reject'))));

router.get('/clients/:clientId/knowledge', requirePermission('account_manager.clients.view_assigned'), asyncHandler(async (req, res) => data(res, await getClientKnowledge(req.user, req.params.clientId))));
router.post('/clients/:clientId/knowledge', requirePermission('account_manager.meetings.review'), asyncHandler(async (req, res) => data(res, await addClientKnowledge(req.user, req.params.clientId, req.body || {}), 201)));

export default router;
