// Pulse 8.3 — snare designs (docs/pulse/pulse-composition-plan.md §3.6, Phase 4).
//
// Every Pulse snare used to be one recipe (an oscillator body plus a noise burst) pushed hard
// into a tanh clipper, with six small parameter variants. Clipped that hard they all collapse
// into the same crunch. Real snares differ in how they are built:
//   • the shell rings at inharmonic modes (≈ f, 1.59f, 2.14f for a membrane), not one pitch;
//   • the wires are a noise band whose colour and length define the style (909 hiss, acoustic
//     rattle, trap sizzle, garage tick);
//   • character layers: rim click, a clap burst, a room tail, a metallic ring;
//   • gentle clipping (or none): glue, not distortion.
// Ten designs; each genre archetype allows the ones that belong in it, and the track's seed picks
// one, so two deep-house tracks don't share a snare.
import type { PulseSnareArchetype } from './pulseKit';

export type SnareCharacter =
  | 'tight-909' | 'fat-808' | 'acoustic-crack' | 'garage-rim' | 'trap-snap'
  | 'dubstep-stomp' | 'breakbeat-dusty' | 'techno-metal' | 'anthem-big' | 'house-soft'
  | 'gated-80s';

export const SNARE_CHARACTERS: readonly SnareCharacter[] = [
  'tight-909', 'fat-808', 'acoustic-crack', 'garage-rim', 'trap-snap',
  'dubstep-stomp', 'breakbeat-dusty', 'techno-metal', 'anthem-big', 'house-soft',
  'gated-80s',
];

const ALLOWED: Record<PulseSnareArchetype, SnareCharacter[]> = {
  crack: ['tight-909', 'acoustic-crack', 'breakbeat-dusty', 'techno-metal', 'house-soft', 'gated-80s'],
  tight: ['tight-909', 'garage-rim', 'techno-metal', 'breakbeat-dusty', 'house-soft'],
  anthem: ['anthem-big', 'acoustic-crack', 'fat-808', 'tight-909', 'gated-80s'],
  garage: ['garage-rim', 'breakbeat-dusty', 'tight-909', 'house-soft'],
  dubstep: ['dubstep-stomp', 'acoustic-crack', 'anthem-big', 'trap-snap'],
  '808-snap': ['fat-808', 'trap-snap', 'garage-rim'],
  acoustic: ['acoustic-crack', 'breakbeat-dusty'],
  brush: ['house-soft'],
};

