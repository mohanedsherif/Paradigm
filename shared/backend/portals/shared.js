export function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

export function data(res, payload, status = 200) {
  res.status(status).json({ data: payload });
}
