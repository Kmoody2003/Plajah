// layerRenderer — draws a LiveStack onto a canvas, every frame.
//
// THE RULE THAT MAKES THE LAYER MODEL REAL: sources are reconciled, not
// rebuilt. When the stack changes, a layer whose content can be updated in
// place keeps its existing source — so a background video keeps playing at its
// current position while the slide above it changes, and a lyric change is a
// text repaint rather than a media restart. Rebuilding sources every frame
// would make the whole independent-layer design a lie.
//
// Canvas2D, deliberately: it composites anything drawImage accepts, which is
// what lets Pixels' GL generators, Fabula video, dotLottie and plain text share
// one stack. Individual sources use the GPU internally where it matters.

import { compositeOrder, type LayerSlot, type LiveStack, type MaskSpec, type TransformSpec } from './showModel';
import { canUpdateInPlace, createSource, type LayerSource } from './layerSources';
import { isMediaTemplate } from './telaTemplateSource';
import { computePlacement, defaultFitMode, drawBackdrop, normalizeFit, BACKDROP_SLOTS, type FitSpec, type BackdropScratch } from './outputFit';
import { getProgramEpochMs } from './programBus';
import { beginVsync, heavyFrameDivisor, type RenderRole } from './renderBudget';
import type { LayerContent } from './showModel';
import { runAtFrame } from './frameClock';

export interface RenderFrame { w: number; h: number; }

interface Entry {
  source: LayerSource;
  content: LayerContent;
  /** When the layer went live — a re-take of a media slide (same content, new since) restarts it. */
  since?: number;
  /** Last frame of a heavy procedural layer, reused on the frames the render budget skips. */
  cache?: { parts: Array<{ img: CanvasImageSource; blend?: GlobalCompositeOperation; alpha?: number }> | null; img: CanvasImageSource | null };
}

/**
 * Canvas 2D procedural looks whose every frame is real GPU work (the 72 worship/scripture
 * visualizers). Under a tight render budget they render every Nth frame and the compositor reuses
 * the last one between. Only 2D canvases qualify: they keep their pixels, whereas the GL
 * generators' drawing buffers are not preserved. Video, live inputs and images are never skipped.
 */
const HEAVY_KINDS = new Set(['LYRICS', 'SCRIPTURE']);

/** Longest a transition holds the outgoing picture while the incoming sources load. */
const OUTGOING_HOLD_MAX_MS = 4000;

export interface RendererOptions {
  /** Transparent background for a switcher key. Otherwise the frame is black. */
  alpha?: boolean;
  /** Applied after the whole stack — per-output warp / opacity. */
  outputTransform?: TransformSpec;
  outputMask?: MaskSpec;
  /** How media whose aspect differs from this output is placed (letterbox / fill / align / zoom / offset). */
  fit?: Partial<FitSpec>;
  timers?: Record<string, number>;
  /**
   * Whether THIS renderer plays audio. True in the studio, false in output
   * windows — otherwise every projector plays its own copy of the same bed and
   * the room hears a phased mess. Exactly one renderer should have it on.
   */
  audioEnabled?: boolean;
  /** Optional hook invoked after each composite frame is drawn to this.canvas. */
  onFrame?: (canvas: HTMLCanvasElement) => void;
  /**
   * 'program' (default) drives a picture the room sees; 'monitor' is an operator preview,
   * multiview tile or editor canvas — its heavy layers run slower so Program gets the GPU first.
   */
  role?: RenderRole;
}

/** A program take's transition. `cut` (or 0 s) switches instantly; every other named transition dissolves. */
export interface TakeTransition {
  /** Operator's transition name (Cross Dissolve, Cut, ...). */
  kind: string;
  durationSec: number;
}

export function isCutTransition(t: TakeTransition | null | undefined): boolean {
  return !t || !(t.durationSec > 0) || /^cut$/i.test(t.kind.trim());
}

