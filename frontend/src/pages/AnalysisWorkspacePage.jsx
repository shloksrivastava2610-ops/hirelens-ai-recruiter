import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Bot, ChevronDown, ChevronUp, LayoutGrid, Users, X } from 'lucide-react';
import AnalystPanel from '../components/analyst/AnalystPanel.jsx';
import { ASSESSMENT_STYLES, CHART_COLORS } from '../constants/verification.js';
import {
  compareAnalysisCandidatesApi,
  fetchAnalysisResultsApi,
  fetchAnalysisStatusApi,
  retryAnalysisApi,
} from '../services/api-client.js';

const INITIAL_CANDIDATES_SHOWN = 6;
const CANDIDATES_STEP = 12;

const STAGES = [
  { key: 'analyzing_jd', label: 'Analysing requirements' },
  { key: 'extracting_resumes', label: 'Extracting resumes' },
  { key: 'investigating_projects', label: 'Investigating projects' },
  { key: 'checking_github', label: 'Checking GitHub evidence' },
  { key: 'verifying_claims', label: 'Verifying claims' },
  { key: 'calculating_scores', label: 'Calculating scores' },
  { key: 'generating_reports', label: 'Generating reports' },
];

const VERIFICATION_COLORS = {
  verified: CHART_COLORS.success,
  partially_verified: CHART_COLORS.primary,
  self_reported: CHART_COLORS.muted,
  not_found: CHART_COLORS.warning,
  contradicted: CHART_COLORS.error,
  unavailable: CHART_COLORS.slate,
};

const RELEVANCE_COLORS = {
  high: CHART_COLORS.success,
  medium: CHART_COLORS.primary,
  low: CHART_COLORS.warning,
  none: CHART_COLORS.slate,
};

function KpiCard({ label, value, accent = 'text-[#173B72]', active = false, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`${onClick ? 'hl-card-interactive cursor-pointer text-left' : 'hl-card'} rounded-xl p-4 ${
        active ? 'border-[#2563EB] bg-[#EAF2FF]/60 ring-1 ring-[#2563EB]/30' : ''
      }`}
    >
      <p className="text-[11px] font-medium tracking-wider text-[#64748B] uppercase">{label}</p>
      <p className={`mt-1.5 text-2xl font-bold ${accent}`}>{value}</p>
    </Tag>
  );
}

