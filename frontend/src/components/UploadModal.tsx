import React, { useState, useRef } from 'react';
import { Upload, X, FileText, AlertCircle } from 'lucide-react';
import { Modal } from './Modal';
import { uploadFile } from '../lib/api';
import type { Document } from '../lib/types';
import { formatBytes } from '../lib/utils';

interface UploadModalProps {
  onClose: () => void;
  onSuccess: (doc: Document) => void;
  existingDoc?: Document | null; // if provided, uploads a new version
}

const MAX_SIZE = 5 * 1024 * 1024; // 5 MB
const ALLOWED_EXTS = ['pdf', 'csv', 'txt'];

export function UploadModal({ onClose, onSuccess, existingDoc }: UploadModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const validateAndSetFile = (f: File) => {
    setError(null);
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    if (!ALLOWED_EXTS.includes(ext)) {
      setError(`Invalid file type ".${ext}". Only PDF, CSV, and TXT files are allowed.`);
      setFile(null);
      return;
    }
    if (f.size > MAX_SIZE) {
      setError(`File is too large (${formatBytes(f.size)}). Maximum allowed size is 5 MB.`);
      setFile(null);
      return;
    }
    if (existingDoc && ext !== existingDoc.fileType) {
      setError(`New version must be a .${existingDoc.fileType} file to match "${existingDoc.filename}".`);
      setFile(null);
      return;
    }
    setFile(f);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files?.[0]) {
      validateAndSetFile(e.dataTransfer.files[0]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setUploading(true);
    setError(null);

    try {
      const fd = new FormData();
      if (existingDoc) {
        fd.append('documentId', existingDoc._id);
      }
      fd.append('document', file);
      const doc = await uploadFile<Document>('/documents/upload', fd);
      onSuccess(doc);
    } catch (err: any) {
      setError(err.message || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <Modal
      title={existingDoc ? `Upload New Version – ${existingDoc.filename}` : 'Upload Document'}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit}>
        {error && (
          <div className="alert alert-error flex items-center gap-2">
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        <div
          className={`dropzone ${dragOver ? 'drag-over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          onClick={() => inputRef.current?.click()}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.csv,.txt"
            onChange={(e) => { if (e.target.files?.[0]) validateAndSetFile(e.target.files[0]); }}
          />
          <Upload size={28} style={{ color: 'var(--accent)', marginBottom: 8 }} />
          {file ? (
            <div>
              <div className="flex items-center justify-between" style={{ justifyContent: 'center', gap: 8 }}>
                <FileText size={16} />
                <strong>{file.name}</strong>
                <button
                  type="button"
                  className="btn btn-xs btn-ghost"
                  onClick={(e) => { e.stopPropagation(); setFile(null); }}
                >
                  <X size={12} />
                </button>
              </div>
              <div className="text-xs text-muted" style={{ marginTop: 4 }}>{formatBytes(file.size)}</div>
            </div>
          ) : (
            <div>
              <p style={{ fontWeight: 500 }}>Click or drag a file here to upload</p>
              <p className="text-xs text-dim" style={{ marginTop: 4 }}>
                {existingDoc
                  ? `Must be .${existingDoc.fileType.toUpperCase()} • Max 5 MB (will become v${existingDoc.currentVersion + 1})`
                  : 'PDF, CSV, or TXT • Max 5 MB'}
              </p>
            </div>
          )}
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={uploading}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={!file || uploading}>
            {uploading ? <><span className="spinner" /> Uploading…</> : existingDoc ? 'Upload Version' : 'Upload'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
