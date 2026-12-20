import crypto from 'node:crypto';

export const SESSION_COOKIE_NAME = 'hl_session';
export const CSRF_COOKIE_NAME = 'hl_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

const DURATION_UNITS_MS = {
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
};

export function parseExpiresInMs(expiresIn = '1d') {
  if (typeof expiresIn === 'number' && Number.isFinite(expiresIn)) {
    return expiresIn * 1000;
  }
  const match = String(expiresIn).trim().match(/^(\d+)([smhd])$/i);
  if (!match) return 24 * 60 * 60 * 1000;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  return amount * (DURATION_UNITS_MS[unit] ?? DURATION_UNITS_MS.d);
}

export function generateCsrfToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function buildCookieOptions(env, { httpOnly = true, maxAge } = {}) {
  return {
    httpOnly,
    secure: Boolean(env.cookieSecure),
    sameSite: env.COOKIE_SAME_SITE || 'lax',
    path: '/',
    ...(maxAge !== undefined ? { maxAge } : {}),
  };
}

export function setAuthCookies(res, env, { jwtToken, csrfToken }) {
  const maxAge = parseExpiresInMs(env.AUTH_TOKEN_EXPIRES_IN);
  res.cookie(SESSION_COOKIE_NAME, jwtToken, buildCookieOptions(env, { httpOnly: true, maxAge }));
  res.cookie(CSRF_COOKIE_NAME, csrfToken, buildCookieOptions(env, { httpOnly: false, maxAge }));
}

export function ensureCsrfCookie(res, env, existingToken) {
  if (existingToken && typeof existingToken === 'string' && existingToken.length >= 32) {
    return existingToken;
  }
  const csrfToken = generateCsrfToken();
  const maxAge = parseExpiresInMs(env.AUTH_TOKEN_EXPIRES_IN);
  res.cookie(CSRF_COOKIE_NAME, csrfToken, buildCookieOptions(env, { httpOnly: false, maxAge }));
  return csrfToken;
}

export function clearAuthCookies(res, env) {
  res.clearCookie(SESSION_COOKIE_NAME, buildCookieOptions(env, { httpOnly: true }));
  res.clearCookie(CSRF_COOKIE_NAME, buildCookieOptions(env, { httpOnly: false }));
}
