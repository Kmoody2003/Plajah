// Photo-to-template — a straight-on side photo plus one known length (a wheel diameter or a tape) becomes a
// scaled WrapSurface with a body outline in inches.
//
// Honest scope:
//   • Detection is a colour-distance silhouette against the photo's border colour (works on a plain backdrop:
//     a wall, sky, an empty lot), then the largest blob's boundary. Busy backgrounds need the manual trace.
//   • One scale for the whole photo. Lens distortion and any angle off square shrink the far end — the
//     outline is a guide and the job says so ("photo-traced"); the installer still measures.
//   • Curves are refit with Tela's geometry (`rdp` / `pointsToPath`), then written as absolute M/L/C/Z only.
// Pure: no DOM (the UI hands in RGBA pixels), so it runs in node tests.

import { pointsToPath } from '../tela/geometry/fit';
import { subpathCurves } from '../tela/geometry/model';
import type { Vec } from '../tela/geometry/vec';
import { r4, type WrapSurface, type WrapZone } from './wrap';

export interface Rgba { width: number; height: number; data: ArrayLike<number> }
export interface PxPoint { x: number; y: number }
/** A wheel marked on the photo: centre and tyre radius in pixels. */
export interface PxWheel { cx: number; cy: number; r: number }

/** Inches per pixel from two points a known distance apart. */
export function scaleFromReference(a: PxPoint, b: PxPoint, knownIn: number): number {
  const px = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(px >= 4)) throw new Error('Mark the two ends of the reference at least a few pixels apart.');
  if (!(knownIn > 0)) throw new Error('Enter the reference length in inches.');
  return knownIn / px;
}

// ── Silhouette ───────────────────────────────────────────────────────────────

/** Median border colour — the backdrop the vehicle stands against. */
function borderColor(img: Rgba): [number, number, number] {
  const { width: w, height: h, data } = img, ch: number[][] = [[], [], []];
  const take = (x: number, y: number) => { const i = (y * w + x) * 4; for (let c = 0; c < 3; c++) ch[c].push(data[i + c]); };
  const step = Math.max(1, Math.floor((w + h) / 400));
  for (let x = 0; x < w; x += step) { take(x, 0); take(x, h - 1); }
  for (let y = 0; y < h; y += step) { take(0, y); take(w - 1, y); }
  return ch.map(a => a.sort((p, q) => p - q)[a.length >> 1]) as [number, number, number];
}

/**
 * 1 = vehicle. Pixels farther than `tolerance` (RGB distance) from the border colour are foreground; rows at or
 * below `groundY` are dropped (shadows, pavement); only the largest 4-connected blob is kept, and holes in it
 * (glass that matches the sky) are filled.
 */
