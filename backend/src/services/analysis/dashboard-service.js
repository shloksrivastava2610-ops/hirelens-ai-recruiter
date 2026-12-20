import { CANDIDATE_VERIFICATION_STATUSES } from '../../models/analysis-candidate-model.js';
import { normalizeSkill } from '../matching/scoring-service.js';

function getEffectiveSkills(analysis) {
  const req = analysis.extractedRequirements || {};
  const required =
    analysis.requiredSkills?.length > 0 ? analysis.requiredSkills : req.mandatorySkills || [];
  const preferred =
    analysis.preferredSkills?.length > 0 ? analysis.preferredSkills : req.preferredSkills || [];
  return { required, preferred };
}

/**
 * Compute real recruitment analytics aggregations strictly from persisted
 * AnalysisCandidate records. Zero hardcoded or fabricated numbers.
 */
export function buildDashboardAnalytics({ analysis, candidates = [] }) {
  const totalResumes = candidates.length;
  const analyzedCandidates = candidates.filter((c) => c.processingStatus === 'completed');
  const failedOrUnsupported = candidates.filter(
    (c) => c.processingStatus === 'failed' || c.parseStatus === 'failed' || c.isLikelyScanned
  );

  const scored = candidates.filter((c) => typeof c.score?.overallScore === 'number');
  const averageScore =
    scored.length > 0
      ? Number((scored.reduce((sum, c) => sum + c.score.overallScore, 0) / scored.length).toFixed(1))
      : 0;

  let strongMatches = 0;
  let needsReviewCount = 0;
  let verifiedClaims = 0;
  let unsupportedClaims = 0;

  const verificationCounts = {};
  for (const state of CANDIDATE_VERIFICATION_STATUSES) verificationCounts[state] = 0;

  const compatibilityBuckets = [
    { key: '90-100', label: '90–100', subtitle: 'Excellent match', min: 90, max: 100, count: 0, candidateIds: [] },
    { key: '75-89', label: '75–89', subtitle: 'Strong match', min: 75, max: 89.99, count: 0, candidateIds: [] },
    { key: '60-74', label: '60–74', subtitle: 'Potential match', min: 60, max: 74.99, count: 0, candidateIds: [] },
    { key: '40-59', label: '40–59', subtitle: 'Low match', min: 40, max: 59.99, count: 0, candidateIds: [] },
    { key: '0-39', label: 'Below 40', subtitle: 'Weak match', min: 0, max: 39.99, count: 0, candidateIds: [] },
  ];

  const experienceBuckets = [
    { key: '0-1', label: '0–1 yr', count: 0 },
    { key: '1-3', label: '1–3 yrs', count: 0 },
    { key: '3-5', label: '3–5 yrs', count: 0 },
    { key: '5+', label: '5+ yrs', count: 0 },
    { key: 'unknown', label: 'Not stated', count: 0 },
  ];

  const projectRelevanceCounts = { high: 0, medium: 0, low: 0, none: 0 };

  for (const c of candidates) {
    const score = c.score?.overallScore;
    if (typeof score === 'number') {
      const bucket = compatibilityBuckets.find((b) => score >= b.min && score <= b.max);
      if (bucket) {
        bucket.count += 1;
        bucket.candidateIds.push(String(c._id));
      }
    }

    if (c.report?.finalAssessment === 'Strong match') strongMatches += 1;
    if (c.report?.finalAssessment === 'Needs further review') needsReviewCount += 1;

    for (const cl of c.claims || []) {
      const s = cl.verificationStatus;
      if (s in verificationCounts) verificationCounts[s] += 1;
      if (s === 'verified') verifiedClaims += 1;
      if (s === 'self_reported' || s === 'not_found' || s === 'contradicted' || s === 'unavailable') {
        unsupportedClaims += 1;
      }
    }

    const yrs = c.profile?.totalYearsExperience;
    if (typeof yrs !== 'number') experienceBuckets[4].count += 1;
    else if (yrs < 1) experienceBuckets[0].count += 1;
    else if (yrs < 3) experienceBuckets[1].count += 1;
    else if (yrs < 5) experienceBuckets[2].count += 1;
    else experienceBuckets[3].count += 1;

    const projs = c.projects || [];
    if (projs.length === 0) {
      projectRelevanceCounts.none += 1;
    } else if (projs.some((p) => p.jdRelevance === 'high')) {
      projectRelevanceCounts.high += 1;
    } else if (projs.some((p) => p.jdRelevance === 'medium')) {
      projectRelevanceCounts.medium += 1;
    } else {
      projectRelevanceCounts.low += 1;
    }
  }

  // Skills coverage across candidates (required vs preferred)
  const { required, preferred } = getEffectiveSkills(analysis);
  const buildSkillCoverage = (skills, type) =>
    skills.slice(0, 12).map((skill) => {
      const norm = normalizeSkill(skill);
      let matched = 0;
      let verified = 0;
      for (const c of candidates) {
        const allNorm = new Set((c.profile?.skills?.all || []).map((s) => normalizeSkill(s)));
        const inMatched = (c.score?.matchedSkills || []).some((s) => normalizeSkill(s) === norm);
        const inPartial = (c.score?.partiallyMatchedSkills || []).some((s) => normalizeSkill(s) === norm);
        if (inMatched) {
          matched += 1;
          verified += 1;
        } else if (inPartial || allNorm.has(norm)) {
          matched += 1;
        }
      }
      return {
        skill,
        type,
        matched,
        verified,
        missing: Math.max(0, totalResumes - matched),
        coveragePct: totalResumes > 0 ? Math.round((matched / totalResumes) * 100) : 0,
      };
    });

  const skillsCoverage = [
    ...buildSkillCoverage(required, 'required'),
    ...buildSkillCoverage(preferred, 'preferred'),
  ];

  const rankingChart = [...scored]
    .sort((a, b) => b.score.overallScore - a.score.overallScore)
    .slice(0, 15)
    .map((c) => ({
      candidateId: String(c._id),
      name: c.profile?.name || c.originalFilename,
      score: c.score.overallScore,
      assessment: c.report?.finalAssessment || 'Evaluated',
    }));

  const verificationDistribution = [
    { key: 'verified', name: 'Verified', value: verificationCounts.verified },
    { key: 'partially_verified', name: 'Partially Verified', value: verificationCounts.partially_verified },
    { key: 'self_reported', name: 'Self-Reported', value: verificationCounts.self_reported },
    { key: 'not_found', name: 'Not Found (404)', value: verificationCounts.not_found },
    { key: 'contradicted', name: 'Contradicted', value: verificationCounts.contradicted },
    { key: 'unavailable', name: 'Unavailable', value: verificationCounts.unavailable },
  ].filter((d) => d.value > 0);

  const projectRelevanceDistribution = [
    { key: 'high', name: 'High Relevance', value: projectRelevanceCounts.high },
    { key: 'medium', name: 'Medium Relevance', value: projectRelevanceCounts.medium },
    { key: 'low', name: 'Low Relevance', value: projectRelevanceCounts.low },
    { key: 'none', name: 'No Projects Extracted', value: projectRelevanceCounts.none },
  ].filter((d) => d.value > 0);

  return {
    kpis: {
      totalResumes,
      analyzedCount: analyzedCandidates.length,
      failedOrUnsupportedCount: failedOrUnsupported.length,
      averageScore,
      strongMatches,
      needsReviewCount,
      verifiedClaims,
      unsupportedClaims,
    },
    compatibilityDistribution: compatibilityBuckets,
    rankingChart,
    skillsCoverage,
    verificationDistribution,
    experienceDistribution: experienceBuckets,
    projectRelevanceDistribution,
  };
}
