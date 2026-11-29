import type { AuthUser } from './types';

const KEY = 'docws_auth';

export function saveAuth(token: string, user: AuthUser) {
  localStorage.setItem('token', token);
  localStorage.setItem(KEY, JSON.stringify(user));
}

export function loadAuth(): { token: string | null; user: AuthUser | null } {
  const token = localStorage.getItem('token');
  const raw = localStorage.getItem(KEY);
  let user: AuthUser | null = null;
  if (raw) {
    try { user = JSON.parse(raw); } catch { /* ignore */ }
  }
  return { token, user };
}

export function clearAuth() {
  localStorage.removeItem('token');
  localStorage.removeItem(KEY);
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

export function formatDate(d: string | Date): string {
  return new Date(d).toLocaleString('en-US', {
    year: 'numeric', month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

export function timeUntil(d: string | Date): string {
  const diff = new Date(d).getTime() - Date.now();
  if (diff <= 0) return 'Expired';
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m left`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m left`;
  return `${Math.floor(hrs / 24)}d left`;
}

export function getOwnerId(doc: { owner: { _id: string } | string }): string {
  return typeof doc.owner === 'string' ? doc.owner : doc.owner._id;
}

export function getOwnerEmail(doc: { owner: { _id: string; email: string } | string }): string {
  return typeof doc.owner === 'string' ? doc.owner : doc.owner.email;
}

export function getOwnerName(doc: { owner: { _id: string; name: string } | string }): string {
  return typeof doc.owner === 'string' ? doc.owner : doc.owner.name;
}
