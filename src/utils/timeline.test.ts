import test from 'node:test';
import assert from 'node:assert/strict';
import type { TelemetryEventRecord } from '../types';
import { buildTimelineModel, formatElapsed, reconstructStateAt } from './timeline';

const baseAttempt = {
  startedAt: 1000,
  submittedAt: 61000,
  updatedAt: 61000,
};

function makeEv(overrides: Partial<TelemetryEventRecord> & { id: string; ts: number; type: TelemetryEventRecord['type'] }): TelemetryEventRecord {
  return {
    attemptId: 'att-1',
    ...overrides,
  };
}

test('formatElapsed formats seconds, minutes, and hours cleanly', () => {
  assert.equal(formatElapsed(0), '00:00');
  assert.equal(formatElapsed(125000), '02:05');
  assert.equal(formatElapsed(3665000), '1:01:05');
});

test('buildTimelineModel groups typing bursts, counts focus losses, and marks pastes', () => {
  const events: TelemetryEventRecord[] = [
    makeEv({ id: '1', ts: 1000, type: 'session_start', page: 1 }),
    makeEv({ id: '2', ts: 5000, type: 'keydown', page: 1, boxId: 'b1' }),
    makeEv({ id: '3', ts: 6500, type: 'input', page: 1, boxId: 'b1', lengthDelta: 10 }),
    // Idle gap of 15s while in focus
    makeEv({ id: '4', ts: 21500, type: 'visibility_hidden', page: 1 }),
    makeEv({ id: '5', ts: 31500, type: 'visibility_visible', page: 1 }),
    makeEv({ id: '6', ts: 35000, type: 'paste', page: 1, boxId: 'b1' }),
    makeEv({ id: '7', ts: 40000, type: 'input', page: 1, boxId: 'b1', lengthDelta: 25 }),
    makeEv({ id: '8', ts: 61000, type: 'session_submit', page: 1 }),
  ];

  const model = buildTimelineModel(baseAttempt, events, 4500);
  assert.equal(model.durationMs, 60000);
  assert.equal(model.bursts.length, 2);
  assert.equal(model.focusLossCount, 1);
  assert.equal(model.pasteCount, 1);
  assert.equal(model.awaySpans.length, 1);
  assert.equal(model.awaySpans[0].startTs, 21500);
  assert.equal(model.awaySpans[0].endTs, 31500);
  assert.ok(model.idleMs > model.activeTypingMs);
});

test('reconstructStateAt replays box creation, typing snapshots, and pointer state accurately', () => {
  const events: TelemetryEventRecord[] = [
    makeEv({ id: '1', ts: 1000, type: 'session_start', page: 1 }),
    makeEv({ id: '2', ts: 4000, type: 'pointer_move', page: 1, xPct: 25, yPct: 40, pointerType: 'mouse' }),
    makeEv({
      id: '3',
      ts: 5000,
      type: 'box_create',
      page: 1,
      boxId: 'b1',
      xPct: 12,
      yPct: 30,
      textSnapshot: '',
      meta: { widthPct: 40, heightPct: 10 },
    }),
    makeEv({ id: '4', ts: 9000, type: 'text_snapshot', page: 1, boxId: 'b1', textSnapshot: 'First line' }),
    makeEv({ id: '5', ts: 15000, type: 'visibility_hidden', page: 1 }),
    makeEv({ id: '6', ts: 25000, type: 'text_snapshot', page: 1, boxId: 'b1', textSnapshot: 'First line revised' }),
    makeEv({ id: '7', ts: 30000, type: 'box_delete', page: 1, boxId: 'b1' }),
  ];

  const atStart = reconstructStateAt(events, 2000);
  assert.equal(atStart.boxes.length, 0);
  assert.equal(atStart.pointer, null);

  const atFirstDraft = reconstructStateAt(events, 10000);
  assert.equal(atFirstDraft.boxes.length, 1);
  assert.equal(atFirstDraft.boxes[0].text, 'First line');
  assert.equal(atFirstDraft.pointer?.xPct, 25);
  assert.equal(atFirstDraft.isAway, false);

  const atAway = reconstructStateAt(events, 18000);
  assert.equal(atAway.isAway, true);

  const atRevised = reconstructStateAt(events, 26000);
  assert.equal(atRevised.boxes[0].text, 'First line revised');

  const afterDelete = reconstructStateAt(events, 32000);
  assert.equal(afterDelete.boxes.length, 0);
});
