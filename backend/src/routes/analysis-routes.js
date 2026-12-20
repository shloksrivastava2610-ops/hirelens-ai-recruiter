import { Router } from 'express';
import { createAnalysisController } from '../controllers/analysis-controller.js';
import { createResumeUploadMiddleware } from '../middleware/upload.js';
import { createAiRateLimiter } from '../middleware/rate-limit.js';
import { validateRequest } from '../middleware/validate.js';
import {
  analysisCandidateParamSchema,
  analysisIdParamSchema,
  candidateIdParamSchema,
  chatBodySchema,
  compareCandidatesBodySchema,
  createAnalysisBodySchema,
  listAnalysesQuerySchema,
  resultsQuerySchema,
  retryAnalysisBodySchema,
  updateAnalysisBodySchema,
} from '../validators/analysis-validators.js';

export const MAX_ANALYSIS_RESUMES = 100;

export function createAnalysisRouters({ env, logger, requireAuth, csrfProtection }) {
  const controller = createAnalysisController({ env, logger });
  const upload = createResumeUploadMiddleware({
    maxFileSizeMb: env.MAX_FILE_SIZE_MB,
    maxFilesPerBatch: MAX_ANALYSIS_RESUMES,
  });
  const aiLimiter = createAiRateLimiter({ windowMs: 60_000, max: 30 });

  const analysisRouter = Router();
  analysisRouter.use(requireAuth);

  analysisRouter.post(
    '/',
    csrfProtection,
    validateRequest({ body: createAnalysisBodySchema }),
    controller.create
  );
  analysisRouter.get('/', validateRequest({ query: listAnalysesQuerySchema }), controller.list);
  analysisRouter.get(
    '/:analysisId',
    validateRequest({ params: analysisIdParamSchema }),
    controller.getById
  );
  analysisRouter.patch(
    '/:analysisId',
    csrfProtection,
    validateRequest({ params: analysisIdParamSchema, body: updateAnalysisBodySchema }),
    controller.update
  );
  analysisRouter.delete(
    '/:analysisId',
    csrfProtection,
    validateRequest({ params: analysisIdParamSchema }),
    controller.remove
  );

  analysisRouter.post(
    '/:analysisId/extract-requirements',
    aiLimiter,
    csrfProtection,
    validateRequest({ params: analysisIdParamSchema }),
    controller.extractRequirements
  );

  analysisRouter.post(
    '/:analysisId/resumes',
    csrfProtection,
    validateRequest({ params: analysisIdParamSchema }),
    upload.array('resumes', MAX_ANALYSIS_RESUMES),
    controller.uploadResumes
  );
  analysisRouter.delete(
    '/:analysisId/resumes/:candidateId',
    csrfProtection,
    validateRequest({ params: analysisCandidateParamSchema }),
    controller.removeResume
  );

  analysisRouter.post(
    '/:analysisId/run',
    aiLimiter,
    csrfProtection,
    validateRequest({ params: analysisIdParamSchema }),
    controller.runAnalysis
  );
  analysisRouter.get(
    '/:analysisId/status',
    validateRequest({ params: analysisIdParamSchema }),
    controller.getStatus
  );
  analysisRouter.post(
    '/:analysisId/retry',
    aiLimiter,
    csrfProtection,
    validateRequest({ params: analysisIdParamSchema, body: retryAnalysisBodySchema }),
    controller.retryFailed
  );

  analysisRouter.get(
    '/:analysisId/results',
    validateRequest({ params: analysisIdParamSchema, query: resultsQuerySchema }),
    controller.getResults
  );
  analysisRouter.get(
    '/:analysisId/candidates',
    validateRequest({ params: analysisIdParamSchema }),
    controller.listCandidates
  );
  analysisRouter.get(
    '/:analysisId/candidates/:candidateId',
    validateRequest({ params: analysisCandidateParamSchema }),
    controller.getCandidate
  );
  analysisRouter.get(
    '/:analysisId/candidates/:candidateId/evidence',
    validateRequest({ params: analysisCandidateParamSchema }),
    controller.getScopedCandidateEvidence
  );

  analysisRouter.post(
    '/:analysisId/compare',
    csrfProtection,
    validateRequest({ params: analysisIdParamSchema, body: compareCandidatesBodySchema }),
    controller.compare
  );

  analysisRouter.get(
    '/:analysisId/chat',
    validateRequest({ params: analysisIdParamSchema }),
    controller.getChat
  );
  analysisRouter.post(
    '/:analysisId/chat',
    aiLimiter,
    csrfProtection,
    validateRequest({ params: analysisIdParamSchema, body: chatBodySchema }),
    controller.postChat
  );
  analysisRouter.delete(
    '/:analysisId/chat',
    csrfProtection,
    validateRequest({ params: analysisIdParamSchema }),
    controller.clearChat
  );

  // Evidence lookup scoped under /api/candidates/:candidateId/evidence
  const candidateEvidenceRouter = Router();
  candidateEvidenceRouter.use(requireAuth);
  candidateEvidenceRouter.get(
    '/:candidateId/evidence',
    validateRequest({ params: candidateIdParamSchema }),
    controller.getCandidateEvidence
  );

  return { analysisRouter, candidateEvidenceRouter };
}
