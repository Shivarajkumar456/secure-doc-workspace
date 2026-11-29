import { useState, useEffect, useCallback } from 'react';
import {
  Search, Upload, Download, Share2, Trash2, History, FileText, AlertCircle, RefreshCw
} from 'lucide-react';
import { get, del, downloadFile } from '../lib/api';
import type { Document } from '../lib/types';
import { useAuth } from '../hooks/useAuth';
import { formatBytes, formatDate, getOwnerId, getOwnerName, getOwnerEmail } from '../lib/utils';
import { UploadModal } from '../components/UploadModal';
import { VersionsModal } from '../components/VersionsModal';
import { ShareModal } from '../components/ShareModal';

export function DocumentsPage() {
  const { user, refreshUser } = useAuth();
  const [docs, setDocs] = useState<Document[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [fileType, setFileType] = useState('');

  const [showUpload, setShowUpload] = useState(false);
  const [versionTarget, setVersionTarget] = useState<Document | null>(null);
  const [versionsModalDoc, setVersionsModalDoc] = useState<Document | null>(null);
  const [shareModalDoc, setShareModalDoc] = useState<Document | null>(null);

  const fetchDocs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (fileType) params.set('fileType', fileType);
      const q = params.toString() ? `?${params.toString()}` : '';
      const data = await get<Document[]>(`/documents${q}`);
      setDocs(data);
    } catch (err: any) {
      setError(err.message || 'Failed to load documents.');
    } finally {
      setLoading(false);
    }
  }, [search, fileType]);

  useEffect(() => {
    const t = setTimeout(fetchDocs, 200);
    return () => clearTimeout(t);
  }, [fetchDocs]);

  const handleSoftDelete = async (doc: Document) => {
    if (!confirm(`Move "${doc.filename}" to trash?`)) return;
    try {
      await del(`/documents/${doc._id}`);
      await fetchDocs();
    } catch (err: any) {
      setError(err.message || 'Failed to delete document.');
    }
  };

  const handleDownloadLatest = async (doc: Document) => {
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

  const canUpload = user?.role === 'admin' || user?.role === 'editor';

  const isOwnerOrAdmin = (doc: Document) => {
    if (!user) return false;
    return user.role === 'admin' || getOwnerId(doc) === user.id;
  };

  const canEditDoc = (doc: Document) => {
    if (!user || user.role === 'viewer' || doc.deletedAt) return false;
    if (isOwnerOrAdmin(doc)) return true;
    // Check direct user share with edit
    return doc.sharedWith?.some(s => {
      const uid = typeof s.user === 'string' ? s.user : s.user?._id;
      return uid === user.id && s.access === 'edit';
    }) ?? false;
  };

  const canShareDoc = (doc: Document) => {
    if (!user || user.role === 'viewer' || doc.deletedAt) return false;
    if (isOwnerOrAdmin(doc)) return true;
    return canEditDoc(doc);
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6" style={{ flexWrap: 'wrap', gap: 12 }}>
        <h1 className="page-title" style={{ marginBottom: 0 }}>
          Documents <small>{docs.length} {docs.length === 1 ? 'file' : 'files'}</small>
        </h1>
        <div className="flex gap-2">
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => { refreshUser(); fetchDocs(); }}
            title="Refresh"
          >
            <RefreshCw size={14} /> Refresh
          </button>
          {canUpload && (
            <button className="btn btn-primary" onClick={() => { setVersionTarget(null); setShowUpload(true); }}>
              <Upload size={16} /> Upload Document
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="alert alert-error flex items-center gap-2">
          <AlertCircle size={16} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      <div className="filter-bar">
        <div className="search-input" style={{ position: 'relative' }}>
          <Search size={15} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-dim)' }} />
          <input
            type="text"
            placeholder="Search by filename…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ paddingLeft: 36 }}
          />
        </div>
        <select
          value={fileType}
          onChange={(e) => setFileType(e.target.value)}
          style={{ width: 150 }}
        >
          <option value="">All types</option>
          <option value="pdf">PDF</option>
          <option value="csv">CSV</option>
          <option value="txt">TXT</option>
        </select>
      </div>

      <div className="card" style={{ padding: 0 }}>
        {loading ? (
          <div style={{ padding: 48, textAlign: 'center' }}>
            <span className="spinner" />
            <p className="text-muted text-sm mt-4">Loading documents…</p>
          </div>
        ) : docs.length === 0 ? (
          <div className="empty-state">
            <FileText size={40} />
            <p>No documents found</p>
            <p className="text-xs text-dim" style={{ marginTop: 4 }}>
              {canUpload ? 'Upload a PDF, CSV, or TXT file to get started.' : 'Documents shared with you will appear here.'}
            </p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Filename</th>
                  <th>Type</th>
                  <th>Owner</th>
                  <th>Size</th>
                  <th>Version</th>
                  <th>Updated</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {docs.map((doc) => {
                  const deleted = !!doc.deletedAt;
                  const deletedByName = doc.deletedBy
                    ? (typeof doc.deletedBy === 'string' ? doc.deletedBy : (doc.deletedBy.name || doc.deletedBy.email))
                    : 'Unknown';

                  return (
                    <tr key={doc._id} className={deleted ? 'doc-deleted' : ''}>
                      <td>
                        <div style={{ fontWeight: 500 }}>{doc.filename}</div>
                        {deleted && (
                          <div className="text-xs" style={{ color: 'var(--danger)' }}>
                            Deleted by {deletedByName} on {formatDate(doc.deletedAt!)}
                          </div>
                        )}
                      </td>
                      <td>
                        <span className={`badge badge-${doc.fileType}`}>{doc.fileType.toUpperCase()}</span>
                      </td>
                      <td className="text-sm text-muted">
                        {getOwnerName(doc) || getOwnerEmail(doc)}
                      </td>
                      <td className="text-sm text-muted">
                        {deleted ? '—' : formatBytes(doc.size)}
                      </td>
                      <td className="text-sm">
                        {deleted ? (
                          <span className="badge badge-trash">Trashed</span>
                        ) : (
                          <span className="text-muted">v{doc.currentVersion}</span>
                        )}
                      </td>
                      <td className="text-xs text-dim">{formatDate(doc.updatedAt)}</td>
                      <td style={{ textAlign: 'right' }}>
                        {deleted ? (
                          <span className="text-xs text-dim">Unavailable (in trash)</span>
                        ) : (
                          <div className="flex gap-2" style={{ justifyContent: 'flex-end' }}>
                            <button
                              className="btn btn-xs btn-secondary"
                              onClick={() => handleDownloadLatest(doc)}
                              title="Download latest version"
                            >
                              <Download size={13} />
                            </button>
                            <button
                              className="btn btn-xs btn-secondary"
                              onClick={() => setVersionsModalDoc(doc)}
                              title="Versions & Details"
                            >
                              <History size={13} />
                            </button>
                            {canShareDoc(doc) && (
                              <button
                                className="btn btn-xs btn-secondary"
                                onClick={() => setShareModalDoc(doc)}
                                title="Share"
                              >
                                <Share2 size={13} />
                              </button>
                            )}
                            {isOwnerOrAdmin(doc) && (
                              <button
                                className="btn btn-xs btn-danger"
                                onClick={() => handleSoftDelete(doc)}
                                title="Move to Trash"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showUpload && (
        <UploadModal
          existingDoc={versionTarget}
          onClose={() => { setShowUpload(false); setVersionTarget(null); }}
          onSuccess={() => {
            setShowUpload(false);
            setVersionTarget(null);
            fetchDocs();
          }}
        />
      )}

      {versionsModalDoc && (
        <VersionsModal
          doc={versionsModalDoc}
          canEditDoc={canEditDoc(versionsModalDoc)}
          onClose={() => setVersionsModalDoc(null)}
          onUploadNewVersion={() => {
            setVersionTarget(versionsModalDoc);
            setVersionsModalDoc(null);
            setShowUpload(true);
          }}
        />
      )}

      {shareModalDoc && (
        <ShareModal
          doc={shareModalDoc}
          isOwnerOrAdmin={isOwnerOrAdmin(shareModalDoc)}
          onClose={() => setShareModalDoc(null)}
          onUpdated={(updated) => {
            setShareModalDoc(updated);
            setDocs(prev => prev.map(d => d._id === updated._id ? updated : d));
          }}
        />
      )}
    </div>
  );
}
