import { Router } from 'express';
import { Types } from 'mongoose';
import Document from '../models/Document';
import User from '../models/User';
import Group from '../models/Group';
import ShareLink from '../models/ShareLink';
import { upload, deleteFile, getFilePath, readFileContent } from '../utils/fileHandler';
import { IAuthRequest, IDocument, IDocumentVersion } from '../types';
import { authorizeRoles } from '../middleware/auth';
import { canView, canEdit, canDelete, canShare, canCreateLink, extractId } from '../policies/permissions';
import { logAction } from '../utils/audit';
import { unlinkSync } from 'fs';

const router = Router();

// ---------------------------------------------------------------------------
// POST /upload — new document or new version (with optimistic-locking retry)
// ---------------------------------------------------------------------------
router.post(
  '/upload',
  authorizeRoles(['admin', 'editor']),
  upload.single('document'),
  async (req: IAuthRequest, res) => {
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded or invalid file type.' });
    }

    const { documentId } = req.body;
    const { originalname, filename, size, mimetype } = req.file;

    // Determine fileType from extension as fallback (mimetype can be unreliable for CSV)
    const extToType: Record<string, 'pdf' | 'csv' | 'txt'> = {
      pdf: 'pdf', csv: 'csv', txt: 'txt',
    };
    const ext = originalname.split('.').pop()?.toLowerCase() ?? '';
    const fileType = extToType[ext];
    if (!fileType) {
      unlinkSync(req.file.path);
      return res.status(400).json({ message: 'Invalid file type. Only PDF, CSV and TXT are allowed.' });
    }

    try {
      if (documentId) {
        // ---- NEW VERSION with optimistic-lock retry loop ----
        const MAX_RETRIES = 5;
        let attempt = 0;
        while (attempt < MAX_RETRIES) {
          const existingDocument = await Document.findById(documentId);
          if (!existingDocument) {
            unlinkSync(req.file.path);
            return res.status(404).json({ message: 'Document not found.' });
          }
          if (existingDocument.deletedAt) {
            unlinkSync(req.file.path);
            return res.status(409).json({ message: 'Cannot upload a version to a deleted document.' });
          }
          if (!await canEdit(req.userId!, req.userRole!, existingDocument)) {
            unlinkSync(req.file.path);
            return res.status(403).json({ message: 'Forbidden: You do not have permission to edit this document.' });
          }

          const nextVersion = existingDocument.currentVersion + 1;
          const newVersion: IDocumentVersion = {
            versionNumber: nextVersion,
            storagePath: filename,
            size,
            uploadedBy: req.userId!,
            uploadedAt: new Date(),
          };

          const updatedDocument = await Document.findOneAndUpdate(
            { _id: documentId, currentVersion: existingDocument.currentVersion }, // optimistic lock
            {
              $inc: { currentVersion: 1 },
              $push: { versions: newVersion },
              $set: { size },
            },
            { new: true }
          ).populate('owner', 'name email')
           .populate('versions.uploadedBy', 'name email')
           .populate('deletedBy', 'name email');

          if (updatedDocument) {
            await logAction('upload_version', 'document', {
              actorId: req.userId,
              actorEmail: req.userEmail,
              resourceId: updatedDocument._id,
              meta: { filename: updatedDocument.filename, version: nextVersion, size },
            });
            return res.status(200).json(updatedDocument);
          }

          // Another request beat us — retry
          attempt++;
        }

        // Exhausted retries
        unlinkSync(req.file.path);
        return res.status(409).json({ message: 'Conflict: could not save version after retries. Please try again.' });

      } else {
        // ---- NEW DOCUMENT ----
        const newVersion: IDocumentVersion = {
          versionNumber: 1,
          storagePath: filename,
          size,
          uploadedBy: req.userId!,
          uploadedAt: new Date(),
        };

        const newDocument = await Document.create({
          filename: originalname,
          owner: req.userId!,
          fileType,
          size,
          currentVersion: 1,
          versions: [newVersion],
        });

        await logAction('upload', 'document', {
          actorId: req.userId,
          actorEmail: req.userEmail,
          resourceId: newDocument._id,
          meta: { filename: originalname, fileType, size },
        });

        const populated = await Document.findById(newDocument._id)
          .populate('owner', 'name email')
          .populate('versions.uploadedBy', 'name email');

        return res.status(201).json(populated);
      }
    } catch (error: any) {
      console.error('Document upload error:', error);
      if (req.file) {
        try { unlinkSync(req.file.path); } catch (_) { /* ignore */ }
      }
      if (error.message?.includes('Invalid file type')) {
        return res.status(400).json({ message: error.message });
      }
      res.status(500).json({ message: 'Server error' });
    }
  }
);

