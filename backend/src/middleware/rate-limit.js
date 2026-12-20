import { rateLimit } from 'express-rate-limit';
import { sendError } from '../utils/api-response.js';

export function createLoginRateLimiter({ windowMs, max }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler(req, res) {
      return sendError(res, {
        statusCode: 429,
        code: 'RATE_LIMITED',
        message: 'Too many login attempts. Please try again later.',
        requestId: req.requestId,
      });
    },
  });
}

export function createAiRateLimiter({ windowMs = 60_000, max = 30 } = {}) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler(req, res) {
      return sendError(res, {
        statusCode: 429,
        code: 'RATE_LIMITED',
        message: 'Too many AI analysis/chat requests. Please wait a moment and try again.',
        requestId: req.requestId,
      });
    },
  });
}