export class LayerRenderer {
  /** Frozen last frame of the outgoing look, faded out over the new stack during a transition. */
  private outgoing: { canvas: HTMLCanvasElement; start: number; ms: number; kind: string; armedAt: number; waitFor: LayerSource[] } | null = null;
  private entries = new Map<LayerSlot, Entry>();
  private raf = 0;
  private startedAt = 0;
  private stack: LiveStack = {};
  private opts: RendererOptions = {};
  private running = false;
  /** Sources playing an exit animation after their slot was cleared. */
  private ghosts: Array<{ source: LayerSource; until: number }> = [];
  private backdrop: BackdropScratch = { small: null };
  private frameNo = 0;
  private ctx: CanvasRenderingContext2D | null = null;
  /** Monotonic anchor mapping rAF frameTs onto getProgramEpochMs() without Date.now() jitter. */
  private epochPerfOrigin = 0;
  private epochWallMs = 0;
  /** rAF timestamp of the frame being drawn: transitions time from it, so a dissolve advances in
   *  exact vsync steps instead of wobbling with when the callback happened to run. */
  private frameTs = 0;

  constructor(private canvas: HTMLCanvasElement, private frame: RenderFrame = { w: 1920, h: 1080 }) {
    canvas.width = frame.w;
    canvas.height = frame.h;
    this.ctx = canvas.getContext('2d');
  }

  setOptions(o: RendererOptions) { this.opts = { ...this.opts, ...o }; }

  /**
   * Resize the output canvas and any active procedural sources in-place
   * without tearing down or restarting running generators, shaders, or videos.
   */
  resize(w: number, h: number) {
    const nw = Math.max(2, Math.round(w));
    const nh = Math.max(2, Math.round(h));
    if (nw === this.frame.w && nh === this.frame.h && this.canvas.width === nw && this.canvas.height === nh) return;
    this.frame = { w: nw, h: nh };
    this.canvas.width = nw;
    this.canvas.height = nh;
    for (const entry of this.entries.values()) {
      entry.source.resize?.(nw, nh);
    }
  }

  /**
   * Arm a transition for the NEXT setStack: the current frame is frozen and dissolved away over
   * the incoming stack. A still of the outgoing look (rather than keeping its sources alive) is
   * what keeps the reconciler's "a background survives the slide change" rule intact.
   */
  beginTransition(t: TakeTransition | null | undefined) {
    if (isCutTransition(t) || typeof document === 'undefined') { this.outgoing = null; return; }
    const { w, h } = this.frame;
    const snap = this.outgoing?.canvas ?? document.createElement('canvas');
    snap.width = w; snap.height = h;
    const sctx = snap.getContext('2d');
    if (!sctx) return;
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.globalAlpha = 1;
    sctx.clearRect(0, 0, w, h);
    try { sctx.drawImage(this.canvas, 0, 0, w, h); } catch { return; }
    // start = 0: the dissolve begins once the incoming sources have a picture (see drawFrame).
    this.outgoing = { canvas: snap, start: 0, ms: t!.durationSec * 1000, kind: t!.kind, armedAt: this.running && this.frameTs ? this.frameTs : performance.now(), waitFor: [] };
  }

  /**
   * Reconcile sources against a new stack. Returns the slots that were rebuilt,
   * which is useful in tests and for telling an operator what restarted.
   */
  setStack(stack: LiveStack): LayerSlot[] {
    const rebuilt: LayerSlot[] = [];
    const seen = new Set<LayerSlot>();

    for (const { slot, layer } of compositeOrder(stack)) {
      seen.add(slot);
      const existing = this.entries.get(slot);

      const c: any = layer.content;
      const retake = c?.kind === 'TELA_TEMPLATE' && existing?.since !== undefined && existing.since !== layer.since && isMediaTemplate(c.templateId);
      if (existing && !retake && canUpdateInPlace(existing.content, layer.content)) {
        // Same source, new content — a repaint, not a restart.
        const s: any = existing.source;
        if (typeof s.update === 'function') s.update(layer.content);
        existing.content = layer.content;
        existing.since = layer.since;
        existing.cache = undefined; // new words/fields show on the very next frame
        continue;
      }

      this.retire(existing);
      const source = createSource(layer.content, this.frame, this.opts.timers, this.opts.audioEnabled);
      if (source) {
        this.entries.set(slot, { source, content: layer.content, since: layer.since });
        rebuilt.push(slot);
      } else {
        this.entries.delete(slot);
      }
    }

    // Anything no longer in the stack is torn down — this is what stops a
    // cleared video from holding a decoder open for the rest of the service.
    for (const slot of [...this.entries.keys()]) {
      if (!seen.has(slot)) {
        this.retire(this.entries.get(slot));
        this.entries.delete(slot);
      }
    }

    this.stack = stack;
    // A take that built new sources (a visualizer, a video) dissolves only once they can draw, so
    // the fade goes old picture → new picture, never through black or a "Loading visual…" card.
    if (this.outgoing && !this.outgoing.start) {
      for (const slot of rebuilt) { const e = this.entries.get(slot); if (e) this.outgoing.waitFor.push(e.source); }
    }
    return rebuilt;
  }

