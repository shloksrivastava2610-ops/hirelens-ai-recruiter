import { Analysis } from '../models/analysis-model.js';
import { AnalysisCandidate } from '../models/analysis-candidate-model.js';
import { AnalysisEvidence } from '../models/analysis-evidence-model.js';
import { isGeminiConfigured } from '../config/gemini.js';
import {
  extractDeepCandidateProfile,
  extractJdIntelligence,
  generateCandidateNarrativeReport,
  PROMPT_VERSION,
  verifyCandidateClaimsAndProjects,
} from '../agents/analysis-agent.js';
import {
  investigateGitHubProfile,
  investigateGitHubRepo,
  parseGitHubTarget,
} from '../services/github/github-service.js';
import { investigateWebsite } from '../services/website/website-service.js';
import { enforceClaimVerification } from '../services/analysis/hallucination-guards.js';
import {
  buildDeterministicCandidateReport,
  scoreAnalysisCandidate,
} from '../services/analysis/analysis-scoring.js';

const CONCURRENCY = 3;
const MAX_URLS_PER_CANDIDATE = 8;
const MAX_REPOS_PER_CANDIDATE = 4;

async function runPool(items, concurrency, fn) {
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const current = idx;
      idx += 1;
      await fn(items[current]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
}

export async function recoverOrphanedAnalyses(logger) {
  try {
    const res = await Analysis.updateMany(
      { status: { $in: ['queued', 'processing'] } },
      { $set: { status: 'partially_completed', currentStage: 'done', completedAt: new Date() } }
    );
    if (res.modifiedCount > 0) {
      logger?.warn('Recovered orphaned analyses on startup', { count: res.modifiedCount });
    }
  } catch (err) {
    logger?.error('Failed to recover orphaned analyses', { error: err });
  }
}

function deterministicFallbackRequirements(jdText = '') {
  const knownTechs = [
    'JavaScript', 'TypeScript', 'Python', 'Java', 'Go', 'Rust', 'C++',
    'React', 'Next.js', 'Node.js', 'Express', 'Django', 'FastAPI', 'Flask',
    'MongoDB', 'PostgreSQL', 'MySQL', 'Redis', 'Docker', 'Kubernetes',
    'AWS', 'GCP', 'Azure', 'GraphQL', 'REST', 'Tailwind', 'Vitest', 'Jest',
    'Machine Learning', 'PyTorch', 'TensorFlow', 'SQL', 'Git',
  ];
  const mandatorySkills = knownTechs.filter((tech) => {
    const esc = tech.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-zA-Z0-9])${esc}(?:$|[^a-zA-Z0-9])`, 'i').test(jdText);
  });
  const expMatch = jdText.match(/(\d+)\+?\s*(?:years?|yrs?)/i);
  return {
    roleTitle: '',
    mandatorySkills: mandatorySkills.slice(0, 12),
    preferredSkills: [],
    requiredExperience: expMatch ? `${expMatch[1]}+ years` : '',
    minYearsExperience: expMatch ? Number(expMatch[1]) : null,
    responsibilities: [],
    projectRequirements: [],
    requiredTechnologies: mandatorySkills.slice(0, 15),
    educationRequirements: '',
    optionalQualifications: [],
    analyzedAt: new Date(),
    modelName: 'deterministic_keyword_fallback',
    source: 'deterministic',
  };
}

function mapLegacyEvidencePayload(item, ids) {
  return {
    analysisId: ids.analysisId,
    candidateId: ids.candidateId,
    ownerId: ids.ownerId,
    sourceType: item.sourceType,
    sourceUrl: item.url,
    sourceTitle: item.metadata?.fullName || item.metadata?.pageTitle || item.sourceType,
    retrievedAt: item.fetchedAt || new Date(),
    fetchStatus: item.fetchStatus,
    httpStatus: item.httpStatus ?? null,
    supportingExcerpt: String(item.summary || '').slice(0, 4800),
    contentHash: item.contentHash || '',
    metadata: item.metadata || {},
    associatedClaimKeys: [],
    limitations: item.limitations || [],
    errorMessage: item.errorMessage || '',
  };
}

async function processOneCandidate({
  analysis,
  candidateId,
  env,
  logger,
  urlCache,
  clientOverride,
  fetchFn,
  lookupFn,
}) {
  const candidate = await AnalysisCandidate.findById(candidateId).select('+extractedText +pages');
  if (!candidate) throw new Error('Candidate record not found');

  const geminiReady = Boolean(clientOverride || isGeminiConfigured(env));
  const resumeText = candidate.extractedText || '';
  const pages = candidate.pages || [];
  const discoveredUrls = candidate.discoveredUrls || [];
  const allowedUrls = discoveredUrls.map((u) => u.url);
  const stageTimestamps = { ...(candidate.audit?.stageTimestamps || {}) };

  try {
    // Stage: extracting
    candidate.processingStatus = 'extracting';
    candidate.processingStage = 'extracting_resumes';
    candidate.processingError = '';
    stageTimestamps.extractingAt = new Date();
    await candidate.save();

    if (candidate.parseStatus === 'parsed' && resumeText.trim() && geminiReady) {
      const extRes = await extractDeepCandidateProfile(
        {
          resumeText,
          pages,
          allowedUrls,
          jobDescription: analysis.jobDescription,
        },
        { env, clientOverride }
      );
      if (extRes.ok) {
        const d = extRes.data;
        const allSkills = [
          ...new Set([
            ...(d.skills.languages || []),
            ...(d.skills.frameworks || []),
            ...(d.skills.libraries || []),
            ...(d.skills.databases || []),
            ...(d.skills.cloud || []),
            ...(d.skills.aiMl || []),
            ...(d.skills.other || []),
          ]),
        ];
        candidate.profile = {
          name: d.name || candidate.profile?.name || candidate.originalFilename,
          email: d.email || candidate.profile?.email || '',
          phone: d.phone || candidate.profile?.phone || '',
          headline: d.headline || '',
          totalYearsExperience: d.totalYearsExperience,
          education: d.education || [],
          experience: d.experience || [],
          internships: d.internships || [],
          certifications: d.certifications || [],
          achievements: d.achievements || [],
          skills: { ...d.skills, all: allSkills },
          links: candidate.profile?.links || {},
        };
        candidate.projects = d.projects.map((p) => ({
          ...p,
          jdRelevance: 'unknown',
          repositorySupport: '',
          implementationEvidence: '',
          interpretation: '',
          evidenceIds: [],
        }));
        candidate.claims = d.claims.map((c, idx) => ({
          claimKey: `c${idx + 1}`,
          text: c.text,
          claimType: c.claimType,
          resumePage: c.resumePage,
          resumeSection: c.resumeSection,
          sourceExcerpt: c.sourceExcerpt,
          sourceExcerptVerified: c.sourceExcerptVerified,
          relatedUrls: c.relatedUrls,
          verificationStatus: 'self_reported',
          evidenceIds: [],
          supportingExcerpt: '',
          excerptMatched: false,
          reasoning: '',
          discrepancy: '',
          evidenceStrength: 'none',
        }));
      } else {
        logger?.warn('Gemini deep extraction failed for candidate', {
          candidateId: String(candidate._id),
          code: extRes.code,
        });
      }
    }

    // Ensure discovered public project/GitHub links become verifiable claim rows
    // even when Gemini isn't configured or omits a link.
    if ((candidate.claims || []).length === 0 && discoveredUrls.length > 0) {
      candidate.claims = discoveredUrls
        .filter((u) => u.type !== 'linkedin')
        .slice(0, 8)
        .map((u, idx) => ({
          claimKey: `link-${idx + 1}`,
          text: `Resume references ${u.type.replace('_', ' ')}: ${u.url}`,
          claimType: u.type === 'certificate' ? 'certification' : 'project',
          resumePage: null,
          resumeSection: 'Links',
          sourceExcerpt: u.url,
          sourceExcerptVerified: true,
          relatedUrls: [u.url],
          verificationStatus: 'self_reported',
          evidenceIds: [],
          supportingExcerpt: '',
          excerptMatched: false,
          reasoning: '',
          discrepancy: '',
          evidenceStrength: 'none',
        }));
    }

    // Stage: investigating GitHub & safe websites
    candidate.processingStatus = 'investigating';
    candidate.processingStage = 'checking_github';
    stageTimestamps.investigatingAt = new Date();
    await candidate.save();

    await AnalysisEvidence.deleteMany({ candidateId: candidate._id });
    const rawPayloads = [];
    const repoQueue = [];
    const seenKeys = new Set();
    let inspectedRepos = 0;

    const ghOpts = {
      token: env.GITHUB_TOKEN || '',
      timeoutMs: env.GITHUB_API_TIMEOUT_MS || 8000,
      ...(fetchFn ? { fetchFn } : {}),
    };
    const webOpts = {
      timeoutMs: env.WEBSITE_FETCH_TIMEOUT_MS || 6000,
      maxBytes: env.WEBSITE_MAX_BYTES || 1048576,
      ...(fetchFn ? { fetchFn } : {}),
      ...(lookupFn ? { lookupFn } : {}),
    };

    if (candidate.parseStatus === 'parsed') {
      for (const target of discoveredUrls.slice(0, MAX_URLS_PER_CANDIDATE)) {
        if (!target?.url || target.type === 'linkedin') continue;
        const key = target.url.toLowerCase().replace(/\/+$/, '');
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        if (urlCache.has(key)) {
          rawPayloads.push(...urlCache.get(key));
          continue;
        }

        const gh = parseGitHubTarget(target.url);
        if (gh?.type === 'repo') {
          if (inspectedRepos < MAX_REPOS_PER_CANDIDATE) {
            inspectedRepos += 1;
            const items = await investigateGitHubRepo(gh.owner, gh.repo, ghOpts);
            urlCache.set(key, items);
            rawPayloads.push(...items);
          }
          continue;
        }
        if (gh?.type === 'profile') {
          const out = await investigateGitHubProfile(gh.owner, ghOpts);
          if (Array.isArray(out)) {
            urlCache.set(key, out);
            rawPayloads.push(...out);
          } else {
            urlCache.set(key, out.evidenceItems);
            rawPayloads.push(...out.evidenceItems);
            for (const r of out.discoveredRepos || []) repoQueue.push(r);
          }
          continue;
        }

        const item = await investigateWebsite(
          target.url,
          target.type === 'certificate' ? 'certificate' : 'portfolio',
          webOpts
        );
        urlCache.set(key, [item]);
        rawPayloads.push(item);
      }

      for (const r of repoQueue) {
        if (inspectedRepos >= MAX_REPOS_PER_CANDIDATE) break;
        const repoUrl = `https://github.com/${r.owner}/${r.repo}`;
        const key = repoUrl.toLowerCase();
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        inspectedRepos += 1;
        if (urlCache.has(key)) {
          rawPayloads.push(...urlCache.get(key));
          continue;
        }
        const items = await investigateGitHubRepo(r.owner, r.repo, ghOpts);
        urlCache.set(key, items);
        rawPayloads.push(...items);
      }
    }

    const evidenceDocs =
      rawPayloads.length > 0
        ? await AnalysisEvidence.insertMany(
            rawPayloads.map((item) =>
              mapLegacyEvidencePayload(item, {
                analysisId: analysis._id,
                candidateId: candidate._id,
                ownerId: analysis.ownerId,
              })
            )
          )
        : [];

    const hasGithubSuccess = evidenceDocs.some(
      (e) => e.sourceType.startsWith('github_') && e.fetchStatus === 'success'
    );
    const hasGithubError = evidenceDocs.some(
      (e) => e.sourceType.startsWith('github_') && e.fetchStatus !== 'success'
    );
    const githubStatus = hasGithubSuccess
      ? 'investigated'
      : hasGithubError
        ? 'unavailable'
        : 'none_found';

    // Stage: verifying claims against stored evidence
    candidate.processingStatus = 'verifying';
    candidate.processingStage = 'verifying_claims';
    stageTimestamps.verifyingAt = new Date();
    await candidate.save();

    const evidenceById = new Map(evidenceDocs.map((e) => [String(e._id), e]));
    let usedGeminiVerify = false;

    if (geminiReady && evidenceDocs.length > 0 && candidate.claims.length > 0) {
      const verifyRes = await verifyCandidateClaimsAndProjects(
        {
          claims: candidate.claims,
          projects: candidate.projects,
          evidenceRecords: evidenceDocs,
          jobDescription: analysis.jobDescription,
        },
        { env, clientOverride }
      );
      if (verifyRes.ok) {
        usedGeminiVerify = true;
        const map = new Map(verifyRes.data.assessments.map((a) => [a.claimKey, a]));
        candidate.claims = candidate.claims.map((claim) => {
          const proposed = map.get(claim.claimKey);
          if (!proposed) return claim;
          const guarded = enforceClaimVerification(proposed, evidenceById);
          return {
            ...(claim.toObject ? claim.toObject() : claim),
            ...guarded,
          };
        });

        const projMap = new Map(
          (verifyRes.data.projectEvaluations || []).map((p) => [p.name.toLowerCase(), p])
        );
        candidate.projects = candidate.projects.map((proj) => {
          const match = projMap.get(proj.name.toLowerCase());
          if (!match) return proj;
          const validProjEv = (match.evidenceIds || []).filter((id) => evidenceById.has(String(id)));
          return {
            ...(proj.toObject ? proj.toObject() : proj),
            jdRelevance: match.jdRelevance,
            repositorySupport: match.repositorySupport,
            implementationEvidence: match.implementationEvidence,
            interpretation: match.interpretation,
            evidenceIds: validProjEv,
          };
        });
      }
    }

    if (!usedGeminiVerify && candidate.claims.length > 0) {
      // Honest deterministic URL status linking when Gemini is not configured
      const evByUrl = new Map();
      for (const ev of evidenceDocs) {
        const key = ev.sourceUrl.toLowerCase().replace(/\/+$/, '');
        if (!evByUrl.has(key)) evByUrl.set(key, []);
        evByUrl.get(key).push(ev);
      }

      candidate.claims = candidate.claims.map((claim) => {
        const obj = claim.toObject ? claim.toObject() : claim;
        if (!obj.relatedUrls?.length) return obj;
        const matched = obj.relatedUrls.flatMap(
          (u) => evByUrl.get(u.toLowerCase().replace(/\/+$/, '')) || []
        );
        if (matched.length === 0) {
          return {
            ...obj,
            verificationStatus: 'unavailable',
            evidenceStrength: 'none',
            reasoning: 'Linked URL could not be retrieved during this run.',
          };
        }
        const okDoc = matched.find((m) => m.fetchStatus === 'success');
        const nfDoc = matched.find((m) => m.fetchStatus === 'not_found');
        if (okDoc) {
          return {
            ...obj,
            verificationStatus: 'partially_verified',
            evidenceIds: matched.map((m) => m._id),
            supportingExcerpt: (okDoc.supportingExcerpt || '').slice(0, 400),
            excerptMatched: Boolean(okDoc.supportingExcerpt),
            evidenceStrength: 'moderate',
            reasoning:
              'Resource is publicly accessible and retrieved. Configure GEMINI_API_KEY and GEMINI_MODEL for full semantic claim verification. Public GitHub activity cannot conclusively prove individual authorship.',
          };
        }
        if (nfDoc) {
          return {
            ...obj,
            verificationStatus: 'not_found',
            evidenceIds: [nfDoc._id],
            evidenceStrength: 'weak',
            reasoning: nfDoc.errorMessage || 'Linked URL returned 404. Missing evidence does not prove dishonesty.',
          };
        }
        return {
          ...obj,
          verificationStatus: 'unavailable',
          evidenceIds: [matched[0]._id],
          evidenceStrength: 'none',
          reasoning: matched[0].errorMessage || 'Source could not be accessed.',
        };
      });
    }

    // Update reverse claimKeys on Evidence docs
    const evClaims = new Map();
    for (const c of candidate.claims) {
      for (const id of c.evidenceIds || []) {
        const key = String(id);
        if (!evClaims.has(key)) evClaims.set(key, []);
        evClaims.get(key).push(c.claimKey);
      }
    }
    for (const [evId, keys] of evClaims.entries()) {
      await AnalysisEvidence.findByIdAndUpdate(evId, { associatedClaimKeys: keys });
    }

    // Stage: deterministic scoring
    candidate.processingStatus = 'scoring';
    candidate.processingStage = 'calculating_scores';
    stageTimestamps.scoredAt = new Date();

    const score = scoreAnalysisCandidate({
      analysis,
      candidate,
      resumeText,
      evidenceRecords: evidenceDocs,
    });
    candidate.score = {
      overallScore: score.overallScore,
      criteria: score.criteria,
      mandatoryResults: score.mandatoryResults,
      matchedSkills: score.matchedSkills,
      partiallyMatchedSkills: score.partiallyMatchedSkills,
      missingRequirements: score.missingRequirements,
      deductions: score.deductions,
      evidenceCoverage: score.evidenceCoverage,
      scoringConfigVersion: score.scoringConfigVersion,
      weightsSnapshot: score.weightsSnapshot,
      calculatedAt: score.calculatedAt,
    };

    // Stage: grounded report
    let report = buildDeterministicCandidateReport({
      candidate,
      score,
      evidenceRecords: evidenceDocs,
      geminiConfigured: geminiReady,
    });
    if (geminiReady && candidate.parseStatus === 'parsed') {
      const repRes = await generateCandidateNarrativeReport(
        {
          candidateName: candidate.profile?.name || candidate.originalFilename,
          jobTitle: analysis.title || analysis.extractedRequirements?.roleTitle || 'Target Role',
          score,
          claims: candidate.claims,
          projects: candidate.projects,
          evidenceCount: evidenceDocs.length,
        },
        { env, clientOverride }
      );
      if (repRes.ok) {
        report = {
          ...repRes.data,
          finalAssessment: score.finalAssessment,
          generatedBy: 'gemini_grounded',
          modelName: env.GEMINI_MODEL || 'gemini',
          promptVersion: PROMPT_VERSION,
        };
      }
    }

    candidate.report = report;
    candidate.audit = {
      modelName: geminiReady ? env.GEMINI_MODEL : 'deterministic',
      schemaVersion: PROMPT_VERSION,
      processedAt: new Date(),
      githubStatus,
      stageTimestamps: { ...stageTimestamps, completedAt: new Date() },
    };
    candidate.processingStatus = candidate.parseStatus === 'parsed' ? 'completed' : 'failed';
    candidate.processingStage = 'done';
    candidate.processingError =
      candidate.parseStatus === 'parsed'
        ? ''
        : candidate.parseError || 'PDF could not be parsed reliably.';
    await candidate.save();

    return { ok: candidate.parseStatus === 'parsed', candidateId: String(candidate._id) };
  } catch (err) {
    candidate.processingStatus = 'failed';
    candidate.processingStage = 'done';
    candidate.processingError = err?.message || 'Unexpected processing failure.';
    await candidate.save().catch(() => {});
    throw err;
  }
}

