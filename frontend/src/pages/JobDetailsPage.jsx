import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import ConfirmDeleteModal from '../components/jobs/ConfirmDeleteModal.jsx';
import { deleteJobApi, fetchJobApi } from '../services/api-client.js';
import {
  EMPLOYMENT_TYPE_LABELS,
  JOB_STATUS_BADGE_CLASSES,
  JOB_STATUS_LABELS,
} from '../constants/jobs.js';

function SkillList({ items, emptyLabel }) {
  if (!Array.isArray(items) || items.length === 0) {
    return <p className="text-sm text-slate-500">{emptyLabel}</p>;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((skill) => (
        <span
          key={skill}
          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-medium text-slate-200"
        >
          {skill}
        </span>
      ))}
    </div>
  );
}

export default function JobDetailsPage() {
  const { jobId } = useParams();
  const navigate = useNavigate();
  const [job, setJob] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const result = await fetchJobApi(jobId);
        if (!active) return;
        if (result.ok && result.payload?.success && result.payload?.data) {
          setJob(result.payload.data);
        } else {
          setError(result.payload?.error?.message || 'Job not found.');
        }
      } catch {
        if (active) setError('Unable to reach the server while loading job details.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [jobId]);

  const handleConfirmDelete = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      const result = await deleteJobApi(jobId);
      if (result.ok && result.payload?.success) {
        navigate('/dashboard', { replace: true });
      } else {
        setDeleteError(result.payload?.error?.message || 'Unable to delete job.');
        setShowDeleteModal(false);
      }
    } catch {
      setDeleteError('Unable to reach the server while deleting the job.');
      setShowDeleteModal(false);
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return <p className="py-10 text-center text-sm text-slate-400">Loading job details...</p>;
  }

  if (error || !job) {
    return (
      <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-200">
        <p>{error || 'Job not found.'}</p>
        <Link to="/dashboard" className="mt-4 inline-block text-indigo-300 hover:underline">
          Back to Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link to="/dashboard" className="text-xs font-medium text-indigo-400 hover:text-indigo-300">
            ← Back to Dashboard
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-white">{job.title}</h1>
            <span
              className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${
                JOB_STATUS_BADGE_CLASSES[job.status] || JOB_STATUS_BADGE_CLASSES.draft
              }`}
            >
              {JOB_STATUS_LABELS[job.status] || job.status}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            {job.company}
            {job.location ? ` · ${job.location}` : ''}
            {job.employmentType ? ` · ${EMPLOYMENT_TYPE_LABELS[job.employmentType] || job.employmentType}` : ''}
          </p>
        </div>

        <div className="flex gap-3">
          <Link
            to={`/jobs/${job._id}/edit`}
            className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-700"
          >
            Edit
          </Link>
          <button
            type="button"
            onClick={() => setShowDeleteModal(true)}
            className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-sm font-medium text-rose-200 transition hover:bg-rose-500/20"
          >
            Delete
          </button>
        </div>
      </div>

      {deleteError ? (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200"
        >
          {deleteError}
        </div>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs text-slate-400">Company</p>
          <p className="mt-1 text-sm font-medium text-white">{job.company}</p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs text-slate-400">Experience Required</p>
          <p className="mt-1 text-sm font-medium text-white">
            {job.experienceRequired || 'Not specified'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs text-slate-400">Location</p>
          <p className="mt-1 text-sm font-medium text-white">{job.location || 'Not specified'}</p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs text-slate-400">Employment Type</p>
          <p className="mt-1 text-sm font-medium text-white">
            {EMPLOYMENT_TYPE_LABELS[job.employmentType] || job.employmentType}
          </p>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <div>
          <h2 className="text-base font-semibold text-white">Description</h2>
          <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-300">
            {job.description}
          </p>
        </div>

        <div className="grid gap-6 border-t border-slate-800 pt-5 md:grid-cols-2">
          <div>
            <h3 className="mb-2 text-sm font-semibold text-white">Mandatory Skills</h3>
            <SkillList items={job.mandatorySkills} emptyLabel="No mandatory skills listed." />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold text-white">Preferred Skills</h3>
            <SkillList items={job.preferredSkills} emptyLabel="No preferred skills listed." />
          </div>
        </div>

        <div className="flex flex-wrap gap-6 border-t border-slate-800 pt-4 text-xs text-slate-500">
          {job.createdAt ? <span>Created: {new Date(job.createdAt).toLocaleString()}</span> : null}
          {job.updatedAt ? <span>Updated: {new Date(job.updatedAt).toLocaleString()}</span> : null}
        </div>
      </section>

      {showDeleteModal ? (
        <ConfirmDeleteModal
          title="Delete this job?"
          description={`"${job.title}" at ${job.company} will be permanently removed from MongoDB.`}
          deleting={deleting}
          onCancel={() => setShowDeleteModal(false)}
          onConfirm={handleConfirmDelete}
        />
      ) : null}
    </div>
  );
}
