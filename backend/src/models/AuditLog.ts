import { Schema, model, Types } from 'mongoose';

export interface IAuditLog {
  _id?: Types.ObjectId;
  actorId?: Types.ObjectId;       // null for public (share link) actors
  actorEmail?: string;
  action: string;                  // e.g. 'upload', 'download', 'delete', 'restore', 'share', 'unshare', 'link_create', 'link_revoke', 'role_change', 'login'
  resourceType: 'document' | 'user' | 'group' | 'sharelink';
  resourceId?: Types.ObjectId;
  meta?: Record<string, unknown>; // extra context (filename, target user, old role, new role, etc.)
  createdAt?: Date;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorEmail: { type: String, default: null },
    action: { type: String, required: true },
    resourceType: { type: String, enum: ['document', 'user', 'group', 'sharelink'], required: true },
    resourceId: { type: Schema.Types.ObjectId, default: null },
    meta: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, versionKey: false }
);

auditLogSchema.index({ actorId: 1 });
auditLogSchema.index({ resourceType: 1, resourceId: 1 });
auditLogSchema.index({ createdAt: -1 });

const AuditLog = model<IAuditLog>('AuditLog', auditLogSchema);
export default AuditLog;
