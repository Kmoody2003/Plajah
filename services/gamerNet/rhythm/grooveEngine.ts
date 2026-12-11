// Rhythm Checkers backing groove. Drums are MEKA's own Swirly kit (CC0 recorded acoustic drums, Storage
// meka/kits/v1) when they load; until then — or offline — a synthesized kit plays the same pattern, so the
// beat never waits on the network. Bass and pad are synthesized. Timing comes from the shared playkit
// RhythmClock on the Parlor's AudioContext, and the beat the player hears (output latency included) is the
// beat moves are judged against.
import { RhythmClock } from '../../../playkit/audio/rhythmClock';
import { parlorAudio } from '../sfx/parlorSfx';
import type { GrooveQuality, GrooveTempo } from './checkersGroove';

type Drum = 'kick' | 'snare' | 'hat' | 'open';
const STEPS = 16;
// A minor: Am – F – C – G, one chord a bar.
const CHORDS: number[][] = [[220, 261.63, 329.63], [174.61, 220, 261.63], [196, 261.63, 329.63], [196, 246.94, 293.66]];
const ROOTS = [110, 87.31, 130.81, 98];

const PATTERNS: Record<GrooveTempo, { kick: number[]; snare: number[]; hat: number[]; open: number[]; bass: number[] }> = {
  chill: { kick: [0, 7, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], open: [14], bass: [0, 7, 10] },
  groove: { kick: [0, 8, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], open: [6, 14], bass: [0, 3, 6, 8, 11, 14] },
  hype: { kick: [0, 4, 8, 12], snare: [4, 12], hat: [...Array(16).keys()], open: [2, 6, 10, 14], bass: [0, 2, 4, 6, 8, 10, 12, 14] },
};

