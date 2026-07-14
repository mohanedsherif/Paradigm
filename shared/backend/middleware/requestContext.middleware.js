import crypto from 'crypto';
import { AsyncLocalStorage } from 'node:async_hooks';

const requestContext = new AsyncLocalStorage();

export function requestContextMiddleware(req, res, next) {
  const supplied = String(req.get('x-request-id') || '').trim();
  const requestId = /^[a-zA-Z0-9._:-]{8,128}$/.test(supplied) ? supplied : crypto.randomUUID();
  res.setHeader('X-Request-Id', requestId);
  requestContext.run({
    requestId,
    ipAddress: req.ip || req.socket?.remoteAddress || '',
    userAgent: String(req.get('user-agent') || '').slice(0, 500)
  }, next);
}

export function getRequestContext() {
  return requestContext.getStore() || {};
}

