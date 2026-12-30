import test from 'node:test';
import assert from 'node:assert/strict';
import { clampBoxPlacement, clampPct, clientToPct, normalizeRectPct, pointsToSvgPath } from './geometry';

test('clampPct bounds coordinates to [0, 100]', () => {
  assert.equal(clampPct(-12), 0);
  assert.equal(clampPct(142.5), 100);
  assert.equal(clampPct(45.1234), 45.123);
  assert.equal(clampPct(Number.NaN), 0);
});

test('clientToPct normalizes coordinates across resized PDF viewports', () => {
  const ptSmall = clientToPct(150, 200, { left: 50, top: 100, width: 200, height: 400 });
  const ptLarge = clientToPct(300, 300, { left: 100, top: 100, width: 400, height: 800 });
  assert.deepEqual(ptSmall, { xPct: 50, yPct: 25 });
  assert.deepEqual(ptLarge, { xPct: 50, yPct: 25 });
});

test('normalizeRectPct handles reverse drag gestures cleanly', () => {
  const rect = normalizeRectPct({ xPct: 80, yPct: 60 }, { xPct: 20, yPct: 30 });
  assert.deepEqual(rect, { xPct: 20, yPct: 30, widthPct: 60, heightPct: 30 });
});

test('clampBoxPlacement prevents text boxes from overflowing page bounds', () => {
  const placed = clampBoxPlacement(90, 95, 34, 12);
  assert.equal(placed.xPct, 66);
  assert.equal(placed.yPct, 88);
  assert.equal(placed.widthPct, 34);
  assert.equal(placed.heightPct, 12);
});

test('pointsToSvgPath builds valid SVG polyline command', () => {
  assert.equal(pointsToSvgPath([]), '');
  assert.equal(pointsToSvgPath([{ xPct: 10, yPct: 20 }, { xPct: 30, yPct: 40 }]), 'M 10 20 L 30 40');
});
