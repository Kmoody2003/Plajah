import { VILLAGE } from './land';
// The music, all of it played by Plajah's modelled instruments and recorded (scripts/games/buildPalmaresDrums.ts). The drums
// lead; a flute, a thumb piano, a marimba, a gourd bow and a quiet cello keep them company on a layer of their own. Songs
// follow the story: the hunt on the hills, water at the river, the circle and the feast at home, hands and a lullaby at
// night. After the raid the drums and horns drive him along the trail, and inside the fence one drum is left.
type Song = 'day' | 'hunt' | 'river' | 'feast' | 'night' | 'sleep' | 'raid';
interface Cue { set: string; loop: number; pulse: number }
interface Layer { g: GainNode; src: AudioBufferSourceNode }
export interface MusicState { x: number; z: number; night: boolean; raid: boolean; speed: number }
const DIR = '/games/era-clash/3d/assets/music/palmares/', IN = 0.12; // a loop may be taken from anywhere past the decoder's delay
const LAYERS: Record<Song, string[]> = { day: ['path', 'circle', 'lead'], hunt: ['hunt-drums', 'hunt-tune'], river: ['river-drums', 'river-tune'], feast: ['feast-drums', 'feast-tune'], night: ['night'], sleep: ['sleep-drums', 'sleep-tune'], raid: ['drive', 'horns', 'toll', 'lament'] };
const LOUD = 1.4, TURNS = 2; // times round before another song takes over
const QUIET: Partial<Record<Song, number>> = { hunt: 0.55, sleep: 0.62, river: 0.8 };
const ease = (v: number) => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };
/** What belongs to a place, the first one first. */
const program = (s: MusicState, r: number): Song[] => s.raid ? ['raid'] : s.night ? (r < 1.5 ? ['sleep', 'night'] : ['night', 'sleep']) : r < 1.6 ? ['day', 'feast'] : s.z < 205 ? ['hunt', 'day'] : s.z < 335 ? ['river', 'day'] : ['day', 'river'];
export class Drums {
  readonly out: GainNode; private cues: Promise<Record<string, Cue>>; private bufs = new Map<string, Promise<AudioBuffer>>(); private layers: Record<string, Layer> = {}; private turn = 0; private t0 = 0; private pulse = 0.2; private ends = Infinity; private walk = 0; private still = 0; private astray = 0; private busy = false; private on = true;
  song: Song | null = null; readonly level: Record<string, number> = {};
  constructor(private c: AudioContext, dest: AudioNode) { this.out = c.createGain(); this.out.gain.value = LOUD; this.out.connect(dest); this.cues = fetch(`${DIR}cues.json`).then((r) => r.json()); }
  private buf(n: string) { let b = this.bufs.get(n); if (!b) { b = fetch(`${DIR}${n}.mp3`).then((r) => { if (!r.ok) throw new Error(`${n}.mp3 ${r.status}`); return r.arrayBuffer(); }).then((a) => this.c.decodeAudioData(a)); b.catch(() => this.bufs.delete(n)); this.bufs.set(n, b); } return b; }
  enable(on: boolean) { this.on = on; this.out.gain.setTargetAtTime(on ? LOUD : 0, this.c.currentTime, 0.25); }
  /** One of the short calls; `beat` waits for the next beat of whatever is playing. */
  private async call(n: string, gain: number, beat: boolean) { const b = await this.buf(n), s = this.c.createBufferSource(), g = this.c.createGain(), now = this.c.currentTime, p = this.pulse * 3; s.buffer = b; g.gain.value = gain; s.connect(g).connect(this.out); s.start(beat ? this.t0 + Math.ceil((now + 0.05 - this.t0) / p) * p : now); }
  /** A place reached for the first time. */
  arrive() { if (this.song === 'day' && this.on) void this.call('arrive', 0.45, true).catch(() => {}); }
  /** Go to another song: at the next bar line, after `rest` seconds of quiet, or at once when the raid breaks in. */
  private async change(to: Song, rest = 0) {
    const turn = ++this.turn, from = this.song, asked = this.c.currentTime, alarm = to === 'raid' && !!from; this.song = to; this.busy = true; this.astray = 0; this.walk = 0;
    const leave = (at: number, t: number) => { for (const l of Object.values(this.layers)) { l.g.gain.cancelScheduledValues(at); l.g.gain.setTargetAtTime(0, at, t); l.src.stop(at + t * 7); } this.layers = {}; };
    if (alarm) { leave(asked, 0.3); void this.call('alarm', 0.9, false).catch(() => {}); }
    try {
      const names = LAYERS[to], [cues, ...bufs] = await Promise.all([this.cues, ...names.map((n) => this.buf(n))] as [Promise<Record<string, Cue>>, ...Promise<AudioBuffer>[]]); if (turn !== this.turn) return;
      // the alarm is two bars and a last stroke, and the drums come in on the bar after it; otherwise wait for the bar line
      const now = this.c.currentTime + 0.1, bar = this.pulse * 12, line = from && !alarm ? this.t0 + Math.ceil((now - this.t0) / bar) * bar : now; if (!alarm) leave(line, rest ? 0.9 : 0.45);
      const at = Math.max(line + rest, alarm ? asked + 24 * 0.15 : 0); this.t0 = at; this.pulse = cues[names[0]].pulse; this.ends = at + cues[names[0]].loop * TURNS; for (const k of Object.keys(this.level)) delete this.level[k];
      names.forEach((n, i) => { const src = this.c.createBufferSource(), g = this.c.createGain(); src.buffer = bufs[i]; src.loop = true; src.loopStart = IN; src.loopEnd = IN + cues[n].loop; g.gain.value = 0; src.connect(g).connect(this.out); src.start(at, 0.25); this.layers[n] = { src, g }; });
      for (const n of [...this.bufs.keys()]) if (!names.includes(n) && n !== 'arrive' && n !== 'alarm') this.bufs.delete(n); // songs not playing give their memory back
    } catch (e) { console.warn('music', e); this.ends = this.c.currentTime + 20; } finally { if (turn === this.turn) this.busy = false; }
  }
  update(dt: number, s: MusicState) {
    const r = Math.hypot((s.x - VILLAGE.x) / VILLAGE.rx, (s.z - VILLAGE.z) / VILLAGE.rz), near = ease(1 - (r - 0.75) / 2.6), inside = r < 1.02, list = program(s, r), now = this.c.currentTime;
    // the raid and nightfall change the song at once; a new place only after he has been there a little
    if (!this.song || (this.song === 'raid') !== s.raid || (!s.raid && (this.song === 'night' || this.song === 'sleep') !== s.night)) void this.change(list[0]);
    else if (!list.includes(this.song)) { this.astray += dt; if (this.astray > 5 && !this.busy) void this.change(list[0]); }
    else { this.astray = 0; if (list.length > 1 && !this.busy && now > this.ends) void this.change(list[(list.indexOf(this.song) + 1) % list.length], r < 1.6 ? 0 : 9); } // out on the hills the birds get a turn between songs
    this.walk += dt; this.still = s.speed < 0.3 ? this.still + dt : 0; const rest = ease((this.still - 3) / 4), t: Record<string, number> = {}; // stand and look: the drums sit back a little and the tune opens up
    const drums = 1 - 0.14 * rest, tune = 0.95 + 0.4 * rest;
    if (this.song === 'day') { t.path = Math.max(0.62, near * 0.9) * drums; t.circle = near ** 1.4 * 0.95; t.lead = ease((1.35 - r) / 0.6); }
    else if (this.song === 'night') t.night = 0.4 + 0.6 * near;
    else if (this.song === 'raid') { t.drive = inside ? 0 : 0.62 + 0.2 * near + 0.18 * ease((s.speed - 2) / 3); t.horns = inside ? 0 : 0.85; t.toll = inside ? 2.6 : 0; t.lament = inside ? 1.9 * ease((this.walk - 4) / 5) : 0; }
    else if (this.song) { const k = QUIET[this.song] ?? 1; t[LAYERS[this.song][0]] = 0.95 * drums * k; t[LAYERS[this.song][1]] = tune * k; }
    if (this.song === 'raid' && !inside) this.walk = 0; // the lament waits until he has stood inside a while
    if (!this.busy) for (const [n, v] of Object.entries(t)) { this.level[n] = v; this.layers[n]?.g.gain.setTargetAtTime(v, Math.max(now, this.t0), (n === 'drive' || n === 'horns') && inside ? 0.25 : now < this.t0 + 1.5 ? 0.15 : 0.9); }
  }
}
