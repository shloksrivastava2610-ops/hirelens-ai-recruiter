import { Application } from '../models/application-model.js';
import { Candidate } from '../models/candidate-model.js';
import { Claim } from '../models/claim-model.js';
import { Evaluation } from '../models/evaluation-model.js';
import { Job } from '../models/job-model.js';
import { Resume } from '../models/resume-model.js';
import { ScreeningRun } from '../models/screening-run-model.js';
import { isGeminiConfigured } from '../config/gemini.js';
import { extractResumeClaims } from '../agents/resume-agent.js';
import { generateInvestigationReport } from '../agents/report-agent.js';
import {
  collectEvidenceForApplication,
  verifyApplicationClaims,
} from '../services/evidence/verification-service.js';
import {
  buildDeterministicReport,
  evaluateCandidateDeterministically,
} from '../services/matching/scoring-service.js';

const APP_CONCURRENCY = 3;

async function mapWithConcurrency(items, concurrency, workerFn) {
  const results = [];
  let index = 0;

  async function next() {
    while (index < items.length) {
      const currentIndex = index;
      index += 1;
      results[currentIndex] = await workerFn(items[currentIndex], currentIndex);
    }
  }

  const runners = Array.from({ length: Math.min(concurrency, items.length) }, () => next());
  await Promise.all(runners);
  return results;
}

/**
 * Mark any screening runs left stuck in "processing" after a server restart as partial_failure.
 */
export async function recoverOrphanedRuns(logger) {
  try {
    const result = await ScreeningRun.updateMany(
      { status: 'processing' },
      {
        $set: {
          status: 'partial_failure',
          completedAt: new Date(),
        },
      }
    );
    if (result.modifiedCount > 0) {
      logger?.warn('Recovered orphaned screening runs on startup', {
        count: result.modifiedCount,
      });
    }
  } catch (err) {
    logger?.error('Failed to recover orphaned screening runs', { error: err });
  }
}

/**
 * Execute the full core pipeline for one application:
 * Resume text -> AI Claim Extraction (if configured) -> Evidence Investigation ->
 * Verification (with deterministic guard) -> Deterministic Scoring -> Grounded Report.
 */
export async function processSingleApplication({
  applicationId,
  job,
  screeningRunId = null,
  env,
  logger,
  urlCache = new Map(),
  clientOverride = null,
  fetchFn,
  lookupFn,
}) {
  const application = await Application.findById(applicationId);
  if (!application) throw new Error('Application not found');

  const candidate = await Candidate.findById(application.candidateId);
  const resume = await Resume.findById(application.resumeId).select('+extractedText +parseMetadata.pages');
  if (!resume) throw new Error('Resume record not found');

  const resumeText = resume.extractedText || '';
  const discoveredUrls = application.extractedProfile?.discoveredUrls || [];

  // Stage 1: Claim Extraction
  application.processingStatus = 'extracting';
  application.latestScreeningRunId = screeningRunId;
  await application.save();

  const geminiReady = Boolean(clientOverride || isGeminiConfigured(env));
  let extractedProfile = application.extractedProfile || {};
  let claimDocs = [];

  if (resume.parseStatus === 'parsed' && resumeText.trim()) {
    await Claim.deleteMany({ applicationId: application._id });

    const allowedUrls = discoveredUrls.map((u) => (typeof u === 'string' ? u : u.url));
    if (geminiReady) {
      const aiExtract = await extractResumeClaims(
        { resumeText, allowedUrls },
        { env, clientOverride }
      );
      if (aiExtract.ok) {
        extractedProfile = {
          ...extractedProfile,
          headline: aiExtract.data.headline,
          skills: aiExtract.data.skills,
          totalYearsExperience: aiExtract.data.totalYearsExperience,
          experience: aiExtract.data.experience,
          education: aiExtract.data.education,
          projects: aiExtract.data.projects,
          discoveredUrls,
        };
        application.extractedProfile = extractedProfile;

        if (aiExtract.data.claims.length > 0) {
          claimDocs = await Claim.insertMany(
            aiExtract.data.claims.map((c) => ({
              applicationId: application._id,
              jobId: job._id,
              category: c.category,
              statement: c.statement,
              sourceExcerpt: c.sourceExcerpt,
              sourcePage: c.sourcePage,
              relatedUrls: c.relatedUrls,
              verificationState: 'self_reported',
              confidence: 'none',
            }))
          );
        }
      } else {
        logger?.warn('Gemini resume extraction failed; continuing with deterministic URL evidence', {
          applicationId: String(application._id),
          code: aiExtract.code,
        });
      }
    }

    // Ensure every discovered public project/GitHub URL has at least one verifiable claim record
    // even when Gemini is not configured or omitted a link.
    if (claimDocs.length === 0 && discoveredUrls.length > 0) {
      const linkClaims = discoveredUrls
        .filter((u) => u.type !== 'linkedin')
        .slice(0, 10)
        .map((u) => ({
          applicationId: application._id,
          jobId: job._id,
          category: u.type === 'certificate' ? 'certification' : 'project',
          statement: `Resume lists external ${u.type.replace('_', ' ')} link: ${u.url}`,
          sourceExcerpt: u.url,
          sourcePage: null,
          relatedUrls: [u.url],
          verificationState: 'self_reported',
          confidence: 'none',
        }));
      if (linkClaims.length > 0) {
        claimDocs = await Claim.insertMany(linkClaims);
      }
    }
  }

  // Stage 2: External Evidence Investigation (GitHub + SSRF-safe websites)
  application.processingStatus = 'investigating';
  await application.save();

  const evidenceDocs =
    resume.parseStatus === 'parsed'
      ? await collectEvidenceForApplication({
          applicationId: application._id,
          jobId: job._id,
          discoveredUrls,
          env,
          urlCache,
          fetchFn,
          lookupFn,
        })
      : [];

  // Stage 3: Claim Verification (Gemini + deterministic citation guard, or deterministic link check)
  const { claims: verifiedClaims } = await verifyApplicationClaims({
    applicationId: application._id,
    claims: claimDocs,
    evidenceDocs,
    env,
    clientOverride,
  });

  // Stage 4: Deterministic Scoring & Eligibility
  const scoreResult = evaluateCandidateDeterministically({
    job,
    parseStatus: resume.parseStatus,
    isLikelyScanned: resume.parseMetadata?.isLikelyScanned,
    resumeText,
    extractedProfile,
    claims: verifiedClaims,
    evidenceRecords: evidenceDocs,
    geminiConfigured: geminiReady,
  });

  // Stage 5: Grounded Investigation Report
  let report = buildDeterministicReport({
    candidateName: candidate?.fullName || 'Candidate',
    evaluation: scoreResult,
    claims: verifiedClaims,
    evidenceRecords: evidenceDocs,
  });

  if (geminiReady && resume.parseStatus === 'parsed') {
    const aiReport = await generateInvestigationReport(
      {
        jobTitle: job.title,
        candidateName: candidate?.fullName || 'Candidate',
        evaluation: scoreResult,
        claims: verifiedClaims,
        evidenceRecords: evidenceDocs,
      },
      { env, clientOverride }
    );
    if (aiReport.ok) {
      report = {
        ...aiReport.data,
        generatedBy: 'gemini_grounded',
      };
    }
  }

  const prevEval = await Evaluation.findOne({ applicationId: application._id })
    .sort({ version: -1 })
    .select('version')
    .lean();

  const evaluation = await Evaluation.create({
    applicationId: application._id,
    jobId: job._id,
    screeningRunId,
    version: (prevEval?.version || 0) + 1,
    ...scoreResult,
    report,
  });

  application.latestEvaluationId = evaluation._id;
  application.processingStatus = resume.parseStatus === 'parsed' ? 'scored' : 'parse_failed';
  application.processingError =
    resume.parseStatus === 'parsed'
      ? { stage: '', code: '', message: '', retryable: true }
      : {
          stage: 'parsing',
          code: 'PARSE_FAILED',
          message: resume.parseMetadata?.errorMessage || 'Could not parse resume text.',
          retryable: false,
        };
  await application.save();

  return { applicationId: String(application._id), evaluationId: String(evaluation._id) };
}

