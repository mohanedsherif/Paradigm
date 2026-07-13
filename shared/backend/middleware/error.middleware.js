export function errorHandler(error, _req, res, _next) {
  const status = error.status || 500;
  res.status(status).json({
    error: status >= 500 ? 'An unexpected error occurred.' : (error.message || 'Request failed.')
  });
}
