// vizPace — keeps every visualizer inside the frame, on any GPU, alone or stacked.
//
// The looks are full-screen shaders, so their cost is pixels × work per pixel, and the spread is huge: at 1080p the
// same look takes 0.6 ms on an RTX 4070 and 30-80 ms on a laptop's built-in GPU. A frame is 16.7 ms.
//
// So the GPU's own clock times each look (timer queries, never a blocking read), and all looks on screen share one
// slice of the frame. A look that fits its share draws at full size. One that does not draws at a smaller size and is
// brought back up by an edge-aware upscale (vizUpscale). Every look still draws EVERY frame: motion stays smooth and
// only fine detail gives way. What a look costs on this machine is remembered, so next time it starts at the right size.
//
// One instance serves the whole window: five layers in Pixels, or Program + Preview in Stage, split the same frame.

/** Render sizes a look may use. Few and fixed, so its buffers are rarely rebuilt. */
export const PACE_STEPS = [1, 0.85, 0.72, 0.6, 0.5, 0.42, 0.35, 0.29, 0.24] as const;
/** Most frames one picture may be spread over (slicedLook) when even the smallest size is too heavy. */
export const MAX_BANDS = 8;
/** GPU time per 60 Hz frame for all looks together. The rest is for video, text, compositing and the page. */
export const FRAME_SHARE_MS = 10;
/** Past this the looks are too much even if frames still arrive on time: there is nothing left for anyone else. */
export const HARD_MS = 14;
/** Size for a look never timed on this machine: small enough that its first frame is not a stall. */
const FIRST_STEP = 4, LAST = PACE_STEPS.length - 1;
/** After a change of size the GPU still has the old frames queued: what arrives until then says nothing about the new size. */
const DRAIN_MS = 250;
const IDLE_MS = 400, STORE = 'plajah.viz.cost.v3', STACKS = 'plajah.viz.stack.v1', STORE_MAX = 600;

/** Give each look what it needs, up to an equal cap: cheap looks stay whole and heavy ones split what is left. */
export function shareFrame(costs: number[], budget: number): number[] {
  const out = costs.slice(), order = costs.map((_, i) => i).sort((a, b) => costs[a] - costs[b]);
  let left = budget;
  order.forEach((i, k) => { out[i] = Math.min(costs[i], left / (order.length - k)); left -= out[i]; });
  return out;
}

/** The most each look may take: what the others leave, so a light look is never held to its own last reading. */
export function caps(costs: number[], budget: number): number[] {
  const got = shareFrame(costs, budget), all = got.reduce((a, b) => a + b, 0);
  return got.map(g => budget - (all - g));
}

const area = (step: number) => PACE_STEPS[step] ** 2;
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[(s.length - 1) >> 1]; };

/** The largest size, no larger than `from`, at which a look costing `ms` at size `from` fits `share`. */
export function stepFor(ms: number, share: number, from = 0): number {
  for (let s = from; s < LAST; s++) if (ms * area(s) / area(from) <= share) return s;
  return LAST;
}

interface Look {
  key: string; px: number; step: number; bands: number; canBand: boolean; seen: number; since: number;
  reads: number[]; skip: number;                  // timings at the current size; the first after a change are not trusted
  full: number;                                   // best estimate of the cost at full size, 0 = unknown
  fullStep: number;                               // the size that estimate was measured at
  from: { step: number; ms: number } | null;      // what it was before the last shrink, to see whether shrinking helped
  floor: number;                                  // never shrink past this size: pixels are not what makes it slow
  blocked: number[]; tries: number[];             // per size: not before this time, and how often it has failed
  samples: number;
}

/**
 * A closed loop, on purpose. A GPU lowers its clock when it has little to do and raises it when it is busy, so the same
 * look can read three times slower alone at a small size than in a stack. Timings only say which look to change and
 * roughly how far; whether frames arrive on time decides. Sizes go up one look at a time, on trial: if frames slip, the
 * raise is taken back and that size is left alone, for longer each time it fails. A size that holds is never touched.
 */