/** The track's snare: one of its genre's designs, chosen by seed (stable for the whole track). */
export function snareCharacterFor(arch: PulseSnareArchetype, seed: number): SnareCharacter {
  const set = ALLOWED[arch] ?? ALLOWED.crack;
  const h = Math.imul((seed >>> 0) ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  return set[(h >>> 7) % set.length];
}

interface Design {
  /** Shell fundamental (Hz) and its modes (ratios) with relative levels. */
  shellHz: number; modes: Array<[number, number]>; shellDecay: number; shellLevel: number;
  /** Pitch drop at the hit (ratio above the settled pitch) and how fast it settles. */
  pitchDrop: number; pitchSec: number;
  /** Wire noise band (Hz), colour peak, decay, level. */
  wireLo: number; wireHi: number; wirePeak: number; wireDecay: number; wireLevel: number;
  rim?: { hz: number; level: number };
  clap?: { bursts: number; spacing: number; level: number };
  room?: { decay: number; level: number; hz: number; gateSec?: number };
  ring?: { hz: number; level: number; decay: number };
  /** 0 = no clip, 1 = hard. */
  clip: number;
  /** Stereo spread of the wires and room (0..1). */
  width: number;
}

const DESIGNS: Record<SnareCharacter, Design> = {
  'tight-909': { shellHz: 190, modes: [[1, 1], [1.59, 0.55]], shellDecay: 0.11, shellLevel: 0.8, pitchDrop: 1.6, pitchSec: 0.014,
    wireLo: 1800, wireHi: 13000, wirePeak: 6200, wireDecay: 0.17, wireLevel: 0.85, clip: 0.25, width: 0.3 },
  'fat-808': { shellHz: 178, modes: [[1, 1], [2.02, 0.3]], shellDecay: 0.2, shellLevel: 1.0, pitchDrop: 1.4, pitchSec: 0.02,
    wireLo: 3200, wireHi: 12000, wirePeak: 5200, wireDecay: 0.11, wireLevel: 0.6, clip: 0.15, width: 0.15 },
  'acoustic-crack': { shellHz: 205, modes: [[1, 1], [1.59, 0.7], [2.14, 0.45], [2.65, 0.25]], shellDecay: 0.16, shellLevel: 0.9, pitchDrop: 1.25, pitchSec: 0.01,
    wireLo: 900, wireHi: 10500, wirePeak: 3600, wireDecay: 0.24, wireLevel: 0.75, rim: { hz: 1700, level: 0.45 },
    room: { decay: 0.38, level: 0.28, hz: 1800 }, clip: 0.1, width: 0.5 },
  'garage-rim': { shellHz: 285, modes: [[1, 1], [1.59, 0.5]], shellDecay: 0.07, shellLevel: 0.7, pitchDrop: 1.3, pitchSec: 0.008,
    wireLo: 2600, wireHi: 12500, wirePeak: 7000, wireDecay: 0.09, wireLevel: 0.65, rim: { hz: 820, level: 0.7 }, clip: 0.2, width: 0.25 },
  'trap-snap': { shellHz: 232, modes: [[1, 1]], shellDecay: 0.08, shellLevel: 0.75, pitchDrop: 1.8, pitchSec: 0.012,
    wireLo: 3000, wireHi: 14000, wirePeak: 7600, wireDecay: 0.14, wireLevel: 0.7, clap: { bursts: 3, spacing: 0.009, level: 0.55 },
    clip: 0.2, width: 0.45 },
  'dubstep-stomp': { shellHz: 172, modes: [[1, 1], [1.59, 0.6], [2.14, 0.3]], shellDecay: 0.2, shellLevel: 1.0, pitchDrop: 1.7, pitchSec: 0.018,
    wireLo: 1100, wireHi: 11000, wirePeak: 2800, wireDecay: 0.28, wireLevel: 0.8, clap: { bursts: 3, spacing: 0.011, level: 0.5 },
    room: { decay: 0.62, level: 0.34, hz: 1500 }, ring: { hz: 930, level: 0.25, decay: 0.09 }, clip: 0.35, width: 0.7 },
  'breakbeat-dusty': { shellHz: 212, modes: [[1, 1], [1.59, 0.6], [2.14, 0.35]], shellDecay: 0.12, shellLevel: 0.85, pitchDrop: 1.2, pitchSec: 0.01,
    wireLo: 800, wireHi: 7200, wirePeak: 2900, wireDecay: 0.18, wireLevel: 0.7, rim: { hz: 1400, level: 0.3 },
    room: { decay: 0.22, level: 0.22, hz: 1300 }, clip: 0.3, width: 0.3 },
  'techno-metal': { shellHz: 186, modes: [[1, 1], [1.59, 0.4]], shellDecay: 0.1, shellLevel: 0.8, pitchDrop: 1.5, pitchSec: 0.012,
    wireLo: 1600, wireHi: 12000, wirePeak: 4200, wireDecay: 0.15, wireLevel: 0.7, ring: { hz: 1820, level: 0.35, decay: 0.08 },
    clip: 0.3, width: 0.35 },
  'anthem-big': { shellHz: 198, modes: [[1, 1], [1.59, 0.6], [2.14, 0.35]], shellDecay: 0.17, shellLevel: 0.95, pitchDrop: 1.5, pitchSec: 0.015,
    wireLo: 1200, wireHi: 13000, wirePeak: 4800, wireDecay: 0.26, wireLevel: 0.85, clap: { bursts: 2, spacing: 0.012, level: 0.4 },
    room: { decay: 0.85, level: 0.36, hz: 2200 }, clip: 0.25, width: 0.75 },
  'house-soft': { shellHz: 220, modes: [[1, 1], [1.59, 0.45]], shellDecay: 0.09, shellLevel: 0.65, pitchDrop: 1.2, pitchSec: 0.01,
    wireLo: 1500, wireHi: 11000, wirePeak: 5200, wireDecay: 0.16, wireLevel: 0.6, rim: { hz: 1050, level: 0.25 },
    room: { decay: 0.3, level: 0.24, hz: 2400 }, clip: 0.08, width: 0.4 },
  // Phil Collins / Prince / AMS RMX16 Nonlin2 1980s Gated Reverb Snare: punchy Linn shell + bright dense
  // stereo room that sustains full-level for 250 ms, then slams shut via a hard noise gate!
  'gated-80s': { shellHz: 184, modes: [[1, 1], [1.59, 0.62], [2.14, 0.36]], shellDecay: 0.15, shellLevel: 0.96, pitchDrop: 1.45, pitchSec: 0.014,
    wireLo: 1400, wireHi: 12500, wirePeak: 4600, wireDecay: 0.23, wireLevel: 0.84, clap: { bursts: 2, spacing: 0.010, level: 0.32 },
    room: { decay: 1.25, level: 0.58, hz: 2600, gateSec: 0.25 }, clip: 0.22, width: 0.85 },
};

/** Seeded white noise (deterministic: the same snare renders the same on every device). */
function noiseBuffer(ctx: BaseAudioContext, seed: number, sec: number): AudioBuffer {
  const n = Math.ceil(sec * ctx.sampleRate);
  const b = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = b.getChannelData(0);
  let s = seed >>> 0 || 1;
  for (let i = 0; i < n; i++) {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    d[i] = (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  }
  return b;
}

function clipCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 1024;
  const c = new Float32Array(new ArrayBuffer(n * 4));
  const g = 1 + amount * 3;
  const norm = Math.tanh(g);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(g * x) / norm; }
  return c;
}

