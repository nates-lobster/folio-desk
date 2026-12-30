import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, FileText } from 'lucide-react';
import { api } from '../api/client';
import type { StudentAssignmentItem } from '../types';
import { formatDueDate } from '../utils/validation';
import { StudentWorkspace } from './StudentWorkspace';

export const StudentDashboard: React.FC = () => {
  const [assignments, setAssignments] = useState<StudentAssignmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);

  const loadAssignments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { assignments: list } = await api.studentAssignments();
      setAssignments(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load assignments.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAssignments();
  }, [loadAssignments]);

  const handleOpenAssignment = async (item: StudentAssignmentItem, revise = false) => {
    setOpeningId(item.id);
    setError(null);
    try {
      const res = await api.studentStartAssignment(item.id, revise);
      setActiveAttemptId(res.attemptId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open assignment.');
    } finally {
      setOpeningId(null);
    }
  };

  if (activeAttemptId) {
    return (
      <StudentWorkspace
        initialAttemptId={activeAttemptId}
        onClose={() => {
          setActiveAttemptId(null);
          void loadAssignments();
        }}
      />
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-6 py-10">
      <div className="mb-8">
        <h1 className="text-2xl font-semibold text-[#111827] tracking-tight">Assignments</h1>
        <p className="text-sm text-[#6B7280] mt-1">
          Select an assignment to open the worksheet and submit your work.
        </p>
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
          Loading assignments...
        </div>
      ) : assignments.length === 0 ? (
        <div className="bg-white border border-[#E2E5EB] rounded-xl p-12 text-center">
          <FileText className="w-8 h-8 text-[#9CA3AF] mx-auto mb-3" />
          <h2 className="text-sm font-semibold text-[#111827]">No assignments right now</h2>
          <p className="text-xs text-[#6B7280] mt-1">
            Assigned worksheets from your teacher will appear here.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#E2E5EB] rounded-xl divide-y divide-[#E2E5EB] overflow-hidden">
          {assignments.map((item) => {
            const isBusy = openingId === item.id;
            const statusText =
              item.latestAttemptStatus === 'submitted'
                ? `Submitted · v${item.latestAttemptNumber}`
                : item.latestAttemptStatus === 'in_progress'
                  ? 'In progress'
                  : 'Not started';

            return (
              <div
                key={item.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#F9FAFB]/70 transition-colors"
              >
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[#111827] truncate">{item.title}</h2>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7280] mt-1 tabular-nums">
                    <span>{item.teacherName}</span>
                    <span aria-hidden="true">·</span>
                    <span>Due {formatDueDate(item.dueDate)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.pdfPageCount} page{item.pdfPageCount === 1 ? '' : 's'}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-medium ${
                        item.latestAttemptStatus === 'submitted'
                          ? 'text-[#047857]'
                          : item.latestAttemptStatus === 'in_progress'
                            ? 'text-[#1D4ED8]'
                            : 'text-[#6B7280]'
                      }`}
                    >
                      {statusText}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {item.latestAttemptStatus === 'submitted' && item.latestAttemptId ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setActiveAttemptId(item.latestAttemptId!)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D1D5DB] text-[#374151] hover:bg-[#F9FAFB] cursor-pointer whitespace-nowrap"
                      >
                        View
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleOpenAssignment(item, true)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#1D4ED8] text-white hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                      >
                        Revise
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleOpenAssignment(item, false)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#1D4ED8] text-white hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                    >
                      {item.latestAttemptStatus === 'in_progress' ? 'Continue' : 'Open'}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
