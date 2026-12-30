import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Circle,
  Highlighter,
  MousePointer2,
  Pencil,
  Send,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  AssignmentRecord,
  PdfDocumentRecord,
  PointPct,
  TeacherAnnotation,
  TeacherAnnotationKind,
} from '../types';
import { clientToPct, normalizeRectPct } from '../utils/geometry';
import { AnnotationOverlayView } from './AnnotationOverlayView';
import { loadPdfFromBytes, PdfPageSurface, type LoadedPdfDocument } from './PdfPageSurface';

type ToolMode = 'select' | TeacherAnnotationKind;

interface TeacherAnnotationEditorProps {
  pdf: PdfDocumentRecord;
  existingAssignment?: AssignmentRecord | null;
  students: Array<{ id: string; fullName: string; email: string }>;
  onClose: () => void;
  onSaved: () => void;
}

const COLOR_OPTIONS: Record<TeacherAnnotationKind, Array<{ label: string; value: string }>> = {
  draw: [
    { label: 'Blue', value: '#1D4ED8' },
    { label: 'Red', value: '#DC2626' },
    { label: 'Green', value: '#059669' },
  ],
  circle: [
    { label: 'Red', value: '#DC2626' },
    { label: 'Blue', value: '#1D4ED8' },
    { label: 'Amber', value: '#D97706' },
  ],
  highlight: [
    { label: 'Yellow', value: '#FEF08A' },
    { label: 'Sky', value: '#BAE6FD' },
    { label: 'Mint', value: '#BBF7D0' },
  ],
  prompt: [{ label: 'Blue', value: '#1D4ED8' }],
};

