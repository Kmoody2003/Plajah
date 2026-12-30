// The sheet on the table: its picture, or its own lines and words, with moving, zooming, pointing and lit-up places.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Crop, Hand, Maximize, Minus, Plus } from 'lucide-react';
import type { Box, PlanSheet } from '../../../services/plans/types';
import { unionBox } from '../../../services/plans/learn/find';

export type Picture = string | HTMLCanvasElement | ImageBitmap;
type View = { x: number; y: number; k: number };
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Draw a sheet from its own lines and words. The context must already be set so that one unit is one point of paper. */
export function paintSheet(g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, s: PlanSheet, k: number, seen: Box = [0, 0, ...s.paper]) {
  const [sx, sy, sw, sh] = seen, x2 = sx + sw, y2 = sy + sh, by = new Map<number, number[]>(); g.strokeStyle = '#1b1a22'; g.fillStyle = '#1b1a22'; g.lineCap = 'round';
  for (const [a, b, c, d, w = 0.5] of s.strokes ?? []) { if (Math.max(a, c) < sx || Math.min(a, c) > x2 || Math.max(b, d) < sy || Math.min(b, d) > y2) continue; const key = Math.round(w * 10) / 10; let l = by.get(key); if (!l) by.set(key, l = []); l.push(a, b, c, d); }
  for (const [w, l] of by) { g.lineWidth = Math.max(w, 0.6 / k); g.beginPath(); for (let i = 0; i < l.length; i += 4) { g.moveTo(l[i], l[i + 1]); g.lineTo(l[i + 2], l[i + 3]); } g.stroke(); }
  for (const w of s.words) { if (w.x > x2 || w.y > y2 || w.x + w.w < sx || w.y + w.h < sy) continue; const t = ((w.turn ?? 0) % 360 + 360) % 360, up = t > 45 && t < 135 || t > 225 && t < 315, size = up ? w.w : w.h, len = up ? w.h : w.w; if (size * k < 2.5) { g.globalAlpha = 0.35; g.fillRect(w.x, w.y, w.w, w.h); g.globalAlpha = 1; continue; } g.save(); g.translate(w.x + w.w / 2, w.y + w.h / 2); g.rotate(up ? (t < 180 ? 1 : -1) * Math.PI / 2 : t > 135 && t < 225 ? Math.PI : 0); g.font = `500 ${size * 1.12}px Inter, Arial, sans-serif`; const m = g.measureText(w.t).width || 1; g.scale(Math.min(1.6, len / m), 1); g.textAlign = 'center'; g.fillText(w.t, 0, size * 0.41); g.restore(); }
}

