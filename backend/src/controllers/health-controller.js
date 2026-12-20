import { sendError, sendSuccess } from '../utils/api-response.js';

export function createHealthController({ getDatabaseStatus, environment }) {
  return (_req, res) => {
    const database = getDatabaseStatus();
    const isHealthy = database === 'connected';

    if (!isHealthy) {
      return sendError(res, {
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database connection is unavailable',
        details: {
          status: 'degraded',
          database,
          environment,
          timestamp: new Date().toISOString(),
        },
        requestId: res.getHeader('X-Request-Id'),
      });
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Service is healthy',
      data: {
        status: 'ok',
        database,
        environment,
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
      },
    });
  };
}
