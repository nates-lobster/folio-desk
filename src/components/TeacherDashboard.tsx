import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FileText,
  Pencil,
  Play,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  AssignmentRecord,
  PdfDocumentRecord,
  SubmissionSummary,
} from '../types';
import { formatDateTime, formatDueDate, formatFileSize } from '../utils/validation';
import { TeacherAnnotationEditor } from './TeacherAnnotationEditor';
import { TeacherReviewTimeline } from './TeacherReviewTimeline';

type TeacherTab = 'assignments' | 'library' | 'students';

export const TeacherDashboard: React.FC = () => {
  const [tab, setTab] = useState<TeacherTab>('assignments');
  const [assignments, setAssignments] = useState<
    Array<AssignmentRecord & { submittedStudents: number; totalAttempts: number }>
  >([]);
  const [pdfs, setPdfs] = useState<PdfDocumentRecord[]>([]);
  const [students, setStudents] = useState<
    Array<{
      id: string;
      email: string;
      fullName: string;
      status: string;
      isSample: boolean;
      enrolledAt: string;
      submittedCount: number;
      assignedCount: number;
    }>
  >([]);
  const [availableStudents, setAvailableStudents] = useState<
    Array<{ id: string; email: string; fullName: string }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Active sub-views
  const [editing, setEditing] = useState<{
    pdf: PdfDocumentRecord;
    assignment?: AssignmentRecord | null;
  } | null>(null);
  const [reviewAttemptId, setReviewAttemptId] = useState<string | null>(null);

  // Submissions drawer panel state
  const [drawerTitle, setDrawerTitle] = useState<string | null>(null);
  const [drawerSubmissions, setDrawerSubmissions] = useState<SubmissionSummary[]>([]);
  const [drawerLoading, setDrawerLoading] = useState(false);

  // Upload state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [enrollStudentId, setEnrollStudentId] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [aRes, pRes, sRes, availRes] = await Promise.all([
        api.teacherAssignments(),
        api.teacherPdfs(),
        api.teacherStudents(),
        api.teacherAvailableStudents(),
      ]);
      setAssignments(aRes.assignments);
      setPdfs(pRes.pdfs);
      setStudents(sRes.students);
      setAvailableStudents(availRes.students);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load classroom data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const title = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ');
      const { pdf } = await api.teacherUploadPdf(file, title);
      await loadAll();
      setEditing({ pdf, assignment: null });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not upload PDF.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleOpenAssignmentSubmissions = async (assignmentId: string, title: string) => {
    setDrawerTitle(title);
    setDrawerLoading(true);
    try {
      const { submissions } = await api.teacherAssignmentSubmissions(assignmentId);
      setDrawerSubmissions(submissions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load submissions.');
    } finally {
      setDrawerLoading(false);
    }
  };

  const handleOpenStudentSubmissions = async (studentId: string, fullName: string) => {
    setDrawerTitle(`${fullName} — Submissions`);
    setDrawerLoading(true);
    try {
      const { submissions } = await api.teacherStudentSubmissions(studentId);
      setDrawerSubmissions(submissions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load student submissions.');
    } finally {
      setDrawerLoading(false);
    }
  };

  const handleEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrollStudentId) return;
    try {
      await api.teacherEnrollStudent({ studentId: enrollStudentId });
      setEnrollStudentId('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not enroll student.');
    }
  };

  if (editing) {
    return (
      <TeacherAnnotationEditor
        pdf={editing.pdf}
        existingAssignment={editing.assignment}
        students={students}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          void loadAll();
        }}
      />
    );
  }

  if (reviewAttemptId) {
    return (
      <TeacherReviewTimeline
        initialAttemptId={reviewAttemptId}
        onClose={() => setReviewAttemptId(null)}
      />
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-6 py-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-semibold text-[#111827] tracking-tight">Classroom</h1>
          <p className="text-sm text-[#6B7280] mt-1 tabular-nums">
            {assignments.length} assignment{assignments.length === 1 ? '' : 's'} · {students.length}{' '}
            student{students.length === 1 ? '' : 's'} · {pdfs.length} PDF
            {pdfs.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#EAECEF] rounded-lg">
            {(
              [
                ['assignments', 'Assignments'],
                ['students', 'Students'],
                ['library', 'PDF library'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  tab === key
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            onChange={handleUploadFile}
            className="hidden"
            id="teacher-pdf-upload-input"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#1D4ED8] text-white hover:bg-[#1E40AF] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            {uploading ? 'Uploading...' : 'Upload PDF'}
          </button>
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
          Loading classroom...
        </div>
      ) : tab === 'assignments' ? (
        <div className="bg-white border border-[#E2E5EB] rounded-xl overflow-hidden">
          {assignments.length === 0 ? (
            <div className="p-12 text-center">
              <FileText className="w-8 h-8 text-[#9CA3AF] mx-auto mb-3" />
              <h2 className="text-sm font-semibold text-[#111827]">No assignments yet</h2>
              <p className="text-xs text-[#6B7280] mt-1 max-w-sm mx-auto mb-5">
                Upload a PDF worksheet to annotate prompts and assign it to your class, or load a sample calculus assignment with review playback.
              </p>
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-[#1D4ED8] text-white hover:bg-[#1E40AF] cursor-pointer"
                >
                  Upload PDF
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await api.teacherSeedSample();
                    await loadAll();
                  }}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-[#D1D5DB] text-[#374151] hover:bg-[#F9FAFB] cursor-pointer"
                >
                  Load sample worksheet
                </button>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E5EB]">
              {assignments.map((asg) => {
                const backingPdf = pdfs.find((p) => p.id === asg.pdfId);
                return (
                  <div
                    key={asg.id}
                    className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#F9FAFB]/70 transition-colors"
                  >
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-[#111827] truncate">{asg.title}</h2>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7280] mt-1 tabular-nums">
                        <span>Due {formatDueDate(asg.dueDate)}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {asg.assignedAll
                            ? 'Whole class'
                            : `${asg.assignedStudentIds.length} selected`}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{asg.pdfPageCount ?? 1} pages</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#111827] font-medium">
                          {asg.submittedStudents} submitted ({asg.totalAttempts} attempt
                          {asg.totalAttempts === 1 ? '' : 's'})
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleOpenAssignmentSubmissions(asg.id, asg.title)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#EFF6FF] text-[#1D4ED8] hover:bg-[#DBEAFE] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Review work
                      </button>
                      {backingPdf && (
                        <button
                          type="button"
                          onClick={() => setEditing({ pdf: backingPdf, assignment: asg })}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D1D5DB] text-[#374151] hover:bg-[#F9FAFB] cursor-pointer whitespace-nowrap"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Edit
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Delete ${asg.title}`}
                        onClick={async () => {
                          await api.teacherDeleteAssignment(asg.id);
                          await loadAll();
                        }}
                        className="p-1.5 text-[#6B7280] hover:text-[#B91C1C] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : tab === 'students' ? (
        <div className="space-y-4">
          {availableStudents.length > 0 && (
            <form
              onSubmit={handleEnroll}
              className="bg-white border border-[#E2E5EB] rounded-xl p-4 flex flex-col sm:flex-row sm:items-end gap-3"
            >
              <div className="flex-1">
                <label
                  htmlFor="teacher-enroll-select"
                  className="block text-xs font-medium text-[#374151] mb-1"
                >
                  Add approved student to classroom
                </label>
                <select
                  id="teacher-enroll-select"
                  value={enrollStudentId}
                  onChange={(e) => setEnrollStudentId(e.target.value)}
                  className="w-full text-sm border border-[#D1D5DB] rounded-lg px-3 py-2 bg-white"
                >
                  <option value="">Choose a student...</option>
                  {availableStudents.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.fullName} ({st.email})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={!enrollStudentId}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#1D4ED8] text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Enroll student
              </button>
            </form>
          )}

          <div className="bg-white border border-[#E2E5EB] rounded-xl overflow-hidden">
            {students.length === 0 ? (
              <div className="p-12 text-center">
                <Users className="w-8 h-8 text-[#9CA3AF] mx-auto mb-3" />
                <p className="text-sm font-medium text-[#111827]">No students enrolled yet</p>
                <p className="text-xs text-[#6B7280] mt-1">
                  Once students sign up and are approved by an admin, add them to your roster here.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E2E5EB] bg-[#F9FAFB] text-xs font-medium text-[#6B7280]">
                      <th className="py-3 px-4">Student</th>
                      <th className="py-3 px-4">Assigned</th>
                      <th className="py-3 px-4">Submissions</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E5EB] text-sm">
                    {students.map((st) => (
                      <tr key={st.id} className="hover:bg-[#F9FAFB]/70">
                        <td className="py-3 px-4">
                          <div className="font-medium text-[#111827]">{st.fullName}</div>
                          <div className="text-xs text-[#6B7280]">{st.email}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#374151] tabular-nums">
                          {st.assignedCount}
                        </td>
                        <td className="py-3 px-4 text-xs text-[#374151] tabular-nums">
                          {st.submittedCount}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => void handleOpenStudentSubmissions(st.id, st.fullName)}
                              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#EFF6FF] text-[#1D4ED8] hover:bg-[#DBEAFE] cursor-pointer whitespace-nowrap"
                            >
                              View timeline
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await api.teacherRemoveStudent(st.id);
                                await loadAll();
                              }}
                              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#D1D5DB] text-[#4B5563] hover:text-[#B91C1C] hover:border-[#FECACA] cursor-pointer"
                            >
                              Remove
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
        </div>
      ) : (
        <div className="bg-white border border-[#E2E5EB] rounded-xl overflow-hidden">
          {pdfs.length === 0 ? (
            <div className="p-12 text-center">
              <FileText className="w-8 h-8 text-[#9CA3AF] mx-auto mb-3" />
              <p className="text-sm font-medium text-[#111827]">No PDFs uploaded</p>
              <p className="text-xs text-[#6B7280] mt-1 mb-4">
                Upload any PDF worksheet to open it in the annotation editor.
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#1D4ED8] text-white hover:bg-[#1E40AF] cursor-pointer"
              >
                Upload PDF
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E5EB]">
              {pdfs.map((p) => (
                <div
                  key={p.id}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F9FAFB]/70"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#111827] truncate">{p.title}</div>
                    <div className="text-xs text-[#6B7280] mt-0.5 tabular-nums">
                      {p.pageCount} page{p.pageCount === 1 ? '' : 's'} · {formatFileSize(p.fileSize)} ·{' '}
                      Uploaded {formatDateTime(p.createdAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditing({ pdf: p, assignment: null })}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#1D4ED8] text-white hover:bg-[#1E40AF] cursor-pointer whitespace-nowrap"
                    >
                      Annotate & assign
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${p.title}`}
                      onClick={async () => {
                        await api.teacherDeletePdf(p.id);
                        await loadAll();
                      }}
                      className="p-1.5 text-[#6B7280] hover:text-[#B91C1C] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Submissions & Timeline Picker Drawer */}
      {drawerTitle && (
        <div
          className="fixed inset-0 z-40 bg-[#111827]/35 flex justify-end"
          onClick={() => setDrawerTitle(null)}
        >
          <div
            role="dialog"
            aria-label={drawerTitle}
            className="w-full max-w-lg bg-white h-full border-l border-[#E2E5EB] flex flex-col shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#E2E5EB] flex items-center justify-between gap-4">
              <h2 className="text-base font-semibold text-[#111827] truncate">{drawerTitle}</h2>
              <button
                type="button"
                onClick={() => setDrawerTitle(null)}
                className="text-xs font-medium text-[#4B5563] hover:text-[#111827] cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              {drawerLoading ? (
                <div className="text-sm text-[#6B7280] py-8 text-center">
                  Loading submissions...
                </div>
              ) : drawerSubmissions.length === 0 ? (
                <div className="text-sm text-[#6B7280] py-8 text-center">
                  No student attempts recorded yet.
                </div>
              ) : (
                <div className="divide-y divide-[#E2E5EB] border border-[#E2E5EB] rounded-xl overflow-hidden">
                  {drawerSubmissions.map((sub) => (
                    <div key={sub.attemptId} className="p-4 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#111827] truncate">
                          {sub.studentName} · Attempt {sub.attemptNumber}
                        </div>
                        <div className="text-xs text-[#6B7280] mt-0.5 truncate">
                          {sub.assignmentTitle} · {sub.status === 'submitted' ? 'Submitted' : 'In progress'}
                        </div>
                        <div className="text-[11px] text-[#6B7280] mt-1 font-mono tabular-nums">
                          {sub.focusLossCount} focus · {sub.pasteCount} paste · {sub.typingEventCount} typing
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDrawerTitle(null);
                          setReviewAttemptId(sub.attemptId);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#1D4ED8] text-white hover:bg-[#1E40AF] cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Open timeline
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
