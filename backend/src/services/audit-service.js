import { AuditLog } from '../models/audit-log-model.js';

export async function recordAuditEvent(
  { userId = null, action, resourceType, resourceId = null, metadata = {} },
  logger
) {
  try {
    await AuditLog.create({
      userId,
      action,
      resourceType,
      resourceId,
      timestamp: new Date(),
      metadata,
    });
  } catch (err) {
    logger?.error('Failed to write audit log entry', {
      action,
      resourceType,
      error: err,
    });
  }
}
