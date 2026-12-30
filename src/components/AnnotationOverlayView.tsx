import React from 'react';
import type { TeacherAnnotation } from '../types';
import { pointsToSvgPath } from '../utils/geometry';

interface AnnotationOverlayViewProps {
  annotations: TeacherAnnotation[];
  pageNumber: number;
  selectedId?: string | null;
  onSelectAnnotation?: (id: string) => void;
  interactive?: boolean;
}

export const AnnotationOverlayView: React.FC<AnnotationOverlayViewProps> = ({
  annotations,
  pageNumber,
  selectedId = null,
  onSelectAnnotation,
  interactive = false,
}) => {
  const pageItems = annotations.filter((a) => a.page === pageNumber);
  if (pageItems.length === 0) return null;

  return (
    <div className="absolute inset-0 pointer-events-none">
      {/* Vector layer for draw, circle, and highlight */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="w-full h-full absolute inset-0"
      >
        {pageItems.map((ann) => {
          if (ann.kind === 'draw' && ann.points && ann.points.length > 0) {
            return (
              <path
                key={ann.id}
                d={pointsToSvgPath(ann.points)}
                fill="none"
                stroke={ann.color}
                strokeWidth={ann.strokeWidth ?? 0.45}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={selectedId === ann.id ? 1 : 0.92}
                vectorEffect="non-scaling-stroke"
              />
            );
          }
          if (ann.kind === 'circle') {
            const x = ann.xPct ?? 0;
            const y = ann.yPct ?? 0;
            const w = ann.widthPct ?? 10;
            const h = ann.heightPct ?? 6;
            return (
              <ellipse
                key={ann.id}
                cx={x + w / 2}
                cy={y + h / 2}
                rx={w / 2}
                ry={h / 2}
                fill="none"
                stroke={ann.color}
                strokeWidth={selectedId === ann.id ? 0.6 : 0.42}
                vectorEffect="non-scaling-stroke"
              />
            );
          }
          if (ann.kind === 'highlight') {
            return (
              <rect
                key={ann.id}
                x={ann.xPct ?? 0}
                y={ann.yPct ?? 0}
                width={ann.widthPct ?? 15}
                height={ann.heightPct ?? 4}
                rx={0.5}
                fill={ann.color}
                fillOpacity={0.38}
                stroke={selectedId === ann.id ? '#B45309' : 'none'}
                strokeWidth={0.25}
              />
            );
          }
          return null;
        })}
      </svg>

      {/* Teacher instruction / prompt notes */}
      {pageItems
        .filter((a) => a.kind === 'prompt')
        .map((ann) => {
          const isSelected = selectedId === ann.id;
          return (
            <div
              key={ann.id}
              onClick={
                interactive && onSelectAnnotation
                  ? (e) => {
                      e.stopPropagation();
                      onSelectAnnotation(ann.id);
                    }
                  : undefined
              }
              className={`absolute rounded border px-2 py-1 text-[11px] sm:text-xs leading-snug shadow-xs ${
                interactive ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'
              } ${
                isSelected
                  ? 'border-[#1D4ED8] bg-[#EFF6FF]/95 text-[#1E3A8A] ring-2 ring-[#BFDBFE]'
                  : 'border-[#BFDBFE] bg-[#EFF6FF]/92 text-[#1E3A8A]'
              }`}
              style={{
                left: `${ann.xPct ?? 5}%`,
                top: `${ann.yPct ?? 5}%`,
                width: `${ann.widthPct ?? 30}%`,
                minHeight: `${Math.max(4, ann.heightPct ?? 5)}%`,
              }}
            >
              <span className="font-semibold block text-[10px] tracking-wide text-[#1D4ED8] mb-0.5">
                Note
              </span>
              <span className="whitespace-pre-wrap break-words">{ann.text || 'Instruction prompt'}</span>
            </div>
          );
        })}
    </div>
  );
};
