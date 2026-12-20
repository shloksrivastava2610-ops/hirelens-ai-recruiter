import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AnalystPanel from '../components/analyst/AnalystPanel.jsx';
import { fetchAnalysesApi } from '../services/api-client.js';

export default function AnalystPage() {
  const [analyses, setAnalyses] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchAnalysesApi({ limit: 30 })
      .then((res) => {
        if (res.ok && res.payload?.success) {
          const list = res.payload.data || [];
          setAnalyses(list);
          if (list.length > 0) setSelectedId(list[0]._id);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const selected = analyses.find((a) => a._id === selectedId);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#173B72]">
            AI Recruitment Analyst
          </h1>
          <p className="mt-0.5 text-sm text-[#64748B]">
            Query your analyses with grounded tables, charts, candidate cards, and evidence citations.
          </p>
        </div>

        {analyses.length > 0 ? (
          <select
            aria-label="Select analysis context"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm font-medium text-[#172B4D] shadow-xs focus:border-[#2563EB] focus:outline-none"
          >
            {analyses.map((a) => (
              <option key={a._id} value={a._id}>
                {a.title || a.extractedRequirements?.roleTitle || 'Untitled Analysis'} (
                {a.candidateCount ?? a.counts?.total ?? 0})
              </option>
            ))}
          </select>
        ) : null}
      </header>

      {loading ? (
        <p className="py-12 text-center text-sm text-[#64748B]">Loading analyses...</p>
      ) : analyses.length === 0 ? (
        <div className="hl-card rounded-2xl p-12 text-center">
          <h2 className="text-base font-semibold text-[#173B72]">No analysis available yet</h2>
          <p className="mt-1 text-sm text-[#64748B]">
            Run your first resume verification analysis to start chatting with the AI Analyst.
          </p>
          <Link
            to="/"
            className="hl-btn-primary mt-5 inline-block rounded-lg px-4 py-2 text-sm font-semibold"
          >
            Verify Resumes
          </Link>
        </div>
      ) : (
        <AnalystPanel
          analysisId={selectedId}
          analysisTitle={selected?.title || selected?.extractedRequirements?.roleTitle}
          fullHeight
        />
      )}
    </div>
  );
}
