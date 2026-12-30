import { useCallback, useEffect, useState } from 'react';
import { LogOut } from 'lucide-react';
import { api, setAuthToken } from './api/client';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthView } from './components/AuthView';
import { StudentDashboard } from './components/StudentDashboard';
import { TeacherDashboard } from './components/TeacherDashboard';
import type { AuthBootstrapState, UserSummary } from './types';

export default function App() {
  const [initializing, setInitializing] = useState(true);
  const [bootstrap, setBootstrap] = useState<AuthBootstrapState>({
    adminEnvConfigured: false,
    adminClaimed: false,
    needsAdminSetup: false,
  });
  const [user, setUser] = useState<UserSummary | null>(null);
  const [adminView, setAdminView] = useState<'admin' | 'classroom'>('admin');

  const loadBootstrapAndSession = useCallback(async () => {
    try {
      const boot = await api.bootstrapState();
      setBootstrap({
        adminEnvConfigured: boot.adminEnvConfigured,
        adminClaimed: boot.adminClaimed,
        needsAdminSetup: boot.needsAdminSetup,
      });
      setUser(boot.user ?? null);
    } catch {
      setUser(null);
    } finally {
      setInitializing(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrapAndSession();
  }, [loadBootstrapAndSession]);

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
  };

  if (initializing) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center text-sm text-[#6B7280]">
        Loading FolioDesk...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthView
        bootstrap={bootstrap}
        onAuthenticated={(authenticated) => {
          setUser(authenticated);
          if (authenticated.role === 'admin') setAdminView('admin');
        }}
        onBootstrapUpdated={() => {
          void api.bootstrapState().then(setBootstrap).catch(() => undefined);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F7F9] flex flex-col">
      <header className="w-full bg-white border-b border-[#E2E5EB] px-4 sm:px-6 py-3 shrink-0">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-8">
          <span className="text-lg font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0">
            FolioDesk
          </span>

          <nav className="flex items-center gap-6 text-sm min-w-0">
            {user.role === 'admin' && (
              <>
                <button
                  type="button"
                  onClick={() => setAdminView('admin')}
                  className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    adminView === 'admin'
                      ? 'font-semibold text-[#1D4ED8]'
                      : 'text-[#4B5563] hover:text-[#111827]'
                  }`}
                >
                  Admin
                </button>
                <button
                  type="button"
                  onClick={() => setAdminView('classroom')}
                  className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    adminView === 'classroom'
                      ? 'font-semibold text-[#1D4ED8]'
                      : 'text-[#4B5563] hover:text-[#111827]'
                  }`}
                >
                  Classroom
                </button>
              </>
            )}
            {user.role === 'teacher' && (
              <span className="text-[#4B5563] font-medium whitespace-nowrap shrink-0">
                Classroom
              </span>
            )}
            {user.role === 'student' && (
              <span className="text-[#4B5563] font-medium whitespace-nowrap shrink-0">
                Assignments
              </span>
            )}
          </nav>

          <div className="flex items-center gap-4 shrink-0">
            <span className="hidden sm:inline text-xs text-[#6B7280] whitespace-nowrap">
              {user.fullName}
            </span>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D1D5DB] text-[#374151] hover:bg-[#F9FAFB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>
        </div>
      </header>

      <div className="flex-1">
        {user.role === 'admin' ? (
          adminView === 'admin' ? (
            <AdminDashboard currentUser={user} />
          ) : (
            <TeacherDashboard />
          )
        ) : user.role === 'teacher' ? (
          <TeacherDashboard />
        ) : (
          <StudentDashboard />
        )}
      </div>
    </div>
  );
}
