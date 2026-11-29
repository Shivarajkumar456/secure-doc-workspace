import { useEffect, useState, useRef } from 'react';
import { Clock, FileText, AlertTriangle, ShieldAlert } from 'lucide-react';
import { get } from '../lib/api';
import { formatBytes, timeUntil } from '../lib/utils';

interface ShareMetadata {
  filename: string;
  fileType: 'pdf' | 'csv' | 'txt';
  size: number;
  currentVersion: number;
  expiresAt: string;
  label?: string;
}

export function PublicSharePage({ token }: { token: string }) {
  const [meta, setMeta] = useState<ShareMetadata | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState<'expired' | 'not_found' | null>(null);
  const [countdown, setCountdown] = useState('');
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      try {
        const data = await get<ShareMetadata>(`/share/public/${token}/metadata`, true);
        if (cancelled) return;
        setMeta(data);
        setCountdown(timeUntil(data.expiresAt));

        // If txt or csv, fetch text content to render inline in a read-only viewer
        if (data.fileType === 'txt' || data.fileType === 'csv') {
          const res = await fetch(`/api/share/public/${token}/stream`, { cache: 'no-store' });
          if (res.status === 410) {
            if (!cancelled) setErrorState('expired');
            return;
          }
          if (!res.ok) {
            if (!cancelled) setErrorState('not_found');
            return;
          }
          const txt = await res.text();
          if (!cancelled) setTextContent(txt);
        }
      } catch (err: any) {
        if (cancelled) return;
        if (err.message?.toLowerCase().includes('expired') || err.message?.toLowerCase().includes('no longer')) {
          setErrorState('expired');
        } else {
          setErrorState('not_found');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();

    return () => { cancelled = true; };
  }, [token]);

  // Live expiration watcher: updates countdown every second AND revokes view immediately when time runs out
  useEffect(() => {
    if (!meta || errorState) return;

    const checkExpiry = async () => {
      const remaining = new Date(meta.expiresAt).getTime() - Date.now();
      if (remaining <= 0) {
        setErrorState('expired');
        setTextContent(null);
        setMeta(null);
        if (timerRef.current) clearInterval(timerRef.current);
        return;
      }
      setCountdown(timeUntil(meta.expiresAt));
    };

    timerRef.current = window.setInterval(checkExpiry, 1000);

    // Also poll server every 15s to detect early revocation
    const revokePoll = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/share/public/${token}/metadata`, { cache: 'no-store' });
        if (res.status === 410 || res.status === 404) {
          setErrorState('expired');
          setTextContent(null);
          setMeta(null);
        }
      } catch { /* ignore network hiccup */ }
    }, 15000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      clearInterval(revokePoll);
    };
  }, [meta, errorState, token]);

  if (loading) {
    return (
      <div className="login-wrap">
        <div className="card" style={{ padding: 40, textAlign: 'center' }}>
          <span className="spinner" />
          <p className="text-muted mt-4">Loading shared document…</p>
        </div>
      </div>
    );
  }

  if (errorState === 'expired') {
    return (
      <div className="login-wrap">
        <div className="card" style={{ padding: 40, maxWidth: 440, textAlign: 'center' }}>
          <AlertTriangle size={40} style={{ color: 'var(--warning)', marginBottom: 14 }} />
          <h2 style={{ marginBottom: 8 }}>Link Expired</h2>
          <p className="text-muted text-sm">
            This temporary share link has expired or been revoked by the owner. You no longer have access to view this document.
          </p>
        </div>
      </div>
    );
  }

  if (errorState === 'not_found' || !meta) {
    return (
      <div className="login-wrap">
        <div className="card" style={{ padding: 40, maxWidth: 440, textAlign: 'center' }}>
          <ShieldAlert size={40} style={{ color: 'var(--danger)', marginBottom: 14 }} />
          <h2 style={{ marginBottom: 8 }}>Link Not Found</h2>
          <p className="text-muted text-sm">
            This share link is invalid or no longer exists.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', padding: 24, maxWidth: 1000, margin: '0 auto' }}>
      <div className="card mb-4 flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div className="flex items-center gap-3">
          <FileText size={22} style={{ color: 'var(--accent)' }} />
          <div>
            <div style={{ fontWeight: 700 }}>{meta.filename}</div>
            <div className="text-xs text-muted">
              {meta.fileType.toUpperCase()} • {formatBytes(meta.size)} • v{meta.currentVersion}
              {meta.label ? ` • ${meta.label}` : ''}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="badge badge-view">View Only</span>
          <span className="badge badge-admin flex items-center gap-1">
            <Clock size={12} /> {countdown}
          </span>
        </div>
      </div>

      <div className="card" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 500 }}>
        {meta.fileType === 'pdf' ? (
          <iframe
            src={`/api/share/public/${token}/stream#toolbar=0`}
            title={meta.filename}
            style={{ width: '100%', flex: 1, minHeight: 600, border: 'none', borderRadius: 6, background: '#fff' }}
          />
        ) : (
          <pre
            style={{
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              fontFamily: 'monospace',
              fontSize: '.875rem',
              lineHeight: 1.6,
              color: 'var(--text)',
              userSelect: 'none',
            }}
          >
            {textContent}
          </pre>
        )}
      </div>
    </div>
  );
}
