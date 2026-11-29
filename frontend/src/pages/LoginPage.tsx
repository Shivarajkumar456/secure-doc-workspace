import React, { useState } from 'react';
import { Lock, AlertCircle } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';

const DEMO_USERS = [
  { name: 'Alice', role: 'Admin', email: 'alice@demo.com', password: 'password123', badge: 'badge-admin' },
  { name: 'Bob', role: 'Editor', email: 'bob@demo.com', password: 'password123', badge: 'badge-editor' },
  { name: 'Charlie', role: 'Editor', email: 'charlie@demo.com', password: 'password123', badge: 'badge-editor' },
  { name: 'David', role: 'Viewer', email: 'david@demo.com', password: 'password123', badge: 'badge-viewer' },
];

export function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await login(email, password);
    } catch (err: any) {
      setError(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const fillDemo = (demoEmail: string, demoPass: string) => {
    setEmail(demoEmail);
    setPassword(demoPass);
    setError(null);
  };

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="login-logo">
          DataStride <span>Workspace</span>
        </div>
        <p className="login-subtitle">Sign in to access your secure document workspace.</p>

        {error && (
          <div className="alert alert-error flex items-center gap-2">
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@demo.com"
              required
              autoFocus
            />
          </div>

          <div className="form-group">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
            />
          </div>

          <button type="submit" className="btn btn-primary w-full" style={{ justifyContent: 'center' }} disabled={loading}>
            {loading ? <><span className="spinner" /> Signing in…</> : <><Lock size={15} /> Sign In</>}
          </button>
        </form>

        <div style={{ marginTop: 24, paddingTop: 18, borderTop: '1px solid var(--border)' }}>
          <div className="text-xs text-muted mb-2" style={{ fontWeight: 600 }}>DEMO ACCOUNTS (click to fill)</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {DEMO_USERS.map((u) => (
              <button
                key={u.email}
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ justifyContent: 'space-between' }}
                onClick={() => fillDemo(u.email, u.password)}
              >
                <span>{u.name}</span>
                <span className={`badge ${u.badge}`}>{u.role}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