// ---------------------------------------------------------------------------
// GET /meta/share-targets — list users and groups for sharing dropdowns
// ---------------------------------------------------------------------------
router.get('/meta/share-targets', authorizeRoles(['admin', 'editor']), async (_req: IAuthRequest, res) => {
  try {
    const [users, groups] = await Promise.all([
      User.find().select('_id name email role').sort({ name: 1 }).lean(),
      Group.find().select('_id name members').sort({ name: 1 }).lean(),
    ]);
    res.json({ users, groups });
  } catch (error) {
    console.error('Error fetching share targets:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// GET / — list accessible documents
// ---------------------------------------------------------------------------
router.get('/', async (req: IAuthRequest, res) => {
  const { fileType, search, trash } = req.query;
  const userId = req.userId!;
  const userRole = req.userRole!;
  const uid = userId.toString();

  const query: Record<string, unknown> = {};
  if (fileType) query.fileType = fileType;
  if (search) query.filename = { $regex: search, $options: 'i' };

  if (trash === 'true') {
    query.deletedAt = { $ne: null };
  }

  try {
    const documents = await Document.find(query)
      .populate('owner', 'name email')
      .populate('versions.uploadedBy', 'name email')
      .populate('deletedBy', 'name email')
      .populate('sharedWith.user', 'name email')
      .populate('sharedWith.group', 'name')
      .sort({ updatedAt: -1 })
      .lean();

    const result: IDocument[] = [];
    for (const doc of documents) {
      const isOwner = extractId(doc.owner) === uid;
      const isDeleted = !!doc.deletedAt;

      if (trash === 'true') {
        // Trash view: only owner or admin can see trashed documents
        if (isDeleted && (isOwner || userRole === 'admin')) {
          result.push(doc);
        }
      } else {
        if (!await canView(userId, userRole, doc)) continue;

        if (isDeleted) {
          // Owner/admin manage trashed docs in Trash tab; shared users see deleted metadata in main doc list
          if (!isOwner && userRole !== 'admin') {
            result.push({ ...doc, versions: [], currentVersion: 0, size: 0 } as unknown as IDocument);
          }
        } else {
          result.push(doc);
        }
      }
    }

    res.json(result);
  } catch (error) {
    console.error('Error fetching documents:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// GET /:id — get specific document
// ---------------------------------------------------------------------------
router.get('/:id', async (req: IAuthRequest, res) => {
  const { id } = req.params;
  const userId = req.userId!;
  const userRole = req.userRole!;

  try {
    const document = await Document.findById(id)
      .populate('owner', 'name email')
      .populate('versions.uploadedBy', 'name email')
      .populate('deletedBy', 'name email')
      .populate('sharedWith.user', 'name email')
      .populate('sharedWith.group', 'name')
      .lean();

    if (!document) {
      return res.status(404).json({ message: 'Document not found.' });
    }

    const ownerObj = document.owner as unknown as { _id: Types.ObjectId };
    const ownerId = ownerObj._id ?? document.owner;

    const isOwner = new Types.ObjectId(ownerId.toString()).equals(userId);
    const hasView = await canView(userId, userRole, document);

    if (!isOwner && !hasView) {
      return res.status(404).json({ message: 'Document not found.' });
    }

    // Shared non-owner/non-admin seeing a deleted doc → metadata only
    if (document.deletedAt && !isOwner && userRole !== 'admin') {
      return res.status(200).json({ ...document, versions: [], currentVersion: 0, size: 0 });
    }

    res.json(document);
  } catch (error) {
    console.error('Error fetching document:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// GET /:id/download/:versionNumber
// ---------------------------------------------------------------------------
router.get('/:id/download/:versionNumber', async (req: IAuthRequest, res) => {
  const { id, versionNumber } = req.params;
  const userId = req.userId!;
  const userRole = req.userRole!;

  try {
    const document = await Document.findById(id).lean();

    if (!document) {
      return res.status(404).json({ message: 'Document not found.' });
    }

    const ownerObj = document.owner as unknown as { _id: Types.ObjectId };
    const ownerId = ownerObj._id ?? document.owner;
    const isOwner = new Types.ObjectId(ownerId.toString()).equals(userId);

    if (document.deletedAt && !isOwner && userRole !== 'admin') {
      return res.status(404).json({ message: 'Document not found.' });
    }

    if (!isOwner && userRole !== 'admin' && !await canView(userId, userRole, document)) {
      return res.status(404).json({ message: 'Document not found.' });
    }

    const version = document.versions.find(v => v.versionNumber === parseInt(versionNumber));
    if (!version) {
      return res.status(404).json({ message: 'Version not found.' });
    }

    const filePath = getFilePath(version.storagePath);
    const fileContent = await readFileContent(filePath);

    const baseName = document.filename.replace(/\.[^/.]+$/, '');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${baseName}_v${version.versionNumber}.${document.fileType}"`
    );
    const mimeMap: Record<string, string> = { pdf: 'application/pdf', csv: 'text/csv', txt: 'text/plain' };
    res.setHeader('Content-Type', mimeMap[document.fileType] ?? 'application/octet-stream');

    await logAction('download', 'document', {
      actorId: userId,
      actorEmail: req.userEmail,
      resourceId: document._id,
      meta: { filename: document.filename, version: version.versionNumber },
    });

    res.send(fileContent);
  } catch (error) {
    console.error('Error downloading document version:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// POST /:id/share
// ---------------------------------------------------------------------------
router.post('/:id/share', authorizeRoles(['admin', 'editor']), async (req: IAuthRequest, res) => {
  const { id } = req.params;
  const { shareWithId, shareWithType, access } = req.body;
  const userId = req.userId!;
  const userRole = req.userRole!;

  if (!['user', 'group'].includes(shareWithType)) {
    return res.status(400).json({ message: "Invalid shareWithType. Must be 'user' or 'group'." });
  }
  if (!['view', 'edit'].includes(access)) {
    return res.status(400).json({ message: "Invalid access level. Must be 'view' or 'edit'." });
  }
  if (userRole === 'editor' && access === 'edit') {
    return res.status(403).json({ message: 'Editors cannot grant edit access.' });
  }

  try {
    const document = await Document.findById(id);
    if (!document || document.deletedAt) {
      return res.status(404).json({ message: 'Document not found.' });
    }

    if (!await canShare(userId, userRole, document)) {
      return res.status(403).json({ message: 'Forbidden: You do not have permission to share this document.' });
    }

    const shareEntry: { user?: Types.ObjectId; group?: Types.ObjectId; access: string } = { access };
    let targetName = '';

    if (shareWithType === 'user') {
      const targetUser = await User.findById(shareWithId);
      if (!targetUser) return res.status(404).json({ message: 'User not found.' });
      // Viewers cannot receive edit access (enforced earlier for editor callers; enforce for admin too)
      if (targetUser.role === 'viewer' && access === 'edit') {
        return res.status(400).json({ message: 'Viewers cannot be granted edit access.' });
      }
      shareEntry.user = targetUser._id;
      targetName = targetUser.email;
    } else {
      const targetGroup = await Group.findById(shareWithId);
      if (!targetGroup) return res.status(404).json({ message: 'Group not found.' });
      shareEntry.group = targetGroup._id;
      targetName = targetGroup.name;
    }

    // Check for duplicate — update access level if already shared
    const existingIdx = document.sharedWith?.findIndex(s =>
      (shareEntry.user && s.user?.equals(shareEntry.user)) ||
      (shareEntry.group && s.group?.equals(shareEntry.group))
    ) ?? -1;

    if (existingIdx >= 0) {
      document.sharedWith![existingIdx].access = access as 'view' | 'edit';
    } else {
      document.sharedWith!.push(shareEntry as { user?: Types.ObjectId; group?: Types.ObjectId; access: 'view' | 'edit' });
    }

    await document.save();

    await logAction('share', 'document', {
      actorId: userId,
      actorEmail: req.userEmail,
      resourceId: document._id,
      meta: { shareWithType, shareWithId, targetName, access },
    });

    const populated = await Document.findById(document._id)
      .populate('owner', 'name email')
      .populate('sharedWith.user', 'name email')
      .populate('sharedWith.group', 'name');

    res.status(200).json(populated);
  } catch (error) {
    console.error('Error sharing document:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// POST /:id/unshare
// ---------------------------------------------------------------------------
router.post('/:id/unshare', authorizeRoles(['admin', 'editor']), async (req: IAuthRequest, res) => {
  const { id } = req.params;
  const { unshareWithId, unshareWithType } = req.body;
  const userId = req.userId!;
  const userRole = req.userRole!;

  if (!['user', 'group'].includes(unshareWithType)) {
    return res.status(400).json({ message: "Invalid unshareWithType. Must be 'user' or 'group'." });
  }

  try {
    const document = await Document.findById(id);
    if (!document) {
      return res.status(404).json({ message: 'Document not found.' });
    }

    if (!await canShare(userId, userRole, document)) {
      return res.status(403).json({ message: 'Forbidden: You do not have permission to unshare this document.' });
    }

    document.sharedWith = document.sharedWith?.filter(s => {
      if (unshareWithType === 'user' && s.user) return !s.user.equals(unshareWithId);
      if (unshareWithType === 'group' && s.group) return !s.group.equals(unshareWithId);
      return true;
    });

    await document.save();

    await logAction('unshare', 'document', {
      actorId: userId,
      actorEmail: req.userEmail,
      resourceId: document._id,
      meta: { unshareWithType, unshareWithId },
    });

    const populated = await Document.findById(document._id)
      .populate('owner', 'name email')
      .populate('sharedWith.user', 'name email')
      .populate('sharedWith.group', 'name');

    res.status(200).json(populated);
  } catch (error) {
    console.error('Error unsharing document:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// DELETE /:id — soft delete
// ---------------------------------------------------------------------------
router.delete('/:id', authorizeRoles(['admin', 'editor']), async (req: IAuthRequest, res) => {
  const { id } = req.params;
  const userId = req.userId!;
  const userRole = req.userRole!;

  try {
    const document = await Document.findById(id);
    if (!document) {
      return res.status(404).json({ message: 'Document not found.' });
    }
    if (document.deletedAt) {
      return res.status(409).json({ message: 'Document already deleted.' });
    }
    if (!await canDelete(userId, userRole, document)) {
      return res.status(403).json({ message: 'Forbidden: You do not have permission to delete this document.' });
    }

    document.deletedAt = new Date();
    document.deletedBy = userId;
    document.purgeAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await document.save();

    await logAction('delete', 'document', {
      actorId: userId,
      actorEmail: req.userEmail,
      resourceId: document._id,
      meta: { filename: document.filename, purgeAt: document.purgeAt },
    });

    res.status(200).json({ message: 'Document moved to trash.' });
  } catch (error) {
    console.error('Error soft deleting document:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// POST /:id/restore — restore from trash (owner or admin)
// ---------------------------------------------------------------------------
router.post('/:id/restore', async (req: IAuthRequest, res) => {
  const { id } = req.params;
  const userId = req.userId!;
  const userRole = req.userRole!;

  try {
    const document = await Document.findById(id);
    if (!document) {
      return res.status(404).json({ message: 'Document not found.' });
    }
    if (!document.deletedAt) {
      return res.status(409).json({ message: 'Document is not in trash.' });
    }

    const ownerObj = document.owner as unknown as { _id: Types.ObjectId };
    const ownerId = ownerObj._id ?? document.owner;
    const isOwner = new Types.ObjectId(ownerId.toString()).equals(userId);

    if (!isOwner && userRole !== 'admin') {
      return res.status(403).json({ message: 'Forbidden: Only the owner or an admin can restore this document.' });
    }

    document.deletedAt = undefined;
    document.deletedBy = undefined;
    document.purgeAt = undefined;
    await document.save();

    await logAction('restore', 'document', {
      actorId: userId,
      actorEmail: req.userEmail,
      resourceId: document._id,
      meta: { filename: document.filename },
    });

    res.status(200).json({ message: 'Document restored from trash.' });
  } catch (error) {
    console.error('Error restoring document:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// DELETE /:id/permanent — permanently delete (owner or admin)
// ---------------------------------------------------------------------------
router.delete('/:id/permanent', async (req: IAuthRequest, res) => {
  const { id } = req.params;
  const userId = req.userId!;
  const userRole = req.userRole!;

  try {
    const document = await Document.findById(id);
    if (!document) {
      return res.status(404).json({ message: 'Document not found.' });
    }

    const ownerObj = document.owner as unknown as { _id: Types.ObjectId };
    const ownerId = ownerObj._id ?? document.owner;
    const isOwner = new Types.ObjectId(ownerId.toString()).equals(userId);

    if (!isOwner && userRole !== 'admin') {
      return res.status(403).json({ message: 'Forbidden: Only the owner or an admin can permanently delete this document.' });
    }

    // Delete all version files from disk
    for (const version of document.versions) {
      await deleteFile(getFilePath(version.storagePath));
    }

    // Revoke all share links
    await ShareLink.deleteMany({ document: document._id });

    await Document.deleteOne({ _id: id });

    await logAction('permanent_delete', 'document', {
      actorId: userId,
      actorEmail: req.userEmail,
      resourceId: document._id,
      meta: { filename: document.filename, versionsDeleted: document.versions.length },
    });

    res.status(200).json({ message: 'Document permanently deleted.' });
  } catch (error) {
    console.error('Error permanently deleting document:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// POST /:documentId/link — create temporary share link
// ---------------------------------------------------------------------------
router.post('/:documentId/link', authorizeRoles(['admin', 'editor']), async (req: IAuthRequest, res) => {
  const { documentId } = req.params;
  const { duration, label } = req.body;
  const userId = req.userId!;
  const userRole = req.userRole!;

  try {
    const document = await Document.findById(documentId);
    if (!document || document.deletedAt) {
      return res.status(404).json({ message: 'Document not found.' });
    }

    if (!await canCreateLink(userId, userRole, document)) {
      return res.status(403).json({ message: 'Forbidden: You do not have permission to create a share link.' });
    }

    // Parse duration string: 15m / 1h / 24h / 7d
    const expiresAt = new Date();
    const match = String(duration ?? '').match(/^(\d+)([mhd])$/);
    if (!match) {
      return res.status(400).json({ message: "Invalid duration format. Use e.g. '15m', '1h', '24h', '7d'." });
    }
    const value = parseInt(match[1]);
    const unit = match[2];
    if (unit === 'm') expiresAt.setMinutes(expiresAt.getMinutes() + value);
    else if (unit === 'h') expiresAt.setHours(expiresAt.getHours() + value);
    else expiresAt.setDate(expiresAt.getDate() + value);

    const { generateShareLinkToken } = await import('../utils/crypto');
    const token = generateShareLinkToken();
    const shareLink = await ShareLink.create({
      document: document._id,
      token,
      expiresAt,
      createdBy: userId,
      label: label ?? '',
    });

    await logAction('link_create', 'sharelink', {
      actorId: userId,
      actorEmail: req.userEmail,
      resourceId: shareLink._id,
      meta: { documentId, filename: document.filename, duration, expiresAt },
    });

    res.status(201).json(shareLink);
  } catch (error) {
    console.error('Error creating share link:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// GET /:documentId/links — list active share links for a document
// ---------------------------------------------------------------------------
router.get('/:documentId/links', async (req: IAuthRequest, res) => {
  const { documentId } = req.params;
  const userId = req.userId!;
  const userRole = req.userRole!;

  try {
    const document = await Document.findById(documentId);
    if (!document) {
      return res.status(404).json({ message: 'Document not found.' });
    }

    const ownerObj = document.owner as unknown as { _id: Types.ObjectId };
    const ownerId = ownerObj._id ?? document.owner;
    const isOwner = new Types.ObjectId(ownerId.toString()).equals(userId);

    if (!isOwner && userRole !== 'admin') {
      return res.status(403).json({ message: 'Forbidden.' });
    }

    const activeLinks = await ShareLink.find({
      document: documentId,
      expiresAt: { $gt: new Date() },
    }).populate('createdBy', 'name email');

    res.json(activeLinks);
  } catch (error) {
    console.error('Error listing share links:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// DELETE /links/:linkId — revoke share link
// ---------------------------------------------------------------------------
router.delete('/links/:linkId', authorizeRoles(['admin', 'editor']), async (req: IAuthRequest, res) => {
  const { linkId } = req.params;
  const userId = req.userId!;
  const userRole = req.userRole!;

  try {
    const shareLink = await ShareLink.findById(linkId).populate('document');
    if (!shareLink) {
      return res.status(404).json({ message: 'Share link not found.' });
    }

    const doc = shareLink.document as unknown as IDocument & { _id: Types.ObjectId };
    const ownerObj = doc.owner as unknown as { _id: Types.ObjectId };
    const ownerId = ownerObj._id ?? doc.owner;
    const isOwner = new Types.ObjectId(ownerId.toString()).equals(userId);

    if (!isOwner && userRole !== 'admin') {
      return res.status(403).json({ message: 'Forbidden.' });
    }

    await ShareLink.deleteOne({ _id: linkId });

    await logAction('link_revoke', 'sharelink', {
      actorId: userId,
      actorEmail: req.userEmail,
      resourceId: shareLink._id,
      meta: { documentId: doc._id, token: shareLink.token },
    });

    res.status(200).json({ message: 'Share link revoked.' });
  } catch (error) {
    console.error('Error revoking share link:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

export default router;
