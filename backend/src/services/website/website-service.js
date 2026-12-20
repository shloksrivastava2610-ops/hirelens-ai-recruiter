import crypto from 'node:crypto';
import { safeFetchText } from '../../utils/ssrf-guard.js';

function stripHtmlToText(html = '') {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const pageTitle = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim().slice(0, 200) : '';

  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();

  return { pageTitle, text };
}

export async function investigateWebsite(
  url,
  sourceType = 'website',
  { timeoutMs = 6000, maxBytes = 1048576, fetchFn, lookupFn } = {}
) {
  const fetchedAt = new Date();
  const result = await safeFetchText(url, { timeoutMs, maxBytes, fetchFn, lookupFn });

  if (!result.ok) {
    return {
      sourceType,
      url,
      finalUrl: result.finalUrl || url,
      fetchStatus: result.fetchStatus,
      httpStatus: result.httpStatus,
      fetchedAt,
      contentHash: '',
      summary: '',
      metadata: {},
      limitations: [
        result.fetchStatus === 'ssrf_blocked'
          ? 'URL blocked by SSRF security policy.'
          : 'External website content could not be retrieved.',
      ],
      errorMessage: result.errorMessage,
    };
  }

  const isHtml = /html/i.test(result.contentType || '') || /<html|<body|<title/i.test(result.body);
  const { pageTitle, text } = isHtml ? stripHtmlToText(result.body) : { pageTitle: '', text: result.body.trim() };
  const snippet = text.slice(0, 2500);
  const contentHash = crypto.createHash('sha256').update(snippet).digest('hex');

  return {
    sourceType,
    url,
    finalUrl: result.finalUrl,
    fetchStatus: 'success',
    httpStatus: result.httpStatus,
    fetchedAt,
    contentHash,
    summary: pageTitle ? `Title: ${pageTitle}\n${snippet}` : snippet,
    metadata: {
      pageTitle,
      contentType: result.contentType || '',
      truncated: Boolean(result.truncated || text.length > snippet.length),
    },
    limitations: [
      'Website content is treated as untrusted external data.',
      ...(snippet.length < 40 ? ['Minimal static text detected (site may require client-side JavaScript).'] : []),
    ],
    errorMessage: '',
  };
}
