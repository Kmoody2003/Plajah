// vizStills — the pictures the galleries open with. Every built-in look ships with one, so a card is never blank and
// opening a gallery compiles nothing. The 3D Flux looks ship a short moving strip instead: building sixty 3D scenes to
// fill a grid would cost seconds and hundreds of megabytes.
// Made by labs/viz-core/makeStills.mjs. A shader whose code has changed since has no picture here and is drawn on demand.
import { sourceKey } from '../engine/core/vizPace';
import { MODE_TO_FLUX_SCENE } from '../types';
import { SHEETS, STILLS, STRIPS } from './vizStillsList';

const order = STILLS.split(' '), have = new Map(order.map((k, i) => [k, i])), strips = new Set(STRIPS.split(' '));
const url = (key: string) => `/viz-stills/${key.replace(':', '_')}.webp`;          // Windows file names cannot hold a colon

export const STRIP = { cols: 6, rows: 4, w: 160, h: 90, fps: 8 } as const;

export function shippedShaderStill(src: string): string | null { const k = sourceKey(src); return have.has(k) ? url(k) : null; }
export function shippedModeStill(mode: string): string | null { const k = 'g-' + mode; return have.has(k) ? url(k) : null; }
export function fluxStrip(mode: string): string | null { const s = (MODE_TO_FLUX_SCENE as Record<string, string>)[mode]; return s && strips.has(('f-' + s).replace(':', '_')) ? url('f-' + s) : null; }

// Pictures are fetched and decoded off the page's thread, a few at a time, what is on screen first. Moving strips are big
// once decoded (1.4 MB), so only the last few dozen stay.
type Pic = { bmp: ImageBitmap | null; then: (() => void)[] };
const pics = new Map<string, Pic>(), wanted: string[] = [], KEEP_STRIPS = 40;
let loading = 0;
function pump() {
  while (loading < 3 && wanted.length) {
    const u = wanted.pop()!, p = pics.get(u); if (!p || p.bmp) continue;
    loading++;
    fetch(u, { cache: 'force-cache' }).then(r => r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))).then(b => createImageBitmap(b))
      .then(b => { p.bmp = b; p.then.splice(0).forEach(f => f()); }, () => { p.then.length = 0; }).finally(() => { loading--; pump(); });
  }
}
/** The picture, once it is here; asks for it the first time. */
export function stillImage(u: string, then?: () => void): ImageBitmap | null {
  let p = pics.get(u);
  if (!p) {
    p = { bmp: null, then: [] }; wanted.push(u);
    if (u.includes('/f-')) { let n = 0; for (const k of pics.keys()) if (k.includes('/f-')) n++; if (n >= KEEP_STRIPS) for (const [k, v] of pics) if (k.includes('/f-') && v.bmp) { v.bmp.close(); pics.delete(k); break; } }
  } else { pics.delete(u); }
  pics.set(u, p);                                   // newest last: the first strip in the map is the one unused longest
  if (p.bmp) return p.bmp;
  if (then) p.then.push(then);
  pump(); return null;
}
/** Show a look's shipped picture behind a tile's canvas (which is clear until the look itself is drawn on it). Stills are
 *  cells of a few sheets, so a handful of loads fills the whole library, and the browser does the rest off the page's
 *  thread: copying them into canvases instead stalled a fast scroll for tens of milliseconds a tile row. */
export function setPicture(el: HTMLElement, u: string) {
  const at = have.get(u.slice(u.lastIndexOf('/') + 1, -5)), [cols, rows] = at === undefined ? [STRIP.cols, STRIP.rows] : [10, 10], i = (at ?? 0) % 100;
  const st = el.style;
  st.backgroundImage = `url(${at === undefined ? u : `/viz-stills/sheet${Math.floor(at / 100)}.webp?v=${SHEETS}`})`; st.backgroundRepeat = 'no-repeat';
  st.backgroundSize = `${cols * 100}% ${rows * 100}%`; st.backgroundPosition = `${(i % cols) / (cols - 1) * 100}% ${Math.floor(i / cols) / (rows - 1) * 100}%`;
}
/** Draw a moving strip at time `t`, blending between its frames so it runs as smoothly as the screen does. */
export function drawStrip(ctx: CanvasRenderingContext2D, img: ImageBitmap, t: number, w: number, h: number) {
  const n = STRIP.cols * STRIP.rows, f = (t * STRIP.fps) % n, a = Math.floor(f);
  const one = (i: number) => ctx.drawImage(img, (i % STRIP.cols) * STRIP.w, Math.floor(i / STRIP.cols) * STRIP.h, STRIP.w, STRIP.h, 0, 0, w, h);
  ctx.globalAlpha = 1; one(a); ctx.globalAlpha = f - a; one((a + 1) % n); ctx.globalAlpha = 1;
}
