// playkit/tabletop/ballSound.ts
//
// Hard balls on a cloth-covered slate: the click of ball on ball, rubber, the pocket, the tip of the cue, and the rolling
// underneath. Built from the physics of each contact rather than from files, several takes of each so no two are the same.
// How hard the contact was sets both the loudness and the brightness, as it does in a room.

export type BallHit = 'ball' | 'cushion' | 'pocket' | 'cue' | 'cloth' | 'off';
const RATE = 48000, TAKES = 5;
type Mode = [hz: number, level: number, decay: number];
interface Voice { seconds: number; modes: Mode[]; noise: number; noiseDecay: number; noiseCut: number; attack: number }
const VOICES: Record<BallHit, Voice> = {
  // resin balls ring far above hearing; what we hear is the short crack of air and the table answering
  ball: { seconds: 0.11, modes: [[1870, 0.5, 0.0055], [2960, 0.75, 0.0042], [4730, 0.55, 0.0028], [7350, 0.3, 0.0016], [410, 0.16, 0.012]], noise: 0.5, noiseDecay: 0.0011, noiseCut: 0.75, attack: 0.00012 },
  cushion: { seconds: 0.26, modes: [[92, 1, 0.045], [158, 0.6, 0.032], [287, 0.24, 0.02], [610, 0.08, 0.01]], noise: 0.22, noiseDecay: 0.014, noiseCut: 0.07, attack: 0.0016 },
  pocket: { seconds: 0.5, modes: [[118, 1, 0.055], [196, 0.55, 0.04], [340, 0.3, 0.026], [880, 0.12, 0.011]], noise: 0.4, noiseDecay: 0.03, noiseCut: 0.11, attack: 0.0012 },
  cue: { seconds: 0.16, modes: [[640, 0.5, 0.009], [1180, 0.5, 0.0065], [2240, 0.28, 0.004], [205, 0.45, 0.02]], noise: 0.4, noiseDecay: 0.0022, noiseCut: 0.42, attack: 0.0004 },
  cloth: { seconds: 0.2, modes: [[138, 1, 0.03], [240, 0.4, 0.02]], noise: 0.2, noiseDecay: 0.008, noiseCut: 0.12, attack: 0.001 },
  off: { seconds: 0.6, modes: [[96, 1, 0.07], [171, 0.7, 0.05], [420, 0.3, 0.02], [1500, 0.2, 0.006]], noise: 0.3, noiseDecay: 0.02, noiseCut: 0.2, attack: 0.001 },
};

function take(v: Voice, tail = 0): Float32Array<ArrayBuffer> {
  const n = Math.floor(v.seconds * RATE), d = new Float32Array(n), modes = v.modes.map(([f, a, k]) => ({ w: (2 * Math.PI * f * (1 + (Math.random() - 0.5) * 0.05)) / RATE, a: a * (0.8 + Math.random() * 0.4), k: k * (0.85 + Math.random() * 0.3), p: Math.random() * 0.6 })); let low = 0, peak = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE; let s = 0; for (const m of modes) s += m.a * Math.sin(m.w * i + m.p) * Math.exp(-t / m.k);
    low += (Math.random() * 2 - 1 - low) * v.noiseCut; s += low * v.noise * Math.exp(-t / v.noiseDecay);
    if (tail && t > 0.05) s += tail * low * Math.exp(-(t - 0.05) / 0.12) * (0.6 + 0.4 * Math.sin(t * 190)); // rolling down the leather
    d[i] = s * Math.min(1, t / v.attack) * Math.min(1, (n - i) / 400); peak = Math.max(peak, Math.abs(d[i]));
  }
  for (let i = 0; i < n; i++) d[i] /= peak || 1; return d;
}

