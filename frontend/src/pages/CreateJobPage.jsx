import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import JobForm from '../components/jobs/JobForm.jsx';
import { createJobApi } from '../services/api-client.js';

export default function CreateJobPage() {
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState(null);

  const handleSubmit = async (jobData) => {
    setSubmitting(true);
    setServerError(null);
    try {
      const result = await createJobApi(jobData);
      if (result.ok && result.payload?.success && result.payload?.data?._id) {
        navigate(`/jobs/${result.payload.data._id}`, { replace: true });
      } else {
        setServerError(
          result.payload?.error || { message: 'Unable to create job. Please check your input.' }
        );
      }
    } catch {
      setServerError({ message: 'Unable to reach the server while creating the job.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <Link to="/dashboard" className="text-xs font-medium text-indigo-400 hover:text-indigo-300">
          ← Back to Dashboard
        </Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-white">Create Job</h1>
        <p className="mt-1 text-sm text-slate-400">
          Define role expectations, mandatory requirements, and preferred skills.
        </p>
      </div>

      <JobForm
        submitLabel="Create Job"
        submitting={submitting}
        serverError={serverError}
        onSubmit={handleSubmit}
        onCancel={() => navigate('/dashboard')}
      />
    </div>
  );
}
