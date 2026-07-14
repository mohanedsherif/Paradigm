export function errorHandler(error, _req, res, _next) {
  const status = error.status || 500;
  res.status(status).json({
    code: error.code || (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_FAILED'),
    error: status >= 500 ? 'An unexpected error occurred.' : (error.message || 'Request failed.'),
    ...(error.details ? { details: error.details } : {})
  });
}
