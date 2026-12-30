import React, { useState } from 'react';
import { BookOpen, Clock, GraduationCap, ShieldCheck } from 'lucide-react';
import { api, ApiError, setAuthToken } from '../api/client';
import type { AuthBootstrapState, UserSummary } from '../types';

interface AuthViewProps {
  bootstrap: AuthBootstrapState;
  onAuthenticated: (user: UserSummary) => void;
  onBootstrapUpdated: () => void;
}

export const AuthView: React.FC<AuthViewProps> = ({
  bootstrap,
  onAuthenticated,
  onBootstrapUpdated,
}) => {
  const [mode, setMode] = useState<'login' | 'signup' | 'setup'>(
    bootstrap.needsAdminSetup ? 'setup' : 'login'
  );
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'teacher' | 'student'>('student');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingNotice, setPendingNotice] = useState<{
    name: string;
    email: string;
    role: string;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);

    try {
      if (mode === 'setup') {
        const res = await api.setupAdmin({
          fullName: fullName.trim() || 'Administrator',
          email: email.trim(),
          password,
        });
        setAuthToken(res.token);
        onBootstrapUpdated();
        onAuthenticated(res.user);
      } else if (mode === 'signup') {
        const res = await api.signup({
          fullName: fullName.trim(),
          email: email.trim(),
          password,
          role,
        });
        setPendingNotice({
          name: res.user.fullName,
          email: res.user.email,
          role: res.user.role,
        });
      } else {
        const res = await api.login({
          email: email.trim(),
          password,
        });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err: unknown) {
      if (err instanceof ApiError && err.data.status === 'pending') {
        const u = err.data.user as UserSummary | undefined;
        setPendingNotice({
          name: u?.fullName || email,
          email: u?.email || email,
          role: u?.role || 'account',
        });
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('Unable to complete request.');
      }
    } finally {
      setBusy(false);
    }
  };

  if (pendingNotice) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex flex-col justify-center items-center px-4 py-12">
        <div className="w-full max-w-md bg-white border border-[#E2E5EB] rounded-xl p-8">
          <div className="w-10 h-10 rounded-lg bg-[#FEF3C7] text-[#B45309] flex items-center justify-center mb-5">
            <Clock className="w-5 h-5" />
          </div>
          <h1 className="text-xl font-semibold text-[#111827] tracking-tight mb-2">
            Waiting for approval
          </h1>
          <p className="text-sm text-[#4B5563] leading-relaxed mb-6">
            Your {pendingNotice.role} account for{' '}
            <span className="font-medium text-[#111827]">{pendingNotice.email}</span> is registered
            and pending review. Once an administrator approves your request, you can sign in.
          </p>
          <button
            type="button"
            onClick={() => {
              setPendingNotice(null);
              setMode('login');
              setPassword('');
              setError(null);
            }}
            className="w-full py-2.5 px-4 text-sm font-medium rounded-lg border border-[#D1D5DB] text-[#111827] hover:bg-[#F9FAFB] transition-colors cursor-pointer"
          >
            Back to sign in
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F7F9] flex flex-col">
      <header className="w-full px-6 py-4 border-b border-[#E2E5EB] bg-white">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <span className="text-lg font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0">
            FolioDesk
          </span>
          <div className="flex items-center gap-4 text-sm">
            {mode !== 'setup' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    mode === 'login'
                      ? 'font-semibold text-[#1D4ED8]'
                      : 'text-[#4B5563] hover:text-[#111827]'
                  }`}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setError(null);
                  }}
                  className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    mode === 'signup'
                      ? 'font-semibold text-[#1D4ED8]'
                      : 'text-[#4B5563] hover:text-[#111827]'
                  }`}
                >
                  Request account
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          {/* Left editorial introduction */}
          <div className="lg:col-span-6 flex flex-col justify-center">
            <h1 className="text-3xl sm:text-4xl font-semibold text-[#111827] tracking-tight leading-tight mb-4 [text-wrap:balance]">
              PDF homework, clearly annotated and reviewed.
            </h1>
            <p className="text-[15px] text-[#4B5563] leading-relaxed mb-8 max-w-md">
              Upload course worksheets, mark instructions directly over every page, and review student submissions with step-by-step revision playback.
            </p>
            <div className="space-y-4 border-t border-[#E2E5EB] pt-6">
              <div className="flex items-start gap-3">
                <BookOpen className="w-4 h-4 text-[#1D4ED8] mt-1 shrink-0" />
                <div>
                  <div className="text-sm font-medium text-[#111827]">Direct PDF annotation</div>
                  <div className="text-xs text-[#6B7280] mt-0.5">
                    Draw, circle, highlight, and add prompts normalized to page coordinates.
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <GraduationCap className="w-4 h-4 text-[#1D4ED8] mt-1 shrink-0" />
                <div>
                  <div className="text-sm font-medium text-[#111827]">Clean student workspace</div>
                  <div className="text-xs text-[#6B7280] mt-0.5">
                    Distraction-free assignment sheet with versioned submissions and revisions.
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 text-[#1D4ED8] mt-1 shrink-0" />
                <div>
                  <div className="text-sm font-medium text-[#111827]">Self-hosted & role-approved</div>
                  <div className="text-xs text-[#6B7280] mt-0.5">
                    Runs on local disk and SQLite with administrator approval for new accounts.
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right auth card */}
          <div className="lg:col-span-6 flex items-center">
            <div className="w-full bg-white border border-[#E2E5EB] rounded-xl p-7">
              <div className="mb-6">
                <h2 className="text-xl font-semibold text-[#111827] tracking-tight">
                  {mode === 'setup'
                    ? 'Set up administrator account'
                    : mode === 'signup'
                      ? 'Create an account'
                      : 'Sign in to FolioDesk'}
                </h2>
                <p className="text-xs text-[#6B7280] mt-1">
                  {mode === 'setup'
                    ? 'First-run setup: configure the administrator email and password for this instance.'
                    : mode === 'signup'
                      ? 'New teacher and student accounts stay pending until approved by an admin.'
                      : 'Enter your email and password to continue.'}
                </p>
              </div>

              {mode !== 'setup' && (
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#F3F4F6] rounded-lg mb-5">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                    }}
                    className={`py-1.5 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      mode === 'login'
                        ? 'bg-white text-[#111827] shadow-xs'
                        : 'text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    Sign in
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signup');
                      setError(null);
                    }}
                    className={`py-1.5 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      mode === 'signup'
                        ? 'bg-white text-[#111827] shadow-xs'
                        : 'text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    Sign up
                  </button>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {(mode === 'signup' || mode === 'setup') && (
                  <div>
                    <label htmlFor="auth-fullname" className="block text-xs font-medium text-[#374151] mb-1.5">
                      Full name
                    </label>
                    <input
                      id="auth-fullname"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={mode === 'setup' ? 'School Administrator' : 'Jordan Rivera'}
                      className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="auth-email" className="block text-xs font-medium text-[#374151] mb-1.5">
                    Email address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@school.edu"
                    className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                  />
                </div>

                <div>
                  <label htmlFor="auth-password" className="block text-xs font-medium text-[#374151] mb-1.5">
                    Password
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={mode === 'login' ? 1 : 8}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'login' ? 'Enter password' : 'Minimum 8 characters'}
                    className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                  />
                </div>

                {mode === 'signup' && (
                  <fieldset>
                    <legend className="block text-xs font-medium text-[#374151] mb-1.5">
                      Register as
                    </legend>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setRole('student')}
                        className={`py-2.5 px-3 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                          role === 'student'
                            ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                            : 'border-[#D1D5DB] bg-white text-[#374151] hover:bg-[#F9FAFB]'
                        }`}
                      >
                        Student
                      </button>
                      <button
                        type="button"
                        onClick={() => setRole('teacher')}
                        className={`py-2.5 px-3 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                          role === 'teacher'
                            ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                            : 'border-[#D1D5DB] bg-white text-[#374151] hover:bg-[#F9FAFB]'
                        }`}
                      >
                        Teacher
                      </button>
                    </div>
                  </fieldset>
                )}

                {error && (
                  <div
                    role="alert"
                    className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]"
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 px-4 text-sm font-medium rounded-lg bg-[#1D4ED8] text-white hover:bg-[#1E40AF] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {busy
                    ? 'Please wait...'
                    : mode === 'setup'
                      ? 'Create administrator account'
                      : mode === 'signup'
                        ? 'Submit registration request'
                        : 'Sign in'}
                </button>
              </form>

              {mode === 'setup' && (
                <div className="mt-4 pt-4 border-t border-[#E2E5EB] text-xs text-[#6B7280]">
                  Already configured an account?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                    }}
                    className="text-[#1D4ED8] font-medium hover:underline cursor-pointer"
                  >
                    Sign in
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
