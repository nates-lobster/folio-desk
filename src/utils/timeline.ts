import type {
  AttemptRecord,
  StudentTextBox,
  TelemetryEventRecord,
  TelemetryEventType,
} from '../types';

export interface TypingBurst {
  startTs: number;
  endTs: number;
  startPct: number;
  widthPct: number;
  eventCount: number;
  page: number | null;
  boxId: string | null;
  netDelta: number;
}

export interface TimelineMarker {
  id: string;
  ts: number;
  offsetPct: number;
  category: 'focus' | 'paste' | 'session' | 'typing';
  type: TelemetryEventType;
  label: string;
  detail: string;
  page: number | null;
  boxId: string | null;
  xPct: number | null;
  yPct: number | null;
}

export interface TimelineModel {
  startTs: number;
  endTs: number;
  durationMs: number;
  activeTypingMs: number;
  idleMs: number;
  focusLossCount: number;
  pasteCount: number;
  typingEventCount: number;
  bursts: TypingBurst[];
  focusMarkers: TimelineMarker[];
  pasteMarkers: TimelineMarker[];
  sessionMarkers: TimelineMarker[];
  awaySpans: Array<{ startTs: number; endTs: number; startPct: number; widthPct: number }>;
  allEvents: TelemetryEventRecord[];
}

export interface ReconstructedState {
  boxes: StudentTextBox[];
  pointer: { xPct: number; yPct: number; page: number; pointerType: string } | null;
  activeEvent: TelemetryEventRecord | null;
  isAway: boolean;
  activeBoxId: string | null;
}

const TYPING_TYPES = new Set<TelemetryEventType>([
  'keydown',
  'beforeinput',
  'input',
  'text_snapshot',
]);

const FOCUS_LOSS_TYPES = new Set<TelemetryEventType>([
  'visibility_hidden',
  'window_blur',
]);

const FOCUS_GAIN_TYPES = new Set<TelemetryEventType>([
  'visibility_visible',
  'window_focus',
]);

