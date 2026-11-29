import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import type { AuthUser } from '../lib/types';
import { saveAuth, loadAuth, clearAuth } from '../lib/utils';
import { post, get } from '../lib/api';

interface AuthCtx {
  user: AuthUser | null;
  token: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    const { token: t, user: u } = loadAuth();
    if (t && u) {
      setToken(t);
      setUser(u);
      // Verify token + get fresh role
      get<{ _id: string; name: string; email: string; role: AuthUser['role'] }>('/auth/me')
        .then(fresh => {
          const freshUser: AuthUser = { id: fresh._id, name: fresh.name, email: fresh.email, role: fresh.role };
          setUser(freshUser);
          saveAuth(t, freshUser);
        })
        .catch(() => {
          clearAuth();
          setUser(null);
          setToken(null);
        });
    }
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await post<{ token: string; user: AuthUser }>('/auth/login', { email, password }, true);
    saveAuth(res.token, res.user);
    setToken(res.token);
    setUser(res.user);
  }, []);

  const logout = useCallback(() => {
    clearAuth();
    setUser(null);
    setToken(null);
  }, []);

  const refreshUser = useCallback(async () => {
    if (!token) return;
    const fresh = await get<{ _id: string; name: string; email: string; role: AuthUser['role'] }>('/auth/me');
    const freshUser: AuthUser = { id: fresh._id, name: fresh.name, email: fresh.email, role: fresh.role };
    setUser(freshUser);
    saveAuth(token, freshUser);
  }, [token]);

  return (
    <AuthContext.Provider value={{ user, token, login, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
