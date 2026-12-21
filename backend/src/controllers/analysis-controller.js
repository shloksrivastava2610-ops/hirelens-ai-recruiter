import { Analysis } from '../models/analysis-model.js';
import {
  AnalysisCandidate,
  CANDIDATE_VERIFICATION_STATUSES,
} from '../models/analysis-candidate-model.js';
import { AnalysisEvidence } from '../models/analysis-evidence-model.js';
import { ChatMessage } from '../models/chat-message-model.js';
import { detectFileType } from '../middleware/upload.js';
import {
  computeSha256,
  sanitizeOriginalFilename,
} from '../services/storage/local-storage.js';
import { parseResumeBuffer } from '../services/resume/resume-parser.js';
import { extractSignalsFromResumeText } from '../services/resume/signal-extractor.js';
import { extractJdIntelligence } from '../agents/analysis-agent.js';
import { askAnalysisChatbot } from '../agents/analyst-agent.js';
import { buildCandidateComparison } from '../services/analysis/compare-service.js';
import { buildDashboardAnalytics } from '../services/analysis/dashboard-service.js';
import { launchAnalysisInBackground } from '../workers/analysis-worker.js';
import { MAX_ANALYSIS_RESUMES } from '../routes/analysis-routes.js';
import { recordAuditEvent } from '../services/audit-service.js';
import { sendSuccess } from '../utils/api-response.js';
import { AppError, badRequest, notFound } from '../utils/app-error.js';

const PARSE_CONCURRENCY = 5;

async function mapWithConcurrency(items, concurrency, fn) {
  const results = new Array(items.length);
  let nextIdx = 0;

  async function worker() {
    while (nextIdx < items.length) {
      const idx = nextIdx;
      nextIdx += 1;
      results[idx] = await fn(items[idx], idx);
    }
  }

  const count = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: count }, () => worker()));
  return results;
}

const AUTHORSHIP_DISCLAIMER =
  'Public GitHub activity can corroborate project existence and technical implementation, not conclusively prove individual authorship. Unavailable or missing evidence does not imply dishonesty.';

function countVerificationStates(claims = []) {
  const counts = {};
  for (const s of CANDIDATE_VERIFICATION_STATUSES) counts[s] = 0;
  for (const c of claims) {
    if (c.verificationStatus in counts) counts[c.verificationStatus] += 1;
  }
  return counts;
}

async function requireOwnedAnalysis(analysisId, ownerId) {
  const analysis = await Analysis.findOne({ _id: analysisId, ownerId });
  if (!analysis) throw notFound('Analysis not found');
  return analysis;
}

