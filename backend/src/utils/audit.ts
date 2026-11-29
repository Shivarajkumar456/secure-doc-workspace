import { Types } from 'mongoose';
import AuditLog from '../models/AuditLog';

type ResourceType = 'document' | 'user' | 'group' | 'sharelink';

export async function logAction(
  action: string,
  resourceType: ResourceType,
  options: {
    actorId?: Types.ObjectId;
    actorEmail?: string;
    resourceId?: Types.ObjectId | string;
    meta?: Record<string, unknown>;
  } = {}
): Promise<void> {
  try {
    await AuditLog.create({
      action,
      resourceType,
      actorId: options.actorId ?? null,
      actorEmail: options.actorEmail ?? null,
      resourceId: options.resourceId ? new Types.ObjectId(options.resourceId.toString()) : null,
      meta: options.meta ?? {},
    });
  } catch (err) {
    // Audit log failure must never crash the main request
    console.error('[audit] Failed to write audit log:', err);
  }
}
