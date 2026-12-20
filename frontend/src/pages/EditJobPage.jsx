import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import JobForm from '../components/jobs/JobForm.jsx';
import { fetchJobApi, updateJobApi } from '../services/api-client.js';

export default function EditJobPage() {
  const { jobId } = useParams();
  const navigate = useNavigate();
  const [job, setJob] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setLoadError(null);
      try {
        const result = await fetchJobApi(jobId);
        if (!active) return;
        if (result.ok && result.payload?.success && result.payload?.data) {
          setJob(result.payload.data);
        } else {
          setLoadError(result.payload?.error?.message || 'Job not found.');
        }
      } catch {
        if (active) setLoadError('Unable to reach the server.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [jobId]);

  const handleSubmit = async (jobData) => {
    setSubmitting(true);
    setServerError(null);
    try {
      const result = await updateJobApi(jobId, jobData);
      if (result.ok && result.payload?.success) {
        navigate(`/jobs/${jobId}`, { replace: true });
      } else {
        setServerError(
          result.payload?.error || { message: 'Unable to update job. Please check your input.' }
        );
      }
    } catch {
      setServerError({ message: 'Unable to reach the server while updating the job.' });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <p className="py-10 text-center text-sm text-slate-400">Loading job...</p>;
  }

  if (loadError || !job) {
    return (
      <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-200">
        <p>{loadError || 'Job not found.'}</p>
        <Link to="/dashboard" className="mt-4 inline-block text-indigo-300 hover:underline">
          Return to Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <Link
          to={`/jobs/${jobId}`}
          className="text-xs font-medium text-indigo-400 hover:text-indigo-300"
        >
          ← Back to Job Details
        </Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-white">Edit Job</h1>
        <p className="mt-1 text-sm text-slate-400">{job.title}</p>
      </div>

      <JobForm
        initialValues={job}
        submitLabel="Save Changes"
        submitting={submitting}
        serverError={serverError}
        onSubmit={handleSubmit}
        onCancel={() => navigate(`/jobs/${jobId}`)}
      />
    </div>
  );
}
