import { useState } from 'react';
import { FileText, Trash2, Shield, LogOut } from 'lucide-react';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { LoginPage } from './pages/LoginPage';
import { DocumentsPage } from './pages/DocumentsPage';
import { TrashPage } from './pages/TrashPage';
import { AdminPage } from './pages/AdminPage';
import { PublicSharePage } from './pages/PublicSharePage';

type NavTab = 'documents' | 'trash' | 'admin';

function WorkspaceApp() {
  const { user, logout } = useAuth();
  const [tab, setTab] = useState<NavTab>('documents');

  // Check if the user opened a public temporary share link: /share/<token>
  const path = window.location.pathname;
  const shareMatch = path.match(/^\/share\/([a-f0-9]+)$/i);
  if (shareMatch) {
    return <PublicSharePage token={shareMatch[1]} />;
  }

  if (!user) {
    return <LoginPage />;
  }

  const canSeeTrash = user.role === 'admin' || user.role === 'editor';
  const isAdmin = user.role === 'admin';

  return (
    <div className="app-layout">
      <header className="mobile-topbar">
        <div style={{ fontWeight: 700, fontSize: '.95rem' }}>
          DataStride <span className={`badge badge-${user.role}`}>{user.role}</span>
        </div>
        <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
          <button
            className={`btn btn-xs ${tab === 'documents' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTab('documents')}
          >
            Docs
          </button>
          {canSeeTrash && (
            <button
              className={`btn btn-xs ${tab === 'trash' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setTab('trash')}
            >
              Trash
            </button>
          )}
          {isAdmin && (
            <button
              className={`btn btn-xs ${tab === 'admin' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setTab('admin')}
            >
              Admin
            </button>
          )}
          <button className="btn btn-xs btn-ghost" onClick={logout} title="Sign Out">
            <LogOut size={13} />
          </button>
        </div>
      </header>

      <aside className="sidebar">
        <div className="sidebar-logo">
          DataStride <span>Docs</span>
        </div>

        <nav className="sidebar-nav">
          <button
            className={tab === 'documents' ? 'active' : ''}
            onClick={() => setTab('documents')}
          >
            <FileText size={17} /> Documents
          </button>

          {canSeeTrash && (
            <button
              className={tab === 'trash' ? 'active' : ''}
              onClick={() => setTab('trash')}
            >
              <Trash2 size={17} /> Trash
            </button>
          )}

          {isAdmin && (
            <button
              className={tab === 'admin' ? 'active' : ''}
              onClick={() => setTab('admin')}
            >
              <Shield size={17} /> Admin Console
            </button>
          )}
        </nav>

        <div className="sidebar-user">
          <div className="flex items-center justify-between mb-2">
            <div>
              <div className="sidebar-user-name">{user.name}</div>
              <div className="sidebar-user-email">{user.email}</div>
            </div>
            <span className={`badge badge-${user.role}`}>{user.role}</span>
          </div>
          <button
            className="btn btn-ghost btn-sm w-full"
            style={{ justifyContent: 'center', marginTop: 8 }}
            onClick={logout}
          >
            <LogOut size={14} /> Sign Out
          </button>
        </div>
      </aside>

      <main className="main-content">
        {tab === 'documents' && <DocumentsPage />}
        {tab === 'trash' && canSeeTrash && <TrashPage />}
        {tab === 'admin' && isAdmin && <AdminPage />}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <WorkspaceApp />
    </AuthProvider>
  );
}
