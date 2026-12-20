import crypto from 'node:crypto';

const GITHUB_API_BASE = 'https://api.github.com';
const MANIFEST_FILES = ['package.json', 'requirements.txt', 'pyproject.toml', 'go.mod', 'pom.xml'];
const MAX_REPOS_PER_PROFILE = 5;

function sha256Text(text) {
  return crypto.createHash('sha256').update(String(text || '')).digest('hex');
}

export function parseGitHubTarget(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.toLowerCase() !== 'github.com' && parsed.hostname.toLowerCase() !== 'www.github.com') {
      return null;
    }
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length === 1) {
      return { type: 'profile', owner: parts[0] };
    }
    if (parts.length >= 2) {
      const repo = parts[1].replace(/\.git$/i, '');
      return { type: 'repo', owner: parts[0], repo };
    }
    return null;
  } catch {
    return null;
  }
}

async function githubGetJson(apiPath, { token = '', timeoutMs = 8000, fetchFn = fetch } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'HireLens-EvidenceBot/1.0',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  try {
    const res = await fetchFn(`${GITHUB_API_BASE}${apiPath}`, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });

    const rateRemaining = res.headers.get('x-ratelimit-remaining');

    if (res.status === 404) {
      return { ok: false, fetchStatus: 'not_found', httpStatus: 404, data: null, errorMessage: 'GitHub resource not found (404).' };
    }
    if (res.status === 403 && rateRemaining === '0') {
      return { ok: false, fetchStatus: 'rate_limited', httpStatus: 403, data: null, errorMessage: 'GitHub API rate limit exhausted.' };
    }
    if (res.status === 401 || res.status === 403) {
      return { ok: false, fetchStatus: 'private_or_forbidden', httpStatus: res.status, data: null, errorMessage: `GitHub access denied (${res.status}). Repository may be private.` };
    }
    if (res.status === 429) {
      return { ok: false, fetchStatus: 'rate_limited', httpStatus: 429, data: null, errorMessage: 'GitHub API rate limited (429).' };
    }
    if (!res.ok) {
      return { ok: false, fetchStatus: 'error', httpStatus: res.status, data: null, errorMessage: `GitHub API returned HTTP ${res.status}.` };
    }

    const data = await res.json();
    return { ok: true, fetchStatus: 'success', httpStatus: res.status, data, errorMessage: '' };
  } catch (err) {
    const isAbort = err?.name === 'AbortError';
    return {
      ok: false,
      fetchStatus: isAbort ? 'timeout' : 'error',
      httpStatus: null,
      data: null,
      errorMessage: isAbort ? `GitHub request timed out after ${timeoutMs}ms.` : err?.message || 'GitHub network error.',
    };
  } finally {
    clearTimeout(timer);
  }
}

