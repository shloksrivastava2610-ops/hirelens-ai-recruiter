import { Evidence } from '../../models/evidence-model.js';
import { Claim } from '../../models/claim-model.js';
import {
  investigateGitHubProfile,
  investigateGitHubRepo,
  parseGitHubTarget,
} from '../github/github-service.js';
import { investigateWebsite } from '../website/website-service.js';
import { verifyClaimsWithEvidence } from '../../agents/verification-agent.js';

const MAX_URLS_PER_APPLICATION = 12;
const MAX_REPOS_DEEP_INSPECTED = 4;

const UNAVAILABLE_FETCH_STATUSES = new Set([
  'private_or_forbidden',
  'rate_limited',
  'timeout',
  'error',
  'ssrf_blocked',
  'invalid_url',
]);

/**
 * Deterministic citation-existence and state-ceiling guard.
 * Ensures no claim is ever marked verified/partially_verified/contradicted without
 * referencing real Evidence IDs belonging to the same application.
 */
export function enforceVerificationGuard(proposed, validEvidenceById) {
  const validIds = [];
  for (const id of proposed.evidenceIds || []) {
    if (validEvidenceById.has(String(id))) {
      validIds.push(String(id));
    }
  }

  let state = proposed.verificationState;
  let rationale = proposed.rationale || '';
  let discrepancy = proposed.discrepancy || '';
  let confidence = proposed.confidence || 'none';

  const requiresEvidence =
    state === 'verified' || state === 'partially_verified' || state === 'contradicted';

  if (requiresEvidence && validIds.length === 0) {
    state = 'self_reported';
    confidence = 'none';
    discrepancy = '';
    rationale = rationale
      ? `${rationale} (Downgraded to self_reported: no valid stored evidence ID was cited.)`
      : 'No valid external evidence record available to corroborate this claim.';
  }

  if (validIds.length > 0) {
    const linked = validIds.map((id) => validEvidenceById.get(id));
    const hasSuccess = linked.some((ev) => ev.fetchStatus === 'success');
    const allNotFound = linked.every((ev) => ev.fetchStatus === 'not_found');
    const allUnavailable = linked.every((ev) => UNAVAILABLE_FETCH_STATUSES.has(ev.fetchStatus));

    if (allUnavailable && state !== 'unavailable') {
      state = 'unavailable';
      confidence = 'none';
      discrepancy = '';
      rationale =
        linked[0]?.errorMessage || 'External source could not be retrieved (private, rate-limited, blocked, or timed out).';
    } else if (allNotFound && (state === 'verified' || state === 'partially_verified')) {
      state = 'not_found';
      confidence = 'low';
      rationale = linked[0]?.errorMessage || 'Linked URL returned 404 / not found.';
    } else if (!hasSuccess && state === 'verified') {
      state = 'unavailable';
      confidence = 'none';
    }

    const hasFork = linked.some((ev) => ev.metadata?.isFork === true);
    if (hasFork && state === 'verified') {
      state = 'partially_verified';
      confidence = 'medium';
      rationale = `${rationale} (Linked repository is a fork; independent implementation requires review.)`.trim();
    }
  }

  return {
    verificationState: state,
    evidenceIds: [...new Set(validIds)],
    verificationDimension: proposed.verificationDimension || 'unverifiable',
    confidence,
    rationale: rationale.slice(0, 1200),
    discrepancy: discrepancy.slice(0, 1000),
    verifiedAt: new Date(),
  };
}

/**
 * Investigate all discovered URLs for an application with bounded caps & optional per-run cache.
 */
