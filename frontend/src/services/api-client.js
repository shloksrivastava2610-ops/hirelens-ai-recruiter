const DEFAULT_API_URL = 'http://localhost:5000/api';
const MUTATING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);
const CSRF_COOKIE_NAME = 'hl_csrf';

// Kept in memory only (never localStorage/sessionStorage) so cross-origin
// deployments can send X-CSRF-Token even when document.cookie cannot read the API domain cookie.
let inMemoryCsrfToken = null;

export function setCsrfToken(token) {
  inMemoryCsrfToken = typeof token === 'string' && token.length >= 32 ? token : null;
}

export function clearCsrfToken() {
  inMemoryCsrfToken = null;
}

export function getApiBaseUrl() {
  const configured = import.meta.env.VITE_API_URL;
  return (configured && configured.trim() ? configured.trim() : DEFAULT_API_URL).replace(/\/+$/, '');
}

function readCookie(name) {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const prefix = `${name}=`;
  const entries = document.cookie.split(';');
  for (const entry of entries) {
    const trimmed = entry.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return null;
}

/**
 * Shared credentialed API fetch helper matching HireLens backend envelopes:
 * Success: { success: true, data, message, meta? }
 * Error:   { success: false, error: { code, message, details?, requestId? } }
 */
export async function apiRequest(path, options = {}) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const method = (options.method || 'GET').toUpperCase();
  const url = `${getApiBaseUrl()}${normalizedPath}`;

  const headers = {
    Accept: 'application/json',
    ...(options.body && !(options.body instanceof FormData)
      ? { 'Content-Type': 'application/json' }
      : {}),
    ...options.headers,
  };

  if (MUTATING_METHODS.has(method)) {
    const csrfToken = inMemoryCsrfToken || readCookie(CSRF_COOKIE_NAME);
    if (csrfToken && !headers['X-CSRF-Token']) {
      headers['X-CSRF-Token'] = csrfToken;
    }
  }

  const response = await fetch(url, {
    credentials: 'include',
    ...options,
    method,
    headers,
  });

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (payload?.success && typeof payload?.data?.csrfToken === 'string') {
    setCsrfToken(payload.data.csrfToken);
  } else if (response.status === 401 || (normalizedPath === '/auth/logout' && response.ok)) {
    clearCsrfToken();
  }

  return {
    ok: response.ok,
    status: response.status,
    payload,
  };
}

export function fetchHealth() {
  return apiRequest('/health', { method: 'GET' });
}

