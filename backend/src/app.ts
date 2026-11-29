import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import multer from 'multer';
import authRoutes from './routes/auth';
import documentRoutes from './routes/document';
import adminRoutes from './routes/admin';
import shareRoutes from './routes/share';
import csvRoutes from './routes/csv';
import { authenticateJWT } from './middleware/auth';

const app = express();

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------
const allowedOrigins = process.env.CLIENT_URL
  ? [process.env.CLIENT_URL]
  : ['http://localhost:5173', 'http://localhost:3000'];

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
      cb(new Error('Not allowed by CORS'));
    },
    credentials: true,
  })
);
app.use(express.json());

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

// Public auth routes
app.use('/api/auth', authRoutes);

// Public share-link viewer routes (no account needed)
app.use('/api/share', shareRoutes);

// Authenticated document routes
app.use('/api/documents', authenticateJWT, documentRoutes);

// Authenticated CSV analysis routes
app.use('/api/csv', authenticateJWT, csvRoutes);

// Admin-only routes
app.use('/api/admin', authenticateJWT, adminRoutes);

// Health check
app.get('/api/health', (_req, res) => {
  res.status(200).json({ status: 'ok', ts: new Date().toISOString() });
});

// Global error handler (handles Multer file size / type errors cleanly)
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: 'File is too large. Maximum allowed size is 5 MB.' });
    }
    return res.status(400).json({ message: err.message });
  }
  if (err?.message?.includes('Invalid file type')) {
    return res.status(400).json({ message: err.message });
  }
  console.error('Unhandled error:', err);
  res.status(500).json({ message: 'Internal server error' });
});

export default app;
