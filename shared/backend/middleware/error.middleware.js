export function errorHandler(error, req, res, _next) {
  const status = error.status || 500;

  // Always log server-side so 5xx failures are diagnosable (previously invisible).
  if (status >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl} -> ${status}: ${error.message}`, error.stack || '');
  }

  // Expose actionable messages for client errors, upstream (502) failures, and
  // operational errors that carry an explicit code (e.g. STORAGE_SITE_NOT_FOUND).
  // Keep genuinely unexpected 500s generic to avoid leaking internals.
  const hasOperationalCode = Boolean(error.code) && error.code !== 'INTERNAL_ERROR';
  const exposeMessage = status < 500 || status === 502 || error.expose === true || hasOperationalCode;

  res.status(status).json({
    code: error.code || (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_FAILED'),
    error: exposeMessage && error.message ? error.message : 'An unexpected error occurred.',
    ...(error.details ? { details: error.details } : {})
  });
}
