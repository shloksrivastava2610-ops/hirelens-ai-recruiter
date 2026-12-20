import { Router } from 'express';
import { createJobController } from '../controllers/job-controller.js';
import { validateRequest } from '../middleware/validate.js';
import {
  createJobBodySchema,
  jobIdParamSchema,
  listJobsQuerySchema,
  updateJobBodySchema,
} from '../validators/job-validators.js';

export function createJobRouter({ logger, requireAuth, csrfProtection }) {
  const router = Router();
  const controller = createJobController({ logger });

  // All recruiter job routes require authenticated HttpOnly JWT session.
  router.use(requireAuth);

  router.post(
    '/',
    csrfProtection,
    validateRequest({ body: createJobBodySchema }),
    controller.create
  );

  router.get('/', validateRequest({ query: listJobsQuerySchema }), controller.list);

  router.get('/:jobId', validateRequest({ params: jobIdParamSchema }), controller.getById);

  router.patch(
    '/:jobId',
    csrfProtection,
    validateRequest({ params: jobIdParamSchema, body: updateJobBodySchema }),
    controller.update
  );

  router.delete(
    '/:jobId',
    csrfProtection,
    validateRequest({ params: jobIdParamSchema }),
    controller.remove
  );

  return router;
}
