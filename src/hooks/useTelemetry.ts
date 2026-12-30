import { useCallback, useEffect, useRef } from 'react';
import { api, getAuthToken } from '../api/client';
import type { StudentTextBox, TelemetryEventInput } from '../types';

interface UseTelemetryOptions {
  attemptId: string | null;
  enabled: boolean;
  boxesRef: React.MutableRefObject<StudentTextBox[]>;
  activePageRef: React.MutableRefObject<number>;
}

/**
 * Silent, privacy-preserving activity collector for student sessions.
 * Captures focus/visibility changes, pointer state, typing timing/deltas,
 * and paste occurrence timestamps WITHOUT reading or storing clipboardData.
 */
export function useTelemetry({
  attemptId,
  enabled,
  boxesRef,
  activePageRef,
}: UseTelemetryOptions) {
  const bufferRef = useRef<TelemetryEventInput[]>([]);
  const lastMoveTsRef = useRef<number>(0);
  const lastKeydownTsRef = useRef<number>(0);
  const snapshotTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const lastBoxLengthRef = useRef<Map<string, number>>(new Map());
  const lastPasteBoxTsRef = useRef<number>(0);
  const flushingRef = useRef(false);

  const enqueue = useCallback(
    (event: Omit<TelemetryEventInput, 'id' | 'ts'> & { ts?: number }) => {
      if (!enabled || !attemptId) return;
      const item: TelemetryEventInput = {
        id:
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        ts: event.ts ?? Date.now(),
        ...event,
      };
      // Ensure paste events never include textSnapshot or meta
      if (item.type === 'paste') {
        item.textSnapshot = null;
        item.boxesSnapshot = null;
        item.lengthDelta = null;
        item.meta = null;
      }
      bufferRef.current.push(item);
      if (bufferRef.current.length >= 25) {
        void flushAsync();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [attemptId, enabled]
  );

  const flushAsync = useCallback(async () => {
    if (!attemptId || !enabled || flushingRef.current || bufferRef.current.length === 0) return;
    const batch = bufferRef.current.splice(0, 100);
    flushingRef.current = true;
    try {
      await api.flushTelemetry(attemptId, batch);
    } catch {
      // Re-queue on transient failure (capped to avoid unbounded growth)
      if (bufferRef.current.length < 300) {
        bufferRef.current.unshift(...batch);
      }
    } finally {
      flushingRef.current = false;
    }
  }, [attemptId, enabled]);

  const flushBeacon = useCallback(
    (includeBoxes = true) => {
      if (!attemptId || !enabled) return;
      const batch = bufferRef.current.splice(0, 200);
      if (batch.length === 0 && !includeBoxes) return;
      const payload = JSON.stringify({
        attemptId,
        token: getAuthToken(),
        events: batch,
        boxes: includeBoxes ? boxesRef.current : undefined,
      });

      try {
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          const blob = new Blob([payload], { type: 'text/plain;charset=UTF-8' });
          const sent = navigator.sendBeacon('/api/telemetry/beacon', blob);
          if (sent) return;
        }
      } catch {
        // Fallback below
      }

      try {
        void fetch('/api/telemetry/beacon', {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body: payload,
          keepalive: true,
        });
      } catch {
        // Silent discard if browser is terminating
      }
    },
    [attemptId, enabled, boxesRef]
  );

  // Periodic batch flush + visibilitychange / window blur & focus / document paste fallback / pagehide
  useEffect(() => {
    if (!attemptId || !enabled) return;

    const interval = setInterval(() => {
      void flushAsync();
    }, 4000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        enqueue({ type: 'visibility_hidden', page: activePageRef.current });
        flushBeacon(true);
      } else {
        enqueue({ type: 'visibility_visible', page: activePageRef.current });
      }
    };

    const handleBlur = () => {
      enqueue({ type: 'window_blur', page: activePageRef.current });
    };

    const handleFocus = () => {
      enqueue({ type: 'window_focus', page: activePageRef.current });
    };

    const handlePageHide = () => {
      flushBeacon(true);
    };

    // Document-level paste fallback (never reads clipboardData)
    const handleDocumentPaste = (ev: Event) => {
      const now = Date.now();
      // Skip duplicate if a text-box paste handler just recorded it
      if (now - lastPasteBoxTsRef.current < 120) return;
      const target = ev.target as HTMLElement | null;
      const boxId = target?.getAttribute?.('data-box-id') || null;
      const pageAttr = target?.getAttribute?.('data-page');
      const page = pageAttr ? Number(pageAttr) : activePageRef.current;
      enqueue({
        type: 'paste',
        page: Number.isFinite(page) ? page : activePageRef.current,
        boxId,
      });
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('paste', handleDocumentPaste, true);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('paste', handleDocumentPaste, true);
      for (const t of snapshotTimersRef.current.values()) {
        clearTimeout(t);
      }
      snapshotTimersRef.current.clear();
      flushBeacon(false);
    };
  }, [attemptId, enabled, enqueue, flushAsync, flushBeacon, activePageRef]);

  const recordPointerEnter = useCallback(
    (page: number, xPct: number, yPct: number, pointerType: string) => {
      enqueue({ type: 'pointer_enter', page, xPct, yPct, pointerType });
    },
    [enqueue]
  );

  const recordPointerLeave = useCallback(
    (page: number, pointerType: string) => {
      enqueue({ type: 'pointer_leave', page, pointerType });
    },
    [enqueue]
  );

  const recordPointerDown = useCallback(
    (page: number, xPct: number, yPct: number, pointerType: string) => {
      activePageRef.current = page;
      enqueue({ type: 'pointer_down', page, xPct, yPct, pointerType });
    },
    [enqueue, activePageRef]
  );

  const recordPointerMove = useCallback(
    (page: number, xPct: number, yPct: number, pointerType: string) => {
      const now = Date.now();
      if (now - lastMoveTsRef.current < 350) return;
      lastMoveTsRef.current = now;
      enqueue({ type: 'pointer_move', page, xPct, yPct, pointerType });
    },
    [enqueue]
  );

  const recordKeydown = useCallback(
    (page: number, boxId: string) => {
      const now = Date.now();
      // Throttle keydown density while keeping accurate burst timing
      if (now - lastKeydownTsRef.current < 450) return;
      lastKeydownTsRef.current = now;
      enqueue({ type: 'keydown', page, boxId });
    },
    [enqueue]
  );

  const recordBeforeInput = useCallback(
    (page: number, boxId: string, inputType: string) => {
      enqueue({ type: 'beforeinput', page, boxId, inputType: inputType || 'unknown' });
    },
    [enqueue]
  );

  const recordTextInput = useCallback(
    (page: number, boxId: string, newText: string, inputType: string, xPct: number, yPct: number) => {
      const prevLen = lastBoxLengthRef.current.get(boxId) ?? 0;
      const delta = newText.length - prevLen;
      lastBoxLengthRef.current.set(boxId, newText.length);

      enqueue({
        type: 'input',
        page,
        boxId,
        inputType: inputType || 'insertText',
        lengthDelta: delta,
        xPct,
        yPct,
      });

      const existingTimer = snapshotTimersRef.current.get(boxId);
      if (existingTimer) clearTimeout(existingTimer);
      const timer = setTimeout(() => {
        enqueue({
          type: 'text_snapshot',
          page,
          boxId,
          xPct,
          yPct,
          textSnapshot: newText,
        });
        snapshotTimersRef.current.delete(boxId);
      }, 650);
      snapshotTimersRef.current.set(boxId, timer);
    },
    [enqueue]
  );

  const recordBoxPaste = useCallback(
    (page: number, boxId: string, xPct: number, yPct: number) => {
      lastPasteBoxTsRef.current = Date.now();
      // Do NOT read or store clipboardData contents
      enqueue({
        type: 'paste',
        page,
        boxId,
        xPct,
        yPct,
      });
    },
    [enqueue]
  );

  const recordBoxCreate = useCallback(
    (box: StudentTextBox) => {
      lastBoxLengthRef.current.set(box.id, box.text.length);
      enqueue({
        type: 'box_create',
        page: box.page,
        boxId: box.id,
        xPct: box.xPct,
        yPct: box.yPct,
        textSnapshot: box.text,
        meta: { widthPct: box.widthPct, heightPct: box.heightPct },
      });
    },
    [enqueue]
  );

  const recordBoxMove = useCallback(
    (box: StudentTextBox) => {
      enqueue({
        type: 'box_move',
        page: box.page,
        boxId: box.id,
        xPct: box.xPct,
        yPct: box.yPct,
        meta: { widthPct: box.widthPct, heightPct: box.heightPct },
      });
    },
    [enqueue]
  );

  const recordBoxDelete = useCallback(
    (box: StudentTextBox) => {
      enqueue({
        type: 'box_delete',
        page: box.page,
        boxId: box.id,
      });
    },
    [enqueue]
  );

  return {
    enqueue,
    flushAsync,
    flushBeacon,
    recordPointerEnter,
    recordPointerLeave,
    recordPointerDown,
    recordPointerMove,
    recordKeydown,
    recordBeforeInput,
    recordTextInput,
    recordBoxPaste,
    recordBoxCreate,
    recordBoxMove,
    recordBoxDelete,
  };
}