export async function executeAnalysisRun(
  analysisId,
  { candidateIds = null, env, logger, clientOverride = null, fetchFn, lookupFn } = {}
) {
  const analysis = await Analysis.findById(analysisId);
  if (!analysis) return;

  analysis.status = 'processing';
  analysis.currentStage = 'analyzing_jd';
  analysis.startedAt = new Date();
  analysis.runErrors = [];
  await analysis.save();

  // Step 1: Honor user-supplied required/preferred skills directly; only run JD extraction if absent
  const hasDirectSkills =
    (analysis.requiredSkills?.length || 0) > 0 ||
    (analysis.extractedRequirements?.mandatorySkills?.length || 0) > 0;

  if (hasDirectSkills && !analysis.extractedRequirements) {
    analysis.extractedRequirements = {
      roleTitle: analysis.title || '',
      mandatorySkills: analysis.requiredSkills || [],
      preferredSkills: analysis.preferredSkills || [],
      requiredExperience: '',
      minYearsExperience: null,
      responsibilities: [],
      projectRequirements: analysis.mustHaveRequirements || [],
      requiredTechnologies: analysis.requiredSkills || [],
      educationRequirements: '',
      optionalQualifications: [],
      analyzedAt: new Date(),
      modelName: 'recruiter_input',
      source: 'manual',
    };
    await analysis.save();
  } else if (!hasDirectSkills && (analysis.jobDescription || '').length >= 20) {
    if (clientOverride || isGeminiConfigured(env)) {
      const jdRes = await extractJdIntelligence(analysis.jobDescription, { env, clientOverride });
      if (jdRes.ok) {
        analysis.extractedRequirements = {
          ...jdRes.data,
          analyzedAt: new Date(),
          modelName: env.GEMINI_MODEL || 'gemini',
          source: 'gemini',
        };
      } else {
        analysis.extractedRequirements = deterministicFallbackRequirements(analysis.jobDescription);
      }
    } else {
      analysis.extractedRequirements = deterministicFallbackRequirements(analysis.jobDescription);
    }
    if (!analysis.title && analysis.extractedRequirements.roleTitle) {
      analysis.title = analysis.extractedRequirements.roleTitle;
    }
    await analysis.save();
  }

  // Step 2: Select target candidates
  const filter = { analysisId: analysis._id };
  if (candidateIds && candidateIds.length > 0) filter._id = { $in: candidateIds };
  const candidates = await AnalysisCandidate.find(filter).select('_id').lean();

  analysis.currentStage = 'investigating_projects';
  analysis.counts = { total: candidates.length, processed: 0, succeeded: 0, failed: 0 };
  await analysis.save();

  const urlCache = new Map();
  let processed = 0;
  let succeeded = 0;
  let failed = 0;
  const runErrors = [];

  await runPool(candidates, CONCURRENCY, async (c) => {
    try {
      const outcome = await processOneCandidate({
        analysis,
        candidateId: c._id,
        env,
        logger,
        urlCache,
        clientOverride,
        fetchFn,
        lookupFn,
      });
      if (outcome.ok) succeeded += 1;
      else failed += 1;
    } catch (err) {
      failed += 1;
      runErrors.push({
        candidateId: c._id,
        stage: 'pipeline',
        code: err?.code || 'CANDIDATE_ERROR',
        message: err?.message || 'Unexpected error processing candidate.',
      });
      logger?.error('Analysis candidate processing failed', {
        analysisId: String(analysis._id),
        candidateId: String(c._id),
        error: err,
      });
    } finally {
      processed += 1;
      await Analysis.findByIdAndUpdate(analysis._id, {
        'counts.processed': processed,
        'counts.succeeded': succeeded,
        'counts.failed': failed,
      }).catch(() => {});
    }
  });

  analysis.counts = { total: candidates.length, processed, succeeded, failed };
  analysis.runErrors = runErrors;
  analysis.currentStage = 'done';
  analysis.completedAt = new Date();
  analysis.status =
    candidates.length === 0
      ? 'failed'
      : failed === 0
        ? 'completed'
        : succeeded === 0
          ? 'failed'
          : 'partially_completed';
  await analysis.save();
}

export function launchAnalysisInBackground(analysisId, options) {
  setImmediate(() => {
    executeAnalysisRun(analysisId, options).catch((err) => {
      options?.logger?.error('Fatal analysis worker failure', {
        analysisId: String(analysisId),
        error: err,
      });
    });
  });
}
