/**
 * Deterministic candidate comparison using ONLY persisted AnalysisCandidate results.
 * Never invents new scores during comparison.
 */
export function buildCandidateComparison(candidates = []) {
  const ranked = [...candidates].sort(
    (a, b) => (b.score?.overallScore ?? -1) - (a.score?.overallScore ?? -1)
  );

  const matrix = ranked.map((c) => {
    const verificationCounts = {
      verified: 0,
      partially_verified: 0,
      self_reported: 0,
      not_found: 0,
      contradicted: 0,
      unavailable: 0,
      not_applicable: 0,
    };
    for (const claim of c.claims || []) {
      if (claim.verificationStatus in verificationCounts) {
        verificationCounts[claim.verificationStatus] += 1;
      }
    }

    const criteriaMap = {};
    for (const cr of c.score?.criteria || []) {
      criteriaMap[cr.key] = cr.rawScore;
    }

    const mandatoryPassed = (c.score?.mandatoryResults || []).filter(
      (m) => m.status === 'verified' || m.status === 'self_reported'
    ).length;
    const mandatoryTotal = (c.score?.mandatoryResults || []).length;

    return {
      candidateId: String(c._id),
      name: c.profile?.name || c.originalFilename,
      overallScore: c.score?.overallScore ?? 0,
      finalAssessment: c.report?.finalAssessment || '',
      mandatorySummary: mandatoryTotal > 0 ? `${mandatoryPassed}/${mandatoryTotal}` : 'N/A',
      technicalSkillsScore: criteriaMap.technicalSkills ?? 0,
      experienceScore: criteriaMap.relevantExperience ?? 0,
      projectScore: criteriaMap.projectRelevance ?? 0,
      problemSolvingScore: criteriaMap.problemSolvingEvidence ?? 0,
      preferredScore: criteriaMap.preferredRequirements ?? 0,
      evidenceCoverage: c.score?.evidenceCoverage ?? 0,
      verificationCounts,
      projectCount: (c.projects || []).length,
      gaps: c.report?.gaps || c.score?.missingRequirements || [],
    };
  });

  const leader = matrix[0];
  const runnerUp = matrix[1];
  let summary = '';
  if (leader && runnerUp) {
    const diff = Number((leader.overallScore - runnerUp.overallScore).toFixed(2));
    summary =
      diff === 0
        ? `${leader.name} and ${runnerUp.name} are tied at ${leader.overallScore}/100. Compare their verified claims (${leader.verificationCounts.verified} vs ${runnerUp.verificationCounts.verified}) and missing requirements to decide next steps.`
        : `${leader.name} leads ${runnerUp.name} by ${diff} point(s) (${leader.overallScore} vs ${runnerUp.overallScore}/100) using the persisted deterministic rubric. Verified claims: ${leader.verificationCounts.verified} vs ${runnerUp.verificationCounts.verified}; evidence coverage: ${Math.round(leader.evidenceCoverage * 100)}% vs ${Math.round(runnerUp.evidenceCoverage * 100)}%.`;
  }

  return {
    candidates: matrix,
    summary,
    disclaimer:
      'Comparison uses persisted deterministic scores and stored evidence. Public GitHub activity cannot conclusively prove individual authorship.',
  };
}
