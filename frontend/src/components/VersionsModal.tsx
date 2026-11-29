import { useState, useEffect } from 'react';
import { Download, Upload, Clock, FileSpreadsheet, AlertCircle } from 'lucide-react';
import { Modal } from './Modal';
import { downloadFile, get } from '../lib/api';
import type { Document } from '../lib/types';
import { formatBytes, formatDate } from '../lib/utils';

interface VersionsModalProps {
  doc: Document;
  canEditDoc: boolean;
  onClose: () => void;
  onUploadNewVersion: () => void;
}

interface CsvAnalysis {
  available: boolean;
  message?: string;
  rowCount?: number;
  columnCount?: number;
  columns?: string[];
}

export function VersionsModal({ doc, canEditDoc, onClose, onUploadNewVersion }: VersionsModalProps) {
  const [downloading, setDownloading] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [csvInfo, setCsvInfo] = useState<CsvAnalysis | null>(null);
  const [csvLoading, setCsvLoading] = useState(false);

  useEffect(() => {
    if (doc.fileType === 'csv' && !doc.deletedAt) {
      setCsvLoading(true);
      get<CsvAnalysis>(`/csv/${doc._id}/analyze`)
        .then(setCsvInfo)
        .catch(() => setCsvInfo({ available: false, message: 'Could not reach CSV service.' }))
        .finally(() => setCsvLoading(false));
    }
  }, [doc._id, doc.fileType, doc.deletedAt]);

  const handleDownload = async (versionNumber: number) => {
    setDownloading(versionNumber);
    setError(null);
    try {
      const base = doc.filename.replace(/\.[^/.]+$/, '');
      await downloadFile(
        `/documents/${doc._id}/download/${versionNumber}`,
        `${base}_v${versionNumber}.${doc.fileType}`
      );
    } catch (err: any) {
      setError(err.message || 'Download failed.');
    } finally {
      setDownloading(null);
    }
  };

  const sortedVersions = [...(doc.versions || [])].sort((a, b) => b.versionNumber - a.versionNumber);

  return (
    <Modal title={`Document Details – ${doc.filename}`} onClose={onClose}>
      <div className="text-xs text-muted mb-4 flex gap-4" style={{ flexWrap: 'wrap' }}>
        <span><strong>Created:</strong> {formatDate(doc.createdAt)}</span>
        <span><strong>Updated:</strong> {formatDate(doc.updatedAt)}</span>
      </div>

      {error && (
        <div className="alert alert-error flex items-center gap-2">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {doc.fileType === 'csv' && !doc.deletedAt && (
        <div className="card mb-4" style={{ background: 'var(--surface2)', padding: 14 }}>
          <div className="flex items-center gap-2 mb-2" style={{ fontWeight: 600, fontSize: '.85rem' }}>
            <FileSpreadsheet size={16} style={{ color: 'var(--success)' }} />
            <span>CSV Structure Inspection</span>
          </div>
          {csvLoading ? (
            <div className="text-xs text-muted flex items-center gap-2">
              <span className="spinner" /> Inspecting CSV…
            </div>
          ) : csvInfo?.available ? (
            <div className="text-xs">
              <div className="flex gap-4 mb-2">
                <span><strong>Rows:</strong> {csvInfo.rowCount}</span>
                <span><strong>Columns:</strong> {csvInfo.columnCount}</span>
              </div>
              <div>
                <strong>Column Names:</strong>{' '}
                <span className="text-muted">{csvInfo.columns?.join(', ') || 'None'}</span>
              </div>
            </div>
          ) : (
            <div className="text-xs text-dim">
              {csvInfo?.message || 'CSV analysis service unavailable.'}
            </div>
          )}
        </div>
      )}

      <div className="flex items-center justify-between mb-4">
        <span className="text-sm text-muted">
          Version History ({sortedVersions.length} {sortedVersions.length === 1 ? 'version' : 'versions'})
        </span>
        {canEditDoc && !doc.deletedAt && (
          <button className="btn btn-primary btn-sm" onClick={onUploadNewVersion}>
            <Upload size={14} /> Upload New Version
          </button>
        )}
      </div>

      {sortedVersions.length === 0 ? (
        <p className="text-sm text-dim">No version history available.</p>
      ) : (
        <div>
          {sortedVersions.map((v) => {
            const uploader = typeof v.uploadedBy === 'string'
              ? v.uploadedBy
              : `${v.uploadedBy.name || v.uploadedBy.email}`;
            const isCurrent = v.versionNumber === doc.currentVersion;
            return (
              <div key={v.versionNumber} className="version-row">
                <div>
                  <div className="flex items-center gap-2">
                    <span className={isCurrent ? 'version-current' : ''} style={{ fontWeight: 600 }}>
                      v{v.versionNumber}
                    </span>
                    {isCurrent && <span className="badge badge-csv">Latest</span>}
                    <span className="text-xs text-muted">{formatBytes(v.size)}</span>
                  </div>
                  <div className="text-xs text-dim flex items-center gap-2" style={{ marginTop: 2 }}>
                    <Clock size={12} />
                    <span>{formatDate(v.uploadedAt)}</span>
                    <span>by {uploader}</span>
                  </div>
                </div>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleDownload(v.versionNumber)}
                  disabled={downloading === v.versionNumber}
                >
                  {downloading === v.versionNumber ? <span className="spinner" /> : <Download size={14} />}
                  Download
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="modal-actions">
        <button className="btn btn-secondary" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}
