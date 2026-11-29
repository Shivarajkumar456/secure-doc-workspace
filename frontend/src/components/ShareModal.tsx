import React, { useState, useEffect } from 'react';
import { UserPlus, Users, Link2, Trash2, Copy, Check, AlertCircle } from 'lucide-react';
import { Modal } from './Modal';
import { get, post, del } from '../lib/api';
import type { Document, User, Group, ShareLink } from '../lib/types';
import { timeUntil } from '../lib/utils';
import { useAuth } from '../hooks/useAuth';

interface ShareModalProps {
  doc: Document;
  isOwnerOrAdmin: boolean;
  onClose: () => void;
  onUpdated: (doc: Document) => void;
}

export function ShareModal({ doc, isOwnerOrAdmin, onClose, onUpdated }: ShareModalProps) {
  const { user } = useAuth();
  const [tab, setTab] = useState<'people' | 'links'>('people');
  const [users, setUsers] = useState<User[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [links, setLinks] = useState<ShareLink[]>([]);

  const [shareWithType, setShareWithType] = useState<'user' | 'group'>('user');
  const [shareWithId, setShareWithId] = useState('');
  const [access, setAccess] = useState<'view' | 'edit'>('view');

  const [duration, setDuration] = useState('1h');
  const [linkLabel, setLinkLabel] = useState('');
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isEditorOnly = user?.role === 'editor';

  useEffect(() => {
    // Load users & groups if admin; otherwise we still need a user list?
    // Let's check: only admin has /api/admin/users. If editor shares, we can either allow /api/documents/share-targets or admin endpoint.
    // Let's fetch users/groups from /api/documents/share-targets (we'll add this safe endpoint!) or fallback gracefully.
    get<{ users: User[]; groups: Group[] }>('/documents/meta/share-targets')
      .then((data) => {
        setUsers(data.users);
        setGroups(data.groups);
      })
      .catch(() => { /* ignore */ });

    if (isOwnerOrAdmin) {
      get<ShareLink[]>(`/documents/${doc._id}/links`)
        .then(setLinks)
        .catch(() => { /* ignore */ });
    }
  }, [doc._id, isOwnerOrAdmin]);

  const handleShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shareWithId) return;
    setLoading(true);
    setError(null);
    try {
      const updated = await post<Document>(`/documents/${doc._id}/share`, {
        shareWithId,
        shareWithType,
        access: isEditorOnly ? 'view' : access,
      });
      onUpdated(updated);
      setShareWithId('');
    } catch (err: any) {
      setError(err.message || 'Failed to share document.');
    } finally {
      setLoading(false);
    }
  };

  const handleUnshare = async (id: string, type: 'user' | 'group') => {
    setError(null);
    try {
      const updated = await post<Document>(`/documents/${doc._id}/unshare`, {
        unshareWithId: id,
        unshareWithType: type,
      });
      onUpdated(updated);
    } catch (err: any) {
      setError(err.message || 'Failed to remove access.');
    }
  };

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const created = await post<ShareLink>(`/documents/${doc._id}/link`, {
        duration,
        label: linkLabel,
      });
      setLinks(prev => [created, ...prev]);
      setLinkLabel('');
    } catch (err: any) {
      setError(err.message || 'Failed to create link.');
    } finally {
      setLoading(false);
    }
  };

  const handleRevokeLink = async (linkId: string) => {
    setError(null);
    try {
      await del(`/documents/links/${linkId}`);
      setLinks(prev => prev.filter(l => l._id !== linkId));
    } catch (err: any) {
      setError(err.message || 'Failed to revoke link.');
    }
  };

  const copyLink = (token: string) => {
    const url = `${window.location.origin}/share/${token}`;
    navigator.clipboard.writeText(url);
    setCopiedToken(token);
    setTimeout(() => setCopiedToken(null), 2000);
  };

  return (
    <Modal title={`Share – ${doc.filename}`} onClose={onClose}>
      <div className="flex gap-2 mb-4" style={{ borderBottom: '1px solid var(--border)', paddingBottom: 10 }}>
        <button
          className={`btn btn-sm ${tab === 'people' ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => setTab('people')}
        >
          <UserPlus size={14} /> Users & Groups
        </button>
        {isOwnerOrAdmin && (
          <button
            className={`btn btn-sm ${tab === 'links' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setTab('links')}
          >
            <Link2 size={14} /> Temporary Links ({links.length})
          </button>
        )}
      </div>

      {error && (
        <div className="alert alert-error flex items-center gap-2">
          <AlertCircle size={16} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      {tab === 'people' && (
        <div>
          <form onSubmit={handleShare} className="mb-4">
            <div className="flex gap-2 mb-2">
              <select
                value={shareWithType}
                onChange={(e) => { setShareWithType(e.target.value as 'user' | 'group'); setShareWithId(''); }}
                style={{ width: 110 }}
              >
                <option value="user">User</option>
                <option value="group">Group</option>
              </select>

              <select
                value={shareWithId}
                onChange={(e) => setShareWithId(e.target.value)}
                required
                style={{ flex: 1 }}
              >
                <option value="">Select {shareWithType}…</option>
                {shareWithType === 'user'
                  ? users.filter(u => u._id !== user?.id).map(u => (
                      <option key={u._id} value={u._id}>
                        {u.name} ({u.email}) [{u.role}]
                      </option>
                    ))
                  : groups.map(g => (
                      <option key={g._id} value={g._id}>
                        {g.name} ({g.members.length} members)
                      </option>
                    ))}
              </select>

              <select
                value={isEditorOnly ? 'view' : access}
                onChange={(e) => setAccess(e.target.value as 'view' | 'edit')}
                disabled={isEditorOnly}
                style={{ width: 115 }}
                title={isEditorOnly ? 'Editors can only grant View access' : ''}
              >
                <option value="view">Can view</option>
                {!isEditorOnly && <option value="edit">Can edit</option>}
              </select>
            </div>
            {isEditorOnly && (
              <p className="text-xs text-dim mb-2">As an Editor, you can only grant view-only access.</p>
            )}
            <button type="submit" className="btn btn-primary btn-sm" disabled={loading || !shareWithId}>
              {loading ? <span className="spinner" /> : <UserPlus size={14} />}
              Grant Access
            </button>
          </form>

          <div className="text-xs text-muted mb-2" style={{ fontWeight: 600 }}>CURRENTLY SHARED WITH</div>
          {(!doc.sharedWith || doc.sharedWith.length === 0) ? (
            <p className="text-sm text-dim">Not shared with anyone yet.</p>
          ) : (
            doc.sharedWith.map((entry, idx) => {
              const isUser = !!entry.user;
              const targetId = isUser
                ? (typeof entry.user === 'string' ? entry.user : entry.user!._id)
                : (typeof entry.group === 'string' ? entry.group : entry.group!._id);
              const label = isUser
                ? (typeof entry.user === 'string' ? entry.user : `${entry.user!.name} (${entry.user!.email})`)
                : (typeof entry.group === 'string' ? entry.group : `Group: ${entry.group!.name}`);

              return (
                <div key={idx} className="share-entry">
                  <div className="flex items-center gap-2">
                    {isUser ? <UserPlus size={14} /> : <Users size={14} />}
                    <span className="text-sm">{label}</span>
                    <span className={`badge ${entry.access === 'edit' ? 'badge-edit' : 'badge-view'}`}>
                      {entry.access === 'edit' ? 'Can edit' : 'Can view'}
                    </span>
                  </div>
                  <button
                    className="btn btn-xs btn-ghost"
                    onClick={() => handleUnshare(targetId, isUser ? 'user' : 'group')}
                    title="Remove access"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'links' && isOwnerOrAdmin && (
        <div>
          <form onSubmit={handleCreateLink} className="mb-4">
            <div className="flex gap-2 mb-2">
              <select value={duration} onChange={(e) => setDuration(e.target.value)} style={{ width: 140 }}>
                <option value="1m">1 minute (test)</option>
                <option value="15m">15 minutes</option>
                <option value="1h">1 hour</option>
                <option value="24h">24 hours</option>
                <option value="7d">7 days</option>
              </select>
              <input
                type="text"
                placeholder="Optional label (e.g. Client Review)"
                value={linkLabel}
                onChange={(e) => setLinkLabel(e.target.value)}
                style={{ flex: 1 }}
              />
            </div>
            <button type="submit" className="btn btn-primary btn-sm" disabled={loading}>
              <Link2 size={14} /> Create View-Only Link
            </button>
          </form>

          <div className="text-xs text-muted mb-2" style={{ fontWeight: 600 }}>ACTIVE SHARE LINKS</div>
          {links.length === 0 ? (
            <p className="text-sm text-dim">No active temporary links for this document.</p>
          ) : (
            links.map((link) => (
              <div key={link._id} className="share-entry">
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="flex items-center gap-2">
                    <span className="text-sm" style={{ fontWeight: 500 }}>
                      {link.label || 'View-only link'}
                    </span>
                    <span className="badge badge-view">{timeUntil(link.expiresAt)}</span>
                  </div>
                  <div className="text-xs text-dim truncate" style={{ marginTop: 2 }}>
                    {window.location.origin}/share/{link.token}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    className="btn btn-xs btn-secondary"
                    onClick={() => copyLink(link.token)}
                    title="Copy link"
                  >
                    {copiedToken === link.token ? <Check size={13} /> : <Copy size={13} />}
                    {copiedToken === link.token ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    className="btn btn-xs btn-danger"
                    onClick={() => handleRevokeLink(link._id)}
                    title="Revoke link early"
                  >
                    Revoke
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      <div className="modal-actions">
        <button className="btn btn-secondary" onClick={onClose}>Done</button>
      </div>
    </Modal>
  );
}