export class BallSound {
  private ctx: AudioContext | null = null; private out!: GainNode; private bank = new Map<BallHit, AudioBuffer[]>(); private last = new Map<BallHit, number>();
  private roll!: GainNode; private rollTone!: BiquadFilterNode; private live = new Set<AudioBufferSourceNode>(); private quiet = false;
  /** Call from a tap or key: browsers keep sound locked until then. */
  wake(): void {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    if (typeof AudioContext === 'undefined') return;
    const c = this.ctx = new AudioContext({ latencyHint: 'interactive' }); this.out = c.createGain(); this.out.gain.value = this.quiet ? 0 : 0.9;
    const lid = c.createDynamicsCompressor(); lid.threshold.value = -9; lid.ratio.value = 6; lid.attack.value = 0.001; lid.release.value = 0.09; this.out.connect(lid).connect(c.destination);
    // a furnished room: short, warm
    const ir = c.createBuffer(2, c.sampleRate * 0.55, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let low = 0; for (let i = 0; i < d.length; i++) { const t = i / c.sampleRate; low += (Math.random() * 2 - 1 - low) * (0.5 * Math.exp(-t * 5) + 0.05); d[i] = low * Math.exp(-t / 0.13) * Math.min(1, t / 0.004); } }
    const verb = c.createConvolver(), wet = c.createGain(); verb.buffer = ir; wet.gain.value = 0.3; this.out.connect(verb).connect(wet).connect(lid);
    for (const k of Object.keys(VOICES) as BallHit[]) this.bank.set(k, Array.from({ length: TAKES }, () => { const d = take(VOICES[k], k === 'pocket' ? 0.5 : 0), b = c.createBuffer(1, d.length, RATE); b.copyToChannel(d, 0); return b; }));
    // rolling: soft low noise that follows the balls
    const noise = c.createBuffer(1, RATE * 2, RATE), d = noise.getChannelData(0); let low = 0; for (let i = 0; i < d.length; i++) { low += (Math.random() * 2 - 1 - low) * 0.06; d[i] = low * 3; } for (let i = 0; i < 2000; i++) d[i] = d[i] * (i / 2000) + d[d.length - 2000 + i] * (1 - i / 2000);
    const src = c.createBufferSource(); src.buffer = noise; src.loop = true; src.loopEnd = (d.length - 2000) / RATE; this.rollTone = c.createBiquadFilter(); this.rollTone.type = 'lowpass'; this.rollTone.frequency.value = 300; this.roll = c.createGain(); this.roll.gain.value = 0; src.connect(this.rollTone).connect(this.roll).connect(this.out); src.start();
  }
  get now(): number { return this.ctx?.currentTime ?? 0; }
  get ready(): boolean { return this.ctx?.state === 'running'; }
  mute(on: boolean): void { this.quiet = on; if (this.ctx) this.out.gain.setTargetAtTime(on ? 0 : 0.9, this.ctx.currentTime, 0.02); }

  /** `speed` in m/s; `at` on the audio clock; `pan` −1 to 1; `near` 0 (across the room) to 1. */
  hit(kind: BallHit, speed: number, at = this.now, pan = 0, near = 1): void {
    const c = this.ctx; if (!c || c.state !== 'running' || speed < 0.012) return;
    const before = this.last.get(kind) ?? -1; if (Math.abs(at - before) < 0.0025) return; this.last.set(kind, at);
    const full = kind === 'ball' ? 4.5 : kind === 'cue' ? 6 : kind === 'cushion' ? 5 : 3, x = Math.min(1, speed / full), loud = Math.pow(x, 0.72) * (kind === 'ball' ? 0.85 : kind === 'cue' ? 0.7 : 0.75), list = this.bank.get(kind)!;
    const src = c.createBufferSource(); src.buffer = list[Math.floor(Math.random() * list.length)]; src.playbackRate.value = (0.94 + 0.1 * x) * (0.985 + Math.random() * 0.03);
    const tone = c.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = (kind === 'ball' ? 2600 : 900) + (kind === 'ball' ? 13000 : 7000) * Math.sqrt(x); const g = c.createGain(); g.gain.value = loud * (0.55 + 0.45 * near); const p = c.createStereoPanner(); p.pan.value = Math.max(-0.8, Math.min(0.8, pan));
    src.connect(tone).connect(g).connect(p).connect(this.out); src.start(Math.max(at, c.currentTime)); this.live.add(src); src.onended = () => { this.live.delete(src); p.disconnect(); };
  }
  /** Total speed of the balls on the cloth, every frame. */
  rolling(total: number): void { if (!this.ctx) return; const x = Math.min(1, total / 7); this.roll.gain.setTargetAtTime(Math.sqrt(x) * 0.16 * Math.min(1, total * 8), this.ctx.currentTime, 0.04); this.rollTone.frequency.setTargetAtTime(170 + 620 * x, this.ctx.currentTime, 0.05); }
  hush(): void { for (const s of this.live) { try { s.stop(); } catch { /* not started yet */ } } this.live.clear(); this.last.clear(); if (this.ctx) this.rolling(0); }
}