export const TeacherAnnotationEditor: React.FC<TeacherAnnotationEditorProps> = ({
  pdf,
  existingAssignment,
  students,
  onClose,
  onSaved,
}) => {
  const [pdfDoc, setPdfDoc] = useState<LoadedPdfDocument | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [tool, setTool] = useState<ToolMode>('prompt');
  const [activeColor, setActiveColor] = useState('#1D4ED8');
  const [annotations, setAnnotations] = useState<TeacherAnnotation[]>(
    existingAssignment?.annotations ?? []
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftAnn, setDraftAnn] = useState<TeacherAnnotation | null>(null);

  // Assignment metadata state
  const [title, setTitle] = useState(existingAssignment?.title ?? pdf.title);
  const [instructions, setInstructions] = useState(existingAssignment?.instructions ?? '');
  const [dueDate, setDueDate] = useState(existingAssignment?.dueDate ?? '');
  const [assignedAll, setAssignedAll] = useState(existingAssignment?.assignedAll ?? true);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>(
    existingAssignment?.assignedStudentIds ?? []
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const dragStartRef = useRef<{ page: number; start: PointPct } | null>(null);

  useEffect(() => {
    let active = true;
    let loaded: LoadedPdfDocument | null = null;
    setLoadError(null);

    api
      .fetchPdfBytes(pdf.id)
      .then((bytes) => loadPdfFromBytes(bytes))
      .then((doc) => {
        if (!active) {
          void doc.destroy();
          return;
        }
        loaded = doc;
        setPdfDoc(doc);
      })
      .catch((err) => {
        if (active) setLoadError(err instanceof Error ? err.message : 'Unable to render PDF.');
      });

    return () => {
      active = false;
      if (loaded) void loaded.destroy();
    };
  }, [pdf.id]);

  const selectTool = (nextTool: ToolMode) => {
    setTool(nextTool);
    if (nextTool === 'draw') setActiveColor('#1D4ED8');
    else if (nextTool === 'circle') setActiveColor('#DC2626');
    else if (nextTool === 'highlight') setActiveColor('#FEF08A');
    else if (nextTool === 'prompt') setActiveColor('#1D4ED8');
  };

  const handlePagePointerDown = (pageNumber: number, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (tool === 'select') {
      setSelectedId(null);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const pt = clientToPct(e.clientX, e.clientY, rect);

    if (tool === 'prompt') {
      const id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `ann-${Date.now()}`;
      const newPrompt: TeacherAnnotation = {
        id,
        page: pageNumber,
        kind: 'prompt',
        color: '#1D4ED8',
        xPct: Math.min(pt.xPct, 66),
        yPct: Math.min(pt.yPct, 90),
        widthPct: 32,
        heightPct: 7,
        text: 'Answer this question in the space below.',
      };
      setAnnotations((prev) => [...prev, newPrompt]);
      setSelectedId(id);
      setTool('select');
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { page: pageNumber, start: pt };
    const draftId = `draft-${Date.now()}`;
    if (tool === 'draw') {
      setDraftAnn({
        id: draftId,
        page: pageNumber,
        kind: 'draw',
        color: activeColor,
        strokeWidth: 0.48,
        points: [pt],
      });
    } else {
      setDraftAnn({
        id: draftId,
        page: pageNumber,
        kind: tool,
        color: activeColor,
        xPct: pt.xPct,
        yPct: pt.yPct,
        widthPct: 0.5,
        heightPct: 0.5,
      });
    }
  };

  const handlePagePointerMove = (pageNumber: number, e: React.PointerEvent<HTMLDivElement>) => {
    const startState = dragStartRef.current;
    if (!startState || startState.page !== pageNumber || !draftAnn) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pt = clientToPct(e.clientX, e.clientY, rect);

    if (draftAnn.kind === 'draw') {
      setDraftAnn((prev) =>
        prev
          ? {
              ...prev,
              points: [...(prev.points || []), pt],
            }
          : null
      );
    } else {
      const box = normalizeRectPct(startState.start, pt);
      setDraftAnn((prev) => (prev ? { ...prev, ...box } : null));
    }
  };

  const handlePagePointerUp = () => {
    if (!dragStartRef.current || !draftAnn) return;
    dragStartRef.current = null;
    const finalized: TeacherAnnotation = {
      ...draftAnn,
      id:
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `ann-${Date.now()}`,
    };
    const isMeaningful =
      finalized.kind === 'draw'
        ? (finalized.points?.length ?? 0) >= 2
        : (finalized.widthPct ?? 0) >= 1.5 && (finalized.heightPct ?? 0) >= 1;

    if (isMeaningful) {
      setAnnotations((prev) => [...prev, finalized]);
      setSelectedId(finalized.id);
    }
    setDraftAnn(null);
  };

  const selectedAnnotation = annotations.find((a) => a.id === selectedId) ?? null;

  const handleSaveAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setSaveError('Please enter an assignment title.');
      return;
    }
    setSaveError(null);
    setSaving(true);
    try {
      if (existingAssignment) {
        await api.teacherUpdateAssignment(existingAssignment.id, {
          title: title.trim(),
          instructions: instructions.trim(),
          dueDate: dueDate || null,
          annotations,
          assignedAll,
          assignedStudentIds: selectedStudentIds,
        });
      } else {
        await api.teacherCreateAssignment({
          pdfId: pdf.id,
          title: title.trim(),
          instructions: instructions.trim(),
          dueDate: dueDate || null,
          annotations,
          assignedAll,
          assignedStudentIds: selectedStudentIds,
        });
      }
      onSaved();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save assignment.');
    } finally {
      setSaving(false);
    }
  };

  const toggleStudent = (sid: string) => {
    setSelectedStudentIds((prev) =>
      prev.includes(sid) ? prev.filter((id) => id !== sid) : [...prev, sid]
    );
  };

  return (
    <div className="fixed inset-0 z-40 bg-[#F0F2F5] flex flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="bg-white border-b border-[#E2E5EB] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#374151] hover:text-[#111827] cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
          <span className="text-[#D1D5DB]">|</span>
          <h1 className="text-sm font-semibold text-[#111827] truncate">{pdf.title}</h1>
        </div>

        {/* Annotation tools */}
        <div className="flex items-center gap-1 p-1 bg-[#F3F4F6] rounded-lg">
          {(
            [
              ['select', 'Select', MousePointer2],
              ['draw', 'Draw', Pencil],
              ['circle', 'Circle', Circle],
              ['highlight', 'Highlight', Highlighter],
              ['prompt', 'Prompt', Type],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => selectTool(id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                tool === id
                  ? 'bg-white text-[#1D4ED8] shadow-xs'
                  : 'text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {tool !== 'select' && tool !== 'prompt' && (
            <div className="flex items-center gap-1 mr-1">
              {COLOR_OPTIONS[tool].map((c) => (
                <button
                  key={c.value}
                  type="button"
                  aria-label={`Color ${c.label}`}
                  onClick={() => setActiveColor(c.value)}
                  className={`w-5 h-5 rounded-full border cursor-pointer ${
                    activeColor === c.value ? 'ring-2 ring-offset-1 ring-[#1D4ED8]' : 'border-[#CBD5E1]'
                  }`}
                  style={{ backgroundColor: c.value }}
                />
              ))}
            </div>
          )}

          <button
            type="button"
            aria-label="Undo last annotation"
            onClick={() => setAnnotations((prev) => prev.slice(0, -1))}
            disabled={annotations.length === 0}
            className="p-1.5 rounded-md border border-[#D1D5DB] text-[#374151] hover:bg-[#F9FAFB] disabled:opacity-40 cursor-pointer"
          >
            <Undo2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
            className="p-1.5 rounded-md border border-[#D1D5DB] text-[#374151] hover:bg-[#F9FAFB] cursor-pointer"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-xs font-mono tabular-nums text-[#4B5563] w-10 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.15).toFixed(2))))}
            className="p-1.5 rounded-md border border-[#D1D5DB] text-[#374151] hover:bg-[#F9FAFB] cursor-pointer"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main split workspace */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* PDF Canvas stage */}
        <div className="flex-1 overflow-auto workspace-scroll px-4 sm:px-8 py-6 space-y-8">
          {loadError ? (
            <div className="max-w-lg mx-auto bg-white border border-[#FECACA] rounded-xl p-6 text-sm text-[#991B1B]">
              {loadError}
            </div>
          ) : !pdfDoc ? (
            <div className="max-w-lg mx-auto bg-white border border-[#E2E5EB] rounded-xl p-10 text-center text-sm text-[#6B7280]">
              Loading PDF pages...
            </div>
          ) : (
            Array.from({ length: pdfDoc.numPages }, (_, idx) => idx + 1).map((pageNum) => {
              const displayAnns =
                draftAnn && draftAnn.page === pageNum ? [...annotations, draftAnn] : annotations;
              return (
                <PdfPageSurface
                  key={pageNum}
                  pdfDoc={pdfDoc}
                  pageNumber={pageNum}
                  zoom={zoom}
                  overlayClassName={
                    tool === 'select'
                      ? 'cursor-default'
                      : tool === 'prompt'
                        ? 'cursor-text'
                        : 'cursor-crosshair touch-none'
                  }
                  onPointerDown={(e) => handlePagePointerDown(pageNum, e)}
                  onPointerMove={(e) => handlePagePointerMove(pageNum, e)}
                  onPointerUp={handlePagePointerUp}
                >
                  <AnnotationOverlayView
                    annotations={displayAnns}
                    pageNumber={pageNum}
                    selectedId={selectedId}
                    onSelectAnnotation={setSelectedId}
                    interactive={tool === 'select'}
                  />
                </PdfPageSurface>
              );
            })
          )}
        </div>

        {/* Right Assignment Configuration Sidebar */}
        <aside className="w-full lg:w-[340px] bg-white border-t lg:border-t-0 lg:border-l border-[#E2E5EB] p-5 flex flex-col gap-6 shrink-0 overflow-y-auto">
          {selectedAnnotation && (
            <div className="border border-[#E2E5EB] rounded-lg p-3.5 bg-[#F9FAFB] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#111827] capitalize">
                  Selected {selectedAnnotation.kind} · Page {selectedAnnotation.page}
                </span>
                <button
                  type="button"
                  aria-label="Delete selected annotation"
                  onClick={() => {
                    setAnnotations((prev) => prev.filter((a) => a.id !== selectedAnnotation.id));
                    setSelectedId(null);
                  }}
                  className="text-[#6B7280] hover:text-[#B91C1C] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              {selectedAnnotation.kind === 'prompt' && (
                <div>
                  <label
                    htmlFor="prompt-text-edit"
                    className="block text-[11px] font-medium text-[#4B5563] mb-1"
                  >
                    Prompt text
                  </label>
                  <textarea
                    id="prompt-text-edit"
                    rows={3}
                    value={selectedAnnotation.text ?? ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setAnnotations((prev) =>
                        prev.map((a) => (a.id === selectedAnnotation.id ? { ...a, text: val } : a))
                      );
                    }}
                    className="w-full text-xs border border-[#D1D5DB] rounded-md px-2.5 py-2 bg-white focus:outline-none focus:border-[#1D4ED8]"
                  />
                </div>
              )}
            </div>
          )}

          <form onSubmit={handleSaveAssignment} className="space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-[#111827]">
                {existingAssignment ? 'Edit assignment' : 'Assign worksheet'}
              </h2>
              <p className="text-xs text-[#6B7280] mt-0.5 tabular-nums">
                {annotations.length} annotation{annotations.length === 1 ? '' : 's'} placed
              </p>
            </div>

            <div>
              <label htmlFor="asg-title" className="block text-xs font-medium text-[#374151] mb-1">
                Title
              </label>
              <input
                id="asg-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full text-sm border border-[#D1D5DB] rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="asg-due" className="block text-xs font-medium text-[#374151] mb-1">
                Due date
              </label>
              <input
                id="asg-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full text-sm border border-[#D1D5DB] rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label
                htmlFor="asg-instructions"
                className="block text-xs font-medium text-[#374151] mb-1"
              >
                General instructions
              </label>
              <textarea
                id="asg-instructions"
                rows={3}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Complete each question directly on the worksheet..."
                className="w-full text-sm border border-[#D1D5DB] rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
              />
            </div>

            <fieldset className="space-y-2">
              <legend className="text-xs font-medium text-[#374151]">Assign to</legend>
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#F3F4F6] rounded-lg">
                <button
                  type="button"
                  onClick={() => setAssignedAll(true)}
                  className={`py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    assignedAll ? 'bg-white text-[#111827] shadow-xs' : 'text-[#4B5563]'
                  }`}
                >
                  Whole class
                </button>
                <button
                  type="button"
                  onClick={() => setAssignedAll(false)}
                  className={`py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    !assignedAll ? 'bg-white text-[#111827] shadow-xs' : 'text-[#4B5563]'
                  }`}
                >
                  Selected
                </button>
              </div>

              {!assignedAll && (
                <div className="border border-[#E2E5EB] rounded-lg max-h-44 overflow-y-auto divide-y divide-[#F3F4F6]">
                  {students.length === 0 ? (
                    <div className="p-3 text-xs text-[#6B7280]">No students enrolled yet.</div>
                  ) : (
                    students.map((st) => {
                      const checked = selectedStudentIds.includes(st.id);
                      return (
                        <label
                          key={st.id}
                          className="flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-[#F9FAFB]"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleStudent(st.id)}
                            className="rounded border-[#D1D5DB] text-[#1D4ED8]"
                          />
                          <span className="font-medium text-[#111827] truncate">{st.fullName}</span>
                        </label>
                      );
                    })
                  )}
                </div>
              )}
            </fieldset>

            {saveError && (
              <div className="text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3 py-2">
                {saveError}
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-medium rounded-lg bg-[#1D4ED8] text-white hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              {saving
                ? 'Saving...'
                : existingAssignment
                  ? 'Save changes'
                  : 'Publish assignment'}
            </button>
          </form>
        </aside>
      </div>
    </div>
  );
};
