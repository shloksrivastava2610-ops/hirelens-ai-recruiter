const DEFAULT_API_URL = 'http://localhost:5000/api';

export function getApiBaseUrl() {
  const configured = import.meta.env.VITE_API_URL;
  return (configured && configured.trim() ? configured.trim() : DEFAULT_API_URL).replace(/\/+$/, '');
}

/**
 * Shared credentialed API fetch helper matching HireLens backend envelopes:
 * Success: { success: true, data, message, meta? }
 * Error:   { success: false, error: { code, message, details?, requestId? } }
 */
export async function apiRequest(path, options = {}) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${getApiBaseUrl()}${normalizedPath}`;

  const response = await fetch(url, {
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(options.body && !(options.body instanceof FormData)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...options.headers,
    },
    ...options,
  });

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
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
