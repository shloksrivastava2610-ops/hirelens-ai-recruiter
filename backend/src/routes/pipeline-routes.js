import { Router } from 'express';
import { createPipelineController } from '../controllers/pipeline-controller.js';
import { createResumeUploadMiddleware } from '../middleware/upload.js';
import { validateRequest } from '../middleware/validate.js';
import { jobIdParamSchema } from '../validators/job-validators.js';
import {
  addNoteBodySchema,
  applicationIdParamSchema,
  overrideEvaluationBodySchema,
  runIdParamSchema,
  shortlistQuerySchema,
  startScreeningBodySchema,
  updateDecisionBodySchema,
} from '../validators/pipeline-validators.js';

export function createPipelineRouters({ env, logger, requireAuth, csrfProtection }) {
  const controller = createPipelineController({ env, logger });
  const upload = createResumeUploadMiddleware({
    maxFileSizeMb: env.MAX_FILE_SIZE_MB,
    maxFilesPerBatch: env.MAX_FILES_PER_BATCH,
  });

  // Job-scoped pipeline routes mounted under /api/jobs
  const jobPipelineRouter = Router();
  jobPipelineRouter.use(requireAuth);

  jobPipelineRouter.post(
    '/:jobId/analyze',
    csrfProtection,
    validateRequest({ params: jobIdParamSchema }),
    controller.analyzeJob
  );

  jobPipelineRouter.post(
    '/:jobId/bulk-upload',
    csrfProtection,
    validateRequest({ params: jobIdParamSchema }),
    upload.array('resumes', env.MAX_FILES_PER_BATCH),
    controller.bulkUpload
  );

  jobPipelineRouter.post(
    '/:jobId/applications',
    csrfProtection,
    validateRequest({ params: jobIdParamSchema }),
    upload.single('resume'),
    controller.submitApplication
  );

  jobPipelineRouter.get(
    '/:jobId/processing-status',
    validateRequest({ params: jobIdParamSchema }),
    controller.getProcessingStatus
  );

  jobPipelineRouter.post(
    '/:jobId/screen',
    csrfProtection,
    validateRequest({ params: jobIdParamSchema, body: startScreeningBodySchema }),
    controller.startScreening
  );

  jobPipelineRouter.get(
    '/:jobId/shortlist',
    validateRequest({ params: jobIdParamSchema, query: shortlistQuerySchema }),
    controller.getShortlist
  );

  // Screening run status router mounted under /api/screening-runs
  const screeningRunRouter = Router();
  screeningRunRouter.use(requireAuth);
  screeningRunRouter.get(
    '/:runId',
    validateRequest({ params: runIdParamSchema }),
    controller.getScreeningRun
  );

  // Application intelligence & recruiter workflow router mounted under /api/applications
  const applicationRouter = Router();
  applicationRouter.use(requireAuth);

  applicationRouter.get(
    '/:applicationId',
    validateRequest({ params: applicationIdParamSchema }),
    controller.getApplicationDetails
  );
  applicationRouter.get(
    '/:applicationId/evaluation',
    validateRequest({ params: applicationIdParamSchema }),
    controller.getEvaluation
  );
  applicationRouter.get(
    '/:applicationId/evidence',
    validateRequest({ params: applicationIdParamSchema }),
    controller.getEvidence
  );
  applicationRouter.post(
    '/:applicationId/reinvestigate',
    csrfProtection,
    validateRequest({ params: applicationIdParamSchema }),
    controller.reinvestigate
  );
  applicationRouter.patch(
    '/:applicationId/status',
    csrfProtection,
    validateRequest({ params: applicationIdParamSchema, body: updateDecisionBodySchema }),
    controller.updateDecision
  );
  applicationRouter.post(
    '/:applicationId/notes',
    csrfProtection,
    validateRequest({ params: applicationIdParamSchema, body: addNoteBodySchema }),
    controller.addNote
  );
  applicationRouter.post(
    '/:applicationId/evaluation/override',
    csrfProtection,
    validateRequest({ params: applicationIdParamSchema, body: overrideEvaluationBodySchema }),
    controller.overrideEvaluation
  );

  return { jobPipelineRouter, screeningRunRouter, applicationRouter };
}