export default function AnalysisWorkspacePage() {
  const { analysisId } = useParams();
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'analytics' | 'candidates'
  const [visibleCount, setVisibleCount] = useState(INITIAL_CANDIDATES_SHOWN);

  const [analysis, setAnalysis] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [statusData, setStatusData] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [geminiConfigured, setGeminiConfigured] = useState(true);
  const [disclaimer, setDisclaimer] = useState('');
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  // Filters & sorting
  const [search, setSearch] = useState('');
  const [assessmentFilter, setAssessmentFilter] = useState('');
  const [scoreRangeFilter, setScoreRangeFilter] = useState(null);
  const [verificationFilter, setVerificationFilter] = useState('');
  const [sortBy, setSortBy] = useState('score_desc');

  // Comparison
  const [selectedIds, setSelectedIds] = useState([]);
  const [comparison, setComparison] = useState(null);
  const [comparing, setComparing] = useState(false);

  // Collapsible desktop right panel + mobile slide-over
  const [desktopAnalystOpen, setDesktopAnalystOpen] = useState(true);
  const [mobileAnalystOpen, setMobileAnalystOpen] = useState(false);

  const loadResults = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) setRefreshing(true);
      try {
        const res = await fetchAnalysisResultsApi(analysisId, {
          search: search || undefined,
          finalAssessment: assessmentFilter || undefined,
          verificationStatus: verificationFilter || undefined,
          minScore: scoreRangeFilter?.min,
          maxScore: scoreRangeFilter?.max,
          sortBy,
        });
        if (res.ok && res.payload?.success) {
          setAnalysis(res.payload.data.analysis);
          setAnalytics(res.payload.data.analytics);
          setCandidates(res.payload.data.candidates || []);
          setGeminiConfigured(res.payload.meta?.geminiConfigured !== false);
          if (res.payload.meta?.disclaimer) setDisclaimer(res.payload.meta.disclaimer);
        } else {
          setError(res.payload?.error?.message || 'Unable to load analysis.');
        }
      } finally {
        if (silent) setRefreshing(false);
      }
    },
    [analysisId, search, assessmentFilter, verificationFilter, scoreRangeFilter, sortBy]
  );

  const loadStatus = useCallback(async () => {
    const res = await fetchAnalysisStatusApi(analysisId);
    if (res.ok && res.payload?.success) {
      setStatusData(res.payload.data);
      return res.payload.data;
    }
    return null;
  }, [analysisId]);

  // Initial mount only when analysisId changes — prevents full-page flicker & scroll jumps on filter clicks!
  useEffect(() => {
    let active = true;
    setInitialLoading(true);
    setError(null);
    setVisibleCount(INITIAL_CANDIDATES_SHOWN);
    Promise.all([loadResults({ silent: false }), loadStatus()]).finally(() => {
      if (active) setInitialLoading(false);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysisId]);

  // Refresh results in-place when filters/sorting change (no unmount, no scroll jump)
  useEffect(() => {
    if (initialLoading) return;
    setVisibleCount(INITIAL_CANDIDATES_SHOWN);
    loadResults({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, assessmentFilter, verificationFilter, scoreRangeFilter, sortBy]);

  const currentStatus = statusData?.status || analysis?.status;
  const isRunning = ['queued', 'processing'].includes(currentStatus);

  useEffect(() => {
    if (!isRunning) return;
    const timer = setInterval(async () => {
      const next = await loadStatus();
      if (next && !['queued', 'processing'].includes(next.status)) {
        await loadResults({ silent: true });
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [isRunning, loadStatus, loadResults]);

  const toggleSelect = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const clearAllFilters = () => {
    setSearch('');
    setAssessmentFilter('');
    setScoreRangeFilter(null);
    setVerificationFilter('');
  };

  const handleCompare = async () => {
    if (selectedIds.length < 2) return;
    setComparing(true);
    setError(null);
    try {
      const res = await compareAnalysisCandidatesApi(analysisId, selectedIds);
      if (res.ok && res.payload?.success) {
        setComparison(res.payload.data);
      } else {
        setError(res.payload?.error?.message || 'Comparison failed.');
      }
    } finally {
      setComparing(false);
    }
  };

  const handleRetryFailed = async () => {
    const res = await retryAnalysisApi(analysisId);
    if (res.ok) await loadStatus();
    else setError(res.payload?.error?.message || 'Retry failed.');
  };

  if (initialLoading) {
    return (
      <div className="space-y-4 py-8">
        <div className="h-8 w-64 animate-pulse rounded-lg bg-slate-200" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-20 animate-pulse rounded-xl bg-white border border-[#E2E8F0]" />
          ))}
        </div>
      </div>
    );
  }

  if (error && !analysis) {
    return (
      <div className="hl-card rounded-2xl p-6 text-sm text-[#DC4C4C]">
        <p>{error}</p>
        <Link to="/" className="mt-3 inline-block font-medium text-[#2563EB] hover:underline">
          ← Back to Verify Resumes
        </Link>
      </div>
    );
  }

  const kpis = analytics?.kpis || {
    totalResumes: 0,
    analyzedCount: 0,
    failedOrUnsupportedCount: 0,
    averageScore: 0,
    strongMatches: 0,
    needsReviewCount: 0,
    verifiedClaims: 0,
    unsupportedClaims: 0,
  };
  const title = analysis?.title || analysis?.extractedRequirements?.roleTitle || 'Candidate Analysis';
  const failedCount = (statusData?.candidates || []).filter((c) => c.processingStatus === 'failed').length;
  const shownCandidates = candidates.slice(0, visibleCount);
  const remainingCount = Math.max(0, candidates.length - shownCandidates.length);
  const hasFilters = Boolean(search || assessmentFilter || scoreRangeFilter || verificationFilter);

  const renderCandidateTable = () => (
    <section className="hl-card hl-fade-in rounded-2xl p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold text-[#173B72]">
            Candidates ({candidates.length})
          </h2>
          {refreshing ? (
            <span className="rounded-full bg-[#EAF2FF] px-2 py-0.5 text-[10px] font-medium text-[#2563EB]">
              Updating...
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.length >= 2 ? (
            <button
              type="button"
              onClick={handleCompare}
              disabled={comparing}
              className="hl-btn-primary rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              {comparing ? 'Comparing...' : `Compare (${selectedIds.length})`}
            </button>
          ) : null}
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search candidates..."
            aria-label="Search candidates"
            className="w-44 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs text-[#172B4D] placeholder-[#94A3B8] focus:border-[#2563EB] focus:outline-none"
          />
          <select
            aria-label="Filter assessment"
            value={assessmentFilter}
            onChange={(e) => setAssessmentFilter(e.target.value)}
            className="rounded-lg border border-[#E2E8F0] bg-white px-2 py-1.5 text-xs text-[#172B4D]"
          >
            <option value="">All assessments</option>
            <option value="Strong match">Strong match</option>
            <option value="Potential match">Potential match</option>
            <option value="Needs further review">Needs further review</option>
            <option value="Weak match">Weak match</option>
          </select>
          <select
            aria-label="Sort candidates"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="rounded-lg border border-[#E2E8F0] bg-white px-2 py-1.5 text-xs text-[#172B4D]"
          >
            <option value="score_desc">Highest compatibility</option>
            <option value="score_asc">Lowest compatibility</option>
            <option value="verified_desc">Most verified claims</option>
            <option value="experience_desc">Most experience</option>
          </select>
        </div>
      </div>

      {hasFilters ? (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
          {scoreRangeFilter ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#EAF2FF] px-2.5 py-1 text-[#2563EB]">
              Score: {scoreRangeFilter.label}
              <button type="button" onClick={() => setScoreRangeFilter(null)}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ) : null}
          {verificationFilter ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#EAF2FF] px-2.5 py-1 text-[#2563EB]">
              Verification: {verificationFilter}
              <button type="button" onClick={() => setVerificationFilter('')}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ) : null}
          {assessmentFilter ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#EAF2FF] px-2.5 py-1 text-[#2563EB]">
              {assessmentFilter}
              <button type="button" onClick={() => setAssessmentFilter('')}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ) : null}
          <button
            type="button"
            onClick={clearAllFilters}
            className="text-[11px] font-medium text-[#64748B] hover:text-[#172B4D] hover:underline"
          >
            Clear all
          </button>
        </div>
      ) : null}

      {candidates.length === 0 ? (
        <p className="py-10 text-center text-sm text-[#64748B]">
          No candidates match the active filters.
        </p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E2E8F0] text-[#64748B] uppercase">
                <tr>
                  <th className="w-8 py-2.5 pr-2">Cmp</th>
                  <th className="py-2.5 pr-3">Rank</th>
                  <th className="py-2.5 pr-3">Candidate</th>
                  <th className="py-2.5 pr-3">Score</th>
                  <th className="py-2.5 pr-3">Skills</th>
                  <th className="py-2.5 pr-3">Projects</th>
                  <th className="py-2.5 pr-3">Verification</th>
                  <th className="py-2.5 pr-3">Assessment</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {shownCandidates.map((c, idx) => (
                  <tr key={c.candidateId} className="transition hover:bg-[#F7FAFF]">
                    <td className="py-3 pr-2">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(c.candidateId)}
                        onChange={() => toggleSelect(c.candidateId)}
                        aria-label={`Select ${c.name} to compare`}
                        className="rounded border-slate-300 text-[#2563EB]"
                      />
                    </td>
                    <td className="py-3 pr-3 font-semibold text-[#64748B]">#{idx + 1}</td>
                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EAF2FF] text-[11px] font-bold text-[#2563EB] ring-1 ring-[#DCE8FF]">
                          {(c.name || '?')
                            .split(/\s+/)
                            .map((p) => p[0])
                            .join('')
                            .slice(0, 2)
                            .toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#10243E]">{c.name}</p>
                          <p className="max-w-[170px] truncate text-[11px] text-[#64748B]">
                            {c.filename}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pr-3 font-bold text-[#2563EB]">
                      {c.overallScore !== null ? `${c.overallScore}/100` : '—'}
                    </td>
                    <td className="py-3 pr-3 text-[#172B4D]">{c.matchedSkills.length} matched</td>
                    <td className="py-3 pr-3 text-[#172B4D]">{c.projectCount}</td>
                    <td className="py-3 pr-3">
                      <div className="flex flex-wrap gap-1">
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                          ✓ {c.verificationCounts.verified}
                        </span>
                        <span className="rounded bg-[#EAF2FF] px-1.5 py-0.5 text-[10px] font-medium text-[#2563EB]">
                          ~ {c.verificationCounts.partially_verified}
                        </span>
                        {c.verificationCounts.contradicted > 0 ? (
                          <span className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-medium text-[#DC4C4C]">
                            ! {c.verificationCounts.contradicted}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      {c.finalAssessment ? (
                        <span
                          className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ${
                            ASSESSMENT_STYLES[c.finalAssessment] ||
                            'bg-slate-100 text-slate-700 ring-slate-200'
                          }`}
                        >
                          {c.finalAssessment}
                        </span>
                      ) : (
                        <span className="text-[#94A3B8]">{c.processingStatus}</span>
                      )}
                    </td>
                    <td className="py-3 text-right">
                      <Link
                        to={`/analyses/${analysisId}/candidates/${c.candidateId}`}
                        className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#2563EB] transition hover:bg-[#EAF2FF]"
                      >
                        Report
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Wrapped list expand/collapse button */}
          {candidates.length > INITIAL_CANDIDATES_SHOWN ? (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-3 border-t border-[#F1F5F9] pt-4">
              <span className="text-xs text-[#64748B]">
                Showing {shownCandidates.length} of {candidates.length} candidates
              </span>
              {remainingCount > 0 ? (
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + CANDIDATES_STEP)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#BFDBFE] bg-[#EAF2FF] px-4 py-1.5 text-xs font-semibold text-[#2563EB] transition hover:bg-[#DBEAFE]"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                  Show more ({remainingCount} remaining)
                </button>
              ) : null}
              {visibleCount > INITIAL_CANDIDATES_SHOWN ? (
                <button
                  type="button"
                  onClick={() => setVisibleCount(INITIAL_CANDIDATES_SHOWN)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-1.5 text-xs font-medium text-[#64748B] transition hover:bg-slate-50 hover:text-[#172B4D]"
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                  Show less
                </button>
              ) : null}
            </div>
          ) : null}
        </>
      )}

      {disclaimer ? <p className="mt-4 text-[11px] text-[#64748B]">{disclaimer}</p> : null}
    </section>
  );

  return (
    <div className="flex items-start gap-6">
      {/* Main Left Workspace (expands to full width when AI panel collapses) */}
      <div className="min-w-0 flex-1 space-y-5">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <Link to="/analyses" className="text-xs font-medium text-[#2563EB] hover:underline">
              ← Analysis History
            </Link>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#173B72]">{title}</h1>
            <p className="mt-1 text-xs text-[#64748B]">
              Status:{' '}
              <span className="font-semibold capitalize text-[#172B4D]">
                {(currentStatus || '').replace('_', ' ')}
              </span>{' '}
              · {kpis.totalResumes} resume(s)
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {failedCount > 0 && !isRunning ? (
              <button
                type="button"
                onClick={handleRetryFailed}
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100"
              >
                Retry Failed ({failedCount})
              </button>
            ) : null}
          </div>
        </header>

        {!geminiConfigured ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
            <strong>Gemini API not configured:</strong> Add <code>GEMINI_API_KEY</code> and{' '}
            <code>GEMINI_MODEL</code> to <code>backend/.env</code> for semantic claim verification
            and narrative AI answers.
          </div>
        ) : null}

        {/* Processing Status Banner */}
        {isRunning ? (
          <section className="hl-card hl-fade-in rounded-2xl p-5">
            <h2 className="text-sm font-semibold text-[#173B72]">Processing Pipeline (Live)</h2>
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              {STAGES.map((stage) => {
                const active = statusData?.currentStage === stage.key;
                return (
                  <span
                    key={stage.key}
                    className={`rounded-full px-2.5 py-1 ring-1 transition ${
                      active
                        ? 'bg-[#EAF2FF] font-semibold text-[#2563EB] ring-[#BFDBFE]'
                        : 'bg-slate-50 text-[#64748B] ring-[#E2E8F0]'
                    }`}
                  >
                    {stage.label}
                  </span>
                );
              })}
            </div>
            <p className="mt-3 text-xs text-[#64748B]">
              Processed: {statusData?.counts?.processed ?? 0} of {statusData?.counts?.total ?? 0}{' '}
              (succeeded: {statusData?.counts?.succeeded ?? 0}, failed:{' '}
              {statusData?.counts?.failed ?? 0})
            </p>
          </section>
        ) : null}

        {/* Interactive KPI Cards */}
        <section aria-label="Key recruitment metrics" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <KpiCard
            label="Total Resumes"
            value={kpis.totalResumes}
            active={!hasFilters}
            onClick={() => {
              clearAllFilters();
              setActiveTab('candidates');
            }}
          />
          <KpiCard label="Analysed" value={kpis.analyzedCount} accent="text-[#16A36A]" />
          <KpiCard
            label="Failed / Unsupp."
            value={kpis.failedOrUnsupportedCount}
            accent={kpis.failedOrUnsupportedCount > 0 ? 'text-[#DC4C4C]' : 'text-[#64748B]'}
          />
          <KpiCard label="Avg Compatibility" value={`${kpis.averageScore}/100`} accent="text-[#2563EB]" />
          <KpiCard
            label="Strong Matches"
            value={kpis.strongMatches}
            accent="text-[#16A36A]"
            active={assessmentFilter === 'Strong match'}
            onClick={() => {
              setAssessmentFilter(assessmentFilter === 'Strong match' ? '' : 'Strong match');
              setActiveTab('candidates');
            }}
          />
          <KpiCard
            label="Needs Review"
            value={kpis.needsReviewCount}
            accent="text-[#E9A23B]"
            active={assessmentFilter === 'Needs further review'}
            onClick={() => {
              setAssessmentFilter(
                assessmentFilter === 'Needs further review' ? '' : 'Needs further review'
              );
              setActiveTab('candidates');
            }}
          />
          <KpiCard
            label="Verified Claims"
            value={kpis.verifiedClaims}
            accent="text-[#16A36A]"
            active={verificationFilter === 'verified'}
            onClick={() => {
              setVerificationFilter(verificationFilter === 'verified' ? '' : 'verified');
              setActiveTab('candidates');
            }}
          />
          <KpiCard label="Unsupported Claims" value={kpis.unsupportedClaims} accent="text-[#64748B]" />
        </section>

        {/* Dynamic Workspace View Switcher (prevents endless scrolling!) */}
        <div
          role="tablist"
          aria-label="Analysis views"
          className="flex flex-wrap gap-1.5 rounded-xl border border-[#E2E8F0] bg-white p-1.5 shadow-xs"
        >
          {[
            { id: 'overview', label: 'Overview', icon: LayoutGrid },
            { id: 'analytics', label: 'Analytics Charts', icon: BarChart3 },
            { id: 'candidates', label: `Candidates (${candidates.length})`, icon: Users },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              role="tab"
              type="button"
              aria-selected={activeTab === id}
              onClick={() => setActiveTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                activeTab === id
                  ? 'bg-[#2563EB] text-white shadow-xs'
                  : 'text-[#64748B] hover:bg-[#EAF2FF] hover:text-[#2563EB]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* Comparison Card (shown whenever user triggers Compare) */}
        {comparison ? (
          <section className="hl-card hl-fade-in rounded-2xl p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#173B72]">Candidate Comparison</h2>
              <button
                type="button"
                onClick={() => setComparison(null)}
                className="text-xs text-[#64748B] hover:text-[#172B4D]"
              >
                Close
              </button>
            </div>
            <p className="mb-4 rounded-lg bg-[#EAF2FF] px-3.5 py-2.5 text-xs text-[#173B72]">
              {comparison.summary}
            </p>
            <div className="mb-4 h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={comparison.candidates}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#172B4D' }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip contentStyle={{ borderRadius: '8px', fontSize: '12px' }} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="overallScore" name="Overall" fill={CHART_COLORS.dark} />
                  <Bar dataKey="technicalSkillsScore" name="Skills" fill={CHART_COLORS.primary} />
                  <Bar dataKey="projectScore" name="Projects" fill={CHART_COLORS.success} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
        ) : null}

        {/* Tab 1: Compact Overview (2 top charts + wrapped candidate table) */}
        {activeTab === 'overview' ? (
          <div className="space-y-5 hl-fade-in">
            {analytics && kpis.totalResumes > 0 ? (
              <section className="grid gap-4 md:grid-cols-2">
                <div className="hl-card rounded-2xl p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[#173B72]">
                      Compatibility Distribution
                    </h2>
                    <span className="text-[10px] text-[#94A3B8]">Click bar to filter</span>
                  </div>
                  <div className="h-48">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.compatibilityDistribution}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                        <Tooltip contentStyle={{ borderRadius: '8px', borderColor: '#E2E8F0', fontSize: '12px' }} />
                        <Bar
                          dataKey="count"
                          fill={CHART_COLORS.primary}
                          barSize={18}
                          radius={[8, 8, 8, 8]}
                          cursor="pointer"
                          onClick={(entry) => {
                            if (entry?.min !== undefined && entry?.max !== undefined) {
                              setScoreRangeFilter({ min: entry.min, max: entry.max, label: entry.label });
                            }
                          }}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="hl-card rounded-2xl p-4">
                  <h2 className="mb-2 text-sm font-semibold text-[#173B72]">
                    Verification Status Distribution
                  </h2>
                  {analytics.verificationDistribution.length === 0 ? (
                    <p className="py-16 text-center text-xs text-[#64748B]">
                      No claims evaluated yet.
                    </p>
                  ) : (
                    <div className="flex h-48 items-center gap-3">
                      <div className="h-full w-1/2">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={analytics.verificationDistribution}
                              dataKey="value"
                              nameKey="name"
                              innerRadius={38}
                              outerRadius={66}
                              paddingAngle={2}
                            >
                              {analytics.verificationDistribution.map((item) => (
                                <Cell
                                  key={item.key}
                                  fill={VERIFICATION_COLORS[item.key] || CHART_COLORS.muted}
                                />
                              ))}
                            </Pie>
                            <Tooltip contentStyle={{ borderRadius: '8px', fontSize: '12px' }} />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                      <ul className="space-y-1.5 text-xs text-[#172B4D]">
                        {analytics.verificationDistribution.map((item) => (
                          <li key={item.key} className="flex items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: VERIFICATION_COLORS[item.key] || CHART_COLORS.muted }}
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setVerificationFilter(item.key === verificationFilter ? '' : item.key)
                              }
                              className="hover:text-[#2563EB] hover:underline"
                            >
                              {item.name}: <strong>{item.value}</strong>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </section>
            ) : null}

            {renderCandidateTable()}
          </div>
        ) : null}

        {/* Tab 2: Full Analytics Charts */}
        {activeTab === 'analytics' ? (
          analytics && kpis.totalResumes > 0 ? (
            <section className="grid gap-4 md:grid-cols-2 hl-fade-in">
              <div className="hl-card rounded-2xl p-4">
                <h2 className="mb-2 text-sm font-semibold text-[#173B72]">Compatibility Distribution</h2>
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.compatibilityDistribution}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                      <Tooltip contentStyle={{ borderRadius: '8px', fontSize: '12px' }} />
                      <Bar dataKey="count" fill={CHART_COLORS.primary} barSize={18} radius={[8, 8, 8, 8]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="hl-card rounded-2xl p-4">
                <h2 className="mb-2 text-sm font-semibold text-[#173B72]">Candidate Ranking</h2>
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.rankingChart.slice(0, 8)} layout="vertical" margin={{ left: 10, right: 16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                      <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 10, fill: '#64748B' }} />
                      <YAxis type="category" dataKey="name" width={95} tick={{ fontSize: 10, fill: '#172B4D' }} />
                      <Tooltip contentStyle={{ borderRadius: '8px', fontSize: '12px' }} />
                      <Bar dataKey="score" fill={CHART_COLORS.dark} radius={[0, 6, 6, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="hl-card rounded-2xl p-4">
                <h2 className="mb-2 text-sm font-semibold text-[#173B72]">Required vs Preferred Skill Coverage</h2>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.skillsCoverage.slice(0, 8)} margin={{ bottom: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="skill" tick={{ fontSize: 10, fill: '#64748B' }} angle={-20} textAnchor="end" interval={0} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748B' }} />
                      <Tooltip contentStyle={{ borderRadius: '8px', fontSize: '12px' }} />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="matched" name="Matched" stackId="a" fill={CHART_COLORS.primary} />
                      <Bar dataKey="missing" name="Missing" stackId="a" fill="#E2E8F0" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="hl-card rounded-2xl p-4">
                <h2 className="mb-2 text-sm font-semibold text-[#173B72]">Experience Distribution</h2>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.experienceDistribution}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                      <Tooltip contentStyle={{ borderRadius: '8px', fontSize: '12px' }} />
                      <Bar dataKey="count" fill={CHART_COLORS.success} barSize={18} radius={[8, 8, 8, 8]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="hl-card rounded-2xl p-4 md:col-span-2">
                <h2 className="mb-2 text-sm font-semibold text-[#173B72]">Project Relevance</h2>
                {analytics.projectRelevanceDistribution.length === 0 ? (
                  <p className="py-12 text-center text-xs text-[#64748B]">No projects analyzed yet.</p>
                ) : (
                  <div className="flex h-48 items-center justify-center gap-6">
                    <div className="h-full w-56">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={analytics.projectRelevanceDistribution} dataKey="value" nameKey="name" innerRadius={38} outerRadius={68}>
                            {analytics.projectRelevanceDistribution.map((entry) => (
                              <Cell key={entry.key} fill={RELEVANCE_COLORS[entry.key] || CHART_COLORS.slate} />
                            ))}
                          </Pie>
                          <Tooltip contentStyle={{ borderRadius: '8px', fontSize: '12px' }} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <ul className="space-y-1.5 text-xs text-[#172B4D]">
                      {analytics.projectRelevanceDistribution.map((entry) => (
                        <li key={entry.key} className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: RELEVANCE_COLORS[entry.key] || CHART_COLORS.slate }} />
                          {entry.name}: <strong>{entry.value}</strong>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </section>
          ) : (
            <p className="hl-card rounded-2xl p-10 text-center text-sm text-[#64748B]">
              No analytics data yet.
            </p>
          )
        ) : null}

        {/* Tab 3: Full Candidates Table */}
        {activeTab === 'candidates' ? renderCandidateTable() : null}
      </div>

      {/* Persistent Fixed-Width Right AI Recruitment Analyst Panel (Desktop) */}
      {desktopAnalystOpen ? (
        <div className="hidden w-[390px] shrink-0 xl:block 2xl:w-[420px]">
          <div className="sticky top-20">
            <AnalystPanel
              analysisId={analysisId}
              analysisTitle={title}
              onCollapse={() => setDesktopAnalystOpen(false)}
            />
          </div>
        </div>
      ) : null}

      {/* Floating Reopen Button (Desktop when collapsed) */}
      {!desktopAnalystOpen ? (
        <button
          type="button"
          onClick={() => setDesktopAnalystOpen(true)}
          aria-label="Open AI Recruitment Analyst"
          className="fixed right-6 bottom-6 z-40 hidden items-center gap-2 rounded-full bg-[#2563EB] px-4 py-3 text-sm font-semibold text-white shadow-lg transition hover:bg-[#1D4ED8] xl:inline-flex"
        >
          <Bot className="h-4 w-4" />
          AI Recruitment Analyst
        </button>
      ) : null}

      {/* Floating Button (Mobile / Tablet) */}
      <button
        type="button"
        onClick={() => setMobileAnalystOpen(true)}
        aria-label="Open AI Recruitment Analyst"
        className="fixed right-5 bottom-5 z-40 inline-flex items-center gap-2 rounded-full bg-[#2563EB] px-4 py-3 text-sm font-semibold text-white shadow-lg transition hover:bg-[#1D4ED8] xl:hidden"
      >
        <Bot className="h-4 w-4" />
        AI Analyst
      </button>

      {/* Mobile AI Recruitment Analyst Slide-over */}
      {mobileAnalystOpen ? (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#172B4D]/40 xl:hidden">
          <div className="relative h-full w-full max-w-md bg-white p-3 shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileAnalystOpen(false)}
              aria-label="Close AI Analyst"
              className="absolute top-5 right-5 z-10 rounded-lg border border-[#E2E8F0] bg-white p-1.5 text-[#172B4D]"
            >
              <X className="h-4 w-4" />
            </button>
            <AnalystPanel analysisId={analysisId} analysisTitle={title} fullHeight />
          </div>
        </div>
      ) : null}
    </div>
  );
}
