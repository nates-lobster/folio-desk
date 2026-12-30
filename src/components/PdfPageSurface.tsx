import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';

// Point PDF.js worker to the self-hosted local worker file copied into public/
pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

export interface LoadedPdfDocument {
  numPages: number;
  getPage: (pageNumber: number) => Promise<pdfjsLib.PDFPageProxy>;
  destroy: () => Promise<void>;
}

export async function loadPdfFromBytes(bytes: ArrayBuffer): Promise<LoadedPdfDocument> {
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(bytes.slice(0)) });
  const doc = await loadingTask.promise;
  return {
    numPages: doc.numPages,
    getPage: (pageNumber: number) => doc.getPage(pageNumber),
    destroy: async () => {
      try {
        if (typeof (loadingTask as unknown as { destroy?: () => Promise<void> }).destroy === 'function') {
          await (loadingTask as unknown as { destroy: () => Promise<void> }).destroy();
        } else if (typeof (doc as unknown as { destroy?: () => Promise<void> }).destroy === 'function') {
          await (doc as unknown as { destroy: () => Promise<void> }).destroy();
        }
      } catch {
        // ignore teardown races
      }
    },
  };
}

interface PdfPageSurfaceProps {
  pdfDoc: LoadedPdfDocument;
  pageNumber: number;
  zoom: number;
  children?: React.ReactNode;
  onPointerEnter?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerLeave?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMove?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUp?: (e: React.PointerEvent<HTMLDivElement>) => void;
  overlayClassName?: string;
}

export const PdfPageSurface: React.FC<PdfPageSurfaceProps> = ({
  pdfDoc,
  pageNumber,
  zoom,
  children,
  onPointerEnter,
  onPointerLeave,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  overlayClassName = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [aspectRatio, setAspectRatio] = useState<number>(612 / 792);
  const [baseWidth, setBaseWidth] = useState<number>(680);
  const [rendering, setRendering] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    async function render() {
      try {
        setRendering(true);
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const naturalViewport = page.getViewport({ scale: 1 });
        const targetCssWidth = Math.round(720 * zoom);
        const scale = targetCssWidth / naturalViewport.width;
        const viewport = page.getViewport({ scale });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        setAspectRatio(naturalViewport.width / naturalViewport.height);
        setBaseWidth(targetCssWidth);

        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, viewport.width, viewport.height);

        renderTask = page.render({
          canvasContext: ctx,
          viewport,
        } as Parameters<typeof page.render>[0]) as unknown as {
          cancel: () => void;
          promise: Promise<void>;
        };
        await renderTask.promise;
        if (!cancelled) setRendering(false);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '';
        if (!cancelled && !msg.toLowerCase().includes('cancel')) {
          setRendering(false);
        }
      }
    }

    void render();

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, pageNumber, zoom]);

  return (
    <div className="mx-auto w-full flex flex-col items-center">
      <div className="mb-1.5 w-full flex items-center justify-between text-xs text-[#6B7280] font-mono tabular-nums" style={{ maxWidth: `${baseWidth}px` }}>
        <span>Page {pageNumber} of {pdfDoc.numPages}</span>
        {rendering && <span>Rendering...</span>}
      </div>
      <div
        className="relative bg-white border border-[#D8DCE3] shadow-sm select-none w-full overflow-hidden"
        style={{
          maxWidth: `${baseWidth}px`,
          aspectRatio: `${aspectRatio}`,
        }}
        data-testid={`pdf-page-${pageNumber}`}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        <canvas
          ref={canvasRef}
          className="w-full h-full block pointer-events-none"
        />
        <div className={`absolute inset-0 ${overlayClassName}`}>
          {children}
        </div>
      </div>
    </div>
  );
};