// ── MEKA Swirly kit, fetched once per session ────────────────────────────────────
const BUCKET = 'gen-lang-client-0665118474.firebasestorage.app'; // same bucket as services/melos/beats/kits/factoryKits.ts
let kitPromise: Promise<Partial<Record<Drum, AudioBuffer>>> | null = null;
function loadMekaKit(ctx: AudioContext): Promise<Partial<Record<Drum, AudioBuffer>>> {
  if (kitPromise) return kitPromise;
  kitPromise = (async () => {
    const { FACTORY_KITS, FACTORY_KIT_TOKEN } = await import('../../melos/beats/kits/factoryKitData');
    const kit = FACTORY_KITS.find(k => k.id === 'swirly');
    if (!kit) return {};
    const want: Record<Drum, string> = { kick: 'Kick', snare: 'Snare', hat: 'Closed Hat', open: 'Open Hat' };
    const out: Partial<Record<Drum, AudioBuffer>> = {};
    await Promise.all((Object.keys(want) as Drum[]).map(async d => {
      const pad = kit.pads.find(p => p?.n === want[d]);
      const layer = pad?.L[Math.max(0, pad.L.length - 2)];
      const take = layer?.[1][0];
      if (!take) return;
      const url = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(`meka/kits/v1/${take.h}.flac`)}?alt=media&token=${FACTORY_KIT_TOKEN}`;
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        out[d] = await ctx.decodeAudioData(await res.arrayBuffer());
      } catch { /* this drum stays synthesized */ }
    }));
    return out;
  })().catch(() => ({}));
  return kitPromise;
}

export class GrooveEngine {
  readonly bpm: number;
  readonly tempo: GrooveTempo;
  readonly clock: RhythmClock;
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private kit: Partial<Record<Drum, AudioBuffer>> = {};
  private timer: ReturnType<typeof setInterval> | null = null;
  private t0 = 0;
  private nextStep = 0;
  private stopped = false;
  /** True once MEKA's recorded drums are playing (false = synthesized kit). */
  recorded = false;

  constructor(tempo: GrooveTempo, bpm: number) {
    this.tempo = tempo;
    this.bpm = bpm;
    this.clock = new RhythmClock({ bpm, beatsPerBar: 4 });
  }

  get beatSec() { return 60 / this.bpm; }
  get running() { return !!this.timer; }

  /** Start on the next moment the audio clock allows. Returns false where there is no Web Audio. */
  start(): boolean {
    const a = parlorAudio();
    if (!a) return false;
    this.ctx = a.ctx;
    this.bus = a.ctx.createGain();
    this.bus.gain.value = 0.55;
    this.bus.connect(a.out);
    const len = Math.floor(a.ctx.sampleRate * 0.5);
    this.noise = a.ctx.createBuffer(1, len, a.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    void loadMekaKit(a.ctx).then(k => { if (!this.stopped) { this.kit = k; this.recorded = !!(k.kick && k.snare); } });
    this.t0 = a.ctx.currentTime + 0.15;
    this.clock.start(this.t0);
    this.nextStep = 0;
    this.timer = setInterval(() => this.schedule(), 25);
    this.schedule();
    return true;
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.bus && this.ctx) {
      const bus = this.bus;
      bus.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.12);
      setTimeout(() => bus.disconnect(), 900);
    }
  }

  private latency(): number {
    const c = this.ctx as (AudioContext & { outputLatency?: number }) | null;
    return c ? (c.outputLatency || c.baseLatency || 0) : 0;
  }

  /** The beat the player is hearing right now (fractional; negative during the count-in lead). */
  beatNow(): number {
    if (!this.ctx) return 0;
    const heard = this.ctx.currentTime - this.latency();
    this.clock.update(heard);
    return (heard - this.t0) / this.beatSec;
  }

  /** A chord stab on the current chord — the sound of a hit. */
  stab(q: GrooveQuality) {
    if (!this.ctx || !this.bus) return;
    const c = this.ctx, t = c.currentTime + 0.005;
    const bar = Math.max(0, Math.floor(this.beatNow() / 4)) % CHORDS.length;
    if (q === 'MISS') { this.tone(t, 98, 'square', 0.12, 0.18, 380); return; }
    const notes = q === 'BEAT' ? [CHORDS[bar][0] * 2] : CHORDS[bar].map(f => f * 2).concat(q === 'PERFECT' ? [CHORDS[bar][0] * 4] : []);
    notes.forEach((f, i) => this.tone(t + i * (q === 'PERFECT' ? 0.018 : 0), f, 'sawtooth', q === 'BEAT' ? 0.08 : 0.11, q === 'PERFECT' ? 0.5 : 0.3, 3200));
  }

  private schedule() {
    if (!this.ctx) return;
    const stepSec = this.beatSec / 4;
    const horizon = this.ctx.currentTime + 0.12;
    while (this.t0 + this.nextStep * stepSec < horizon) {
      this.playStep(this.nextStep, this.t0 + this.nextStep * stepSec);
      this.nextStep++;
    }
  }

  private playStep(i: number, t: number) {
    const step = i % STEPS, bar = Math.floor(i / STEPS);
    const p = PATTERNS[this.tempo];
    if (bar === 0) { // count-in: just the click on each beat so the player feels the tempo before notes arrive
      if (step % 4 === 0) this.tone(t, step === 0 ? 1568 : 1046.5, 'sine', 0.16, 0.06);
      if (step === 0 || step === 8) this.drum('kick', t, 0.7);
      return;
    }
    const chord = (bar - 1) % CHORDS.length;
    if (p.kick.includes(step)) this.drum('kick', t, step === 0 ? 1 : 0.8);
    if (p.snare.includes(step)) this.drum('snare', t, 0.85);
    if (p.open.includes(step)) this.drum('open', t, 0.4);
    else if (p.hat.includes(step)) this.drum('hat', t, step % 4 === 2 ? 0.55 : 0.35);
    if (p.bass.includes(step)) this.tone(t, ROOTS[chord] * (step === 6 || step === 14 ? 2 : 1), 'sawtooth', 0.22, stepSec(this.bpm) * 1.6, 520);
    if (step === 0) CHORDS[chord].forEach(f => this.tone(t, f, 'triangle', 0.045, this.beatSec * 3.6, 1400, 0.25));
  }

  private drum(d: Drum, t: number, vel: number) {
    const c = this.ctx!, out = this.bus!;
    const buf = this.kit[d];
    if (buf) {
      const src = c.createBufferSource(); src.buffer = buf;
      const g = c.createGain(); g.gain.value = vel * (d === 'hat' || d === 'open' ? 0.55 : 0.95);
      src.connect(g).connect(out);
      src.start(t);
      if (d === 'open') src.stop(t + this.beatSec * 0.9);
      return;
    }
    if (d === 'kick') { this.tone(t, 150, 'sine', 0.9 * vel, 0.32, undefined, 0.002, 42); return; }
    if (d === 'snare') {
      this.noiseHit(t, 'bandpass', 1900, 0.55 * vel, 0.16, 0.8);
      this.tone(t, 190, 'triangle', 0.35 * vel, 0.1);
      return;
    }
    this.noiseHit(t, 'highpass', 7200, 0.25 * vel, d === 'open' ? 0.22 : 0.04, 0.7);
  }

  private noiseHit(t: number, type: BiquadFilterType, f: number, peak: number, dec: number, q: number) {
    const c = this.ctx!;
    const src = c.createBufferSource(); src.buffer = this.noise;
    const flt = c.createBiquadFilter(); flt.type = type; flt.frequency.value = f; flt.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(peak, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
    src.connect(flt).connect(g).connect(this.bus!);
    src.start(t); src.stop(t + dec + 0.02);
  }

  private tone(t: number, f: number, type: OscillatorType, peak: number, dec: number, lp?: number, attack = 0.004, f2?: number) {
    const c = this.ctx!;
    const osc = c.createOscillator(); osc.type = type; osc.frequency.setValueAtTime(f, t);
    if (f2) osc.frequency.exponentialRampToValueAtTime(f2, t + dec);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + attack + dec);
    let node: AudioNode = osc;
    if (lp) { const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = lp; osc.connect(fl); node = fl; }
    node.connect(g).connect(this.bus!);
    osc.start(t); osc.stop(t + attack + dec + 0.05);
  }
}

const stepSec = (bpm: number) => 60 / bpm / 4;
