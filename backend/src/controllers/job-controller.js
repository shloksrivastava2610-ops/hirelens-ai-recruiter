import {
  createJob,
  deleteJobById,
  getJobById,
  listJobs,
  updateJobById,
} from '../services/jobs/job-service.js';
import { sendSuccess } from '../utils/api-response.js';

export function createJobController({ logger }) {
  return {
    async create(req, res) {
      const job = await createJob({
        data: req.validated.body,
        actorId: req.user.id,
        logger,
      });

      return sendSuccess(res, {
        statusCode: 201,
        message: 'Job created successfully',
        data: job,
      });
    },

    async list(req, res) {
      const result = await listJobs(req.validated.query);

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Jobs retrieved successfully',
        data: result.jobs,
        meta: {
          ...result.meta,
          requestId: req.requestId,
        },
      });
    },

    async getById(req, res) {
      const job = await getJobById(req.validated.params.jobId);

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Job retrieved successfully',
        data: job,
      });
    },

    async update(req, res) {
      const job = await updateJobById({
        jobId: req.validated.params.jobId,
        data: req.validated.body,
        actorId: req.user.id,
        logger,
      });

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Job updated successfully',
        data: job,
      });
    },

    async remove(req, res) {
      const deleted = await deleteJobById({
        jobId: req.validated.params.jobId,
        actorId: req.user.id,
        logger,
      });

      return sendSuccess(res, {
        statusCode: 200,
        message: 'Job deleted successfully',
        data: deleted,
      });
    },
  };
}