export class VizPace {
  private looks = new Map<string, Look>();
  private known: Record<string, number> | null = null;
  private saving = false;
  private frameAt = 0; private gaps: number[] = [];
  private crowd = '';
  private trial: { l: Look; from: number; at: number; sum: number } | null = null;
  private lateSince = 0; private changed = -1e9;
  private ceiling = Infinity;                      // what the timings add up to when frames really start to slip, once seen
  private stacks: Record<string, number[]> | null = null; private held = 0;
  private cut = 0; private notOurs = 0; private patience = 4000;   // lateness that shrinking does not cure
  enabled = true;
  constructor(private budget = FRAME_SHARE_MS, private store: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage()) {}

  private costs() {
    if (!this.known) { try { this.known = JSON.parse(this.store?.getItem(STORE) || '{}') || {}; } catch { this.known = {}; } }
    return this.known!;
  }
  /** Milliseconds for the whole picture at the size it has now; 0 until there are enough readings. */
  private cur(l: Look) { return l.reads.length >= 3 ? median(l.reads) : 0; }
  private late() { let n = 0; for (const g of this.gaps) if (g > 25) n++; return n >= 3; }

  /**
   * The size to draw at, as a fraction of w × h.
   * @param id       this layer (unique in the window)
   * @param key      what it is showing: looks with the same key cost the same
   * @param canBand  the renderer can spread one picture over several frames
   */
  scale(id: string, key: string, w: number, h: number, now: number, canBand = false): number {
    if (!this.enabled) return 1;
    const gap = now - this.frameAt;
    if (gap > 4) { if (now - this.changed < DRAIN_MS) this.gaps = []; else if (gap < 250) { this.gaps.push(gap); if (this.gaps.length > 30) this.gaps.shift(); } else this.gaps = []; this.frameAt = now; }
    let l = this.looks.get(id);
    if (!l || l.key !== key) {
      const full = this.costs()[key] || 0;
      l = { key, px: w * h, step: full ? -1 : FIRST_STEP, bands: 1, canBand, seen: now, since: now, reads: [], skip: 2, full, fullStep: full ? 0 : LAST, from: null, floor: LAST, blocked: [], tries: [], samples: 0 };
      this.looks.set(id, l);
    }
    if (Math.abs(l.px / (w * h) - 1) > 0.05) { l.full *= w * h / l.px; l.px = w * h; l.reads = []; l.skip = 2; l.blocked = []; }
    l.seen = now; l.canBand = canBand;
    const live: Look[] = []; let crowd = '';
    for (const [k, o] of this.looks) { if (now - o.seen > 10000) this.looks.delete(k); else if (now - o.seen < IDLE_MS) { live.push(o); crowd += k + o.key + '|'; } }
    // Layers came or went: sizes that failed in the old company may hold in the new one.
    if (crowd !== this.crowd) { this.crowd = crowd; for (const o of live) { o.blocked = []; o.tries = []; o.floor = LAST; } this.trial = null; this.changed = now; this.ceiling = Infinity; this.held = this.cut = this.notOurs = 0; this.recall(live); }
    const share = caps(live.map(o => o.full || this.budget), this.budget)[live.indexOf(l)];
    if (l.step < 0) l.step = stepFor(l.full, share * 1.02);
    const late = this.late(); if (!late) this.lateSince = 0; else if (!this.lateSince) this.lateSince = now;
    const t = this.trial;
    if (t && t.l === l) {
      if (late) { this.ceiling = Math.min(this.ceiling, t.sum * 0.95); this.block(l, l.step, t.from, now); this.to(l, t.from, now); return PACE_STEPS[l.step]; }   // did not hold
      if (now - t.at > 700) this.trial = null;                                                             // it held
    } else if (t && now - t.l.seen > IDLE_MS) this.trial = null;

    const ms = this.cur(l); if (!ms) return PACE_STEPS[l.step];
    const cost = (o: Look) => (this.cur(o) || o.full * area(Math.max(0, o.step))) / o.bands, sum = live.reduce((a, o) => a + cost(o), 0);
    if (l.from) {
      // Did the last shrink help? If frames are still late and it costs the same, geometry or simulation is the weight: give the pixels back.
      if (late && ms > l.from.ms * 0.85) { l.floor = l.from.step; this.to(l, l.floor, now); return PACE_STEPS[l.step]; }
      if (now - l.since > 800) l.from = null;
    }
    // Late for a second although every timing looks fine: the timings are wrong, so the heaviest look gives way.
    const stuck = late && !this.trial && now - this.lateSince > 1000 && now - this.changed > 1000 && sum > this.budget * 0.4 && live.every(o => cost(o) <= cost(l!));
    if (stuck) this.ceiling = Math.min(this.ceiling, sum * 0.95);
    if (late) this.held = 0; else if (!this.held) this.held = now;
    else if (this.held > 0 && now - this.changed > 4000 && now - this.held > 4000) { this.held = -1; this.keep(live); }
    const over = ms / l.bands > share * 1.15 && (late || sum > HARD_MS);
    // Frames still late although the last cut took and little is being drawn: something else has the GPU or the page.
    // Giving up more detail would not bring them back, so hold still for a while.
    if (!late && now - this.changed > 2000) { this.cut = 0; this.patience = 4000; }
    if (late && this.cut && now - this.cut > DRAIN_MS + 300 && sum < this.budget * 0.6) { this.notOurs = now + this.patience; this.patience = Math.min(60000, this.patience * 2); this.cut = 0; }
    if (now < this.notOurs && sum < this.budget) return PACE_STEPS[l.step];
    // One change at a time, so its effect can be seen; only a stall is worth cutting everything at once.
    const calm = now - this.changed > DRAIN_MS + 250 || ms / l.bands > HARD_MS * 3;
    if ((over || stuck) && !calm) return PACE_STEPS[l.step];
    if ((over || stuck) && l.step < Math.min(LAST, l.floor)) {
      const was = l.step, s = Math.min(l.floor, Math.max(was + 1, over ? stepFor(ms, share, was) : 0));
      this.ceiling = Math.min(this.ceiling, sum * 0.95);
      this.block(l, was, s, now); this.to(l, s, now); this.cut = now; l.from = { step: was, ms };
    } else if (l.step === LAST && l.canBand && (over || l.bands > 1)) {
      // Still too heavy at the smallest size: spread the picture over a few frames.
      const need = Math.max(ms / share, stuck ? l.bands + 1 : 0);
      if (need > l.bands * 1.1 || (need < l.bands - 1.25 && !late && now - l.since > 3000 && !stuck)) { const b = Math.max(1, Math.min(MAX_BANDS, Math.ceil(need))); if (b !== l.bands) { l.bands = b; l.reads = []; l.skip = 2; l.since = this.changed = now; this.gaps = []; this.lateSince = 0; } }
    } else if (l.step > 0 && l.bands === 1 && !late && !this.trial && now - l.since > 500 && now - this.changed > 150) {
      let s = stepFor(ms / area(l.step), share * 0.7); if (s >= l.step) s = l.step - 1;                      // plenty of room: go straight there
      while (s < l.step && l.blocked[s] > now) s++;
      const next = ms * area(s) / area(l.step);
      if (s < l.step && next <= share * 1.6 && sum - ms + next < Math.min(this.budget * 1.2, this.ceiling)) { const from = l.step; this.to(l, s, now); this.trial = { l, from, at: now, sum: sum - ms + next }; }
    }
    return PACE_STEPS[l.step];
  }

