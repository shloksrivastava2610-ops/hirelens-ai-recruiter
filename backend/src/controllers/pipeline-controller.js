import { Application } from '../models/application-model.js';
import { Candidate } from '../models/candidate-model.js';
import { Claim, VERIFICATION_STATES } from '../models/claim-model.js';
import { Evaluation } from '../models/evaluation-model.js';
import { Evidence } from '../models/evidence-model.js';
import { Job } from '../models/job-model.js';
import { Resume } from '../models/resume-model.js';
import { ScreeningRun } from '../models/screening-run-model.js';
import { analyzeJobDescription } from '../agents/jd-agent.js';
import { ingestResumeFile } from '../services/resume/ingest-service.js';
import { recordAuditEvent } from '../services/audit-service.js';
import { launchScreeningRunInBackground } from '../workers/screening-worker.js';
import { sendSuccess } from '../utils/api-response.js';
import { AppError, badRequest, notFound } from '../utils/app-error.js';

const AUTHORSHIP_DISCLAIMER =
  'Public GitHub activity can corroborate project existence and technical implementation, not conclusively prove individual authorship.';

const ELIGIBILITY_ORDER = {
  eligible: 0,
  needs_review: 1,
  ineligible: 2,
  insufficient_data: 3,
};

function countVerificationStates(claims = []) {
  const counts = {};
  for (const state of VERIFICATION_STATES) counts[state] = 0;
  for (const claim of claims) {
    if (claim.verificationState in counts) counts[claim.verificationState] += 1;
  }
  return counts;
}