export function createAnalysisController({ env, logger }) {
  return {
    async create(req, res) {
      const {
        title,
        company,
        jobDescription,
        requiredSkills,
        preferredSkills,
        mustHaveRequirements,
        extractedRequirements,
        scoringWeights,
      } = req.validated.body;

      const analysis = await Analysis.create({
        ownerId: req.user.id,
        title,
        company,
        jobDescription: jobDescription || '',
        requiredSkills: requiredSkills || [],
        preferredSkills: preferredSkills || [],
        mustHaveRequirements: mustHaveRequirements || [],
        extractedRequirements: extractedRequirements
          ? { ...extractedRequirements, analyzedAt: new Date(), source: 'manual' }
          : (requiredSkills || []).length > 0
            ? {
                roleTitle: title || '',
                mandatorySkills: requiredSkills,
                preferredSkills: preferredSkills || [],
                requiredExperience: '',
                minYearsExperience: null,
                responsibilities: [],
                projectRequirements: mustHaveRequirements || [],
                requiredTechnologies: requiredSkills,
                educationRequirements: '',
                optionalQualifications: [],
                analyzedAt: new Date(),
                modelName: 'recruiter_input',
                source: 'manual',
              }
            : null,
        scoringWeights,
        status: 'draft',
        currentStage: 'idle',
      });

      await recordAuditEvent(
        {
          userId: req.user.id,
          action: 'analysis.created',
          resourceType: 'Analysis',
          resourceId: analysis._id,
          metadata: { title: analysis.title, company: analysis.company },
        },
        logger
      );

      return sendSuccess(res, {
        statusCode: 201,
        message: 'Analysis created',
        data: analysis.toJSON(),
      });
    },

    async list(req, res) {
      const { status, page, limit } = req.validated.query;
      const filter = { ownerId: req.user.id };
      if (status) filter.status = status;

      const [analyses, total] = await Promise.all([
        Analysis.find(filter)
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        Analysis.countDocuments(filter),
      ]);

      const ids = analyses.map((a) => a._id);
      const candCounts = await AnalysisCandidate.aggregate([
        { $match: { analysisId: { $in: ids } } },
        { $group: { _id: '$analysisId', count: { $sum: 1 } } },
      ]);
      const countMap = new Map(candCounts.map((c) => [String(c._id), c.count]));

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Analyses retrieved',
        data: analyses.map(({ __v, ...rest }) => ({
          ...rest,
          candidateCount: countMap.get(String(rest._id)) || 0,
        })),
        meta: {
          pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        },
      });
    },

    async getById(req, res) {
      const analysis = await requireOwnedAnalysis(req.validated.params.analysisId, req.user.id);
      const candidateCount = await AnalysisCandidate.countDocuments({ analysisId: analysis._id });

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Analysis retrieved',
        data: { ...analysis.toJSON(), candidateCount },
        meta: {
          geminiConfigured: Boolean(env.GEMINI_API_KEY && env.GEMINI_MODEL),
          disclaimer: AUTHORSHIP_DISCLAIMER,
        },
      });
    },

    async update(req, res) {
      const analysis = await requireOwnedAnalysis(req.validated.params.analysisId, req.user.id);
      const data = req.validated.body;

      if (data.title !== undefined) analysis.title = data.title;
      if (data.company !== undefined) analysis.company = data.company;
      if (data.jobDescription !== undefined) analysis.jobDescription = data.jobDescription;
      if (data.requiredSkills !== undefined) analysis.requiredSkills = data.requiredSkills;
      if (data.preferredSkills !== undefined) analysis.preferredSkills = data.preferredSkills;
      if (data.mustHaveRequirements !== undefined) {
        analysis.mustHaveRequirements = data.mustHaveRequirements;
      }
      if (data.extractedRequirements !== undefined) {
        analysis.extractedRequirements = {
          ...data.extractedRequirements,
          analyzedAt: new Date(),
          source: 'manual',
        };
      }
      await analysis.save();

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Analysis updated',
        data: analysis.toJSON(),
      });
    },

    async remove(req, res) {
      const analysis = await requireOwnedAnalysis(req.validated.params.analysisId, req.user.id);

      await Promise.all([
        AnalysisCandidate.deleteMany({ analysisId: analysis._id, ownerId: req.user.id }),
        AnalysisEvidence.deleteMany({ analysisId: analysis._id, ownerId: req.user.id }),
        ChatMessage.deleteMany({ analysisId: analysis._id, ownerId: req.user.id }),
        Analysis.deleteOne({ _id: analysis._id, ownerId: req.user.id }),
      ]);

      await recordAuditEvent(
        {
          userId: req.user.id,
          action: 'analysis.deleted',
          resourceType: 'Analysis',
          resourceId: analysis._id,
          metadata: { title: analysis.title },
        },
        logger
      );

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Analysis and all associated candidate, evidence, and chat records deleted',
        data: { id: String(analysis._id) },
      });
    },

    async extractRequirements(req, res) {
      const analysis = await requireOwnedAnalysis(req.validated.params.analysisId, req.user.id);
      const result = await extractJdIntelligence(analysis.jobDescription, { env });

      if (!result.ok) {
        throw new AppError({
          statusCode: result.code === 'GEMINI_NOT_CONFIGURED' ? 503 : 502,
          code: result.code || 'AI_ERROR',
          message: result.error || 'Could not extract job requirements.',
        });
      }

      analysis.extractedRequirements = {
        ...result.data,
        analyzedAt: new Date(),
        modelName: env.GEMINI_MODEL || 'gemini',
        source: 'gemini',
      };
      if (!analysis.title && result.data.roleTitle) {
        analysis.title = result.data.roleTitle;
      }
      await analysis.save();

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Job requirements extracted',
        data: analysis.extractedRequirements,
      });
    },

    async uploadResumes(req, res) {
      const analysis = await requireOwnedAnalysis(req.validated.params.analysisId, req.user.id);
      const files = Array.isArray(req.files) ? req.files : [];
      if (files.length === 0) {
        throw badRequest('Please upload at least one PDF resume.');
      }

      const existingCount = await AnalysisCandidate.countDocuments({ analysisId: analysis._id });
      if (existingCount + files.length > MAX_ANALYSIS_RESUMES) {
        throw new AppError({
          statusCode: 400,
          code: 'MAX_RESUMES_EXCEEDED',
          message: `Maximum ${MAX_ANALYSIS_RESUMES} resumes allowed per analysis (currently ${existingCount}, attempted to add ${files.length}).`,
        });
      }

      const accepted = [];
      const rejected = [];
      const uniqueValidFiles = [];
      const seenHashes = new Set();

      // 1. Validate magic bytes & deduplicate in memory before touching MongoDB.
      for (const file of files) {
        const safeName = sanitizeOriginalFilename(file.originalname);
        const typeCheck = detectFileType(file.buffer, safeName);

        if (!typeCheck.valid || typeCheck.mimeType !== 'application/pdf') {
          rejected.push({
            filename: safeName,
            code: 'INVALID_PDF',
            message:
              typeCheck.mimeType && typeCheck.mimeType !== 'application/pdf'
                ? 'Only PDF files are currently supported in the Analysis workspace.'
                : typeCheck.reason,
          });
          continue;
        }

        const sha256 = computeSha256(file.buffer);
        if (seenHashes.has(sha256)) {
          rejected.push({
            filename: safeName,
            code: 'DUPLICATE_FILE',
            message: 'This exact PDF resume was already uploaded to this analysis.',
          });
          continue;
        }
        seenHashes.add(sha256);
        uniqueValidFiles.push({ file, safeName, sha256 });
      }

      // 2. Deduplicate against existing candidates with ONE batched query.
      let filesToParse = uniqueValidFiles;
      if (uniqueValidFiles.length > 0) {
        const existingDocs = await AnalysisCandidate.find({
          analysisId: analysis._id,
          sha256: { $in: uniqueValidFiles.map((entry) => entry.sha256) },
        })
          .select('sha256')
          .lean();
        const existingHashes = new Set(existingDocs.map((doc) => doc.sha256));

        filesToParse = [];
        for (const entry of uniqueValidFiles) {
          if (existingHashes.has(entry.sha256)) {
            rejected.push({
              filename: entry.safeName,
              code: 'DUPLICATE_FILE',
              message: 'This exact PDF resume was already uploaded to this analysis.',
            });
          } else {
            filesToParse.push(entry);
          }
        }
      }

      // 3. Parse PDFs directly from memory buffers with bounded concurrency.
      const parsedEntries = await mapWithConcurrency(
        filesToParse,
        PARSE_CONCURRENCY,
        async ({ file, safeName, sha256 }) => {
          const parsed = await parseResumeBuffer(file.buffer, 'application/pdf');
          const signals = extractSignalsFromResumeText(
            parsed.text,
            parsed.metadata.hyperlinks,
            safeName
          );
          return {
            analysisId: analysis._id,
            ownerId: req.user.id,
            originalFilename: safeName,
            sha256,
            mimeType: 'application/pdf',
            sizeBytes: file.size || file.buffer.length,
            parseStatus: parsed.ok ? 'parsed' : 'failed',
            pageCount: parsed.metadata.pageCount,
            isLikelyScanned: parsed.metadata.isLikelyScanned,
            parseError: parsed.metadata.errorMessage || '',
            extractedText: parsed.text,
            pages: parsed.metadata.pages,
            processingStatus: parsed.ok ? 'uploaded' : 'failed',
            processingStage: parsed.ok ? 'uploaded' : 'parse_failed',
            processingError: parsed.ok ? '' : parsed.metadata.errorMessage,
            profile: {
              name: signals.fullName,
              email: signals.email,
              phone: signals.phone,
              headline: '',
              totalYearsExperience: null,
              education: [],
              experience: [],
              internships: [],
              certifications: [],
              achievements: [],
              skills: {
                languages: [],
                frameworks: [],
                libraries: [],
                databases: [],
                cloud: [],
                aiMl: [],
                other: [],
                all: [],
              },
              links: {
                github: signals.githubProfile,
                githubRepos: signals.githubRepos,
                portfolio: signals.portfolioUrl,
                linkedin: signals.linkedinUrl,
                demos: [],
                certificates: signals.certificateUrls,
              },
            },
            discoveredUrls: signals.allUrls,
          };
        }
      );

      // 4. Bulk insert all accepted candidates in ONE round-trip and atomically increment total.
      let totalCandidates = existingCount;
      if (parsedEntries.length > 0) {
        let inserted = [];
        try {
          inserted = await AnalysisCandidate.insertMany(parsedEntries, { ordered: false });
        } catch (err) {
          // Handle concurrent duplicate uploads gracefully when two chunks carry the same SHA-256.
          const isPartialDuplicate =
            err?.code === 11000 ||
            (Array.isArray(err?.writeErrors) &&
              err.writeErrors.every((we) => we?.code === 11000));
          if (!isPartialDuplicate) throw err;
          inserted = Array.isArray(err?.insertedDocs) ? err.insertedDocs : [];
          const writeErrors = Array.isArray(err?.writeErrors) ? err.writeErrors : [];
          for (const we of writeErrors) {
            const dupDoc = parsedEntries[we.index];
            rejected.push({
              filename: dupDoc?.originalFilename || 'resume.pdf',
              code: 'DUPLICATE_FILE',
              message: 'This exact PDF resume was already uploaded to this analysis.',
            });
          }
        }

        for (const candidate of inserted) {
          accepted.push({
            candidateId: String(candidate._id),
            filename: candidate.originalFilename,
            sizeBytes: candidate.sizeBytes,
            parseStatus: candidate.parseStatus,
            pageCount: candidate.pageCount,
            isLikelyScanned: candidate.isLikelyScanned,
            discoveredUrlCount: candidate.discoveredUrls?.length || 0,
          });
        }

        if (inserted.length > 0) {
          const updatedAnalysis = await Analysis.findByIdAndUpdate(
            analysis._id,
            { $inc: { 'counts.total': inserted.length } },
            { returnDocument: 'after' }
          )
            .select('counts.total')
            .lean();
          totalCandidates = updatedAnalysis?.counts?.total ?? existingCount + inserted.length;
        }
      }

      return sendSuccess(res, {
        statusCode: accepted.length > 0 ? 201 : 400,
        message: `Uploaded ${accepted.length} PDF(s), rejected ${rejected.length}.`,
        data: {
          analysisId: String(analysis._id),
          accepted,
          rejected,
          totalUploaded: totalCandidates,
          maxResumes: MAX_ANALYSIS_RESUMES,
        },
      });
    },

    async removeResume(req, res) {
      const { analysisId, candidateId } = req.validated.params;
      const analysis = await requireOwnedAnalysis(analysisId, req.user.id);

      const deleted = await AnalysisCandidate.findOneAndDelete({
        _id: candidateId,
        analysisId: analysis._id,
        ownerId: req.user.id,
      });
      if (!deleted) throw notFound('Candidate not found in this analysis');

      await AnalysisEvidence.deleteMany({ candidateId: deleted._id, ownerId: req.user.id });
      analysis.counts.total = await AnalysisCandidate.countDocuments({ analysisId: analysis._id });
      await analysis.save();

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Candidate removed from analysis',
        data: { candidateId: String(deleted._id) },
      });
    },

    async runAnalysis(req, res) {
      const analysis = await requireOwnedAnalysis(req.validated.params.analysisId, req.user.id);
      const count = await AnalysisCandidate.countDocuments({ analysisId: analysis._id });
      if (count === 0) {
        throw badRequest('Upload at least one PDF resume before running analysis.');
      }

      analysis.status = 'queued';
      analysis.currentStage = 'analyzing_jd';
      analysis.counts.total = count;
      await analysis.save();

      launchAnalysisInBackground(analysis._id, { env, logger });

      return sendSuccess(res, {
        statusCode: 202,
        message: 'Analysis started',
        data: {
          analysisId: String(analysis._id),
          status: analysis.status,
          currentStage: analysis.currentStage,
          counts: analysis.counts,
        },
      });
    },

    async getStatus(req, res) {
      const analysis = await requireOwnedAnalysis(req.validated.params.analysisId, req.user.id);
      const candidates = await AnalysisCandidate.find({ analysisId: analysis._id })
        .select('originalFilename profile.name processingStatus processingStage processingError parseStatus isLikelyScanned')
        .lean();

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Analysis status retrieved',
        data: {
          analysisId: String(analysis._id),
          status: analysis.status,
          currentStage: analysis.currentStage,
          counts: analysis.counts,
          runErrors: analysis.runErrors || [],
          candidates: candidates.map((c) => ({
            candidateId: String(c._id),
            name: c.profile?.name || c.originalFilename,
            filename: c.originalFilename,
            processingStatus: c.processingStatus,
            processingStage: c.processingStage,
            processingError: c.processingError,
            parseStatus: c.parseStatus,
            isLikelyScanned: c.isLikelyScanned,
          })),
        },
      });
    },

    async retryFailed(req, res) {
      const analysis = await requireOwnedAnalysis(req.validated.params.analysisId, req.user.id);
      const requestedIds = req.validated.body.candidateIds;

      const filter = { analysisId: analysis._id, ownerId: req.user.id };
      if (requestedIds && requestedIds.length > 0) {
        filter._id = { $in: requestedIds };
      } else {
        filter.processingStatus = 'failed';
      }

      const targets = await AnalysisCandidate.find(filter).select('_id').lean();
      if (targets.length === 0) {
        throw badRequest('No failed candidates found to retry.');
      }

      analysis.status = 'queued';
      analysis.currentStage = 'extracting_resumes';
      await analysis.save();

      launchAnalysisInBackground(analysis._id, {
        candidateIds: targets.map((t) => t._id),
        env,
        logger,
      });

      return sendSuccess(res, {
        statusCode: 202,
        message: `Retrying ${targets.length} candidate(s)`,
        data: { analysisId: String(analysis._id), retriedCount: targets.length },
      });
    },

    async getResults(req, res) {
      const analysis = await requireOwnedAnalysis(req.validated.params.analysisId, req.user.id);
      const {
        search,
        skill,
        finalAssessment,
        verificationStatus,
        minScore,
        maxScore,
        sortBy = 'score_desc',
        page = 1,
        limit = 100,
      } = req.validated.query || {};

      const allCandidates = await AnalysisCandidate.find({ analysisId: analysis._id }).lean();
      const analytics = buildDashboardAnalytics({ analysis, candidates: allCandidates });

      let rows = allCandidates.map((c) => ({
        candidateId: String(c._id),
        name: c.profile?.name || c.originalFilename,
        email: c.profile?.email || '',
        filename: c.originalFilename,
        parseStatus: c.parseStatus,
        isLikelyScanned: c.isLikelyScanned,
        processingStatus: c.processingStatus,
        processingError: c.processingError,
        overallScore: c.score?.overallScore ?? null,
        evidenceCoverage: c.score?.evidenceCoverage ?? 0,
        totalYearsExperience: c.profile?.totalYearsExperience ?? null,
        finalAssessment: c.report?.finalAssessment || '',
        mandatoryResults: c.score?.mandatoryResults || [],
        matchedSkills: c.score?.matchedSkills || [],
        missingRequirements: c.score?.missingRequirements || [],
        skillsAll: c.profile?.skills?.all || [],
        githubStatus: c.audit?.githubStatus || 'not_checked',
        verificationCounts: countVerificationStates(c.claims || []),
        projectCount: (c.projects || []).length,
      }));

      if (search) {
        const q = search.toLowerCase();
        rows = rows.filter(
          (r) =>
            r.name.toLowerCase().includes(q) ||
            r.email.toLowerCase().includes(q) ||
            r.filename.toLowerCase().includes(q)
        );
      }
      if (skill) {
        const sk = skill.toLowerCase();
        rows = rows.filter(
          (r) =>
            r.matchedSkills.some((s) => s.toLowerCase().includes(sk)) ||
            r.skillsAll.some((s) => s.toLowerCase().includes(sk))
        );
      }
      if (finalAssessment) {
        rows = rows.filter((r) => r.finalAssessment === finalAssessment);
      }
      if (verificationStatus) {
        rows = rows.filter((r) => (r.verificationCounts[verificationStatus] || 0) > 0);
      }
      if (minScore !== undefined) {
        rows = rows.filter((r) => r.overallScore !== null && r.overallScore >= minScore);
      }
      if (maxScore !== undefined) {
        rows = rows.filter((r) => r.overallScore !== null && r.overallScore <= maxScore);
      }

      rows.sort((a, b) => {
        if (sortBy === 'score_asc') return (a.overallScore ?? 999) - (b.overallScore ?? 999);
        if (sortBy === 'verified_desc') {
          return (b.verificationCounts.verified || 0) - (a.verificationCounts.verified || 0);
        }
        if (sortBy === 'experience_desc') {
          return (b.totalYearsExperience ?? -1) - (a.totalYearsExperience ?? -1);
        }
        return (b.overallScore ?? -1) - (a.overallScore ?? -1);
      });

      const totalFiltered = rows.length;
      const paged = rows.slice((page - 1) * limit, page * limit);

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Analysis results retrieved',
        data: {
          analysis: analysis.toJSON(),
          analytics,
          candidates: paged,
        },
        meta: {
          pagination: {
            page,
            limit,
            total: totalFiltered,
            totalPages: Math.max(1, Math.ceil(totalFiltered / limit)),
          },
          maxResumes: MAX_ANALYSIS_RESUMES,
          geminiConfigured: Boolean(env.GEMINI_API_KEY && env.GEMINI_MODEL),
          disclaimer: AUTHORSHIP_DISCLAIMER,
        },
      });
    },

    async listCandidates(req, res) {
      const analysis = await requireOwnedAnalysis(req.validated.params.analysisId, req.user.id);
      const candidates = await AnalysisCandidate.find({ analysisId: analysis._id })
        .sort({ 'score.overallScore': -1 })
        .lean();

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Candidates retrieved',
        data: candidates.map(({ __v, ...rest }) => rest),
      });
    },

    async getCandidate(req, res) {
      const { analysisId, candidateId } = req.validated.params;
      const analysis = await requireOwnedAnalysis(analysisId, req.user.id);

      const candidate = await AnalysisCandidate.findOne({
        _id: candidateId,
        analysisId: analysis._id,
        ownerId: req.user.id,
      }).lean();
      if (!candidate) throw notFound('Candidate not found');

      const evidence = await AnalysisEvidence.find({
        candidateId: candidate._id,
        ownerId: req.user.id,
      }).lean();

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Candidate evaluation retrieved',
        data: {
          analysis: {
            _id: analysis._id,
            title: analysis.title,
            company: analysis.company,
            extractedRequirements: analysis.extractedRequirements,
          },
          candidate,
          evidence,
          verificationCounts: countVerificationStates(candidate.claims || []),
          disclaimer: AUTHORSHIP_DISCLAIMER,
        },
      });
    },

    async getScopedCandidateEvidence(req, res) {
      const { analysisId, candidateId } = req.validated.params;
      await requireOwnedAnalysis(analysisId, req.user.id);
      const candidate = await AnalysisCandidate.findOne({
        _id: candidateId,
        analysisId,
        ownerId: req.user.id,
      })
        .select('_id')
        .lean();
      if (!candidate) throw notFound('Candidate not found in this analysis');

      const evidence = await AnalysisEvidence.find({
        candidateId: candidate._id,
        analysisId,
        ownerId: req.user.id,
      }).lean();

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Candidate evidence retrieved',
        data: evidence,
        meta: { disclaimer: AUTHORSHIP_DISCLAIMER },
      });
    },

    async getCandidateEvidence(req, res) {
      const { candidateId } = req.validated.params;
      const candidate = await AnalysisCandidate.findOne({
        _id: candidateId,
        ownerId: req.user.id,
      })
        .select('_id analysisId')
        .lean();
      if (!candidate) throw notFound('Candidate not found');

      const evidence = await AnalysisEvidence.find({
        candidateId: candidate._id,
        ownerId: req.user.id,
      }).lean();

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Candidate evidence retrieved',
        data: evidence,
        meta: { disclaimer: AUTHORSHIP_DISCLAIMER },
      });
    },

    async compare(req, res) {
      const analysis = await requireOwnedAnalysis(req.validated.params.analysisId, req.user.id);
      const { candidateIds } = req.validated.body;

      const candidates = await AnalysisCandidate.find({
        _id: { $in: candidateIds },
        analysisId: analysis._id,
        ownerId: req.user.id,
      }).lean();

      if (candidates.length < 2) {
        throw badRequest('At least 2 valid candidates from this analysis are required for comparison.');
      }

      const comparison = buildCandidateComparison(candidates);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Candidate comparison generated from persisted records',
        data: comparison,
      });
    },

    async getChat(req, res) {
      const analysis = await requireOwnedAnalysis(req.validated.params.analysisId, req.user.id);
      const messages = await ChatMessage.find({
        analysisId: analysis._id,
        ownerId: req.user.id,
      })
        .sort({ createdAt: 1 })
        .lean();

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Conversation history retrieved',
        data: messages,
      });
    },

    async postChat(req, res) {
      const analysis = await requireOwnedAnalysis(req.validated.params.analysisId, req.user.id);
      const { question } = req.validated.body;

      const [candidates, evidenceAll, history] = await Promise.all([
        AnalysisCandidate.find({ analysisId: analysis._id, ownerId: req.user.id }).lean(),
        AnalysisEvidence.find({ analysisId: analysis._id, ownerId: req.user.id }).lean(),
        ChatMessage.find({ analysisId: analysis._id, ownerId: req.user.id })
          .sort({ createdAt: -1 })
          .limit(6)
          .lean(),
      ]);

      const evidenceByCandidate = new Map();
      for (const ev of evidenceAll) {
        const key = String(ev.candidateId);
        if (!evidenceByCandidate.has(key)) evidenceByCandidate.set(key, []);
        evidenceByCandidate.get(key).push(ev);
      }

      const reply = await askAnalysisChatbot(
        {
          question,
          analysis,
          candidates,
          evidenceByCandidate,
          recentHistory: [...history].reverse(),
        },
        { env, logger }
      );

      if (!reply.ok) {
        throw new AppError({
          statusCode: 502,
          code: reply.code || 'ANALYST_ERROR',
          message: reply.error || 'AI Analyst could not generate a grounded response.',
        });
      }

      const userMsg = await ChatMessage.create({
        analysisId: analysis._id,
        ownerId: req.user.id,
        role: 'user',
        content: question,
        grounded: true,
      });

      const assistantMsg = await ChatMessage.create({
        analysisId: analysis._id,
        ownerId: req.user.id,
        role: 'assistant',
        content: reply.answer,
        citations: reply.citations || [],
        structuredResponse: reply.structuredResponse || null,
        grounded: true,
        insufficientEvidence: Boolean(reply.insufficientEvidence),
        modelName: reply.modelName || '',
      });

      return sendSuccess(res, {
        statusCode: 201,
        message: 'Analyst response generated',
        data: { userMessage: userMsg.toJSON(), assistantMessage: assistantMsg.toJSON() },
      });
    },

    async clearChat(req, res) {
      const analysis = await requireOwnedAnalysis(req.validated.params.analysisId, req.user.id);
      await ChatMessage.deleteMany({ analysisId: analysis._id, ownerId: req.user.id });

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Conversation cleared',
        data: null,
      });
    },
  };
}
