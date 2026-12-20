import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchJobsApi } from '../services/api-client.js';
import {
  EMPLOYMENT_TYPE_LABELS,
  JOB_STATUS_BADGE_CLASSES,
  JOB_STATUS_LABELS,
} from '../constants/jobs.js';

export default function DashboardPage() {
  const [jobs, setJobs] = useState([]);
  const [summary, setSummary] = useState({ total: 0, active: 0, draft: 0, closed: 0 });
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [statusFilter, setStatusFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchJobsApi({
        status: statusFilter || undefined,
        search: searchQuery || undefined,
        page,
        limit: 20,
      });

      if (result.ok && result.payload?.success) {
        setJobs(Array.isArray(result.payload.data) ? result.payload.data : []);
        if (result.payload.meta?.summary) {
          setSummary(result.payload.meta.summary);
        }
        if (result.payload.meta?.pagination) {
          setPagination(result.payload.meta.pagination);
        }
      } else {
        setError(result.payload?.error?.message || 'Unable to load jobs.');
      }
    } catch {
      setError('Unable to reach the server while loading jobs.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, searchQuery, page]);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    setPage(1);
    setSearchQuery(searchInput.trim());
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Jobs Dashboard</h1>
          <p className="mt-1 text-sm text-slate-400">
            Manage open, draft, and closed job descriptions for your hiring workspace.
          </p>
        </div>
        <Link
          to="/jobs/new"
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500"
        >
          Create Job
        </Link>
      </div>

      <section aria-label="Job summary" className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <p className="text-xs font-medium tracking-wider text-slate-400 uppercase">Total Jobs</p>
          <p className="mt-2 text-3xl font-bold text-white" data-testid="summary-total">
            {summary.total}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <p className="text-xs font-medium tracking-wider text-slate-400 uppercase">Active Jobs</p>
          <p className="mt-2 text-3xl font-bold text-emerald-300" data-testid="summary-active">
            {summary.active}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <p className="text-xs font-medium tracking-wider text-slate-400 uppercase">Draft Jobs</p>
          <p className="mt-2 text-3xl font-bold text-amber-300" data-testid="summary-draft">
            {summary.draft}
          </p>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <form onSubmit={handleSearchSubmit} className="flex flex-1 flex-wrap items-center gap-2">
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search title, company, or location..."
              aria-label="Search jobs"
              className="w-full max-w-sm rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
            >
              Search
            </button>
          </form>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="draft">Draft</option>
            <option value="closed">Closed</option>
          </select>
        </div>

        {loading ? (
          <p className="py-10 text-center text-sm text-slate-400">Loading jobs...</p>
        ) : error ? (
          <div
            role="alert"
            className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200"
          >
            <p>{error}</p>
            <button
              type="button"
              onClick={loadJobs}
              className="mt-3 rounded-lg border border-rose-400/40 px-3 py-1 text-xs font-medium text-rose-100 hover:bg-rose-500/20"
            >
              Retry
            </button>
          </div>
        ) : jobs.length === 0 ? (
          <div className="py-12 text-center">
            <h2 className="text-base font-semibold text-white">No jobs found</h2>
            <p className="mt-1 text-sm text-slate-400">
              {statusFilter || searchQuery
                ? 'Try clearing your search or status filter.'
                : 'Create your first job description to start building your hiring pipeline.'}
            </p>
            {!statusFilter && !searchQuery ? (
              <Link
                to="/jobs/new"
                className="mt-4 inline-block rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500"
              >
                Create your first job
              </Link>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 text-xs text-slate-400 uppercase">
                <tr>
                  <th className="py-3 pr-4">Job Title</th>
                  <th className="py-3 pr-4">Company</th>
                  <th className="py-3 pr-4">Location</th>
                  <th className="py-3 pr-4">Type</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {jobs.map((job) => (
                  <tr key={job._id} className="hover:bg-slate-800/30">
                    <td className="py-3.5 pr-4 font-medium text-white">
                      <Link to={`/jobs/${job._id}`} className="hover:text-indigo-300">
                        {job.title}
                      </Link>
                    </td>
                    <td className="py-3.5 pr-4 text-slate-300">{job.company}</td>
                    <td className="py-3.5 pr-4 text-slate-400">{job.location || 'Unspecified'}</td>
                    <td className="py-3.5 pr-4 text-slate-300">
                      {EMPLOYMENT_TYPE_LABELS[job.employmentType] || job.employmentType}
                    </td>
                    <td className="py-3.5 pr-4">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${
                          JOB_STATUS_BADGE_CLASSES[job.status] || JOB_STATUS_BADGE_CLASSES.draft
                        }`}
                      >
                        {JOB_STATUS_LABELS[job.status] || job.status}
                      </span>
                    </td>
                    <td className="py-3.5 text-right">
                      <Link
                        to={`/jobs/${job._id}`}
                        className="text-xs font-medium text-indigo-400 hover:text-indigo-300"
                      >
                        View details
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {pagination.totalPages > 1 ? (
              <div className="mt-5 flex items-center justify-between border-t border-slate-800 pt-4 text-xs text-slate-400">
                <span>
                  Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1 text-slate-200 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= pagination.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1 text-slate-200 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
