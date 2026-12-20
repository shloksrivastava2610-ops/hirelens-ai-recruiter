import dns from 'node:dns/promises';
import net from 'node:net';

const MAX_REDIRECTS = 3;

function parseIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return parts;
}

/**
 * Returns true if the given IPv4 or IPv6 address belongs to a blocked internal,
 * loopback, private, link-local, metadata, multicast, or unspecified range.
 */
export function isBlockedIp(rawIp) {
  const ip = String(rawIp || '').trim().toLowerCase();
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1)
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice('::ffff:'.length);
    if (net.isIPv4(mapped)) {
      return isBlockedIp(mapped);
    }
    return true;
  }

  const ipv4 = parseIpv4(ip);
  if (ipv4) {
    const [a, b] = ipv4;
    if (a === 0) return true; // 0.0.0.0/8 unspecified
    if (a === 10) return true; // 10.0.0.0/8 RFC 1918
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC 1918
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC 1918
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true; // unspecified / loopback
    if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
      return true; // fe80::/10 link-local
    }
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // fc00::/7 unique local
    if (ip.startsWith('ff')) return true; // ff00::/8 multicast
    return false;
  }

  return true;
}

/**
 * Validate URL scheme, hostname, credentials, and resolved DNS IPs before fetching.
 */
export async function validateSafeExternalUrl(rawUrl, { lookupFn = dns.lookup } = {}) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { safe: false, code: 'invalid_url', reason: 'Malformed URL syntax.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      safe: false,
      code: 'ssrf_blocked',
      reason: `Disallowed URL scheme "${parsed.protocol}". Only http/https are permitted.`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      safe: false,
      code: 'ssrf_blocked',
      reason: 'Embedded credentials in URLs are not permitted.',
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname === 'metadata.google.internal'
  ) {
    return {
      safe: false,
      code: 'ssrf_blocked',
      reason: `Blocked internal hostname "${hostname}".`,
    };
  }

  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname)) {
      return {
        safe: false,
        code: 'ssrf_blocked',
        reason: `Blocked private or reserved IP address "${hostname}".`,
      };
    }
    return { safe: true, url: parsed.toString() };
  }

  try {
    const records = await lookupFn(hostname, { all: true });
    if (!Array.isArray(records) || records.length === 0) {
      return { safe: false, code: 'not_found', reason: 'Hostname could not be resolved.' };
    }
    for (const record of records) {
      if (isBlockedIp(record.address)) {
        return {
          safe: false,
          code: 'ssrf_blocked',
          reason: `Hostname resolves to blocked IP range (${record.address}).`,
        };
      }
    }
    return { safe: true, url: parsed.toString() };
  } catch {
    return { safe: false, code: 'error', reason: 'DNS resolution failed for external host.' };
  }
}

/**
 * Perform a controlled HTTP GET with SSRF re-validation on every redirect hop,
 * strict timeout, and streaming response byte cap.
 */
export async function safeFetchText(
  rawUrl,
  { timeoutMs = 6000, maxBytes = 1048576, headers = {}, fetchFn = fetch, lookupFn = dns.lookup } = {}
) {
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const check = await validateSafeExternalUrl(currentUrl, { lookupFn });
    if (!check.safe) {
      return {
        ok: false,
        fetchStatus: check.code,
        httpStatus: null,
        url: currentUrl,
        finalUrl: currentUrl,
        body: '',
        errorMessage: check.reason,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchFn(check.url, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'HireLens-EvidenceBot/1.0 (evidence verification)',
          Accept: 'text/html, text/plain, application/json;q=0.9',
          ...headers,
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          return {
            ok: false,
            fetchStatus: 'error',
            httpStatus: response.status,
            url: rawUrl,
            finalUrl: check.url,
            body: '',
            errorMessage: 'Redirect response missing Location header.',
          };
        }
        if (hop === MAX_REDIRECTS) {
          return {
            ok: false,
            fetchStatus: 'error',
            httpStatus: response.status,
            url: rawUrl,
            finalUrl: check.url,
            body: '',
            errorMessage: `Exceeded maximum redirect limit (${MAX_REDIRECTS}).`,
          };
        }
        currentUrl = new URL(location, check.url).toString();
        continue;
      }

      if (response.status === 404 || response.status === 410) {
        return {
          ok: false,
          fetchStatus: 'not_found',
          httpStatus: response.status,
          url: rawUrl,
          finalUrl: check.url,
          body: '',
          errorMessage: `Remote URL returned HTTP ${response.status}.`,
        };
      }

      if (response.status === 401 || response.status === 403) {
        return {
          ok: false,
          fetchStatus: 'private_or_forbidden',
          httpStatus: response.status,
          url: rawUrl,
          finalUrl: check.url,
          body: '',
          errorMessage: `Remote URL denied access (HTTP ${response.status}).`,
        };
      }

      if (response.status === 429) {
        return {
          ok: false,
          fetchStatus: 'rate_limited',
          httpStatus: 429,
          url: rawUrl,
          finalUrl: check.url,
          body: '',
          errorMessage: 'Remote host rate-limited this request (HTTP 429).',
        };
      }

      if (!response.ok) {
        return {
          ok: false,
          fetchStatus: 'error',
          httpStatus: response.status,
          url: rawUrl,
          finalUrl: check.url,
          body: '',
          errorMessage: `Remote URL returned HTTP ${response.status}.`,
        };
      }

      // Stream response bytes with strict size cap.
      const reader = response.body?.getReader?.();
      let totalBytes = 0;
      let truncated = false;
      const chunks = [];

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          if (totalBytes + value.byteLength > maxBytes) {
            const allowed = value.slice(0, maxBytes - totalBytes);
            if (allowed.byteLength > 0) chunks.push(allowed);
            truncated = true;
            await reader.cancel().catch(() => {});
            break;
          }
          chunks.push(value);
          totalBytes += value.byteLength;
        }
      } else {
        const text = await response.text();
        const encoded = new TextEncoder().encode(text);
        if (encoded.byteLength > maxBytes) {
          chunks.push(encoded.slice(0, maxBytes));
          truncated = true;
        } else {
          chunks.push(encoded);
        }
      }

      const merged = Buffer.concat(chunks.map((c) => Buffer.from(c)));
      return {
        ok: true,
        fetchStatus: 'success',
        httpStatus: response.status,
        url: rawUrl,
        finalUrl: check.url,
        contentType: response.headers.get('content-type') || '',
        body: merged.toString('utf8'),
        truncated,
        errorMessage: '',
      };
    } catch (err) {
      const isAbort = err?.name === 'AbortError';
      return {
        ok: false,
        fetchStatus: isAbort ? 'timeout' : 'error',
        httpStatus: null,
        url: rawUrl,
        finalUrl: check.url,
        body: '',
        errorMessage: isAbort
          ? `Request timed out after ${timeoutMs}ms.`
          : err?.message || 'Network error fetching external URL.',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    fetchStatus: 'error',
    httpStatus: null,
    url: rawUrl,
    finalUrl: currentUrl,
    body: '',
    errorMessage: 'Exceeded redirect limit.',
  };
}
