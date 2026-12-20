import { DEFAULT_ANALYSIS_WEIGHTS } from '../../models/analysis-model.js';
import { normalizeSkill } from '../matching/scoring-service.js';

export const ANALYSIS_SCORING_VERSION = 'v2.0-analysis-deterministic';

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mentionsTerm(haystack = '', term = '') {
  const clean = String(term || '').trim();
  if (!clean) return false;
  const pattern = new RegExp(`(?:^|[^a-zA-Z0-9])${escapeRegex(clean)}(?:$|[^a-zA-Z0-9])`, 'i');
  return pattern.test(haystack);
}

/**
 * Pure deterministic candidate scoring for an Analysis (never LLM-generated).
 * Excludes all sensitive/protected characteristics.
 * Weights default to 35/25/20/10/10 and are snapshotted per evaluation.
 */
export function scoreAnalysisCandidate({
  analysis,
  candidate,
  resumeText = '',
  evidenceRecords = [],
}) {
  const weights = {
    technicalSkills: analysis.scoringWeights?.technicalSkills ?? DEFAULT_ANALYSIS_WEIGHTS.technicalSkills,
    relevantExperience:
      analysis.scoringWeights?.relevantExperience ?? DEFAULT_ANALYSIS_WEIGHTS.relevantExperience,
    projectRelevance:
      analysis.scoringWeights?.projectRelevance ?? DEFAULT_ANALYSIS_WEIGHTS.projectRelevance,
    problemSolvingEvidence:
      analysis.scoringWeights?.problemSolvingEvidence ?? DEFAULT_ANALYSIS_WEIGHTS.problemSolvingEvidence,
    preferredRequirements:
      analysis.scoringWeights?.preferredRequirements ?? DEFAULT_ANALYSIS_WEIGHTS.preferredRequirements,
  };

  if (candidate.parseStatus !== 'parsed' || !resumeText.trim()) {
    return {
      overallScore: 0,
      criteria: Object.entries(weights).map(([key, weight]) => ({
        key,
        label: key,
        weight,
        rawScore: 0,
        weightedScore: 0,
        explanation: 'Readable PDF text was unavailable (parse failed or scanned PDF).',
      })),
      mandatoryResults: [],
      matchedSkills: [],
      partiallyMatchedSkills: [],
      missingRequirements: ['Readable resume text could not be extracted.'],
      deductions: ['PDF parsing failed or contained insufficient selectable text.'],
      evidenceCoverage: 0,
      scoringConfigVersion: ANALYSIS_SCORING_VERSION,
      weightsSnapshot: weights,
      calculatedAt: new Date(),
      finalAssessment: 'Needs further review',
      assessmentReasoning:
        'Resume text could not be reliably extracted, so automated scoring could not assess suitability.',
    };
  }

  const reqs = analysis.extractedRequirements || {};
  const mandatorySkills =
    analysis.requiredSkills?.length > 0
      ? analysis.requiredSkills
      : reqs.mandatorySkills?.length > 0
        ? reqs.mandatorySkills
        : [];
  const preferredSkills =
    analysis.preferredSkills?.length > 0
      ? analysis.preferredSkills
      : reqs.preferredSkills?.length > 0
        ? reqs.preferredSkills
        : [];
  const allTechs = [...new Set([...(reqs.requiredTechnologies || []), ...mandatorySkills])];

  const successfulEvidence = evidenceRecords.filter((e) => e.fetchStatus === 'success');
  const evidenceText = successfulEvidence
    .map((e) => {
      const langs = Array.isArray(e.metadata?.languages) ? e.metadata.languages.join(' ') : '';
      const deps = Array.isArray(e.metadata?.dependencies) ? e.metadata.dependencies.join(' ') : '';
      return `${e.supportingExcerpt || ''} ${langs} ${deps}`;
    })
    .join('\n');

  const candidateSkillNorm = new Set(
    (candidate.profile?.skills?.all || []).map((s) => normalizeSkill(s))
  );

  // 1. Mandatory requirements evaluated separately
  const mandatoryResults = [];
  const matchedSkills = [];
  const partiallyMatchedSkills = [];
  const missingRequirements = [];
  const deductions = [];

  let techCredit = 0;
  const techDenominator = allTechs.length;

  for (const reqSkill of mandatorySkills) {
    const norm = normalizeSkill(reqSkill);
    const inResume =
      candidateSkillNorm.has(norm) || mentionsTerm(resumeText, reqSkill) || mentionsTerm(resumeText, norm);
    const inEvidence =
      successfulEvidence.length > 0 &&
      (mentionsTerm(evidenceText, reqSkill) || mentionsTerm(evidenceText, norm));

    const contradicted = (candidate.claims || []).some(
      (c) =>
        c.verificationStatus === 'contradicted' &&
        (mentionsTerm(c.text, reqSkill) || mentionsTerm(c.sourceExcerpt, reqSkill))
    );

    if (contradicted) {
      mandatoryResults.push({
        requirement: reqSkill,
        status: 'contradicted',
        note: 'Conflicting evidence found in inspected public source.',
        evidenceIds: [],
      });
      missingRequirements.push(`${reqSkill} (contradicted)`);
      deductions.push(`Contradicting evidence for mandatory skill "${reqSkill}".`);
    } else if (inResume && inEvidence) {
      mandatoryResults.push({
        requirement: reqSkill,
        status: 'verified',
        note: 'Present in resume and corroborated in retrieved GitHub/web evidence.',
        evidenceIds: successfulEvidence.slice(0, 2).map((e) => String(e._id)),
      });
      matchedSkills.push(reqSkill);
    } else if (inResume) {
      mandatoryResults.push({
        requirement: reqSkill,
        status: 'self_reported',
        note: 'Found in resume text; no independent public code/web corroboration available.',
        evidenceIds: [],
      });
      partiallyMatchedSkills.push(reqSkill);
    } else {
      mandatoryResults.push({
        requirement: reqSkill,
        status: 'missing',
        note: 'Not observed in resume or retrieved public evidence.',
        evidenceIds: [],
      });
      missingRequirements.push(reqSkill);
      deductions.push(`Mandatory skill "${reqSkill}" not observed.`);
    }
  }

  let technicalSkillsScore = 50;
  if (techDenominator > 0) {
    for (const skill of allTechs) {
      const norm = normalizeSkill(skill);
      const inResume =
        candidateSkillNorm.has(norm) || mentionsTerm(resumeText, skill) || mentionsTerm(resumeText, norm);
      const inEvidence =
        successfulEvidence.length > 0 &&
        (mentionsTerm(evidenceText, skill) || mentionsTerm(evidenceText, norm));
      if (inResume && inEvidence) techCredit += 1.0;
      else if (inResume) techCredit += 0.65;
    }
    technicalSkillsScore = Math.round((techCredit / techDenominator) * 100);
  } else {
    const count = candidateSkillNorm.size;
    technicalSkillsScore = count > 0 ? Math.min(80, 35 + count * 6) : 35;
  }

  // 2. Relevant Experience (25%)
  const minYears = reqs.minYearsExperience ?? null;
  let years = candidate.profile?.totalYearsExperience ?? null;
  if (years === null) {
    const m = resumeText.match(/(\d+)\+?\s*(?:years?|yrs?)/i);
    if (m) years = Number(m[1]);
  }
  let experienceScore = 50;
  let experienceExplanation = 'Experience years not explicitly stated; verify dates manually.';
  if (minYears !== null && years !== null) {
    if (years >= minYears) {
      experienceScore = Math.min(95, 80 + Math.round((years - minYears) * 4));
      experienceExplanation = `Candidate shows ~${years} yr(s), meeting minimum ${minYears} yr(s).`;
    } else {
      experienceScore = Math.max(20, Math.round((years / Math.max(1, minYears)) * 75));
      experienceExplanation = `Candidate shows ~${years} yr(s) vs. stated target ${minYears} yr(s).`;
      deductions.push(`Experience appears below stated minimum (${years} vs ${minYears} yrs).`);
    }
  } else if (years !== null) {
    experienceScore = Math.min(90, 45 + Math.round(years * 8));
    experienceExplanation = `Extracted ~${years} yr(s) of experience (no strict minimum in JD).`;
  } else if ((candidate.profile?.experience?.length || 0) + (candidate.profile?.internships?.length || 0) > 0) {
    experienceScore = 60;
    experienceExplanation = 'Roles/internships extracted, though total duration could not be summed reliably.';
  }

  // 3. Project Relevance (20%)
  const repoEvidence = successfulEvidence.filter((e) => e.sourceType === 'github_repo');
  const readmeEvidence = successfulEvidence.filter((e) => e.sourceType === 'github_readme');
  const manifestEvidence = successfulEvidence.filter((e) => e.sourceType === 'github_manifest');
  const highRelProjects = (candidate.projects || []).filter((p) => p.jdRelevance === 'high').length;
  const medRelProjects = (candidate.projects || []).filter((p) => p.jdRelevance === 'medium').length;
  let projectScore = 30;
  if (candidate.projects?.length > 0) projectScore += 15;
  projectScore += Math.min(20, highRelProjects * 12 + medRelProjects * 6);
  if (repoEvidence.length > 0) projectScore += 15;
  if (readmeEvidence.length > 0) projectScore += 10;
  if (manifestEvidence.length > 0) projectScore += 10;
  if (repoEvidence.length > 0 && repoEvidence.every((r) => r.metadata?.isFork)) {
    projectScore = Math.max(25, projectScore - 20);
    deductions.push('Inspected GitHub repositories are forks (independent authorship unverified).');
  }
  projectScore = Math.min(100, projectScore);
  if (repoEvidence.length === 0) {
    deductions.push('No accessible public GitHub repositories available to corroborate projects.');
  }

  // 4. Problem-solving evidence (10%)
  const hasTests = repoEvidence.some((r) =>
    (r.metadata?.rootEntries || []).some((entry) => /test|spec|__tests__/i.test(entry))
  );
  const hasCiOrDocker = repoEvidence.some((r) =>
    (r.metadata?.rootEntries || []).some((entry) => /\.github|dockerfile|ci/i.test(entry))
  );
  const hasCommits = successfulEvidence.some(
    (e) => e.sourceType === 'github_commits' && (e.metadata?.commitCountSample || 0) >= 5
  );
  const hasPerfClaim = (candidate.claims || []).some((c) => c.claimType === 'performance' || c.claimType === 'system');
  let problemSolvingScore = 35;
  if (hasTests) problemSolvingScore += 25;
  if (hasCiOrDocker) problemSolvingScore += 15;
  if (hasCommits) problemSolvingScore += 15;
  if (hasPerfClaim) problemSolvingScore += 10;
  problemSolvingScore = Math.min(100, problemSolvingScore);

  // 5. Preferred requirements (10%)
  let preferredScore = 50;
  if (preferredSkills.length > 0) {
    let prefCredit = 0;
    for (const pref of preferredSkills) {
      const norm = normalizeSkill(pref);
      const inResume =
        candidateSkillNorm.has(norm) || mentionsTerm(resumeText, pref) || mentionsTerm(resumeText, norm);
      const inEvidence =
        successfulEvidence.length > 0 && mentionsTerm(evidenceText, pref);
      if (inResume && inEvidence) {
        prefCredit += 1.0;
        if (!matchedSkills.includes(pref)) matchedSkills.push(pref);
      } else if (inResume) {
        prefCredit += 0.7;
        if (!partiallyMatchedSkills.includes(pref)) partiallyMatchedSkills.push(pref);
      }
    }
    preferredScore = Math.round((prefCredit / preferredSkills.length) * 100);
  }

  const criteria = [
    {
      key: 'technicalSkills',
      label: 'Technical Skills',
      weight: weights.technicalSkills,
      rawScore: technicalSkillsScore,
      weightedScore: Number(((technicalSkillsScore * weights.technicalSkills) / 100).toFixed(2)),
      explanation:
        techDenominator > 0
          ? `Evaluated against ${techDenominator} required skill(s)/technology(ies).`
          : 'No explicit mandatory skills extracted; scored from resume skill inventory.',
    },
    {
      key: 'relevantExperience',
      label: 'Relevant Experience',
      weight: weights.relevantExperience,
      rawScore: experienceScore,
      weightedScore: Number(((experienceScore * weights.relevantExperience) / 100).toFixed(2)),
      explanation: experienceExplanation,
    },
    {
      key: 'projectRelevance',
      label: 'Project Relevance',
      weight: weights.projectRelevance,
      rawScore: projectScore,
      weightedScore: Number(((projectScore * weights.projectRelevance) / 100).toFixed(2)),
      explanation: `${candidate.projects?.length || 0} project(s) extracted; ${repoEvidence.length} public repo(s), ${readmeEvidence.length} README(s), ${manifestEvidence.length} manifest(s) inspected.`,
    },
    {
      key: 'problemSolvingEvidence',
      label: 'Problem-Solving Evidence',
      weight: weights.problemSolvingEvidence,
      rawScore: problemSolvingScore,
      weightedScore: Number(((problemSolvingScore * weights.problemSolvingEvidence) / 100).toFixed(2)),
      explanation: `Observed repo signals — tests: ${hasTests}, CI/Docker: ${hasCiOrDocker}, sampled commits >=5: ${hasCommits}.`,
    },
    {
      key: 'preferredRequirements',
      label: 'Preferred Requirements',
      weight: weights.preferredRequirements,
      rawScore: preferredScore,
      weightedScore: Number(((preferredScore * weights.preferredRequirements) / 100).toFixed(2)),
      explanation:
        preferredSkills.length > 0
          ? `Matched against ${preferredSkills.length} preferred skill(s).`
          : 'No explicit preferred skills listed in JD.',
    },
  ];

  const overallScore = Number(
    Math.min(100, Math.max(0, criteria.reduce((sum, c) => sum + c.weightedScore, 0))).toFixed(2)
  );

  const verifiableClaims = (candidate.claims || []).filter(
    (c) => c.verificationStatus !== 'not_applicable'
  );
  const externallyChecked = verifiableClaims.filter((c) =>
    ['verified', 'partially_verified', 'contradicted', 'not_found'].includes(c.verificationStatus)
  );
  const evidenceCoverage =
    verifiableClaims.length > 0
      ? Number((externallyChecked.length / verifiableClaims.length).toFixed(2))
      : successfulEvidence.length > 0
        ? 0.5
        : 0;

  // Deterministic final assessment tier (never an absolute hiring prediction)
  const hasContradiction = (candidate.claims || []).some(
    (c) => c.verificationStatus === 'contradicted'
  );
  const hasUnavailableCritical = evidenceRecords.some(
    (e) => e.fetchStatus === 'private_or_forbidden' || e.fetchStatus === 'rate_limited'
  );
  const missingMandatoryCount = mandatoryResults.filter((m) => m.status === 'missing').length;

  let finalAssessment = 'Potential match';
  let assessmentReasoning = '';
  if (hasContradiction || hasUnavailableCritical) {
    finalAssessment = 'Needs further review';
    assessmentReasoning = hasContradiction
      ? 'Conflicting evidence was detected on at least one claim; manual recruiter verification is recommended.'
      : 'Some linked external repositories were private or rate-limited; unavailable evidence requires manual review and does not imply dishonesty.';
  } else if (overallScore >= 75 && missingMandatoryCount === 0) {
    finalAssessment = 'Strong match';
    assessmentReasoning = `Overall score ${overallScore}/100 with no missing mandatory requirements and ${Math.round(evidenceCoverage * 100)}% external claim coverage.`;
  } else if (overallScore >= 55 && missingMandatoryCount <= 1) {
    finalAssessment = 'Potential match';
    assessmentReasoning = `Overall score ${overallScore}/100; confirm missing or self-reported requirements during interview.`;
  } else if (overallScore < 40 || (mandatorySkills.length > 0 && missingMandatoryCount >= Math.ceil(mandatorySkills.length * 0.6))) {
    finalAssessment = 'Weak match';
    assessmentReasoning = `Overall score ${overallScore}/100 with ${missingMandatoryCount} missing mandatory requirement(s).`;
  } else {
    finalAssessment = 'Needs further review';
    assessmentReasoning = `Overall score ${overallScore}/100 with partial requirement coverage; verify gaps directly with candidate.`;
  }

  return {
    overallScore,
    criteria,
    mandatoryResults,
    matchedSkills,
    partiallyMatchedSkills,
    missingRequirements,
    deductions,
    evidenceCoverage,
    scoringConfigVersion: ANALYSIS_SCORING_VERSION,
    weightsSnapshot: weights,
    calculatedAt: new Date(),
    finalAssessment,
    assessmentReasoning,
  };
}

