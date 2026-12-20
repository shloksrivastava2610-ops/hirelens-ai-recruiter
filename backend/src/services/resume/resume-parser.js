import { PDFParse } from 'pdf-parse';
import mammoth from 'mammoth';

const MAX_EXTRACTED_CHARS = 120_000;

/**
 * Strip null bytes, invisible zero-width chars, and normalize line endings.
 */
export function sanitizeExtractedText(raw = '') {
  return String(raw)
    .replace(/\u0000/g, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]{3,}/g, '  ')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim()
    .slice(0, MAX_EXTRACTED_CHARS);
}

/**
 * Parse a PDF or DOCX buffer into plain text plus page metadata and hyperlinks.
 * Never throws unhandled parser crashes; returns structured parse failure info.
 */
export async function parseResumeBuffer(buffer, mimeType) {
  try {
    if (mimeType === 'application/pdf') {
      const parser = new PDFParse({ data: buffer });
      try {
        const textResult = await parser.getText();
        const pages = Array.isArray(textResult?.pages)
          ? textResult.pages.map((p, idx) => ({
              pageNumber: p.num ?? idx + 1,
              text: sanitizeExtractedText(p.text || ''),
            }))
          : [];

        const fullText = sanitizeExtractedText(
          textResult?.text || pages.map((p) => p.text).join('\n\n')
        );

        let hyperlinks = [];
        try {
          const linkResult = await parser.getHyperlinks();
          if (Array.isArray(linkResult?.pages)) {
            const set = new Set();
            for (const page of linkResult.pages) {
              for (const link of page.links || []) {
                const candidate = typeof link === 'string' ? link : link?.url;
                if (candidate && /^https?:\/\//i.test(candidate)) {
                  set.add(candidate.trim());
                }
              }
            }
            hyperlinks = [...set];
          }
        } catch {
          hyperlinks = [];
        }

        const wordCount = fullText ? fullText.split(/\s+/).filter(Boolean).length : 0;
        const pageCount = textResult?.total || pages.length || 0;
        const isLikelyScanned = pageCount > 0 && fullText.length < 80;

        return {
          ok: fullText.length > 0,
          text: fullText,
          metadata: {
            pageCount,
            charCount: fullText.length,
            wordCount,
            isLikelyScanned,
            hyperlinks,
            pages,
            parserVersion: 'pdf-parse-v2',
            errorMessage: isLikelyScanned
              ? 'PDF contains very little selectable text (likely scanned image-only PDF).'
              : '',
          },
        };
      } finally {
        await parser.destroy().catch(() => {});
      }
    }

    if (
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      const result = await mammoth.extractRawText({ buffer });
      const fullText = sanitizeExtractedText(result?.value || '');
      const wordCount = fullText ? fullText.split(/\s+/).filter(Boolean).length : 0;

      return {
        ok: fullText.length > 0,
        text: fullText,
        metadata: {
          pageCount: 1,
          charCount: fullText.length,
          wordCount,
          isLikelyScanned: false,
          hyperlinks: [],
          pages: [{ pageNumber: 1, text: fullText }],
          parserVersion: 'mammoth',
          errorMessage: fullText.length === 0 ? 'DOCX file contains no readable text.' : '',
        },
      };
    }

    return {
      ok: false,
      text: '',
      metadata: {
        pageCount: 0,
        charCount: 0,
        wordCount: 0,
        isLikelyScanned: false,
        hyperlinks: [],
        pages: [],
        parserVersion: 'unsupported',
        errorMessage: `Unsupported MIME type: ${mimeType}`,
      },
    };
  } catch (err) {
    return {
      ok: false,
      text: '',
      metadata: {
        pageCount: 0,
        charCount: 0,
        wordCount: 0,
        isLikelyScanned: false,
        hyperlinks: [],
        pages: [],
        parserVersion: mimeType === 'application/pdf' ? 'pdf-parse-v2' : 'mammoth',
        errorMessage: err?.message || 'Failed to parse resume file.',
      },
    };
  }
}
