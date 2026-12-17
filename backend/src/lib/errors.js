// Errors that are safe to show to customers. Anything else becomes a plain 500.
export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const bad = (code, msg, details) => new AppError(400, code, msg, details);
export const unauthorised = (msg = 'Please sign in.') => new AppError(401, 'UNAUTHORISED', msg);
export const forbidden = (msg = 'You are not allowed to do that.') => new AppError(403, 'FORBIDDEN', msg);
export const notFound = (msg = 'Not found.') => new AppError(404, 'NOT_FOUND', msg);
export const conflict = (code, msg, details) => new AppError(409, code, msg, details);

// Wraps async route handlers so thrown errors reach the error middleware.
export const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function errorMiddleware(err, req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
  }
  if (err?.name === 'ZodError') {
    return res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Some fields are missing or wrong.', details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) } });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'The request body is not valid JSON.' } });
  }
  console.error(err);
  return res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Something went wrong on our side. Please try again.' } });
}
