import { Types } from 'mongoose';
import { IDocument } from '../types';
import Group from '../models/Group';

export enum AccessLevel { View = 'view', Edit = 'edit' }
export type UserRole = 'admin' | 'editor' | 'viewer';

/** Safely extract ObjectId string whether ref is populated or raw ObjectId */
export function extractId(ref: unknown): string {
  if (!ref) return '';
  if (typeof ref === 'string') return ref;
  if (ref instanceof Types.ObjectId) return ref.toString();
  if (typeof ref === 'object' && '_id' in ref && (ref as { _id: unknown })._id) {
    return String((ref as { _id: unknown })._id);
  }
  return String(ref);
}

// Fetches combined access level for a user on a document, considering direct shares and group memberships.
// Most permissive grant wins (edit > view), bounded by the user's role in the caller checks.
export async function getCombinedDocumentAccess(userId: Types.ObjectId, document: IDocument): Promise<AccessLevel | null> {
  const uid = userId.toString();
  let highestAccess: AccessLevel | null = null;

  // Check direct shares
  for (const sharedWith of document.sharedWith || []) {
    if (sharedWith.user && extractId(sharedWith.user) === uid) {
      if (sharedWith.access === AccessLevel.Edit) return AccessLevel.Edit;
      highestAccess = AccessLevel.View;
    }
  }

  // Check group shares
  const userGroups = await Group.find({ members: userId }).select('_id');
  const userGroupIds = new Set(userGroups.map(group => group._id.toString()));

  for (const sharedWith of document.sharedWith || []) {
    if (sharedWith.group && userGroupIds.has(extractId(sharedWith.group))) {
      if (sharedWith.access === AccessLevel.Edit) return AccessLevel.Edit;
      if (!highestAccess) highestAccess = AccessLevel.View;
    }
  }

  return highestAccess;
}

export async function canView(userId: Types.ObjectId, userRole: UserRole, document: IDocument): Promise<boolean> {
  if (userRole === 'admin') return true;
  if (extractId(document.owner) === userId.toString()) return true;

  const combinedAccess = await getCombinedDocumentAccess(userId, document);
  return combinedAccess === AccessLevel.View || combinedAccess === AccessLevel.Edit;
}

export async function canEdit(userId: Types.ObjectId, userRole: UserRole, document: IDocument): Promise<boolean> {
  if (userRole === 'viewer') return false; // Viewers can never edit, regardless of share level
  if (document.deletedAt) return false;   // Cannot edit deleted documents
  if (userRole === 'admin') return true;
  if (extractId(document.owner) === userId.toString()) return true;

  const combinedAccess = await getCombinedDocumentAccess(userId, document);
  return combinedAccess === AccessLevel.Edit;
}

export async function canDelete(userId: Types.ObjectId, userRole: UserRole, document: IDocument): Promise<boolean> {
  if (userRole === 'viewer') return false; // Viewers can never delete
  if (userRole === 'admin') return true;
  if (extractId(document.owner) === userId.toString()) return true;
  return false; // Only admin or owner can delete
}

export async function canShare(userId: Types.ObjectId, userRole: UserRole, document: IDocument): Promise<boolean> {
  if (userRole === 'viewer') return false; // Viewers can never share
  if (document.deletedAt) return false;
  if (userRole === 'admin') return true;
  if (extractId(document.owner) === userId.toString()) return true;
  // Editors can share if they have edit access on the document (and only with view access)
  const combinedAccess = await getCombinedDocumentAccess(userId, document);
  return userRole === 'editor' && combinedAccess === AccessLevel.Edit;
}

export async function canManageTrash(userRole: UserRole): Promise<boolean> {
  return userRole === 'admin';
}

export async function canCreateLink(userId: Types.ObjectId, userRole: UserRole, document: IDocument): Promise<boolean> {
  if (userRole === 'viewer') return false;
  if (userRole === 'admin') return true;
  if (extractId(document.owner) === userId.toString()) return true;
  return false; // Only owner or admin can create share links
}
