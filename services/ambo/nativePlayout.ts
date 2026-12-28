// nativePlayout — clips played by the Windows app's own engine (rust/plajah-playout) under this page.
//
// In an output window the app opens itself, the picture at the bottom of the stack is a native layer:
// decoded on the graphics card and locked to the display's refresh. This page is a see-through layer
// above it that draws the words. NativeClip looks like a <video> to the rest of Stage, so the follower
// sync, the transport bar and the renderer drive it exactly as they drive an element.
import { defaultFitMode, normalizeFit } from './outputFit';
import { directMode, directVideoSlot, type DirectOptions } from './directVideo';
import type { LayerSlot, LiveLayer, LiveStack } from './showModel';

interface HostState { id: string; pos: number; playing: boolean; ended: boolean; ready: boolean; width: number; height: number; duration: number; fps: number; error: string | null; at: number; n: number }
export interface NativeStats { card: string; hz: number; refreshes: number; missed: number; shown: number; skipped: number; starved: number; presented: number; displayRefreshes: number; counters: boolean; longestMs: number; ahead: number }

interface Port { postMessage(m: unknown): void; addEventListener(t: 'message', f: (e: { data: any }) => void): void }
const port = (): Port | null => (typeof window !== 'undefined' && (window as any).__PLAJAH_PLAYOUT__ ? (window as any).chrome?.webview ?? null : null);

/** This window has the engine under it. */
export const hasNativePlayout = () => !!port();

const clips = new Map<string, NativeClip>();
let listening = false, seq = 0, stats: NativeStats | null = null;
function send(cmd: string, o: Record<string, unknown> = {}) {
  const p = port(); if (!p) return;
  if (!listening) {
    listening = true;
    p.addEventListener('message', e => {
      const m = e.data;
      if (m?.type === 'PLAYOUT_STATE') clips.get(m.state?.id)?.accept(m.state);
      else if (m?.type === 'PLAYOUT_STATS') stats = m.stats;
    });
  }
  p.postMessage({ type: 'PLAYOUT', cmd, ...o });
}

/** Ask for fresh numbers; returns the last ones received. */
export function nativeStats(): NativeStats | null { send('stats'); return stats; }

/** Put a clip on air (null = black), dissolving over `secs`. */
export function nativeTake(clip: NativeClip | null, secs: number) { send('take', { id: clip?.id ?? null, secs, play: clip ? !clip.paused : false }); if (clip) clip.onAir = true; }

/** What the engine can open: a file on this PC, or a plain web file. */
export function nativePath(src: string): string | null {
  let u: URL; try { u = new URL(src); } catch { return null; }
  if (u.hostname === 'localmedia.plajah') { const p = u.searchParams.get('path'); return p && !u.pathname.startsWith('/__') ? p : null; }
  if (u.protocol !== 'https:' || /(^|\.)plajah\.com$|\.plajah$/i.test(u.hostname)) return null;
  return /\.(mp4|mov|m4v)$/i.test(u.pathname) ? src : null;
}

/** The engine shows a clip whole-screen, at the bottom, untouched. Anything else is the page's to draw. */
export function nativeEligible(slot: LayerSlot, layer: LiveLayer, stack: LiveStack, o: DirectOptions): boolean {
  if (layer.content.kind !== 'VIDEO' || directMode() === 'never' || directVideoSlot(stack, o)?.slot !== slot) return false;
  const f = { ...(o.fit || {}), ...(layer.transform?.fit || {}) }, n = normalizeFit({ ...f, mode: f.mode || defaultFitMode(slot) });
  return n.mode === 'fill' && n.zoom === 1 && !n.ox && !n.oy && n.ax === 0.5 && n.ay === 0.5 && !!nativePath(layer.content.src);
}

