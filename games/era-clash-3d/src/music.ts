// Adaptive score for the campaign (docs/era-clash-3d-score.md): the cues share a tempo and key family, so the
// director can cross-fade between them in step: exploring ↔ fighting ↔ a boss, the shrine's stillness, and a
// quiet bed under the story narration. Cues come from public/games/era-clash/audio/manifest.json; one that isn't
// built yet falls back to the chapter's single cue (3d-ch1), so the game never goes silent.
export type MusicState = 'explore' | 'combat' | 'boss' | 'shrine' | 'narration';
const CUE: Record<MusicState, string> = { explore: '3d-explore', combat: '3d-combat', boss: '3d-boss', shrine: '3d-shrine', narration: '3d-narration' };
const FALLBACK = '3d-ch1';
const LEVEL: Record<MusicState, number> = { explore: 0.42, combat: 0.5, boss: 0.55, shrine: 0.4, narration: 0.3 };

interface Entry { file: string; loopStart: number; loopEnd: number; bpm?: number }
interface Playing { cue: string; src: AudioBufferSourceNode; g: GainNode; t0: number; loopLen: number; loopStart: number; bpm: number }

export class MusicDirector {
  private man: Record<string, Entry> = {};
  private bufs = new Map<string, Promise<AudioBuffer | null>>();
  private playing: Playing[] = [];
  private out: GainNode;
  private duckG: GainNode;
  state: MusicState | null = null;
  private wantT = 0;
  private pending: MusicState | null = null;
  ready: Promise<void>;

  constructor(private actx: AudioContext, dest: AudioNode) {
    this.duckG = actx.createGain(); this.duckG.connect(dest);
    this.out = actx.createGain(); this.out.connect(this.duckG);
    this.ready = fetch('/games/era-clash/audio/manifest.json').then((r) => r.json()).then((m: { music?: Record<string, Entry> }) => { this.man = m.music ?? {}; }).catch(() => {});
  }
  private cueFor(s: MusicState) { return this.man[CUE[s]] ? CUE[s] : FALLBACK; }
  private load(cue: string) {
    let p = this.bufs.get(cue);
    if (!p) {
      const e = this.man[cue];
      p = e ? fetch('/games/era-clash/audio/' + e.file).then((r) => r.arrayBuffer()).then((b) => this.actx.decodeAudioData(b)).catch(() => null) : Promise.resolve(null);
      this.bufs.set(cue, p);
    }
    return p;
  }
  /** Fetch the cues ahead (after the first one is playing). */
  async warm() { await this.ready; for (const s of Object.keys(CUE) as MusicState[]) void this.load(this.cueFor(s)); }
  /** Duck under the voice (k 0…1 of the full duck). */
  duck(on: boolean) { const t = this.actx.currentTime; this.duckG.gain.cancelScheduledValues(t); this.duckG.gain.setTargetAtTime(on ? 0.38 : 1, t, on ? 0.12 : 0.6); }

  /** Ask for a state. Combat comes in at once; leaving it waits a few seconds so a lull doesn't flap the score. */
  want(s: MusicState, dt: number) {
    if (s === this.state) { this.pending = null; return; }
    const calm = (s === 'explore') && (this.state === 'combat' || this.state === 'boss');
    if (this.pending !== s) { this.pending = s; this.wantT = 0; }
    this.wantT += dt;
    if (calm && this.wantT < 5) return;
    this.pending = null;
    void this.go(s);
  }
  private seq = 0;
  async go(s: MusicState, fade = 2.4) {
    // state is claimed at once so per-frame want() calls don't stack copies of a cue while it loads
    this.state = s;
    const my = ++this.seq;
    await this.ready;
    if (my !== this.seq) return;
    const cue = this.cueFor(s);
    const buf = await this.load(cue); if (!buf || my !== this.seq) return;
    const top = this.playing[this.playing.length - 1];
    const t = this.actx.currentTime;
    if (top && top.cue === cue) { top.g.gain.cancelScheduledValues(t); top.g.gain.setTargetAtTime(LEVEL[s], t, 0.5); return; }
    const e = this.man[cue];
    const src = this.actx.createBufferSource(); src.buffer = buf; src.loop = true; src.loopStart = e.loopStart; src.loopEnd = e.loopEnd || buf.duration;
    const g = this.actx.createGain(); g.gain.value = 0.0001; src.connect(g); g.connect(this.out);
    // in step: start the new cue at the same place in the bar as the one playing (shared tempo family)
    let offset = 0;
    const bpm = e.bpm ?? 0;
    // equal tempos, or one a whole multiple of the other (explore 72 ↔ combat 144): align on the slower bar
    const lo = Math.min(bpm, top?.bpm ?? 0), hi = Math.max(bpm, top?.bpm ?? 0), ratio = lo ? hi / lo : 0;
    if (top && lo && Math.abs(ratio - Math.round(ratio)) < 0.01) {
      const bar = (60 / lo) * 4, pos = ((t - top.t0) % top.loopLen) + top.loopStart;
      offset = e.loopStart + (pos % bar);
    }
    src.start(t, offset);
    g.gain.setTargetAtTime(LEVEL[s], t, fade / 3);
    const me: Playing = { cue, src, g, t0: t - offset, loopLen: (src.loopEnd - src.loopStart) || buf.duration, loopStart: src.loopStart, bpm };
    for (const p of this.playing) { p.g.gain.setTargetAtTime(0.0001, t, fade / 3); const old = p; setTimeout(() => { try { old.src.stop(); } catch { /* */ } this.playing = this.playing.filter((x) => x !== old); }, fade * 1000 + 600); }
    this.playing.push(me);
  }
  stop() { const t = this.actx.currentTime; for (const p of this.playing) p.g.gain.setTargetAtTime(0.0001, t, 0.4); this.state = null; }
}
