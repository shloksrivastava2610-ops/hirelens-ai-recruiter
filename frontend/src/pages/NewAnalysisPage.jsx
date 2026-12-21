import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Bot,
  FileText,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import SkillChipInput from '../components/common/SkillChipInput.jsx';
import ConfirmDeleteModal from '../components/jobs/ConfirmDeleteModal.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  createAnalysisApi,
  deleteAnalysisApi,
  fetchAnalysesApi,
  runAnalysisApi,
  uploadAnalysisResumesApi,
} from '../services/api-client.js';

const MAX_RESUMES = 100;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const UPLOAD_CHUNK_SIZE = 10;
const UPLOAD_CONCURRENCY = 3;

const SKILL_SUGGESTIONS = [
  'Python',
  'JavaScript',
  'TypeScript',
  'React',
  'Node.js',
  'Express',
  'MongoDB',
  'PostgreSQL',
  'Machine Learning',
  'RAG',
  'Docker',
  'System Design',
];

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function NewAnalysisPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const fileInputRef = useRef(null);
  const builderRef = useRef(null);

  const [jobTitle, setJobTitle] = useState('');
  const [requiredSkills, setRequiredSkills] = useState([]);
  const [preferredSkills, setPreferredSkills] = useState([]);
  const [mustHaveRequirements, setMustHaveRequirements] = useState([]);
  const [optionalDescription, setOptionalDescription] = useState('');

  const [files, setFiles] = useState([]);
  const [showAllFiles, setShowAllFiles] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState(null);
  const [busyMessage, setBusyMessage] = useState('');
  const [uploadProgress, setUploadProgress] = useState({ done: 0, total: 0 });

  const [recentAnalyses, setRecentAnalyses] = useState([]);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadHistory = useCallback(async () => {
    try {
      const res = await fetchAnalysesApi({ limit: 6 });
      if (res.ok && res.payload?.success) {
        setRecentAnalyses(res.payload.data || []);
      }
    } catch {
      // Non-fatal on landing view
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const addFiles = (incomingList) => {
    setError(null);
    const incoming = Array.from(incomingList || []);
    const next = [...files];
    const warnings = [];

    for (const file of incoming) {
      if (!file.name.toLowerCase().endsWith('.pdf')) {
        warnings.push(`"${file.name}" skipped (only PDF files are accepted).`);
        continue;
      }
      if (file.size === 0) {
        warnings.push(`"${file.name}" is empty.`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        warnings.push(`"${file.name}" exceeds the 5 MB limit.`);
        continue;
      }
      if (next.some((f) => f.name === file.name && f.size === file.size)) {
        continue;
      }
      if (next.length >= MAX_RESUMES) {
        warnings.push(`Maximum ${MAX_RESUMES} resumes allowed per analysis.`);
        break;
      }
      next.push(file);
    }

    setFiles(next);
    if (warnings.length > 0) setError(warnings.slice(0, 3).join(' '));
  };

  const removeFile = (index) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (jobTitle.trim().length < 2) {
      setError('Enter a job title / role name (at least 2 characters).');
      return;
    }
    if (requiredSkills.length === 0) {
      setError('Add at least one required skill before analysing candidates.');
      return;
    }
    if (files.length === 0) {
      setError('Upload at least one PDF resume.');
      return;
    }

    try {
      setBusyMessage('Creating analysis...');
      const created = await createAnalysisApi({
        title: jobTitle.trim(),
        requiredSkills,
        preferredSkills,
        mustHaveRequirements,
        jobDescription: optionalDescription.trim(),
      });

      if (!created.ok || !created.payload?.data?._id) {
        setError(created.payload?.error?.message || 'Unable to create analysis.');
        return;
      }

      const analysisId = created.payload.data._id;
      setUploadProgress({ done: 0, total: files.length });

      const chunks = [];
      for (let i = 0; i < files.length; i += UPLOAD_CHUNK_SIZE) {
        chunks.push(files.slice(i, i + UPLOAD_CHUNK_SIZE));
      }

      let totalAccepted = 0;
      let completedFiles = 0;
      let nextChunkIdx = 0;
      setBusyMessage(`Uploading & parsing resumes (0/${files.length})...`);

      const uploadWorker = async () => {
        while (nextChunkIdx < chunks.length) {
          const idx = nextChunkIdx;
          nextChunkIdx += 1;
          const chunk = chunks[idx];
          const up = await uploadAnalysisResumesApi(analysisId, chunk);
          if (up.payload?.data?.accepted?.length) {
            totalAccepted += up.payload.data.accepted.length;
          }
          completedFiles += chunk.length;
          setBusyMessage(`Uploading & parsing resumes (${completedFiles}/${files.length})...`);
          setUploadProgress({ done: completedFiles, total: files.length });
        }
      };

      const workerCount = Math.min(UPLOAD_CONCURRENCY, chunks.length);
      await Promise.all(Array.from({ length: workerCount }, () => uploadWorker()));

      if (totalAccepted === 0) {
        setError('No valid PDF resumes were accepted. Please check your files.');
        return;
      }

      setBusyMessage('Launching GitHub investigation & scoring...');
      const run = await runAnalysisApi(analysisId);
      if (!run.ok) {
        setError(run.payload?.error?.message || 'Could not start analysis.');
        return;
      }

      navigate(`/analyses/${analysisId}`);
    } catch {
      setError('Unable to reach backend server. Please confirm it is running.');
    } finally {
      setBusyMessage('');
      setUploadProgress({ done: 0, total: 0 });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteAnalysisApi(deleteTarget._id);
      setDeleteTarget(null);
      await loadHistory();
    } finally {
      setDeleting(false);
    }
  };

  const latestAnalysis = recentAnalyses[0] || null;
  const totalResumesCount = recentAnalyses.reduce(
    (sum, item) => sum + (item.candidateCount ?? item.counts?.total ?? 0),
    0
  );
  const completedCount = recentAnalyses.filter((item) => item.status === 'completed').length;
  const firstName = (user?.name || 'Recruiter').split(/\s+/)[0];

  return (
    <div className="space-y-6 hl-fade-in">
      {/* High-End Hero Greeting Banner with Floating Right Status Card (Reference Style) */}
      <section className="hl-hero-banner relative overflow-hidden rounded-[22px] p-6 sm:p-8">
        <div className="pointer-events-none absolute -top-20 -right-12 h-56 w-56 rounded-full bg-[#2563EB]/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 left-1/3 h-40 w-40 rounded-full bg-[#60A5FA]/15 blur-2xl" />

        <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="max-w-xl">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-widest text-[#2563EB] uppercase">
              <Sparkles className="h-3.5 w-3.5" />
              HireLens · Evidence-First Intelligence
            </p>
            <h1 className="mt-2.5 text-3xl font-bold tracking-tight text-[#10243E] sm:text-[34px]">
              {getGreeting()}, {firstName}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#475569]">
              Verify up to <strong>100 PDF resumes</strong> against role skills and real GitHub
              evidence with explainable scoring and one grounded AI Recruitment Analyst.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => builderRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })}
                className="hl-btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold"
              >
                Start Verification
                <ArrowRight className="h-4 w-4" />
              </button>
              <Link
                to="/analyst"
                className="inline-flex items-center gap-2 rounded-xl border border-[#CBD5E1] bg-white px-5 py-2.5 text-sm font-semibold text-[#173B72] shadow-xs transition hover:border-[#2563EB]/40 hover:bg-[#F7FAFF]"
              >
                <Bot className="h-4 w-4 text-[#2563EB]" />
                Open AI Analyst
              </Link>
            </div>
          </div>

          {/* Floating Elevated White Status Card */}
          <div className="hl-card-floating hl-float w-full max-w-xs shrink-0 rounded-2xl p-5 lg:w-[290px]">
            {latestAnalysis ? (
              <>
                <p className="text-[11px] font-medium text-[#64748B]">Latest analysis</p>
                <p className="mt-1 truncate text-base font-bold text-[#10243E]">
                  {latestAnalysis.title ||
                    latestAnalysis.extractedRequirements?.roleTitle ||
                    'Untitled Analysis'}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="inline-flex rounded-full bg-[#EAF2FF] px-2.5 py-0.5 text-[11px] font-semibold capitalize text-[#2563EB]">
                    {latestAnalysis.status.replace('_', ' ')}
                  </span>
                  <span className="inline-flex rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200/70">
                    {latestAnalysis.candidateCount ?? latestAnalysis.counts?.total ?? 0} resumes
                  </span>
                </div>
                <Link
                  to={`/analyses/${latestAnalysis._id}`}
                  className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
                >
                  Open workspace <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </>
            ) : (
              <>
                <p className="text-[11px] font-medium text-[#64748B]">Workspace status</p>
                <p className="mt-1 text-base font-bold text-[#10243E]">Ready to verify</p>
                <span className="mt-3 inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#16A36A] ring-1 ring-emerald-200">
                  Up to 100 PDFs / batch
                </span>
              </>
            )}
          </div>
        </div>
      </section>

      {/* 3 Elevated Floating KPI Strip Cards (Reference Style — Real DB Metrics) */}
      <section aria-label="Workspace metrics" className="grid gap-4 sm:grid-cols-3">
        <div className="hl-card-interactive rounded-2xl p-5">
          <p className="text-xs font-medium text-[#64748B]">Recent analyses</p>
          <p className="mt-2 text-3xl font-bold tracking-tight tabular-nums text-[#10243E]">
            {recentAnalyses.length}
          </p>
          <span className="mt-2.5 inline-flex rounded-full bg-[#EAF2FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#2563EB]">
            Saved in MongoDB
          </span>
        </div>

        <div className="hl-card-interactive rounded-2xl p-5">
          <p className="text-xs font-medium text-[#64748B]">Resumes evaluated</p>
          <p className="mt-2 text-3xl font-bold tracking-tight tabular-nums text-[#10243E]">
            {totalResumesCount}
          </p>
          <span className="mt-2.5 inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#16A36A]">
            Up to {MAX_RESUMES} per run
          </span>
        </div>

        <div className="hl-card-interactive rounded-2xl p-5">
          <p className="text-xs font-medium text-[#64748B]">Completed runs</p>
          <p className="mt-2 text-3xl font-bold tracking-tight tabular-nums text-[#10243E]">
            {completedCount}
          </p>
          <span className="mt-2.5 inline-flex rounded-full bg-[#EAF2FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#173B72]">
            Deterministic scoring
          </span>
        </div>
      </section>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-[#DC4C4C]"
        >
          {error}
        </div>
      ) : null}

      {/* Floating Verification Workspace Builder */}
      <form
        ref={builderRef}
        onSubmit={handleSubmit}
        noValidate
        className="hl-card-floating rounded-[22px] p-6 sm:p-7"
      >
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2 border-b border-[#E5ECF6] pb-4">
          <div>
            <h2 className="text-lg font-bold text-[#173B72]">Verify Resumes</h2>
            <p className="text-xs text-[#64748B]">
              Enter a job title, add required skills, drop PDF resumes, and run evidence-backed
              verification.
            </p>
          </div>
          <span
            data-testid="upload-counter"
            className="rounded-full bg-[#EAF2FF] px-3.5 py-1.5 text-xs font-semibold text-[#2563EB] ring-1 ring-[#BFDBFE]"
          >
            {files.length} of {MAX_RESUMES} resumes uploaded
          </span>
        </div>

        <div className="grid gap-7 lg:grid-cols-12">
          {/* Left: Compact Job Requirements */}
          <div className="space-y-5 lg:col-span-6">
            <div>
              <label htmlFor="verify-role-title" className="block text-sm font-semibold text-[#10243E]">
                Job title / role name <span className="text-[#DC4C4C]">*</span>
              </label>
              <input
                id="verify-role-title"
                type="text"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                placeholder="e.g., Backend Developer, AI Engineer, Product Manager"
                className="mt-1.5 w-full rounded-xl border border-[#DCE6F5] bg-[#F7FAFF]/60 px-3.5 py-2.5 text-sm text-[#10243E] placeholder-[#94A3B8] transition focus:border-[#2563EB] focus:bg-white focus:ring-4 focus:ring-[#2563EB]/10 focus:outline-none"
              />
            </div>

            <SkillChipInput
              id="verify-required-skills"
              label="Required skills"
              required
              values={requiredSkills}
              onChange={setRequiredSkills}
              placeholder="Python, React, Node.js, MongoDB..."
              suggestions={SKILL_SUGGESTIONS}
              helperText="Press Enter or comma to add each skill."
              tone="blue"
            />

            <SkillChipInput
              id="verify-preferred-skills"
              label="Preferred skills (optional)"
              values={preferredSkills}
              onChange={setPreferredSkills}
              placeholder="Docker, AWS, GraphQL..."
              tone="neutral"
            />

            <SkillChipInput
              id="verify-must-have"
              label="Must-have requirements (optional)"
              values={mustHaveRequirements}
              onChange={setMustHaveRequirements}
              placeholder="e.g., Minimum 1 year experience, Production APIs..."
              tone="neutral"
            />

            <div>
              <label htmlFor="verify-optional-jd" className="block text-sm font-semibold text-[#10243E]">
                Short job description / context (optional)
              </label>
              <textarea
                id="verify-optional-jd"
                rows={3}
                value={optionalDescription}
                onChange={(e) => setOptionalDescription(e.target.value)}
                placeholder="Add any extra context, responsibilities, or domain notes..."
                className="mt-1.5 w-full rounded-xl border border-[#DCE6F5] bg-[#F7FAFF]/60 px-3.5 py-2.5 text-sm text-[#10243E] placeholder-[#94A3B8] transition focus:border-[#2563EB] focus:bg-white focus:ring-4 focus:ring-[#2563EB]/10 focus:outline-none"
              />
            </div>
          </div>

          {/* Right: 100-Resume PDF Upload */}
          <div className="flex flex-col lg:col-span-6">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                addFiles(e.dataTransfer.files);
              }}
              className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition ${
                dragActive
                  ? 'border-[#2563EB] bg-[#EAF2FF] scale-[1.01]'
                  : 'border-[#CBD5E1] bg-[#F7FAFF]/80 hover:border-[#2563EB]/60 hover:bg-[#F2F7FF]'
              }`}
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-[#2563EB] shadow-sm ring-1 ring-[#DCE8FF]">
                <UploadCloud className="h-6 w-6" />
              </div>
              <p className="mt-3.5 text-sm font-semibold text-[#10243E]">
                Drag &amp; drop up to {MAX_RESUMES} PDF resumes
              </p>
              <p className="mt-1 text-xs text-[#64748B]">
                PDF signatures verified · max 5 MB per file · duplicates auto-detected
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                multiple
                aria-label="Browse PDF resumes"
                onChange={(e) => {
                  addFiles(e.target.files);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
                className="mt-5 text-xs text-[#64748B] file:mr-3 file:cursor-pointer file:rounded-xl file:border-0 file:bg-[#2563EB] file:px-4 file:py-2.5 file:text-xs file:font-semibold file:text-white file:shadow-sm hover:file:bg-[#1D4ED8]"
              />
            </div>

            {files.length > 0 ? (
              <div className="mt-4 overflow-hidden rounded-xl border border-[#E5ECF6] bg-white">
                <div className="flex items-center justify-between border-b border-[#E5ECF6] bg-[#F7FAFF] px-3.5 py-2 text-[11px] font-semibold text-[#64748B]">
                  <span>Selected PDFs ({files.length})</span>
                  <button
                    type="button"
                    onClick={() => setFiles([])}
                    className="text-[#DC4C4C] hover:underline"
                  >
                    Clear all
                  </button>
                </div>
                <ul className="divide-y divide-[#F1F5F9]">
                  {(showAllFiles ? files : files.slice(0, 6)).map((file, idx) => (
                    <li
                      key={`${file.name}-${file.size}`}
                      className="flex items-center justify-between px-3.5 py-2 text-xs transition hover:bg-[#F7FAFF]"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />
                        <span className="truncate font-medium text-[#10243E]">{file.name}</span>
                        <span className="shrink-0 text-[#94A3B8]">{formatBytes(file.size)}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeFile(idx)}
                        aria-label={`Remove ${file.name}`}
                        className="ml-2 rounded p-1 text-[#94A3B8] hover:bg-red-50 hover:text-[#DC4C4C]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
                {files.length > 6 ? (
                  <div className="border-t border-[#E5ECF6] bg-[#F7FAFF] px-3 py-2 text-center">
                    <button
                      type="button"
                      onClick={() => setShowAllFiles((v) => !v)}
                      className="text-xs font-semibold text-[#2563EB] hover:underline"
                    >
                      {showAllFiles ? 'Show fewer files' : `Show all ${files.length} files`}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="mt-4 flex-1 rounded-xl border border-dashed border-[#E5ECF6] bg-[#F7FAFF]/50 px-4 py-8 text-center text-xs text-[#64748B]">
                No resumes selected yet.
              </div>
            )}

            {uploadProgress.total > 0 ? (
              <div className="mt-4">
                <div className="flex justify-between text-[11px] font-medium text-[#64748B]">
                  <span>Uploading batch...</span>
                  <span>
                    {uploadProgress.done}/{uploadProgress.total}
                  </span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#EAF2FF]">
                  <div
                    className="h-full rounded-full bg-[#2563EB] transition-all"
                    style={{
                      width: `${Math.round((uploadProgress.done / uploadProgress.total) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={Boolean(busyMessage)}
              className="hl-btn-primary mt-5 w-full rounded-xl px-6 py-3.5 text-sm font-semibold disabled:opacity-60"
            >
              {busyMessage || 'Analyse & Verify Candidates'}
            </button>
          </div>
        </div>
      </form>

      {/* Recent Analyses Cards */}
      {recentAnalyses.length > 0 ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#173B72]">Recent Analyses</h2>
            <Link to="/analyses" className="text-xs font-semibold text-[#2563EB] hover:underline">
              View all →
            </Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {recentAnalyses.map((item) => (
              <div
                key={item._id}
                className="hl-card-interactive flex items-start justify-between gap-3 rounded-2xl p-4"
              >
                <div className="min-w-0">
                  <Link
                    to={`/analyses/${item._id}`}
                    className="block truncate text-sm font-bold text-[#10243E] hover:text-[#2563EB]"
                  >
                    {item.title || item.extractedRequirements?.roleTitle || 'Untitled Analysis'}
                  </Link>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-[#EAF2FF] px-2.5 py-0.5 text-[11px] font-semibold capitalize text-[#2563EB]">
                      {item.status.replace('_', ' ')}
                    </span>
                    <span className="text-xs text-[#64748B]">
                      {item.candidateCount ?? item.counts?.total ?? 0} candidates
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(item)}
                  aria-label={`Delete ${item.title || 'analysis'}`}
                  className="rounded-lg p-1.5 text-[#94A3B8] transition hover:bg-red-50 hover:text-[#DC4C4C]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {deleteTarget ? (
        <ConfirmDeleteModal
          title="Delete this analysis?"
          description={`All candidates, evidence records, and AI Analyst messages for "${deleteTarget.title || 'Untitled Analysis'}" will be permanently removed.`}
          deleting={deleting}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={handleConfirmDelete}
        />
      ) : null}
    </div>
  );
}
