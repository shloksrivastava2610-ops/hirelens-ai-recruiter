import { Router } from 'express';
import { createAuthController } from '../controllers/auth-controller.js';
import { validateRequest } from '../middleware/validate.js';
import { loginBodySchema } from '../validators/auth-validators.js';
import { createLoginRateLimiter } from '../middleware/rate-limit.js';

export function createAuthRouter({ env, logger, requireAuth, csrfProtection }) {
  const router = Router();
  const controller = createAuthController({ env, logger });
  const loginRateLimiter = createLoginRateLimiter({
    windowMs: env.LOGIN_RATE_LIMIT_WINDOW_MS,
    max: env.LOGIN_RATE_LIMIT_MAX,
  });

  router.post(
    '/login',
    loginRateLimiter,
    validateRequest({ body: loginBodySchema }),
    controller.login
  );

  router.post('/logout', csrfProtection, controller.logout);
  router.get('/me', requireAuth, controller.me);

  return router;
}
