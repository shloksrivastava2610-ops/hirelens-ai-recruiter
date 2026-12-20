import { DEFAULT_SCORING_WEIGHTS } from '../../models/job-model.js';

export const SCORING_CONFIG_VERSION = 'v1.0-deterministic';

const STATIC_SKILL_ALIASES = {
  'node.js': 'nodejs',
  nodejs: 'nodejs',
  node: 'nodejs',
  'express.js': 'express',
  expressjs: 'express',
  'react.js': 'react',
  reactjs: 'react',
  'next.js': 'nextjs',
  nextjs: 'nextjs',
  postgres: 'postgresql',
  postgresql: 'postgresql',
  mongo: 'mongodb',
  mongodb: 'mongodb',
  ts: 'typescript',
  typescript: 'typescript',
  js: 'javascript',
  javascript: 'javascript',
  py: 'python',
  python3: 'python',
  python: 'python',
  k8s: 'kubernetes',
  'tailwind css': 'tailwind',
  tailwindcss: 'tailwind',
};

const STATE_CREDIT_FACTOR = {
  verified: 1.0,
  partially_verified: 0.8,
  self_reported: 0.6,
  unavailable: 0.55,
  not_found: 0.25,
  contradicted: 0.0,
  not_applicable: null,
};

export function normalizeSkill(raw = '', customEquivalenceMap = new Map()) {
  const base = String(raw || '').trim().toLowerCase();
  if (!base) return '';
  if (customEquivalenceMap.has(base)) return customEquivalenceMap.get(base);
  const compact = base.replace(/\.js$/, 'js');
  if (STATIC_SKILL_ALIASES[base]) return STATIC_SKILL_ALIASES[base];
  if (STATIC_SKILL_ALIASES[compact]) return STATIC_SKILL_ALIASES[compact];
  return base;
}

