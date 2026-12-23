// The sound of the hills, made in the browser: the river and the falls by how near they are, wind in the palms, insects, and
// birds that call in the morning and stop when the raid comes.
import { FireAudio } from '../camps';
import { Drums } from './music';
export class HillAudio {
  readonly drums: Drums; private fire: FireAudio; private frogT = 2;
  readonly ctx: AudioContext; readonly out: GainNode; private river: GainNode; private falls: GainNode; private wind: GainNode; private bugs: GainNode; private t = 1; private stepT = 0;
  constructor() {
    const c = (this.ctx = new AudioContext()); this.out = c.createGain(); this.out.gain.value = 0.7; const lim = c.createDynamicsCompressor(); lim.threshold.value = -6; lim.ratio.value = 12; lim.knee.value = 4; lim.attack.value = 0.003; lim.release.value = 0.15; this.out.connect(lim).connect(c.destination); this.drums = new Drums(c, this.out); this.fire = new FireAudio(c, this.out);
    const len = c.sampleRate * 4, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; this.noise = buf;
    const bed = (type: BiquadFilterType, f: number, q: number) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(b); b.connect(g); g.connect(this.out); s.start(0, Math.random() * 3); return g; };
    this.river = bed('bandpass', 900, 0.5); this.falls = bed('lowpass', 620, 0.3); this.wind = bed('bandpass', 380, 0.8); this.bugs = bed('bandpass', 5200, 14);
  }
  private noise: AudioBuffer;
  resume() { void this.ctx.resume(); }
  mute(on: boolean) { this.out.gain.setTargetAtTime(on ? 0 : 0.7, this.ctx.currentTime, 0.1); }
  private chirp(pan: number) {
    const c = this.ctx, t = c.currentTime, n = 2 + Math.floor(Math.random() * 5), f = 1900 + Math.random() * 1900, p = c.createStereoPanner(); p.pan.value = pan; const g = c.createGain(); g.connect(p); p.connect(this.out); g.gain.value = 0;
    const o = c.createOscillator(); o.connect(g); const kind = Math.random(), gap = 0.09 + Math.random() * 0.13;
    for (let i = 0; i < n; i++) { const a = t + i * gap; g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(0.02 + Math.random() * 0.022, a + 0.018); g.gain.exponentialRampToValueAtTime(0.0004, a + gap * 0.8); o.frequency.setValueAtTime(f * (kind < 0.5 ? 1 : 1.3), a); o.frequency.exponentialRampToValueAtTime(f * (kind < 0.5 ? 1.35 : 0.8), a + gap * 0.7); }
    o.start(t); o.stop(t + n * gap + 0.1);
  }
  /** A small frog by the water: a few quick rasps. */
  private frog(level: number) {
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner(), n = 2 + Math.floor(Math.random() * 4), f = 480 + Math.random() * 900; o.type = 'triangle'; p.pan.value = Math.random() * 1.6 - 0.8; g.gain.value = 0; o.connect(g).connect(p).connect(this.out);
    for (let i = 0; i < n; i++) { const a = t + i * 0.17; o.frequency.setValueAtTime(f, a); o.frequency.exponentialRampToValueAtTime(f * 1.25, a + 0.07); g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(0.05 * level, a + 0.012); g.gain.exponentialRampToValueAtTime(0.0004, a + 0.1); } o.start(t); o.stop(t + n * 0.17 + 0.1);
  }
  update(dt: number, s: { x: number; z: number; fire: number; river: number; falls: number; open: number; night: boolean; raid: boolean; speed: number; surface: string }) {
    this.drums.update(dt, s); this.fire.update(dt, s.fire); this.frogT -= dt; if (this.frogT < 0) { this.frogT = 0.3 + Math.random() * 1.6; const l = 1 / (1 + Math.max(0, s.river) * 0.09); if (s.night && !s.raid && l > 0.12) this.frog(l); }
    const k = this.ctx.currentTime, set = (g: GainNode, v: number) => g.gain.setTargetAtTime(v, k, 0.4);
    set(this.river, 0.16 / (1 + Math.max(0, s.river) * 0.16)); set(this.falls, 0.75 / (1 + (s.falls / 14) ** 2)); set(this.wind, 0.035 + 0.05 * s.open * (0.7 + 0.3 * Math.sin(k * 0.4))); set(this.bugs, (s.night ? 0.11 : 0.02) * (0.8 + 0.2 * Math.sin(k * 8)));
    this.t -= dt; if (this.t < 0 && !s.raid) { this.t = s.night ? 5 + Math.random() * 8 : 0.7 + Math.random() * 3; this.chirp(Math.random() * 1.8 - 0.9); }
    if (s.speed > 0.6) { this.stepT -= dt * s.speed; if (this.stepT < 0) { this.stepT = s.speed > 3.6 ? 1.35 : 0.78; const src = this.ctx.createBufferSource(); src.buffer = this.noise; const b = this.ctx.createBiquadFilter(); b.type = 'bandpass'; b.Q.value = 0.8; b.frequency.value = { water: 1500, stone: 1900, dirt: 420, grass: 1000, leaves: 2300 }[s.surface] ?? 600; const g = this.ctx.createGain(), v = s.surface === 'water' ? 0.16 : 0.09; g.gain.setValueAtTime(v, k); g.gain.exponentialRampToValueAtTime(0.0005, k + (s.surface === 'water' ? 0.26 : 0.1)); src.connect(b); b.connect(g); g.connect(this.out); src.start(k, Math.random() * 3, 0.3); } }
  }
}
