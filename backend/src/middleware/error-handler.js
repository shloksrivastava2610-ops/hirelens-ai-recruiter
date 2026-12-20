import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { AppError, notFound } from '../utils/app-error.js';
import { sendError } from '../utils/api-response.js';

export function notFoundHandler(req, _res, next) {
  next(notFound(`Route ${req.method} ${req.originalUrl.split('?')[0]} not found`));
}

export function createErrorHandler({ logger, isProduction = false } = {}) {
  return (err, req, res, _next) => {
    const requestId = req.requestId;

    if (err instanceof AppError) {
      if (err.statusCode >= 500) {
        logger?.error('Operational server error', { requestId, error: err, code: err.code });
      }
      return sendError(res, {
        statusCode: err.statusCode,
        code: err.code,
        message: err.message,
        details: err.details,
        requestId,
      });
    }

    if (err instanceof ZodError) {
      return sendError(res, {
        statusCode: 422,
        code: 'VALIDATION_ERROR',
        message: 'Invalid input',
        details: err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
        requestId,
      });
    }

    if (err?.type === 'entity.too.large' || err?.status === 413 || err?.code === 'LIMIT_FILE_SIZE') {
      return sendError(res, {
        statusCode: 413,
        code: 'PAYLOAD_TOO_LARGE',
        message:
          err?.code === 'LIMIT_FILE_SIZE'
            ? 'Uploaded file exceeds the maximum allowed size.'
            : 'Request payload exceeds the maximum allowed size',
        requestId,
      });
    }

    if (err?.name === 'MulterError') {
      return sendError(res, {
        statusCode: 400,
        code: 'UPLOAD_ERROR',
        message: err.message || 'File upload validation failed',
        requestId,
      });
    }

    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return sendError(res, {
        statusCode: 400,
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body',
        requestId,
      });
    }

    if (err instanceof mongoose.Error.CastError) {
      return sendError(res, {
        statusCode: 400,
        code: 'INVALID_ID',
        message: `Invalid identifier for field "${err.path}"`,
        requestId,
      });
    }

    if (err instanceof mongoose.Error.ValidationError) {
      return sendError(res, {
        statusCode: 422,
        code: 'VALIDATION_ERROR',
        message: 'Database validation failed',
        details: Object.values(err.errors).map((entry) => ({
          path: entry.path,
          message: entry.message,
        })),
        requestId,
      });
    }

    if (err?.code === 11000) {
      const duplicateFields = Object.keys(err.keyPattern || err.keyValue || {});
      return sendError(res, {
        statusCode: 409,
        code: 'CONFLICT',
        message:
          duplicateFields.length > 0
            ? `A record with this ${duplicateFields.join(', ')} already exists`
            : 'Duplicate record conflict',
        requestId,
      });
    }

    if (err?.code === 'CORS_ORIGIN_DENIED') {
      return sendError(res, {
        statusCode: 403,
        code: 'CORS_ORIGIN_DENIED',
        message: 'Origin is not allowed by CORS policy',
        requestId,
      });
    }

    logger?.error('Unhandled server error', {
      requestId,
      error: err,
      stack: isProduction ? undefined : err?.stack,
    });

    return sendError(res, {
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: isProduction ? 'Internal server error' : err?.message || 'Internal server error',
      requestId,
    });
  };
}
