import crypto from 'node:crypto';
import { CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from '../utils/auth-cookies.js';
import { forbidden } from '../utils/app-error.js';

const STATE_CHANGING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

function tokensMatch(cookieToken, headerToken) {
  if (typeof cookieToken !== 'string' || typeof headerToken !== 'string') {
    return false;
  }
  const cookieBuf = Buffer.from(cookieToken, 'utf8');
  const headerBuf = Buffer.from(headerToken, 'utf8');
  if (cookieBuf.length === 0 || cookieBuf.length !== headerBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(cookieBuf, headerBuf);
}

/**
 * Double-submit cookie CSRF protection + Origin check for cookie-authenticated
 * state-changing requests.
 */
export function createCsrfProtection({ env }) {
  return (req, _res, next) => {
    if (!STATE_CHANGING_METHODS.has(req.method)) {
      return next();
    }

    const origin = req.get('origin');
    if (origin && !env.allowedOrigins.includes(origin)) {
      return next(forbidden('Origin is not allowed', 'CSRF_ORIGIN_DENIED'));
    }

    const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
    const headerToken = req.get(CSRF_HEADER_NAME);

    if (!tokensMatch(cookieToken, headerToken)) {
      return next(forbidden('Invalid or missing CSRF token', 'CSRF_INVALID'));
    }

    return next();
  };
}
