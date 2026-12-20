import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  analyzeJobApi,
  bulkUploadResumesApi,
  createJobApi,
  fetchJobsApi,
  fetchScreeningRunApi,
  fetchShortlistApi,
  startScreeningApi,
} from '../services/api-client.js';
import { DECISION_LABELS, ELIGIBILITY_STYLES } from '../constants/verification.js';

function parseSkills(raw = '') {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export default function ResumeVerificationPage() {
  const [jobs, setJobs] = useState([]);
  const [selectedJobId, setSelectedJobId] = useState('');
  const [loadingJobs, setLoadingJobs] = useState(true);

  // Quick inline JD creator so recruiters stay on the main verification screen
  const [showQuickJob, setShowQuickJob] = useState(false);
  const [newJobTitle, setNewJobTitle] = useState('');
  const [newJobCompany, setNewJobCompany] = useState('');
  const [newJobDescription, setNewJobDescription] = useState('');
  const [newJobMandatory, setNewJobMandatory] = useState('');
  const [newJobPreferred, setNewJobPreferred] = useState('');
  const [creatingJob, setCreatingJob] = useState(false);

  // JD AI analysis feedback
  const [analyzing, setAnalyzing] = useState(false);
  const [feedback, setFeedback] = useState(null);

  // Bulk upload state
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [uploadReport, setUploadReport] = useState(null);
  const fileInputRef = useRef(null);

  // Screening run polling state
  const [activeRun, setActiveRun] = useState(null);
  const [startingRun, setStartingRun] = useState(false);

  // Ranked shortlist state
  const [shortlist, setShortlist] = useState([]);
  const [loadingShortlist, setLoadingShortlist] = useState(false);
  const [eligibilityFilter, setEligibilityFilter] = useState('');
  const [decisionFilter, setDecisionFilter] = useState('');
  const [geminiConfigured, setGeminiConfigured] = useState(true);
  const [disclaimer, setDisclaimer] = useState('');

  const selectedJob = jobs.find((j) => j._id === selectedJobId) || null;

  const loadJobs = useCallback(async (preferJobId) => {
    setLoadingJobs(true);
    try {
      const res = await fetchJobsApi({ limit: 50 });
      if (res.ok && res.payload?.success) {
        const list = res.payload.data || [];
        setJobs(list);
        if (preferJobId) {
          setSelectedJobId(preferJobId);
        } else if (list.length > 0) {
          setSelectedJobId((prev) => prev || list[0]._id);
        } else {
          setShowQuickJob(true);
        }
      }
    } finally {
      setLoadingJobs(false);
    }
  }, []);

  const loadShortlist = useCallback(
    async (jobId) => {
      if (!jobId) {
        setShortlist([]);
        return;
      }
      setLoadingShortlist(true);
      try {
        const res = await fetchShortlistApi(jobId, {
          eligibility: eligibilityFilter || undefined,
          recruiterDecision: decisionFilter || undefined,
        });
        if (res.ok && res.payload?.success) {
          setShortlist(res.payload.data || []);
          setGeminiConfigured(res.payload.meta?.geminiConfigured !== false);
          if (res.payload.meta?.disclaimer) setDisclaimer(res.payload.meta.disclaimer);
        }
      } finally {
        setLoadingShortlist(false);
      }
    },
    [eligibilityFilter, decisionFilter]
  );

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  useEffect(() => {
    loadShortlist(selectedJobId);
  }, [selectedJobId, loadShortlist]);

  // Poll active screening run until terminal state
  useEffect(() => {
    if (!activeRun?.screeningRunId) return;
    if (['completed', 'partial_failure', 'failed', 'cancelled'].includes(activeRun.status)) {
      return;
    }

    const timer = setInterval(async () => {
      const res = await fetchScreeningRunApi(activeRun.screeningRunId);
      if (res.ok && res.payload?.success && res.payload.data) {
        setActiveRun(res.payload.data);
        if (
          ['completed', 'partial_failure', 'failed', 'cancelled'].includes(res.payload.data.status)
        ) {
          loadShortlist(selectedJobId);
        }
      }
    }, 1500);

    return () => clearInterval(timer);
  }, [activeRun, selectedJobId, loadShortlist]);

  const handleQuickCreateJob = async (e) => {
    e.preventDefault();
    setFeedback(null);
    if (newJobTitle.trim().length < 2 || newJobCompany.trim().length < 2 || newJobDescription.trim().length < 20) {
      setFeedback({
        type: 'error',
        text: 'Enter a title, company, and job description (at least 20 characters).',
      });
      return;
    }
    setCreatingJob(true);
    try {
      const res = await createJobApi({
        title: newJobTitle.trim(),
        company: newJobCompany.trim(),
        description: newJobDescription.trim(),
        mandatorySkills: parseSkills(newJobMandatory),
        preferredSkills: parseSkills(newJobPreferred),
        employmentType: 'full_time',
        status: 'active',
      });
      if (res.ok && res.payload?.success && res.payload.data?._id) {
        const createdId = res.payload.data._id;
        setNewJobTitle('');
        setNewJobCompany('');
        setNewJobDescription('');
        setNewJobMandatory('');
        setNewJobPreferred('');
        setShowQuickJob(false);
        setFeedback({ type: 'success', text: `Created job "${res.payload.data.title}". Now upload resumes below.` });
        await loadJobs(createdId);
      } else {
        setFeedback({ type: 'error', text: res.payload?.error?.message || 'Failed to create job.' });
      }
    } finally {
      setCreatingJob(false);
    }
  };

  const handleAnalyzeJd = async () => {
    if (!selectedJobId) return;
    setAnalyzing(true);
    setFeedback(null);
    try {
      const res = await analyzeJobApi(selectedJobId);
      if (res.ok && res.payload?.success) {
        setFeedback({
          type: 'success',
          text: `Extracted ${res.payload.data.requirements.mandatorySkills.length} mandatory and ${res.payload.data.requirements.preferredSkills.length} preferred skill(s).`,
        });
        await loadJobs(selectedJobId);
      } else {
        setFeedback({
          type: 'warn',
          text: res.payload?.error?.message || 'JD analysis unavailable.',
        });
      }
    } finally {
      setAnalyzing(false);
    }
  };

  const handleUploadResumes = async () => {
    if (!selectedJobId || selectedFiles.length === 0) return;
    setUploading(true);
    setFeedback(null);
    setUploadReport(null);
    try {
      const res = await bulkUploadResumesApi(selectedJobId, selectedFiles);
      if (res.payload?.data) {
        setUploadReport(res.payload.data);
      }
      if (res.ok && res.payload?.success) {
        setSelectedFiles([]);
        if (fileInputRef.current) fileInputRef.current.value = '';
        setFeedback({ type: 'success', text: res.payload.message });
        await loadShortlist(selectedJobId);
      } else {
        setFeedback({ type: 'error', text: res.payload?.error?.message || 'Resume upload failed.' });
      }
    } finally {
      setUploading(false);
    }
  };

  const handleStartScreening = async (forceReevaluate = false) => {
    if (!selectedJobId) return;
    setStartingRun(true);
    setFeedback(null);
    try {
      const res = await startScreeningApi(selectedJobId, { forceReevaluate });
      if (res.ok && res.payload?.success && res.payload.data) {
        setActiveRun(res.payload.data);
        setFeedback({
          type: 'success',
          text: 'Verification & scoring pipeline started. Progress updates automatically.',
        });
      } else {
        setFeedback({
          type: 'error',
          text: res.payload?.error?.message || 'Could not start screening run.',
        });
      }
    } finally {
      setStartingRun(false);
    }
  };

  const isRunning = activeRun && ['queued', 'processing'].includes(activeRun.status);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold tracking-widest text-indigo-400 uppercase">
            Primary Workflow
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
            Resume Verification &amp; Candidate Intelligence
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-400">
            Select or create a job description, bulk upload PDF/DOCX resumes, investigate public
            GitHub &amp; web evidence, verify claims, and inspect explainable candidate scores.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowQuickJob((v) => !v)}
          className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
        >
          {showQuickJob ? 'Hide Quick JD Form' : '+ Quick Job Description'}
        </button>
      </header>

      {!geminiConfigured ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
          <strong>Gemini API not configured:</strong> PDF/DOCX parsing, verbatim URL extraction,
          SSRF-safe GitHub &amp; website investigation, and deterministic scoring still run live.
          Add <code>GEMINI_API_KEY</code> and <code>GEMINI_MODEL</code> to{' '}
          <code>backend/.env</code> to enable deep semantic claim extraction and AI narrative
          reports.
        </div>
      ) : null}

      {feedback ? (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border p-3 text-sm ${
            feedback.type === 'error'
              ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
              : feedback.type === 'warn'
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {/* Step 1: Job Description */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex-1 min-w-[260px]">
            <label htmlFor="verify-job-select" className="block text-xs font-semibold tracking-wider text-slate-400 uppercase">
              1. Job Description
            </label>
            {loadingJobs ? (
              <p className="mt-2 text-sm text-slate-400">Loading jobs...</p>
            ) : jobs.length === 0 ? (
              <p className="mt-2 text-sm text-slate-400">
                No jobs yet — create a job description using the form below.
              </p>
            ) : (
              <select
                id="verify-job-select"
                value={selectedJobId}
                onChange={(e) => {
                  setSelectedJobId(e.target.value);
                  setUploadReport(null);
                  setActiveRun(null);
                }}
                className="mt-2 w-full max-w-xl rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                {jobs.map((job) => (
                  <option key={job._id} value={job._id}>
                    {job.title} — {job.company} ({job.status})
                  </option>
                ))}
              </select>
            )}
          </div>

          {selectedJob ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAnalyzeJd}
                disabled={analyzing}
                className="rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-3 py-2 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/20 disabled:opacity-60"
              >
                {analyzing ? 'Analyzing JD...' : 'Analyze JD (AI)'}
              </button>
              <Link
                to={`/jobs/${selectedJob._id}`}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                View JD
              </Link>
            </div>
          ) : null}
        </div>

        {selectedJob && (selectedJob.mandatorySkills?.length > 0 || selectedJob.preferredSkills?.length > 0) ? (
          <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-800 pt-3 text-xs">
            {(selectedJob.mandatorySkills || []).map((skill) => (
              <span
                key={`m-${skill}`}
                className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-indigo-200 ring-1 ring-indigo-500/30"
              >
                Required: {skill}
              </span>
            ))}
            {(selectedJob.preferredSkills || []).map((skill) => (
              <span
                key={`p-${skill}`}
                className="rounded-md bg-slate-800 px-2 py-0.5 text-slate-300 ring-1 ring-slate-700"
              >
                Preferred: {skill}
              </span>
            ))}
          </div>
        ) : null}

        {showQuickJob ? (
          <form
            onSubmit={handleQuickCreateJob}
            className="mt-4 space-y-3 border-t border-slate-800 pt-4"
          >
            <div className="grid gap-3 md:grid-cols-2">
              <input
                type="text"
                placeholder="Job title (e.g., Backend Engineer)"
                value={newJobTitle}
                onChange={(e) => setNewJobTitle(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500"
              />
              <input
                type="text"
                placeholder="Company name"
                value={newJobCompany}
                onChange={(e) => setNewJobCompany(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500"
              />
            </div>
            <textarea
              rows={3}
              placeholder="Paste the full job description (min 20 characters)..."
              value={newJobDescription}
              onChange={(e) => setNewJobDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500"
            />
            <div className="grid gap-3 md:grid-cols-2">
              <input
                type="text"
                placeholder="Mandatory skills (comma-separated: Node.js, MongoDB, Express)"
                value={newJobMandatory}
                onChange={(e) => setNewJobMandatory(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500"
              />
              <input
                type="text"
                placeholder="Preferred skills (comma-separated: Vitest, Docker)"
                value={newJobPreferred}
                onChange={(e) => setNewJobPreferred(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={creatingJob}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
              >
                {creatingJob ? 'Creating...' : 'Save Job Description'}
              </button>
            </div>
          </form>
        ) : null}
      </section>

      {/* Step 2 & 3: Bulk Upload + Trigger Verification */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <h2 className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
            2. Bulk Resume Upload (PDF / DOCX)
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Select up to 100 PDF or DOCX resumes. Files are validated by extension, MIME type, and
            magic bytes.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              multiple
              aria-label="Upload resumes"
              onChange={(e) => setSelectedFiles(Array.from(e.target.files || []))}
              className="block w-full text-xs text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-800 file:px-3 file:py-2 file:text-xs file:font-medium file:text-slate-200 hover:file:bg-slate-700"
            />
            <button
              type="button"
              onClick={handleUploadResumes}
              disabled={!selectedJobId || selectedFiles.length === 0 || uploading}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {uploading
                ? 'Uploading & Parsing...'
                : `Upload ${selectedFiles.length > 0 ? `(${selectedFiles.length})` : 'Resumes'}`}
            </button>
          </div>

          {uploadReport ? (
            <div className="mt-4 space-y-2 rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs">
              <p className="font-medium text-slate-200">
                Accepted: {uploadReport.accepted?.length || 0} · Rejected:{' '}
                {uploadReport.rejected?.length || 0}
              </p>
              {uploadReport.accepted?.map((a) => (
                <p key={a.resumeId} className="text-emerald-300">
                  ✓ {a.filename} — {a.parseStatus} ({a.discoveredUrlCount} URLs found
                  {a.duplicate ? ', duplicate SHA-256' : ''}
                  {a.isLikelyScanned ? ', likely scanned PDF' : ''})
                </p>
              ))}
              {uploadReport.rejected?.map((r, i) => (
                <p key={`${r.filename}-${i}`} className="text-rose-300">
                  ✗ {r.filename} — {r.message}
                </p>
              ))}
            </div>
          ) : null}
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <h2 className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
            3. Run Evidence Investigation &amp; Scoring
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Investigates public GitHub profiles/repos, READMEs, manifests, commits, and websites
            (SSRF-protected), verifies claims, computes deterministic scores, and generates reports.
          </p>

          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => handleStartScreening(false)}
              disabled={!selectedJobId || shortlist.length === 0 || startingRun || isRunning}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
            >
              {isRunning
                ? 'Pipeline Running...'
                : startingRun
                  ? 'Starting...'
                  : 'Run Verification & Scoring'}
            </button>
            <button
              type="button"
              onClick={() => handleStartScreening(true)}
              disabled={!selectedJobId || shortlist.length === 0 || startingRun || isRunning}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              Re-run All
            </button>
          </div>

          {activeRun ? (
            <div className="mt-4 rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white capitalize">
                  Run Status: {activeRun.status.replace('_', ' ')}
                </span>
                <span className="text-slate-400">
                  {activeRun.counts?.processed || 0}/{activeRun.counts?.total || 0} processed
                </span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-indigo-500 transition-all"
                  style={{
                    width: `${
                      activeRun.counts?.total
                        ? Math.round((activeRun.counts.processed / activeRun.counts.total) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
              <p className="mt-2 text-slate-400">
                Succeeded: {activeRun.counts?.succeeded || 0} · Failed:{' '}
                {activeRun.counts?.failed || 0}
              </p>
            </div>
          ) : null}
        </div>
      </section>

      {/* Step 4: Ranked Evidence-Backed Shortlist */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              4. Evidence-Backed Candidate Shortlist ({shortlist.length})
            </h2>
            {disclaimer ? <p className="mt-0.5 text-xs text-slate-500">{disclaimer}</p> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filter eligibility"
              value={eligibilityFilter}
              onChange={(e) => setEligibilityFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="">All eligibility</option>
              <option value="eligible">Eligible</option>
              <option value="needs_review">Needs Review</option>
              <option value="ineligible">Ineligible</option>
              <option value="insufficient_data">Insufficient Data</option>
            </select>
            <select
              aria-label="Filter decision"
              value={decisionFilter}
              onChange={(e) => setDecisionFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="">All decisions</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="needs_review">Needs Review</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>
        </div>

        {loadingShortlist ? (
          <p className="py-8 text-center text-sm text-slate-400">Loading candidates...</p>
        ) : shortlist.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-400">
            No resumes uploaded for this job yet. Upload PDF/DOCX resumes above to begin.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 text-xs text-slate-400 uppercase">
                <tr>
                  <th className="py-2.5 pr-4">Candidate</th>
                  <th className="py-2.5 pr-4">Score</th>
                  <th className="py-2.5 pr-4">Eligibility</th>
                  <th className="py-2.5 pr-4">Evidence Coverage</th>
                  <th className="py-2.5 pr-4">Claims</th>
                  <th className="py-2.5 pr-4">Decision</th>
                  <th className="py-2.5 text-right">Report</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {shortlist.map((row) => {
                  const elig = row.effectiveEligibility
                    ? ELIGIBILITY_STYLES[row.effectiveEligibility]
                    : null;
                  return (
                    <tr key={row.applicationId} className="hover:bg-slate-800/30">
                      <td className="py-3 pr-4">
                        <p className="font-medium text-white">{row.candidate.fullName}</p>
                        <p className="text-xs text-slate-400">
                          {row.resume?.originalFilename || 'No file'} · {row.processingStatus}
                        </p>
                      </td>
                      <td className="py-3 pr-4 font-semibold text-white">
                        {row.effectiveScore !== null ? (
                          <span>
                            {row.effectiveScore}
                            <span className="text-xs font-normal text-slate-500">/100</span>
                            {row.overriddenScore !== null ? (
                              <span className="ml-1.5 text-[10px] text-amber-300">(override)</span>
                            ) : null}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-500">—</span>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        {elig ? (
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${elig.classes}`}
                          >
                            {elig.label}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-500">Not screened</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-300">
                        {Math.round((row.evidenceCoverage || 0) * 100)}% ({row.confidence})
                      </td>
                      <td className="py-3 pr-4 text-xs">
                        <div className="flex flex-wrap gap-1.5">
                          {row.verificationCounts.verified > 0 ? (
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
                              ✓ {row.verificationCounts.verified}
                            </span>
                          ) : null}
                          {row.verificationCounts.partially_verified > 0 ? (
                            <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300">
                              ~ {row.verificationCounts.partially_verified}
                            </span>
                          ) : null}
                          {row.verificationCounts.contradicted > 0 ? (
                            <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-300">
                              ! {row.verificationCounts.contradicted}
                            </span>
                          ) : null}
                          {row.verificationCounts.not_found > 0 ? (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                              404: {row.verificationCounts.not_found}
                            </span>
                          ) : null}
                          {row.verificationCounts.unavailable > 0 ? (
                            <span className="rounded bg-purple-500/15 px-1.5 py-0.5 text-purple-300">
                              unavail: {row.verificationCounts.unavailable}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-300">
                        {DECISION_LABELS[row.recruiterDecision] || row.recruiterDecision}
                      </td>
                      <td className="py-3 text-right">
                        <Link
                          to={`/applications/${row.applicationId}`}
                          className="rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1 text-xs font-medium text-indigo-300 hover:bg-indigo-500/20"
                        >
                          Inspect
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
