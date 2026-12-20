import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fetchAnalysisCandidateApi } from '../services/api-client.js';
import {
  ASSESSMENT_STYLES,
  CHART_COLORS,
  VERIFICATION_STATE_STYLES,
} from '../constants/verification.js';

export default function AnalysisCandidateReportPage() {
  const { analysisId, candidateId } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showAllClaims, setShowAllClaims] = useState(false);
  const [showAllEvidence, setShowAllEvidence] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchAnalysisCandidateApi(analysisId, candidateId);
        if (!active) return;
        if (res.ok && res.payload?.success) {
          setData(res.payload.data);
        } else {
          setError(res.payload?.error?.message || 'Candidate report not found.');
        }
      } catch {
        if (active) setError('Unable to reach backend server.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [analysisId, candidateId]);

  if (loading) {
    return <p className="py-12 text-center text-sm text-[#64748B]">Loading candidate report...</p>;
  }
  if (error || !data) {
    return (
      <div className="hl-card rounded-2xl p-6 text-sm text-[#DC4C4C]">
        <p>{error || 'Candidate not found.'}</p>
        <Link to={`/analyses/${analysisId}`} className="mt-3 inline-block text-[#2563EB] hover:underline">
          ← Back to Analysis
        </Link>
      </div>
    );
  }

  const { analysis, candidate, evidence = [], disclaimer } = data;
  const evidenceById = new Map(evidence.map((e) => [String(e._id), e]));
  const score = candidate.score || {};
  const report = candidate.report || {};

  return (
    <div className="space-y-6">
      <header className="hl-card flex flex-wrap items-start justify-between gap-4 rounded-2xl p-6">
        <div>
          <Link to={`/analyses/${analysisId}`} className="text-xs font-medium text-[#2563EB] hover:underline">
            ← Back to {analysis.title || 'Analysis Dashboard'}
          </Link>
          <h1 className="mt-1.5 text-2xl font-bold text-[#173B72]">
            {candidate.profile?.name || candidate.originalFilename}
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            {candidate.profile?.email || 'No email extracted'} · {candidate.originalFilename}
            {candidate.pageCount ? ` (${candidate.pageCount} pg)` : ''}
          </p>
        </div>

        <div className="text-right">
          <p className="text-3xl font-bold text-[#2563EB]">
            {score.overallScore !== null && score.overallScore !== undefined ? score.overallScore : '—'}
            <span className="text-sm font-normal text-[#94A3B8]">/100</span>
          </p>
          {report.finalAssessment ? (
            <span
              className={`mt-1 inline-flex rounded-full px-3 py-0.5 text-xs font-medium ring-1 ${
                ASSESSMENT_STYLES[report.finalAssessment] ||
                'bg-slate-100 text-slate-700 ring-slate-200'
              }`}
            >
              {report.finalAssessment}
            </span>
          ) : null}
        </div>
      </header>

      {/* A. Overview */}
      <section className="hl-card rounded-2xl p-5">
        <h2 className="text-sm font-semibold text-[#173B72] uppercase">A. Overview</h2>
        <p className="mt-2 text-sm text-[#172B4D]">{report.overview}</p>
      </section>

      {/* B & C: Education/Experience & Technical Skills */}
      <section className="grid gap-4 md:grid-cols-2">
        <div className="hl-card rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-[#173B72] uppercase">
            B. Education &amp; Experience
          </h2>
          <p className="mt-2 text-xs text-[#64748B]">
            Total extracted experience:{' '}
            <strong className="text-[#172B4D]">
              {candidate.profile?.totalYearsExperience !== null &&
              candidate.profile?.totalYearsExperience !== undefined
                ? `${candidate.profile.totalYearsExperience} year(s)`
                : 'Not stated'}
            </strong>
          </p>
          {(candidate.profile?.education || []).length > 0 ? (
            <ul className="mt-3 space-y-1.5 text-xs text-[#172B4D]">
              {candidate.profile.education.map((edu, i) => (
                <li key={i}>
                  <strong>{edu.degree}</strong> {edu.institution ? `— ${edu.institution}` : ''}{' '}
                  {edu.year ? `(${edu.year})` : ''}
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div className="hl-card rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-[#173B72] uppercase">C. Technical Skills</h2>
          {(candidate.profile?.skills?.all || []).length === 0 ? (
            <p className="mt-2 text-xs text-[#64748B]">
              No categorized skills extracted yet (add GEMINI_API_KEY/GEMINI_MODEL for deep parsing).
            </p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {candidate.profile.skills.all.map((skill) => (
                <span
                  key={skill}
                  className="rounded-md bg-[#EAF2FF] px-2.5 py-1 text-xs font-medium text-[#173B72]"
                >
                  {skill}
                </span>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* D. Projects & Investigation */}
      <section className="hl-card rounded-2xl p-5">
        <h2 className="mb-3 text-sm font-semibold text-[#173B72] uppercase">
          D. Projects &amp; Investigation ({(candidate.projects || []).length})
        </h2>
        {(candidate.projects || []).length === 0 ? (
          <p className="text-xs text-[#64748B]">
            No structured project entries extracted. Check Evidence References below for any
            retrieved GitHub repositories.
          </p>
        ) : (
          <div className="space-y-3">
            {candidate.projects.map((p, i) => (
              <div key={i} className="rounded-xl border border-[#E2E8F0] bg-[#F7FAFF] p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#172B4D]">{p.name}</h3>
                  <span className="rounded-full bg-[#EAF2FF] px-2.5 py-0.5 font-medium text-[#2563EB]">
                    Relevance: {p.jdRelevance}
                  </span>
                </div>
                {p.description ? <p className="mt-1.5 text-[#172B4D]">{p.description}</p> : null}
                {p.statedContribution ? (
                  <p className="mt-1 text-[#64748B]">
                    <strong>Stated contribution:</strong> {p.statedContribution}
                  </p>
                ) : null}
                {p.repositorySupport ? (
                  <p className="mt-1 text-[#16A36A]">
                    <strong>Repository evidence:</strong> {p.repositorySupport}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* E. Compatibility Score Breakdown */}
      <section className="hl-card rounded-2xl p-5">
        <h2 className="mb-3 text-sm font-semibold text-[#173B72] uppercase">
          E. Compatibility Score Breakdown ({score.scoringConfigVersion})
        </h2>
        {(score.criteria || []).length > 0 ? (
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="h-56 lg:col-span-5">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={score.criteria} layout="vertical" margin={{ left: 20, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 10, fill: '#64748B' }} />
                  <YAxis type="category" dataKey="label" width={115} tick={{ fontSize: 10, fill: '#172B4D' }} />
                  <Tooltip contentStyle={{ borderRadius: '8px', fontSize: '12px' }} />
                  <Bar dataKey="rawScore" fill={CHART_COLORS.primary} radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="overflow-x-auto lg:col-span-7">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E2E8F0] text-[#64748B]">
                  <tr>
                    <th className="py-2 pr-3">Criterion</th>
                    <th className="py-2 pr-3">Weight</th>
                    <th className="py-2 pr-3">Raw</th>
                    <th className="py-2 pr-3">Weighted</th>
                    <th className="py-2">Explanation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {score.criteria.map((c) => (
                    <tr key={c.key}>
                      <td className="py-2 pr-3 font-medium text-[#172B4D]">{c.label}</td>
                      <td className="py-2 pr-3 text-[#64748B]">{c.weight}%</td>
                      <td className="py-2 pr-3">{c.rawScore}</td>
                      <td className="py-2 pr-3 font-semibold text-[#2563EB]">{c.weightedScore}</td>
                      <td className="py-2 text-[#64748B]">{c.explanation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </section>

      {/* F & G: Must-Have & Preferred */}
      <section className="grid gap-4 md:grid-cols-2">
        <div className="hl-card rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-[#173B72] uppercase">
            F. Must-Have Requirement Assessment
          </h2>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            {(score.mandatoryResults || []).map((m) => (
              <span
                key={m.requirement}
                className={`rounded-md px-2.5 py-1 ring-1 ${
                  m.status === 'verified'
                    ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                    : m.status === 'self_reported'
                      ? 'bg-[#EAF2FF] text-[#173B72] ring-[#BFDBFE]'
                      : 'bg-red-50 text-[#DC4C4C] ring-red-200'
                }`}
              >
                {m.requirement}: {m.status}
              </span>
            ))}
            {!(score.mandatoryResults || []).length ? (
              <p className="text-xs text-[#64748B]">No mandatory skills specified.</p>
            ) : null}
          </div>
        </div>
        <div className="hl-card rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-[#173B72] uppercase">
            G. Preferred Skills &amp; Matched
          </h2>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            {(score.matchedSkills || []).map((s) => (
              <span key={s} className="rounded-md bg-emerald-50 px-2.5 py-1 text-emerald-700 ring-1 ring-emerald-200">
                ✓ {s}
              </span>
            ))}
            {(score.partiallyMatchedSkills || []).map((s) => (
              <span key={s} className="rounded-md bg-slate-100 px-2.5 py-1 text-slate-700 ring-1 ring-slate-200">
                SR {s}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* H. Claim Verification Table */}
      <section className="hl-card rounded-2xl p-5">
        <h2 className="mb-3 text-sm font-semibold text-[#173B72] uppercase">
          H. Claim Verification Table ({(candidate.claims || []).length})
        </h2>
        {(candidate.claims || []).length === 0 ? (
          <p className="text-xs text-[#64748B]">No claims extracted.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E2E8F0] text-[#64748B]">
                <tr>
                  <th className="py-2 pr-4">Claim &amp; Source Excerpt</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Evidence</th>
                  <th className="py-2">Explanation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {(showAllClaims ? candidate.claims : candidate.claims.slice(0, 6)).map((claim) => {
                  const st =
                    VERIFICATION_STATE_STYLES[claim.verificationStatus] ||
                    VERIFICATION_STATE_STYLES.self_reported;
                  return (
                    <tr key={claim.claimKey} className="align-top">
                      <td className="py-3 pr-4">
                        <p className="font-medium text-[#172B4D]">{claim.text}</p>
                        <p className="mt-1 text-[#64748B]">
                          Excerpt{claim.resumePage ? ` (p.${claim.resumePage})` : ''}: “{claim.sourceExcerpt}”
                        </p>
                      </td>
                      <td className="py-3 pr-4">
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 font-medium ring-1 ${st.classes}`}>
                          {st.label}
                        </span>
                      </td>
                      <td className="py-3 pr-4 space-y-1">
                        {(claim.evidenceIds || []).map((id) => {
                          const ev = evidenceById.get(String(id));
                          return ev ? (
                            <a
                              key={String(id)}
                              href={ev.sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="block font-medium text-[#2563EB] underline"
                            >
                              {ev.sourceType} ({ev.fetchStatus})
                            </a>
                          ) : null;
                        })}
                        {claim.supportingExcerpt ? (
                          <p className="text-[11px] text-[#64748B]">“{claim.supportingExcerpt}”</p>
                        ) : null}
                      </td>
                      <td className="py-3 text-[#64748B]">
                        <p>{claim.reasoning}</p>
                        {claim.discrepancy ? (
                          <p className="mt-1 font-medium text-[#DC4C4C]">
                            Discrepancy: {claim.discrepancy}
                          </p>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {candidate.claims.length > 6 ? (
              <div className="mt-3 text-center">
                <button
                  type="button"
                  onClick={() => setShowAllClaims((v) => !v)}
                  className="rounded-lg border border-[#BFDBFE] bg-[#EAF2FF] px-3.5 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-[#DBEAFE]"
                >
                  {showAllClaims
                    ? 'Show fewer claims'
                    : `Show all ${candidate.claims.length} claims`}
                </button>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* I. Evidence References */}
      <section className="hl-card rounded-2xl p-5">
        <h2 className="mb-3 text-sm font-semibold text-[#173B72] uppercase">
          I. Evidence References ({evidence.length})
        </h2>
        {evidence.length === 0 ? (
          <p className="text-xs text-[#64748B]">No external sources retrieved for this candidate.</p>
        ) : (
          <div className="space-y-3">
            {(showAllEvidence ? evidence : evidence.slice(0, 4)).map((ev) => (
              <div key={ev._id} className="rounded-xl border border-[#E2E8F0] bg-[#F7FAFF] p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <a href={ev.sourceUrl} target="_blank" rel="noreferrer" className="font-medium text-[#2563EB] underline">
                    {ev.sourceUrl}
                  </a>
                  <span className="rounded bg-white px-2 py-0.5 text-[#64748B] ring-1 ring-[#E2E8F0]">
                    {ev.sourceType} · {ev.fetchStatus}
                    {ev.httpStatus ? ` (${ev.httpStatus})` : ''}
                  </span>
                </div>
                {ev.supportingExcerpt ? (
                  <pre className="mt-2 whitespace-pre-wrap font-sans text-[#172B4D]">
                    {ev.supportingExcerpt}
                  </pre>
                ) : null}
                {ev.errorMessage ? <p className="mt-1 text-amber-800">{ev.errorMessage}</p> : null}
                {ev.limitations?.length > 0 ? (
                  <p className="mt-1 text-[11px] text-[#64748B]">
                    Limitations: {ev.limitations.join(' · ')}
                  </p>
                ) : null}
              </div>
            ))}
            {evidence.length > 4 ? (
              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => setShowAllEvidence((v) => !v)}
                  className="rounded-lg border border-[#BFDBFE] bg-[#EAF2FF] px-3.5 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-[#DBEAFE]"
                >
                  {showAllEvidence
                    ? 'Show fewer evidence records'
                    : `Show all ${evidence.length} evidence records`}
                </button>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* J, K, L: Strengths, Skill Gaps, Missing Evidence */}
      <section className="grid gap-4 md:grid-cols-3">
        <div className="hl-card rounded-2xl p-5">
          <h2 className="text-xs font-semibold text-[#16A36A] uppercase">J. Strengths</h2>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-[#172B4D]">
            {(report.strengths || []).map((s, i) => <li key={i}>{s}</li>)}
            {!(report.strengths || []).length ? <li className="text-[#64748B]">None corroborated yet.</li> : null}
          </ul>
        </div>
        <div className="hl-card rounded-2xl p-5">
          <h2 className="text-xs font-semibold text-[#DC4C4C] uppercase">K. Skill Gaps</h2>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-[#172B4D]">
            {(score.missingRequirements || []).map((g, i) => <li key={i}>{g}</li>)}
            {!(score.missingRequirements || []).length ? <li className="text-[#64748B]">No missing required skills.</li> : null}
          </ul>
        </div>
        <div className="hl-card rounded-2xl p-5">
          <h2 className="text-xs font-semibold text-[#E9A23B] uppercase">L. Missing Evidence</h2>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-[#172B4D]">
            {(report.gaps || []).map((g, i) => <li key={i}>{g}</li>)}
            {!(report.gaps || []).length ? <li className="text-[#64748B]">None flagged.</li> : null}
          </ul>
        </div>
      </section>

      {/* M. Final Assessment */}
      <section className="hl-card rounded-2xl p-5">
        <h2 className="text-sm font-semibold text-[#173B72] uppercase">
          M. Final Assessment — <span className="text-[#2563EB]">{report.finalAssessment}</span>
        </h2>
        <p className="mt-2 text-sm text-[#172B4D]">{report.assessmentReasoning}</p>
        <p className="mt-2 text-xs text-[#64748B]">{report.uncertainty || disclaimer}</p>
      </section>
    </div>
  );
}
