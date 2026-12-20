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
      lastError = err?.message || 'Gemini request failed';
      // Don't retry auth/quota errors immediately inside the schema repair loop
      if (/401|403|api key/i.test(lastError)) {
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
