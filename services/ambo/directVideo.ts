// directVideo — a full-screen clip shown by the browser's own video path instead of through the canvas.
//
// Copying a clip into the compositor canvas costs a full-frame GPU copy every frame and ties its
// cadence to our animation loop. When the clip is simply the bottom picture of an output, the
// <video> itself is put on the page behind the canvas, and the canvas carries only what is above it.
// The browser then presents every decoded frame on the display's own clock.
import { computePlacement, defaultFitMode, normalizeFit, type FitSpec, type Placement } from './outputFit';
import { compositeOrder, type LayerSlot, type LiveLayer, type LiveStack, type MaskSpec, type TransformSpec } from './showModel';

export interface DirectOptions { alpha?: boolean; outputTransform?: TransformSpec; outputMask?: MaskSpec; fit?: Partial<FitSpec> }

/** auto = clips up to HD; always / never = the operator's choice on this machine (D on an output). */
export type DirectMode = 'auto' | 'always' | 'never';
const MODES: DirectMode[] = ['auto', 'always', 'never'];
const MODE_KEY = 'pj_stage_direct_video';
let mode: DirectMode | null = null;
export function directMode(): DirectMode {
  if (mode === null) {
    let v: string | null = null;
    try { v = localStorage.getItem(MODE_KEY); } catch { /* */ }
    mode = MODES.includes(v as DirectMode) ? v as DirectMode : 'auto';
  }
  return mode;
}
export function nextDirectMode(): DirectMode {
  mode = MODES[(MODES.indexOf(directMode()) + 1) % MODES.length];
  try { localStorage.setItem(MODE_KEY, mode); } catch { /* */ }
  return mode;
}

/**
 * Putting a clip on the page restarts its decoder. For HD that is over at once, and steady playback is
 * smoother (58-60 pictures a second against 50-55). A 4K clip measured no smoother, and stood still
 * for up to 3 s at the start, so by default it stays on the canvas.
 */
const AUTO_MAX_PIXELS = 1920 * 1200;
export function directSizeOk(natural: { w: number; h: number } | null, m: DirectMode = directMode()): boolean {
  return !!natural && m !== 'never' && (m === 'always' || natural.w * natural.h <= AUTO_MAX_PIXELS);
}

const plain = (t: TransformSpec | undefined) => !t || (!t.rect && !t.rotation && !t.blend && !t.flipH && !t.flipV && !t.cornerPin && (t.opacity ?? 1) === 1);

/** The slot whose clip can be shown directly, or null when the canvas has to composite it. */
export function directVideoSlot(stack: LiveStack, o: DirectOptions): { slot: LayerSlot; layer: LiveLayer } | null {
  if (o.alpha || o.outputMask || !plain(o.outputTransform)) return null;
  const seen = compositeOrder(stack).filter(e => e.layer.content.kind !== 'AUDIO');
  const first = seen[0];
  if (!first || first.layer.content.kind !== 'VIDEO' || first.layer.mask || !plain(first.layer.transform)) return null;
  // A mask cuts through everything under it and a blend mixes with it: both need the clip on the canvas.
  if (seen.slice(1).some(e => e.slot === 'mask' || e.layer.mask || e.layer.transform?.blend)) return null;
  return first;
}

/** Where the clip goes, by the same rule the canvas uses. Null when it would leave bars to fill. */
export function directPlacement(natural: { w: number; h: number } | null, frame: { w: number; h: number }, slot: LayerSlot, layer: LiveLayer, fit?: Partial<FitSpec>): Placement | null {
  if (!natural) return null;
  const base: Partial<FitSpec> = { ...(fit || {}), ...(layer.transform?.fit || {}) };
  if (!base.mode) base.mode = defaultFitMode(slot);
  const p = computePlacement(natural, frame, normalizeFit(base));
  return p.letterboxed ? null : p;
}

/** Frames the page must have shown of a clip before the canvas in front of it is opened up. */
const PRESENTED_BEFORE_SHOW = 2;

/** One clip mounted behind the canvas. */
export class DirectVideo {
  private presented = 0;
  private live = true;
  private css = '';
  constructor(readonly el: HTMLVideoElement, host: HTMLElement) {
    host.appendChild(el);
    // Moving an element into the page can pause it.
    if (el.paused && !el.ended) void el.play().catch(() => { /* the follower sets the state */ });
    const count = () => { if (!this.live) return; this.presented++; el.requestVideoFrameCallback?.(count); };
    el.requestVideoFrameCallback?.(count);
  }
  get frames() { return this.presented; }
  get ready() { return this.presented >= PRESENTED_BEFORE_SHOW; }
  place(p: Placement, frame: { w: number; h: number }) {
    const pc = (v: number, of: number) => `${+(v / of * 100).toFixed(4)}%`;
    const css = `position:absolute;left:${pc(p.x, frame.w)};top:${pc(p.y, frame.h)};width:${pc(p.w, frame.w)};height:${pc(p.h, frame.h)};max-width:none;max-height:none;object-fit:fill;pointer-events:none`;
    if (css !== this.css) this.el.style.cssText = this.css = css;
  }
  unmount() {
    this.live = false;
    const el = this.el, playing = !el.paused && !el.ended;
    try { el.remove(); } catch { /* */ }
    // Leaving the page pauses a clip a moment later. The canvas may still be showing it (it stays up
    // while its replacement loads), so set it going again unless it has been let go by then.
    if (playing) setTimeout(() => { if (el.getAttribute('src') && el.paused) void el.play().catch(() => { /* */ }); }, 0);
  }
}
