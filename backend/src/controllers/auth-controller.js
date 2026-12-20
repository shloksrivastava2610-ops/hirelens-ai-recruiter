import jwt from 'jsonwebtoken';
import { loginRecruiter, logoutRecruiter } from '../services/auth/auth-service.js';
import {
  clearAuthCookies,
  CSRF_COOKIE_NAME,
  ensureCsrfCookie,
  generateCsrfToken,
  SESSION_COOKIE_NAME,
  setAuthCookies,
} from '../utils/auth-cookies.js';
import { sendSuccess } from '../utils/api-response.js';

export function createAuthController({ env, logger }) {
  return {
    async login(req, res) {
      const { email, password } = req.validated.body;
      const { token, user } = await loginRecruiter({ email, password }, { env, logger });
      const csrfToken = generateCsrfToken();

      setAuthCookies(res, env, { jwtToken: token, csrfToken });

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Logged in successfully',
        data: { user, csrfToken },
      });
    },

    async logout(req, res) {
      let userId = req.user?.id ?? null;
      const sessionToken = req.cookies?.[SESSION_COOKIE_NAME];

      if (!userId && typeof sessionToken === 'string') {
        try {
          const payload = jwt.verify(sessionToken, env.AUTH_JWT_SECRET, {
            algorithms: ['HS256'],
          });
          if (typeof payload?.sub === 'string') {
            userId = payload.sub;
          }
        } catch {
          userId = null;
        }
      }

      clearAuthCookies(res, env);
      await logoutRecruiter({ userId, logger });

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Logged out successfully',
        data: null,
      });
    },

    async me(req, res) {
      const csrfToken = ensureCsrfCookie(res, env, req.cookies?.[CSRF_COOKIE_NAME]);

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Authenticated session active',
        data: { user: req.user, csrfToken },
      });
    },
  };
}