export function createPipelineController({ env, logger }) {
  return {
    async analyzeJob(req, res) {
      const { jobId } = req.validated.params;
      const job = await Job.findById(jobId);
      if (!job) throw notFound('Job not found');

      const result = await analyzeJobDescription(job.description, { env });
      if (!result.ok) {
        throw new AppError({
          statusCode: result.code === 'GEMINI_NOT_CONFIGURED' ? 503 : 502,
          code: result.code || 'AI_ERROR',
          message: result.error || 'Failed to analyze job description.',
        });
      }

      job.requirements = {
        ...result.data,
        analyzedAt: new Date(),
      };
      if (job.mandatorySkills.length === 0 && result.data.mandatorySkills.length > 0) {
        job.mandatorySkills = result.data.mandatorySkills;
      }
      if (job.preferredSkills.length === 0 && result.data.preferredSkills.length > 0) {
        job.preferredSkills = result.data.preferredSkills;
      }
      await job.save();

      await recordAuditEvent(
        {
          userId: req.user.id,
          action: 'job.analyzed',
          resourceType: 'Job',
          resourceId: job._id,
          metadata: {
            mandatoryCount: result.data.mandatorySkills.length,
            preferredCount: result.data.preferredSkills.length,
          },
        },
        logger
      );

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Job description analyzed successfully',
        data: { jobId: String(job._id), requirements: job.requirements },
      });
    },

    async bulkUpload(req, res) {
      const { jobId } = req.validated.params;
      const job = await Job.findById(jobId).select('_id').lean();
      if (!job) throw notFound('Job not found');

      const files = Array.isArray(req.files) ? req.files : req.file ? [req.file] : [];
      if (files.length === 0) {
        throw badRequest('Please upload at least one PDF or DOCX resume file.');
      }

      const accepted = [];
      const rejected = [];

      for (const file of files) {
        const result = await ingestResumeFile({
          jobId: job._id,
          file,
          uploadedBy: req.user.id,
          source: 'bulk_upload',
          uploadDir: env.UPLOAD_DIR,
        });
        if (result.accepted) {
          accepted.push(result);
        } else {
          rejected.push(result);
        }
      }

      await recordAuditEvent(
        {
          userId: req.user.id,
          action: 'resumes.bulk_uploaded',
          resourceType: 'Job',
          resourceId: job._id,
          metadata: { acceptedCount: accepted.length, rejectedCount: rejected.length },
        },
        logger
      );

      return sendSuccess(res, {
        statusCode: accepted.length > 0 ? 201 : 400,
        message: `Processed ${files.length} file(s): ${accepted.length} accepted, ${rejected.length} rejected.`,
        data: {
          jobId: String(job._id),
          accepted,
          rejected,
        },
      });
    },

    async submitApplication(req, res) {
      const { jobId } = req.validated.params;
      const job = await Job.findById(jobId).select('_id').lean();
      if (!job) throw notFound('Job not found');
      if (!req.file) throw badRequest('A PDF or DOCX resume file is required.');

      const result = await ingestResumeFile({
        jobId: job._id,
        file: req.file,
        uploadedBy: req.user.id,
        source: 'manual',
        submittedOverrides: {
          fullName: req.body?.fullName,
          email: req.body?.email,
          phone: req.body?.phone,
          githubUrl: req.body?.githubUrl,
          portfolioUrl: req.body?.portfolioUrl,
        },
        uploadDir: env.UPLOAD_DIR,
      });

      if (!result.accepted) {
        throw new AppError({
          statusCode: 415,
          code: result.code || 'UNSUPPORTED_FILE_TYPE',
          message: result.message,
        });
      }

      return sendSuccess(res, {
        statusCode: 201,
        message: 'Application ingested successfully',
        data: result,
      });
    },

    async getProcessingStatus(req, res) {
      const { jobId } = req.validated.params;
      const job = await Job.findById(jobId).select('_id').lean();
      if (!job) throw notFound('Job not found');

      const [buckets, activeRun] = await Promise.all([
        Application.aggregate([
          { $match: { jobId: job._id } },
          { $group: { _id: '$processingStatus', count: { $sum: 1 } } },
        ]),
        ScreeningRun.findOne({ jobId: job._id })
          .sort({ createdAt: -1 })
          .select('_id status stage counts startedAt completedAt errors createdAt')
          .lean(),
      ]);

      const countsByStatus = {
        uploaded: 0,
        parsing: 0,
        parsed: 0,
        parse_failed: 0,
        extracting: 0,
        investigating: 0,
        scored: 0,
        failed: 0,
      };
      for (const b of buckets) {
        if (b._id in countsByStatus) countsByStatus[b._id] = b.count;
      }

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Processing status retrieved',
        data: {
          jobId: String(job._id),
          countsByStatus,
          latestScreeningRun: activeRun
            ? { ...activeRun, screeningRunId: String(activeRun._id) }
            : null,
        },
      });
    },

    async startScreening(req, res) {
      const { jobId } = req.validated.params;
      const { applicationIds, forceReevaluate } = req.validated.body;
      const idempotencyKey = req.get('idempotency-key')?.trim() || undefined;

      const job = await Job.findById(jobId).select('_id title').lean();
      if (!job) throw notFound('Job not found');

      if (idempotencyKey) {
        const existing = await ScreeningRun.findOne({ jobId: job._id, idempotencyKey }).lean();
        if (existing) {
          return sendSuccess(res, {
            statusCode: 202,
            message: 'Returning existing screening run for Idempotency-Key',
            data: { ...existing, screeningRunId: String(existing._id) },
          });
        }
      }

      const appFilter = { jobId: job._id };
      if (applicationIds && applicationIds.length > 0) {
        appFilter._id = { $in: applicationIds };
      } else if (!forceReevaluate) {
        appFilter.processingStatus = { $in: ['uploaded', 'parsed', 'failed', 'parse_failed'] };
      }

      let targetApps = await Application.find(appFilter).select('_id').lean();
      if (targetApps.length === 0 && !forceReevaluate) {
        // Fallback: re-run all applications if user explicitly hits Screen with none unscreened
        targetApps = await Application.find({ jobId: job._id }).select('_id').lean();
      }

      if (targetApps.length === 0) {
        throw badRequest('No applications found for this job. Upload resumes first.');
      }

      const run = await ScreeningRun.create({
        jobId: job._id,
        triggeredBy: req.user.id,
        ...(idempotencyKey ? { idempotencyKey } : {}),
        status: 'queued',
        stage: 'queued',
        applicationIds: targetApps.map((a) => a._id),
        counts: {
          total: targetApps.length,
          processed: 0,
          succeeded: 0,
          failed: 0,
          retried: 0,
        },
      });

      await recordAuditEvent(
        {
          userId: req.user.id,
          action: 'screening.started',
          resourceType: 'ScreeningRun',
          resourceId: run._id,
          metadata: { jobId: String(job._id), total: targetApps.length },
        },
        logger
      );

      launchScreeningRunInBackground(run._id, { env, logger });

      return sendSuccess(res, {
        statusCode: 202,
        message: 'Screening run started',
        data: {
          screeningRunId: String(run._id),
          jobId: String(job._id),
          status: run.status,
          stage: run.stage,
          counts: run.counts,
        },
      });
    },

    async getScreeningRun(req, res) {
      const { runId } = req.validated.params;
      const run = await ScreeningRun.findById(runId).lean();
      if (!run) throw notFound('Screening run not found');

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Screening run retrieved',
        data: { ...run, screeningRunId: String(run._id) },
      });
    },

    async getShortlist(req, res) {
      const { jobId } = req.validated.params;
      const { eligibility, recruiterDecision, minScore, search, page, limit } = req.validated.query;

      const job = await Job.findById(jobId).select('_id title').lean();
      if (!job) throw notFound('Job not found');

      const filter = { jobId: job._id };
      if (recruiterDecision) filter.recruiterDecision = recruiterDecision;

      const applications = await Application.find(filter)
        .populate('candidateId', 'fullName email phone profiles')
        .populate('resumeId', 'originalFilename parseStatus parseMetadata sizeBytes')
        .populate('latestEvaluationId')
        .lean();

      const appIds = applications.map((a) => a._id);
      const claims = await Claim.find({ applicationId: { $in: appIds } })
        .select('applicationId verificationState')
        .lean();
      const claimsByApp = new Map();
      for (const c of claims) {
        const key = String(c.applicationId);
        if (!claimsByApp.has(key)) claimsByApp.set(key, []);
        claimsByApp.get(key).push(c);
      }

      let rows = applications.map((app) => {
        const evalDoc = app.latestEvaluationId;
        const effectiveEligibility =
          evalDoc?.override?.overriddenEligibility || evalDoc?.eligibility || 'insufficient_data';
        const effectiveScore =
          evalDoc?.override?.overriddenScore ?? evalDoc?.overallScore ?? null;
        return {
          applicationId: String(app._id),
          candidate: app.candidateId
            ? {
                id: String(app.candidateId._id),
                fullName: app.candidateId.fullName,
                email: app.candidateId.email || '',
                profiles: app.candidateId.profiles || {},
              }
            : { fullName: 'Unknown Candidate', email: '', profiles: {} },
          resume: app.resumeId
            ? {
                id: String(app.resumeId._id),
                originalFilename: app.resumeId.originalFilename,
                parseStatus: app.resumeId.parseStatus,
                isLikelyScanned: Boolean(app.resumeId.parseMetadata?.isLikelyScanned),
                pageCount: app.resumeId.parseMetadata?.pageCount || 0,
              }
            : null,
          processingStatus: app.processingStatus,
          processingError: app.processingError?.message ? app.processingError : null,
          recruiterDecision: app.recruiterDecision,
          overallScore: evalDoc?.overallScore ?? null,
          overriddenScore: evalDoc?.override?.overriddenScore ?? null,
          effectiveScore,
          eligibility: evalDoc?.eligibility ?? null,
          effectiveEligibility: evalDoc ? effectiveEligibility : null,
          evidenceCoverage: evalDoc?.evidenceCoverage ?? 0,
          confidence: evalDoc?.confidence ?? 'low',
          uncertaintyFlags: evalDoc?.uncertaintyFlags || [],
          verificationCounts: countVerificationStates(claimsByApp.get(String(app._id)) || []),
          createdAt: app.createdAt,
        };
      });

      if (eligibility) {
        rows = rows.filter((r) => r.effectiveEligibility === eligibility);
      }
      if (minScore !== undefined) {
        rows = rows.filter((r) => r.effectiveScore !== null && r.effectiveScore >= minScore);
      }
      if (search) {
        const q = search.toLowerCase();
        rows = rows.filter(
          (r) =>
            r.candidate.fullName.toLowerCase().includes(q) ||
            r.candidate.email.toLowerCase().includes(q) ||
            (r.resume?.originalFilename || '').toLowerCase().includes(q)
        );
      }

      // Deterministic ranking: eligibility tier -> score desc -> evidenceCoverage desc -> createdAt asc
      rows.sort((a, b) => {
        const ea = a.effectiveEligibility ? ELIGIBILITY_ORDER[a.effectiveEligibility] ?? 4 : 5;
        const eb = b.effectiveEligibility ? ELIGIBILITY_ORDER[b.effectiveEligibility] ?? 4 : 5;
        if (ea !== eb) return ea - eb;
        const sa = a.effectiveScore ?? -1;
        const sb = b.effectiveScore ?? -1;
        if (sb !== sa) return sb - sa;
        if (b.evidenceCoverage !== a.evidenceCoverage) return b.evidenceCoverage - a.evidenceCoverage;
        return new Date(a.createdAt) - new Date(b.createdAt);
      });

      const total = rows.length;
      const paged = rows.slice((page - 1) * limit, page * limit);

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Shortlist retrieved successfully',
        data: paged,
        meta: {
          pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
          disclaimer: AUTHORSHIP_DISCLAIMER,
          geminiConfigured: Boolean(env.GEMINI_API_KEY && env.GEMINI_MODEL),
        },
      });
    },

    async getApplicationDetails(req, res) {
      const { applicationId } = req.validated.params;
      const app = await Application.findById(applicationId)
        .populate('candidateId', 'fullName email phone profiles')
        .populate('resumeId', 'originalFilename mimeType sizeBytes sha256 parseStatus parseMetadata createdAt')
        .populate('jobId', 'title company location mandatorySkills preferredSkills scoringWeights')
        .populate('recruiterNotes.authorId', 'name email')
        .lean();

      if (!app) throw notFound('Application not found');

      const [evaluation, claims, evidence] = await Promise.all([
        app.latestEvaluationId
          ? Evaluation.findById(app.latestEvaluationId).lean()
          : Evaluation.findOne({ applicationId: app._id }).sort({ version: -1 }).lean(),
        Claim.find({ applicationId: app._id }).lean(),
        Evidence.find({ applicationId: app._id }).sort({ sourceType: 1 }).lean(),
      ]);

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Application details retrieved',
        data: {
          application: app,
          evaluation,
          claims,
          evidence,
          verificationSummary: countVerificationStates(claims),
          disclaimer: AUTHORSHIP_DISCLAIMER,
          geminiConfigured: Boolean(env.GEMINI_API_KEY && env.GEMINI_MODEL),
        },
      });
    },

    async getEvaluation(req, res) {
      const { applicationId } = req.validated.params;
      const evaluation = await Evaluation.findOne({ applicationId }).sort({ version: -1 }).lean();
      if (!evaluation) throw notFound('Evaluation not found for this application');

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Evaluation retrieved',
        data: evaluation,
      });
    },

    async getEvidence(req, res) {
      const { applicationId } = req.validated.params;
      const exists = await Application.exists({ _id: applicationId });
      if (!exists) throw notFound('Application not found');

      const [claims, evidence] = await Promise.all([
        Claim.find({ applicationId }).lean(),
        Evidence.find({ applicationId }).lean(),
      ]);

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Evidence findings retrieved',
        data: {
          applicationId,
          claims,
          evidence,
          summary: countVerificationStates(claims),
          disclaimer: AUTHORSHIP_DISCLAIMER,
        },
      });
    },

    async reinvestigate(req, res) {
      const { applicationId } = req.validated.params;
      const application = await Application.findById(applicationId).select('_id jobId').lean();
      if (!application) throw notFound('Application not found');

      const run = await ScreeningRun.create({
        jobId: application.jobId,
        triggeredBy: req.user.id,
        status: 'queued',
        stage: 'queued',
        applicationIds: [application._id],
        counts: { total: 1, processed: 0, succeeded: 0, failed: 0, retried: 1 },
      });

      await recordAuditEvent(
        {
          userId: req.user.id,
          action: 'evidence.reinvestigated',
          resourceType: 'Application',
          resourceId: application._id,
          metadata: { screeningRunId: String(run._id) },
        },
        logger
      );

      launchScreeningRunInBackground(run._id, { env, logger });

      return sendSuccess(res, {
        statusCode: 202,
        message: 'Re-investigation started',
        data: {
          applicationId: String(application._id),
          screeningRunId: String(run._id),
        },
      });
    },

    async updateDecision(req, res) {
      const { applicationId } = req.validated.params;
      const { decision, note } = req.validated.body;

      const application = await Application.findById(applicationId);
      if (!application) throw notFound('Application not found');

      application.recruiterDecision = decision;
      application.decisionUpdatedBy = req.user.id;
      application.decisionUpdatedAt = new Date();
      if (note) {
        application.recruiterNotes.push({
          authorId: req.user.id,
          text: note,
          createdAt: new Date(),
        });
      }
      await application.save();

      await recordAuditEvent(
        {
          userId: req.user.id,
          action: 'application.decision_updated',
          resourceType: 'Application',
          resourceId: application._id,
          metadata: { decision },
        },
        logger
      );

      return sendSuccess(res, {
        statusCode: 200,
        message: `Candidate decision updated to "${decision}"`,
        data: {
          applicationId: String(application._id),
          recruiterDecision: application.recruiterDecision,
          decisionUpdatedAt: application.decisionUpdatedAt,
        },
      });
    },

    async addNote(req, res) {
      const { applicationId } = req.validated.params;
      const { text } = req.validated.body;

      const application = await Application.findById(applicationId);
      if (!application) throw notFound('Application not found');

      const note = { authorId: req.user.id, text, createdAt: new Date() };
      application.recruiterNotes.push(note);
      await application.save();

      await recordAuditEvent(
        {
          userId: req.user.id,
          action: 'application.note_added',
          resourceType: 'Application',
          resourceId: application._id,
          metadata: {},
        },
        logger
      );

      return sendSuccess(res, {
        statusCode: 201,
        message: 'Recruiter note added',
        data: application.recruiterNotes[application.recruiterNotes.length - 1],
      });
    },

    async overrideEvaluation(req, res) {
      const { applicationId } = req.validated.params;
      const { overriddenScore, overriddenEligibility, reason } = req.validated.body;

      const evaluation = await Evaluation.findOne({ applicationId }).sort({ version: -1 });
      if (!evaluation) throw notFound('No evaluation found to override');

      evaluation.override = {
        overriddenScore: overriddenScore ?? evaluation.override?.overriddenScore ?? null,
        overriddenEligibility:
          overriddenEligibility ?? evaluation.override?.overriddenEligibility ?? null,
        reason,
        overriddenBy: req.user.id,
        overriddenAt: new Date(),
      };
      await evaluation.save();

      await recordAuditEvent(
        {
          userId: req.user.id,
          action: 'evaluation.overridden',
          resourceType: 'Evaluation',
          resourceId: evaluation._id,
          metadata: {
            originalScore: evaluation.overallScore,
            overriddenScore: evaluation.override.overriddenScore,
            overriddenEligibility: evaluation.override.overriddenEligibility,
          },
        },
        logger
      );

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Evaluation override recorded (original deterministic score preserved)',
        data: evaluation,
      });
    },
  };
}