export function loginApi({ email, password }) {
  return apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export function logoutApi() {
  return apiRequest('/auth/logout', { method: 'POST' });
}

export function fetchMeApi() {
  return apiRequest('/auth/me', { method: 'GET' });
}

export function fetchJobsApi({ status, search, page = 1, limit = 50 } = {}) {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (search) params.set('search', search);
  params.set('page', String(page));
  params.set('limit', String(limit));
  return apiRequest(`/jobs?${params.toString()}`, { method: 'GET' });
}

export function fetchJobApi(jobId) {
  return apiRequest(`/jobs/${encodeURIComponent(jobId)}`, { method: 'GET' });
}

export function createJobApi(jobData) {
  return apiRequest('/jobs', {
    method: 'POST',
    body: JSON.stringify(jobData),
  });
}

export function updateJobApi(jobId, jobData) {
  return apiRequest(`/jobs/${encodeURIComponent(jobId)}`, {
    method: 'PATCH',
    body: JSON.stringify(jobData),
  });
}

export function deleteJobApi(jobId) {
  return apiRequest(`/jobs/${encodeURIComponent(jobId)}`, { method: 'DELETE' });
}

// --- Core Resume Verification & Candidate Intelligence Pipeline APIs ---

export function analyzeJobApi(jobId) {
  return apiRequest(`/jobs/${encodeURIComponent(jobId)}/analyze`, { method: 'POST' });
}

export function bulkUploadResumesApi(jobId, files) {
  const formData = new FormData();
  for (const file of files) {
    formData.append('resumes', file);
  }
  return apiRequest(`/jobs/${encodeURIComponent(jobId)}/bulk-upload`, {
    method: 'POST',
    body: formData,
  });
}

export function fetchProcessingStatusApi(jobId) {
  return apiRequest(`/jobs/${encodeURIComponent(jobId)}/processing-status`, { method: 'GET' });
}

export function startScreeningApi(jobId, { forceReevaluate = false, applicationIds } = {}) {
  const body = { forceReevaluate };
  if (applicationIds && applicationIds.length > 0) body.applicationIds = applicationIds;
  return apiRequest(`/jobs/${encodeURIComponent(jobId)}/screen`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function fetchScreeningRunApi(runId) {
  return apiRequest(`/screening-runs/${encodeURIComponent(runId)}`, { method: 'GET' });
}

export function fetchShortlistApi(jobId, { eligibility, recruiterDecision, search } = {}) {
  const params = new URLSearchParams();
  if (eligibility) params.set('eligibility', eligibility);
  if (recruiterDecision) params.set('recruiterDecision', recruiterDecision);
  if (search) params.set('search', search);
  const qs = params.toString();
  return apiRequest(`/jobs/${encodeURIComponent(jobId)}/shortlist${qs ? `?${qs}` : ''}`, {
    method: 'GET',
  });
}

export function fetchApplicationDetailsApi(applicationId) {
  return apiRequest(`/applications/${encodeURIComponent(applicationId)}`, { method: 'GET' });
}

export function reinvestigateApplicationApi(applicationId) {
  return apiRequest(`/applications/${encodeURIComponent(applicationId)}/reinvestigate`, {
    method: 'POST',
  });
}

export function updateApplicationDecisionApi(applicationId, { decision, note }) {
  return apiRequest(`/applications/${encodeURIComponent(applicationId)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ decision, ...(note ? { note } : {}) }),
  });
}

export function addApplicationNoteApi(applicationId, text) {
  return apiRequest(`/applications/${encodeURIComponent(applicationId)}/notes`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

export function overrideEvaluationApi(applicationId, payload) {
  return apiRequest(`/applications/${encodeURIComponent(applicationId)}/evaluation/override`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// --- Unified Analysis Workspace APIs ---

export function createAnalysisApi(payload) {
  return apiRequest('/analyses', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchAnalysesApi({ status, page = 1, limit = 20 } = {}) {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  params.set('page', String(page));
  params.set('limit', String(limit));
  return apiRequest(`/analyses?${params.toString()}`, { method: 'GET' });
}

export function fetchAnalysisApi(analysisId) {
  return apiRequest(`/analyses/${encodeURIComponent(analysisId)}`, { method: 'GET' });
}

export function updateAnalysisApi(analysisId, payload) {
  return apiRequest(`/analyses/${encodeURIComponent(analysisId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function deleteAnalysisApi(analysisId) {
  return apiRequest(`/analyses/${encodeURIComponent(analysisId)}`, { method: 'DELETE' });
}

export function extractAnalysisRequirementsApi(analysisId) {
  return apiRequest(`/analyses/${encodeURIComponent(analysisId)}/extract-requirements`, {
    method: 'POST',
  });
}

export function uploadAnalysisResumesApi(analysisId, files) {
  const formData = new FormData();
  for (const file of files) {
    formData.append('resumes', file);
  }
  return apiRequest(`/analyses/${encodeURIComponent(analysisId)}/resumes`, {
    method: 'POST',
    body: formData,
  });
}

export function runAnalysisApi(analysisId) {
  return apiRequest(`/analyses/${encodeURIComponent(analysisId)}/run`, { method: 'POST' });
}

export function fetchAnalysisStatusApi(analysisId) {
  return apiRequest(`/analyses/${encodeURIComponent(analysisId)}/status`, { method: 'GET' });
}

export function retryAnalysisApi(analysisId, candidateIds) {
  return apiRequest(`/analyses/${encodeURIComponent(analysisId)}/retry`, {
    method: 'POST',
    body: JSON.stringify(candidateIds?.length ? { candidateIds } : {}),
  });
}

export function fetchAnalysisResultsApi(analysisId, query = {}) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
  }
  const qs = params.toString();
  return apiRequest(`/analyses/${encodeURIComponent(analysisId)}/results${qs ? `?${qs}` : ''}`, {
    method: 'GET',
  });
}

export function fetchAnalysisCandidateApi(analysisId, candidateId) {
  return apiRequest(
    `/analyses/${encodeURIComponent(analysisId)}/candidates/${encodeURIComponent(candidateId)}`,
    { method: 'GET' }
  );
}

export function compareAnalysisCandidatesApi(analysisId, candidateIds) {
  return apiRequest(`/analyses/${encodeURIComponent(analysisId)}/compare`, {
    method: 'POST',
    body: JSON.stringify({ candidateIds }),
  });
}

export function fetchAnalysisChatApi(analysisId) {
  return apiRequest(`/analyses/${encodeURIComponent(analysisId)}/chat`, { method: 'GET' });
}

export function postAnalysisChatApi(analysisId, question) {
  return apiRequest(`/analyses/${encodeURIComponent(analysisId)}/chat`, {
    method: 'POST',
    body: JSON.stringify({ question }),
  });
}

export function clearAnalysisChatApi(analysisId) {
  return apiRequest(`/analyses/${encodeURIComponent(analysisId)}/chat`, { method: 'DELETE' });
}
