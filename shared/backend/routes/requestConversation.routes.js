import { Router } from 'express';
import { createRateLimiter } from '../middleware/rateLimit.middleware.js';
import {
  addRequestCollaborator,
  assertRequestConversationAccess,
  assignRequestEmployee,
  changeRequestStatus,
  closeRequest,
  createRequestMessage,
  getRequestAttachmentContent,
  getRequestConversation,
  listRequestMessages,
  markRequestMessageRead,
  removeRequestCollaborator,
  reopenRequest,
  uploadRequestAttachment
} from '../services/requestConversation.service.js';
import { subscribeToRequestConversation } from '../services/requestConversationRealtime.service.js';

const router = Router();
const messageLimiter = createRateLimiter({ scope: 'request-conversation-message', windowMs: 60_000, max: 60 });
const uploadLimiter = createRateLimiter({ scope: 'request-conversation-upload', windowMs: 60_000, max: 20 });
const asyncHandler = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const data = (res, value, status = 200) => res.status(status).json({ data: value });

router.get('/studio-requests/:requestId/conversation', asyncHandler((req, res) => {
  data(res, getRequestConversation(req.user, req.params.requestId));
}));

router.get('/studio-requests/:requestId/messages', asyncHandler((req, res) => {
  data(res, listRequestMessages(req.user, req.params.requestId, req.query));
}));

router.post('/studio-requests/:requestId/messages', messageLimiter, asyncHandler((req, res) => {
  data(res, createRequestMessage(req.user, req.params.requestId, req.body || {}), 201);
}));

router.post('/studio-requests/:requestId/messages/:messageId/read', asyncHandler((req, res) => {
  data(res, markRequestMessageRead(req.user, req.params.requestId, req.params.messageId));
}));

router.post('/studio-requests/:requestId/attachments', uploadLimiter, asyncHandler(async (req, res) => {
  data(res, await uploadRequestAttachment(req.user, req.params.requestId, req.body || {}), 201);
}));

router.get('/studio-requests/:requestId/attachments/:attachmentId/:mode(preview|download)', asyncHandler(async (req, res) => {
  const file = await getRequestAttachmentContent(req.user, req.params.requestId, req.params.attachmentId, req.params.mode);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `${file.disposition}; filename="${file.fileName.replaceAll('"', '_')}"`);
  res.send(file.body);
}));

router.post('/studio-requests/:requestId/assign', asyncHandler((req, res) => {
  data(res, assignRequestEmployee(req.user, req.params.requestId, req.body || {}));
}));

router.post('/studio-requests/:requestId/reassign', asyncHandler((req, res) => {
  data(res, assignRequestEmployee(req.user, req.params.requestId, req.body || {}, { reassign: true }));
}));

router.post('/studio-requests/:requestId/collaborators', asyncHandler((req, res) => {
  data(res, addRequestCollaborator(req.user, req.params.requestId, req.body?.employeeId));
}));

router.delete('/studio-requests/:requestId/collaborators/:employeeId', asyncHandler((req, res) => {
  data(res, removeRequestCollaborator(req.user, req.params.requestId, req.params.employeeId));
}));

router.patch('/studio-requests/:requestId/status', asyncHandler((req, res) => {
  data(res, changeRequestStatus(req.user, req.params.requestId, req.body?.status, req.body?.reason || req.body?.note));
}));

router.post('/studio-requests/:requestId/close', asyncHandler((req, res) => {
  data(res, closeRequest(req.user, req.params.requestId, req.body?.reason || req.body?.note));
}));

router.post('/studio-requests/:requestId/reopen', asyncHandler((req, res) => {
  data(res, reopenRequest(req.user, req.params.requestId, req.body?.reason || req.body?.note));
}));

router.get('/studio-requests/:requestId/events', asyncHandler((req, res) => {
  assertRequestConversationAccess(req.user, req.params.requestId);
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  res.write(`event: connected\ndata: ${JSON.stringify({ room: `request-conversation:${req.params.requestId}` })}\n\n`);
  const unsubscribe = subscribeToRequestConversation(req.params.requestId, res, {
    authorize: () => assertRequestConversationAccess(req.user, req.params.requestId)
  });
  const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 25_000);
  req.on('close', () => { clearInterval(heartbeat); unsubscribe(); });
}));

export default router;