/**
 * Execute a ScreeningRun batch asynchronously with bounded concurrency and failure isolation.
 */
export async function executeScreeningRun(runId, { env, logger, clientOverride, fetchFn, lookupFn } = {}) {
  const run = await ScreeningRun.findById(runId);
  if (!run) return;

  run.status = 'processing';
  run.stage = 'investigating';
  run.startedAt = new Date();
  await run.save();

  const job = await Job.findById(run.jobId).lean();
  if (!job) {
    run.status = 'failed';
    run.stage = 'done';
    run.completedAt = new Date();
    run.errors.push({ stage: 'setup', code: 'JOB_NOT_FOUND', message: 'Target job no longer exists.' });
    await run.save();
    return;
  }

  const urlCache = new Map();
  let processed = 0;
  let succeeded = 0;
  let failed = 0;
  const errors = [];

  await mapWithConcurrency(run.applicationIds, APP_CONCURRENCY, async (appId) => {
    try {
      await processSingleApplication({
        applicationId: appId,
        job,
        screeningRunId: run._id,
        env,
        logger,
        urlCache,
        clientOverride,
        fetchFn,
        lookupFn,
      });
      succeeded += 1;
    } catch (err) {
      failed += 1;
      errors.push({
        applicationId: appId,
        stage: 'pipeline',
        code: err?.code || 'PROCESSING_ERROR',
        message: err?.message || 'Unexpected error processing application.',
      });
      await Application.findByIdAndUpdate(appId, {
        processingStatus: 'failed',
        processingError: {
          stage: 'pipeline',
          code: err?.code || 'PROCESSING_ERROR',
          message: err?.message || 'Unexpected error processing application.',
          retryable: true,
        },
      }).catch(() => {});
      logger?.error('Screening failed for application', {
        runId: String(run._id),
        applicationId: String(appId),
        error: err,
      });
    } finally {
      processed += 1;
      await ScreeningRun.findByIdAndUpdate(run._id, {
        'counts.processed': processed,
        'counts.succeeded': succeeded,
        'counts.failed': failed,
      }).catch(() => {});
    }
  });

  run.counts = {
    total: run.applicationIds.length,
    processed,
    succeeded,
    failed,
    retried: run.counts?.retried || 0,
  };
  run.errors = errors;
  run.stage = 'done';
  run.completedAt = new Date();
  run.status =
    failed === 0 ? 'completed' : succeeded === 0 ? 'failed' : 'partial_failure';
  await run.save();
}

export function launchScreeningRunInBackground(runId, options) {
  setImmediate(() => {
    executeScreeningRun(runId, options).catch((err) => {
      options?.logger?.error('Fatal screening worker error', { runId: String(runId), error: err });
    });
  });
}