export function formatElapsed(ms: number): string {
  const safeMs = Math.max(0, Math.floor(ms));
  const totalSec = Math.floor(safeMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function formatClockTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

export function describeEvent(event: TelemetryEventRecord): {
  label: string;
  detail: string;
  category: 'focus' | 'paste' | 'session' | 'typing';
} {
  const pageText = event.page ? `Page ${event.page}` : '';
  const boxText = event.boxId ? `Box ${event.boxId.slice(0, 6)}` : '';
  const loc = [pageText, boxText].filter(Boolean).join(' · ');

  switch (event.type) {
    case 'session_start':
      return { label: 'Started', detail: 'Student opened the assignment', category: 'session' };
    case 'session_save':
      return { label: 'Saved progress', detail: loc || 'Draft saved', category: 'session' };
    case 'session_submit':
      return { label: 'Submitted', detail: 'Assignment attempt submitted', category: 'session' };
    case 'visibility_hidden':
      return { label: 'Tab hidden', detail: 'Left browser tab or minimized window', category: 'focus' };
    case 'visibility_visible':
      return { label: 'Tab visible', detail: 'Returned to assignment tab', category: 'focus' };
    case 'window_blur':
      return { label: 'Window unfocused', detail: 'Switched away from browser window', category: 'focus' };
    case 'window_focus':
      return { label: 'Window focused', detail: 'Returned focus to assignment window', category: 'focus' };
    case 'paste':
      return {
        label: 'Paste event',
        detail: loc ? `Clipboard paste detected (${loc}); contents not recorded` : 'Clipboard paste detected; contents not recorded',
        category: 'paste',
      };
    case 'keydown':
      return { label: 'Key activity', detail: loc || 'Keyboard input', category: 'typing' };
    case 'beforeinput':
      return {
        label: 'Typing input',
        detail: [loc, event.inputType ? `type: ${event.inputType}` : ''].filter(Boolean).join(' · ') || 'Text input',
        category: 'typing',
      };
    case 'input': {
      const delta = typeof event.lengthDelta === 'number'
        ? `${event.lengthDelta >= 0 ? '+' : ''}${event.lengthDelta} chars`
        : '';
      return {
        label: 'Text changed',
        detail: [loc, event.inputType, delta].filter(Boolean).join(' · ') || 'Text updated',
        category: 'typing',
      };
    }
    case 'text_snapshot':
      return { label: 'Snapshot saved', detail: loc || 'Debounced text update', category: 'typing' };
    case 'box_create':
      return { label: 'Added text box', detail: loc || 'Placed response box', category: 'session' };
    case 'box_move':
      return { label: 'Moved text box', detail: loc || 'Repositioned box', category: 'session' };
    case 'box_delete':
      return { label: 'Removed text box', detail: loc || 'Deleted box', category: 'session' };
    case 'pointer_enter':
      return { label: 'Pointer entered', detail: pageText || 'Document area', category: 'session' };
    case 'pointer_leave':
      return { label: 'Pointer left', detail: pageText || 'Document area', category: 'session' };
    case 'pointer_down':
      return {
        label: 'Pointer click',
        detail: [pageText, event.pointerType || 'mouse'].filter(Boolean).join(' · '),
        category: 'session',
      };
    case 'pointer_move':
      return {
        label: 'Pointer move',
        detail: [
          pageText,
          event.xPct != null && event.yPct != null
            ? `${Math.round(event.xPct)}%, ${Math.round(event.yPct)}%`
            : '',
        ].filter(Boolean).join(' · '),
        category: 'session',
      };
    default:
      return { label: event.type, detail: loc, category: 'session' };
  }
}

export function buildTimelineModel(
  attempt: Pick<AttemptRecord, 'startedAt' | 'submittedAt' | 'updatedAt'>,
  events: TelemetryEventRecord[],
  typingGapMs = 4500
): TimelineModel {
  const sorted = [...events].sort((a, b) => a.ts - b.ts);
  const firstEventTs = sorted[0]?.ts ?? attempt.startedAt;
  const lastEventTs = sorted[sorted.length - 1]?.ts ?? attempt.submittedAt ?? attempt.updatedAt;

  const startTs = Math.min(attempt.startedAt, firstEventTs);
  const rawEndTs = attempt.submittedAt
    ? Math.max(attempt.submittedAt, lastEventTs)
    : Math.max(attempt.updatedAt, lastEventTs, startTs + 1000);
  const endTs = Math.max(rawEndTs, startTs + 1000);
  const durationMs = endTs - startTs;

  const toPct = (ts: number) =>
    Math.max(0, Math.min(100, ((ts - startTs) / durationMs) * 100));

  const bursts: TypingBurst[] = [];
  let currentBurst: {
    startTs: number;
    endTs: number;
    eventCount: number;
    page: number | null;
    boxId: string | null;
    netDelta: number;
  } | null = null;

  let activeTypingMs = 0;
  let focusLossCount = 0;
  let pasteCount = 0;
  let typingEventCount = 0;

  const focusMarkers: TimelineMarker[] = [];
  const pasteMarkers: TimelineMarker[] = [];
  const sessionMarkers: TimelineMarker[] = [];
  const awaySpans: Array<{ startTs: number; endTs: number; startPct: number; widthPct: number }> = [];
  let awayStartTs: number | null = null;

  const flushBurst = () => {
    if (!currentBurst) return;
    const paddedEnd = Math.min(endTs, Math.max(currentBurst.endTs, currentBurst.startTs + Math.min(1200, durationMs * 0.015)));
    const startPct = toPct(currentBurst.startTs);
    const widthPct = Math.max(0.8, toPct(paddedEnd) - startPct);
    bursts.push({
      startTs: currentBurst.startTs,
      endTs: paddedEnd,
      startPct,
      widthPct: Math.min(100 - startPct, widthPct),
      eventCount: currentBurst.eventCount,
      page: currentBurst.page,
      boxId: currentBurst.boxId,
      netDelta: currentBurst.netDelta,
    });
    activeTypingMs += Math.max(0, paddedEnd - currentBurst.startTs);
    currentBurst = null;
  };

  for (const ev of sorted) {
    if (TYPING_TYPES.has(ev.type)) {
      typingEventCount += 1;
      const delta = typeof ev.lengthDelta === 'number' ? ev.lengthDelta : 0;
      if (!currentBurst) {
        currentBurst = {
          startTs: ev.ts,
          endTs: ev.ts,
          eventCount: 1,
          page: ev.page ?? null,
          boxId: ev.boxId ?? null,
          netDelta: delta,
        };
      } else if (ev.ts - currentBurst.endTs <= typingGapMs) {
        currentBurst.endTs = ev.ts;
        currentBurst.eventCount += 1;
        currentBurst.netDelta += delta;
        if (ev.page != null) currentBurst.page = ev.page;
        if (ev.boxId != null) currentBurst.boxId = ev.boxId;
      } else {
        flushBurst();
        currentBurst = {
          startTs: ev.ts,
          endTs: ev.ts,
          eventCount: 1,
          page: ev.page ?? null,
          boxId: ev.boxId ?? null,
          netDelta: delta,
        };
      }
    } else if (FOCUS_LOSS_TYPES.has(ev.type)) {
      flushBurst();
      // Count visibility_hidden/window_blur transitions cleanly
      if (awayStartTs === null) {
        awayStartTs = ev.ts;
      }
      focusLossCount += 1;
      const info = describeEvent(ev);
      focusMarkers.push({
        id: ev.id,
        ts: ev.ts,
        offsetPct: toPct(ev.ts),
        category: 'focus',
        type: ev.type,
        label: info.label,
        detail: info.detail,
        page: ev.page ?? null,
        boxId: ev.boxId ?? null,
        xPct: ev.xPct ?? null,
        yPct: ev.yPct ?? null,
      });
    } else if (FOCUS_GAIN_TYPES.has(ev.type)) {
      if (awayStartTs !== null) {
        const sPct = toPct(awayStartTs);
        const wPct = Math.max(0.5, toPct(ev.ts) - sPct);
        awaySpans.push({
          startTs: awayStartTs,
          endTs: ev.ts,
          startPct: sPct,
          widthPct: Math.min(100 - sPct, wPct),
        });
        awayStartTs = null;
      }
      const info = describeEvent(ev);
      focusMarkers.push({
        id: ev.id,
        ts: ev.ts,
        offsetPct: toPct(ev.ts),
        category: 'focus',
        type: ev.type,
        label: info.label,
        detail: info.detail,
        page: ev.page ?? null,
        boxId: ev.boxId ?? null,
        xPct: ev.xPct ?? null,
        yPct: ev.yPct ?? null,
      });
    } else if (ev.type === 'paste') {
      pasteCount += 1;
      const info = describeEvent(ev);
      pasteMarkers.push({
        id: ev.id,
        ts: ev.ts,
        offsetPct: toPct(ev.ts),
        category: 'paste',
        type: ev.type,
        label: info.label,
        detail: info.detail,
        page: ev.page ?? null,
        boxId: ev.boxId ?? null,
        xPct: ev.xPct ?? null,
        yPct: ev.yPct ?? null,
      });
    } else if (ev.type === 'session_start' || ev.type === 'session_submit' || ev.type === 'session_save') {
      const info = describeEvent(ev);
      sessionMarkers.push({
        id: ev.id,
        ts: ev.ts,
        offsetPct: toPct(ev.ts),
        category: 'session',
        type: ev.type,
        label: info.label,
        detail: info.detail,
        page: ev.page ?? null,
        boxId: ev.boxId ?? null,
        xPct: ev.xPct ?? null,
        yPct: ev.yPct ?? null,
      });
    }
  }

  flushBurst();

  if (awayStartTs !== null) {
    const sPct = toPct(awayStartTs);
    awaySpans.push({
      startTs: awayStartTs,
      endTs,
      startPct: sPct,
      widthPct: Math.max(0.5, 100 - sPct),
    });
  }

  const boundedActive = Math.min(durationMs, activeTypingMs);
  return {
    startTs,
    endTs,
    durationMs,
    activeTypingMs: boundedActive,
    idleMs: Math.max(0, durationMs - boundedActive),
    focusLossCount,
    pasteCount,
    typingEventCount,
    bursts,
    focusMarkers,
    pasteMarkers,
    sessionMarkers,
    awaySpans,
    allEvents: sorted,
  };
}

export function reconstructStateAt(
  events: TelemetryEventRecord[],
  targetTs: number,
  finalBoxes: StudentTextBox[] = []
): ReconstructedState {
  const sorted = [...events].sort((a, b) => a.ts - b.ts);
  const boxMap = new Map<string, StudentTextBox>();
  let pointer: { xPct: number; yPct: number; page: number; pointerType: string } | null = null;
  let activeEvent: TelemetryEventRecord | null = null;
  let isAway = false;
  let activeBoxId: string | null = null;
  let sawAnyBoxSnapshotOrMutation = false;

  for (const ev of sorted) {
    if (ev.ts > targetTs) break;
    activeEvent = ev;

    if (FOCUS_LOSS_TYPES.has(ev.type)) isAway = true;
    if (FOCUS_GAIN_TYPES.has(ev.type)) isAway = false;

    if (
      ev.xPct != null &&
      ev.yPct != null &&
      ev.page != null &&
      (ev.type === 'pointer_move' || ev.type === 'pointer_down' || ev.type === 'pointer_enter')
    ) {
      pointer = {
        xPct: ev.xPct,
        yPct: ev.yPct,
        page: ev.page,
        pointerType: ev.pointerType || 'mouse',
      };
    }

    if (ev.boxesSnapshot && Array.isArray(ev.boxesSnapshot)) {
      sawAnyBoxSnapshotOrMutation = true;
      boxMap.clear();
      for (const b of ev.boxesSnapshot) {
        boxMap.set(b.id, { ...b });
      }
    }

    if (ev.type === 'box_create' && ev.boxId) {
      sawAnyBoxSnapshotOrMutation = true;
      const meta = ev.meta || {};
      boxMap.set(ev.boxId, {
        id: ev.boxId,
        page: ev.page ?? 1,
        xPct: ev.xPct ?? Number(meta.xPct ?? 10),
        yPct: ev.yPct ?? Number(meta.yPct ?? 10),
        widthPct: Number(meta.widthPct ?? 28),
        heightPct: Number(meta.heightPct ?? 10),
        text: ev.textSnapshot ?? '',
        updatedAt: ev.ts,
      });
      activeBoxId = ev.boxId;
    } else if (ev.type === 'box_move' && ev.boxId) {
      sawAnyBoxSnapshotOrMutation = true;
      const existing = boxMap.get(ev.boxId);
      const meta = ev.meta || {};
      if (existing) {
        boxMap.set(ev.boxId, {
          ...existing,
          xPct: ev.xPct ?? existing.xPct,
          yPct: ev.yPct ?? existing.yPct,
          widthPct: meta.widthPct != null ? Number(meta.widthPct) : existing.widthPct,
          heightPct: meta.heightPct != null ? Number(meta.heightPct) : existing.heightPct,
          updatedAt: ev.ts,
        });
      }
      activeBoxId = ev.boxId;
    } else if (ev.type === 'box_delete' && ev.boxId) {
      sawAnyBoxSnapshotOrMutation = true;
      boxMap.delete(ev.boxId);
      if (activeBoxId === ev.boxId) activeBoxId = null;
    } else if (ev.type === 'text_snapshot' && ev.boxId) {
      sawAnyBoxSnapshotOrMutation = true;
      const existing = boxMap.get(ev.boxId);
      if (existing) {
        boxMap.set(ev.boxId, {
          ...existing,
          text: ev.textSnapshot ?? existing.text,
          updatedAt: ev.ts,
        });
      } else {
        boxMap.set(ev.boxId, {
          id: ev.boxId,
          page: ev.page ?? 1,
          xPct: ev.xPct ?? 12,
          yPct: ev.yPct ?? 15,
          widthPct: 30,
          heightPct: 10,
          text: ev.textSnapshot ?? '',
          updatedAt: ev.ts,
        });
      }
      activeBoxId = ev.boxId;
    } else if (ev.boxId && (ev.type === 'paste' || ev.type === 'input' || ev.type === 'beforeinput')) {
      activeBoxId = ev.boxId;
      if (ev.textSnapshot != null && boxMap.has(ev.boxId)) {
        const existing = boxMap.get(ev.boxId)!;
        boxMap.set(ev.boxId, { ...existing, text: ev.textSnapshot, updatedAt: ev.ts });
      }
    }
  }

  // If no snapshots exist at all at end of timeline, fallback to finalBoxes only when scrubbed to end
  const boxes = sawAnyBoxSnapshotOrMutation
    ? Array.from(boxMap.values())
    : sorted.length > 0 && targetTs >= sorted[sorted.length - 1].ts
      ? finalBoxes
      : [];

  return {
    boxes,
    pointer,
    activeEvent,
    isAway,
    activeBoxId,
  };
}
