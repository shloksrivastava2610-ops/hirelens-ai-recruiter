import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  addApplicationNoteApi,
  fetchApplicationDetailsApi,
  fetchScreeningRunApi,
  overrideEvaluationApi,
  reinvestigateApplicationApi,
  updateApplicationDecisionApi,
} from '../services/api-client.js';
import {
  DECISION_LABELS,
  ELIGIBILITY_STYLES,
  VERIFICATION_STATE_STYLES,
} from '../constants/verification.js';

export default function CandidateReportPage() {
  const { applicationId } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionMessage, setActionMessage] = useState(null);
  const [reinvestigatingRunId, setReinvestigatingRunId] = useState(null);

  const [noteText, setNoteText] = useState('');
  const [overrideScore, setOverrideScore] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [busy, setBusy] = useState(false);

  const loadDetails = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchApplicationDetailsApi(applicationId);
      if (res.ok && res.payload?.success) {
        setData(res.payload.data);
      } else {
        setError(res.payload?.error?.message || 'Unable to load candidate report.');
      }
    } catch {
      setError('Unable to reach backend server.');
    } finally {
      setLoading(false);
    }
  }, [applicationId]);

  useEffect(() => {
    loadDetails();
  }, [loadDetails]);

  useEffect(() => {
    if (!reinvestigatingRunId) return;
    const timer = setInterval(async () => {
      const res = await fetchScreeningRunApi(reinvestigatingRunId);
      if (res.ok && res.payload?.success && res.payload.data) {
        if (['completed', 'partial_failure', 'failed'].includes(res.payload.data.status)) {
          setReinvestigatingRunId(null);
          setActionMessage(`Re-investigation finished (${res.payload.data.status}).`);
          loadDetails();
        }
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [reinvestigatingRunId, loadDetails]);

  const handleReinvestigate = async () => {
    setBusy(true);
    setActionMessage(null);
    try {
      const res = await reinvestigateApplicationApi(applicationId);
      if (res.ok && res.payload?.data?.screeningRunId) {
        setReinvestigatingRunId(res.payload.data.screeningRunId);
        setActionMessage('Re-investigation running...');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDecision = async (decision) => {
    setBusy(true);
    setActionMessage(null);
    try {
      const res = await updateApplicationDecisionApi(applicationId, { decision });
      if (res.ok && res.payload?.success) {
        setActionMessage(`Decision updated to "${decision}".`);
        await loadDetails();
      } else {
        setActionMessage(res.payload?.error?.message || 'Could not update decision.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    setBusy(true);
    try {
      const res = await addApplicationNoteApi(applicationId, noteText.trim());
      if (res.ok && res.payload?.success) {
        setNoteText('');
        await loadDetails();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOverride = async (e) => {
    e.preventDefault();
    const numeric = Number(overrideScore);
    if (!Number.isFinite(numeric) || numeric < 0 || numeric > 100 || overrideReason.trim().length < 10) {
      setActionMessage('Enter a score 0–100 and a reason (at least 10 characters).');
      return;
    }
    setBusy(true);
    try {
      const res = await overrideEvaluationApi(applicationId, {
        overriddenScore: numeric,
        reason: overrideReason.trim(),
      });
      if (res.ok && res.payload?.success) {
        setOverrideScore('');
        setOverrideReason('');
        setActionMessage('Override saved (original deterministic score preserved).');
        await loadDetails();
      } else {
        setActionMessage(res.payload?.error?.message || 'Override failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <p className="py-12 text-center text-sm text-slate-400">Loading candidate report...</p>;
  }
  if (error || !data) {
    return (
      <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-200">
        <p>{error || 'Candidate application not found.'}</p>
        <Link to="/verify" className="mt-3 inline-block text-indigo-300 hover:underline">
          ← Back to Verification
        </Link>
      </div>
    );
  }

  const { application, evaluation, claims = [], evidence = [], disclaimer } = data;
  const candidate = application.candidateId || {};
  const resume = application.resumeId || {};
  const job = application.jobId || {};
  const evidenceById = new Map(evidence.map((e) => [String(e._id), e]));
  const eligStyle = evaluation?.eligibility ? ELIGIBILITY_STYLES[evaluation.eligibility] : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link to="/verify" className="text-xs font-medium text-indigo-400 hover:text-indigo-300">
            ← Back to Resume Verification
          </Link>
          <h1 className="mt-2 text-2xl font-bold text-white">
            {candidate.fullName || 'Unknown Candidate'}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {candidate.email || 'No email extracted'} · {job.title || 'Job'} · Resume:{' '}
            {resume.originalFilename || 'Unknown'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleReinvestigate}
          disabled={busy || Boolean(reinvestigatingRunId)}
          className="rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-4 py-2 text-xs font-medium text-indigo-200 hover:bg-indigo-500/20 disabled:opacity-50"
        >
          {reinvestigatingRunId ? 'Re-investigating...' : 'Re-investigate Evidence'}
        </button>
      </div>

      {actionMessage ? (
        <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs text-indigo-200">
          {actionMessage}
        </div>
      ) : null}

      {/* Summary Banner */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs text-slate-400">Deterministic Score</p>
          <p className="mt-1 text-3xl font-bold text-white">
            {evaluation ? evaluation.overallScore : '—'}
            <span className="text-sm font-normal text-slate-500">/100</span>
          </p>
          {evaluation?.override?.overriddenScore !== null &&
          evaluation?.override?.overriddenScore !== undefined ? (
            <p className="mt-1 text-xs text-amber-300">
              Override: {evaluation.override.overriddenScore}/100
            </p>
          ) : null}
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs text-slate-400">Eligibility Gate</p>
          <div className="mt-2">
            {eligStyle ? (
              <span
                className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${eligStyle.classes}`}
              >
                {eligStyle.label}
              </span>
            ) : (
              <span className="text-sm text-slate-500">Not evaluated</span>
            )}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs text-slate-400">Evidence Coverage</p>
          <p className="mt-1 text-2xl font-bold text-white">
            {evaluation ? `${Math.round(evaluation.evidenceCoverage * 100)}%` : '—'}
          </p>
          <p className="text-xs text-slate-400">Confidence: {evaluation?.confidence || 'low'}</p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs text-slate-400">Recruiter Decision</p>
          <p className="mt-1 text-lg font-semibold text-white">
            {DECISION_LABELS[application.recruiterDecision] || application.recruiterDecision}
          </p>
        </div>
      </section>

      {disclaimer ? (
        <p className="rounded-xl border border-slate-800 bg-slate-900/50 p-3 text-xs text-slate-400">
          {disclaimer}
        </p>
      ) : null}

      {/* Report & Uncertainty Flags */}
      {evaluation?.report ? (
        <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white">Investigation Report</h2>
            <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-400">
              {evaluation.report.generatedBy}
            </span>
          </div>
          <p className="text-sm text-slate-300">{evaluation.report.executiveSummary}</p>

          {evaluation.uncertaintyFlags?.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {evaluation.uncertaintyFlags.map((flag) => (
                <span
                  key={flag}
                  className="rounded-md bg-amber-500/10 px-2 py-0.5 text-xs text-amber-300 ring-1 ring-amber-500/20"
                >
                  {flag}
                </span>
              ))}
            </div>
          ) : null}

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="text-xs font-semibold text-emerald-300 uppercase">Strengths</h3>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-300">
                {(evaluation.report.verifiedStrengths || []).map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
                {!evaluation.report.verifiedStrengths?.length ? <li>None corroborated yet.</li> : null}
              </ul>
            </div>
            <div>
              <h3 className="text-xs font-semibold text-amber-300 uppercase">Gaps &amp; Unverified</h3>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-300">
                {(evaluation.report.concernsAndGaps || []).map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
                {!evaluation.report.concernsAndGaps?.length ? <li>None flagged.</li> : null}
              </ul>
            </div>
          </div>

          {evaluation.report.interviewQuestions?.length > 0 ? (
            <div className="border-t border-slate-800 pt-3">
              <h3 className="text-xs font-semibold text-indigo-300 uppercase">
                Suggested Interview Questions
              </h3>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-300">
                {evaluation.report.interviewQuestions.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Deterministic Score Breakdown */}
      {evaluation?.criteriaBreakdown?.length > 0 ? (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <h2 className="mb-3 text-base font-semibold text-white">
            Explainable Score Breakdown ({evaluation.scoringConfigVersion})
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400 uppercase">
                <tr>
                  <th className="py-2 pr-4">Criterion</th>
                  <th className="py-2 pr-4">Weight</th>
                  <th className="py-2 pr-4">Raw</th>
                  <th className="py-2 pr-4">Weighted</th>
                  <th className="py-2">Rationale / Missing Info</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {evaluation.criteriaBreakdown.map((c) => (
                  <tr key={c.key}>
                    <td className="py-2.5 pr-4 font-medium text-white">{c.label}</td>
                    <td className="py-2.5 pr-4 text-slate-300">{c.weight}%</td>
                    <td className="py-2.5 pr-4 text-slate-300">{c.rawScore}</td>
                    <td className="py-2.5 pr-4 font-semibold text-indigo-300">{c.weightedScore}</td>
                    <td className="py-2.5 text-slate-300">
                      <p>{c.rationale}</p>
                      {c.missingInfo?.length > 0 ? (
                        <p className="mt-0.5 text-amber-300/90">
                          Missing: {c.missingInfo.join(', ')}
                        </p>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* Claims & Verification Findings */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <h2 className="mb-3 text-base font-semibold text-white">
          Extracted Claims &amp; Verification ({claims.length})
        </h2>
        {claims.length === 0 ? (
          <p className="text-sm text-slate-400">No claims extracted yet.</p>
        ) : (
          <div className="space-y-3">
            {claims.map((claim) => {
              const style =
                VERIFICATION_STATE_STYLES[claim.verificationState] ||
                VERIFICATION_STATE_STYLES.self_reported;
              return (
                <div
                  key={claim._id}
                  className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-white">{claim.statement}</span>
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 font-medium ring-1 ${style.classes}`}
                    >
                      {style.label}
                    </span>
                  </div>
                  <p className="mt-1.5 text-slate-400">
                    Source excerpt{claim.sourcePage ? ` (p.${claim.sourcePage})` : ''}: “
                    {claim.sourceExcerpt}”
                  </p>
                  {claim.rationale ? (
                    <p className="mt-1 text-slate-300">{claim.rationale}</p>
                  ) : null}
                  {claim.discrepancy ? (
                    <p className="mt-1 text-rose-300">Discrepancy: {claim.discrepancy}</p>
                  ) : null}
                  {claim.evidenceIds?.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {claim.evidenceIds.map((evId) => {
                        const ev = evidenceById.get(String(evId));
                        return ev ? (
                          <a
                            key={String(evId)}
                            href={ev.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-indigo-300 underline hover:text-indigo-200"
                          >
                            {ev.sourceType} ({ev.fetchStatus})
                          </a>
                        ) : null;
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* External Evidence Records */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <h2 className="mb-3 text-base font-semibold text-white">
          Collected External Evidence ({evidence.length})
        </h2>
        {evidence.length === 0 ? (
          <p className="text-sm text-slate-400">
            No external URLs investigated (missing public links or screening not yet run).
          </p>
        ) : (
          <div className="space-y-3">
            {evidence.map((ev) => (
              <div
                key={ev._id}
                className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <a
                    href={ev.url}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-indigo-300 underline"
                  >
                    {ev.url}
                  </a>
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                    {ev.sourceType} · {ev.fetchStatus}
                    {ev.httpStatus ? ` (${ev.httpStatus})` : ''}
                  </span>
                </div>
                {ev.summary ? (
                  <pre className="mt-2 whitespace-pre-wrap font-sans text-slate-300">
                    {ev.summary}
                  </pre>
                ) : null}
                {ev.errorMessage ? (
                  <p className="mt-1.5 text-amber-300">{ev.errorMessage}</p>
                ) : null}
                {ev.limitations?.length > 0 ? (
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    Limitations: {ev.limitations.join(' · ')}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recruiter Decision, Notes & Override */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <h2 className="text-base font-semibold text-white">Recruiter Decision &amp; Notes</h2>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleDecision('approved')}
              className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              Approve
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleDecision('needs_review')}
              className="rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
            >
              Mark for Review
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleDecision('rejected')}
              className="rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
            >
              Reject
            </button>
          </div>

          <form onSubmit={handleAddNote} className="space-y-2">
            <textarea
              rows={2}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="Add recruiter review note..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500"
            />
            <button
              type="submit"
              disabled={busy || !noteText.trim()}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              Add Note
            </button>
          </form>

          {application.recruiterNotes?.length > 0 ? (
            <ul className="space-y-2 border-t border-slate-800 pt-3 text-xs">
              {application.recruiterNotes.map((n) => (
                <li key={n._id} className="rounded-lg bg-slate-950 p-2.5 text-slate-300">
                  <p>{n.text}</p>
                  <p className="mt-1 text-[10px] text-slate-500">
                    {n.authorId?.name || 'Recruiter'} · {new Date(n.createdAt).toLocaleString()}
                  </p>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <h2 className="text-base font-semibold text-white">Override Score (Preserves Original)</h2>
          <p className="mt-1 text-xs text-slate-400">
            Recruiter overrides are stored separately and recorded in the audit log.
          </p>
          <form onSubmit={handleOverride} className="mt-3 space-y-3">
            <input
              type="number"
              min="0"
              max="100"
              value={overrideScore}
              onChange={(e) => setOverrideScore(e.target.value)}
              placeholder="Override score (0–100)"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500"
            />
            <textarea
              rows={2}
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="Reason for override (min 10 characters)"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500"
            />
            <button
              type="submit"
              disabled={busy || !evaluation}
              className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
            >
              Save Override
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
