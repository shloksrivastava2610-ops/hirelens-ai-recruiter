const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const PHONE_REGEX = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)?\d{3}[\s.-]?\d{4}/g;
const URL_REGEX = /https?:\/\/[^\s<>"')\]}]+/gi;
const BARE_GITHUB_REGEX = /\bgithub\.com\/[A-Za-z0-9-]+(?:\/[A-Za-z0-9_.-]+)?/gi;
const BARE_LINKEDIN_REGEX = /\blinkedin\.com\/in\/[A-Za-z0-9_-]+/gi;

function cleanUrl(raw) {
  return raw.replace(/[.,;:!?)'"]+$/, '').trim();
}

export function classifyUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return 'invalid';
    const host = parsed.hostname.toLowerCase();
    const parts = parsed.pathname.split('/').filter(Boolean);

    if (host === 'github.com' || host === 'www.github.com') {
      if (parts.length >= 2) return 'github_repo';
      if (parts.length === 1) return 'github_profile';
      return 'other';
    }
    if (host === 'linkedin.com' || host === 'www.linkedin.com') return 'linkedin';
    if (
      /coursera\.org|udemy\.com|credly\.com|edx\.org|certificates?\./i.test(host) ||
      /\/certificate|\/verify|\/credential/i.test(parsed.pathname)
    ) {
      return 'certificate';
    }
    return 'website';
  } catch {
    return 'invalid';
  }
}

/**
 * Deterministically extract contact hints and verbatim URLs from parsed resume text + PDF hyperlinks.
 * Never invents URLs or personal attributes.
 */
export function extractSignalsFromResumeText(text = '', hyperlinks = [], originalFilename = '') {
  const emails = [...new Set((text.match(EMAIL_REGEX) || []).map((e) => e.toLowerCase()))];
  const phones = [...new Set((text.match(PHONE_REGEX) || []).map((p) => p.trim()))];

  const rawUrls = new Set();
  for (const link of hyperlinks) {
    if (typeof link === 'string' && link.trim()) rawUrls.add(cleanUrl(link));
  }
  for (const match of text.match(URL_REGEX) || []) {
    rawUrls.add(cleanUrl(match));
  }
  for (const gh of text.match(BARE_GITHUB_REGEX) || []) {
    rawUrls.add(`https://${cleanUrl(gh)}`);
  }
  for (const li of text.match(BARE_LINKEDIN_REGEX) || []) {
    rawUrls.add(`https://${cleanUrl(li)}`);
  }

  const normalizedUrls = [];
  const seen = new Set();
  for (const candidate of rawUrls) {
    const type = classifyUrl(candidate);
    if (type === 'invalid') continue;
    const key = candidate.toLowerCase().replace(/\/+$/, '');
    if (!seen.has(key)) {
      seen.add(key);
      normalizedUrls.push({ url: candidate.replace(/\/+$/, ''), type });
    }
  }

  const githubProfile = normalizedUrls.find((u) => u.type === 'github_profile')?.url || '';
  const githubRepos = normalizedUrls.filter((u) => u.type === 'github_repo').map((u) => u.url);
  const linkedinUrl = normalizedUrls.find((u) => u.type === 'linkedin')?.url || '';
  const portfolioUrl = normalizedUrls.find((u) => u.type === 'website')?.url || '';
  const certificateUrls = normalizedUrls.filter((u) => u.type === 'certificate').map((u) => u.url);

  // Best-effort name hint strictly from first non-empty line if it looks like a name; fallback to filename.
  const firstLine = text
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.length >= 2 && line.length <= 60 && !line.includes('@') && !/^https?:/i.test(line));
  const fallbackName = String(originalFilename || 'Candidate')
    .replace(/\.(pdf|docx)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\bresume\b|\bcv\b/gi, '')
    .trim();

  const candidateName =
    firstLine && /^[A-Za-z][A-Za-z .'-]{1,50}$/.test(firstLine)
      ? firstLine
      : fallbackName || 'Unknown Candidate';

  return {
    fullName: candidateName,
    email: emails[0] || '',
    phone: phones[0] || '',
    githubProfile,
    githubRepos,
    linkedinUrl,
    portfolioUrl,
    certificateUrls,
    allUrls: normalizedUrls,
  };
}
