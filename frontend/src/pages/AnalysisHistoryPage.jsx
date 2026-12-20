import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Trash2 } from 'lucide-react';
import ConfirmDeleteModal from '../components/jobs/ConfirmDeleteModal.jsx';
import {
  deleteAnalysisApi,
  fetchAnalysesApi,
  updateAnalysisApi,
} from '../services/api-client.js';

const STATUS_BADGES = {
  draft: 'bg-slate-100 text-slate-600 ring-slate-200',
  queued: 'bg-[#EAF2FF] text-[#2563EB] ring-[#BFDBFE]',
  processing: 'bg-[#EAF2FF] text-[#2563EB] ring-[#BFDBFE]',
  completed: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  partially_completed: 'bg-amber-50 text-amber-800 ring-amber-200',
  failed: 'bg-red-50 text-[#DC4C4C] ring-red-200',
};

export default function AnalysisHistoryPage() {
  const [analyses, setAnalyses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editingTitle, setEditingTitle] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAnalysesApi({ limit: 50 });
      if (res.ok && res.payload?.success) {
        setAnalyses(res.payload.data || []);
      } else {
        setError(res.payload?.error?.message || 'Unable to load analysis history.');
      }
    } catch {
      setError('Unable to reach backend server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleRename = async (id) => {
    const trimmed = editingTitle.trim();
    if (!trimmed) return;
    const res = await updateAnalysisApi(id, { title: trimmed });
    if (res.ok) {
      setEditingId(null);
      setEditingTitle('');
      await load();
    } else {
      setError(res.payload?.error?.message || 'Rename failed.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await deleteAnalysisApi(deleteTarget._id);
      if (res.ok) {
        setDeleteTarget(null);
        await load();
      } else {
        setError(res.payload?.error?.message || 'Failed to delete analysis.');
        setDeleteTarget(null);
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#173B72]">Analysis History</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Reopen past verification runs, continue AI Analyst threads, rename, or delete analyses.
          </p>
        </div>
        <Link
          to="/"
          className="hl-btn-primary rounded-lg px-4 py-2 text-sm font-semibold shadow-xs"
        >
          + Verify Resumes
        </Link>
      </header>

      {error ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-[#DC4C4C]">
          {error}
        </div>
      ) : null}

      <section className="hl-card rounded-2xl p-5">
        {loading ? (
          <p className="py-10 text-center text-sm text-[#64748B]">Loading analysis history...</p>
        ) : analyses.length === 0 ? (
          <div className="py-12 text-center">
            <h2 className="text-base font-semibold text-[#173B72]">No analyses yet</h2>
            <p className="mt-1 text-sm text-[#64748B]">
              Start by entering a job title, required skills, and uploading PDF resumes.
            </p>
            <Link
              to="/"
              className="hl-btn-primary mt-4 inline-block rounded-lg px-4 py-2 text-sm font-semibold"
            >
              Start Verification
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E2E8F0] text-xs text-[#64748B] uppercase">
                <tr>
                  <th className="py-3 pr-4">Job Title / Analysis</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 pr-4">Resumes</th>
                  <th className="py-3 pr-4">Date</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {analyses.map((a) => (
                  <tr key={a._id} className="hover:bg-[#F7FAFF]">
                    <td className="py-3.5 pr-4">
                      {editingId === a._id ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={editingTitle}
                            onChange={(e) => setEditingTitle(e.target.value)}
                            className="rounded border border-[#2563EB] px-2 py-1 text-xs text-[#172B4D]"
                          />
                          <button
                            type="button"
                            onClick={() => handleRename(a._id)}
                            className="rounded bg-[#2563EB] px-2 py-1 text-xs text-white"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="text-xs text-[#64748B]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <Link
                          to={`/analyses/${a._id}`}
                          className="font-semibold text-[#173B72] hover:text-[#2563EB]"
                        >
                          {a.title || a.extractedRequirements?.roleTitle || 'Untitled Analysis'}
                        </Link>
                      )}
                    </td>
                    <td className="py-3.5 pr-4">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${
                          STATUS_BADGES[a.status] || STATUS_BADGES.draft
                        }`}
                      >
                        {a.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="py-3.5 pr-4 text-xs text-[#64748B]">
                      {a.candidateCount ?? a.counts?.total ?? 0}
                    </td>
                    <td className="py-3.5 pr-4 text-xs text-[#64748B]">
                      {new Date(a.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3.5 text-right">
                      <div className="inline-flex items-center gap-3 text-xs">
                        <Link
                          to={`/analyses/${a._id}`}
                          className="font-semibold text-[#2563EB] hover:underline"
                        >
                          Open
                        </Link>
                        <button
                          type="button"
                          aria-label={`Rename ${a.title || 'analysis'}`}
                          onClick={() => {
                            setEditingId(a._id);
                            setEditingTitle(a.title || '');
                          }}
                          className="text-[#64748B] hover:text-[#172B4D]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${a.title || 'analysis'}`}
                          onClick={() => setDeleteTarget(a)}
                          className="text-[#64748B] hover:text-[#DC4C4C]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {deleteTarget ? (
        <ConfirmDeleteModal
          title="Delete this analysis?"
          description={`All candidates, evidence records, and AI Analyst messages for "${deleteTarget.title || 'Untitled Analysis'}" will be permanently deleted.`}
          deleting={deleting}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={handleConfirmDelete}
        />
      ) : null}
    </div>
  );
}
