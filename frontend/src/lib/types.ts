export interface User {
  _id: string;
  name: string;
  email: string;
  role: 'admin' | 'editor' | 'viewer';
  createdAt: string;
}

export interface DocumentVersion {
  versionNumber: number;
  storagePath: string;
  size: number;
  uploadedBy: { _id: string; name: string; email: string } | string;
  uploadedAt: string;
}

export interface ShareEntry {
  user?: { _id: string; name: string; email: string } | string;
  group?: { _id: string; name: string } | string;
  access: 'view' | 'edit';
}

export interface Document {
  _id: string;
  filename: string;
  owner: { _id: string; name: string; email: string } | string;
  fileType: 'pdf' | 'csv' | 'txt';
  size: number;
  currentVersion: number;
  versions: DocumentVersion[];
  sharedWith: ShareEntry[];
  deletedAt?: string;
  deletedBy?: { _id: string; name: string; email: string } | string;
  purgeAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ShareLink {
  _id: string;
  document: string;
  token: string;
  expiresAt: string;
  label?: string;
  createdBy: { _id: string; name: string; email: string } | string;
  createdAt: string;
}

export interface Group {
  _id: string;
  name: string;
  members: User[];
  createdAt: string;
}

export interface AuditLog {
  _id: string;
  actorId?: { _id: string; name: string; email: string } | string;
  actorEmail?: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  meta?: Record<string, unknown>;
  createdAt: string;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'editor' | 'viewer';
}
