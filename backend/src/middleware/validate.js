import { validationError } from '../utils/app-error.js';

function formatZodIssues(issues) {
  return issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
}

/**
 * Validate req.body, req.query, and/or req.params with Zod.
 * Express 5 exposes req.query as a read-only getter, so parsed outputs are
 * always stored under req.validated without mutating req.query.
 */
export function validateRequest({ body, query, params } = {}) {
  return (req, _res, next) => {
    const validated = { ...(req.validated || {}) };

    if (params) {
      const result = params.safeParse(req.params);
      if (!result.success) {
        return next(validationError('Invalid route parameters', formatZodIssues(result.error.issues)));
      }
      validated.params = result.data;
    }

    if (query) {
      const result = query.safeParse(req.query);
      if (!result.success) {
        return next(validationError('Invalid query parameters', formatZodIssues(result.error.issues)));
      }
      validated.query = result.data;
    }

    if (body) {
      const result = body.safeParse(req.body);
      if (!result.success) {
        return next(validationError('Invalid input', formatZodIssues(result.error.issues)));
      }
      validated.body = result.data;
    }

    req.validated = validated;
    return next();
  };
}
