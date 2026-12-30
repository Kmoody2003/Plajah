// A drawing you can zoom without it going soft. Shows the archive's small copy at once, then redraws the part on
// screen from the full scan. The museum viewer and Build's drafting table both place it with a matrix.
import React, { useEffect, useRef, useState } from 'react';

export interface SheetSize { w: number; h: number; dpi?: number }
export type Matrix = [number, number, number, number, number, number];
export interface SheetImageProps {
  /** The scan (.tif) or a large picture. */ full?: string; /** A smaller copy to show first. */ preview?: string; alt: string;
  /** Places the sheet's own pixels (y down) on screen. */ matrix: Matrix; view: { w: number; h: number };
  /** Light lines on a dark table instead of ink on paper. */ night?: boolean; opacity?: number;
  /** Size to use until the real one is known, so nothing jumps. */ guess?: SheetSize;
  onSize?: (s: SheetSize) => void; onState?: (s: { loading?: number; sharp?: boolean; problem?: string }) => void;
}
const isTiff = (u?: string) => !!u && /\.tiff?($|\?)/i.test(u);

export const SheetImage: React.FC<SheetImageProps> = p => {
  const [size, setSize] = useState<SheetSize | null>(p.guess ?? null), worker = useRef<Worker | null>(null), canvas = useRef<HTMLCanvasElement>(null), [ready, setReady] = useState(false);
  const [plain, setPlain] = useState(p.preview || (isTiff(p.full) ? undefined : p.full)), n = useRef(0), cb = useRef(p); cb.current = p;
  const known = useRef(false);
  const settle = (s: SheetSize) => { setSize(s); cb.current.onSize?.(s); };
  useEffect(() => {
    known.current = false; setReady(false); setSize(p.guess ?? null); setPlain(p.preview || (isTiff(p.full) ? undefined : p.full)); const c = canvas.current; if (c) c.width = c.height = 0;
    if (!p.full) return;
    if (!isTiff(p.full)) {
      const img = new Image(); let on = true; img.crossOrigin = 'anonymous';
      img.onload = () => { if (!on) return; known.current = true; settle({ w: img.naturalWidth, h: img.naturalHeight }); setPlain(p.full); cb.current.onState?.({ sharp: true }); };
      img.onerror = () => on && cb.current.onState?.({ problem: 'The large copy could not be opened, so this is the smaller one.' }); img.src = p.full;
      return () => { on = false; };
    }
    const w = worker.current = new Worker(new URL('../../services/drawings/sheetWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent) => {
      const d = e.data;
      if (d.progress != null) cb.current.onState?.({ loading: d.progress });
      if (d.failed) cb.current.onState?.({ problem: `${d.failed} This is the smaller copy.` });
      if (d.ready) { known.current = true; settle(d.ready); setReady(true); }
      if (d.drawn) {
        const k = canvas.current; if (!k || d.n !== n.current) { d.drawn.close(); return; }
        k.width = d.drawn.width; k.height = d.drawn.height; k.getContext('bitmaprenderer')!.transferFromImageBitmap(d.drawn);
        Object.assign(k.style, { left: `${d.at.x}px`, top: `${d.at.y}px`, width: `${d.at.w}px`, height: `${d.at.h}px` }); cb.current.onState?.({ sharp: true });
      }
    };
    w.postMessage({ open: p.full }); return () => { w.terminate(); worker.current = null; };
  }, [p.full, p.preview]); // eslint-disable-line react-hooks/exhaustive-deps

  const [a, b, c, d, e, f] = p.matrix, key = p.matrix.map(x => +x.toFixed(5)).join();
  useEffect(() => {
    if (!ready || !size) return;
    // Once the view rests, redraw the part of the sheet on screen at the screen's own resolution.
    const t = setTimeout(() => {
      const det = a * d - b * c; if (!det) return;
      const back = (x: number, y: number) => [(d * (x - e) - c * (y - f)) / det, (a * (y - f) - b * (x - e)) / det], q = [back(0, 0), back(p.view.w, 0), back(0, p.view.h), back(p.view.w, p.view.h)];
      const x0 = Math.max(0, Math.floor(Math.min(...q.map(v => v[0])))), y0 = Math.max(0, Math.floor(Math.min(...q.map(v => v[1])))), x1 = Math.min(size.w, Math.ceil(Math.max(...q.map(v => v[0])))), y1 = Math.min(size.h, Math.ceil(Math.max(...q.map(v => v[1]))));
      if (x1 <= x0 || y1 <= y0) return;
      const s = Math.sqrt(Math.abs(det)) * Math.min(2, devicePixelRatio || 1), fit = Math.min(1, 3000 / ((x1 - x0) * s), 3000 / ((y1 - y0) * s));
      worker.current?.postMessage({ n: ++n.current, draw: { x: x0, y: y0, w: x1 - x0, h: y1 - y0, outW: Math.max(1, Math.round((x1 - x0) * s * fit)), outH: Math.max(1, Math.round((y1 - y0) * s * fit)), ink: p.night ? [226, 236, 246] : [14, 14, 18] } });
    }, 90);
    return () => clearTimeout(t);
  }, [ready, size, key, p.view.w, p.view.h, p.night]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!size) return plain ? <img src={plain} alt="" crossOrigin="anonymous" style={{ position: 'absolute', opacity: 0, pointerEvents: 'none' }} onLoad={ev => { if (!known.current) settle({ w: ev.currentTarget.naturalWidth, h: ev.currentTarget.naturalHeight }); }} /> : null;
  return <div role="img" aria-label={p.alt} style={{ position: 'absolute', left: 0, top: 0, width: size.w, height: size.h, transformOrigin: '0 0', transform: `matrix(${p.matrix.join(',')})`, opacity: p.opacity ?? 1, background: p.night ? undefined : '#fbf9f4', pointerEvents: 'none' }}>
    {plain && <img src={plain} alt="" crossOrigin="anonymous" draggable={false} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', maxWidth: 'none', visibility: ready && n.current > 0 ? 'hidden' : undefined, mixBlendMode: p.night ? 'screen' : 'multiply', filter: p.night ? 'invert(1) grayscale(1)' : undefined }} onLoad={ev => { if (!p.guess && !known.current) settle({ w: ev.currentTarget.naturalWidth, h: ev.currentTarget.naturalHeight }); }} />}
    <canvas ref={canvas} aria-hidden width={0} height={0} style={{ position: 'absolute' }} />
  </div>;
};
