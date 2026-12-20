import { describe, expect, it } from 'vitest';
import { isBlockedIp, safeFetchText, validateSafeExternalUrl } from '../../src/utils/ssrf-guard.js';
import { detectFileType } from '../../src/middleware/upload.js';
import { extractSignalsFromResumeText } from '../../src/services/resume/signal-extractor.js';
import { enforceVerificationGuard } from '../../src/services/evidence/verification-service.js';
import {
  evaluateCandidateDeterministically,
  normalizeSkill,
} from '../../src/services/matching/scoring-service.js';

describe('SSRF Guard', () => {
  it('blocks loopback, private, link-local, metadata, and IPv4-mapped IPv6 addresses', () => {
    expect(isBlockedIp('127.0.0.1')).toBe(true);
    expect(isBlockedIp('10.0.0.5')).toBe(true);
    expect(isBlockedIp('172.16.0.1')).toBe(true);
    expect(isBlockedIp('192.168.1.10')).toBe(true);
    expect(isBlockedIp('169.254.169.254')).toBe(true);
    expect(isBlockedIp('0.0.0.0')).toBe(true);
    expect(isBlockedIp('::1')).toBe(true);
    expect(isBlockedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isBlockedIp('93.184.216.34')).toBe(false);
  });

  it('rejects disallowed schemes, embedded credentials, localhost, and private DNS resolutions', async () => {
    expect((await validateSafeExternalUrl('file:///etc/passwd')).safe).toBe(false);
    expect((await validateSafeExternalUrl('http://user:pass@example.com')).safe).toBe(false);
    expect((await validateSafeExternalUrl('http://localhost:5000/api')).safe).toBe(false);
    expect((await validateSafeExternalUrl('http://169.254.169.254/latest/meta-data/')).safe).toBe(false);

    const internalDns = async () => [{ address: '10.1.2.3', family: 4 }];
    const dnsRes = await validateSafeExternalUrl('https://evil.example.com', { lookupFn: internalDns });
    expect(dnsRes.safe).toBe(false);
    expect(dnsRes.code).toBe('ssrf_blocked');
  });

  it('blocks HTTP redirects targeting internal IPs', async () => {
    const publicDns = async (host) =>
      host === 'public.example.com' ? [{ address: '93.184.216.34', family: 4 }] : [{ address: '127.0.0.1', family: 4 }];
    const mockFetch = async () => ({
      status: 302,
      headers: { get: (k) => (k.toLowerCase() === 'location' ? 'http://127.0.0.1/secret' : null) },
    });

    const res = await safeFetchText('https://public.example.com/start', {
      fetchFn: mockFetch,
      lookupFn: publicDns,
    });
    expect(res.ok).toBe(false);
    expect(res.fetchStatus).toBe('ssrf_blocked');
  });
});

describe('File Signature & Signal Extraction', () => {
  it('validates PDF magic bytes and rejects disguised executables', () => {
    expect(detectFileType(Buffer.from('%PDF-1.4\nhello'), 'cv.pdf').valid).toBe(true);
    expect(detectFileType(Buffer.from('MZ\x90\x00fake'), 'cv.pdf').valid).toBe(false);
    expect(detectFileType(Buffer.from('PK\x03\x04docx'), 'cv.docx').valid).toBe(true);
    expect(detectFileType(Buffer.from('%PDF-1.4'), 'malware.exe').valid).toBe(false);
  });

  it('extracts emails and verbatim public URLs from resume text', () => {
    const text = `
      Alex Developer
      alex@example.com | +1 415 555 0199
      GitHub: https://github.com/alexdev/taskflow-api
      Portfolio: https://alexdev.example.org
      Certificate: https://www.credly.com/badges/12345
    `;
    const signals = extractSignalsFromResumeText(text, [], 'alex.pdf');
    expect(signals.fullName).toBe('Alex Developer');
    expect(signals.email).toBe('alex@example.com');
    expect(signals.githubRepos).toContain('https://github.com/alexdev/taskflow-api');
    expect(signals.portfolioUrl).toBe('https://alexdev.example.org');
    expect(signals.certificateUrls).toContain('https://www.credly.com/badges/12345');
  });
});

