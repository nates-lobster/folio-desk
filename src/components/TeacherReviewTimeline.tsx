import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ClipboardPaste,
  EyeOff,
  Keyboard,
  Pause,
  Play,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { api } from '../api/client';
import type { StudentTextBox, TeacherAnnotation, TelemetryEventRecord } from '../types';
import {
  buildTimelineModel,
  describeEvent,
  formatClockTime,
  formatElapsed,
  reconstructStateAt,
} from '../utils/timeline';
import { formatDateTime } from '../utils/validation';
import { AnnotationOverlayView } from './AnnotationOverlayView';
import { loadPdfFromBytes, PdfPageSurface, type LoadedPdfDocument } from './PdfPageSurface';

interface TeacherReviewTimelineProps {
  initialAttemptId: string;
  onClose: () => void;
}

type EventFilter = 'all' | 'focus' | 'paste' | 'typing';

export const TeacherReviewTimeline: React.FC<TeacherReviewTimelineProps> = ({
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
    pdfId: string;
    pdfTitle: string;
    pdfPageCount: number;
    annotations: TeacherAnnotation[];
    studentId: string;
    studentName: string;
    studentEmail: string;
    attemptNumber: number;
    status: 'in_progress' | 'submitted';
    startedAt: number;
    submittedAt: number | null;
    updatedAt: number;
    boxes: StudentTextBox[];
  } | null>(null);
  const [siblingAttempts, setSiblingAttempts] = useState<
    Array<{
      id: string;
      attemptNumber: number;
      status: 'in_progress' | 'submitted';
      startedAt: number;
      submittedAt: number | null;
      updatedAt: number;
    }>
  >([]);
  const [events, setEvents] = useState<TelemetryEventRecord[]>([]);
  const [pdfDoc, setPdfDoc] = useState<LoadedPdfDocument | null>(null);
  const [zoom, setZoom] = useState(0.95);

  const [scrubTs, setScrubTs] = useState<number>(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(10);
  const [eventFilter, setEventFilter] = useState<EventFilter>('all');

  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setPlaying(false);

    api
      .teacherAttemptDetail(attemptId)
      .then((res) => {
        if (!active) return;
        setAttempt(res.attempt);
        setSiblingAttempts(res.siblingAttempts);
        setEvents(res.events);
        const end = res.attempt.submittedAt ?? res.attempt.updatedAt;
        setScrubTs(end);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load submission.');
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
        // Error surfaced cleanly via empty state if needed
      });

    return () => {
      active = false;
      if (loaded) void loaded.destroy();
    };
  }, [attempt?.pdfId]);

  const timeline = useMemo(() => {
    if (!attempt) return null;
    return buildTimelineModel(attempt, events);
  }, [attempt, events]);

  const reconstructed = useMemo(() => {
    if (!attempt || !timeline) return null;
    return reconstructStateAt(timeline.allEvents, scrubTs, attempt.boxes);
  }, [attempt, timeline, scrubTs]);

  // Playback loop
  useEffect(() => {
    if (!playing || !timeline) return;
    const stepMs = 80;
    const timer = setInterval(() => {
      setScrubTs((prev) => {
        const next = prev + stepMs * speed;
        if (next >= timeline.endTs) {
          setPlaying(false);
          return timeline.endTs;
        }
        return next;
      });
    }, stepMs);
    return () => clearInterval(timer);
  }, [playing, speed, timeline]);

  const scrubPct = timeline
    ? Math.max(0, Math.min(100, ((scrubTs - timeline.startTs) / timeline.durationMs) * 100))
    : 0;

  const updateScrubFromClientX = (clientX: number) => {
    if (!timeline || !trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    setScrubTs(Math.round(timeline.startTs + ratio * timeline.durationMs));
  };

  const filteredEvents = useMemo(() => {
    if (!timeline) return [];
    // Skip raw high-frequency pointer_move rows in the readable log unless there are very few events
    const meaningful = timeline.allEvents.filter((e) => e.type !== 'pointer_move');
    return meaningful.filter((ev) => {
      if (eventFilter === 'all') return true;
      return describeEvent(ev).category === eventFilter;
    });
  }, [timeline, eventFilter]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center text-sm text-[#6B7280]">
        Loading review session...
      </div>
    );
  }

  if (error || !attempt || !timeline || !reconstructed) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] p-8 flex flex-col items-center justify-center gap-4">
        <div className="max-w-md w-full bg-white border border-[#FECACA] rounded-xl p-6 text-sm text-[#991B1B]">
          {error || 'Submission could not be loaded.'}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-sm font-medium rounded-lg border border-[#D1D5DB] bg-white text-[#111827] cursor-pointer"
        >
          Back to dashboard
        </button>
      </div>
    );
  }

  const activeInfo = reconstructed.activeEvent ? describeEvent(reconstructed.activeEvent) : null;

  return (
    <div className="fixed inset-0 z-40 bg-[#F2F4F7] flex flex-col overflow-hidden">
      {/* Top review bar */}
      <header className="bg-white border-b border-[#E2E5EB] px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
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
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-[#111827] truncate">
              {attempt.studentName} · {attempt.assignmentTitle}
            </h1>
            <p className="text-xs text-[#6B7280] tabular-nums truncate">
              Started {formatDateTime(attempt.startedAt)}
              {attempt.submittedAt ? ` · Submitted ${formatDateTime(attempt.submittedAt)}` : ' · In progress'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {siblingAttempts.length > 1 && (
            <div className="flex items-center gap-1 p-1 bg-[#F3F4F6] rounded-lg">
              {siblingAttempts.map((sib) => (
                <button
                  key={sib.id}
                  type="button"
                  onClick={() => setAttemptId(sib.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    sib.id === attempt.id
                      ? 'bg-white text-[#111827] shadow-xs'
                      : 'text-[#4B5563] hover:text-[#111827]'
                  }`}
                >
                  Attempt {sib.attemptNumber}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.15).toFixed(2))))}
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
              onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
              className="p-1.5 rounded-md border border-[#D1D5DB] text-[#374151] hover:bg-[#F9FAFB] cursor-pointer"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main split: PDF stage + Event log inspector */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* PDF Viewer with reconstructed student boxes at scrubbed timestamp */}
        <div className="flex-1 overflow-auto workspace-scroll px-4 sm:px-8 py-6 pb-10 space-y-8">
          {!pdfDoc ? (
            <div className="max-w-lg mx-auto bg-white border border-[#E2E5EB] rounded-xl p-10 text-center text-sm text-[#6B7280]">
              Rendering worksheet pages...
            </div>
          ) : (
            Array.from({ length: pdfDoc.numPages }, (_, idx) => idx + 1).map((pageNum) => {
              const pageBoxes = reconstructed.boxes.filter((b) => b.page === pageNum);
              const showPointer = reconstructed.pointer && reconstructed.pointer.page === pageNum;
              return (
                <PdfPageSurface key={pageNum} pdfDoc={pdfDoc} pageNumber={pageNum} zoom={zoom}>
                  {/* Read-only teacher annotations */}
                  <AnnotationOverlayView annotations={attempt.annotations} pageNumber={pageNum} />

                  {/* Reconstructed student text boxes at scrubbed time */}
                  {pageBoxes.map((box) => {
                    const isFocused = reconstructed.activeBoxId === box.id;
                    return (
                      <div
                        key={box.id}
                        className={`absolute rounded border px-2 py-1.5 text-xs leading-snug bg-white/95 text-[#111827] whitespace-pre-wrap break-words overflow-hidden transition-shadow ${
                          isFocused
                            ? 'border-[#2563EB] ring-2 ring-[#BFDBFE] shadow-sm'
                            : 'border-[#94A3B8]'
                        }`}
                        style={{
                          left: `${box.xPct}%`,
                          top: `${box.yPct}%`,
                          width: `${box.widthPct}%`,
                          minHeight: `${Math.max(4, box.heightPct)}%`,
                        }}
                      >
                        {box.text || (
                          <span className="text-[#9CA3AF] italic">Empty text box</span>
                        )}
                      </div>
                    );
                  })}

                  {/* Last known pointer location indicator */}
                  {showPointer && reconstructed.pointer && (
                    <div
                      aria-hidden="true"
                      className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none w-3.5 h-3.5 rounded-full border-2 border-white bg-[#059669] shadow"
                      style={{
                        left: `${reconstructed.pointer.xPct}%`,
                        top: `${reconstructed.pointer.yPct}%`,
                      }}
                    />
                  )}
                </PdfPageSurface>
              );
            })
          )}
        </div>

        {/* Right inspector panel */}
        <aside className="w-full lg:w-[340px] bg-white border-t lg:border-t-0 lg:border-l border-[#E2E5EB] flex flex-col shrink-0 max-h-[420px] lg:max-h-none">
          {/* Summary figures */}
          <div className="p-4 border-b border-[#E2E5EB] grid grid-cols-2 gap-3 text-xs">
            <div>
              <span className="text-[#6B7280] block">Active typing</span>
              <span className="text-base font-semibold text-[#111827] font-mono tabular-nums">
                {formatElapsed(timeline.activeTypingMs)}
              </span>
            </div>
            <div>
              <span className="text-[#6B7280] block">Idle time</span>
              <span className="text-base font-semibold text-[#111827] font-mono tabular-nums">
                {formatElapsed(timeline.idleMs)}
              </span>
            </div>
            <div>
              <span className="text-[#B45309] flex items-center gap-1 font-medium">
                <EyeOff className="w-3.5 h-3.5" /> Focus changes
              </span>
              <span className="text-base font-semibold text-[#111827] font-mono tabular-nums">
                {timeline.focusLossCount}
              </span>
            </div>
            <div>
              <span className="text-[#B91C1C] flex items-center gap-1 font-medium">
                <ClipboardPaste className="w-3.5 h-3.5" /> Paste events
              </span>
              <span className="text-base font-semibold text-[#111827] font-mono tabular-nums">
                {timeline.pasteCount}
              </span>
            </div>
          </div>

          {/* Current timestamp inspector */}
          <div className="px-4 py-3 border-b border-[#E2E5EB] bg-[#F9FAFB]">
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="font-mono tabular-nums font-semibold text-[#111827]">
                {formatElapsed(scrubTs - timeline.startTs)} / {formatElapsed(timeline.durationMs)}
              </span>
              <span className="text-[#6B7280] font-mono tabular-nums">
                {formatClockTime(scrubTs)}
              </span>
            </div>
            {activeInfo ? (
              <div className="text-xs text-[#374151]">
                <span className="font-semibold text-[#111827]">{activeInfo.label}</span>
                {reconstructed.isAway && (
                  <span className="ml-2 text-[#B45309] font-medium">· Away from tab</span>
                )}
                <div className="text-[#6B7280] mt-0.5">{activeInfo.detail}</div>
              </div>
            ) : (
              <div className="text-xs text-[#6B7280]">At session start</div>
            )}
          </div>

          {/* Filter controls */}
          <div className="px-4 py-2.5 border-b border-[#E2E5EB] flex items-center gap-1">
            {(
              [
                ['all', 'All'],
                ['typing', 'Typing'],
                ['focus', 'Focus'],
                ['paste', 'Pastes'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setEventFilter(key)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                  eventFilter === key
                    ? 'bg-[#1D4ED8] text-white'
                    : 'text-[#4B5563] hover:bg-[#F3F4F6]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Scrollable event log */}
          <div className="flex-1 overflow-y-auto divide-y divide-[#F3F4F6]">
            {filteredEvents.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#6B7280]">
                No events match this filter.
              </div>
            ) : (
              filteredEvents.map((ev) => {
                const info = describeEvent(ev);
                const isActive = reconstructed.activeEvent?.id === ev.id;
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => {
                      setPlaying(false);
                      setScrubTs(ev.ts);
                    }}
                    className={`w-full text-left px-4 py-2.5 flex items-start gap-2.5 hover:bg-[#F9FAFB] transition-colors cursor-pointer ${
                      isActive ? 'bg-[#EFF6FF]' : ''
                    }`}
                  >
                    <span className="mt-0.5 shrink-0">
                      {info.category === 'focus' ? (
                        <EyeOff className="w-3.5 h-3.5 text-[#D97706]" />
                      ) : info.category === 'paste' ? (
                        <ClipboardPaste className="w-3.5 h-3.5 text-[#DC2626]" />
                      ) : info.category === 'typing' ? (
                        <Keyboard className="w-3.5 h-3.5 text-[#2563EB]" />
                      ) : (
                        <Play className="w-3 h-3 text-[#059669]" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[#111827] truncate">
                          {info.label}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-[#6B7280] shrink-0">
                          {formatElapsed(ev.ts - timeline.startTs)}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#6B7280] truncate">{info.detail}</div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>
      </div>

      {/* Bottom scrubbable activity timeline dock */}
      <footer className="bg-white border-t border-[#E2E5EB] px-4 sm:px-6 py-3 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-2.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              aria-label={playing ? 'Pause playback' : 'Play timeline'}
              onClick={() => {
                if (scrubTs >= timeline.endTs) setScrubTs(timeline.startTs);
                setPlaying((p) => !p);
              }}
              className="w-8 h-8 rounded-full bg-[#1D4ED8] text-white flex items-center justify-center hover:bg-[#1E40AF] cursor-pointer shrink-0"
            >
              {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>

            <div className="flex items-center gap-1 p-0.5 bg-[#F3F4F6] rounded-md">
              {[1, 5, 10, 25].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSpeed(s)}
                  className={`px-2 py-0.5 text-[11px] font-mono font-medium rounded cursor-pointer ${
                    speed === s ? 'bg-white text-[#111827] shadow-xs' : 'text-[#6B7280]'
                  }`}
                >
                  {s}x
                </button>
              ))}
            </div>

            <span className="text-xs font-mono tabular-nums text-[#374151] hidden sm:inline">
              {formatElapsed(scrubTs - timeline.startTs)} / {formatElapsed(timeline.durationMs)}
            </span>
          </div>

          {/* Explicit accessible legend */}
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#4B5563]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-2 rounded-xs bg-[#2563EB] inline-block" />
              Typing bursts
            </span>
            <span className="inline-flex items-center gap-1.5">
              <EyeOff className="w-3 h-3 text-[#D97706]" />
              Focus / tab change
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ClipboardPaste className="w-3 h-3 text-[#DC2626]" />
              Paste event
            </span>
          </div>
        </div>

        {/* Multi-track visual scrubber with separated lanes */}
        <div
          ref={trackRef}
          data-testid="activity-timeline-track"
          className="relative h-20 bg-[#F8FAFC] rounded-lg border border-[#E2E5EB] select-none cursor-pointer overflow-hidden touch-none"
          onPointerDown={(e) => {
            draggingRef.current = true;
            setPlaying(false);
            e.currentTarget.setPointerCapture(e.pointerId);
            updateScrubFromClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (!draggingRef.current) return;
            updateScrubFromClientX(e.clientX);
          }}
          onPointerUp={() => {
            draggingRef.current = false;
          }}
        >
          {/* Away / out-of-focus background bands */}
          {timeline.awaySpans.map((span, idx) => (
            <div
              key={`away-${idx}`}
              className="absolute top-0 bottom-0 bg-[#FEF3C7]/75 border-x border-[#F59E0B]/40"
              style={{ left: `${span.startPct}%`, width: `${span.widthPct}%` }}
            />
          ))}

          {/* Subtle lane dividers */}
          <div className="absolute left-0 right-0 top-[26px] border-t border-dashed border-[#E2E8F0] pointer-events-none" />
          <div className="absolute left-0 right-0 top-[52px] border-t border-dashed border-[#E2E8F0] pointer-events-none" />

          {/* Lane 1: Focus / tab markers */}
          {timeline.focusMarkers.map((m) => (
            <button
              key={m.id}
              type="button"
              title={`${m.label} at ${formatElapsed(m.ts - timeline.startTs)}`}
              aria-label={`${m.label} at ${formatElapsed(m.ts - timeline.startTs)}`}
              onClick={(e) => {
                e.stopPropagation();
                setPlaying(false);
                setScrubTs(m.ts);
              }}
              className="absolute top-[5px] -translate-x-1/2 w-4 h-4 rounded-full bg-[#FEF3C7] border border-[#D97706] flex items-center justify-center hover:scale-110 transition-transform cursor-pointer z-10"
              style={{ left: `${m.offsetPct}%` }}
            >
              <EyeOff className="w-2.5 h-2.5 text-[#B45309]" />
            </button>
          ))}

          {/* Lane 2: Paste event markers */}
          {timeline.pasteMarkers.map((m) => (
            <button
              key={m.id}
              type="button"
              title={`${m.label} at ${formatElapsed(m.ts - timeline.startTs)}`}
              aria-label={`${m.label} at ${formatElapsed(m.ts - timeline.startTs)}`}
              onClick={(e) => {
                e.stopPropagation();
                setPlaying(false);
                setScrubTs(m.ts);
              }}
              className="absolute top-[30px] -translate-x-1/2 w-5 h-5 rounded-full bg-[#FEE2E2] border border-[#DC2626] flex items-center justify-center hover:scale-110 transition-transform cursor-pointer z-20"
              style={{ left: `${m.offsetPct}%` }}
            >
              <ClipboardPaste className="w-3 h-3 text-[#B91C1C]" />
            </button>
          ))}

          {/* Lane 3: Typing activity burst track */}
          <div className="absolute left-0 right-0 bottom-[6px] h-4">
            {timeline.bursts.map((burst, idx) => (
              <div
                key={`burst-${idx}`}
                title={`Typing burst (${burst.eventCount} events, ${formatElapsed(burst.endTs - burst.startTs)})`}
                className="absolute top-0 bottom-0 rounded-xs bg-[#2563EB]/90"
                style={{ left: `${burst.startPct}%`, width: `${burst.widthPct}%` }}
              />
            ))}
          </div>

          {/* Scrubber playhead */}
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-[#111827] pointer-events-none z-30"
            style={{ left: `${scrubPct}%` }}
          >
            <div className="w-2.5 h-2.5 -ml-[4px] -mt-0.5 rounded-full bg-[#111827]" />
          </div>
        </div>

        {/* Accessible range input mirrored to scrubber */}
        <label htmlFor="timeline-scrubber-input" className="sr-only">
          Scrub activity timeline
        </label>
        <input
          id="timeline-scrubber-input"
          type="range"
          min={timeline.startTs}
          max={timeline.endTs}
          value={scrubTs}
          onChange={(e) => {
            setPlaying(false);
            setScrubTs(Number(e.target.value));
          }}
          className="sr-only"
        />
        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#6B7280] mt-1">
          <span>Start · {formatClockTime(timeline.startTs)}</span>
          <span>
            {attempt.submittedAt ? 'Submit' : 'Latest'} · {formatClockTime(timeline.endTs)}
          </span>
        </div>
      </footer>
    </div>
  );
};
