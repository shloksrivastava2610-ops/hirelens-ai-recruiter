import path from 'node:path';
import multer from 'multer';
import { AppError } from '../utils/app-error.js';

export const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

export const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx']);

/**
 * Inspect file magic bytes to reject disguised executables or mismatched MIME types.
 */
export function detectFileType(buffer, originalName) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    return { valid: false, reason: 'File is empty or truncated.' };
  }

  const ext = path.extname(String(originalName || '')).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return { valid: false, reason: 'Only .pdf and .docx extensions are permitted.' };
  }

  const isPdfMagic =
    buffer[0] === 0x25 && // %
    buffer[1] === 0x50 && // P
    buffer[2] === 0x44 && // D
    buffer[3] === 0x46 && // F
    buffer[4] === 0x2d; // -

  const isZipMagic =
    buffer[0] === 0x50 && // P
    buffer[1] === 0x4b && // K
    (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07) &&
    (buffer[3] === 0x04 || buffer[3] === 0x06 || buffer[3] === 0x08);

  if (ext === '.pdf') {
    if (!isPdfMagic) {
      return { valid: false, reason: 'File content does not match PDF signature (%PDF-).' };
    }
    return {
      valid: true,
      extension: '.pdf',
      mimeType: 'application/pdf',
    };
  }

  if (ext === '.docx') {
    if (!isZipMagic) {
      return { valid: false, reason: 'File content does not match DOCX (ZIP) signature.' };
    }
    return {
      valid: true,
      extension: '.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    };
  }

  return { valid: false, reason: 'Unsupported file format.' };
}

export function createResumeUploadMiddleware({ maxFileSizeMb = 5, maxFilesPerBatch = 100 }) {
  const storage = multer.memoryStorage();

  return multer({
    storage,
    limits: {
      fileSize: maxFileSizeMb * 1024 * 1024,
      files: maxFilesPerBatch,
    },
    fileFilter(_req, file, callback) {
      const ext = path.extname(String(file.originalname || '')).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext) && !ALLOWED_MIME_TYPES.has(file.mimetype)) {
        // Keep rejection friendly per file rather than crashing valid files in batch!
        callback(
          new AppError({
            statusCode: 415,
            code: 'UNSUPPORTED_FILE_TYPE',
            message: `Unsupported file type for "${path.basename(file.originalname)}". Only PDF and DOCX files are permitted.`,
          })
        );
        return;
      }
      callback(null, true);
    },
  });
}
