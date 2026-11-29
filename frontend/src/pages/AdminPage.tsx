import React, { useState, useEffect, useCallback } from 'react';
import { Shield, Users, Activity, Plus, Trash2, UserPlus, UserMinus, AlertCircle } from 'lucide-react';
import { get, post, put, del } from '../lib/api';
import type { User, Group, AuditLog } from '../lib/types';
import { formatDate } from '../lib/utils';
import { useAuth } from '../hooks/useAuth';

export function AdminPage() {
  const { user: currentUser, refreshUser } = useAuth();
  const [tab, setTab] = useState<'users' | 'groups' | 'audit'>('users');
  const [users, setUsers] = useState<User[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [newGroupName, setNewGroupName] = useState('');
  const [memberPick, setMemberPick] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [u, g, a] = await Promise.all([
        get<User[]>('/admin/users'),
        get<Group[]>('/admin/groups'),
        get<{ logs: AuditLog[] }>('/admin/audit-logs?limit=50'),
      ]);
      setUsers(u);
      setGroups(g);
      setLogs(a.logs);
    } catch (err: any) {
      setError(err.message || 'Failed to load admin data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRoleChange = async (userId: string, role: string) => {
    setError(null);
    setSuccess(null);
    try {
      const updated = await put<User>(`/admin/users/${userId}/role`, { role });
      setUsers(prev => prev.map(u => u._id === userId ? updated : u));
      setSuccess(`Updated ${updated.name}'s role to "${role}". Takes effect immediately.`);
      if (userId === currentUser?.id) {
        await refreshUser();
      }
    } catch (err: any) {
      setError(err.message || 'Failed to change role.');
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    setError(null);
    try {
      const created = await post<Group>('/admin/groups', { name: newGroupName.trim() });
      setGroups(prev => [...prev, created]);
      setNewGroupName('');
    } catch (err: any) {
      setError(err.message || 'Failed to create group.');
    }
  };

  const handleDeleteGroup = async (groupId: string) => {
    if (!confirm('Delete this group?')) return;
    setError(null);
    try {
      await del(`/admin/groups/${groupId}`);
      setGroups(prev => prev.filter(g => g._id !== groupId));
    } catch (err: any) {
      setError(err.message || 'Failed to delete group.');
    }
  };

  const handleAddMember = async (groupId: string) => {
    const userId = memberPick[groupId];
    if (!userId) return;
    setError(null);
    try {
      const updated = await post<Group>(`/admin/groups/${groupId}/members`, { userId });
      setGroups(prev => prev.map(g => g._id === groupId ? updated : g));
      setMemberPick(prev => ({ ...prev, [groupId]: '' }));
    } catch (err: any) {
      setError(err.message || 'Failed to add member.');
    }
  };

  const handleRemoveMember = async (groupId: string, userId: string) => {
    setError(null);
    try {
      const updated = await del<Group>(`/admin/groups/${groupId}/members/${userId}`);
      setGroups(prev => prev.map(g => g._id === groupId ? updated : g));
    } catch (err: any) {
      setError(err.message || 'Failed to remove member.');
    }
  };

  return (
    <div>
      <h1 className="page-title">Admin Console</h1>

      <div className="flex gap-2 mb-6">
        <button className={`btn btn-sm ${tab === 'users' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('users')}>
          <Shield size={14} /> Users & Roles
        </button>
        <button className={`btn btn-sm ${tab === 'groups' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('groups')}>
          <Users size={14} /> Groups
        </button>
        <button className={`btn btn-sm ${tab === 'audit' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => { setTab('audit'); loadAll(); }}>
          <Activity size={14} /> Audit Log
        </button>
      </div>

      {error && (
        <div className="alert alert-error flex items-center gap-2">
          <AlertCircle size={16} /> <span>{error}</span>
        </div>
      )}
      {success && <div className="alert alert-success">{success}</div>}

      {loading ? (
        <div style={{ padding: 48, textAlign: 'center' }}><span className="spinner" /></div>
      ) : (
        <>
          {tab === 'users' && (
            <div className="card" style={{ padding: 0 }}>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Current Role</th>
                      <th>Change Role</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u._id}>
                        <td style={{ fontWeight: 500 }}>{u.name}</td>
                        <td className="text-sm text-muted">{u.email}</td>
                        <td><span className={`badge badge-${u.role}`}>{u.role}</span></td>
                        <td style={{ width: 180 }}>
                          <select
                            value={u.role}
                            onChange={(e) => handleRoleChange(u._id, e.target.value)}
                          >
                            <option value="admin">admin</option>
                            <option value="editor">editor</option>
                            <option value="viewer">viewer</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'groups' && (
            <div>
              <form onSubmit={handleCreateGroup} className="card mb-4 flex gap-2">
                <input
                  type="text"
                  placeholder="New group name (e.g. Finance, Engineering)…"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  style={{ flex: 1 }}
                />
                <button type="submit" className="btn btn-primary">
                  <Plus size={15} /> Create Group
                </button>
              </form>

              {groups.length === 0 ? (
                <div className="card empty-state">
                  <Users size={36} />
                  <p>No groups created yet</p>
                </div>
              ) : (
                <div className="flex flex-col gap-4">
                  {groups.map((g) => (
                    <div key={g._id} className="card">
                      <div className="card-header">
                        <div className="card-title">{g.name} <span className="text-xs text-muted">({g.members.length} members)</span></div>
                        <button className="btn btn-xs btn-danger" onClick={() => handleDeleteGroup(g._id)}>
                          <Trash2 size={13} /> Delete Group
                        </button>
                      </div>

                      <div className="flex gap-2 mb-4">
                        <select
                          value={memberPick[g._id] || ''}
                          onChange={(e) => setMemberPick(prev => ({ ...prev, [g._id]: e.target.value }))}
                          style={{ flex: 1 }}
                        >
                          <option value="">Add user to {g.name}…</option>
                          {users
                            .filter(u => !g.members.some(m => m._id === u._id))
                            .map(u => (
                              <option key={u._id} value={u._id}>{u.name} ({u.email})</option>
                            ))}
                        </select>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleAddMember(g._id)}
                          disabled={!memberPick[g._id]}
                        >
                          <UserPlus size={14} /> Add
                        </button>
                      </div>

                      {g.members.length === 0 ? (
                        <p className="text-xs text-dim">No members in this group.</p>
                      ) : (
                        <div className="flex flex-col gap-2">
                          {g.members.map((m) => (
                            <div key={m._id} className="share-entry">
                              <div className="flex items-center gap-2">
                                <span className="text-sm">{m.name}</span>
                                <span className="text-xs text-dim">{m.email}</span>
                                <span className={`badge badge-${m.role}`}>{m.role}</span>
                              </div>
                              <button
                                className="btn btn-xs btn-ghost"
                                onClick={() => handleRemoveMember(g._id, m._id)}
                                title="Remove from group"
                              >
                                <UserMinus size={13} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'audit' && (
            <div className="card" style={{ padding: 0 }}>
              {logs.length === 0 ? (
                <div className="empty-state">
                  <Activity size={36} />
                  <p>No audit events recorded yet</p>
                </div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Timestamp</th>
                        <th>Actor</th>
                        <th>Action</th>
                        <th>Resource</th>
                        <th>Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {logs.map((l) => (
                        <tr key={l._id}>
                          <td className="text-xs text-dim">{formatDate(l.createdAt)}</td>
                          <td className="text-sm">{l.actorEmail || 'System / Public'}</td>
                          <td><span className="badge badge-view">{l.action}</span></td>
                          <td className="text-xs text-muted">{l.resourceType}</td>
                          <td className="text-xs text-dim" style={{ maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {l.meta ? JSON.stringify(l.meta) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
