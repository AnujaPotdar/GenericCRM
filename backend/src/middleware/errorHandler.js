export function notFound(req, res) {
  res.status(404).json({
    error: { code: 'NOT_FOUND', message: `No route exists for ${req.method} ${req.originalUrl}.` }
  });
}

export function errorHandler(error, req, res, next) {
  void next;
  const status = Number.isInteger(error.status) ? error.status : 500;
  res.status(status).json({
    error: {
      code: error.code || 'INTERNAL_ERROR',
      message: status >= 500 ? error.publicMessage || 'An unexpected error occurred.' : error.message
    }
  });
}