  /** Sizes that held for this exact set of looks, so the same stack starts settled next time. */
  private stackKey(live: Look[]) { return live.map(o => o.key + '@' + Math.round(o.px / 1e5)).sort().join('+'); }
  private kept() { if (!this.stacks) { try { this.stacks = JSON.parse(this.store?.getItem(STACKS) || '{}') || {}; } catch { this.stacks = {}; } } return this.stacks!; }
  private keep(live: Look[]) {
    const k = this.stackKey(live), c = this.kept(), v = [...live].sort((a, b) => a.key < b.key ? -1 : 1).flatMap(o => [o.step, o.bands]);
    delete c[k]; c[k] = v; const ks = Object.keys(c); for (let i = 0; i < ks.length - 200; i++) delete c[ks[i]];
    try { this.store?.setItem(STACKS, JSON.stringify(c)); } catch { /* storage full or off */ }
  }
  private recall(live: Look[]) {
    const v = this.kept()[this.stackKey(live)]; if (!v || v.length !== live.length * 2) return;
    [...live].sort((a, b) => a.key < b.key ? -1 : 1).forEach((o, i) => { if (o.step === v[i * 2] && o.bands === v[i * 2 + 1]) return; o.step = Math.min(LAST, Math.max(0, v[i * 2])); o.bands = o.canBand ? Math.max(1, v[i * 2 + 1]) : 1; o.reads = []; o.skip = 2; });
  }

