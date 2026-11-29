import { Router } from 'express';
import Document from '../models/Document';
import ShareLink from '../models/ShareLink';
import { getFilePath, readFileContent } from '../utils/fileHandler';
import { IDocument } from '../types';
import { Types } from 'mongoose';

const router = Router();

// ---------------------------------------------------------------------------
// Public endpoint: get share link metadata (no auth required)
// ---------------------------------------------------------------------------
router.get('/public/:token/metadata', async (req, res) => {
  const { token } = req.params;

  try {
    const shareLink = await ShareLink.findOne({ token });

    if (!shareLink) {
      return res.status(404).json({ message: 'Share link not found.' });
    }
    if (shareLink.expiresAt < new Date()) {
      return res.status(410).json({ error: 'Link expired', expiredAt: shareLink.expiresAt });
    }

    const document = await Document.findById(shareLink.document).lean();
    if (!document || document.deletedAt) {
      return res.status(410).json({ error: 'Document no longer available.' });
    }

    res.json({
      filename: document.filename,
      fileType: document.fileType,
      size: document.size,
      currentVersion: document.currentVersion,
      expiresAt: shareLink.expiresAt,
      label: shareLink.label,
    });
  } catch (error) {
    console.error('Error getting share link metadata:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// Public endpoint: stream document content inline (view only, no download headers)
// ---------------------------------------------------------------------------
router.get('/public/:token/stream', async (req, res) => {
  const { token } = req.params;

  try {
    const shareLink = await ShareLink.findOne({ token });

    if (!shareLink) {
      return res.status(404).json({ message: 'Share link not found.' });
    }
    if (shareLink.expiresAt < new Date()) {
      return res.status(410).json({ error: 'Link expired', expiredAt: shareLink.expiresAt });
    }

    const document = await Document.findById(shareLink.document).lean();
    if (!document || document.deletedAt) {
      return res.status(410).json({ error: 'Document no longer available.' });
    }

    const currentVersion = document.versions.find(v => v.versionNumber === document.currentVersion);
    if (!currentVersion) {
      return res.status(500).json({ message: 'Current version not found.' });
    }

    const filePath = getFilePath(currentVersion.storagePath);
    const fileContent = await readFileContent(filePath);

    const mimeMap: Record<string, string> = {
      pdf: 'application/pdf',
      csv: 'text/csv',
      txt: 'text/plain',
    };

    // Set inline (view), not attachment (download) — view-only decision
    res.setHeader('Content-Disposition', `inline; filename="${document.filename}"`);
    res.setHeader('Content-Type', mimeMap[document.fileType] ?? 'application/octet-stream');
    // Disable caching to prevent stale content after expiry
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('X-Link-Expires', shareLink.expiresAt.toISOString());

    res.send(fileContent);
  } catch (error) {
    console.error('Error streaming shared document:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

export default router;
