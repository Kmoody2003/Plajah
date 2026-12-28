// sharedVisualSource — one GPU visualizer per look per window, however many monitors show it.
//
// Stage draws the same stack in several LayerRenderers: the Program bus, the Preview monitor and
// every multiview tile that mirrors an output. Before this, each one built its own GeneratorSource /
// ShaderSource, so a single look on Program ran 5× over: five WebGL contexts, five shader
// compiles, five full GPU renders per vsync (and, for live-input looks, five microphone streams).
// Measured in stage-presenter-lab: one look took the studio from 60 fps to ~35 with 80 ms hitches.
//
// Here every renderer gets a light wrapper. Wrappers that show the same look (kind + mode/src +
// aspect + audio source) share a group; within a group, one instance renders per animation frame
// for each distinct parameter set and every other wrapper composites the picture it already drew.
// A Preview whose sliders are being edited away from Program's settings simply gets its own
// instance; it is retired a few seconds after nobody uses it.
//
// Frames are keyed by the animation-frame timestamp (document.timeline.currentTime), which is the
// same for every rAF callback in one frame. That matters for GL sources: their drawing buffers are
// only valid until the frame is presented, so a picture is never reused across frames.

import type { LayerSource } from './layerSources';
import { onShedSharpness, sharpestVizStep, visualizerTier, VIZ_EDGES } from './renderBudget';

type VizContent = { kind: 'GENERATOR' | 'SHADER'; [k: string]: any };
type Make = (content: any, w: number, h: number) => LayerSource;

interface Inst {
  src: LayerSource;
  /** Animation frame this instance last rendered in. */
  tick: number;
  /** Parameter key it last rendered with. */
  pkey: string;
  img: CanvasImageSource | null;
  owner: SharedVisualSource | null;
  lastUsed: number;
  /** Size the instance renders at right now: the group's size × the render budget's scale. */
  appliedW: number;
  appliedH: number;
  /**
   * 2D copy of the last render, used when the budget renders the look every Nth frame: a GL
   * canvas's drawing buffer is gone after the frame it was drawn in, a 2D copy is not.
   */
  held: HTMLCanvasElement | null;
  skip: number;
}

/** The instance's render size under the current budget (resolution drops before frame rate). */
function fitInst(g: Group, i: Inst) {
  const k = visualizerTier().scale;
  const w = Math.max(2, Math.round(g.w * k)), h = Math.max(2, Math.round(g.h * k));
  if (w === i.appliedW && h === i.appliedH) return;
  i.appliedW = w; i.appliedH = h;
  try { (i.src as { resize?(w: number, h: number, maxEdge?: number): void }).resize?.(w, h, VIZ_EDGES[VIZ_EDGES.length - 1]); } catch { /* */ }
}

function holdCopy(i: Inst, img: CanvasImageSource): CanvasImageSource {
  if (typeof document === 'undefined') return img;
  const sz = i.src.size() ?? { w: i.appliedW, h: i.appliedH };
  const c = i.held ?? (i.held = document.createElement('canvas'));
  if (c.width !== sz.w || c.height !== sz.h) { c.width = sz.w; c.height = sz.h; }
  const ctx = c.getContext('2d');
  if (!ctx) return img;
  ctx.globalCompositeOperation = 'copy';
  try { ctx.drawImage(img, 0, 0, c.width, c.height); } catch { return img; }
  return c;
}

interface Group {
  key: string;
  insts: Inst[];
  wrappers: Set<SharedVisualSource>;
  make: Make;
  w: number;
  h: number;
}

