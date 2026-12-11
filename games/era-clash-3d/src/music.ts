// Adaptive score for the campaign (docs/era-clash-3d-score.md, docs/era-clash-3d-live-score-plan.md). The cues share
// a tempo and key family, so the director can cross-fade between them in step: exploring ↔ fighting ↔ a boss, the
// shrine's stillness, and a quiet bed under the story narration. Cues come from
// public/games/era-clash/audio/manifest.json; one that isn't built yet falls back to the chapter's single cue (3d-ch1),
// so the game never goes silent.
//
// The fixed score and the live arrangement are mixed, not either/or. A cue with `layers` + `sections` in the manifest
// also has its bed / lead / drive / drums stems, cut on the same timeline as its fixed file, plus a phrase map with
// each 4-bar section's energy. While the fight's tension sits near the state's own level, the fixed file plays (the
// score as written). When it moves away (a crowd closes in, the hero is nearly down, a long calm on the road) the
// director fades from the fixed file to the layers and rebalances them: drums and drive come up or drop back, the lead
// stays. At each phrase end it may also jump to the section whose energy fits the moment (the ma breakdown in a lull,
// the tutti when the fight swells); every source jumps together, so the layers and the fixed file stay locked.
export type MusicState = 'explore' | 'combat' | 'boss' | 'shrine' | 'narration';
export const CUE: Record<MusicState, string> = { explore: '3d-explore', combat: '3d-combat', boss: '3d-boss', shrine: '3d-shrine', narration: '3d-narration' };
const FALLBACK = '3d-ch1';
const LEVEL: Record<MusicState, number> = { explore: 0.42, combat: 0.5, boss: 0.55, shrine: 0.4, narration: 0.3 };
/** Tension at which each state plays its fixed score unchanged (0 calm … 1 desperate). */
export const NEUTRAL: Record<MusicState, number> = { explore: 0.3, combat: 0.6, boss: 0.8, shrine: 0.2, narration: 0.2 };
/** How far from neutral before the layers take over from the fixed file. */
export const DEAD_ZONE = 0.12;
const LAYERS = ['bed', 'lead', 'drive', 'drums'] as const;
type Layer = typeof LAYERS[number];

interface Section { name: string; t0: number; t1: number; energy: number }
interface Entry { file: string; loopStart: number; loopEnd: number; bpm?: number; layers?: Partial<Record<Layer, string>>; sections?: Section[] }
/** One cue playing: the fixed file and (once loaded) its layers, each source under a persistent gain node, so a phrase
 *  jump only swaps the sources. Position in the file is offset0 + (t − t0), wrapped into the loop. */
interface Playing {
  cue: string; state: MusicState; g: GainNode; bpm: number; loopStart: number; loopEnd: number; loopLen: number;
  t0: number; offset0: number;
  /** the mapping before the last scheduled jump, used until the jump's downbeat */
  prev: { t0: number; offset0: number } | null;
  fixed: { g: GainNode; src: AudioBufferSourceNode | null; buf: AudioBuffer };
  layers: Partial<Record<Layer, { g: GainNode; src: AudioBufferSourceNode | null; buf: AudioBuffer }>>;
  sections: Section[]; jumpAt: number; mixW: number; lastJumpSec: number; asked: Set<Layer>;
}

export class MusicDirector {
  private man: Record<string, Entry> = {};
  private bufs = new Map<string, Promise<AudioBuffer | null>>();
  private playing: Playing[] = [];
  private out: GainNode;
  private duckG: GainNode;
  state: MusicState | null = null;
  private wantT = 0;
  private pending: MusicState | null = null;
  /** Live tension 0–1 (set from the game by tension()); smoothed. */
  intensity = 0.3;
  private targetI = 0.3;
  private calmT = 0;
  private rng = 0x9e3779b9 ^ ((Math.random() * 0xffffffff) >>> 0);
  ready: Promise<void>;

