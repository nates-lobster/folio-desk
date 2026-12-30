import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  GripHorizontal,
  RotateCcw,
  Save,
  Send,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { api } from '../api/client';
import { useTelemetry } from '../hooks/useTelemetry';
import type { StudentTextBox, TeacherAnnotation } from '../types';
import { clampBoxPlacement, clientToPct } from '../utils/geometry';
import { formatDateTime } from '../utils/validation';
import { AnnotationOverlayView } from './AnnotationOverlayView';
import { loadPdfFromBytes, PdfPageSurface, type LoadedPdfDocument } from './PdfPageSurface';

interface StudentWorkspaceProps {
  initialAttemptId: string;
  onClose: () => void;
}

/**
 * Minimal, distraction-free PDF worksheet editor for students.
 * Click anywhere on a page to place a text box, save progress, submit, or revise.
 */
export const StudentWorkspace: React.FC<StudentWorkspaceProps> = ({
  initialAttemptId,
  onClose,
}) => {
  const [attemptId, setAttemptId] = useState(initialAttemptId);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<{
    id: string;
    assignmentId: string;
    assignmentTitle: string;
    instructions: string;
    dueDate: string | null;
    teacherName: string;
    pdfId: string;
    pdfPageCount: number;
    annotations: TeacherAnnotation[];
    attemptNumber: number;
    status: 'in_progress' | 'submitted';
    startedAt: number;
    submittedAt: number | null;
    updatedAt: number;
    boxes: StudentTextBox[];
  } | null>(null);
  const [history, setHistory] = useState<
    Array<{
      id: string;
      attemptNumber: number;
      status: 'in_progress' | 'submitted';
      startedAt: number;
      submittedAt: number | null;
      updatedAt: number;
    }>
  >([]);
  const [boxes, setBoxes] = useState<StudentTextBox[]>([]);
  const [pdfDoc, setPdfDoc] = useState<LoadedPdfDocument | null>(null);
  const [zoom, setZoom] = useState(1);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [activeBoxId, setActiveBoxId] = useState<string | null>(null);

  const boxesRef = useRef<StudentTextBox[]>([]);
  const activePageRef = useRef<number>(1);
  const dragBoxRef = useRef<{
    id: string;
    page: number;
    offsetX: number;
    offsetY: number;
    pageRect: DOMRect;
  } | null>(null);

  useEffect(() => {
    boxesRef.current = boxes;
  }, [boxes]);

  const isReadOnly = attempt?.status === 'submitted';

  const telemetry = useTelemetry({
    attemptId,
    enabled: Boolean(attempt && attempt.status === 'in_progress'),
    boxesRef,
    activePageRef,
  });

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .studentAttemptDetail(attemptId)
      .then((res) => {
        if (!active) return;
        setAttempt(res.attempt);
        setHistory(res.history);
        setBoxes(res.attempt.boxes);
        setSavedAt(res.attempt.updatedAt);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load worksheet.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attemptId]);

  useEffect(() => {
    if (!attempt) return;
    let active = true;
    let loaded: LoadedPdfDocument | null = null;
    api
      .fetchPdfBytes(attempt.pdfId)
      .then((bytes) => loadPdfFromBytes(bytes))
      .then((doc) => {
        if (!active) {
          void doc.destroy();
          return;
        }
        loaded = doc;
        setPdfDoc(doc);
      })
      .catch(() => {
        if (active) setError('Unable to display worksheet PDF.');
      });
    return () => {
      active = false;
      if (loaded) void loaded.destroy();
    };
  }, [attempt?.pdfId]);

  const handleSave = async () => {
    if (!attempt || isReadOnly) return;
    setSaving(true);
    setError(null);
    try {
      await telemetry.flushAsync();
      const res = await api.studentSaveAttempt(attempt.id, boxesRef.current);
      setSavedAt(res.updatedAt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save progress.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async () => {
    if (!attempt || isReadOnly) return;
    setSubmitting(true);
    setError(null);
    try {
      await telemetry.flushAsync();
      const res = await api.studentSubmitAttempt(attempt.id, boxesRef.current);
      setAttempt((prev) =>
        prev ? { ...prev, status: 'submitted', submittedAt: res.submittedAt } : prev
      );
      setHistory((prev) =>
        prev.map((h) =>
          h.id === attempt.id ? { ...h, status: 'submitted', submittedAt: res.submittedAt } : h
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit assignment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevise = async () => {
    if (!attempt) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.studentStartAssignment(attempt.assignmentId, true);
      setAttemptId(res.attemptId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start a revision.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePagePointerDown = (pageNumber: number, e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const pt = clientToPct(e.clientX, e.clientY, rect);
    telemetry.recordPointerDown(pageNumber, pt.xPct, pt.yPct, e.pointerType || 'mouse');

    if (isReadOnly) return;
    // Ignore if clicking an existing box or control
    const target = e.target as HTMLElement;
    if (target.closest('[data-student-box="true"]')) return;

    const placed = clampBoxPlacement(pt.xPct, pt.yPct, 34, 9);
    const id =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `box-${Date.now()}`;
    const newBox: StudentTextBox = {
      id,
      page: pageNumber,
      ...placed,
      text: '',
      updatedAt: Date.now(),
    };
    setBoxes((prev) => [...prev, newBox]);
    setActiveBoxId(id);
    telemetry.recordBoxCreate(newBox);
  };

  const handlePagePointerMove = (pageNumber: number, e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const pt = clientToPct(e.clientX, e.clientY, rect);
    telemetry.recordPointerMove(pageNumber, pt.xPct, pt.yPct, e.pointerType || 'mouse');

    const drag = dragBoxRef.current;
    if (!drag || drag.page !== pageNumber) return;
    const nextPt = clientToPct(e.clientX, e.clientY, drag.pageRect);
    setBoxes((prev) =>
      prev.map((b) => {
        if (b.id !== drag.id) return b;
        const clamped = clampBoxPlacement(
          nextPt.xPct - drag.offsetX,
          nextPt.yPct - drag.offsetY,
          b.widthPct,
          b.heightPct
        );
        return { ...b, ...clamped, updatedAt: Date.now() };
      })
    );
  };

  const handlePagePointerUp = () => {
    const drag = dragBoxRef.current;
    if (!drag) return;
    dragBoxRef.current = null;
    const moved = boxesRef.current.find((b) => b.id === drag.id);
    if (moved) telemetry.recordBoxMove(moved);
  };

  const updateBoxText = (box: StudentTextBox, nextText: string, inputType: string) => {
    setBoxes((prev) =>
      prev.map((b) => (b.id === box.id ? { ...b, text: nextText, updatedAt: Date.now() } : b))
    );
    telemetry.recordTextInput(box.page, box.id, nextText, inputType, box.xPct, box.yPct);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center text-sm text-[#6B7280]">
        Opening worksheet...
      </div>
    );
  }

  if (!attempt) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex flex-col items-center justify-center p-6 gap-4">
        <p className="text-sm text-[#991B1B]">{error || 'Assignment not found.'}</p>
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-sm font-medium rounded-lg border border-[#D1D5DB] bg-white cursor-pointer"
        >
          Back to assignments
        </button>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-40 bg-[#F0F2F5] flex flex-col overflow-hidden">
      {/* Minimal clean header */}
      <header className="bg-white border-b border-[#E2E5EB] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              void telemetry.flushAsync();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#374151] hover:text-[#111827] cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            Assignments
          </button>
          <span className="text-[#D1D5DB]">|</span>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-[#111827] truncate">
              {attempt.assignmentTitle}
            </h1>
            <p className="text-xs text-[#6B7280] tabular-nums truncate">
              Version {attempt.attemptNumber}
              {attempt.status === 'submitted' && attempt.submittedAt
                ? ` · Submitted ${formatDateTime(attempt.submittedAt)}`
                : savedAt
                  ? ` · Saved ${formatDateTime(savedAt)}`
                  : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {history.length > 1 && (
            <select
              aria-label="Switch version"
              value={attempt.id}
              onChange={(e) => setAttemptId(e.target.value)}
              className="text-xs border border-[#D1D5DB] rounded-lg px-2 py-1.5 bg-white text-[#374151]"
            >
              {history.map((h) => (
                <option key={h.id} value={h.id}>
                  v{h.attemptNumber} ({h.status === 'submitted' ? 'Submitted' : 'Draft'})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
            className="p-1.5 rounded-md border border-[#D1D5DB] text-[#374151] hover:bg-[#F9FAFB] cursor-pointer"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
            className="p-1.5 rounded-md border border-[#D1D5DB] text-[#374151] hover:bg-[#F9FAFB] cursor-pointer"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          {isReadOnly ? (
            <button
              type="button"
              disabled={submitting}
              onClick={handleRevise}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#1D4ED8] text-white hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Revise & resubmit
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D1D5DB] text-[#374151] hover:bg-[#F9FAFB] disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Save'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmit}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#1D4ED8] text-white hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                {submitting ? 'Submitting...' : 'Submit'}
              </button>
            </>
          )}
        </div>
      </header>

      {/* Instructions bar */}
      {attempt.instructions && (
        <div className="bg-white border-b border-[#E2E5EB] px-4 py-2.5">
          <p className="max-w-3xl mx-auto text-xs text-[#4B5563] leading-relaxed">
            <span className="font-semibold text-[#111827] mr-1.5">Instructions:</span>
            {attempt.instructions}
            {!isReadOnly && (
              <span className="text-[#6B7280] ml-2">Click anywhere on a page to add a text box.</span>
            )}
          </p>
        </div>
      )}

      {error && (
        <div className="max-w-3xl mx-auto mt-4 px-4">
          <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-2 text-xs text-[#991B1B]">
            {error}
          </div>
        </div>
      )}

      {attempt.status === 'submitted' && (
        <div className="max-w-3xl mx-auto mt-4 px-4 w-full">
          <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-2.5 text-xs text-[#166534] flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>This version has been submitted. Use Revise & resubmit to create a new version.</span>
          </div>
        </div>
      )}

      {/* Document stage */}
      <main className="flex-1 overflow-auto workspace-scroll px-4 sm:px-8 py-6 space-y-8">
        {!pdfDoc ? (
          <div className="max-w-lg mx-auto bg-white border border-[#E2E5EB] rounded-xl p-10 text-center text-sm text-[#6B7280]">
            Loading pages...
          </div>
        ) : (
          Array.from({ length: pdfDoc.numPages }, (_, idx) => idx + 1).map((pageNum) => {
            const pageBoxes = boxes.filter((b) => b.page === pageNum);
            return (
              <PdfPageSurface
                key={pageNum}
                pdfDoc={pdfDoc}
                pageNumber={pageNum}
                zoom={zoom}
                overlayClassName={isReadOnly ? 'cursor-default' : 'cursor-text'}
                onPointerEnter={(e) => {
                  const pt = clientToPct(
                    e.clientX,
                    e.clientY,
                    e.currentTarget.getBoundingClientRect()
                  );
                  activePageRef.current = pageNum;
                  telemetry.recordPointerEnter(pageNum, pt.xPct, pt.yPct, e.pointerType || 'mouse');
                }}
                onPointerLeave={(e) => {
                  telemetry.recordPointerLeave(pageNum, e.pointerType || 'mouse');
                }}
                onPointerDown={(e) => handlePagePointerDown(pageNum, e)}
                onPointerMove={(e) => handlePagePointerMove(pageNum, e)}
                onPointerUp={handlePagePointerUp}
              >
                {/* Teacher annotations underneath */}
                <AnnotationOverlayView annotations={attempt.annotations} pageNumber={pageNum} />

                {/* Student interactive text boxes */}
                {pageBoxes.map((box) => {
                  const isFocused = activeBoxId === box.id;
                  return (
                    <div
                      key={box.id}
                      data-student-box="true"
                      className={`absolute rounded border bg-white/95 flex flex-col shadow-xs ${
                        isFocused
                          ? 'border-[#1D4ED8] ring-2 ring-[#BFDBFE] z-20'
                          : 'border-[#94A3B8] z-10'
                      }`}
                      style={{
                        left: `${box.xPct}%`,
                        top: `${box.yPct}%`,
                        width: `${box.widthPct}%`,
                        minHeight: `${Math.max(5, box.heightPct)}%`,
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {!isReadOnly && (
                        <div className="flex items-center justify-between px-1.5 py-0.5 border-b border-[#E5E7EB] bg-[#F9FAFB] rounded-t">
                          <button
                            type="button"
                            aria-label="Move text box"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              const pageEl = e.currentTarget.closest(
                                `[data-testid="pdf-page-${pageNum}"]`
                              ) as HTMLElement | null;
                              if (!pageEl) return;
                              const pageRect = pageEl.getBoundingClientRect();
                              const pt = clientToPct(e.clientX, e.clientY, pageRect);
                              dragBoxRef.current = {
                                id: box.id,
                                page: pageNum,
                                offsetX: pt.xPct - box.xPct,
                                offsetY: pt.yPct - box.yPct,
                                pageRect,
                              };
                              pageEl.setPointerCapture(e.pointerId);
                            }}
                            className="text-[#9CA3AF] hover:text-[#4B5563] cursor-grab active:cursor-grabbing"
                          >
                            <GripHorizontal className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Delete text box"
                            onClick={() => {
                              setBoxes((prev) => prev.filter((b) => b.id !== box.id));
                              telemetry.recordBoxDelete(box);
                            }}
                            className="text-[#9CA3AF] hover:text-[#B91C1C] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}

                      {isReadOnly ? (
                        <div className="px-2 py-1.5 text-xs text-[#111827] whitespace-pre-wrap break-words leading-snug">
                          {box.text || ' '}
                        </div>
                      ) : (
                        <textarea
                          data-box-id={box.id}
                          data-page={box.page}
                          aria-label={`Answer box on page ${box.page}`}
                          autoFocus={isFocused && box.text.length === 0}
                          value={box.text}
                          rows={3}
                          placeholder="Type answer..."
                          onFocus={() => setActiveBoxId(box.id)}
                          onKeyDown={() => telemetry.recordKeydown(box.page, box.id)}
                          onBeforeInput={(e) => {
                            const native = e.nativeEvent as InputEvent;
                            telemetry.recordBeforeInput(
                              box.page,
                              box.id,
                              native.inputType || 'insertText'
                            );
                          }}
                          onChange={(e) => {
                            const native = e.nativeEvent as InputEvent;
                            updateBoxText(
                              box,
                              e.target.value,
                              native?.inputType || 'insertText'
                            );
                          }}
                          onPaste={() => {
                            // Never read or access clipboardData
                            telemetry.recordBoxPaste(box.page, box.id, box.xPct, box.yPct);
                          }}
                          className="w-full flex-1 resize px-2 py-1.5 text-xs text-[#111827] bg-transparent focus:outline-none leading-snug min-h-[54px]"
                        />
                      )}
                    </div>
                  );
                })}
              </PdfPageSurface>
            );
          })
        )}
      </main>
    </div>
  );
};
