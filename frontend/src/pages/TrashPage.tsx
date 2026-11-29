import { useState, useEffect, useCallback } from 'react';
import { Trash2, RotateCcw, AlertCircle, Download } from 'lucide-react';
import { get, post, del, downloadFile } from '../lib/api';
import type { Document } from '../lib/types';
import { formatBytes, formatDate, timeUntil, getOwnerName, getOwnerEmail } from '../lib/utils';

export function TrashPage() {
  const [docs, setDocs] = useState<Document[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const fetchTrash = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await get<Document[]>('/documents?trash=true');
      setDocs(data);
    } catch (err: any) {
      setError(err.message || 'Failed to load trash.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTrash();
  }, [fetchTrash]);

  const handleRestore = async (doc: Document) => {
    setError(null);
    setSuccess(null);
    try {
      await post(`/documents/${doc._id}/restore`);
      setSuccess(`"${doc.filename}" restored with all versions and sharing intact.`);
      fetchTrash();
    } catch (err: any) {
      setError(err.message || 'Failed to restore document.');
    }
  };

  const handlePermanentDelete = async (doc: Document) => {
    if (!confirm(`Permanently delete "${doc.filename}" and all ${doc.versions.length} version(s)? This cannot be undone.`)) {
      return;
    }
    setError(null);
    setSuccess(null);
    try {
      await del(`/documents/${doc._id}/permanent`);
      setSuccess(`"${doc.filename}" permanently deleted.`);
      fetchTrash();
    } catch (err: any) {
      setError(err.message || 'Failed to permanently delete document.');
    }
  };

  const handleDownload = async (doc: Document) => {
    try {
      const base = doc.filename.replace(/\.[^/.]+$/, '');
      await downloadFile(
        `/documents/${doc._id}/download/${doc.currentVersion}`,
        `${base}_v${doc.currentVersion}.${doc.fileType}`
      );
    } catch (err: any) {
      setError(err.message || 'Download failed.');
    }
  };

  return (
    <div>
      <h1 className="page-title">
        Trash <small>Auto-purged 7 days after deletion</small>
      </h1>

      {error && (
        <div className="alert alert-error flex items-center gap-2">
          <AlertCircle size={16} /> <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="alert alert-success">{success}</div>
      )}

      <div className="card" style={{ padding: 0 }}>
        {loading ? (
          <div style={{ padding: 48, textAlign: 'center' }}>
            <span className="spinner" />
            <p className="text-muted text-sm mt-4">Loading trash…</p>
          </div>
        ) : docs.length === 0 ? (
          <div className="empty-state">
            <Trash2 size={40} />
            <p>Trash is empty</p>
            <p className="text-xs text-dim" style={{ marginTop: 4 }}>
              Deleted documents you own (or all deleted documents for Admins) appear here for 7 days before permanent removal.
            </p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Filename</th>
                  <th>Owner</th>
                  <th>Size</th>
                  <th>Deleted By</th>
                  <th>Auto-Purge</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {docs.map((doc) => {
                  const deletedBy = doc.deletedBy
                    ? (typeof doc.deletedBy === 'string' ? doc.deletedBy : (doc.deletedBy.name || doc.deletedBy.email))
                    : '—';
                  return (
                    <tr key={doc._id}>
                      <td>
                        <div style={{ fontWeight: 500 }}>{doc.filename}</div>
                        <div className="text-xs text-dim">
                          {doc.fileType.toUpperCase()} • {doc.versions.length} version(s)
                        </div>
                      </td>
                      <td className="text-sm text-muted">{getOwnerName(doc) || getOwnerEmail(doc)}</td>
                      <td className="text-sm text-muted">{formatBytes(doc.size)}</td>
                      <td className="text-xs text-muted">
                        <div>{deletedBy}</div>
                        <div className="text-dim">{doc.deletedAt ? formatDate(doc.deletedAt) : ''}</div>
                      </td>
                      <td>
                        <span className="badge badge-trash">
                          {doc.purgeAt ? timeUntil(doc.purgeAt) : '7d'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div className="flex gap-2" style={{ justifyContent: 'flex-end' }}>
                          <button
                            className="btn btn-xs btn-secondary"
                            onClick={() => handleDownload(doc)}
                            title="Download content"
                          >
                            <Download size={13} />
                          </button>
                          <button
                            className="btn btn-xs btn-primary"
                            onClick={() => handleRestore(doc)}
                          >
                            <RotateCcw size={13} /> Restore
                          </button>
                          <button
                            className="btn btn-xs btn-danger"
                            onClick={() => handlePermanentDelete(doc)}
                          >
                            <Trash2 size={13} /> Delete Forever
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
