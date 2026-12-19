/**
 * Send standardized API success envelope matching docs/api-contracts.md:
 * { success: true, data, message, meta? }
 */
export function sendSuccess(
  res,
  { statusCode = 200, data = null, message = 'Operation completed', meta } = {}
) {
  const payload = {
    success: true,
    data,
    message,
    ...(meta !== undefined ? { meta } : {}),
  };
  return res.status(statusCode).json(payload);
}

/**
 * Send standardized API error envelope matching docs/api-contracts.md:
 * { success: false, error: { code, message, details?, requestId? } }
 */
export function sendError(
  res,
  { statusCode = 500, code = 'INTERNAL_ERROR', message = 'Internal server error', details, requestId } = {}
) {
  const errorBody = {
    code,
    message,
    ...(details !== undefined ? { details } : {}),
    ...(requestId ? { requestId } : {}),
  };
  return res.status(statusCode).json({
    success: false,
    error: errorBody,
  });
}