export async function collectEvidenceForApplication({
  applicationId,
  jobId,
  discoveredUrls = [],
  env,
  urlCache = new Map(),
  fetchFn,
  lookupFn,
}) {
  const uniqueTargets = [];
  const seen = new Set();
  for (const entry of discoveredUrls) {
    const rawUrl = typeof entry === 'string' ? entry : entry?.url;
    const type = typeof entry === 'string' ? 'website' : entry?.type || 'website';
    if (!rawUrl || type === 'linkedin') continue; // LinkedIn blocks unauthenticated scraping reliably
    const key = rawUrl.toLowerCase().replace(/\/+$/, '');
    if (!seen.has(key)) {
      seen.add(key);
      uniqueTargets.push({ url: rawUrl, type });
    }
    if (uniqueTargets.length >= MAX_URLS_PER_APPLICATION) break;
  }

  const createdPayloads = [];
  let inspectedRepos = 0;

  const ghOptions = {
    token: env.GITHUB_TOKEN || '',
    timeoutMs: env.GITHUB_API_TIMEOUT_MS || 8000,
    ...(fetchFn ? { fetchFn } : {}),
  };

  const webOptions = {
    timeoutMs: env.WEBSITE_FETCH_TIMEOUT_MS || 6000,
    maxBytes: env.WEBSITE_MAX_BYTES || 1048576,
    ...(fetchFn ? { fetchFn } : {}),
    ...(lookupFn ? { lookupFn } : {}),
  };

  const repoQueue = [];

  for (const target of uniqueTargets) {
    const cacheKey = target.url.toLowerCase().replace(/\/+$/, '');
    if (urlCache.has(cacheKey)) {
      createdPayloads.push(...urlCache.get(cacheKey));
      continue;
    }

    const gh = parseGitHubTarget(target.url);
    if (gh?.type === 'repo') {
      if (inspectedRepos < MAX_REPOS_DEEP_INSPECTED) {
        inspectedRepos += 1;
        const items = await investigateGitHubRepo(gh.owner, gh.repo, ghOptions);
        urlCache.set(cacheKey, items);
        createdPayloads.push(...items);
      }
      continue;
    }

    if (gh?.type === 'profile') {
      const profileOut = await investigateGitHubProfile(gh.owner, ghOptions);
      if (Array.isArray(profileOut)) {
        urlCache.set(cacheKey, profileOut);
        createdPayloads.push(...profileOut);
      } else {
        urlCache.set(cacheKey, profileOut.evidenceItems);
        createdPayloads.push(...profileOut.evidenceItems);
        for (const repoTarget of profileOut.discoveredRepos || []) {
          repoQueue.push(repoTarget);
        }
      }
      continue;
    }

    const sourceType = target.type === 'certificate' ? 'certificate' : 'website';
    const item = await investigateWebsite(target.url, sourceType, webOptions);
    urlCache.set(cacheKey, [item]);
    createdPayloads.push(item);
  }

  for (const repoTarget of repoQueue) {
    if (inspectedRepos >= MAX_REPOS_DEEP_INSPECTED) break;
    const repoUrl = `https://github.com/${repoTarget.owner}/${repoTarget.repo}`;
    const cacheKey = repoUrl.toLowerCase();
    if (seen.has(cacheKey)) continue;
    seen.add(cacheKey);
    inspectedRepos += 1;

    if (urlCache.has(cacheKey)) {
      createdPayloads.push(...urlCache.get(cacheKey));
      continue;
    }
    const items = await investigateGitHubRepo(repoTarget.owner, repoTarget.repo, ghOptions);
    urlCache.set(cacheKey, items);
    createdPayloads.push(...items);
  }

  // Replace previous evidence records for clean idempotent re-investigation
  await Evidence.deleteMany({ applicationId });
  if (createdPayloads.length === 0) return [];

  const docs = await Evidence.insertMany(
    createdPayloads.map((item) => ({
      ...item,
      applicationId,
      jobId,
    }))
  );
  return docs;
}

/**
 * Deterministic fallback when Gemini is not configured: link claims strictly to
 * retrieved URL statuses without inventing semantic verification.
 */