const groups = new Map<string, Group>();
/** An instance no wrapper has drawn with for this long is freed (unless it is the group's last). */
const IDLE_MS = 3000;
/** Looks that missed frames at a sharper size in this window, and the step they hold now. */
const held = new Map<string, number>();
const stepOf = (g: Group) => Math.min(sharpestVizStep(), held.get(g.key) ?? VIZ_EDGES.length - 1);
/** Too many missed frames: every look on air that is above the basic size comes down one step. */
onShedSharpness(() => {
  let any = false;
  for (const g of groups.values()) {
    const s = stepOf(g);
    // Already no bigger than the step below: coming down would change nothing.
    if (s === 0 || Math.max(g.w, g.h) <= VIZ_EDGES[0]) continue;
    let to = s - 1; while (to > 0 && Math.max(g.w, g.h) <= VIZ_EDGES[to]) to--;
    held.set(g.key, to); fitGroup(g); any = true;
  }
  return any;
});
/** The group renders at the largest size any of its monitors asked for (Program's, normally), up to its step. */
function fitGroup(g: Group) {
  let w = 2, h = 2;
  for (const s of g.wrappers) { const r = s.wants(); w = Math.max(w, r.w); h = Math.max(h, r.h); }
  const k = Math.min(1, VIZ_EDGES[stepOf(g)] / Math.max(w, h));
  w = Math.max(2, Math.round(w * k)); h = Math.max(2, Math.round(h * k));
  if (w === g.w && h === g.h) return;
  g.w = w; g.h = h;
  for (const i of g.insts) fitInst(g, i);
}

function frameTick(): number {
  const t = typeof document !== 'undefined' ? (document as any).timeline?.currentTime : null;
  if (typeof t === 'number' && Number.isFinite(t)) return t;
  // No document timeline: 4 ms buckets still collapse one frame's callbacks together.
  return Math.floor((typeof performance !== 'undefined' ? performance.now() : Date.now()) / 4);
}

function audioKey(c: VizContent): string {
  return String(c.audioSource ?? c.params?.audioSource ?? 'ambo-playback');
}

function baseKey(c: VizContent, w: number, h: number): string {
  const id = c.kind === 'GENERATOR' ? String(c.mode ?? '') : String(c.src ?? '');
  return `${c.kind}|${id}|${Math.round((w / Math.max(1, h)) * 100)}|${audioKey(c)}`;
}

function paramsKey(c: VizContent): string {
  try { return JSON.stringify([c.params ?? null, c.text ?? null]); } catch { return ''; }
}

function disposeInst(i: Inst) {
  try { i.src.dispose(); } catch { /* */ }
}

/** Live counts for diagnostics and tests. */
export function sharedVisualStats() {
  return [...groups.values()].map(g => ({ key: g.key, wrappers: g.wrappers.size, instances: g.insts.length, w: g.w, h: g.h }));
}

export class SharedVisualSource implements LayerSource {
  readonly kind: string;
  private group: Group;
  private inst: Inst | null = null;
  private reqW: number;
  private reqH: number;
  private disposed = false;

  constructor(private content: VizContent, w: number, h: number, private make: Make) {
    this.kind = content.kind;
    this.reqW = w; this.reqH = h;
    this.group = this.join();
    // Claim (or build) an instance now, so GL init starts when the layer appears, as before.
    this.claim(frameTick(), paramsKey(content), true);
  }

  private join(): Group {
    const key = baseKey(this.content, this.reqW, this.reqH);
    let g = groups.get(key);
    if (!g) {
      g = { key, insts: [], wrappers: new Set(), make: this.make, w: 0, h: 0 };
      groups.set(key, g);
    }
    g.wrappers.add(this);
    fitGroup(g);
    return g;
  }

  private leave() {
    const g = this.group;
    g.wrappers.delete(this);
    for (const i of g.insts) if (i.owner === this) i.owner = null;
    this.inst = null;
    if (g.wrappers.size === 0) {
      for (const i of g.insts) disposeInst(i);
      g.insts = [];
      groups.delete(g.key);
    }
  }

  wants() { return { w: this.reqW, h: this.reqH }; }

