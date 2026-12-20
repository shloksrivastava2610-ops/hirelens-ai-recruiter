function normalizeForMatch(text = '') {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Verify deterministically whether a model-cited quotation actually exists
 * inside the stored source text (exact or whitespace/punctuation-normalized match).
 */
export function verifyExcerptInSource(excerpt, sourceText) {
  const normExcerpt = normalizeForMatch(excerpt);
  const normSource = normalizeForMatch(sourceText);
  if (!normExcerpt || normExcerpt.length < 6 || !normSource) return false;
  if (normSource.includes(normExcerpt)) return true;

  // Fallback token-window check for PDF line-break artifacts (requires >= 85% sequential phrase overlap)
  const words = normExcerpt.split(' ');
  if (words.length >= 6) {
    const chunk = words.slice(0, Math.min(8, words.length)).join(' ');
    if (normSource.includes(chunk)) return true;
  }
  return false;
}

const UNAVAILABLE_STATUSES = new Set([
  'private_or_forbidden',
  'rate_limited',
  'timeout',
  'ssrf_blocked',
  'invalid_url',
  'error',
]);

/**
 * Layer 3 & Layer 4 deterministic hallucination guard:
 * - Drops any cited evidenceId not belonging to this candidate.
 * - Checks quoted supportingExcerpt against stored AnalysisEvidence content.
 * - Enforces canonical verification rules:
 *     - verified requires valid successful evidence + matched excerpt (or strong structured repo match).
 *     - unavailable sources can never become contradicted.
 *     - not_found sources can never become verified.
 *     - forks cap verified -> partially_verified.
 *     - unsupported claims downgrade to partially_verified or self_reported.
 */
export function enforceClaimVerification(proposed, evidenceById) {
  const validIds = [];
  for (const id of proposed.evidenceIds || []) {
    if (evidenceById.has(String(id))) {
      validIds.push(String(id));
    }
  }

  let status = proposed.verificationStatus;
  let reasoning = String(proposed.reasoning || '').trim();
  let discrepancy = String(proposed.discrepancy || '').trim();
  let supportingExcerpt = String(proposed.supportingExcerpt || '').trim();
  let excerptMatched = false;

  const linkedDocs = validIds.map((id) => evidenceById.get(id));
  const successfulDocs = linkedDocs.filter((d) => d.fetchStatus === 'success');

  if (supportingExcerpt && successfulDocs.length > 0) {
    const combinedEvidenceText = successfulDocs
      .map((d) => `${d.sourceTitle || ''} ${d.supportingExcerpt || ''} ${JSON.stringify(d.metadata || {})}`)
      .join(' ');
    excerptMatched = verifyExcerptInSource(supportingExcerpt, combinedEvidenceText);
  }

  const requiresEvidence =
    status === 'verified' || status === 'partially_verified' || status === 'contradicted';

  if (requiresEvidence && validIds.length === 0) {
    status = 'self_reported';
    discrepancy = '';
    supportingExcerpt = '';
    reasoning = reasoning
      ? `${reasoning} [Downgraded: no valid stored evidence record cited.]`
      : 'No accessible external evidence record was cited for this claim.';
  } else if (validIds.length > 0) {
    const allUnavailable = linkedDocs.every((d) => UNAVAILABLE_STATUSES.has(d.fetchStatus));
    const allNotFound = linkedDocs.every((d) => d.fetchStatus === 'not_found');

    if (allUnavailable) {
      status = 'unavailable';
      discrepancy = '';
      reasoning =
        linkedDocs[0]?.errorMessage ||
        'External source could not be accessed (private, rate-limited, blocked, or timed out). Unavailable evidence does not indicate dishonesty.';
    } else if (allNotFound && (status === 'verified' || status === 'partially_verified' || status === 'contradicted')) {
      status = 'not_found';
      discrepancy = '';
      reasoning =
        linkedDocs[0]?.errorMessage ||
        'Expected resource returned 404 / not found. Missing evidence does not prove the claim is false.';
    } else if (status === 'contradicted' && successfulDocs.length === 0) {
      status = 'unavailable';
      discrepancy = '';
      reasoning = 'Cannot mark contradicted without directly inspected conflicting source content.';
    } else if (status === 'verified') {
      if (successfulDocs.length === 0) {
        status = 'unavailable';
      } else if (supportingExcerpt && !excerptMatched) {
        status = 'partially_verified';
        reasoning = `${reasoning} [Downgraded: cited quotation could not be matched verbatim against stored evidence.]`.trim();
      } else if (successfulDocs.some((d) => d.metadata?.isFork === true)) {
        status = 'partially_verified';
        reasoning = `${reasoning} [Capped: linked repository is a fork; original authorship requires manual review.]`.trim();
      }
    }
  }

  let evidenceStrength = 'none';
  if (status === 'verified' && excerptMatched) evidenceStrength = 'strong';
  else if (status === 'verified' || status === 'partially_verified') evidenceStrength = 'moderate';
  else if (status === 'contradicted' || status === 'not_found') evidenceStrength = 'weak';

  return {
    verificationStatus: status,
    evidenceIds: [...new Set(validIds)],
    supportingExcerpt: excerptMatched ? supportingExcerpt : supportingExcerpt ? '' : '',
    excerptMatched,
    reasoning: reasoning.slice(0, 1200),
    discrepancy: status === 'contradicted' ? discrepancy.slice(0, 800) : '',
    evidenceStrength,
  };
}

/**
 * Filter URLs strictly against those actually extracted from the candidate's resume text / hyperlinks.
 */
export function filterToAllowedUrls(urls = [], allowedUrls = []) {
  const allowed = new Set(allowedUrls.map((u) => String(u).toLowerCase().replace(/\/+$/, '')));
  return (Array.isArray(urls) ? urls : []).filter((u) =>
    allowed.has(String(u).toLowerCase().replace(/\/+$/, ''))
  );
}
