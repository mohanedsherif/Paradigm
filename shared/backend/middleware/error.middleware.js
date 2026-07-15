export function errorHandler(error, req, res, _next) {
  const status = error.status || 500;
  if (status >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl} -> ${status}: ${error.message}`, error.stack || '');
  }
  const hasOperationalCode = Boolean(error.code) && error.code !== 'INTERNAL_ERROR';
  const exposeMessage = status < 500 || status === 502 || error.expose === true || hasOperationalCode;
  res.status(status).json({
    code: error.code || (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_FAILED'),
    error: exposeMessage && error.message ? error.message : 'An unexpected error occurred.',
    ...(error.details ? { details: error.details } : {})
  });
}