describe('Verification Citation & State Ceiling Guard', () => {
  it('downgrades verified claim without valid evidenceIds to self_reported', () => {
    const out = enforceVerificationGuard(
      { verificationState: 'verified', evidenceIds: ['nonexistent-id'], rationale: 'Claimed' },
      new Map()
    );
    expect(out.verificationState).toBe('self_reported');
    expect(out.evidenceIds).toEqual([]);
  });

  it('forces private/rate-limited sources to unavailable and not_found away from verified', () => {
    const evMap = new Map([
      ['ev-priv', { _id: 'ev-priv', fetchStatus: 'private_or_forbidden', errorMessage: 'Private repo' }],
      ['ev-404', { _id: 'ev-404', fetchStatus: 'not_found', errorMessage: '404' }],
      ['ev-fork', { _id: 'ev-fork', fetchStatus: 'success', metadata: { isFork: true } }],
    ]);

    expect(
      enforceVerificationGuard({ verificationState: 'contradicted', evidenceIds: ['ev-priv'] }, evMap)
        .verificationState
    ).toBe('unavailable');

    expect(
      enforceVerificationGuard({ verificationState: 'verified', evidenceIds: ['ev-404'] }, evMap)
        .verificationState
    ).toBe('not_found');

    expect(
      enforceVerificationGuard({ verificationState: 'verified', evidenceIds: ['ev-fork'] }, evMap)
        .verificationState
    ).toBe('partially_verified');
  });
});

describe('Deterministic Matching & Scoring Engine', () => {
  it('normalizes skill aliases without conflating Java and JavaScript', () => {
    expect(normalizeSkill('Node.js')).toBe('nodejs');
    expect(normalizeSkill('React.js')).toBe('react');
    expect(normalizeSkill('Postgres')).toBe('postgresql');
    expect(normalizeSkill('Java')).not.toBe(normalizeSkill('JavaScript'));
  });

  it('produces reproducible deterministic scores and separates eligibility from scoring', () => {
    const input = {
      job: {
        mandatorySkills: ['Node.js', 'MongoDB'],
        preferredSkills: ['Docker'],
        scoringWeights: {
          technicalSkills: 35,
          relevantExperience: 25,
          projectRelevance: 20,
          problemSolvingEvidence: 10,
          preferredRequirements: 10,
        },
      },
      parseStatus: 'parsed',
      resumeText: 'Senior engineer with 4 years building Node.js, Express, MongoDB, and Docker APIs.',
      extractedProfile: { skills: ['Node.js', 'MongoDB', 'Docker'], totalYearsExperience: 4 },
      claims: [],
      evidenceRecords: [
        {
          _id: 'ev1',
          sourceType: 'github_repo',
          fetchStatus: 'success',
          summary: 'REST API using Node.js and MongoDB',
          metadata: { languages: ['JavaScript'], dependencies: ['express', 'mongoose'], rootEntries: ['tests', 'Dockerfile'], isFork: false },
        },
      ],
      geminiConfigured: false,
    };

    const run1 = evaluateCandidateDeterministically(input);
    const run2 = evaluateCandidateDeterministically(input);
    expect(run1).toEqual(run2);
    expect(run1.eligibility).toBe('eligible');
    expect(run1.overallScore).toBeGreaterThan(60);
    expect(run1.criteriaBreakdown.reduce((s, c) => s + c.weight, 0)).toBe(100);
  });

  it('returns insufficient_data and score 0 for failed parses', () => {
    const res = evaluateCandidateDeterministically({
      job: { mandatorySkills: ['Node.js'] },
      parseStatus: 'failed',
      isLikelyScanned: true,
      resumeText: '',
    });
    expect(res.eligibility).toBe('insufficient_data');
    expect(res.overallScore).toBe(0);
    expect(res.uncertaintyFlags).toContain('scanned_pdf');
  });
});
