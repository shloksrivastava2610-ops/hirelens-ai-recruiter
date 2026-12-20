import { useState } from 'react';
import { EMPLOYMENT_TYPE_LABELS, JOB_STATUS_LABELS } from '../../constants/jobs.js';

function parseSkillsInput(raw) {
  const seen = new Set();
  const skills = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      skills.push(trimmed);
    }
  }
  return skills;
}

export default function JobForm({
  initialValues,
  submitLabel,
  submitting,
  serverError,
  onSubmit,
  onCancel,
}) {
  const [title, setTitle] = useState(initialValues?.title || '');
  const [company, setCompany] = useState(initialValues?.company || '');
  const [description, setDescription] = useState(initialValues?.description || '');
  const [mandatorySkillsText, setMandatorySkillsText] = useState(
    (initialValues?.mandatorySkills || []).join(', ')
  );
  const [preferredSkillsText, setPreferredSkillsText] = useState(
    (initialValues?.preferredSkills || []).join(', ')
  );
  const [experienceRequired, setExperienceRequired] = useState(
    initialValues?.experienceRequired || ''
  );
  const [location, setLocation] = useState(initialValues?.location || '');
  const [employmentType, setEmploymentType] = useState(
    initialValues?.employmentType || 'full_time'
  );
  const [status, setStatus] = useState(initialValues?.status || 'draft');
  const [fieldErrors, setFieldErrors] = useState({});

  const validate = () => {
    const errors = {};
    if (title.trim().length < 2) errors.title = 'Job title must be at least 2 characters.';
    if (company.trim().length < 2) errors.company = 'Company name must be at least 2 characters.';
    if (description.trim().length < 20) {
      errors.description = 'Description must be at least 20 characters.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!validate()) return;

    await onSubmit({
      title: title.trim(),
      company: company.trim(),
      description: description.trim(),
      mandatorySkills: parseSkillsInput(mandatorySkillsText),
      preferredSkills: parseSkillsInput(preferredSkillsText),
      experienceRequired: experienceRequired.trim(),
      location: location.trim(),
      employmentType,
      status,
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="space-y-6 rounded-2xl border border-slate-800 bg-slate-900/70 p-6"
    >
      {serverError ? (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200"
        >
          <p>{serverError.message}</p>
          {Array.isArray(serverError.details) && serverError.details.length > 0 ? (
            <ul className="mt-2 list-disc pl-5 text-xs text-rose-300">
              {serverError.details.map((item, idx) => (
                <li key={`${item.path}-${idx}`}>
                  {item.path ? `${item.path}: ` : ''}
                  {item.message}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <label htmlFor="job-title" className="block text-sm font-medium text-slate-200">
            Job title *
          </label>
          <input
            id="job-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Senior Backend Engineer"
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
          {fieldErrors.title ? (
            <p className="mt-1 text-xs text-rose-300">{fieldErrors.title}</p>
          ) : null}
        </div>

        <div>
          <label htmlFor="job-company" className="block text-sm font-medium text-slate-200">
            Company *
          </label>
          <input
            id="job-company"
            type="text"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            placeholder="HireLens Labs"
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
          {fieldErrors.company ? (
            <p className="mt-1 text-xs text-rose-300">{fieldErrors.company}</p>
          ) : null}
        </div>
      </div>

      <div>
        <label htmlFor="job-description" className="block text-sm font-medium text-slate-200">
          Job description *
        </label>
        <textarea
          id="job-description"
          rows={6}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Describe role responsibilities, technical stack, and expectations..."
          className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
        />
        {fieldErrors.description ? (
          <p className="mt-1 text-xs text-rose-300">{fieldErrors.description}</p>
        ) : null}
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <label htmlFor="job-mandatory" className="block text-sm font-medium text-slate-200">
            Mandatory skills
          </label>
          <input
            id="job-mandatory"
            type="text"
            value={mandatorySkillsText}
            onChange={(e) => setMandatorySkillsText(e.target.value)}
            placeholder="Node.js, Express, MongoDB"
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
          <p className="mt-1 text-xs text-slate-500">Comma-separated list.</p>
        </div>

        <div>
          <label htmlFor="job-preferred" className="block text-sm font-medium text-slate-200">
            Preferred skills
          </label>
          <input
            id="job-preferred"
            type="text"
            value={preferredSkillsText}
            onChange={(e) => setPreferredSkillsText(e.target.value)}
            placeholder="TypeScript, Docker, Vitest"
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
          <p className="mt-1 text-xs text-slate-500">Comma-separated list.</p>
        </div>
      </div>

      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor="job-experience" className="block text-sm font-medium text-slate-200">
            Experience required
          </label>
          <input
            id="job-experience"
            type="text"
            value={experienceRequired}
            onChange={(e) => setExperienceRequired(e.target.value)}
            placeholder="3-5 years"
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="job-location" className="block text-sm font-medium text-slate-200">
            Location
          </label>
          <input
            id="job-location"
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Remote / Bengaluru"
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="job-employment" className="block text-sm font-medium text-slate-200">
            Employment type
          </label>
          <select
            id="job-employment"
            value={employmentType}
            onChange={(e) => setEmploymentType(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
          >
            {Object.entries(EMPLOYMENT_TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="job-status" className="block text-sm font-medium text-slate-200">
            Status
          </label>
          <select
            id="job-status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
          >
            {Object.entries(JOB_STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex justify-end gap-3 pt-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={submitting}
          className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-60"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
        >
          {submitting ? 'Saving...' : submitLabel}
        </button>
      </div>
    </form>
  );
}