export class NativeClip extends EventTarget {
  readonly id = `n${++seq}_${Math.random().toString(36).slice(2, 7)}`;
  // What Stage sets on any <video>; the engine is always silent, so sound settings mean nothing here.
  crossOrigin = ''; playsInline = true; muted = true; volume = 0; preload = 'auto';
  readyState = 0; seeking = false; ended = false; duration = NaN; videoWidth = 0; videoHeight = 0;
  error: { message: string } | null = null;
  onAir = false; wantedAt = 0;
  /** Counts what this page has asked for, so a report sent before the last request is not believed. */
  private n = 0;
  private pos: number; private at = 0; private moving = false; private _paused = true; private _rate = 1; private _loop = true;
  constructor(readonly src: string, start = 0) {
    super(); this.pos = start; clips.set(this.id, this);
    send('load', { id: this.id, path: nativePath(src), loop: true, start });
  }
  private ctl(op: number, v = 0) { send('control', { id: this.id, op, v, n: ++this.n }); }
  get paused() { return this._paused; }
  get loop() { return this._loop; }
  set loop(v: boolean) { if (v !== this._loop) { this._loop = v; this.ctl(4, v ? 1 : 0); } }
  get playbackRate() { return this._rate; }
  set playbackRate(v: number) { if (v !== this._rate) { this.pos = this.currentTime; this.at = Date.now(); this._rate = v; this.ctl(3, v); } }
  get currentTime() {
    const p = this.pos + (this.moving ? (Date.now() - this.at) / 1000 * this._rate : 0);
    return this.duration > 0 ? (this._loop ? p % this.duration : Math.min(p, this.duration)) : p;
  }
  set currentTime(v: number) { this.pos = v; this.at = Date.now(); this.seeking = true; this.ended = false; this.ctl(2, v); }
  // Off air it only waits on its first picture: the take starts it.
  play() { if (this._paused) { this._paused = false; this.ended = false; if (this.onAir) this.ctl(1, 0); this.dispatchEvent(new Event('play')); } return Promise.resolve(); }
  pause() { if (!this._paused) { this._paused = true; this.pos = this.currentTime; this.moving = false; if (this.onAir) this.ctl(0, 0); this.dispatchEvent(new Event('pause')); } }
  load() { /* as an element */ }
  getAttribute(n: string) { return n === 'src' && clips.has(this.id) ? this.src : null; }
  /** How Stage lets an element go. */
  removeAttribute(n: string) { if (n === 'src' && clips.delete(this.id)) this.ctl(5, 0); }
  accept(s: HostState) {
    if (s.n < this.n) return;
    const first = this.readyState < 2 && s.ready;
    this.pos = s.pos; this.at = s.at || Date.now(); this.moving = s.playing && !s.ended;
    this.videoWidth = s.width; this.videoHeight = s.height; this.duration = s.duration || NaN;
    if (s.ended && !this.ended) { this.ended = true; this._paused = true; this.dispatchEvent(new Event('ended')); }
    if (s.error && !this.error) { this.error = { message: s.error }; this.dispatchEvent(new Event('error')); }
    if (s.ready) this.readyState = 4;
    if (first) { this.dispatchEvent(new Event('loadedmetadata')); this.dispatchEvent(new Event('canplay')); }
    if (this.seeking && s.ready) { this.seeking = false; this.dispatchEvent(new Event('seeked')); }
  }
}

// ── Cued clips, opened and held on their first picture ─────────────────────────
const warm = new Map<string, NativeClip>();
const WARM_MAX = 4;
export function warmNativeClip(src: string, inSec?: number) {
  const c = warm.get(src) ?? new NativeClip(src, inSec ?? 0);
  c.wantedAt = Date.now(); warm.set(src, c);
  for (const [k, v] of [...warm].sort((a, b) => a[1].wantedAt - b[1].wantedAt)) { if (warm.size <= WARM_MAX) break; warm.delete(k); v.removeAttribute('src'); }
}
export function takeNativeClip(src: string, inSec?: number): NativeClip {
  const c = warm.get(src); warm.delete(src);
  if (c && !c.error) return c;
  c?.removeAttribute('src');
  return new NativeClip(src, inSec ?? 0);
}
