import crypto from 'node:crypto';
import { Job } from '../../models/job-model.js';
import { recordAuditEvent } from '../audit-service.js';
import { notFound } from '../../utils/app-error.js';

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSlug(title) {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'job'}-${suffix}`;
}

export async function createJob({ data, actorId, logger }) {
  const job = await Job.create({
    title: data.title,
    company: data.company,
    slug: buildSlug(data.title),
    description: data.description,
    mandatorySkills: data.mandatorySkills,
    preferredSkills: data.preferredSkills,
    experienceRequired: data.experienceRequired,
    location: data.location,
    employmentType: data.employmentType,
    status: data.status,
    createdBy: actorId,
  });

  await recordAuditEvent(
    {
      userId: actorId,
      action: 'job.created',
      resourceType: 'Job',
      resourceId: job._id,
      metadata: {
        title: job.title,
        company: job.company,
        status: job.status,
      },
    },
    logger
  );

  return job.toJSON();
}

export async function listJobs({ status, search, page, limit }) {
  const filter = {};
  if (status) {
    filter.status = status;
  }
  if (search) {
    const safePattern = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ title: safePattern }, { company: safePattern }, { location: safePattern }];
  }

  const skip = (page - 1) * limit;

  const [jobs, total, statusBuckets] = await Promise.all([
    Job.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('createdBy', 'name email role')
      .lean(),
    Job.countDocuments(filter),
    Job.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);

  const summary = { total: 0, active: 0, draft: 0, closed: 0 };
  for (const bucket of statusBuckets) {
    if (bucket._id in summary) {
      summary[bucket._id] = bucket.count;
    }
    summary.total += bucket.count;
  }

  return {
    jobs: jobs.map(({ __v, ...rest }) => rest),
    meta: {
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      summary,
    },
  };
}

export async function getJobById(jobId) {
  const job = await Job.findById(jobId).populate('createdBy', 'name email role').lean();
  if (!job) {
    throw notFound('Job not found');
  }
  const { __v, ...cleanJob } = job;
  return cleanJob;
}

export async function updateJobById({ jobId, data, actorId, logger }) {
  const job = await Job.findById(jobId);
  if (!job) {
    throw notFound('Job not found');
  }

  const changedFields = [];
  for (const [key, value] of Object.entries(data)) {
    job[key] = value;
    changedFields.push(key);
  }

  await job.save();
  await job.populate('createdBy', 'name email role');

  await recordAuditEvent(
    {
      userId: actorId,
      action: 'job.updated',
      resourceType: 'Job',
      resourceId: job._id,
      metadata: {
        changedFields,
        status: job.status,
      },
    },
    logger
  );

  return job.toJSON();
}

export async function deleteJobById({ jobId, actorId, logger }) {
  const job = await Job.findByIdAndDelete(jobId);
  if (!job) {
    throw notFound('Job not found');
  }

  await recordAuditEvent(
    {
      userId: actorId,
      action: 'job.deleted',
      resourceType: 'Job',
      resourceId: job._id,
      metadata: {
        title: job.title,
        company: job.company,
      },
    },
    logger
  );

  return { id: String(job._id) };
}
