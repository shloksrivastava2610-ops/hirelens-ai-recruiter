import { useEffect, useState } from 'react';
import { fetchHealth, getApiBaseUrl } from '../services/api-client.js';

function StatusBadge({ status }) {
  if (status === 'healthy') {
    return (
      <span className="inline-flex items-center gap-2 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-300 ring-1 ring-emerald-500/30">
        <span className="h-2 w-2 rounded-full bg-emerald-400" />
        Connected
      </span>
    );
  }
  if (status === 'degraded') {
    return (
      <span className="inline-flex items-center gap-2 rounded-full bg-amber-500/15 px-3 py-1 text-xs font-medium text-amber-300 ring-1 ring-amber-500/30">
        <span className="h-2 w-2 rounded-full bg-amber-400" />
        Degraded (DB unavailable)
      </span>
    );
  }
  if (status === 'loading') {
    return (
      <span className="inline-flex items-center gap-2 rounded-full bg-slate-700/50 px-3 py-1 text-xs font-medium text-slate-300 ring-1 ring-slate-600/50">
        Checking API...
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-rose-500/15 px-3 py-1 text-xs font-medium text-rose-300 ring-1 ring-rose-500/30">
      <span className="h-2 w-2 rounded-full bg-rose-400" />
      Unreachable
    </span>
  );
}

export default function FoundationPage() {
  const [health, setHealth] = useState({ status: 'loading', payload: null, error: null });

  const loadHealth = async () => {
    setHealth({ status: 'loading', payload: null, error: null });
    try {
      const result = await fetchHealth();
      if (result.ok && result.payload?.success) {
        setHealth({ status: 'healthy', payload: result.payload, error: null });
      } else if (result.status === 503) {
        setHealth({ status: 'degraded', payload: result.payload, error: null });
      } else {
        setHealth({
          status: 'error',
          payload: result.payload,
          error: result.payload?.error?.message || `Unexpected status ${result.status}`,
        });
      }
    } catch {
      setHealth({
        status: 'error',
        payload: null,
        error: 'Unable to reach the backend API. Confirm the backend server is running.',
      });
    }
  };

  useEffect(() => {
    loadHealth();
  }, []);

  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center px-6 py-12">
      <header className="mb-10">
        <p className="text-xs font-semibold tracking-widest text-indigo-400 uppercase">
          SuperKreatives Buildathon · Phase 1 Foundation
        </p>
        <h1 className="mt-2 text-4xl font-bold tracking-tight text-white">HireLens</h1>
        <p className="mt-3 max-w-2xl text-slate-300">
          Evidence-backed AI recruitment intelligence. Verify candidate claims against retrieved
          public evidence before you shortlist.
        </p>
      </header>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-white">Backend Connectivity</h2>
            <p className="mt-1 text-sm text-slate-400">
              Endpoint: <code className="text-indigo-300">{getApiBaseUrl()}/health</code>
            </p>
          </div>
          <div className="flex items-center gap-3">
            <StatusBadge status={health.status} />
            <button
              type="button"
              onClick={loadHealth}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
            >
              Refresh
            </button>
          </div>
        </div>

        {health.error ? (
          <p className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
            {health.error}
          </p>
        ) : null}

        {health.payload ? (
          <pre className="mt-4 overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-4 text-xs text-slate-300">
            {JSON.stringify(health.payload, null, 2)}
          </pre>
        ) : null}
      </section>

      <footer className="mt-8 text-xs text-slate-500">
        Decision-support scaffold only. Authentication, resume ingestion, evidence verification,
        and scoring will be built incrementally starting in Phase 2.
      </footer>
    </main>
  );
}
