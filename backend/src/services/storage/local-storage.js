import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '../../..');

export function resolveUploadRoot(uploadDir = 'uploads') {
  return path.isAbsolute(uploadDir) ? uploadDir : path.join(backendRoot, uploadDir);
}

export function sanitizeOriginalFilename(rawName = 'resume') {
  const base = path.basename(String(rawName));
  return base.replace(/[\0\r\n<>:"/\\|?*]/g, '_').trim().slice(0, 200) || 'resume';
}

export function computeSha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export async function saveResumeBuffer(buffer, { extension, uploadDir = 'uploads' }) {
  const root = resolveUploadRoot(uploadDir);
  await fs.mkdir(root, { recursive: true });
  const storageKey = `${crypto.randomUUID()}${extension}`;
  const destination = path.join(root, storageKey);
  await fs.writeFile(destination, buffer);
  return { storageKey, sha256: computeSha256(buffer) };
}

export async function readResumeBuffer(storageKey, { uploadDir = 'uploads' }) {
  const root = resolveUploadRoot(uploadDir);
  const safeKey = path.basename(storageKey);
  return fs.readFile(path.join(root, safeKey));
}

export async function deleteResumeFile(storageKey, { uploadDir = 'uploads' }) {
  const root = resolveUploadRoot(uploadDir);
  const safeKey = path.basename(storageKey);
  try {
    await fs.unlink(path.join(root, safeKey));
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
  }
}