function buildEquivalenceMap(groups = []) {
  const map = new Map();
  for (const group of groups) {
    if (!Array.isArray(group) || group.length === 0) continue;
    const canonical = String(group[0]).trim().toLowerCase();
    for (const term of group) {
      map.set(String(term).trim().toLowerCase(), canonical);
    }
  }
  return map;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function textMentionsSkill(haystack = '', skill = '') {
  const safe = escapeRegex(skill.trim());
  if (!safe) return false;
  const pattern = new RegExp(`(?:^|[^a-zA-Z0-9])${safe}(?:$|[^a-zA-Z0-9])`, 'i');
  return pattern.test(haystack);
}

/**
 * Compute deterministic eligibility, weighted criterion scores, evidence coverage,
 * confidence, and uncertainty flags. NEVER invokes an LLM.
 */
export function evaluateCandidateDeterministically({
  job,
  parseStatus,
  isLikelyScanned = false,
  resumeText = '',
  extractedProfile = null,
  claims = [],
  evidenceRecords = [],
  geminiConfigured = false,
}) {
  const weights = {
    technicalSkills: job.scoringWeights?.technicalSkills ?? DEFAULT_SCORING_WEIGHTS.technicalSkills,
    relevantExperience:
      job.scoringWeights?.relevantExperience ?? DEFAULT_SCORING_WEIGHTS.relevantExperience,
    projectRelevance:
      job.scoringWeights?.projectRelevance ?? DEFAULT_SCORING_WEIGHTS.projectRelevance,
    problemSolvingEvidence:
      job.scoringWeights?.problemSolvingEvidence ?? DEFAULT_SCORING_WEIGHTS.problemSolvingEvidence,
    preferredRequirements:
      job.scoringWeights?.preferredRequirements ?? DEFAULT_SCORING_WEIGHTS.preferredRequirements,
  };

  if (parseStatus !== 'parsed' || !resumeText.trim()) {
    return {
      scoringConfigVersion: SCORING_CONFIG_VERSION,
      weightsSnapshot: weights,
      eligibility: 'insufficient_data',
      mandatoryChecks: [],
      criteriaBreakdown: Object.entries(weights).map(([key, weight]) => ({
        key,
        label: key,
        weight,
        rawScore: 0,
        weightedScore: 0,
        evidenceCoverage: 0,
        missingInfo: ['Readable resume text unavailable.'],
        rationale: 'Resume failed parsing or contained no selectable text.',
      })),
      overallScore: 0,
      evidenceCoverage: 0,
      confidence: 'low',
      uncertaintyFlags: [isLikelyScanned ? 'scanned_pdf' : 'parse_failed'],
    };
  }

  const eqMap = buildEquivalenceMap(job.requirements?.skillEquivalences || []);
  const mandatorySkills =
    job.mandatorySkills?.length > 0
      ? job.mandatorySkills
      : job.requirements?.mandatorySkills || [];
  const preferredSkills =
    job.preferredSkills?.length > 0
      ? job.preferredSkills
      : job.requirements?.preferredSkills || [];

  // Aggregate evidence text from successful external retrievals for deterministic corroboration
  const successfulEvidence = evidenceRecords.filter((e) => e.fetchStatus === 'success');
  const evidenceTextBlob = successfulEvidence
    .map((e) => {
      const langs = Array.isArray(e.metadata?.languages) ? e.metadata.languages.join(' ') : '';
      const deps = Array.isArray(e.metadata?.dependencies) ? e.metadata.dependencies.join(' ') : '';
      return `${e.summary || ''} ${langs} ${deps}`;
    })
    .join('\n');

  const extractedSkillsNorm = new Set(
    (extractedProfile?.skills || []).map((s) => normalizeSkill(s, eqMap))
  );

  // 1. Evaluate mandatory requirements separately (eligibility gate)
  const mandatoryChecks = [];
  let satisfiedMandatory = 0;
  let externallyVerifiedMandatory = 0;
  let contradictedMandatory = 0;

  for (const reqSkill of mandatorySkills) {
    const normReq = normalizeSkill(reqSkill, eqMap);
    const inResume =
      extractedSkillsNorm.has(normReq) ||
      textMentionsSkill(resumeText, reqSkill) ||
      textMentionsSkill(resumeText, normReq);
    const inEvidence =
      successfulEvidence.length > 0 &&
      (textMentionsSkill(evidenceTextBlob, reqSkill) || textMentionsSkill(evidenceTextBlob, normReq));

    const matchingClaim = claims.find(
      (c) =>
        textMentionsSkill(c.statement, reqSkill) ||
        textMentionsSkill(c.sourceExcerpt, reqSkill)
    );
    const isContradicted = matchingClaim?.verificationState === 'contradicted';

    if (isContradicted) {
      contradictedMandatory += 1;
      mandatoryChecks.push({
        requirement: reqSkill,
        status: 'contradicted',
        evidenceIds: matchingClaim.evidenceIds || [],
        note: matchingClaim.discrepancy || 'Public evidence conflicts with claim.',
      });
    } else if (inResume && inEvidence) {
      satisfiedMandatory += 1;
      externallyVerifiedMandatory += 1;
      mandatoryChecks.push({
        requirement: reqSkill,
        status: 'verified',
        evidenceIds: successfulEvidence.slice(0, 2).map((e) => e._id),
        note: 'Found in resume and corroborated by retrieved public repository/web evidence.',
      });
    } else if (inResume) {
      satisfiedMandatory += 1;
      mandatoryChecks.push({
        requirement: reqSkill,
        status: 'self_reported',
        evidenceIds: [],
        note: 'Found in resume text; not independently observable in retrieved public evidence.',
      });
    } else {
      mandatoryChecks.push({
        requirement: reqSkill,
        status: 'missing',
        evidenceIds: [],
        note: 'Not found in resume or retrieved evidence.',
      });
    }
  }

  // 2. Compute technical skills rawScore (weighted by verification factor)
  let techScore = 0;
  const missingTech = [];
  if (mandatorySkills.length > 0) {
    let creditSum = 0;
    for (const check of mandatoryChecks) {
      if (check.status === 'verified') creditSum += STATE_CREDIT_FACTOR.verified;
      else if (check.status === 'self_reported') creditSum += STATE_CREDIT_FACTOR.self_reported;
      else if (check.status === 'contradicted') creditSum += STATE_CREDIT_FACTOR.contradicted;
      else missingTech.push(check.requirement);
    }
    techScore = Math.round((creditSum / mandatorySkills.length) * 100);
  } else {
    techScore = extractedSkillsNorm.size > 0 ? Math.min(80, extractedSkillsNorm.size * 10) : 40;
  }

  // 3. Preferred requirements rawScore
  let prefScore = 50;
  const missingPref = [];
  if (preferredSkills.length > 0) {
    let prefCredit = 0;
    for (const pref of preferredSkills) {
      const normPref = normalizeSkill(pref, eqMap);
      const inResume =
        extractedSkillsNorm.has(normPref) || textMentionsSkill(resumeText, pref);
      const inEvidence =
        successfulEvidence.length > 0 && textMentionsSkill(evidenceTextBlob, pref);
      if (inResume && inEvidence) prefCredit += 1.0;
      else if (inResume) prefCredit += 0.7;
      else missingPref.push(pref);
    }
    prefScore = Math.round((prefCredit / preferredSkills.length) * 100);
  }

  // 4. Relevant experience rawScore
  const minYears = job.requirements?.minYearsExperience ?? null;
  const candidateYears = extractedProfile?.totalYearsExperience ?? null;
  let expScore = 55;
  const expMissing = [];
  if (minYears !== null && candidateYears !== null) {
    expScore = candidateYears >= minYears ? 90 : Math.max(20, Math.round((candidateYears / minYears) * 80));
  } else if (candidateYears !== null) {
    expScore = Math.min(90, 45 + Math.round(candidateYears * 8));
  } else {
    const expMatch = resumeText.match(/(\d+)\+?\s*(?:years?|yrs?)/i);
    if (expMatch) {
      const yrs = Number(expMatch[1]);
      expScore = Math.min(85, 45 + yrs * 7);
      expMissing.push('Experience duration parsed heuristically; confirm dates manually.');
    } else {
      expScore = 45;
      expMissing.push('Total years of relevant experience not clearly specified.');
    }
  }

  // 5. Project relevance rawScore (backed by GitHub/web artifacts)
  const repoEvidence = successfulEvidence.filter((e) => e.sourceType === 'github_repo');
  const readmeEvidence = successfulEvidence.filter((e) => e.sourceType === 'github_readme');
  const manifestEvidence = successfulEvidence.filter((e) => e.sourceType === 'github_manifest');
  const webEvidence = successfulEvidence.filter(
    (e) => e.sourceType === 'website' || e.sourceType === 'portfolio'
  );
  const projectMissing = [];
  let projScore = 30;
  if (repoEvidence.length > 0 || webEvidence.length > 0) {
    projScore = 50;
    projScore += Math.min(25, repoEvidence.length * 10);
    if (readmeEvidence.length > 0) projScore += 10;
    if (manifestEvidence.length > 0) projScore += 10;
    if (webEvidence.length > 0) projScore += 5;
    if (repoEvidence.every((r) => r.metadata?.isFork)) {
      projScore = Math.max(30, projScore - 20);
      projectMissing.push('All inspected repositories are forks.');
    }
    projScore = Math.min(100, projScore);
  } else {
    projectMissing.push('No accessible public GitHub repositories or live project sites retrieved.');
  }

  // 6. Problem-solving evidence rawScore (tests, CI, commit activity, docs, architecture terms)
  const hasTestsInRepo = repoEvidence.some((r) =>
    (r.metadata?.rootEntries || []).some((entry) => /test|spec|__tests__/i.test(entry))
  );
  const hasCiInRepo = repoEvidence.some((r) =>
    (r.metadata?.rootEntries || []).some((entry) => /\.github|dockerfile|ci/i.test(entry))
  );
  const hasCommits = successfulEvidence.some(
    (e) => e.sourceType === 'github_commits' && (e.metadata?.commitCountSample || 0) >= 5
  );
  let psScore = 40;
  if (hasTestsInRepo) psScore += 25;
  if (hasCiInRepo) psScore += 15;
  if (hasCommits) psScore += 15;
  if (readmeEvidence.length > 0) psScore += 5;
  psScore = Math.min(100, psScore);

  const verifiableClaims = claims.filter((c) => c.verificationState !== 'not_applicable');
  const externallyEvaluatedClaims = verifiableClaims.filter((c) =>
    ['verified', 'partially_verified', 'contradicted', 'not_found'].includes(c.verificationState)
  );
  const evidenceCoverage =
    verifiableClaims.length > 0
      ? Number((externallyEvaluatedClaims.length / verifiableClaims.length).toFixed(2))
      : successfulEvidence.length > 0
        ? 0.5
        : 0;

  // Uncertainty flags (neutral, never accusatory)
  const uncertaintyFlags = [];
  if (isLikelyScanned) uncertaintyFlags.push('scanned_pdf');
  if (!geminiConfigured) uncertaintyFlags.push('gemini_not_configured');
  if (evidenceRecords.length === 0) uncertaintyFlags.push('missing_github');
  if (evidenceRecords.some((e) => e.fetchStatus === 'private_or_forbidden')) {
    uncertaintyFlags.push('private_repo');
  }
  if (evidenceRecords.some((e) => e.fetchStatus === 'rate_limited')) {
    uncertaintyFlags.push('rate_limited');
  }
  if (evidenceRecords.some((e) => e.fetchStatus === 'not_found')) {
    uncertaintyFlags.push('broken_link');
  }
  if (evidenceRecords.some((e) => e.fetchStatus === 'ssrf_blocked')) {
    uncertaintyFlags.push('ssrf_blocked');
  }
  if (repoEvidence.some((r) => r.metadata?.isFork)) {
    uncertaintyFlags.push('forked_repo');
  }
  if (claims.some((c) => c.verificationState === 'contradicted')) {
    uncertaintyFlags.push('contradicted_claim');
  }

  // Separate eligibility gate
  let eligibility = 'eligible';
  if (contradictedMandatory > 0 || uncertaintyFlags.includes('private_repo') || uncertaintyFlags.includes('rate_limited')) {
    eligibility = 'needs_review';
  } else if (mandatorySkills.length > 0 && satisfiedMandatory < mandatorySkills.length) {
    eligibility = satisfiedMandatory >= Math.ceil(mandatorySkills.length * 0.5) ? 'needs_review' : 'ineligible';
  }

  const criteriaBreakdown = [
    {
      key: 'technicalSkills',
      label: 'Technical Skills',
      weight: weights.technicalSkills,
      rawScore: techScore,
      weightedScore: Number(((techScore * weights.technicalSkills) / 100).toFixed(2)),
      evidenceCoverage:
        mandatorySkills.length > 0
          ? Number((externallyVerifiedMandatory / mandatorySkills.length).toFixed(2))
          : 0,
      missingInfo: missingTech,
      rationale:
        mandatorySkills.length > 0
          ? `${satisfiedMandatory}/${mandatorySkills.length} mandatory skills present (${externallyVerifiedMandatory} corroborated by external evidence).`
          : 'No mandatory skills specified on job; scored from extracted skills.',
    },
    {
      key: 'relevantExperience',
      label: 'Relevant Experience',
      weight: weights.relevantExperience,
      rawScore: expScore,
      weightedScore: Number(((expScore * weights.relevantExperience) / 100).toFixed(2)),
      evidenceCoverage: 0,
      missingInfo: expMissing,
      rationale:
        candidateYears !== null
          ? `Extracted ${candidateYears} year(s) of experience (target: ${minYears ?? 'unspecified'}).`
          : 'Experience estimated from resume text; confirm dates during interview.',
    },
    {
      key: 'projectRelevance',
      label: 'Project Relevance',
      weight: weights.projectRelevance,
      rawScore: projScore,
      weightedScore: Number(((projScore * weights.projectRelevance) / 100).toFixed(2)),
      evidenceCoverage: repoEvidence.length > 0 || webEvidence.length > 0 ? 1 : 0,
      missingInfo: projectMissing,
      rationale: `Retrieved ${repoEvidence.length} GitHub repo(s), ${readmeEvidence.length} README(s), ${manifestEvidence.length} manifest(s), and ${webEvidence.length} website(s).`,
    },
    {
      key: 'problemSolvingEvidence',
      label: 'Problem-Solving Evidence',
      weight: weights.problemSolvingEvidence,
      rawScore: psScore,
      weightedScore: Number(((psScore * weights.problemSolvingEvidence) / 100).toFixed(2)),
      evidenceCoverage: repoEvidence.length > 0 ? 1 : 0,
      missingInfo:
        repoEvidence.length === 0 ? ['No public code structure available to inspect tests/CI/commits.'] : [],
      rationale: `Indicators: tests=${hasTestsInRepo}, CI/Docker=${hasCiInRepo}, commitSample=${hasCommits}.`,
    },
    {
      key: 'preferredRequirements',
      label: 'Preferred Requirements',
      weight: weights.preferredRequirements,
      rawScore: prefScore,
      weightedScore: Number(((prefScore * weights.preferredRequirements) / 100).toFixed(2)),
      evidenceCoverage: 0,
      missingInfo: missingPref,
      rationale:
        preferredSkills.length > 0
          ? `${preferredSkills.length - missingPref.length}/${preferredSkills.length} preferred skills matched.`
          : 'No preferred skills specified on job.',
    },
  ];

  const overallScore = Number(
    Math.min(
      100,
      Math.max(
        0,
        criteriaBreakdown.reduce((sum, c) => sum + c.weightedScore, 0)
      )
    ).toFixed(2)
  );

  let confidence = 'medium';
  if (uncertaintyFlags.includes('contradicted_claim') || evidenceCoverage < 0.2) {
    confidence = 'low';
  } else if (
    evidenceCoverage >= 0.6 &&
    !uncertaintyFlags.includes('rate_limited') &&
    !uncertaintyFlags.includes('gemini_not_configured')
  ) {
    confidence = 'high';
  }

  return {
    scoringConfigVersion: SCORING_CONFIG_VERSION,
    weightsSnapshot: weights,
    eligibility,
    mandatoryChecks,
    criteriaBreakdown,
    overallScore,
    evidenceCoverage,
    confidence,
    uncertaintyFlags,
  };
}

export function buildDeterministicReport({
  candidateName,
  evaluation,
  claims = [],
  evidenceRecords = [],
}) {
  const verified = claims.filter((c) => c.verificationState === 'verified');
  const partial = claims.filter((c) => c.verificationState === 'partially_verified');
  const contradicted = claims.filter((c) => c.verificationState === 'contradicted');
  const unavailable = evidenceRecords.filter((e) => e.fetchStatus !== 'success');
  const citationEvidenceIds = evidenceRecords.map((e) => String(e._id)).slice(0, 30);

  const verifiedStrengths = [
    ...verified.slice(0, 4).map((c) => `Verified: ${c.statement}`),
    ...partial.slice(0, 3).map((c) => `Partially verified: ${c.statement}`),
  ];
  if (verifiedStrengths.length === 0) {
    const matchedMandatory = evaluation.mandatoryChecks.filter((m) => m.status === 'verified' || m.status === 'self_reported');
    for (const m of matchedMandatory.slice(0, 4)) {
      verifiedStrengths.push(`${m.requirement} (${m.status})`);
    }
  }

  const concernsAndGaps = evaluation.mandatoryChecks
    .filter((m) => m.status === 'missing')
    .map((m) => `Mandatory skill not observed: ${m.requirement}`);

  if (unavailable.length > 0) {
    concernsAndGaps.push(
      `${unavailable.length} external link(s) could not be verified (private, broken, rate-limited, or blocked) — do not assume dishonesty.`
    );
  }
  if (evaluation.uncertaintyFlags.includes('gemini_not_configured')) {
    concernsAndGaps.push(
      'Gemini API is not configured; deep semantic claim extraction and narrative report were skipped.'
    );
  }

  const interviewQuestions = [];
  for (const m of evaluation.mandatoryChecks.filter((x) => x.status === 'self_reported').slice(0, 2)) {
    interviewQuestions.push(
      `Walk through a concrete project where you used ${m.requirement} in production and explain key trade-offs.`
    );
  }
  if (evidenceRecords.some((e) => e.sourceType === 'github_repo')) {
    interviewQuestions.push(
      'Public GitHub activity cannot conclusively prove authorship — ask the candidate to explain architecture decisions and specific commits they wrote.'
    );
  }

  return {
    executiveSummary: `${candidateName} scored ${evaluation.overallScore}/100 (${evaluation.eligibility}, confidence: ${evaluation.confidence}). ${verified.length} claim(s) verified, ${partial.length} partially verified, ${contradicted.length} contradicted, and ${unavailable.length} external source(s) unavailable or not found.`,
    verifiedStrengths,
    concernsAndGaps,
    contradictions: contradicted.map((c) => c.discrepancy || c.statement),
    interviewQuestions,
    citationEvidenceIds,
    generatedBy: 'deterministic_summary',
  };
}