  /**
   * Tear a source down. Audio fades rather than stopping dead — a bed that is
   * chopped mid-note is more noticeable to a room than almost any visual glitch.
   */
  private retire(entry: Entry | undefined) {
    if (!entry) return;
    const s: any = entry.source;
    if (entry.content.kind === 'AUDIO' && typeof s.fadeOutAndStop === 'function') {
      const secs = (entry.content as any).fadeOutSec ?? 0.6;
      s.fadeOutAndStop(secs);
      setTimeout(() => { try { s.dispose(); } catch { /* */ } }, secs * 1000 + 250);
      return;
    }
    // Visual exits (scripture): keep drawing the outgoing source until its
    // exit animation completes, then dispose it.
    if (typeof s.beginExit === 'function') {
      let ms = 0;
      try { ms = Number(s.beginExit()) || 0; } catch { ms = 0; }
      if (ms > 0) {
        this.ghosts.push({ source: entry.source, until: performance.now() + ms });
        setTimeout(() => {
          this.ghosts = this.ghosts.filter(g => g.source !== entry.source);
          try { entry.source.dispose(); } catch { /* */ }
        }, ms + 60);
        return;
      }
    }
    entry.source.dispose();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.startedAt = performance.now();
    const anchorEpoch = () => {
      const epochMs = getProgramEpochMs();
      if (epochMs !== this.epochWallMs) {
        this.epochWallMs = epochMs;
        this.epochPerfOrigin = epochMs > 0 ? performance.now() - (Date.now() - epochMs) : this.startedAt;
      }
    };
    anchorEpoch();
    const loop = (frameTs: number) => {
      if (!this.running) return;
      const epochMs = getProgramEpochMs();
      if (epochMs !== this.epochWallMs) {
        this.epochWallMs = epochMs;
        this.epochPerfOrigin = epochMs > 0 ? frameTs - (Date.now() - epochMs) : this.startedAt;
      }
      // Hardware-VSync-locked monotonic time from rAF frameTs: eliminates Windows Date.now()
      // integer-ms wall-clock jitter so visualizers & transitions advance smoothly every vsync.
      const timeSec = Math.max(0, (frameTs - this.epochPerfOrigin) / 1000);
      // On a 120–240 Hz studio display, composite on an even stride of vsyncs (see compositeStride).
      if (beginVsync(frameTs)) { this.frameTs = frameTs; runAtFrame(frameTs, () => this.drawFrame(timeSec)); }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  dispose() {
    this.stop();
    this.outgoing = null;
    for (const e of this.entries.values()) e.source.dispose();
    this.entries.clear();
  }

  /** One frame. Exposed so an offline export can pump it deterministically. */
  drawFrame(timeSec: number) {
    const ctx = this.ctx ?? (this.ctx = this.canvas.getContext('2d'));
    if (!ctx) return;
    const { w, h } = this.frame;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (this.opts.alpha) ctx.clearRect(0, 0, w, h);
    else { ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, w, h); }

    // Whole-output placement (scale / shift / rotate / flip / clip to a rect): the entire composite is
    // drawn inside it, which is how an output is repositioned on an awkward screen.
    ctx.save();
    applyTransform(ctx, this.opts.outputTransform, w, h);

    const every = heavyFrameDivisor(this.opts.role);
    const fresh = this.frameNo++ % every === 0;
    for (const { slot, layer } of compositeOrder(this.stack)) {
      const entry = this.entries.get(slot);
      if (!entry) continue;
      // A source may supply PARTS (e.g. a look's background art with its own
      // blend mode, then its text) so art composes onto the layers beneath
      // while the words stay crisp.
      const heavy = every > 1 && HEAVY_KINDS.has(entry.content.kind as string);
      let parts: Array<{ img: CanvasImageSource; blend?: GlobalCompositeOperation; alpha?: number }> | null | undefined;
      let img: CanvasImageSource | null;
      if (heavy && !fresh && entry.cache) {
        // Skipped frame: the source's canvas still holds its last render — composite that.
        ({ parts, img } = entry.cache);
      } else {
        parts = (entry.source as any).parts?.(timeSec);
        img = parts ? null : entry.source.frame(timeSec);
        entry.cache = heavy ? { parts: parts ?? null, img } : undefined;
      }
      if (!parts && !img) continue;

      ctx.save();
      applyTransform(ctx, layer.transform, w, h);
      const baseAlpha = layer.transform?.opacity ?? 1;
      ctx.globalAlpha = baseAlpha;
      if (layer.transform?.blend) ctx.globalCompositeOperation = layer.transform.blend as GlobalCompositeOperation;

      const natural = entry.source.size();
      if (parts) {
        for (const part of parts) {
          ctx.save();
          if (part.blend) ctx.globalCompositeOperation = part.blend;
          ctx.globalAlpha = baseAlpha * (part.alpha ?? 1);
          this.drawFitted(ctx, part.img, natural, layer, slot, entry.content, timeSec);
          ctx.restore();
        }
      } else if (img) {
        this.drawFitted(ctx, img, natural, layer, slot, entry.content, timeSec);
      }

      if (layer.mask) applyMask(ctx, layer.mask, w, h);
      ctx.restore();
    }

    for (const g of this.ghosts) {
      const img = g.source.frame(timeSec);
      if (img) drawCover(ctx, img, g.source.size(), w, h);
    }
    ctx.restore();

    const clock = this.running && this.frameTs ? this.frameTs : performance.now();
    if (this.outgoing && !this.outgoing.start) {
      const now = clock;
      const waiting = this.outgoing.waitFor.some(src => { try { return !src.ready(); } catch { return false; } });
      // Never hold Program hostage: after 4 s the dissolve runs regardless.
      if (!waiting || now - this.outgoing.armedAt > OUTGOING_HOLD_MAX_MS) { this.outgoing.start = now; this.outgoing.waitFor = []; }
    }
    if (this.outgoing) {
      const p = this.outgoing.start ? (clock - this.outgoing.start) / this.outgoing.ms : 0;
      if (p >= 1) this.outgoing = null;
      else {
        const eased = p * p * (3 - 2 * p); // smoothstep: no hard edge at either end
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1 - eased;
        ctx.drawImage(this.outgoing.canvas, 0, 0, w, h);
        ctx.restore();
      }
    }

    if (this.opts.outputMask) {
      ctx.save();
      applyMask(ctx, this.opts.outputMask, w, h);
      ctx.restore();
    }

    this.opts.onFrame?.(this.canvas);
  }

  /**
   * Media with an intrinsic aspect (image, video, live feed, Lottie) follows the bus's fit: by default
   * full-screen media fills the bus and props stay whole; 'auto' letterboxes when the aspect really
   * differs, with the bars filled (blur, abstraction, colour) when it is the background. Procedural sources (generators, text, scripture,
   * templates, lyrics…) already re-flow to the output, so they keep filling it.
   */
  private drawFitted(
    ctx: CanvasRenderingContext2D, img: CanvasImageSource, natural: { w: number; h: number } | null,
    layer: { transform?: TransformSpec }, slot: LayerSlot, content: LayerContent, timeSec: number,
  ) {
    const { w, h } = this.frame;
    const explicit = layer.transform?.fit;
    const kind = content.kind as string;
    const intrinsic = kind === 'IMAGE' || kind === 'VIDEO' || kind === 'LIVE' || kind === 'LOTTIE' || kind === 'WEB';
    const fitOpts = this.opts.fit;
    const hasOutputZoomOrPan = !!fitOpts && (
      (fitOpts.zoom !== undefined && fitOpts.zoom !== 1) ||
      (fitOpts.ox !== undefined && fitOpts.ox !== 0) ||
      (fitOpts.oy !== undefined && fitOpts.oy !== 0) ||
      fitOpts.mode === 'stretch'
    );
    if (!explicit && !intrinsic && !hasOutputZoomOrPan) {
      // Words must never be cropped: if a text-like source is still at another
      // aspect (mid-resize), fit it whole rather than zooming past the edges.
      if (TEXT_KINDS.has(kind) && natural && Math.abs(natural.w / natural.h - w / h) > 0.01) {
        const k = Math.min(w / natural.w, h / natural.h);
        ctx.drawImage(img, (w - natural.w * k) / 2, (h - natural.h * k) / 2, natural.w * k, natural.h * k);
      } else drawCover(ctx, img, natural, w, h);
      return;
    }

    // An IMAGE's own fit setting is honoured when nothing more specific is set.
    const legacy = kind === 'IMAGE' ? (content as any).fit : undefined;
    const base: Partial<FitSpec> = { ...(this.opts.fit || {}), ...(legacy === 'cover' ? { mode: 'fill' } : legacy === 'fill' ? { mode: 'stretch' } : legacy === 'contain' ? { mode: 'auto' } : {}), ...(explicit || {}) };
    // Unset means nobody asked for bars: full-screen media fills the bus (see defaultFitMode).
    if (!base.mode) base.mode = defaultFitMode(slot);
    const fit = normalizeFit(base);
    const p = computePlacement(natural, this.frame, fit);
    if (p.letterboxed && BACKDROP_SLOTS.has(slot) && natural) drawBackdrop(ctx, fit, img, natural, this.frame, timeSec, this.backdrop);
    ctx.drawImage(img, p.x, p.y, p.w, p.h);
  }

  /** The live canvas — captureStream() on this feeds NDI/WebRTC/recording. */
  get element() { return this.canvas; }
}

const TEXT_KINDS = new Set(['TEXT', 'SCRIPTURE', 'LYRICS', 'TELA_TEMPLATE', 'CLOCK', 'TIMER']);

// ── Drawing helpers ──────────────────────────────────────────────────────────

function applyTransform(ctx: CanvasRenderingContext2D, t: TransformSpec | undefined, w: number, h: number) {
  if (!t) return;
  const r = t.rect;
  if (r) {
    ctx.beginPath();
    ctx.rect(r.x * w, r.y * h, r.w * w, r.h * h);
    ctx.clip();
    ctx.translate(r.x * w, r.y * h);
    ctx.scale(r.w, r.h);
  }
  if (t.rotation) {
    ctx.translate(w / 2, h / 2);
    ctx.rotate((t.rotation * Math.PI) / 180);
    ctx.translate(-w / 2, -h / 2);
  }
  if (t.flipH || t.flipV) {
    ctx.translate(t.flipH ? w : 0, t.flipV ? h : 0);
    ctx.scale(t.flipH ? -1 : 1, t.flipV ? -1 : 1);
  }
}

/** Cover-fit, so a 4:3 loop fills a 16:9 screen without letterbox bars. */
function drawCover(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  natural: { w: number; h: number } | null,
  w: number,
  h: number,
) {
  if (!natural || !natural.w || !natural.h) { ctx.drawImage(img, 0, 0, w, h); return; }
  const scale = Math.max(w / natural.w, h / natural.h);
  const dw = natural.w * scale;
  const dh = natural.h * scale;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

/**
 * Masking. `destination-in` keeps only what the mask covers, which is the
 * cheap correct way to matte in 2D — and it composes, so a slide mask and an
 * output mask both apply.
 */
function applyMask(ctx: CanvasRenderingContext2D, mask: MaskSpec, w: number, h: number) {
  ctx.globalCompositeOperation = mask.invert ? 'destination-out' : 'destination-in';
  ctx.fillStyle = '#000';

  if (mask.kind === 'SHAPE') {
    ctx.beginPath();
    if (mask.shape === 'ellipse') {
      ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    } else if (mask.shape === 'rounded') {
      const r = (mask.radius ?? 0.04) * Math.min(w, h);
      roundRect(ctx, 0, 0, w, h, r);
    } else {
      ctx.rect(0, 0, w, h);
    }
    ctx.fill();
  } else if (mask.points?.length) {
    ctx.beginPath();
    mask.points.forEach((p, i) => (i ? ctx.lineTo(p.x * w, p.y * h) : ctx.moveTo(p.x * w, p.y * h)));
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
