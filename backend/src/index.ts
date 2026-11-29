import app from './app';
import connectDB from './utils/db';
import dotenv from 'dotenv';
import Document from './models/Document';
import ShareLink from './models/ShareLink';
import { deleteFile, getFilePath } from './utils/fileHandler';

dotenv.config();

const PORT = process.env.PORT || 5000;

// ---------------------------------------------------------------------------
// Background job: purge documents whose 7-day window has elapsed
// ---------------------------------------------------------------------------
const purgeExpiredDocuments = async () => {
  try {
    const documentsToPurge = await Document.find({ purgeAt: { $lte: new Date() } });

    for (const doc of documentsToPurge) {
      console.log(`[purge] Permanently deleting "${doc.filename}" (${doc._id})`);
      for (const version of doc.versions) {
        await deleteFile(getFilePath(version.storagePath));
      }
      await ShareLink.deleteMany({ document: doc._id });
      await Document.deleteOne({ _id: doc._id });
    }

    if (documentsToPurge.length > 0) {
      console.log(`[purge] Removed ${documentsToPurge.length} document(s).`);
    }
  } catch (error) {
    console.error('[purge] Error during document purge:', error);
  }
};

// ---------------------------------------------------------------------------
// Background job: clean up expired share links (keep DB tidy)
// ---------------------------------------------------------------------------
const cleanExpiredShareLinks = async () => {
  try {
    const result = await ShareLink.deleteMany({ expiresAt: { $lte: new Date() } });
    if (result.deletedCount > 0) {
      console.log(`[cleanup] Removed ${result.deletedCount} expired share link(s).`);
    }
  } catch (error) {
    console.error('[cleanup] Error cleaning share links:', error);
  }
};

const startServer = async () => {
  await connectDB();

  // Run purge once at startup, then every 24 h
  purgeExpiredDocuments();
  setInterval(purgeExpiredDocuments, 24 * 60 * 60 * 1000);

  // Clean expired links once at startup, then every hour
  cleanExpiredShareLinks();
  setInterval(cleanExpiredShareLinks, 60 * 60 * 1000);

  app.listen(PORT, () => {
    console.log(`✅ Server running on port ${PORT}`);
  });
};

startServer();