export function buildDeterministicCandidateReport({
  candidate,
  score,
  evidenceRecords = [],
  geminiConfigured = false,
}) {
  const verified = (candidate.claims || []).filter((c) => c.verificationStatus === 'verified');
  const partial = (candidate.claims || []).filter((c) => c.verificationStatus === 'partially_verified');
  const selfReported = (candidate.claims || []).filter((c) => c.verificationStatus === 'self_reported');
  const unavailable = evidenceRecords.filter((e) => e.fetchStatus !== 'success');

  const strengths = [
    ...verified.slice(0, 4).map((c) => `Verified: ${c.text}`),
    ...partial.slice(0, 3).map((c) => `Partially verified: ${c.text}`),
  ];
  if (strengths.length === 0 && score.matchedSkills.length > 0) {
    strengths.push(`Corroborated skills: ${score.matchedSkills.join(', ')}`);
  }

  const gaps = [...score.missingRequirements.map((r) => `Missing requirement: ${r}`)];
  if (selfReported.length > 0) {
    gaps.push(`${selfReported.length} claim(s) remain self-reported without independent public evidence.`);
  }
  if (unavailable.length > 0) {
    gaps.push(
      `${unavailable.length} external link(s) could not be retrieved (private, 404, rate-limited, or blocked) — unavailable does not imply dishonesty.`
    );
  }
  if (!geminiConfigured) {
    gaps.push('Gemini API is not configured; deep semantic extraction & narrative report used deterministic rules.');
  }

  const interviewQuestions = [];
  for (const m of (score.mandatoryResults || []).filter((x) => x.status === 'self_reported').slice(0, 2)) {
    interviewQuestions.push(
      `Describe a concrete production project where you used ${m.requirement} and the technical trade-offs you made.`
    );
  }
  if (evidenceRecords.some((e) => e.sourceType === 'github_repo')) {
    interviewQuestions.push(
      'Ask the candidate to walk through architecture and specific commits in their linked repository (public GitHub cannot conclusively prove individual authorship).'
    );
  }

  return {
    overview: `${candidate.profile?.name || candidate.originalFilename} received a deterministic match score of ${score.overallScore}/100 (${score.finalAssessment}). ${verified.length} claim(s) verified, ${partial.length} partially verified, ${selfReported.length} self-reported, and ${unavailable.length} external source(s) unavailable/not found.`,
    strengths,
    gaps,
    finalAssessment: score.finalAssessment,
    assessmentReasoning: score.assessmentReasoning,
    uncertainty:
      'Public GitHub activity cannot conclusively prove individual authorship. Match score is a decision-support indicator, not a prediction of job performance.',
    interviewQuestions,
    generatedBy: 'deterministic_summary',
    modelName: 'deterministic',
    promptVersion: 'v2.0',
  };
}
