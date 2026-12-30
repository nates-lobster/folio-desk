import React, { useCallback, useEffect, useState } from 'react';
import { Check, Trash2, UserPlus, X } from 'lucide-react';
import { api } from '../api/client';
import type { UserSummary } from '../types';
import { formatDateTime } from '../utils/validation';

interface AdminDashboardProps {
  currentUser: UserSummary;
}

type AdminTab = 'pending' | 'users' | 'enrollments';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ currentUser }) => {
  const [tab, setTab] = useState<AdminTab>('pending');
  const [users, setUsers] = useState<Array<UserSummary & { isSample?: boolean }>>([]);
  const [enrollments, setEnrollments] = useState<
    Array<{
      teacherId: string;
      studentId: string;
      enrolledAt: string;
      teacherName: string;
      teacherEmail: string;
      studentName: string;
      studentEmail: string;
    }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedTeacherId, setSelectedTeacherId] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [search, setSearch] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [uRes, eRes] = await Promise.all([api.adminUsers(), api.adminEnrollments()]);
      setUsers(uRes.users);
      setEnrollments(eRes.enrollments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleUpdateUser = async (id: string, patch: { status?: string; role?: string }) => {
    try {
      await api.adminUpdateUser(id, patch);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update user.');
    }
  };

  const handleDeleteUser = async (id: string) => {
    try {
      await api.adminDeleteUser(id);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete user.');
    }
  };

  const handleAddEnrollment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeacherId || !selectedStudentId) return;
    try {
      await api.adminAddEnrollment(selectedTeacherId, selectedStudentId);
      setSelectedStudentId('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not enroll student.');
    }
  };

  const pendingUsers = users.filter((u) => u.status === 'pending');
  const approvedTeachers = users.filter((u) => u.role === 'teacher' && u.status === 'approved');
  const approvedStudents = users.filter((u) => u.role === 'student' && u.status === 'approved');
  const filteredUsers = users.filter((u) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      u.fullName.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.role.toLowerCase().includes(q)
    );
  });

  return (
    <div className="max-w-6xl mx-auto px-6 py-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-semibold text-[#111827] tracking-tight">Administration</h1>
          <p className="text-sm text-[#6B7280] mt-1 tabular-nums">
            {pendingUsers.length} pending approval · {approvedTeachers.length} teachers ·{' '}
            {approvedStudents.length} students
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EAECEF] rounded-lg self-start">
          {(
            [
              ['pending', `Approvals (${pendingUsers.length})`],
              ['users', 'All users'],
              ['enrollments', 'Class rosters'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === key
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-sm text-[#991B1B]"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-[#E2E5EB] rounded-xl p-10 text-center text-sm text-[#6B7280]">
          Loading accounts...
        </div>
      ) : tab === 'pending' ? (
        <div className="bg-white border border-[#E2E5EB] rounded-xl overflow-hidden">
          {pendingUsers.length === 0 ? (
            <div className="p-12 text-center">
              <p className="text-sm font-medium text-[#111827]">No pending registrations</p>
              <p className="text-xs text-[#6B7280] mt-1">
                New teacher and student signups will appear here for approval.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E5EB] bg-[#F9FAFB] text-xs font-medium text-[#6B7280]">
                    <th className="py-3 px-4">Name</th>
                    <th className="py-3 px-4">Email</th>
                    <th className="py-3 px-4">Requested role</th>
                    <th className="py-3 px-4">Submitted</th>
                    <th className="py-3 px-4 text-right">Decision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E5EB] text-sm">
                  {pendingUsers.map((u) => (
                    <tr key={u.id} className="hover:bg-[#F9FAFB]/70">
                      <td className="py-3 px-4 font-medium text-[#111827]">{u.fullName}</td>
                      <td className="py-3 px-4 text-[#4B5563]">{u.email}</td>
                      <td className="py-3 px-4 capitalize text-[#374151]">{u.role}</td>
                      <td className="py-3 px-4 text-xs text-[#6B7280] font-mono tabular-nums">
                        {formatDateTime(u.createdAt)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => void handleUpdateUser(u.id, { status: 'approved' })}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#1D4ED8] text-white hover:bg-[#1E40AF] transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUpdateUser(u.id, { status: 'rejected' })}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D1D5DB] text-[#374151] hover:bg-[#FEF2F2] hover:text-[#B91C1C] hover:border-[#FECACA] transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <X className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : tab === 'users' ? (
        <div className="bg-white border border-[#E2E5EB] rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#E2E5EB] flex items-center justify-between gap-4">
            <label htmlFor="admin-user-search" className="sr-only">
              Filter users
            </label>
            <input
              id="admin-user-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, email, or role..."
              className="w-full max-w-sm px-3 py-1.5 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
            />
            <span className="text-xs text-[#6B7280] tabular-nums whitespace-nowrap">
              {filteredUsers.length} accounts
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E5EB] bg-[#F9FAFB] text-xs font-medium text-[#6B7280]">
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Joined</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E5EB] text-sm">
                {filteredUsers.map((u) => {
                  const isSelf = u.id === currentUser.id;
                  return (
                    <tr key={u.id} className="hover:bg-[#F9FAFB]/70">
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#111827]">{u.fullName}</div>
                        <div className="text-xs text-[#6B7280]">{u.email}</div>
                      </td>
                      <td className="py-3 px-4">
                        {isSelf ? (
                          <span className="capitalize text-[#374151]">{u.role}</span>
                        ) : (
                          <select
                            aria-label={`Role for ${u.fullName}`}
                            value={u.role}
                            onChange={(e) => void handleUpdateUser(u.id, { role: e.target.value })}
                            className="text-xs border border-[#D1D5DB] rounded-md px-2 py-1 bg-white text-[#111827]"
                          >
                            <option value="student">Student</option>
                            <option value="teacher">Teacher</option>
                            <option value="admin">Admin</option>
                          </select>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`text-xs font-medium capitalize ${
                            u.status === 'approved'
                              ? 'text-[#047857]'
                              : u.status === 'pending'
                                ? 'text-[#B45309]'
                                : 'text-[#B91C1C]'
                          }`}
                        >
                          {u.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#6B7280] font-mono tabular-nums">
                        {formatDateTime(u.createdAt)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-2">
                          {!isSelf && u.status === 'approved' && (
                            <button
                              type="button"
                              onClick={() => void handleUpdateUser(u.id, { status: 'disabled' })}
                              className="px-2.5 py-1 text-xs font-medium rounded-md border border-[#D1D5DB] text-[#374151] hover:bg-[#F3F4F6] cursor-pointer"
                            >
                              Disable
                            </button>
                          )}
                          {!isSelf && u.status !== 'approved' && (
                            <button
                              type="button"
                              onClick={() => void handleUpdateUser(u.id, { status: 'approved' })}
                              className="px-2.5 py-1 text-xs font-medium rounded-md bg-[#1D4ED8] text-white hover:bg-[#1E40AF] cursor-pointer"
                            >
                              Approve
                            </button>
                          )}
                          {!isSelf && (
                            <button
                              type="button"
                              aria-label={`Delete ${u.fullName}`}
                              onClick={() => void handleDeleteUser(u.id)}
                              className="p-1.5 text-[#6B7280] hover:text-[#B91C1C] transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <form
            onSubmit={handleAddEnrollment}
            className="bg-white border border-[#E2E5EB] rounded-xl p-4 flex flex-col sm:flex-row sm:items-end gap-3"
          >
            <div className="flex-1">
              <label htmlFor="enroll-teacher" className="block text-xs font-medium text-[#374151] mb-1">
                Teacher
              </label>
              <select
                id="enroll-teacher"
                value={selectedTeacherId}
                onChange={(e) => setSelectedTeacherId(e.target.value)}
                required
                className="w-full text-sm border border-[#D1D5DB] rounded-lg px-3 py-2 bg-white"
              >
                <option value="">Select teacher...</option>
                {approvedTeachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName} ({t.email})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex-1">
              <label htmlFor="enroll-student" className="block text-xs font-medium text-[#374151] mb-1">
                Student
              </label>
              <select
                id="enroll-student"
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                required
                className="w-full text-sm border border-[#D1D5DB] rounded-lg px-3 py-2 bg-white"
              >
                <option value="">Select student...</option>
                {approvedStudents.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.email})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-[#1D4ED8] text-white hover:bg-[#1E40AF] cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              Enroll student
            </button>
          </form>

          <div className="bg-white border border-[#E2E5EB] rounded-xl overflow-hidden">
            {enrollments.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#6B7280]">
                No students are enrolled with a teacher yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E2E5EB] bg-[#F9FAFB] text-xs font-medium text-[#6B7280]">
                      <th className="py-3 px-4">Teacher</th>
                      <th className="py-3 px-4">Student</th>
                      <th className="py-3 px-4">Enrolled</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E5EB] text-sm">
                    {enrollments.map((en) => (
                      <tr key={`${en.teacherId}-${en.studentId}`}>
                        <td className="py-3 px-4">
                          <div className="font-medium text-[#111827]">{en.teacherName}</div>
                          <div className="text-xs text-[#6B7280]">{en.teacherEmail}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-[#111827]">{en.studentName}</div>
                          <div className="text-xs text-[#6B7280]">{en.studentEmail}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#6B7280] font-mono tabular-nums">
                          {formatDateTime(en.enrolledAt)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              await api.adminRemoveEnrollment(en.teacherId, en.studentId);
                              await loadData();
                            }}
                            className="text-xs font-medium text-[#B91C1C] hover:underline cursor-pointer"
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