  /** `bad` and everything above `ok` did not hold: leave them alone, longer each time. */
  private block(l: Look, bad: number, ok: number, now: number) {
    const n = l.tries[bad] = (l.tries[bad] || 0) + 1, until = now + Math.min(300, 4 * 3 ** n) * 1000;
    for (let i = 0; i <= bad && i < ok; i++) l.blocked[i] = Math.max(l.blocked[i] || 0, until);
  }
  private to(l: Look, step: number, now: number) { l.step = step; l.bands = 1; l.reads = []; l.skip = 2; l.since = now; l.from = null; this.gaps = []; this.changed = now; this.lateSince = 0; this.trial = null; }

  /** How many frames to spread this layer's picture over (1 = draw it whole). */
  bands(id: string): number { return this.enabled ? this.looks.get(id)?.bands ?? 1 : 1; }

  /** Whether this layer still needs a timing on every frame: it has just started or just changed size. */
  eager(id: string): boolean { const l = this.looks.get(id); return !!l && l.reads.length < 5; }

  /** A finished GPU timing for layer `id`, drawn at `px` pixels. A band of a picture counts as its share of the whole. */
  timed(id: string, key: string, ms: number, px: number, bands = 1) {
    const l = this.looks.get(id);
    // Readings come back a few frames late: ignore any taken before the last change of size.
    if (!l || l.key !== key || !(ms > 0) || l.step < 0 || bands !== l.bands || Math.abs(px * bands / (l.px * area(l.step)) - 1) > 0.05) return;
    if (l.skip > 0 && ms < 40) { l.skip--; return; }                   // a very slow one is acted on straight away
    l.reads.push(ms * bands); if (l.reads.length > 9) l.reads.shift();
    const m = this.cur(l); if (!m) return;
    const full = m / area(l.step);
    // A larger size is the better witness; a smaller one may only lower the estimate.
    if (!l.full || l.step <= l.fullStep) { l.full = full; l.fullStep = l.step; } else l.full = Math.min(l.full, full);
    if (++l.samples % 60 === 20) this.remember(key, l.full);
  }

  private remember(key: string, full: number) {
    const c = this.costs(); delete c[key]; c[key] = +full.toFixed(2);
    const keys = Object.keys(c); for (let i = 0; i < keys.length - STORE_MAX; i++) delete c[keys[i]];
    if (this.saving) return;
    this.saving = true;
    setTimeout(() => { this.saving = false; try { this.store?.setItem(STORE, JSON.stringify(c)); } catch { /* storage full or off */ } }, 1500);
  }

  forget(id: string) { this.looks.delete(id); }
  /** Layers drawn within the last `ms`. */
  stats(ms = 1e9) {
    const r = (v: number) => +v.toFixed(2);
    return [...this.looks].filter(([, l]) => this.frameAt - l.seen < ms).map(([id, l]) => ({ id, key: l.key, scale: PACE_STEPS[Math.max(0, l.step)], bands: l.bands, fullMs: r(l.full), ms: r(this.cur(l) / l.bands) }));
  }
}

function safeStorage() { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } }

/** One per window. */
export const vizPace = new VizPace();

/** Short, stable key for a shader's source. */
const keys = new Map<string, string>();
export function sourceKey(src: string): string {
  let k = keys.get(src);
  if (!k) { let h = 5381; for (let i = 0; i < src.length; i++) h = ((h * 33) ^ src.charCodeAt(i)) >>> 0; k = 's' + h.toString(36); keys.set(src, k); }
  return k;
}