function applyDeterministicLinkVerification(claims, evidenceDocs) {
  const byUrl = new Map();
  for (const ev of evidenceDocs) {
    const key = ev.url.toLowerCase().replace(/\/+$/, '');
    if (!byUrl.has(key)) byUrl.set(key, []);
    byUrl.get(key).push(ev);
  }

  const updates = [];
  for (const claim of claims) {
    const related = claim.relatedUrls || [];
    if (related.length === 0) {
      updates.push({
        claimId: claim._id,
        verificationState: 'self_reported',
        evidenceIds: [],
        verificationDimension: 'unverifiable',
        confidence: 'none',
        rationale: 'No external URL associated with this claim.',
        discrepancy: '',
        verifiedAt: new Date(),
      });
      continue;
    }

    const matched = [];
    for (const url of related) {
      const key = url.toLowerCase().replace(/\/+$/, '');
      for (const ev of byUrl.get(key) || []) {
        matched.push(ev);
      }
    }

    if (matched.length === 0) {
      updates.push({
        claimId: claim._id,
        verificationState: 'unavailable',
        evidenceIds: [],
        verificationDimension: 'unverifiable',
        confidence: 'none',
        rationale: 'Linked URL was not retrieved during this run.',
        discrepancy: '',
        verifiedAt: new Date(),
      });
      continue;
    }

    const successEv = matched.find((ev) => ev.fetchStatus === 'success');
    const notFoundEv = matched.find((ev) => ev.fetchStatus === 'not_found');

    if (successEv) {
      updates.push({
        claimId: claim._id,
        verificationState: 'partially_verified',
        evidenceIds: matched.map((ev) => ev._id),
        verificationDimension: 'project_existence',
        confidence: 'medium',
        rationale:
          'Linked resource is publicly accessible and retrieved. Full semantic claim verification requires Gemini configuration; public GitHub activity cannot conclusively prove individual authorship.',
        discrepancy: '',
        verifiedAt: new Date(),
      });
    } else if (notFoundEv) {
      updates.push({
        claimId: claim._id,
        verificationState: 'not_found',
        evidenceIds: [notFoundEv._id],
        verificationDimension: 'project_existence',
        confidence: 'low',
        rationale: notFoundEv.errorMessage || 'Linked URL returned 404 / not found.',
        discrepancy: '',
        verifiedAt: new Date(),
      });
    } else {
      updates.push({
        claimId: claim._id,
        verificationState: 'unavailable',
        evidenceIds: [matched[0]._id],
        verificationDimension: 'unverifiable',
        confidence: 'none',
        rationale: matched[0].errorMessage || 'External source could not be accessed.',
        discrepancy: '',
        verifiedAt: new Date(),
      });
    }
  }
  return updates;
}

export async function verifyApplicationClaims({
  applicationId,
  claims,
  evidenceDocs,
  env,
  clientOverride = null,
}) {
  if (claims.length === 0) return { claims: [], mode: 'no_claims' };

  const validEvidenceById = new Map(evidenceDocs.map((ev) => [String(ev._id), ev]));
  let mode = 'deterministic';
  let guardedUpdates = [];

  if (evidenceDocs.length > 0 && (clientOverride || (env.GEMINI_API_KEY && env.GEMINI_MODEL))) {
    const aiRes = await verifyClaimsWithEvidence(
      { claims, evidenceRecords: evidenceDocs },
      { env, clientOverride }
    );

    if (aiRes.ok && aiRes.data?.assessments?.length > 0) {
      mode = 'gemini_guarded';
      const assessmentByClaim = new Map(
        aiRes.data.assessments.map((a) => [String(a.claimId), a])
      );

      for (const claim of claims) {
        const proposed = assessmentByClaim.get(String(claim._id));
        if (proposed) {
          guardedUpdates.push({
            claimId: claim._id,
            ...enforceVerificationGuard(proposed, validEvidenceById),
          });
        } else {
          guardedUpdates.push(...applyDeterministicLinkVerification([claim], evidenceDocs));
        }
      }
    }
  }

  if (guardedUpdates.length === 0) {
    guardedUpdates = applyDeterministicLinkVerification(claims, evidenceDocs);
  }

  const evidenceToClaimIds = new Map();
  for (const update of guardedUpdates) {
    await Claim.findByIdAndUpdate(update.claimId, {
      verificationState: update.verificationState,
      evidenceIds: update.evidenceIds,
      verificationDimension: update.verificationDimension,
      confidence: update.confidence,
      rationale: update.rationale,
      discrepancy: update.discrepancy,
      verifiedAt: update.verifiedAt,
    });

    for (const evId of update.evidenceIds) {
      const key = String(evId);
      if (!evidenceToClaimIds.has(key)) evidenceToClaimIds.set(key, []);
      evidenceToClaimIds.get(key).push(update.claimId);
    }
  }

  // Persist reverse claimIds association on Evidence docs per docs/ai-guardrails.md
  for (const [evId, claimIds] of evidenceToClaimIds.entries()) {
    await Evidence.findByIdAndUpdate(evId, { claimIds });
  }

  const refreshed = await Claim.find({ applicationId }).lean();
  return { claims: refreshed, mode };
}