export function silhouetteMask(img: Rgba, o: { tolerance?: number; groundY?: number } = {}): Uint8Array {
  const { width: w, height: h, data } = img, tol2 = (o.tolerance ?? 60) ** 2;
  const bg = borderColor(img), n = w * h;
  const fg = new Uint8Array(n);
  const yMax = o.groundY != null ? Math.max(0, Math.min(h, Math.floor(o.groundY))) : h;
  for (let y = 0; y < yMax; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, j = i * 4;
    const dr = data[j] - bg[0], dg = data[j + 1] - bg[1], db = data[j + 2] - bg[2];
    if (dr * dr + dg * dg + db * db > tol2) fg[i] = 1;
  }
  // Largest 4-connected component.
  const label = new Int32Array(n), stack: number[] = [];
  let best = 0, bestSize = 0, next = 0;
  for (let s = 0; s < n; s++) {
    if (!fg[s] || label[s]) continue;
    const id = ++next; let size = 0; label[s] = id; stack.push(s);
    while (stack.length) {
      const i = stack.pop()!; size++;
      const x = i % w;
      for (const k of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (k >= 0 && k < n && fg[k] && !label[k]) { label[k] = id; stack.push(k); }
    }
    if (size > bestSize) { bestSize = size; best = id; }
  }
  const out = new Uint8Array(n);
  if (!best) return out;
  for (let i = 0; i < n; i++) out[i] = label[i] === best ? 1 : 0;
  // Fill holes: anything not reachable from the border through background is part of the vehicle.
  const outside = new Uint8Array(n);
  const seed = (i: number) => { if (!out[i] && !outside[i]) { outside[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop()!, x = i % w;
    if (x > 0) seed(i - 1); if (x < w - 1) seed(i + 1); if (i >= w) seed(i - w); if (i + w < n) seed(i + w);
  }
  for (let i = 0; i < n; i++) if (!outside[i]) out[i] = 1;
  return out;
}

// 8 neighbours, clockwise in screen space (y down), starting west.
const DX = [-1, -1, 0, 1, 1, 1, 0, -1], DY = [0, -1, -1, -1, 0, 1, 1, 1];

/** Outer boundary of the mask's blob (Moore-neighbour tracing), as pixel-centre points in order. */
export function traceOutline(mask: Uint8Array, w: number, h: number): PxPoint[] {
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  let s = -1;
  for (let i = 0; i < w * h; i++) if (mask[i]) { s = i; break; }
  if (s < 0) return [];
  const sx = s % w, sy = (s / w) | 0;
  const pts: PxPoint[] = [{ x: sx + 0.5, y: sy + 0.5 }];
  let cx = sx, cy = sy, back = 0; // entered from the west (scan order guarantees it is background)
  const limit = 4 * w * h + 8;
  for (let step = 0; step < limit; step++) {
    let found = -1;
    for (let k = 1; k <= 8; k++) {
      const d = (back + k) % 8;
      if (at(cx + DX[d], cy + DY[d])) { found = d; break; }
    }
    if (found < 0) break; // single pixel
    const nx = cx + DX[found], ny = cy + DY[found];
    // The new backtrack is the neighbour checked just before `found`, seen from the new pixel.
    const pd = (found + 7) % 8, bx = cx + DX[pd], by = cy + DY[pd];
    back = DX.findIndex((dx, i) => nx + dx === bx && ny + DY[i] === by);
    if (back < 0) back = (found + 4) % 8;
    cx = nx; cy = ny;
    if (cx === sx && cy === sy) break;
    pts.push({ x: cx + 0.5, y: cy + 0.5 });
  }
  return pts;
}

// ── Surface ──────────────────────────────────────────────────────────────────

const fmt = (v: number) => { const x = r4(v); return String(x === 0 ? 0 : x); };

/** Closed outline (inches) → absolute M/L/C/Z, refit as curves with Tela's fitter. */
export function outlinePath(pts: Vec[], tolIn = 0.75): string {
  const cp = pointsToPath(pts, { tol: tolIn, closed: true, cornerAngle: 50 });
  const sp = cp.subpaths[0];
  if (!sp || sp.anchors.length < 3) return '';
  const parts = [`M ${fmt(sp.anchors[0].x)} ${fmt(sp.anchors[0].y)}`];
  for (const c of subpathCurves(sp)) parts.push(c.line ? `L ${fmt(c.p3.x)} ${fmt(c.p3.y)}` : `C ${fmt(c.p1.x)} ${fmt(c.p1.y)} ${fmt(c.p2.x)} ${fmt(c.p2.y)} ${fmt(c.p3.x)} ${fmt(c.p3.y)}`);
  return parts.join(' ') + ' Z';
}

/** Mirror an absolute M/L/C/Z path left↔right inside a box of width w. */
export function mirrorPath(d: string, w: number): string {
  let k = 0;
  return d.replace(/[MLCZ]|-?\d+(?:\.\d+)?(?:e-?\d+)?/g, t => {
    if (/[MLCZ]/.test(t)) { k = 0; return t; }
    return (k++ % 2 === 0) ? fmt(w - Number(t)) : t;
  });
}

/** Passenger side from a driver side (or vice versa): mirrored outline and zones. */
export function mirrorSurface(s: WrapSurface): WrapSurface {
  const id = s.id === 'driver-side' ? 'passenger-side' : s.id === 'passenger-side' ? 'driver-side' : s.id;
  return {
    ...s, id, label: id === 'passenger-side' ? 'Passenger side (mirrored)' : id === 'driver-side' ? 'Driver side (mirrored)' : s.label,
    ...(s.outline ? { outline: mirrorPath(s.outline, s.w) } : {}),
    zones: s.zones.filter(z => z.kind !== 'fuel-door').map(z => ({ ...z, rect: { ...z.rect, x: r4(s.w - z.rect.x - z.rect.w) } })),
  };
}

/**
 * Traced pixel outline → a WrapSurface in inches. The trim box is the outline's bounding box. `frontAt` says
 * which end of the photo is the front; driver sides are stored front-left (passenger sides front-right),
 * matching the rest of the wrap templates.
 */
export function photoSurface(o: {
  outlinePx: PxPoint[]; inPerPx: number; side: 'driver-side' | 'passenger-side'; frontAt: 'left' | 'right';
  wheels?: PxWheel[]; tolIn?: number;
}): WrapSurface {
  if (o.outlinePx.length < 3) throw new Error('The outline needs at least three points.');
  const xs = o.outlinePx.map(p => p.x), ys = o.outlinePx.map(p => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), k = o.inPerPx;
  const w = r4((Math.max(...xs) - x0) * k), h = r4((Math.max(...ys) - y0) * k);
  const flip = (o.side === 'driver-side') !== (o.frontAt === 'left');
  const X = (x: number) => flip ? w - (x - x0) * k : (x - x0) * k;
  const pts = o.outlinePx.map(p => ({ x: X(p.x), y: (p.y - y0) * k }));
  const zones: WrapZone[] = (o.wheels || []).map(wh => {
    const r = wh.r * k * 1.12; // arch clears the tyre
    const cx = X(wh.cx), cy = (wh.cy - y0) * k, top = Math.max(0, cy - r);
    return { kind: 'wheel-well', shape: 'arch', note: 'Wheel arch (from the photo) — graphics are cut away.', rect: { x: r4(cx - r), y: r4(top), w: r4(2 * r), h: r4(Math.max(0.5, h - top)) } };
  });
  return {
    id: o.side, label: `${o.side === 'driver-side' ? 'Driver' : 'Passenger'} side (photo-traced)`, w, h,
    outline: outlinePath(pts, o.tolIn ?? Math.max(0.25, w / 400)), zones,
  };
}
