import type { PointPct } from '../types';

export function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Number(value.toFixed(3))));
}

export function clientToPct(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number }
): PointPct {
  const safeWidth = rect.width > 0 ? rect.width : 1;
  const safeHeight = rect.height > 0 ? rect.height : 1;
  return {
    xPct: clampPct(((clientX - rect.left) / safeWidth) * 100),
    yPct: clampPct(((clientY - rect.top) / safeHeight) * 100),
  };
}

export function normalizeRectPct(start: PointPct, end: PointPct): {
  xPct: number;
  yPct: number;
  widthPct: number;
  heightPct: number;
} {
  const x1 = clampPct(Math.min(start.xPct, end.xPct));
  const y1 = clampPct(Math.min(start.yPct, end.yPct));
  const x2 = clampPct(Math.max(start.xPct, end.xPct));
  const y2 = clampPct(Math.max(start.yPct, end.yPct));
  return {
    xPct: x1,
    yPct: y1,
    widthPct: clampPct(x2 - x1),
    heightPct: clampPct(y2 - y1),
  };
}

export function pointsToSvgPath(points: PointPct[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.xPct} ${p.yPct} L ${p.xPct + 0.05} ${p.yPct + 0.05}`;
  }
  return points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.xPct} ${p.yPct}`)
    .join(' ');
}

export function clampBoxPlacement(
  xPct: number,
  yPct: number,
  widthPct: number,
  heightPct: number
): { xPct: number; yPct: number; widthPct: number; heightPct: number } {
  const w = Math.max(8, Math.min(80, widthPct));
  const h = Math.max(4, Math.min(60, heightPct));
  const x = Math.max(0, Math.min(100 - w, xPct));
  const y = Math.max(0, Math.min(100 - h, yPct));
  return {
    xPct: Number(x.toFixed(3)),
    yPct: Number(y.toFixed(3)),
    widthPct: Number(w.toFixed(3)),
    heightPct: Number(h.toFixed(3)),
  };
}
