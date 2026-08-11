import { systemLogFromError } from '../services/systemLog.service.js';
import { getRequestContext } from './requestContext.middleware.js';

export async function errorHandler(error, req, res, _next) {
  const status = error.status || 500;
  const isAuthOrSecurity = req.originalUrl?.startsWith('/api/auth/') || status === 401 || status === 403;
  const referenceId = `ERR-${String(getRequestContext().requestId || '').replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase() || 'UNKNOWN'}`;

  // Every error response becomes a structured, sanitised server-side record.
  // A logger failure is contained by the logger and never changes this response.
  await systemLogFromError(error, req, {
    category: isAuthOrSecurity ? (status >= 500 ? 'AUTHENTICATION' : 'SECURITY') : undefined,
    action: isAuthOrSecurity ? 'authentication.request_failed' : 'api.request_failed',
    metadata: { referenceId }
  });

  // Only IT users may ever receive technical server error details. All other
  // business roles receive a safe message plus a searchable reference ID.
  const hasOperationalCode = Boolean(error.code) && error.code !== 'INTERNAL_ERROR';
  const isSuperAdmin = req.user?.role === 'super_admin';
  const technicalError = status >= 500 || /postgres|database|sql|graph|onedrive|cuda|openclip|yolo|embedding|bullmq|queue|worker|integration|storage|timeout|exception|internal/i.test(`${error.code || ''} ${error.message || ''}`);
  const exposeMessage = isSuperAdmin && (status < 500 || error.expose === true || hasOperationalCode);
  const safeServerFailure = technicalError;

  res.status(status).json({
    code: !isSuperAdmin && technicalError ? 'PROCESSING_FAILED' : error.code || (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_FAILED'),
    error: exposeMessage && error.message
      ? error.message
      : safeServerFailure
        ? `Processing failed. Please contact IT. Reference: ${referenceId}`
        : error.message || 'Request failed.',
    ...(isSuperAdmin && error.details ? { details: error.details } : {}),
    ...(safeServerFailure ? { referenceId } : {})
  });
}