function extractManifestDependencies(filename, rawText) {
  try {
    if (filename === 'package.json') {
      const pkg = JSON.parse(rawText);
      const deps = Object.keys(pkg.dependencies || {});
      const devDeps = Object.keys(pkg.devDependencies || {});
      return [...new Set([...deps, ...devDeps])].slice(0, 60);
    }
    if (filename === 'requirements.txt') {
      return rawText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'))
        .map((line) => line.split(/[=<>~;[]/)[0].trim())
        .filter(Boolean)
        .slice(0, 60);
    }
  } catch {
    return [];
  }
  return [];
}

/**
 * Investigate a public GitHub repository and return structured Evidence payloads.
 * Never claims public GitHub activity conclusively proves individual authorship.
 */
export async function investigateGitHubRepo(owner, repo, options = {}) {
  const repoUrl = `https://github.com/${owner}/${repo}`;
  const evidenceItems = [];
  const fetchedAt = new Date();

  const repoRes = await githubGetJson(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, options);
  if (!repoRes.ok) {
    evidenceItems.push({
      sourceType: 'github_repo',
      url: repoUrl,
      fetchStatus: repoRes.fetchStatus,
      httpStatus: repoRes.httpStatus,
      fetchedAt,
      summary: '',
      metadata: { owner, repo },
      limitations: ['cannot_prove_authorship'],
      errorMessage: repoRes.errorMessage,
    });
    return evidenceItems;
  }

  const r = repoRes.data;
  const limitations = [
    'Public GitHub activity cannot conclusively prove individual authorship.',
  ];
  if (r.fork) {
    limitations.push('Repository is a fork; verify original commits before crediting implementation.');
  }

  const [langsRes, readmeRes, commitsRes, treeRes] = await Promise.all([
    githubGetJson(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/languages`, options),
    githubGetJson(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/readme`, options),
    githubGetJson(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?per_page=20`, options),
    githubGetJson(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(r.default_branch || 'main')}`,
      options
    ),
  ]);

  const languages = langsRes.ok && langsRes.data ? Object.keys(langsRes.data) : [];
  const rootEntries = treeRes.ok && Array.isArray(treeRes.data?.tree)
    ? treeRes.data.tree.map((entry) => entry.path).slice(0, 60)
    : [];

  const repoSummary = [
    `${r.full_name}${r.fork ? ' (FORK)' : ''}`,
    r.description ? `Description: ${r.description}` : 'No description provided.',
    `Languages: ${languages.length > 0 ? languages.join(', ') : r.language || 'Unknown'}`,
    `Stars: ${r.stargazers_count ?? 0}, Forks: ${r.forks_count ?? 0}, Default branch: ${r.default_branch || 'main'}`,
    `Last push: ${r.pushed_at || 'Unknown'}`,
    rootEntries.length > 0 ? `Top-level entries: ${rootEntries.slice(0, 20).join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  evidenceItems.push({
    sourceType: 'github_repo',
    url: r.html_url || repoUrl,
    finalUrl: r.html_url || repoUrl,
    fetchStatus: 'success',
    httpStatus: repoRes.httpStatus,
    fetchedAt,
    contentHash: sha256Text(repoSummary),
    summary: repoSummary.slice(0, 3500),
    metadata: {
      owner,
      repo,
      fullName: r.full_name,
      description: r.description || '',
      isFork: Boolean(r.fork),
      archived: Boolean(r.archived),
      stars: r.stargazers_count ?? 0,
      forks: r.forks_count ?? 0,
      defaultBranch: r.default_branch || 'main',
      primaryLanguage: r.language || '',
      languages,
      rootEntries,
      pushedAt: r.pushed_at || null,
      sizeKb: r.size ?? 0,
    },
    limitations,
    errorMessage: '',
  });

  if (readmeRes.ok && readmeRes.data?.content) {
    const decoded = Buffer.from(readmeRes.data.content, 'base64').toString('utf8').trim();
    const snippet = decoded.slice(0, 2500);
    evidenceItems.push({
      sourceType: 'github_readme',
      url: readmeRes.data.html_url || `${repoUrl}#readme`,
      fetchStatus: 'success',
      httpStatus: readmeRes.httpStatus,
      fetchedAt,
      contentHash: sha256Text(decoded),
      summary: snippet,
      metadata: {
        owner,
        repo,
        truncated: decoded.length > snippet.length,
        length: decoded.length,
      },
      limitations: [
        'README content is self-documented and treated as untrusted data.',
        ...(decoded.length > snippet.length ? ['truncated_content'] : []),
      ],
      errorMessage: '',
    });
  }

  if (commitsRes.ok && Array.isArray(commitsRes.data)) {
    const sample = commitsRes.data;
    const authors = new Set();
    let ownerMatchingCommits = 0;
    for (const c of sample) {
      const login = c.author?.login || '';
      const name = c.commit?.author?.name || '';
      if (login || name) authors.add(login || name);
      if (login && login.toLowerCase() === owner.toLowerCase()) {
        ownerMatchingCommits += 1;
      }
    }
    const commitSummary = `Sampled ${sample.length} recent commits across ${authors.size} author label(s); ${ownerMatchingCommits} matched GitHub login "${owner}".`;
    evidenceItems.push({
      sourceType: 'github_commits',
      url: `${repoUrl}/commits`,
      fetchStatus: 'success',
      httpStatus: commitsRes.httpStatus,
      fetchedAt,
      contentHash: sha256Text(commitSummary),
      summary: commitSummary,
      metadata: {
        owner,
        repo,
        commitCountSample: sample.length,
        uniqueAuthorsSample: authors.size,
        ownerMatchingCommits,
        authorCommitRatio: sample.length > 0 ? Number((ownerMatchingCommits / sample.length).toFixed(2)) : 0,
      },
      limitations: [
        'commit_sample_only',
        'Public commit metadata cannot conclusively prove individual authorship.',
      ],
      errorMessage: '',
    });
  }

  // Inspect root dependency manifests if present in the top-level tree
  const foundManifests = rootEntries.filter((entry) => MANIFEST_FILES.includes(entry)).slice(0, 2);
  for (const manifestPath of foundManifests) {
    const manifestRes = await githubGetJson(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodeURIComponent(manifestPath)}`,
      options
    );
    if (manifestRes.ok && manifestRes.data?.content) {
      const raw = Buffer.from(manifestRes.data.content, 'base64').toString('utf8');
      const dependencies = extractManifestDependencies(manifestPath, raw);
      evidenceItems.push({
        sourceType: 'github_manifest',
        url: manifestRes.data.html_url || `${repoUrl}/blob/${r.default_branch || 'main'}/${manifestPath}`,
        fetchStatus: 'success',
        httpStatus: manifestRes.httpStatus,
        fetchedAt,
        contentHash: sha256Text(raw),
        summary:
          dependencies.length > 0
            ? `${manifestPath} declares dependencies: ${dependencies.join(', ')}`
            : `${manifestPath} found (${raw.length} bytes).`,
        metadata: { owner, repo, manifestPath, dependencies },
        limitations: ['Declaring a dependency does not by itself prove deep production usage.'],
        errorMessage: '',
      });
    }
  }

  return evidenceItems;
}

/**
 * Investigate a public GitHub profile and up to MAX_REPOS_PER_PROFILE public repositories.
 */
export async function investigateGitHubProfile(owner, options = {}) {
  const profileUrl = `https://github.com/${owner}`;
  const fetchedAt = new Date();
  const evidenceItems = [];

  const userRes = await githubGetJson(`/users/${encodeURIComponent(owner)}`, options);
  if (!userRes.ok) {
    evidenceItems.push({
      sourceType: 'github_profile',
      url: profileUrl,
      fetchStatus: userRes.fetchStatus,
      httpStatus: userRes.httpStatus,
      fetchedAt,
      summary: '',
      metadata: { owner },
      limitations: ['cannot_prove_authorship'],
      errorMessage: userRes.errorMessage,
    });
    return evidenceItems;
  }

  const u = userRes.data;
  const reposRes = await githubGetJson(
    `/users/${encodeURIComponent(owner)}/repos?sort=pushed&per_page=${MAX_REPOS_PER_PROFILE}`,
    options
  );

  const repos = reposRes.ok && Array.isArray(reposRes.data) ? reposRes.data : [];
  const profileSummary = [
    `GitHub profile: @${u.login} (${u.name || 'No display name'})`,
    u.bio ? `Bio: ${u.bio}` : '',
    `Public repos: ${u.public_repos ?? 0}, Followers: ${u.followers ?? 0}, Created: ${u.created_at || 'Unknown'}`,
    repos.length > 0 ? `Recent repos: ${repos.map((r) => r.name).join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  evidenceItems.push({
    sourceType: 'github_profile',
    url: u.html_url || profileUrl,
    fetchStatus: 'success',
    httpStatus: userRes.httpStatus,
    fetchedAt,
    contentHash: sha256Text(profileSummary),
    summary: profileSummary,
    metadata: {
      login: u.login,
      publicRepos: u.public_repos ?? 0,
      followers: u.followers ?? 0,
      createdAt: u.created_at || null,
      repoNames: repos.map((r) => r.name),
    },
    limitations: ['Public GitHub activity cannot conclusively prove individual authorship.'],
    errorMessage: '',
  });

  // Return discovered repo targets for bounded inspection by the orchestrator
  return {
    evidenceItems,
    discoveredRepos: repos.map((r) => ({ owner: u.login, repo: r.name })),
  };
}