function env(ctx: BaseAudioContext, t: number, level: number, decay: number, attack = 0.001): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(level, t + attack);
  g.gain.setTargetAtTime(0, t + attack, decay / 4.6); // ≈ −40 dB at `decay`
  return g;
}

/**
 * Render one snare of `character` into `ctx` at `t0`. `v` is the tone velocity (0..1); ghost and
 * roll hits are shorter and quieter, with no room or clap layer.
 */
export function renderSnareCharacter(
  ctx: OfflineAudioContext, character: SnareCharacter, t0: number, pitchMul: number, v: number,
  kind: 'main' | 'ghost' | 'roll' = 'main',
): void {
  const d = DESIGNS[character];
  const small = kind !== 'main';
  const lvl = (kind === 'ghost' ? 0.5 : kind === 'roll' ? 0.72 : 1) * (0.55 + 0.45 * v);
  const len = small ? 0.65 : 1;

  const bus = ctx.createGain();
  let head: AudioNode = bus;
  if (d.clip > 0.02) {
    const pre = ctx.createGain(); pre.gain.value = 1 + d.clip;
    const ws = ctx.createWaveShaper(); ws.curve = clipCurve(d.clip); ws.oversample = '4x';
    const post = ctx.createGain(); post.gain.value = 1 / (1 + d.clip * 0.6);
    bus.connect(pre).connect(ws).connect(post);
    head = post;
  }
  const out = ctx.createGain(); out.gain.value = 0.92;
  head.connect(out).connect(ctx.destination);

  // Shell modes, each with its own pitch drop; higher modes decay faster (as a membrane does).
  const f0 = d.shellHz * pitchMul * (0.97 + 0.06 * v);
  for (const [ratio, lev] of d.modes) {
    const o = ctx.createOscillator(); o.type = 'sine';
    const f = f0 * ratio;
    o.frequency.setValueAtTime(f * d.pitchDrop, t0);
    o.frequency.exponentialRampToValueAtTime(f, t0 + d.pitchSec);
    const dec = (d.shellDecay * len) / Math.sqrt(ratio);
    const g = env(ctx, t0, d.shellLevel * lev * lvl * 0.7, dec, 0.0008);
    o.connect(g).connect(bus);
    o.start(t0); o.stop(t0 + dec + 0.05);
  }

  // Wires: band-limited noise with a colour peak; stereo by decorrelated takes.
  const wire = (pan: number, seed: number, delay: number, level: number) => {
    const src = ctx.createBufferSource(); src.buffer = noiseBuffer(ctx, seed, d.wireDecay * len + 0.1);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = d.wireLo; hp.Q.value = 0.7;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = d.wireHi; lp.Q.value = 0.7;
    const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = d.wirePeak; pk.Q.value = 0.9; pk.gain.value = 4;
    const g = env(ctx, t0 + delay, level, d.wireDecay * len, 0.0015);
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    src.connect(hp).connect(lp).connect(pk).connect(g).connect(p).connect(bus);
    src.start(t0 + delay); src.stop(t0 + delay + d.wireDecay * len + 0.08);
  };
  const wl = d.wireLevel * lvl * (0.6 + 0.4 * v);
  wire(-d.width * 0.5, 0x51a7e + Math.round(d.shellHz), 0, wl * 0.6);
  wire(d.width * 0.5, 0x7a3c1 + Math.round(d.wirePeak), 0.0007, wl * 0.6);

  // Stick transient: a 2 ms click that gives the attack its edge without clipping.
  {
    const src = ctx.createBufferSource(); src.buffer = noiseBuffer(ctx, 0x2c1a, 0.01);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 5200; bp.Q.value = 0.7;
    const g = env(ctx, t0, 0.55 * lvl * (0.5 + 0.5 * v), 0.006, 0.0003);
    src.connect(bp).connect(g).connect(bus);
    src.start(t0); src.stop(t0 + 0.012);
  }

  if (d.rim) {
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = d.rim.hz * pitchMul;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = d.rim.hz * pitchMul; bp.Q.value = 4;
    const g = env(ctx, t0, d.rim.level * lvl, 0.035, 0.0004);
    o.connect(bp).connect(g).connect(bus); o.start(t0); o.stop(t0 + 0.06);
  }
  if (d.ring && !small) {
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = d.ring.hz * pitchMul;
    const g = env(ctx, t0, d.ring.level * lvl, d.ring.decay, 0.0006);
    o.connect(g).connect(bus); o.start(t0); o.stop(t0 + d.ring.decay + 0.03);
  }
  if (d.clap && !small) {
    for (let i = 0; i < d.clap.bursts; i++) {
      const t = t0 + i * d.clap.spacing;
      const last = i === d.clap.bursts - 1;
      const src = ctx.createBufferSource(); src.buffer = noiseBuffer(ctx, 0xc1a9 + i * 97, 0.2);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1250; bp.Q.value = 1.1;
      const g = env(ctx, t, d.clap.level * lvl * (last ? 1 : 0.75), last ? 0.14 : 0.012, 0.0006);
      const p = ctx.createStereoPanner(); p.pan.value = (i % 2 ? 1 : -1) * d.width * 0.35;
      src.connect(bp).connect(g).connect(p).connect(bus);
      src.start(t); src.stop(t + (last ? 0.2 : 0.03));
    }
  }
  if (d.room && !small) {
    // A short diffuse tail (or a hard-gated 1980s AMS RMX16 nonlinear plate when `gateSec` is set!).
    const gate = d.room.gateSec;
    const dur = gate ? gate + 0.04 : d.room.decay + 0.1;
    for (const [pan, seed, delay] of [[-d.width, 0x900d, 0.006], [d.width, 0x0dd5, 0.011]] as const) {
      const src = ctx.createBufferSource(); src.buffer = noiseBuffer(ctx, seed, dur);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = d.room.hz; bp.Q.value = gate ? 0.5 : 0.6;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = gate ? 8200 : 6500;
      const g = ctx.createGain();
      const lvlR = d.room.level * lvl * 0.5;
      if (gate) {
        g.gain.setValueAtTime(0, t0 + delay);
        g.gain.linearRampToValueAtTime(lvlR, t0 + delay + 0.006);
        g.gain.setValueAtTime(lvlR * 0.92, t0 + delay + gate - 0.014);
        g.gain.linearRampToValueAtTime(0, t0 + delay + gate);
      } else {
        g.gain.setValueAtTime(0, t0 + delay);
        g.gain.linearRampToValueAtTime(lvlR, t0 + delay + 0.004);
        g.gain.setTargetAtTime(0, t0 + delay + 0.004, d.room.decay / 4.6);
      }
      const p = ctx.createStereoPanner(); p.pan.value = pan;
      src.connect(bp).connect(lp).connect(g).connect(p).connect(out);
      src.start(t0 + delay); src.stop(t0 + delay + dur);
    }
  }
}
