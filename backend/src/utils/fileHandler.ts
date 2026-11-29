import path from 'path';
import fs from 'fs/promises';
import fsSync from 'fs';
import { v4 as uuidv4 } from 'uuid';
import multer from 'multer';
import { Request } from 'express';

let uploadsDir = path.join(__dirname, '..', '..', 'uploads');

export const setUploadsDir = (dir: string) => {
  uploadsDir = dir;
  if (!fsSync.existsSync(uploadsDir)) {
    fsSync.mkdirSync(uploadsDir, { recursive: true });
  }
};

// Ensure the uploads directory exists
const ensureUploadsDir = async () => {
  try {
    await fs.mkdir(uploadsDir, { recursive: true });
  } catch (error) {
    console.error('Error ensuring uploads directory:', error);
  }
};
ensureUploadsDir();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    if (!fsSync.existsSync(uploadsDir)) {
      fsSync.mkdirSync(uploadsDir, { recursive: true });
    }
    cb(null, uploadsDir);
  },
  filename: (_req, file, cb) => {
    const uniqueSuffix = uuidv4();
    const fileExtension = path.extname(file.originalname).toLowerCase();
    cb(null, `${uniqueSuffix}${fileExtension}`);
  },
});

const fileFilter = (_req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
  const allowedMimes = ['application/pdf', 'text/csv', 'application/vnd.ms-excel', 'text/plain'];
  const allowedExts = ['.pdf', '.csv', '.txt'];
  const ext = path.extname(file.originalname).toLowerCase();

  if (allowedExts.includes(ext) && (allowedMimes.includes(file.mimetype) || file.mimetype === 'application/octet-stream')) {
    cb(null, true);
  } else {
    cb(new Error('Invalid file type. Only PDF, CSV, and TXT files are allowed.'));
  }
};

export const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB limit
});

export const deleteFile = async (filePath: string): Promise<void> => {
  try {
    await fs.unlink(filePath);
  } catch {
    // Ignore if file doesn't exist
  }
};

export const getFilePath = (filename: string): string => {
  return path.join(uploadsDir, filename);
};

export const readFileContent = async (filePath: string): Promise<Buffer> => {
  return fs.readFile(filePath);
};
