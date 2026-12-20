import { Candidate } from '../../models/candidate-model.js';
import { Application } from '../../models/application-model.js';
import { Resume } from '../../models/resume-model.js';
import { detectFileType } from '../../middleware/upload.js';
import { sanitizeOriginalFilename, saveResumeBuffer } from '../storage/local-storage.js';
import { parseResumeBuffer } from './resume-parser.js';
import { extractSignalsFromResumeText } from './signal-extractor.js';

/**
 * Shared ingestion pipeline for both bulk uploads and single candidate applications.
 * Handles file signature check, SHA-256 duplicate detection, storage, parsing,
 * Candidate deduplication, and Application creation.
 */
export async function ingestResumeFile({
  jobId,
  file,
  uploadedBy = null,
  source = 'bulk_upload',
  submittedOverrides = {},
  uploadDir = 'uploads',
}) {
  const safeName = sanitizeOriginalFilename(file?.originalname);
  const typeCheck = detectFileType(file?.buffer, safeName);

  if (!typeCheck.valid) {
    return {
      accepted: false,
      filename: safeName,
      code: 'UNSUPPORTED_FILE_TYPE',
      message: typeCheck.reason,
    };
  }

  const { storageKey, sha256 } = await saveResumeBuffer(file.buffer, {
    extension: typeCheck.extension,
    uploadDir,
  });

  const existingResume = await Resume.findOne({ jobId, sha256 }).lean();
  const isDuplicateFile = Boolean(existingResume);

  const parseResult = await parseResumeBuffer(file.buffer, typeCheck.mimeType);
  const signals = extractSignalsFromResumeText(
    parseResult.text,
    parseResult.metadata.hyperlinks,
    safeName
  );

  const resume = await Resume.create({
    jobId,
    uploadedBy,
    originalFilename: safeName,
    storageKey,
    mimeType: typeCheck.mimeType,
    sizeBytes: file.size || file.buffer.length,
    sha256,
    parseStatus: parseResult.ok ? 'parsed' : 'failed',
    extractedText: parseResult.text,
    parseMetadata: parseResult.metadata,
  });

  const email = (submittedOverrides.email || signals.email || '').trim().toLowerCase() || undefined;
  const fullName = (submittedOverrides.fullName || signals.fullName || 'Unknown Candidate').trim();
  const phone = (submittedOverrides.phone || signals.phone || '').trim();
  const githubUrl = (
    submittedOverrides.githubUrl ||
    signals.githubProfile ||
    signals.githubRepos[0] ||
    ''
  ).trim();
  const portfolioUrl = (submittedOverrides.portfolioUrl || signals.portfolioUrl || '').trim();

  let candidate = null;
  if (email) {
    candidate = await Candidate.findOne({ email });
  }
  if (candidate) {
    // Keep existing Candidate identity; only fill blank profile links without overwriting prior history.
    if (!candidate.profiles?.githubUrl && githubUrl) candidate.profiles.githubUrl = githubUrl;
    if (!candidate.profiles?.portfolioUrl && portfolioUrl) candidate.profiles.portfolioUrl = portfolioUrl;
    if (!candidate.profiles?.linkedinUrl && signals.linkedinUrl) {
      candidate.profiles.linkedinUrl = signals.linkedinUrl;
    }
    if (!candidate.phone && phone) candidate.phone = phone;
    await candidate.save();
  } else {
    candidate = await Candidate.create({
      fullName,
      ...(email ? { email } : {}),
      phone,
      profiles: {
        githubUrl,
        portfolioUrl,
        linkedinUrl: signals.linkedinUrl,
        otherUrls: signals.allUrls.map((u) => u.url).slice(0, 15),
      },
    });
  }

  let application = await Application.findOne({ jobId, candidateId: candidate._id });
  if (application && !isDuplicateFile) {
    // Update the job-specific application snapshot with newly uploaded resume
    application.resumeId = resume._id;
    application.processingStatus = parseResult.ok ? 'parsed' : 'parse_failed';
    application.processingError = parseResult.ok
      ? { stage: '', code: '', message: '', retryable: true }
      : {
          stage: 'parsing',
          code: 'PARSE_FAILED',
          message: parseResult.metadata.errorMessage || 'Could not extract text from resume.',
          retryable: false,
        };
    await application.save();
  } else if (!application) {
    application = await Application.create({
      jobId,
      candidateId: candidate._id,
      resumeId: resume._id,
      source,
      submittedLinks: {
        githubUrl,
        portfolioUrl,
        otherUrls: signals.allUrls.map((u) => u.url).slice(0, 15),
      },
      processingStatus: parseResult.ok ? 'parsed' : 'parse_failed',
      processingError: parseResult.ok
        ? { stage: '', code: '', message: '', retryable: true }
        : {
            stage: 'parsing',
            code: 'PARSE_FAILED',
            message: parseResult.metadata.errorMessage || 'Could not extract text from resume.',
            retryable: false,
          },
      extractedProfile: {
        fullName,
        email: email || '',
        phone,
        discoveredUrls: signals.allUrls,
      },
    });
  }

  return {
    accepted: true,
    applicationId: String(application._id),
    candidateId: String(candidate._id),
    resumeId: String(resume._id),
    filename: safeName,
    parseStatus: resume.parseStatus,
    isLikelyScanned: parseResult.metadata.isLikelyScanned,
    pageCount: parseResult.metadata.pageCount,
    discoveredUrlCount: signals.allUrls.length,
    duplicate: isDuplicateFile,
  };
}