  constructor(private actx: AudioContext, dest: AudioNode) {
    this.duckG = actx.createGain(); this.duckG.connect(dest);
    this.out = actx.createGain(); this.out.connect(this.duckG);
    this.ready = fetch('/games/era-clash/audio/manifest.json').then((r) => r.json()).then((m: { music?: Record<string, Entry> }) => { this.man = m.music ?? {}; }).catch(() => {});
  }
  private cueFor(s: MusicState) { return this.man[CUE[s]] ? CUE[s] : FALLBACK; }
  private loadFile(file: string) {
    let p = this.bufs.get(file);
    if (!p) {
      p = fetch('/games/era-clash/audio/' + file).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); }).then((b) => this.actx.decodeAudioData(b)).catch(() => null);
      this.bufs.set(file, p);
    }
    return p;
  }
  private load(cue: string) { const e = this.man[cue]; return e ? this.loadFile(e.file) : Promise.resolve(null); }
  /** Fetch the cues (and their layers) ahead, after the first one is playing. */
  async warm() {
    await this.ready;
    for (const s of Object.keys(CUE) as MusicState[]) {
      const e = this.man[this.cueFor(s)];
      if (!e) continue;
      await this.loadFile(e.file);
      for (const f of Object.values(e.layers ?? {})) if (f) void this.loadFile(f);
    }
  }
  /** Duck under the voice (k 0…1 of the full duck). */
  duck(on: boolean) { const t = this.actx.currentTime; this.duckG.gain.cancelScheduledValues(t); this.duckG.gain.setTargetAtTime(on ? 0.38 : 1, t, on ? 0.12 : 0.6); }

  /**
   * The fight's tension, every frame: how many foes are on the hero, and the hero's health (0–1). It moves the live
   * layers and the phrase choice; near each state's neutral tension the fixed score plays as written.
   */
  tension(engaged: number, hpFrac: number, dt = 1 / 60) {
    const s = this.state ?? 'explore';
    let t = NEUTRAL[s];
    if (s === 'combat' || s === 'boss') {
      t = NEUTRAL[s] + 0.1 * (Math.min(engaged, 6) - 2) + (hpFrac < 0.3 ? 0.2 : hpFrac < 0.5 ? 0.08 : 0);
      this.calmT = 0;
    } else if (s === 'explore') {
      // a long calm on the road settles the score: the drums and the shamisen drop back, the clearing can come round
      this.calmT = engaged > 0 ? 0 : this.calmT + dt;
      t = this.calmT > 40 ? 0.1 : this.calmT > 20 ? 0.18 : NEUTRAL.explore;
      if (hpFrac < 0.3) t += 0.15;
    }
    this.targetI = Math.max(0, Math.min(1, t));
  }

  /** Ask for a state. Combat comes in at once; leaving it waits a few seconds so a lull doesn't flap the score. */
  want(s: MusicState, dt: number) {
    this.tick(dt);
    if (s === this.state) { this.pending = null; return; }
    const calm = (s === 'explore') && (this.state === 'combat' || this.state === 'boss');
    if (this.pending !== s) { this.pending = s; this.wantT = 0; }
    this.wantT += dt;
    if (calm && this.wantT < 5) return;
    this.pending = null;
    void this.go(s);
  }

  /** Position in the cue's file at audio time t (wrapped into the loop). */
  private pos(p: Playing, t: number) {
    const m = p.prev && t < p.t0 ? p.prev : p;
    const x = m.offset0 + (t - m.t0);
    return x < p.loopEnd ? x : p.loopStart + ((x - p.loopStart) % p.loopLen);
  }
  private source(p: Playing, buf: AudioBuffer, dest: GainNode, at: number, offset: number) {
    const src = this.actx.createBufferSource(); src.buffer = buf; src.loop = true;
    src.loopStart = p.loopStart; src.loopEnd = Math.min(p.loopEnd, buf.duration);
    src.connect(dest); src.start(at, Math.min(offset, buf.duration - 0.01));
    return src;
  }
  private stopSrc(src: AudioBufferSourceNode | null, at: number) { if (src) { try { src.stop(at); } catch { /* already stopped */ } } }

  /** Per frame: smooth the tension, set the layer balance, and plan the next phrase. */
  private tick(dt: number) {
    this.intensity += (this.targetI - this.intensity) * Math.min(1, dt * 0.8);
    const p = this.playing[this.playing.length - 1];
    if (!p) return;
    this.attachLayers(p);
    const ready = LAYERS.every((l) => !this.man[p.cue]?.layers?.[l] || p.layers[l]) && Object.keys(p.layers).length > 0;
    const t = this.actx.currentTime;
    if (ready) {
      // mix: inside the dead zone the fixed score; outside it the layers, rebalanced by how far and which way
      const d = this.intensity - NEUTRAL[p.state];
      const w = Math.abs(d) > DEAD_ZONE ? 1 : 0;
      if (w !== p.mixW) {
        p.mixW = w;
        p.fixed.g.gain.setTargetAtTime(1 - w, t, 0.6);
      }
      const k = (lo: number, hi: number, slope: number) => w * Math.max(lo, Math.min(hi, 1 + slope * d));
      const gains: Record<Layer, number> = { bed: w, lead: k(0.7, 1.15, 0.5), drive: k(0.15, 1.35, 2.2), drums: k(0.2, 1.3, 1.8) };
      for (const l of LAYERS) p.layers[l]?.g.gain.setTargetAtTime(gains[l], t, 0.5);
    }
    // phrase choice: in the last 1.5 s of a section (wide enough for a slow frame), decide where the next phrase
    // comes from; the jump itself is scheduled on the downbeat
    if (!p.sections.length || t < p.jumpAt) return;
    const x = this.pos(p, t);
    const i = p.sections.findIndex((s) => x >= s.t0 && x < s.t1);
    if (i < 0) return;
    const cur = p.sections[i], left = cur.t1 - x;
    if (left > 1.5 || left < 0.06) return;
    const end = t + left;
    p.jumpAt = end + 0.1;
    const next = (i + 1) % p.sections.length;
    if (!ready || p.lastJumpSec === i) { p.lastJumpSec = -1; return; }
    const want = Math.max(0, Math.min(1, this.intensity + (p.state === 'explore' ? 0.1 : 0)));
    const off = (s: Section) => Math.abs(s.energy - want);
    if (off(p.sections[next]) < 0.4) return;
    const better = p.sections.map((s, j) => ({ j, o: off(s) })).filter((c) => c.j !== i && c.j !== next && c.o < off(p.sections[next]) - 0.25).sort((a, b) => a.o - b.o).slice(0, 2);
    if (!better.length) return;
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0;
    const pick = better[better.length > 1 && this.rng / 0xffffffff < 0.35 ? 1 : 0].j;
    this.jump(p, end, p.sections[pick].t0);
    p.lastJumpSec = pick;
  }

  /** Move every source of the cue to `offset` at audio time `at` (a phrase boundary): new sources start, the old stop. */
  private jump(p: Playing, at: number, offset: number) {
    const xf = 0.012;
    const swap = (slot: { g: GainNode; src: AudioBufferSourceNode | null; buf: AudioBuffer }) => {
      const old = slot.src;
      // a short fade on a per-source gain so the cut is click-free
      const og = old ? (old as AudioBufferSourceNode & { _g?: GainNode })._g : undefined;
      if (og) { og.gain.setValueAtTime(1, at - xf); og.gain.linearRampToValueAtTime(0, at); }
      this.stopSrc(old, at + 0.02);
      const g = this.actx.createGain(); g.gain.value = 0; g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(1, at + xf); g.connect(slot.g);
      const src = this.source(p, slot.buf, g, at, offset) as AudioBufferSourceNode & { _g?: GainNode };
      src._g = g; slot.src = src;
    };
    swap(p.fixed);
    for (const l of LAYERS) { const s = p.layers[l]; if (s) swap(s); }
    p.prev = { t0: p.t0, offset0: p.offset0 };
    p.t0 = at; p.offset0 = offset;
  }

  /** Start a cue's layer sources once their buffers have arrived, in step with the fixed file. */
  private attachLayers(p: Playing) {
    const e = this.man[p.cue];
    if (!e?.layers) return;
    for (const l of LAYERS) {
      const f = e.layers[l];
      if (!f || p.asked.has(l)) continue;
      p.asked.add(l);
      void this.loadFile(f).then((buf) => {
        if (!buf || p.layers[l] || !this.playing.includes(p)) return;
        const g = this.actx.createGain(); g.gain.value = 0; g.connect(p.g);
        // a jump already scheduled: start on its downbeat, so this layer lands where the others go
        const now = this.actx.currentTime + 0.08, at = p.prev && now < p.t0 ? p.t0 : now;
        const sg = this.actx.createGain(); sg.connect(g);
        const src = this.source(p, buf, sg, at, this.pos(p, at)) as AudioBufferSourceNode & { _g?: GainNode };
        src._g = sg;
        p.layers[l] = { g, src, buf };
      });
    }
  }

  private seq = 0;
  async go(s: MusicState, fade = 2.4) {
    // state is claimed at once so per-frame want() calls don't stack copies of a cue while it loads
    this.state = s;
    this.targetI = NEUTRAL[s];
    const my = ++this.seq;
    await this.ready;
    if (my !== this.seq) return;
    const cue = this.cueFor(s);
    const buf = await this.load(cue); if (!buf || my !== this.seq) return;
    const top = this.playing[this.playing.length - 1];
    const t = this.actx.currentTime;
    if (top && top.cue === cue) { top.state = s; top.g.gain.cancelScheduledValues(t); top.g.gain.setTargetAtTime(LEVEL[s], t, 0.5); return; }
    const e = this.man[cue];
    const loopEnd = Math.min(e.loopEnd || buf.duration, buf.duration);
    // in step: start the new cue at the same place in the bar as the one playing (shared tempo family)
    let offset = 0;
    const bpm = e.bpm ?? 0;
    // equal tempos, or one a whole multiple of the other (explore 72 ↔ combat 144): align on the slower bar
    const lo = Math.min(bpm, top?.bpm ?? 0), hi = Math.max(bpm, top?.bpm ?? 0), ratio = lo ? hi / lo : 0;
    if (top && lo && Math.abs(ratio - Math.round(ratio)) < 0.01) {
      const bar = (60 / lo) * 4;
      offset = e.loopStart + (this.pos(top, t) % bar);
    }
    const g = this.actx.createGain(); g.gain.value = 0.0001; g.connect(this.out);
    const fg = this.actx.createGain(); fg.gain.value = 1; fg.connect(g);
    const me: Playing = {
      cue, state: s, g, bpm, loopStart: e.loopStart, loopEnd, loopLen: (loopEnd - e.loopStart) || buf.duration,
      t0: t, offset0: offset, prev: null, fixed: { g: fg, src: null, buf }, layers: {}, sections: e.sections ?? [], jumpAt: 0, mixW: 0, lastJumpSec: -1, asked: new Set(),
    };
    const sg = this.actx.createGain(); sg.connect(fg);
    const src = this.source(me, buf, sg, t, offset) as AudioBufferSourceNode & { _g?: GainNode };
    src._g = sg; me.fixed.src = src;
    g.gain.setTargetAtTime(LEVEL[s], t, fade / 3);
    for (const p of this.playing) {
      p.g.gain.setTargetAtTime(0.0001, t, fade / 3);
      const old = p;
      setTimeout(() => {
        for (const x of [old.fixed, ...Object.values(old.layers)]) if (x) this.stopSrc(x.src, 0);
        old.g.disconnect();
        this.playing = this.playing.filter((q) => q !== old);
      }, fade * 1000 + 600);
    }
    this.playing.push(me);
  }
  stop() { const t = this.actx.currentTime; for (const p of this.playing) p.g.gain.setTargetAtTime(0.0001, t, 0.4); this.state = null; }
}
