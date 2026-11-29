import { Router } from 'express';
import Document from '../models/Document';
import { IAuthRequest } from '../types';
import { canView } from '../policies/permissions';
import { getFilePath, readFileContent } from '../utils/fileHandler';
import { Types } from 'mongoose';
import FormData from 'form-data';
import http from 'http';

const router = Router();

const CSV_SERVICE_URL = process.env.CSV_SERVICE_URL || 'http://localhost:7000';

/**
 * Calls the CSV microservice to analyze a file buffer.
 * Returns null (gracefully) if the service is unavailable.
 */
async function analyzeCsv(fileBuffer: Buffer, filename: string): Promise<{
  rowCount: number; columnCount: number; columns: string[];
} | null> {
  return new Promise((resolve) => {
    try {
      const form = new FormData();
      form.append('file', fileBuffer, { filename, contentType: 'text/csv' });

      const url = new URL('/analyze', CSV_SERVICE_URL);
      const options: http.RequestOptions = {
        hostname: url.hostname,
        port: url.port || 7000,
        path: url.pathname,
        method: 'POST',
        headers: form.getHeaders(),
        timeout: 5000,
      };

      const reqHttp = http.request(options, (resHttp) => {
        let body = '';
        resHttp.on('data', (chunk) => { body += chunk; });
        resHttp.on('end', () => {
          try {
            if (resHttp.statusCode === 200) {
              resolve(JSON.parse(body));
            } else {
              resolve(null);
            }
          } catch {
            resolve(null);
          }
        });
      });

      reqHttp.on('error', () => resolve(null));
      reqHttp.on('timeout', () => { reqHttp.destroy(); resolve(null); });

      form.pipe(reqHttp);
    } catch {
      resolve(null);
    }
  });
}

// GET /api/csv/:documentId/analyze
router.get('/:documentId/analyze', async (req: IAuthRequest, res) => {
  const { documentId } = req.params;
  const userId = req.userId!;
  const userRole = req.userRole!;

  try {
    const document = await Document.findById(documentId).lean();
    if (!document || document.deletedAt) {
      return res.status(404).json({ message: 'Document not found.' });
    }

    if (document.fileType !== 'csv') {
      return res.status(400).json({ message: 'Document is not a CSV file.' });
    }

    const ownerObj = document.owner as unknown as { _id: Types.ObjectId };
    const ownerId = ownerObj._id ?? document.owner;
    const isOwner = new Types.ObjectId(ownerId.toString()).equals(userId);

    if (!isOwner && userRole !== 'admin' && !await canView(userId, userRole, document)) {
      return res.status(404).json({ message: 'Document not found.' });
    }

    const currentVersion = document.versions.find(v => v.versionNumber === document.currentVersion);
    if (!currentVersion) return res.status(500).json({ message: 'Current version not found.' });

    const filePath = getFilePath(currentVersion.storagePath);
    const fileBuffer = await readFileContent(filePath);

    const analysis = await analyzeCsv(fileBuffer, document.filename);

    if (!analysis) {
      return res.json({
        available: false,
        message: 'CSV analysis service is currently unavailable.',
      });
    }

    res.json({ available: true, ...analysis });
  } catch (error) {
    console.error('Error analyzing CSV:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

export default router;