  private claim(tick: number, pkey: string, eager = false): Inst {
    const g = this.group;
    const free = (i: Inst) => eager || i.tick !== tick;
    let pick: Inst | undefined;
    // Same settings: any instance will do (ours first) — that is the sharing.
    if (this.inst && g.insts.includes(this.inst) && free(this.inst) && this.inst.pkey === pkey) pick = this.inst;
    pick ??= g.insts.find(i => free(i) && i.pkey === pkey);
    // Different settings: retune one that is ours, unheld, or gone quiet — never another monitor's live one.
    pick ??= g.insts.find(i => free(i) && (i.owner === this || !i.owner || performance.now() - i.lastUsed > IDLE_MS));
    if (!pick) {
      const k = visualizerTier().scale;
      const w = Math.max(2, Math.round(g.w * k)), h = Math.max(2, Math.round(g.h * k));
      pick = { src: g.make(this.content, w, h), tick: -1, pkey, img: null, owner: this, lastUsed: performance.now(), appliedW: w, appliedH: h, held: null, skip: 0 };
      g.insts.push(pick);
    }
    if (pick.pkey !== pkey) {
      try { (pick.src as any).update?.(this.content); } catch { /* */ }
      pick.pkey = pkey;
    }
    pick.owner = this;
    this.inst = pick;
    return pick;
  }

  frame(timeSec: number): CanvasImageSource | null {
    if (this.disposed) return null;
    const tick = frameTick();
    const pkey = paramsKey(this.content);
    const g = this.group;
    // Already drawn this frame with our settings — by us or by another monitor.
    const done = g.insts.find(i => i.tick === tick && i.pkey === pkey);
    if (done) { done.lastUsed = performance.now(); return done.img; }

    const inst = this.claim(tick, pkey);
    fitInst(g, inst);
    inst.tick = tick;
    inst.lastUsed = performance.now();
    const every = visualizerTier().every;
    if (every > 1 && inst.held && inst.img === inst.held && (++inst.skip % every) !== 0) {
      // Budget frame skip: Program still composites this vsync, with the look's last picture.
      return inst.img;
    }
    const raw = inst.src.frame(timeSec);
    if (every > 1 && raw) inst.img = holdCopy(inst, raw);
    else { inst.img = raw; if (every === 1) inst.held = null; }
    this.reap();
    return inst.img;
  }

  private reap() {
    const g = this.group;
    if (g.insts.length < 2) return;
    const now = performance.now();
    g.insts = g.insts.filter(i => {
      if (i === this.inst || now - i.lastUsed < IDLE_MS) return true;
      disposeInst(i);
      return false;
    });
  }

  update(content: VizContent) {
    const before = baseKey(this.content, this.reqW, this.reqH);
    this.content = content;
    if (baseKey(content, this.reqW, this.reqH) !== before) {
      // A different audio source is a different look to share: move groups.
      this.leave();
      this.group = this.join();
      this.claim(frameTick(), paramsKey(content), true);
    }
    // Same group: new params are applied by claim() on the next frame.
  }

  size() { return this.inst?.src.size() ?? { w: this.group.w, h: this.group.h }; }

  ready(): boolean {
    const pkey = paramsKey(this.content);
    const own = this.inst ?? this.group.insts.find(i => i.pkey === pkey) ?? null;
    // Ready = has actually drawn a picture (Flux / Milkdrop report a path before their first frame).
    return !!own && own.src.ready() && own.img != null;
  }

  resize(w: number, h: number) {
    // The renderer passes its output size; the group holds the long edge to what this window may use.
    const nw = Math.max(2, Math.round(w)), nh = Math.max(2, Math.round(h));
    if (nw === this.reqW && nh === this.reqH) return;
    const before = baseKey(this.content, this.reqW, this.reqH);
    this.reqW = nw; this.reqH = nh;
    if (baseKey(this.content, nw, nh) !== before) {
      this.leave();
      this.group = this.join();
      this.claim(frameTick(), paramsKey(this.content), true);
    } else {
      fitGroup(this.group);
    }
  }

  /** Diagnostics passthrough (tests / snapshot read these off the real source). */
  get renderPath(): string | undefined { return (this.inst?.src as any)?.renderPath; }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.leave();
  }
}
