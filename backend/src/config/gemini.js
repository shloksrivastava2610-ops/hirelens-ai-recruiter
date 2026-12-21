import { GoogleGenAI } from '@google/genai';

/**
 * Strip potential prompt injection framing characters before placing external text
 * inside delimited untrusted data blocks.
 */
export function sanitizeUntrustedText(raw = '', maxLength = 24_000) {
  return String(raw || '')
    .replace(/\u0000/g, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/<\/?untrusted_[^>]*>/gi, '[stripped-tag]')
    .trim()
    .slice(0, maxLength);
}

export function isGeminiConfigured(env) {
  return Boolean(env?.GEMINI_API_KEY && env?.GEMINI_MODEL);
}

function extractJsonText(rawText = '') {
  const trimmed = String(rawText || '').trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

/**
 * Convert raw Gemini SDK / JSON error payloads into a concise, safe message
 * without exposing raw JSON blobs to end users.
 */
export function formatGeminiError(err) {
  const raw = String(err?.message || err || '').trim();
  if (!raw) return 'AI service is temporarily unavailable.';

  const lower = raw.toLowerCase();
  if (lower.includes('free tier is not available') || lower.includes('set up billing')) {
    return 'Gemini API billing is not enabled for the configured project.';
  }
  if (lower.includes('permission_denied') || /\b403\b/.test(raw) || lower.includes('api key not valid')) {
    return 'Gemini API access was denied for the configured key or project.';
  }
  if (lower.includes('resource_exhausted') || /\b429\b/.test(raw) || lower.includes('quota')) {
    return 'Gemini API rate limit or quota was reached. Please try again shortly.';
  }
  if (lower.includes('not_found') || /\b404\b/.test(raw)) {
    return 'The configured Gemini model could not be found.';
  }

  // Strip raw JSON envelopes if Google SDK serialized one into err.message.
  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const parsed = JSON.parse(raw);
      const msg = parsed?.error?.message || parsed?.message;
      if (typeof msg === 'string' && msg.trim()) {
        return msg.replace(/https?:\/\/\S+/g, '').trim().slice(0, 180);
      }
    } catch {
      return 'AI service returned an unexpected response.';
    }
  }

  return raw.slice(0, 180);
}

/**
 * Call Gemini using the official @google/genai SDK with model from GEMINI_MODEL,
 * enforce JSON output, validate with Zod, and retry once on malformed JSON/schema errors.
 */
export async function generateStructuredJson({
  env,
  systemInstruction,
  userPrompt,
  zodSchema,
  clientOverride = null,
}) {
  if (!clientOverride && !isGeminiConfigured(env)) {
    return {
      ok: false,
      code: 'GEMINI_NOT_CONFIGURED',
      error: 'Gemini API is not configured (set GEMINI_API_KEY and GEMINI_MODEL in backend/.env).',
      data: null,
    };
  }

  const ai = clientOverride || new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  const model = env.GEMINI_MODEL;

  let lastError = 'Unknown AI validation failure';
  let lastRaw = '';
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const prompt =
      attempt === 1
        ? userPrompt
        : `${userPrompt}\n\nPREVIOUS RESPONSE FAILED SCHEMA VALIDATION: ${lastError}\nReturn ONLY valid JSON matching the exact schema.`;

    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          temperature: 0.1,
        },
      });

      const rawText = response?.text ?? '';
      const cleaned = extractJsonText(rawText);
      const parsedJson = JSON.parse(cleaned);
      const validated = zodSchema.safeParse(parsedJson);

      if (validated.success) {
        return { ok: true, data: validated.data, code: null, error: null };
      }

      lastError = validated.error.issues
        .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
        .slice(0, 8)
        .join('; ');
    } catch (err) {
      lastRaw = String(err?.message || '');
      lastError = formatGeminiError(err);
      // Don't retry auth/billing/quota/model errors inside the schema repair loop
      if (/401|403|404|429|api key|billing|permission_denied|not_found|quota/i.test(lastRaw)) {
        break;
      }
    }
  }

  return {
    ok: false,
    code: 'AI_OUTPUT_INVALID',
    error: lastError,
    data: null,
  };
}