export interface TableProps { sheet: PlanSheet; picture?: Picture; /** places to light up */ lit: Box[]; /** changes when the view should go to the lit places */ go: number; /** show the whole sheet and not only the lit places */ wide?: boolean; /** waiting for a tap as an answer */ picking?: boolean; onPoint: (x: number, y: number) => void; onBox: (b: Box) => void; children?: React.ReactNode }
export const SheetTable: React.FC<TableProps> = ({ sheet, picture, lit, go, wide, picking, onPoint, onBox, children }) => {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), [area, setArea] = useState({ w: 0, h: 0 }), [view, setView] = useState<View | null>(null), [boxing, setBoxing] = useState(false), [drag, setDrag] = useState<Box | null>(null), [ready, setReady] = useState(0), [note, setNote] = useState('');
  const base = useRef<CanvasImageSource | null>(null), touched = useRef(false), fly = useRef(0), now = useRef<View | null>(null); now.current = view; const [pw, ph] = sheet.paper;
  useLayoutEffect(() => { const el = box.current!, o = new ResizeObserver(() => setArea({ w: el.clientWidth, h: el.clientHeight })); o.observe(el); return () => o.disconnect(); }, []);
  const fit = useCallback((): View | null => { if (!area.w || !area.h) return null; const k = Math.min(area.w / pw, area.h / ph) * 0.96; return { k, x: (area.w - pw * k) / 2, y: (area.h - ph * k) / 2 }; }, [area, pw, ph]);
  const hold = (v: View): View => ({ k: v.k, x: Math.min(area.w - 70, Math.max(70 - pw * v.k, v.x)), y: Math.min(area.h - 70, Math.max(70 - ph * v.k, v.y)) });
  const move = (to: View | null) => { cancelAnimationFrame(fly.current); const from = now.current; if (!to || !from || calm()) { if (to) setView(to); return; } const t0 = performance.now(), step = (t: number) => { const p = Math.min(1, (t - t0) / 380), e = 1 - (1 - p) ** 3, k = from.k * (to.k / from.k) ** e, cx = (area.w / 2 - from.x) / from.k, cy = (area.h / 2 - from.y) / from.k, tx = (area.w / 2 - to.x) / to.k, ty = (area.h / 2 - to.y) / to.k; setView(p === 1 ? to : { k, x: area.w / 2 - (cx + (tx - cx) * e) * k, y: area.h / 2 - (cy + (ty - cy) * e) * k }); if (p < 1) fly.current = requestAnimationFrame(step); }; fly.current = requestAnimationFrame(step); };
  useEffect(() => () => cancelAnimationFrame(fly.current), []);
  useEffect(() => { touched.current = false; }, [sheet]);
  useEffect(() => { if (!touched.current) setView(fit()); }, [fit, sheet]);
  // Go to the lit places when asked, but never closer than a person needs, and stay out if they are spread over the sheet.
  useEffect(() => { if (!go || !area.w) return; const f = fit(); if (!f) return; if (!lit.length || wide) { touched.current = false; move(f); return; } const u = unionBox(lit), k = Math.min(Math.max(f.k, 2.4), Math.max(f.k, Math.min(area.w / (u[2] + 90), area.h / (u[3] + 90)))); touched.current = true; move(k < f.k * 1.15 ? f : hold({ k, x: area.w / 2 - (u[0] + u[2] / 2) * k, y: area.h / 2 - (u[1] + u[3] / 2) * k })); }, [go]); // eslint-disable-line react-hooks/exhaustive-deps

  // One full picture of the sheet, used while moving. Lines are drawn again, sharp, once the sheet is still.
  useEffect(() => { let on = true; base.current = null; setNote('');
    if (typeof picture === 'string') { const i = new Image(); i.onload = () => { if (on) { base.current = i; setReady(n => n + 1); } }; i.onerror = () => { if (on) { setNote('The picture did not load, so this is drawn from the lines and words that were read.'); draft(); } }; i.src = picture; } else if (picture) { base.current = picture; setReady(n => n + 1); } else draft();
    function draft() { const k = Math.min(2, 2200 / Math.max(pw, ph)), c = document.createElement('canvas'); c.width = Math.round(pw * k); c.height = Math.round(ph * k); const g = c.getContext('2d')!; g.fillStyle = '#fbf9f4'; g.fillRect(0, 0, c.width, c.height); g.scale(k, k); paintSheet(g, sheet, k); base.current = c; setReady(n => n + 1); }
    return () => { on = false; }; }, [sheet, picture, pw, ph]);
  const own = !picture || !!note;
  useEffect(() => { const c = canvas.current; if (!c || !view || !area.w) return; const r = Math.min(2, devicePixelRatio || 1), W = Math.round(area.w * r), H = Math.round(area.h * r); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } const g = c.getContext('2d')!;
    const lay = () => { g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, area.w, area.h); g.translate(view.x, view.y); g.scale(view.k, view.k); g.fillStyle = '#fbf9f4'; g.fillRect(0, 0, pw, ph); }; lay(); if (base.current) { g.imageSmoothingQuality = 'high'; g.drawImage(base.current, 0, 0, pw, ph); }
    if (!own) return; const t = setTimeout(() => { lay(); g.save(); g.beginPath(); g.rect(0, 0, pw, ph); g.clip(); paintSheet(g, sheet, view.k, [-view.x / view.k, -view.y / view.k, area.w / view.k, area.h / view.k]); g.restore(); }, 110); return () => clearTimeout(t); }, [view, area, ready, sheet, own, pw, ph]);

  const zoom = (f: number, cx = area.w / 2, cy = area.h / 2) => { touched.current = true; cancelAnimationFrame(fly.current); setView(v => { const lo = fit(); if (!v || !lo) return v; const k = Math.min(12, Math.max(lo.k * 0.7, v.k * f)); return hold({ k, x: cx - (cx - v.x) * k / v.k, y: cy - (cy - v.y) * k / v.k }); }); };
  const act = useRef(zoom); act.current = zoom;
  useEffect(() => { const el = box.current!, wheel = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(); act.current(Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top); }; el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel); }, []);
  const fingers = useRef(new Map<number, [number, number]>()), start = useRef<{ x: number; y: number; far: boolean; draw: boolean } | null>(null), at = (e: { clientX: number; clientY: number }): [number, number] => { const r = box.current!.getBoundingClientRect(); return [(e.clientX - r.left - view!.x) / view!.k, (e.clientY - r.top - view!.y) / view!.k]; };
  const down = (e: React.PointerEvent) => { if (!view || (e.target as Element).closest('button, .rd-over')) return; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the touch has ended */ } fingers.current.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.current.size === 1) start.current = { x: e.clientX, y: e.clientY, far: false, draw: (boxing || e.shiftKey) && !picking }; else { start.current = null; setDrag(null); } };
  const slide = (e: React.PointerEvent) => {
    const f = fingers.current, was = f.get(e.pointerId); if (!was) return; const other = [...f].find(([id]) => id !== e.pointerId)?.[1], to: [number, number] = [e.clientX, e.clientY], s = start.current; f.set(e.pointerId, to); if (s && !s.far && Math.hypot(to[0] - s.x, to[1] - s.y) < 6) return; if (s) s.far = true;
    if (s?.draw) { const a = at({ clientX: s.x, clientY: s.y }), b = at(e); setDrag([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])]); return; }
    touched.current = true; cancelAnimationFrame(fly.current); if (other) { const r = box.current!.getBoundingClientRect(), d0 = Math.hypot(was[0] - other[0], was[1] - other[1]), d1 = Math.hypot(to[0] - other[0], to[1] - other[1]); if (d0 > 10) zoom(d1 / d0, (to[0] + other[0]) / 2 - r.left, (to[1] + other[1]) / 2 - r.top); } setView(v => v && hold({ ...v, x: v.x + (to[0] - was[0]) / (other ? 2 : 1), y: v.y + (to[1] - was[1]) / (other ? 2 : 1) }));
  };
  const up = (e: React.PointerEvent) => { const s = start.current; fingers.current.delete(e.pointerId); if (!fingers.current.size) start.current = null; if (!s || e.type === 'pointercancel') { setDrag(null); return; } if (!s.far) { const p = at(e); onPoint(...p); } else if (drag) { if (drag[2] > 3 && drag[3] > 3) onBox(drag); setDrag(null); setBoxing(false); } };
  const key = (e: React.KeyboardEvent) => { if (e.target !== e.currentTarget) return; const pan: Record<string, [number, number]> = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }, by = pan[e.key]; if (by) { e.preventDefault(); touched.current = true; setView(v => v && hold({ ...v, x: v.x + by[0], y: v.y + by[1] })); } else if (e.key === '+' || e.key === '=') zoom(1.4); else if (e.key === '-') zoom(1 / 1.4); else if (e.key === '0') move(fit()); else if ((e.key === 'Enter' || e.key === ' ') && view) { e.preventDefault(); onPoint((area.w / 2 - view.x) / view.k, (area.h / 2 - view.y) / view.k); } };
  const on = (b: Box, pad = 5): [number, number, number, number] => { const v = view!; return [b[0] * v.k + v.x - pad, b[1] * v.k + v.y - pad, Math.max(4, b[2] * v.k) + pad * 2, Math.max(4, b[3] * v.k) + pad * 2]; }, shown = lit.slice(0, 60);
  return <div ref={box} className="rd-table" data-boxing={boxing || undefined} data-picking={picking || undefined} tabIndex={0} role="group" aria-label={`Sheet ${sheet.number ?? ''} ${sheet.title ?? ''}. Arrow keys move it, plus and minus zoom, zero shows it all, and Enter asks about the place under the cross in the middle.`} onKeyDown={key} onPointerDown={down} onPointerMove={slide} onPointerUp={up} onPointerCancel={up} data-testid="sheet-table">
    <canvas ref={canvas} aria-hidden="true" />
    {view && <svg className="rd-lit" width={area.w} height={area.h} aria-hidden="true">
      {!!shown.length && <><mask id="rd-hole"><rect width="100%" height="100%" fill="#fff" />{shown.map((b, i) => { const [x, y, w, h] = on(b); return <rect key={i} x={x} y={y} width={w} height={h} rx={5} fill="#000" />; })}</mask><rect width="100%" height="100%" fill="#0b0a0d" opacity={0.24} mask="url(#rd-hole)" />{shown.map((b, i) => { const [x, y, w, h] = on(b); return <rect key={i} x={x} y={y} width={w} height={h} rx={5} className="rd-ring" />; })}</>}
      {drag && (([x, y, w, h]) => <rect x={x} y={y} width={w} height={h} className="rd-drag" />)(on(drag, 0))}
      <path className="rd-cross" d={`M${area.w / 2 - 12} ${area.h / 2}h24M${area.w / 2} ${area.h / 2 - 12}v24`} />
    </svg>}
    {note && <p className="rd-say">{note}</p>}
    <div className="rd-tools"><button onClick={() => zoom(1.5)} aria-label="Zoom in"><Plus size={20} /></button><button onClick={() => zoom(1 / 1.5)} aria-label="Zoom out"><Minus size={20} /></button><button onClick={() => { touched.current = false; move(fit()); }} aria-label="See the whole sheet"><Maximize size={18} /></button><button onClick={() => setBoxing(!boxing)} aria-pressed={boxing} aria-label={boxing ? 'Go back to moving the sheet' : 'Draw a box to ask about'}>{boxing ? <Hand size={18} /> : <Crop size={18} />}</button></div>
    {boxing && <p className="rd-say" role="status">Drag a box round what you want to ask about.</p>}
    {children}
  </div>;
};
/** A small picture of a sheet, for choosing one. */
export const SheetThumb: React.FC<{ sheet: PlanSheet }> = ({ sheet }) => { const c = useRef<HTMLCanvasElement>(null); useEffect(() => { const g = c.current!.getContext('2d')!, k = c.current!.width / sheet.paper[0]; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#fbf9f4'; g.fillRect(0, 0, c.current!.width, c.current!.height); g.scale(k, k); paintSheet(g, sheet, k); }, [sheet]); return <canvas ref={c} width={720} height={Math.round(720 * sheet.paper[1] / sheet.paper[0])} aria-hidden="true" />; };
