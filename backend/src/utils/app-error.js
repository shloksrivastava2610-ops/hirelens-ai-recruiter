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

export function unauthorized(message = 'Authentication required') {
  return new AppError({ statusCode: 401, code: 'UNAUTHORIZED', message });
}

export function validationError(message = 'Invalid input', details) {
  return new AppError({ statusCode: 422, code: 'VALIDATION_ERROR', message, details });
}

export function notFound(message = 'Resource not found') {
  return new AppError({ statusCode: 404, code: 'NOT_FOUND', message });
}

export function conflict(message = 'Resource already exists', details) {
  return new AppError({ statusCode: 409, code: 'CONFLICT', message, details });
}

export function forbidden(message = 'Access denied', code = 'FORBIDDEN') {
  return new AppError({ statusCode: 403, code, message });
}

export function serviceUnavailable(message = 'Service temporarily unavailable', details) {
  return new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message, details });
}
