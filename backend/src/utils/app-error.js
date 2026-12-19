export class AppError extends Error {
  constructor({
    statusCode = 500,
    code = 'INTERNAL_ERROR',
    message = 'Internal server error',
    details,
    isOperational = true,
  } = {}) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = isOperational;
    Error.captureStackTrace?.(this, AppError);
  }
}

export function badRequest(message = 'Invalid request', details) {
  return new AppError({ statusCode: 400, code: 'BAD_REQUEST', message, details });
}

export function validationError(message = 'Invalid input', details) {
  return new AppError({ statusCode: 422, code: 'VALIDATION_ERROR', message, details });
}

export function notFound(message = 'Resource not found') {
  return new AppError({ statusCode: 404, code: 'NOT_FOUND', message });
}

export function forbidden(message = 'Access denied') {
  return new AppError({ statusCode: 403, code: 'FORBIDDEN', message });
}

export function serviceUnavailable(message = 'Service temporarily unavailable', details) {
  return new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message, details });
}
