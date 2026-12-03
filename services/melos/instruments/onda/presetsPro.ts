// ONDA Production Flagship Expansion — EDM, Hip-Hop, R&B, Cinematic, Rock/Metal, Crazy FX,
// Arpeggiated (built-in ArpPatch + param locks), and Gated (real tempo-synced 16-step DSP Motions).

import { E, F, L, MOD_SOURCE, O, P, env, flt, lfo, osc } from './params';
import { DEFAULT_MACROS, newPatch, type OndaPatch, type PresetGateSpec } from './patch';
import { defaultStep, type ArpOrder, type ArpPatch, type ArpStep, type ParamLock } from '../../arp';
import type { Motion } from '../../motion';

type Build = Partial<Omit<OndaPatch, 'id' | 'version'>> & { params?: Record<number, number> };

const st = (semis: number) => Math.max(0, Math.min(1, 0.5 + semis / 48));
const ct = (cents: number) => Math.max(0, Math.min(1, 0.5 + cents / 200));

function mk(
  name: string,
  category: string,
  tags: string[],
  description: string,
  b: Build,
): OndaPatch {
  const p = newPatch(name, category);
  p.tags = tags;
  p.author = 'Plajah Pro';
  p.description = description;
  if (b.tables) p.tables = b.tables;
  if (b.params) p.params = b.params;
  if (b.routes) p.routes = b.routes;
  if (b.motions) p.motions = b.motions;
  if (b.arp) p.arp = b.arp;
  if (b.gate) p.gate = b.gate;
  p.macros = (b.macros ?? DEFAULT_MACROS).map((m) => ({ ...m }));
  if (b.spatial) p.spatial = b.spatial;
  return p;
}

/** Build a 16-step (or N-step) ArpPatch from a compact string ('x'=accent, 'o'=normal, '.'=ghost, '-'=rest, 'r'=ratchet2, '^'=oct+1). */
function arpSpec(opts: {
  order: ArpOrder;
  rate: number;
  octaves?: number;
  gate?: number;
  swing?: number;
  pattern: string;
  lockParam?: number;
  lockCurve?: number[];
  seed?: number;
}): Partial<ArpPatch> {
  const chars = opts.pattern.split('');
  const steps: ArpStep[] = chars.map((ch, i) => {
    const s = defaultStep();
    if (ch === '-') {
      s.on = false;
      return s;
    }
    s.on = true;
    s.velocity = ch === 'x' ? 122 : ch === '.' ? 64 : ch === '^' ? 114 : 98;
    s.gate = ch === 'x' ? 0.95 : ch === '.' ? 0.55 : 0.82;
    if (ch === 'r') s.ratchet = 2;
    if (ch === '^') s.octave = 1;
    if (opts.lockParam !== undefined && opts.lockCurve && opts.lockCurve.length > 0) {
      const val = opts.lockCurve[i % opts.lockCurve.length];
      const lock: ParamLock = { paramId: opts.lockParam, value: val };
      s.locks = [lock];
    }
    return s;
  });
  return {
    enabled: true,
    order: opts.order,
    rate: opts.rate,
    octaves: opts.octaves ?? 2,
    gate: opts.gate ?? 0.78,
    swing: opts.swing ?? 0,
    length: steps.length,
    steps,
    latch: false,
    seed: opts.seed ?? 0x51a7,
  };
}

/** Build a real tempo-synced DSP step-gate Motion for ONDA (uses bipolar:true with 0..1 steps so 0=closed, 1=open in lfo.rs). */
function gateMotion(
  id: string,
  name: string,
  steps: number[],
  syncBeats: number,
  ampDepth: number,
  cutoffDepth = 0.28,
  morphDepth = 0,
): Motion[] {
  const routes: Motion['routes'] = [{ paramId: P.MASTER_GAIN, depth: ampDepth }];
  if (Math.abs(cutoffDepth) > 0.001) routes.push({ paramId: flt(0, F.CUTOFF), depth: cutoffDepth });
  if (Math.abs(morphDepth) > 0.001) routes.push({ paramId: osc(0, O.MORPH), depth: morphDepth });
  return [
    {
      id,
      name,
      shape: 'steps',
      color: '#F43F5E',
      rate: 0.5,
      syncBeats,
      phase: 0,
      bipolar: true,
      retrigger: true,
      fade: 0,
      smooth: 0,
      steps,
      perVoice: false,
      routes,
    },
  ];
}

const gSpec = (rate: number, duty: number, pattern: string): PresetGateSpec => ({ rate, duty, pattern });

export const ONDA_PRO_PRESETS: OndaPatch[] = [
  // ═══════════════════════════════════════════════════════════════════════════
  // 1. MAJOR EDM GENRES (House, Techno, Trance, Psy, Dubstep, DnB, Future Bass, UKG, Hardstyle, Synthwave, Afro)
  // ═══════════════════════════════════════════════════════════════════════════
  mk(
    'Tech House Rumble Sub',
    'Bass',
    ['tech house', 'edm', 'club', 'sub', 'punchy'],
    'Tight analog saw-sine hybrid with short Ladder snap and focused mono sub punch for 126 BPM club systems.',
    {
      tables: ['analog-sweep', 'pulse-pwm'],
      params: {
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 0, [osc(0, O.LEVEL)]: 0.78, [osc(0, O.DRIVE)]: 0.22, [osc(0, O.DRIVE_MODE)]: 2,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MODE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 3, [osc(1, O.COARSE)]: st(-12), [osc(1, O.LEVEL)]: 0.65,
        [P.SUB_LEVEL]: 0.88, [P.SUB_SHAPE]: 3, [P.SUB_OCTAVE]: 0, [P.VOICE_MODE]: 1, [P.GLIDE]: 0.03,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.31, [flt(0, F.RES)]: 0.28, [flt(0, F.DRIVE)]: 0.36, [flt(0, F.ENV_AMT)]: 0.78,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.24, [env(0, E.SUSTAIN)]: 0.16, [env(0, E.RELEASE)]: 0.14,
        [env(1, E.ATTACK)]: 0.0, [env(1, E.DECAY)]: 0.16, [env(1, E.SUSTAIN)]: 0.0,
      },
      routes: [
        { source: MOD_SOURCE.Velocity, dest: flt(0, F.CUTOFF), depth: 0.24 },
        { source: MOD_SOURCE.Macro1, dest: flt(0, F.CUTOFF), depth: 0.55 },
      ],
    },
  ),
  mk(
    'Deep House Organ Bass',
    'Bass',
    ['deep house', 'edm', 'ukg', 'organ', 'm1'],
    'Iconic hollow percussive 90s house organ bass built from paired octave-plus-fifth harmonic bloom oscillators.',
    {
      tables: ['harmonic-bloom', 'analog-sweep'],
      params: {
        [osc(0, O.MORPH)]: 0.22, [osc(0, O.LEVEL)]: 0.86,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.COARSE)]: st(19), [osc(1, O.MORPH)]: 0.08, [osc(1, O.LEVEL)]: 0.34,
        [osc(2, O.ENABLE)]: 1, [osc(2, O.COARSE)]: st(12), [osc(2, O.MODE)]: 1, [osc(2, O.ANALOG_SHAPE)]: 3, [osc(2, O.LEVEL)]: 0.42,
        [P.SUB_LEVEL]: 0.74, [P.VOICE_MODE]: 1,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.42, [flt(0, F.RES)]: 0.16, [flt(0, F.ENV_AMT)]: 0.68, [flt(0, F.DRIVE)]: 0.22,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.26, [env(0, E.SUSTAIN)]: 0.08, [env(0, E.RELEASE)]: 0.18,
        [env(1, E.DECAY)]: 0.14, [env(1, E.SUSTAIN)]: 0.0,
      },
      routes: [{ source: MOD_SOURCE.Macro1, dest: flt(0, F.CUTOFF), depth: 0.48 }],
    },
  ),
  mk(
    'Uplifting Trance Anthem Saw',
    'Lead',
    ['trance', 'uplifting', 'edm', 'supersaw', 'euphoric'],
    'Massive 13-voice dual-octave hypersaw stack with wide stereo bloom and shimmering top-end presence.',
    {
      tables: ['analog-sweep', 'pulse-pwm'],
      params: {
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 0, [osc(0, O.LEVEL)]: 0.85,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MODE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 0, [osc(1, O.COARSE)]: st(12), [osc(1, O.FINE)]: ct(14), [osc(1, O.LEVEL)]: 0.56,
        [osc(2, O.ENABLE)]: 1, [osc(2, O.MODE)]: 1, [osc(2, O.ANALOG_SHAPE)]: 1, [osc(2, O.PULSE_WIDTH)]: 0.35, [osc(2, O.FINE)]: ct(-12), [osc(2, O.LEVEL)]: 0.42,
        [P.UNISON_COUNT]: 0.72, [P.UNISON_DETUNE]: 0.34, [P.UNISON_WIDTH]: 1.0, [P.UNISON_BLEND]: 0.82,
        [P.NOISE_LEVEL]: 0.08, [P.NOISE_COLOR]: 0,
        [flt(0, F.CUTOFF)]: 0.82, [flt(0, F.RES)]: 0.16, [flt(0, F.DRIVE)]: 0.22, [flt(0, F.ENV_AMT)]: 0.42,
        [env(0, E.ATTACK)]: 0.01, [env(0, E.DECAY)]: 0.36, [env(0, E.SUSTAIN)]: 0.9, [env(0, E.RELEASE)]: 0.4,
        [env(1, E.DECAY)]: 0.28, [env(1, E.SUSTAIN)]: 0.4,
      },
      routes: [
        { source: MOD_SOURCE.Macro1, dest: flt(0, F.CUTOFF), depth: 0.45 },
        { source: MOD_SOURCE.ModWheel, dest: P.UNISON_DETUNE, depth: 0.25 },
      ],
    },
  ),
  mk(
    'Afterlife Melodic Techno Lead',
    'Lead',
    ['melodic techno', 'edm', 'afterlife', 'detuned', 'hypnotic'],
    'Dark minor-fifth detuned analog saws pushed through a resonant Ladder with slow analog drift and velocity bite.',
    {
      tables: ['analog-sweep', 'fold'],
      params: {
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 0, [osc(0, O.LEVEL)]: 0.82, [osc(0, O.DRIVE)]: 0.28, [osc(0, O.DRIVE_MODE)]: 2,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.COARSE)]: st(7), [osc(1, O.MORPH)]: 0.34, [osc(1, O.FINE)]: ct(8), [osc(1, O.LEVEL)]: 0.46,
        [P.UNISON_COUNT]: 0.32, [P.UNISON_DETUNE]: 0.24, [P.UNISON_WIDTH]: 0.86, [P.ANALOG_DRIFT]: 0.46, [P.GLIDE]: 0.06,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.46, [flt(0, F.RES)]: 0.38, [flt(0, F.DRIVE)]: 0.4, [flt(0, F.ENV_AMT)]: 0.64,
        [env(0, E.ATTACK)]: 0.004, [env(0, E.DECAY)]: 0.32, [env(0, E.SUSTAIN)]: 0.48, [env(0, E.RELEASE)]: 0.32,
        [env(1, E.DECAY)]: 0.26, [env(1, E.SUSTAIN)]: 0.14,
      },
      routes: [
        { source: MOD_SOURCE.Macro1, dest: flt(0, F.CUTOFF), depth: 0.52 },
        { source: MOD_SOURCE.Velocity, dest: flt(0, F.ENV_AMT), depth: 0.3 },
      ],
    },
  ),
  mk(
    'Warehouse Rave Chord Stab',
    'Keys',
    ['techno', 'rave', 'edm', 'stab', '90s'],
    'Classic minor-triad warehouse stab stacked across three oscillators (0, +3, +7 st) through overdriven Ladder resonance.',
    {
      tables: ['analog-sweep', 'pulse-pwm', 'analog-sweep'],
      params: {
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 0, [osc(0, O.LEVEL)]: 0.78, [osc(0, O.DRIVE)]: 0.35,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MODE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 0, [osc(1, O.COARSE)]: st(3), [osc(1, O.LEVEL)]: 0.62,
        [osc(2, O.ENABLE)]: 1, [osc(2, O.MODE)]: 1, [osc(2, O.ANALOG_SHAPE)]: 1, [osc(2, O.COARSE)]: st(7), [osc(2, O.PULSE_WIDTH)]: 0.38, [osc(2, O.LEVEL)]: 0.64,
        [P.UNISON_COUNT]: 0.25, [P.UNISON_DETUNE]: 0.22, [P.UNISON_WIDTH]: 0.85,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.48, [flt(0, F.RES)]: 0.46, [flt(0, F.DRIVE)]: 0.5, [flt(0, F.ENV_AMT)]: 0.82,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.24, [env(0, E.SUSTAIN)]: 0.04, [env(0, E.RELEASE)]: 0.22,
        [env(1, E.DECAY)]: 0.18, [env(1, E.SUSTAIN)]: 0.0,
      },
      routes: [{ source: MOD_SOURCE.Macro1, dest: flt(0, F.CUTOFF), depth: 0.5 }],
    },
  ),
  mk(
    'Psytrance FM Squelch Acid',
    'Lead',
    ['psytrance', 'acid', 'edm', 'fm', 'squelch'],
    'Liquid Goa/Psytrance metallic FM wavetable sweeping rapidly into a high-resonance bandpass + lowpass combo.',
    {
      tables: ['fm-metal', 'fold'],
      params: {
        [osc(0, O.MORPH)]: 0.56, [osc(0, O.LEVEL)]: 0.82, [osc(0, O.DRIVE)]: 0.42, [osc(0, O.DRIVE_MODE)]: 3,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.48, [osc(1, O.COARSE)]: st(12), [osc(1, O.LEVEL)]: 0.38,
        [P.VOICE_MODE]: 2, [P.GLIDE]: 0.08,
        [flt(0, F.TYPE)]: 0, [flt(0, F.MODE)]: 1, [flt(0, F.CUTOFF)]: 0.44, [flt(0, F.RES)]: 0.84, [flt(0, F.DRIVE)]: 0.48, [flt(0, F.ENV_AMT)]: 0.88,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.22, [env(0, E.SUSTAIN)]: 0.35, [env(0, E.RELEASE)]: 0.14,
        [env(1, E.DECAY)]: 0.16, [env(1, E.SUSTAIN)]: 0.0,
        [lfo(0, L.SHAPE)]: 2, [lfo(0, L.SYNC)]: 0.5,
      },
      routes: [
        { source: MOD_SOURCE.Lfo1, dest: osc(0, O.MORPH), depth: 0.46 },
        { source: MOD_SOURCE.Lfo1, dest: flt(0, F.CUTOFF), depth: 0.36 },
        { source: MOD_SOURCE.Macro1, dest: flt(0, F.CUTOFF), depth: 0.55 },
      ],
    },
  ),
  mk(
    'Dubstep Tearout Metal Growl',
    'Bass',
    ['dubstep', 'riddim', 'edm', 'tearout', 'growl'],
    'Brutal talking FM-metal + vowel formant layer mangled with asymmetric fold drive and synced LFO morphing.',
    {
      tables: ['fm-metal', 'formant-vowel'],
      params: {
        [osc(0, O.MORPH)]: 0.66, [osc(0, O.LEVEL)]: 0.85, [osc(0, O.DRIVE)]: 0.72, [osc(0, O.DRIVE_MODE)]: 3,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.42, [osc(1, O.LEVEL)]: 0.68, [osc(1, O.DRIVE)]: 0.54,
        [P.SUB_LEVEL]: 0.9, [P.SUB_SHAPE]: 3, [P.VOICE_MODE]: 1, [P.GLIDE]: 0.05,
        [P.UNISON_COUNT]: 0.22, [P.UNISON_DETUNE]: 0.28, [P.UNISON_WIDTH]: 0.72,
        [flt(0, F.TYPE)]: 0, [flt(0, F.MODE)]: 4, [flt(0, F.CUTOFF)]: 0.48, [flt(0, F.RES)]: 0.68, [flt(0, F.DRIVE)]: 0.62,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.52, [env(0, E.SUSTAIN)]: 0.92, [env(0, E.RELEASE)]: 0.14,
        [lfo(0, L.SHAPE)]: 2, [lfo(0, L.SYNC)]: 1.0,
      },
      routes: [
        { source: MOD_SOURCE.Lfo1, dest: osc(1, O.MORPH), depth: 0.62 },
        { source: MOD_SOURCE.Lfo1, dest: flt(0, F.CUTOFF), depth: 0.44 },
        { source: MOD_SOURCE.ModWheel, dest: osc(0, O.MORPH), depth: 0.5 },
      ],
    },
  ),
  mk(
    'Neurofunk Foghorn Bass',
    'Bass',
    ['dnb', 'neurofunk', 'edm', 'foghorn', 'jump-up'],
    'Menacing UK DnB foghorn built from wavefolded saw + detuned octave metallic table and resonant notch movement.',
    {
      tables: ['fold', 'fm-metal'],
      params: {
        [osc(0, O.MORPH)]: 0.62, [osc(0, O.COARSE)]: st(-12), [osc(0, O.LEVEL)]: 0.88, [osc(0, O.DRIVE)]: 0.64, [osc(0, O.DRIVE_MODE)]: 1,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.58, [osc(1, O.COARSE)]: st(-5), [osc(1, O.FINE)]: ct(18), [osc(1, O.LEVEL)]: 0.62,
        [P.SUB_LEVEL]: 0.85, [P.VOICE_MODE]: 2, [P.GLIDE]: 0.18,
        [P.UNISON_COUNT]: 0.38, [P.UNISON_DETUNE]: 0.36, [P.UNISON_WIDTH]: 0.88,
        [flt(0, F.TYPE)]: 0, [flt(0, F.MODE)]: 3, [flt(0, F.CUTOFF)]: 0.5, [flt(0, F.RES)]: 0.64, [flt(0, F.DRIVE)]: 0.56,
        [flt(1, F.ENABLE)]: 1, [flt(1, F.TYPE)]: 1, [flt(1, F.CUTOFF)]: 0.58, [flt(1, F.RES)]: 0.32,
        [env(0, E.ATTACK)]: 0.04, [env(0, E.DECAY)]: 0.72, [env(0, E.SUSTAIN)]: 0.9, [env(0, E.RELEASE)]: 0.24,
        [lfo(0, L.RATE)]: 0.24,
      },
      routes: [
        { source: MOD_SOURCE.Lfo1, dest: flt(0, F.CUTOFF), depth: 0.38 },
        { source: MOD_SOURCE.Env2, dest: osc(0, O.MORPH), depth: 0.42 },
      ],
    },
  ),
  mk(
    'Future Bass Lush Swell Stack',
    'Keys',
    ['future bass', 'edm', 'melodic bass', 'supersaw', 'emotional'],
    'Emotional wide supersaw + crystalline glass layer with breathing LFO cutoff flutter for lush seventh and ninth chords.',
    {
      tables: ['analog-sweep', 'glass'],
      params: {
        [osc(0, O.MORPH)]: 0.68, [osc(0, O.LEVEL)]: 0.86,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.COARSE)]: st(12), [osc(1, O.MORPH)]: 0.35, [osc(1, O.LEVEL)]: 0.4,
        [P.SUB_LEVEL]: 0.32, [P.UNISON_COUNT]: 0.68, [P.UNISON_DETUNE]: 0.32, [P.UNISON_WIDTH]: 1.0, [P.UNISON_BLEND]: 0.86,
        [flt(0, F.CUTOFF)]: 0.64, [flt(0, F.RES)]: 0.18, [flt(0, F.ENV_AMT)]: 0.48,
        [env(0, E.ATTACK)]: 0.06, [env(0, E.DECAY)]: 0.45, [env(0, E.SUSTAIN)]: 0.92, [env(0, E.RELEASE)]: 0.44,
        [env(1, E.ATTACK)]: 0.08, [env(1, E.DECAY)]: 0.4, [env(1, E.SUSTAIN)]: 0.55,
        [lfo(0, L.SHAPE)]: 1, [lfo(0, L.SYNC)]: 0.5,
      },
      routes: [
        { source: MOD_SOURCE.Lfo1, dest: flt(0, F.CUTOFF), depth: 0.26 },
        { source: MOD_SOURCE.Macro1, dest: flt(0, F.CUTOFF), depth: 0.48 },
      ],
    },
  ),
  mk(
    'Hardstyle Euphoric Screamer',
    'Lead',
    ['hardstyle', 'edm', 'rawstyle', 'festival', 'aggressive'],
    'Screaming pitch-gliding hardstyle saw + folded harmonics slammed into dual saturation stages.',
    {
      tables: ['analog-sweep', 'fold'],
      params: {
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 0, [osc(0, O.LEVEL)]: 0.9, [osc(0, O.DRIVE)]: 0.55, [osc(0, O.DRIVE_MODE)]: 1,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.64, [osc(1, O.COARSE)]: st(12), [osc(1, O.FINE)]: ct(16), [osc(1, O.LEVEL)]: 0.6,
        [P.VOICE_MODE]: 2, [P.GLIDE]: 0.1, [P.UNISON_COUNT]: 0.62, [P.UNISON_DETUNE]: 0.36, [P.UNISON_WIDTH]: 0.96,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.88, [flt(0, F.RES)]: 0.28, [flt(0, F.DRIVE)]: 0.62,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.SUSTAIN)]: 0.95, [env(0, E.RELEASE)]: 0.22,
        [lfo(0, L.RATE)]: 0.54, [lfo(0, L.FADE)]: 0.24,
      },
      routes: [
        { source: MOD_SOURCE.Lfo1, dest: osc(0, O.FINE), depth: 0.14 },
        { source: MOD_SOURCE.Macro1, dest: flt(0, F.CUTOFF), depth: 0.4 },
      ],
    },
  ),
  mk(
    'Afro House Wooden Pluck',
    'Pluck',
    ['afro house', 'amapiano', 'edm', 'organic', 'marimba'],
    'Warm sunset marimba-kalimba hybrid with subtle harmonic knock and silky velocity-driven filter bloom.',
    {
      tables: ['harmonic-bloom', 'glass'],
      params: {
        [osc(0, O.MORPH)]: 0.24, [osc(0, O.LEVEL)]: 0.82,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.COARSE)]: st(12), [osc(1, O.MORPH)]: 0.18, [osc(1, O.LEVEL)]: 0.3,
        [P.NOISE_LEVEL]: 0.1, [P.NOISE_COLOR]: 1, [P.ANALOG_DRIFT]: 0.24,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.5, [flt(0, F.RES)]: 0.18, [flt(0, F.ENV_AMT)]: 0.62, [flt(0, F.KEYTRACK)]: 0.72,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.32, [env(0, E.SUSTAIN)]: 0.0, [env(0, E.RELEASE)]: 0.26,
        [env(1, E.DECAY)]: 0.14, [env(1, E.SUSTAIN)]: 0.0,
      },
      routes: [{ source: MOD_SOURCE.Velocity, dest: flt(0, F.CUTOFF), depth: 0.36 }],
    },
  ),
  mk(
    'Progressive House Sidechain Pad',
    'Pad',
    ['progressive house', 'edm', 'lush', 'warm', 'chords'],
    'Warm Anjunabeats-style detuned analog pad with quarter-note LFO pumping motion built straight into the filter.',
    {
      tables: ['analog-sweep', 'harmonic-bloom'],
      params: {
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 0, [osc(0, O.LEVEL)]: 0.76,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.42, [osc(1, O.COARSE)]: st(12), [osc(1, O.LEVEL)]: 0.38,
        [P.UNISON_COUNT]: 0.52, [P.UNISON_DETUNE]: 0.24, [P.UNISON_WIDTH]: 0.96, [P.ANALOG_DRIFT]: 0.3,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.44, [flt(0, F.RES)]: 0.16,
        [env(0, E.ATTACK)]: 0.18, [env(0, E.SUSTAIN)]: 0.92, [env(0, E.RELEASE)]: 0.56,
        [lfo(0, L.SHAPE)]: 2, [lfo(0, L.SYNC)]: 1.0, [lfo(0, L.BIPOLAR)]: 0,
      },
      routes: [
        { source: MOD_SOURCE.Lfo1, dest: flt(0, F.CUTOFF), depth: 0.3 },
        { source: MOD_SOURCE.Macro1, dest: flt(0, F.CUTOFF), depth: 0.48 },
      ],
    },
  ),
  mk(
    'Synthwave Juno Neon Brass',
    'Keys',
    ['synthwave', '80s', 'retrowave', 'brass', 'analog'],
    'Lush 1984 chorused PWM saw-brass with slow analog pitch drift and resonant punch on chord hits.',
    {
      tables: ['pulse-pwm', 'analog-sweep'],
      params: {
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 0, [osc(0, O.LEVEL)]: 0.8,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MODE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 1, [osc(1, O.PULSE_WIDTH)]: 0.36, [osc(1, O.FINE)]: ct(10), [osc(1, O.LEVEL)]: 0.68,
        [P.SUB_LEVEL]: 0.34, [P.UNISON_COUNT]: 0.28, [P.UNISON_DETUNE]: 0.18, [P.UNISON_WIDTH]: 0.88, [P.ANALOG_DRIFT]: 0.48,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.48, [flt(0, F.RES)]: 0.24, [flt(0, F.DRIVE)]: 0.26, [flt(0, F.ENV_AMT)]: 0.68,
        [env(0, E.ATTACK)]: 0.04, [env(0, E.DECAY)]: 0.46, [env(0, E.SUSTAIN)]: 0.82, [env(0, E.RELEASE)]: 0.4,
        [env(1, E.ATTACK)]: 0.05, [env(1, E.DECAY)]: 0.38, [env(1, E.SUSTAIN)]: 0.36,
        [lfo(0, L.RATE)]: 0.24,
      },
      routes: [{ source: MOD_SOURCE.Lfo1, dest: osc(1, O.PULSE_WIDTH), depth: 0.36 }],
    },
  ),
  mk(
    'UK Garage 2-Step Warp Bass',
    'Bass',
    ['ukg', 'garage', 'edm', 'bassline', 'warp'],
    'Rubbery FM-warped speed-garage bass with snappy filter dive and deep mono sub reinforcement.',
    {
      tables: ['fold', 'analog-sweep'],
      params: {
        [osc(0, O.MORPH)]: 0.44, [osc(0, O.LEVEL)]: 0.84, [osc(0, O.DRIVE)]: 0.34,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.COARSE)]: st(12), [osc(1, O.MORPH)]: 0.2, [osc(1, O.LEVEL)]: 0.35,
        [P.SUB_LEVEL]: 0.84, [P.VOICE_MODE]: 2, [P.GLIDE]: 0.09,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.34, [flt(0, F.RES)]: 0.46, [flt(0, F.DRIVE)]: 0.38, [flt(0, F.ENV_AMT)]: 0.84,
        [env(0, E.ATTACK)]: 0.002, [env(0, E.DECAY)]: 0.38, [env(0, E.SUSTAIN)]: 0.46, [env(0, E.RELEASE)]: 0.18,
        [env(1, E.ATTACK)]: 0.03, [env(1, E.DECAY)]: 0.22, [env(1, E.SUSTAIN)]: 0.06,
      },
      routes: [{ source: MOD_SOURCE.Env2, dest: osc(0, O.MORPH), depth: 0.38 }],
    },
  ),

  // ═══════════════════════════════════════════════════════════════════════════
  // 2. HIP-HOP (Trap, Rage, Drill, G-Funk, Phonk, Boom Bap, Lo-Fi, Cloud Rap)
  // ═══════════════════════════════════════════════════════════════════════════
  mk(
    'Atlanta Dark Trap Bell',
    'Pluck',
    ['trap', 'hiphop', 'bell', 'dark', 'metro'],
    'Haunted metallic FM-glass hybrid bell with quick sinister decay — built for minor-second dark trap melodies.',
    {
      tables: ['fm-metal', 'glass'],
      params: {
        [osc(0, O.MORPH)]: 0.34, [osc(0, O.LEVEL)]: 0.78,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.COARSE)]: st(12), [osc(1, O.MORPH)]: 0.48, [osc(1, O.FINE)]: ct(11), [osc(1, O.LEVEL)]: 0.42,
        [P.ANALOG_DRIFT]: 0.34, [P.UNISON_COUNT]: 0.16, [P.UNISON_DETUNE]: 0.14, [P.UNISON_WIDTH]: 0.76,
        [flt(0, F.CUTOFF)]: 0.64, [flt(0, F.RES)]: 0.22, [flt(0, F.ENV_AMT)]: 0.44,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.48, [env(0, E.SUSTAIN)]: 0.06, [env(0, E.RELEASE)]: 0.46,
        [env(1, E.DECAY)]: 0.26, [env(1, E.SUSTAIN)]: 0.0,
      },
      routes: [{ source: MOD_SOURCE.Env2, dest: osc(0, O.MORPH), depth: -0.28 }],
    },
  ),
  mk(
    'Rage Hyper-Trap Detuned Lead',
    'Lead',
    ['rage', 'trap', 'hiphop', 'hypertrap', 'supersaw'],
    'Blown-out high-energy rage-beat supersaw + pulse stack with aggressive saturation and snappy portamento.',
    {
      tables: ['analog-sweep', 'pulse-pwm'],
      params: {
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 0, [osc(0, O.LEVEL)]: 0.9, [osc(0, O.DRIVE)]: 0.56, [osc(0, O.DRIVE_MODE)]: 1,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MODE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 1, [osc(1, O.PULSE_WIDTH)]: 0.28, [osc(1, O.COARSE)]: st(12), [osc(1, O.LEVEL)]: 0.56,
        [P.UNISON_COUNT]: 0.64, [P.UNISON_DETUNE]: 0.38, [P.UNISON_WIDTH]: 0.96, [P.GLIDE]: 0.05,
        [flt(0, F.CUTOFF)]: 0.88, [flt(0, F.RES)]: 0.24, [flt(0, F.DRIVE)]: 0.58,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.28, [env(0, E.SUSTAIN)]: 0.86, [env(0, E.RELEASE)]: 0.18,
      },
      routes: [{ source: MOD_SOURCE.Macro1, dest: flt(0, F.CUTOFF), depth: 0.4 }],
    },
  ),
  mk(
    'Memphis Phonk Cowbell FM',
    'Pluck',
    ['phonk', 'memphis', 'hiphop', 'cowbell', '808'],
    'Distorted inharmonic 808-style FM cowbell melody synth tuned for dark drift-phonk hooks.',
    {
      tables: ['fm-metal', 'pulse-pwm'],
      params: {
        [osc(0, O.MORPH)]: 0.62, [osc(0, O.LEVEL)]: 0.88, [osc(0, O.DRIVE)]: 0.58, [osc(0, O.DRIVE_MODE)]: 1,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MODE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 1, [osc(1, O.COARSE)]: st(7), [osc(1, O.FINE)]: ct(26), [osc(1, O.LEVEL)]: 0.54,
        [flt(0, F.TYPE)]: 0, [flt(0, F.MODE)]: 1, [flt(0, F.CUTOFF)]: 0.62, [flt(0, F.RES)]: 0.44, [flt(0, F.DRIVE)]: 0.56, [flt(0, F.KEYTRACK)]: 0.85,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.24, [env(0, E.SUSTAIN)]: 0.0, [env(0, E.RELEASE)]: 0.16,
      },
    },
  ),
  mk(
    'West Coast G-Funk Worm Lead',
    'Lead',
    ['gfunk', 'west coast', 'hiphop', 'portamento', 'sine'],
    'Classic Compton high-register gliding sine-triangle worm lead with creamy vibrato fade-in.',
    {
      tables: ['analog-sweep'],
      params: {
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 3, [osc(0, O.LEVEL)]: 0.84, [osc(0, O.DRIVE)]: 0.16, [osc(0, O.DRIVE_MODE)]: 2,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MODE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 2, [osc(1, O.FINE)]: ct(6), [osc(1, O.LEVEL)]: 0.36,
        [P.VOICE_MODE]: 2, [P.GLIDE]: 0.26, [P.ANALOG_DRIFT]: 0.22,
        [flt(0, F.CUTOFF)]: 0.68, [flt(0, F.RES)]: 0.14, [flt(0, F.KEYTRACK)]: 0.85,
        [env(0, E.ATTACK)]: 0.014, [env(0, E.SUSTAIN)]: 0.92, [env(0, E.RELEASE)]: 0.24,
        [lfo(0, L.RATE)]: 0.48, [lfo(0, L.FADE)]: 0.38,
      },
      routes: [
        { source: MOD_SOURCE.Lfo1, dest: osc(0, O.FINE), depth: 0.11 },
        { source: MOD_SOURCE.ModWheel, dest: osc(0, O.FINE), depth: 0.15 },
      ],
    },
  ),
  mk(
    'Drill Sliding Sub 808',
    'Bass',
    ['drill', 'hiphop', '808', 'glide', 'dark'],
    'Snarling UK/NY Drill 808 with long legato octave-slide portamento and saturated upper harmonics that cut on phones.',
    {
      tables: ['fold', 'analog-sweep'],
      params: {
        [osc(0, O.MORPH)]: 0.24, [osc(0, O.LEVEL)]: 0.72, [osc(0, O.DRIVE)]: 0.48, [osc(0, O.DRIVE_MODE)]: 2,
        [P.SUB_LEVEL]: 0.98, [P.SUB_SHAPE]: 3, [P.SUB_OCTAVE]: 0, [P.VOICE_MODE]: 2, [P.GLIDE]: 0.22,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.36, [flt(0, F.RES)]: 0.2, [flt(0, F.DRIVE)]: 0.48,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.68, [env(0, E.SUSTAIN)]: 0.56, [env(0, E.RELEASE)]: 0.28,
      },
      routes: [{ source: MOD_SOURCE.Macro1, dest: osc(0, O.DRIVE), depth: 0.45 }],
    },
  ),
  mk(
    'Boom Bap Dusty Tape Keys',
    'Keys',
    ['boom bap', 'lofi', 'hiphop', 'vintage', 'dusty'],
    'Pitch-drifting 90s SP-1200 sampled electric keys with pink vinyl hiss and warm muffled lowpass.',
    {
      tables: ['glass', 'analog-sweep'],
      params: {
        [osc(0, O.MORPH)]: 0.16, [osc(0, O.LEVEL)]: 0.78, [osc(0, O.DRIVE)]: 0.22, [osc(0, O.DRIVE_MODE)]: 2,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MODE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 2, [osc(1, O.LEVEL)]: 0.44,
        [P.NOISE_LEVEL]: 0.14, [P.NOISE_COLOR]: 1, [P.ANALOG_DRIFT]: 0.68,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.42, [flt(0, F.RES)]: 0.14, [flt(0, F.DRIVE)]: 0.28,
        [env(0, E.ATTACK)]: 0.01, [env(0, E.DECAY)]: 0.52, [env(0, E.SUSTAIN)]: 0.42, [env(0, E.RELEASE)]: 0.34,
        [lfo(0, L.RATE)]: 0.18,
      },
      routes: [
        { source: MOD_SOURCE.Lfo1, dest: osc(0, O.FINE), depth: 0.09 },
        { source: MOD_SOURCE.Velocity, dest: flt(0, F.CUTOFF), depth: 0.24 },
      ],
    },
  ),
  mk(
    'Cloud Rap Ethereal Wash',
    'Pad',
    ['cloud rap', 'trap', 'hiphop', 'dreamy', 'ethereal'],
    'Dreamy high-octave glass and vocal-formant pad that floats effortlessly above heavy 808s.',
    {
      tables: ['formant-vowel', 'glass'],
      params: {
        [osc(0, O.MORPH)]: 0.52, [osc(0, O.LEVEL)]: 0.68,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.COARSE)]: st(12), [osc(1, O.MORPH)]: 0.45, [osc(1, O.LEVEL)]: 0.46,
        [P.UNISON_COUNT]: 0.54, [P.UNISON_DETUNE]: 0.26, [P.UNISON_WIDTH]: 1.0,
        [flt(0, F.CUTOFF)]: 0.56, [flt(0, F.RES)]: 0.18,
        [env(0, E.ATTACK)]: 0.46, [env(0, E.SUSTAIN)]: 0.92, [env(0, E.RELEASE)]: 0.72,
        [lfo(0, L.RATE)]: 0.12,
      },
      routes: [
        { source: MOD_SOURCE.Lfo1, dest: osc(0, O.MORPH), depth: 0.26 },
        { source: MOD_SOURCE.Lfo1, dest: flt(0, F.CUTOFF), depth: 0.14 },
      ],
    },
  ),

  // ═══════════════════════════════════════════════════════════════════════════
  // 3. R&B (Trap Soul, Neo-Soul, 90s R&B, Quiet Storm, Funk-Boogie)
  // ═══════════════════════════════════════════════════════════════════════════
  mk(
    'Trap Soul Underwater Pad',
    'Pad',
    ['trap soul', 'rnb', 'toronto', 'dark', 'moody'],
    'Signature Bryson/OVO-style submerged low-pass pad with velvety sub-warmth and slow dark breathing.',
    {
      tables: ['analog-sweep', 'formant-vowel'],
      params: {
        [osc(0, O.MORPH)]: 0.34, [osc(0, O.LEVEL)]: 0.8,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.16, [osc(1, O.LEVEL)]: 0.5,
        [P.SUB_LEVEL]: 0.38, [P.UNISON_COUNT]: 0.46, [P.UNISON_DETUNE]: 0.2, [P.UNISON_WIDTH]: 0.94, [P.ANALOG_DRIFT]: 0.36,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.28, [flt(0, F.RES)]: 0.16, [flt(0, F.DRIVE)]: 0.2,
        [env(0, E.ATTACK)]: 0.38, [env(0, E.SUSTAIN)]: 0.92, [env(0, E.RELEASE)]: 0.64,
        [lfo(0, L.RATE)]: 0.11,
      },
      routes: [
        { source: MOD_SOURCE.Lfo1, dest: flt(0, F.CUTOFF), depth: 0.12 },
        { source: MOD_SOURCE.ModWheel, dest: flt(0, F.CUTOFF), depth: 0.42 },
      ],
    },
  ),
  mk(
    '90s Quiet Storm Bell Pad',
    'Keys',
    ['90s rnb', 'rnb', 'quiet storm', 'bell', 'lush'],
    'Silky 90s R&B digital crystal tine attack layered seamlessly over a warm chorus triangle bed.',
    {
      tables: ['glass', 'analog-sweep'],
      params: {
        [osc(0, O.MORPH)]: 0.28, [osc(0, O.LEVEL)]: 0.72,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MODE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 2, [osc(1, O.COARSE)]: st(-12), [osc(1, O.LEVEL)]: 0.54,
        [P.UNISON_COUNT]: 0.32, [P.UNISON_DETUNE]: 0.15, [P.UNISON_WIDTH]: 0.92,
        [flt(0, F.CUTOFF)]: 0.68, [flt(0, F.RES)]: 0.1, [flt(0, F.ENV_AMT)]: 0.36,
        [env(0, E.ATTACK)]: 0.015, [env(0, E.DECAY)]: 0.62, [env(0, E.SUSTAIN)]: 0.64, [env(0, E.RELEASE)]: 0.56,
        [env(1, E.DECAY)]: 0.24, [env(1, E.SUSTAIN)]: 0.12,
      },
      routes: [{ source: MOD_SOURCE.Velocity, dest: flt(0, F.CUTOFF), depth: 0.32 }],
    },
  ),
  mk(
    'Neo-Soul Detuned Poly Chords',
    'Keys',
    ['neosoul', 'rnb', 'chords', 'j-dilla', 'warm'],
    'Slightly drunk per-voice drifted analog poly synth voiced for rich m9, m11, and maj9 R&B progressions.',
    {
      tables: ['analog-sweep', 'pulse-pwm'],
      params: {
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 0, [osc(0, O.LEVEL)]: 0.74,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MODE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 1, [osc(1, O.PULSE_WIDTH)]: 0.44, [osc(1, O.FINE)]: ct(9), [osc(1, O.LEVEL)]: 0.58,
        [P.ANALOG_DRIFT]: 0.58, [P.UNISON_COUNT]: 0.22, [P.UNISON_DETUNE]: 0.14, [P.UNISON_WIDTH]: 0.82,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.44, [flt(0, F.RES)]: 0.22, [flt(0, F.DRIVE)]: 0.22, [flt(0, F.ENV_AMT)]: 0.46,
        [env(0, E.ATTACK)]: 0.025, [env(0, E.DECAY)]: 0.52, [env(0, E.SUSTAIN)]: 0.68, [env(0, E.RELEASE)]: 0.44,
        [env(1, E.ATTACK)]: 0.03, [env(1, E.DECAY)]: 0.38, [env(1, E.SUSTAIN)]: 0.18,
        [lfo(0, L.RATE)]: 0.2, [lfo(0, L.PER_VOICE)]: 1,
      },
      routes: [
        { source: MOD_SOURCE.Lfo1, dest: osc(0, O.FINE), depth: 0.06 },
        { source: MOD_SOURCE.Pressure, dest: flt(0, F.CUTOFF), depth: 0.35 },
      ],
    },
  ),
  mk(
    'Boogie Funk Talkbox Bass',
    'Bass',
    ['funk', 'rnb', 'boogie', 'talkbox', 'synth-bass'],
    'Slappy 80s Minneapolis/boogie synth bass blending punchy analog saw with subtle vocal-formant rubberiness.',
    {
      tables: ['analog-sweep', 'formant-vowel'],
      params: {
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 0, [osc(0, O.LEVEL)]: 0.84, [osc(0, O.DRIVE)]: 0.28,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.58, [osc(1, O.LEVEL)]: 0.42,
        [P.SUB_LEVEL]: 0.64, [P.VOICE_MODE]: 2, [P.GLIDE]: 0.07,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.34, [flt(0, F.RES)]: 0.44, [flt(0, F.DRIVE)]: 0.34, [flt(0, F.ENV_AMT)]: 0.84,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.32, [env(0, E.SUSTAIN)]: 0.28, [env(0, E.RELEASE)]: 0.16,
        [env(1, E.DECAY)]: 0.18, [env(1, E.SUSTAIN)]: 0.0,
      },
      routes: [
        { source: MOD_SOURCE.Velocity, dest: flt(0, F.CUTOFF), depth: 0.32 },
        { source: MOD_SOURCE.ModWheel, dest: osc(1, O.MORPH), depth: 0.55 },
      ],
    },
  ),

  // ═══════════════════════════════════════════════════════════════════════════
  // 4. CINEMATIC & ROCK/METAL/NU-METAL CROSS-GENRE
  // ═══════════════════════════════════════════════════════════════════════════
  mk(
    'Sci-Fi Starfield Horizon',
    'Pad',
    ['cinematic', 'sci-fi', 'scoring', 'space', 'wide'],
    'Colossal widescreen sci-fi pad morphing across bloom & glass wavetables with slow celestial stereo drift.',
    {
      tables: ['harmonic-bloom', 'glass', 'formant-vowel'],
      params: {
        [osc(0, O.MORPH)]: 0.46, [osc(0, O.LEVEL)]: 0.72,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.COARSE)]: st(12), [osc(1, O.MORPH)]: 0.38, [osc(1, O.LEVEL)]: 0.44,
        [osc(2, O.ENABLE)]: 1, [osc(2, O.COARSE)]: st(-12), [osc(2, O.MORPH)]: 0.2, [osc(2, O.LEVEL)]: 0.42,
        [P.UNISON_COUNT]: 0.58, [P.UNISON_DETUNE]: 0.24, [P.UNISON_WIDTH]: 1.0,
        [flt(0, F.CUTOFF)]: 0.54, [flt(0, F.RES)]: 0.2,
        [env(0, E.ATTACK)]: 0.62, [env(0, E.SUSTAIN)]: 0.95, [env(0, E.RELEASE)]: 0.8,
        [lfo(0, L.RATE)]: 0.07, [lfo(1, L.RATE)]: 0.11,
      },
      routes: [
        { source: MOD_SOURCE.Lfo1, dest: osc(0, O.MORPH), depth: 0.34 },
        { source: MOD_SOURCE.Lfo2, dest: flt(0, F.CUTOFF), depth: 0.2 },
        { source: MOD_SOURCE.ModWheel, dest: flt(0, F.CUTOFF), depth: 0.48 },
      ],
      spatial: { position: [0, 0.4, -1.8] },
    },
  ),
  mk(
    'Hans Analog Trailer Brass',
    'Lead',
    ['cinematic', 'trailer', 'brass', 'epic', 'scoring'],
    'Earth-shaking cinematic brass synth built for wide unison low fifths and mod-wheel dramatic crescendos.',
    {
      tables: ['reese', 'analog-sweep'],
      params: {
        [osc(0, O.MORPH)]: 0.64, [osc(0, O.LEVEL)]: 0.88, [osc(0, O.DRIVE)]: 0.42, [osc(0, O.DRIVE_MODE)]: 2,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MODE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 0, [osc(1, O.COARSE)]: st(-12), [osc(1, O.FINE)]: ct(10), [osc(1, O.LEVEL)]: 0.72,
        [P.SUB_LEVEL]: 0.72, [P.UNISON_COUNT]: 0.6, [P.UNISON_DETUNE]: 0.3, [P.UNISON_WIDTH]: 0.96, [P.ANALOG_DRIFT]: 0.42,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.42, [flt(0, F.RES)]: 0.22, [flt(0, F.DRIVE)]: 0.46, [flt(0, F.ENV_AMT)]: 0.62,
        [env(0, E.ATTACK)]: 0.14, [env(0, E.DECAY)]: 0.56, [env(0, E.SUSTAIN)]: 0.88, [env(0, E.RELEASE)]: 0.52,
        [env(1, E.ATTACK)]: 0.18, [env(1, E.DECAY)]: 0.48, [env(1, E.SUSTAIN)]: 0.44,
      },
      routes: [
        { source: MOD_SOURCE.ModWheel, dest: flt(0, F.CUTOFF), depth: 0.52 },
        { source: MOD_SOURCE.Pressure, dest: flt(0, F.DRIVE), depth: 0.35 },
      ],
    },
  ),
  mk(
    'Nu-Metal Industrial Synth Riff',
    'Lead',
    ['numetal', 'metal', 'industrial', 'rock', 'aggressive'],
    'Linkin Park / NIN-inspired gritty folded saw-metal lead that cuts cleanly over drop-tuned distorted guitars.',
    {
      tables: ['fold', 'fm-metal'],
      params: {
        [osc(0, O.MORPH)]: 0.58, [osc(0, O.LEVEL)]: 0.88, [osc(0, O.DRIVE)]: 0.62, [osc(0, O.DRIVE_MODE)]: 1,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.42, [osc(1, O.COARSE)]: st(12), [osc(1, O.FINE)]: ct(-12), [osc(1, O.LEVEL)]: 0.48,
        [P.UNISON_COUNT]: 0.34, [P.UNISON_DETUNE]: 0.26, [P.UNISON_WIDTH]: 0.84, [P.GLIDE]: 0.05,
        [flt(0, F.TYPE)]: 0, [flt(0, F.MODE)]: 0, [flt(0, F.CUTOFF)]: 0.72, [flt(0, F.RES)]: 0.38, [flt(0, F.DRIVE)]: 0.58, [flt(0, F.ENV_AMT)]: 0.52,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.34, [env(0, E.SUSTAIN)]: 0.76, [env(0, E.RELEASE)]: 0.2,
      },
      routes: [{ source: MOD_SOURCE.Macro1, dest: osc(0, O.MORPH), depth: 0.45 }],
    },
  ),
  mk(
    'Metalcore Djent Ambient Bed',
    'Atmosphere',
    ['metal', 'numetal', 'djent', 'shoegaze', 'ambient'],
    'Haunting high-octave atmospheric glass-choir wash built to glue heavy chugging riffs and atmospheric breakdowns.',
    {
      tables: ['glass', 'formant-vowel'],
      params: {
        [osc(0, O.MORPH)]: 0.72, [osc(0, O.LEVEL)]: 0.62,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.COARSE)]: st(7), [osc(1, O.MORPH)]: 0.56, [osc(1, O.LEVEL)]: 0.44,
        [P.NOISE_LEVEL]: 0.16, [P.NOISE_COLOR]: 0, [P.UNISON_COUNT]: 0.56, [P.UNISON_DETUNE]: 0.28, [P.UNISON_WIDTH]: 1.0,
        [flt(0, F.TYPE)]: 0, [flt(0, F.MODE)]: 2, [flt(0, F.CUTOFF)]: 0.34, [flt(0, F.RES)]: 0.24, [flt(0, F.MIX)]: 0.7,
        [env(0, E.ATTACK)]: 0.54, [env(0, E.SUSTAIN)]: 0.94, [env(0, E.RELEASE)]: 0.78,
        [lfo(0, L.RATE)]: 0.09,
      },
      routes: [
        { source: MOD_SOURCE.Lfo1, dest: osc(0, O.MORPH), depth: 0.3 },
        { source: MOD_SOURCE.Lfo1, dest: osc(1, O.MORPH), depth: -0.25 },
      ],
    },
  ),

  // ═══════════════════════════════════════════════════════════════════════════
  // 5. CRAZY & FX SECTION (Risers, Drops, Sci-Fi Glitch, Lasers, Horror, Chaos)
  // ═══════════════════════════════════════════════════════════════════════════
  mk(
    'Hyperspace Festival Riser',
    'FX',
    ['fx', 'riser', 'edm', 'build', 'transition'],
    'Multi-bar pitch-climbing hypersaw + white-noise tension sweep timed to explode into the drop.',
    {
      tables: ['harmonic-bloom', 'reese'],
      params: {
        [osc(0, O.MORPH)]: 0.08, [osc(0, O.LEVEL)]: 0.8, [osc(0, O.DRIVE)]: 0.38,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.6, [osc(1, O.LEVEL)]: 0.6,
        [P.NOISE_LEVEL]: 0.46, [P.NOISE_COLOR]: 0,
        [P.UNISON_COUNT]: 0.6, [P.UNISON_DETUNE]: 0.38, [P.UNISON_WIDTH]: 1.0,
        [flt(0, F.CUTOFF)]: 0.16, [flt(0, F.RES)]: 0.58, [flt(0, F.DRIVE)]: 0.4,
        [env(0, E.ATTACK)]: 0.58, [env(0, E.SUSTAIN)]: 1.0, [env(0, E.RELEASE)]: 0.42,
        [env(1, E.ATTACK)]: 0.78, [env(1, E.SUSTAIN)]: 1.0,
        [lfo(0, L.RATE)]: 0.58,
      },
      routes: [
        { source: MOD_SOURCE.Env2, dest: osc(0, O.COARSE), depth: 0.55 },
        { source: MOD_SOURCE.Env2, dest: osc(1, O.COARSE), depth: 0.55 },
        { source: MOD_SOURCE.Env2, dest: flt(0, F.CUTOFF), depth: 0.78 },
        { source: MOD_SOURCE.Env2, dest: osc(0, O.MORPH), depth: 0.85 },
        { source: MOD_SOURCE.Lfo1, dest: osc(0, O.PAN), depth: 0.45 },
      ],
    },
  ),
  mk(
    'Seismic Sub Drop Impact',
    'FX',
    ['fx', 'sub drop', 'impact', 'cinematic', 'metal'],
    'Massive octave-diving sub bomb for metal breakdowns, EDM drops, and film trailer hits.',
    {
      tables: ['analog-sweep', 'fold'],
      params: {
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 3, [osc(0, O.LEVEL)]: 0.94, [osc(0, O.DRIVE)]: 0.44, [osc(0, O.DRIVE_MODE)]: 2,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.35, [osc(1, O.LEVEL)]: 0.35,
        [P.SUB_LEVEL]: 0.96, [P.SUB_OCTAVE]: 0, [P.NOISE_LEVEL]: 0.22, [P.NOISE_COLOR]: 1,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.42, [flt(0, F.RES)]: 0.22, [flt(0, F.DRIVE)]: 0.52,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.82, [env(0, E.SUSTAIN)]: 0.0, [env(0, E.RELEASE)]: 0.5,
        [env(1, E.ATTACK)]: 0.0, [env(1, E.DECAY)]: 0.72, [env(1, E.SUSTAIN)]: 0.0,
      },
      routes: [
        { source: MOD_SOURCE.Env2, dest: osc(0, O.COARSE), depth: 0.42 },
        { source: MOD_SOURCE.Env2, dest: flt(0, F.CUTOFF), depth: 0.48 },
      ],
    },
  ),
  mk(
    'Alien Telemetry Glitch',
    'FX',
    ['fx', 'crazy', 'sci-fi', 'glitch', 'random'],
    'Wild Sample-and-Hold FM radio chatter jumping across pitches, vowels, and resonant filter spikes.',
    {
      tables: ['fm-metal', 'formant-vowel'],
      params: {
        [osc(0, O.MORPH)]: 0.74, [osc(0, O.LEVEL)]: 0.8, [osc(0, O.DRIVE)]: 0.55, [osc(0, O.DRIVE_MODE)]: 3,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.5, [osc(1, O.LEVEL)]: 0.65,
        [flt(0, F.TYPE)]: 0, [flt(0, F.MODE)]: 1, [flt(0, F.CUTOFF)]: 0.56, [flt(0, F.RES)]: 0.86, [flt(0, F.DRIVE)]: 0.52,
        [env(0, E.ATTACK)]: 0.01, [env(0, E.SUSTAIN)]: 0.9, [env(0, E.RELEASE)]: 0.35,
        [lfo(0, L.SHAPE)]: 4, [lfo(0, L.RATE)]: 0.74,
        [lfo(1, L.SHAPE)]: 4, [lfo(1, L.RATE)]: 0.62,
      },
      routes: [
        { source: MOD_SOURCE.Lfo1, dest: osc(0, O.COARSE), depth: 0.52 },
        { source: MOD_SOURCE.Lfo2, dest: flt(0, F.CUTOFF), depth: 0.68 },
        { source: MOD_SOURCE.Lfo1, dest: osc(1, O.MORPH), depth: 0.8 },
        { source: MOD_SOURCE.Lfo2, dest: osc(0, O.PAN), depth: 0.7 },
      ],
    },
  ),
  mk(
    'Laser Siren Sweeper',
    'FX',
    ['fx', 'crazy', 'laser', 'dub', 'edm'],
    'Self-oscillating filter zap + fast downward pitch whip for dub sirens, rave drops, and sci-fi lasers.',
    {
      tables: ['analog-sweep'],
      params: {
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 1, [osc(0, O.PULSE_WIDTH)]: 0.2, [osc(0, O.LEVEL)]: 0.72,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.32, [flt(0, F.RES)]: 0.92, [flt(0, F.DRIVE)]: 0.48,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.46, [env(0, E.SUSTAIN)]: 0.22, [env(0, E.RELEASE)]: 0.32,
        [env(1, E.ATTACK)]: 0.0, [env(1, E.DECAY)]: 0.34, [env(1, E.SUSTAIN)]: 0.0,
        [lfo(0, L.SHAPE)]: 0, [lfo(0, L.RATE)]: 0.68,
      },
      routes: [
        { source: MOD_SOURCE.Env2, dest: osc(0, O.COARSE), depth: 0.78 },
        { source: MOD_SOURCE.Env2, dest: flt(0, F.CUTOFF), depth: 0.65 },
        { source: MOD_SOURCE.Lfo1, dest: osc(0, O.FINE), depth: 0.45 },
      ],
    },
  ),
  mk(
    'Horror Bowed Metal Scrape',
    'FX',
    ['fx', 'horror', 'cinematic', 'crazy', 'dissonant'],
    'Terrifying high-tension inharmonic glass/metal bow scrape that shrieks as you raise the mod wheel.',
    {
      tables: ['fm-metal', 'glass'],
      params: {
        [osc(0, O.MORPH)]: 0.88, [osc(0, O.LEVEL)]: 0.74, [osc(0, O.DRIVE)]: 0.68, [osc(0, O.DRIVE_MODE)]: 3,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.COARSE)]: st(6), [osc(1, O.MORPH)]: 0.82, [osc(1, O.LEVEL)]: 0.66,
        [P.NOISE_LEVEL]: 0.32, [P.NOISE_COLOR]: 0, [P.UNISON_COUNT]: 0.45, [P.UNISON_DETUNE]: 0.56, [P.UNISON_WIDTH]: 1.0,
        [flt(0, F.TYPE)]: 0, [flt(0, F.MODE)]: 1, [flt(0, F.CUTOFF)]: 0.64, [flt(0, F.RES)]: 0.78, [flt(0, F.DRIVE)]: 0.56,
        [env(0, E.ATTACK)]: 0.42, [env(0, E.SUSTAIN)]: 0.96, [env(0, E.RELEASE)]: 0.76,
        [lfo(0, L.SHAPE)]: 4, [lfo(0, L.RATE)]: 0.34,
      },
      routes: [
        { source: MOD_SOURCE.Lfo1, dest: flt(0, F.CUTOFF), depth: 0.38 },
        { source: MOD_SOURCE.ModWheel, dest: osc(0, O.COARSE), depth: 0.32 },
        { source: MOD_SOURCE.ModWheel, dest: flt(0, F.RES), depth: 0.2 },
      ],
    },
  ),
  mk(
    'Quantum Downlifter Meltdown',
    'FX',
    ['fx', 'downlifter', 'crazy', 'transition', 'tape'],
    'Cascading tape-stop pitch meltdown with fluttering stereo wavefold decay for massive post-drop impacts.',
    {
      tables: ['fold', 'reese'],
      params: {
        [osc(0, O.MORPH)]: 0.82, [osc(0, O.LEVEL)]: 0.82, [osc(0, O.DRIVE)]: 0.54,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.74, [osc(1, O.LEVEL)]: 0.62,
        [P.NOISE_LEVEL]: 0.36, [P.NOISE_COLOR]: 1, [P.UNISON_COUNT]: 0.48, [P.UNISON_DETUNE]: 0.44, [P.UNISON_WIDTH]: 1.0,
        [flt(0, F.CUTOFF)]: 0.22, [flt(0, F.RES)]: 0.54,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.84, [env(0, E.SUSTAIN)]: 0.0, [env(0, E.RELEASE)]: 0.6,
        [env(1, E.ATTACK)]: 0.0, [env(1, E.DECAY)]: 0.78, [env(1, E.SUSTAIN)]: 0.0,
        [lfo(0, L.RATE)]: 0.62,
      },
      routes: [
        { source: MOD_SOURCE.Env2, dest: osc(0, O.COARSE), depth: 0.68 },
        { source: MOD_SOURCE.Env2, dest: osc(1, O.COARSE), depth: 0.68 },
        { source: MOD_SOURCE.Env2, dest: flt(0, F.CUTOFF), depth: 0.72 },
        { source: MOD_SOURCE.Lfo1, dest: osc(0, O.MORPH), depth: 0.48 },
      ],
    },
  ),

  // ═══════════════════════════════════════════════════════════════════════════
  // 6. ARPEGGIATED SECTION (Built-In ArpPatch + Step Accents, Ratchets & Param Locks)
  // ═══════════════════════════════════════════════════════════════════════════
  mk(
    'Uplifting Trance 16th Arp',
    'Arp',
    ['arp', 'trance', 'edm', 'euphoric', '16th'],
    'Euphoric 2-octave 16th-note trance arpeggio with accented cutoff parameter locks and wide supersaw pluck.',
    {
      tables: ['analog-sweep', 'glass'],
      params: {
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 0, [osc(0, O.LEVEL)]: 0.84,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.COARSE)]: st(12), [osc(1, O.MORPH)]: 0.32, [osc(1, O.LEVEL)]: 0.42,
        [P.UNISON_COUNT]: 0.44, [P.UNISON_DETUNE]: 0.26, [P.UNISON_WIDTH]: 0.94,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.36, [flt(0, F.RES)]: 0.24, [flt(0, F.ENV_AMT)]: 0.78,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.22, [env(0, E.SUSTAIN)]: 0.04, [env(0, E.RELEASE)]: 0.24,
        [env(1, E.DECAY)]: 0.18, [env(1, E.SUSTAIN)]: 0.0,
      },
      arp: arpSpec({
        order: 'updown', rate: 4, octaves: 2, gate: 0.72,
        pattern: 'xoo^xo.oxoo^xo-r',
        lockParam: flt(0, F.CUTOFF),
        lockCurve: [0.58, 0.34, 0.42, 0.68, 0.52, 0.36, 0.3, 0.46, 0.62, 0.38, 0.48, 0.74, 0.54, 0.4, 0.32, 0.78],
      }),
    },
  ),
  mk(
    'Melodic Techno Hypnotic Arp',
    'Arp',
    ['arp', 'melodic techno', 'edm', 'hypnotic', 'afterlife'],
    'Syncopated spiral-order analog pluck sequence with drifting filter accents that evolve over 16 steps.',
    {
      tables: ['pulse-pwm', 'analog-sweep'],
      params: {
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 1, [osc(0, O.PULSE_WIDTH)]: 0.32, [osc(0, O.LEVEL)]: 0.84,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MODE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 0, [osc(1, O.FINE)]: ct(8), [osc(1, O.LEVEL)]: 0.56,
        [P.ANALOG_DRIFT]: 0.42, [P.UNISON_COUNT]: 0.22, [P.UNISON_DETUNE]: 0.16, [P.UNISON_WIDTH]: 0.78,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.32, [flt(0, F.RES)]: 0.42, [flt(0, F.DRIVE)]: 0.38, [flt(0, F.ENV_AMT)]: 0.74,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.24, [env(0, E.SUSTAIN)]: 0.06, [env(0, E.RELEASE)]: 0.22,
        [env(1, E.DECAY)]: 0.18, [env(1, E.SUSTAIN)]: 0.0,
      },
      arp: arpSpec({
        order: 'spiral', rate: 4, octaves: 2, gate: 0.64, swing: 0.08,
        pattern: 'xo-xo.x-xo-x^o.o',
        lockParam: flt(0, F.CUTOFF),
        lockCurve: [0.46, 0.28, 0.24, 0.54, 0.32, 0.26, 0.62, 0.3, 0.48, 0.3, 0.26, 0.66, 0.72, 0.36, 0.28, 0.42],
      }),
    },
  ),
  mk(
    'Synthwave Outrun Bass Arp',
    'Arp',
    ['arp', 'synthwave', '80s', 'bass', 'outrun'],
    'Relentless 1984 driving 16th-note octave-bouncing saw bass arpeggio straight out of midnight neon cinema.',
    {
      tables: ['analog-sweep'],
      params: {
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 0, [osc(0, O.LEVEL)]: 0.88, [osc(0, O.DRIVE)]: 0.28,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MODE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 1, [osc(1, O.PULSE_WIDTH)]: 0.4, [osc(1, O.COARSE)]: st(-12), [osc(1, O.LEVEL)]: 0.56,
        [P.SUB_LEVEL]: 0.7, [P.VOICE_MODE]: 1, [P.ANALOG_DRIFT]: 0.36,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.34, [flt(0, F.RES)]: 0.32, [flt(0, F.DRIVE)]: 0.34, [flt(0, F.ENV_AMT)]: 0.72,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.22, [env(0, E.SUSTAIN)]: 0.14, [env(0, E.RELEASE)]: 0.14,
        [env(1, E.DECAY)]: 0.16, [env(1, E.SUSTAIN)]: 0.0,
      },
      arp: arpSpec({
        order: 'up', rate: 4, octaves: 2, gate: 0.62,
        pattern: 'xoo^xoo^xoo^xo^o',
        lockParam: flt(0, F.CUTOFF),
        lockCurve: [0.46, 0.3, 0.34, 0.52, 0.44, 0.32, 0.36, 0.56, 0.48, 0.3, 0.34, 0.58, 0.46, 0.36, 0.62, 0.4],
      }),
    },
  ),
  mk(
    'Psytrance Acid 303 Arp',
    'Arp',
    ['arp', 'psytrance', 'acid', 'edm', '303'],
    'Squelching 16th-note resonant acid arpeggio with rapid stepped cutoff accents and ratchet fills.',
    {
      tables: ['analog-sweep', 'fold'],
      params: {
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 0, [osc(0, O.LEVEL)]: 0.86, [osc(0, O.DRIVE)]: 0.46,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.42, [osc(1, O.LEVEL)]: 0.34,
        [P.VOICE_MODE]: 2, [P.GLIDE]: 0.06,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.24, [flt(0, F.RES)]: 0.82, [flt(0, F.DRIVE)]: 0.56, [flt(0, F.ENV_AMT)]: 0.86,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.2, [env(0, E.SUSTAIN)]: 0.18, [env(0, E.RELEASE)]: 0.1,
        [env(1, E.DECAY)]: 0.15, [env(1, E.SUSTAIN)]: 0.0,
      },
      arp: arpSpec({
        order: 'downup', rate: 4, octaves: 2, gate: 0.58,
        pattern: 'x.ox.rxox.ox^r.o',
        lockParam: flt(0, F.CUTOFF),
        lockCurve: [0.52, 0.18, 0.36, 0.68, 0.22, 0.74, 0.3, 0.48, 0.56, 0.2, 0.42, 0.78, 0.64, 0.82, 0.24, 0.4],
      }),
    },
  ),
  mk(
    'Trap Dark Music-Box Arp',
    'Arp',
    ['arp', 'trap', 'hiphop', 'bell', 'dark'],
    'Eerie Atlanta dark-trap bell arpeggio with haunting octave jumps and delicate velocity ghosting.',
    {
      tables: ['fm-metal', 'glass'],
      params: {
        [osc(0, O.MORPH)]: 0.28, [osc(0, O.LEVEL)]: 0.8,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.COARSE)]: st(12), [osc(1, O.MORPH)]: 0.5, [osc(1, O.LEVEL)]: 0.36,
        [P.ANALOG_DRIFT]: 0.38,
        [flt(0, F.CUTOFF)]: 0.62, [flt(0, F.RES)]: 0.2, [flt(0, F.ENV_AMT)]: 0.45,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.36, [env(0, E.SUSTAIN)]: 0.0, [env(0, E.RELEASE)]: 0.38,
      },
      arp: arpSpec({
        order: 'updown', rate: 2, octaves: 2, gate: 0.86, swing: 0.06,
        pattern: 'xo.o^o-ox.o^o.r-',
        lockParam: osc(0, O.MORPH),
        lockCurve: [0.24, 0.34, 0.22, 0.44, 0.56, 0.3, 0.2, 0.38],
      }),
    },
  ),
  mk(
    'Future Bass Crystal Sparkle Arp',
    'Arp',
    ['arp', 'future bass', 'edm', 'pluck', 'bright'],
    'Glistening 16th-note harmonic-glass cascade built to shimmer on top of huge future bass chord stacks.',
    {
      tables: ['glass', 'harmonic-bloom'],
      params: {
        [osc(0, O.MORPH)]: 0.36, [osc(0, O.LEVEL)]: 0.82,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.COARSE)]: st(12), [osc(1, O.MORPH)]: 0.48, [osc(1, O.LEVEL)]: 0.48,
        [P.UNISON_COUNT]: 0.32, [P.UNISON_DETUNE]: 0.18, [P.UNISON_WIDTH]: 0.94,
        [flt(0, F.CUTOFF)]: 0.72, [flt(0, F.RES)]: 0.16, [flt(0, F.ENV_AMT)]: 0.56,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.26, [env(0, E.SUSTAIN)]: 0.0, [env(0, E.RELEASE)]: 0.3,
      },
      arp: arpSpec({
        order: 'spiral', rate: 4, octaves: 3, gate: 0.76,
        pattern: 'xo^oxo.o^oxo-orx',
        lockParam: osc(0, O.MORPH),
        lockCurve: [0.22, 0.38, 0.58, 0.32, 0.44, 0.66, 0.28, 0.5],
      }),
    },
  ),
  mk(
    'Cinematic Action Ostinato Arp',
    'Arp',
    ['arp', 'cinematic', 'action', 'scoring', 'ostinato'],
    'Relentless Hollywood thriller 16th-note pulse engine with strong downbeat accents and dark brass edge.',
    {
      tables: ['reese', 'analog-sweep'],
      params: {
        [osc(0, O.MORPH)]: 0.52, [osc(0, O.LEVEL)]: 0.86, [osc(0, O.DRIVE)]: 0.36,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MODE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 0, [osc(1, O.COARSE)]: st(-12), [osc(1, O.LEVEL)]: 0.62,
        [P.SUB_LEVEL]: 0.56, [P.UNISON_COUNT]: 0.34, [P.UNISON_DETUNE]: 0.22, [P.UNISON_WIDTH]: 0.88,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.36, [flt(0, F.RES)]: 0.26, [flt(0, F.DRIVE)]: 0.42, [flt(0, F.ENV_AMT)]: 0.72,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.22, [env(0, E.SUSTAIN)]: 0.14, [env(0, E.RELEASE)]: 0.18,
        [env(1, E.DECAY)]: 0.16, [env(1, E.SUSTAIN)]: 0.0,
      },
      arp: arpSpec({
        order: 'up', rate: 4, octaves: 2, gate: 0.68,
        pattern: 'x..ox.o.x..ox.oo',
        lockParam: flt(0, F.CUTOFF),
        lockCurve: [0.58, 0.26, 0.28, 0.46, 0.54, 0.28, 0.44, 0.3, 0.62, 0.26, 0.3, 0.48, 0.58, 0.32, 0.5, 0.42],
      }),
    },
  ),
  mk(
    'Neo-Soul Broken Harp Arp',
    'Arp',
    ['arp', 'neosoul', 'rnb', 'keys', 'warm'],
    'Swung 8th-note warm tine-harp arpeggio voiced for lush minor-9th and major-7th R&B intros.',
    {
      tables: ['glass', 'harmonic-bloom'],
      params: {
        [osc(0, O.MORPH)]: 0.18, [osc(0, O.LEVEL)]: 0.8,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.24, [osc(1, O.LEVEL)]: 0.46,
        [P.ANALOG_DRIFT]: 0.34,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.54, [flt(0, F.RES)]: 0.12, [flt(0, F.ENV_AMT)]: 0.38,
        [env(0, E.ATTACK)]: 0.005, [env(0, E.DECAY)]: 0.48, [env(0, E.SUSTAIN)]: 0.16, [env(0, E.RELEASE)]: 0.42,
      },
      arp: arpSpec({
        order: 'played', rate: 2, octaves: 2, gate: 0.92, swing: 0.22,
        pattern: 'xo.o^o-ox.o^o.o-',
      }),
    },
  ),
  mk(
    'Hyperpop Glitch Ratchet Arp',
    'Arp',
    ['arp', 'hyperpop', 'crazy', 'glitch', 'edm'],
    'Hyper-kinetic folded-digital arpeggio bursting with 32nd-note ratchets and wild wavetable morph locks.',
    {
      tables: ['fold', 'fm-metal'],
      params: {
        [osc(0, O.MORPH)]: 0.64, [osc(0, O.LEVEL)]: 0.84, [osc(0, O.DRIVE)]: 0.48,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.COARSE)]: st(12), [osc(1, O.MORPH)]: 0.52, [osc(1, O.LEVEL)]: 0.44,
        [P.UNISON_COUNT]: 0.28, [P.UNISON_DETUNE]: 0.24, [P.UNISON_WIDTH]: 0.92,
        [flt(0, F.CUTOFF)]: 0.8, [flt(0, F.RES)]: 0.36, [flt(0, F.ENV_AMT)]: 0.6,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.18, [env(0, E.SUSTAIN)]: 0.06, [env(0, E.RELEASE)]: 0.16,
      },
      arp: arpSpec({
        order: 'randomWalk', rate: 4, octaves: 3, gate: 0.58,
        pattern: 'xr^or-x^orx^r-ox',
        lockParam: osc(0, O.MORPH),
        lockCurve: [0.3, 0.85, 0.55, 0.92, 0.2, 0.78, 0.45, 0.95],
      }),
    },
  ),
  mk(
    'Progressive House Chord Pluck Arp',
    'Arp',
    ['arp', 'progressive house', 'edm', 'pluck', 'melodic'],
    'Warm Deadmau5/Prydz rolling pluck arpeggio where Macro 1 smoothly opens the whole filter arc.',
    {
      tables: ['analog-sweep'],
      params: {
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 0, [osc(0, O.LEVEL)]: 0.84,
        [P.UNISON_COUNT]: 0.4, [P.UNISON_DETUNE]: 0.22, [P.UNISON_WIDTH]: 0.9, [P.ANALOG_DRIFT]: 0.3,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.28, [flt(0, F.RES)]: 0.2, [flt(0, F.DRIVE)]: 0.28, [flt(0, F.ENV_AMT)]: 0.74,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.28, [env(0, E.SUSTAIN)]: 0.06, [env(0, E.RELEASE)]: 0.26,
        [env(1, E.DECAY)]: 0.22, [env(1, E.SUSTAIN)]: 0.0,
      },
      routes: [{ source: MOD_SOURCE.Macro1, dest: flt(0, F.CUTOFF), depth: 0.62 }],
      arp: arpSpec({
        order: 'up', rate: 4, octaves: 2, gate: 0.78,
        pattern: 'xooxoo^oxooxoo^o',
      }),
    },
  ),
  mk(
    'Industrial Nu-Metal Seq Arp',
    'Arp',
    ['arp', 'numetal', 'industrial', 'metal', 'darksynth'],
    'Mechanical 16th-note distorted industrial sequence designed to lock beneath heavy drop-tuned power chords.',
    {
      tables: ['fold', 'reese'],
      params: {
        [osc(0, O.MORPH)]: 0.6, [osc(0, O.LEVEL)]: 0.86, [osc(0, O.DRIVE)]: 0.58, [osc(0, O.DRIVE_MODE)]: 1,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.52, [osc(1, O.COARSE)]: st(-12), [osc(1, O.LEVEL)]: 0.54,
        [P.SUB_LEVEL]: 0.52,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.38, [flt(0, F.RES)]: 0.44, [flt(0, F.DRIVE)]: 0.56, [flt(0, F.ENV_AMT)]: 0.76,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.2, [env(0, E.SUSTAIN)]: 0.08, [env(0, E.RELEASE)]: 0.14,
      },
      arp: arpSpec({
        order: 'down', rate: 4, octaves: 2, gate: 0.54,
        pattern: 'x-oxx-o.x-oxr-o-',
        lockParam: flt(0, F.CUTOFF),
        lockCurve: [0.64, 0.24, 0.4, 0.56, 0.62, 0.26, 0.34, 0.22],
      }),
    },
  ),
  mk(
    'Ambient Spiral Glass Arp',
    'Arp',
    ['arp', 'ambient', 'cinematic', 'glass', 'evolving'],
    'Hypnotic slow-drifting 8th-note glass spiral arpeggio with shifting stereo shimmer for film scoring.',
    {
      tables: ['glass', 'harmonic-bloom'],
      params: {
        [osc(0, O.MORPH)]: 0.44, [osc(0, O.LEVEL)]: 0.74,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.COARSE)]: st(7), [osc(1, O.MORPH)]: 0.3, [osc(1, O.LEVEL)]: 0.38,
        [P.UNISON_COUNT]: 0.34, [P.UNISON_DETUNE]: 0.16, [P.UNISON_WIDTH]: 1.0,
        [flt(0, F.CUTOFF)]: 0.66, [flt(0, F.RES)]: 0.18,
        [env(0, E.ATTACK)]: 0.02, [env(0, E.DECAY)]: 0.56, [env(0, E.SUSTAIN)]: 0.18, [env(0, E.RELEASE)]: 0.62,
      },
      arp: arpSpec({
        order: 'spiral', rate: 2, octaves: 2, gate: 0.96,
        pattern: 'x.o-o^.-x.o-o^o.',
        lockParam: osc(0, O.MORPH),
        lockCurve: [0.28, 0.42, 0.56, 0.68, 0.52, 0.36, 0.64, 0.48],
      }),
    },
  ),
  mk(
    'IDM Euclidean Chaos Arp',
    'Arp',
    ['arp', 'idm', 'crazy', 'glitch', 'experimental'],
    'Off-kilter 13-step polymetric random-walk FM arpeggio with ratchets and resonant filter-lock fireworks.',
    {
      tables: ['fm-metal', 'formant-vowel'],
      params: {
        [osc(0, O.MORPH)]: 0.52, [osc(0, O.LEVEL)]: 0.82, [osc(0, O.DRIVE)]: 0.36,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.48, [osc(1, O.LEVEL)]: 0.44,
        [flt(0, F.TYPE)]: 0, [flt(0, F.MODE)]: 1, [flt(0, F.CUTOFF)]: 0.5, [flt(0, F.RES)]: 0.64, [flt(0, F.ENV_AMT)]: 0.7,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.DECAY)]: 0.18, [env(0, E.SUSTAIN)]: 0.04, [env(0, E.RELEASE)]: 0.16,
      },
      arp: arpSpec({
        order: 'random', rate: 4, octaves: 3, gate: 0.52,
        pattern: 'x-r.o^-.xr.o^',
        lockParam: flt(0, F.CUTOFF),
        lockCurve: [0.76, 0.25, 0.88, 0.34, 0.62, 0.9, 0.22, 0.54, 0.82, 0.3, 0.7, 0.44, 0.86],
      }),
    },
  ),

  // ═══════════════════════════════════════════════════════════════════════════
  // 7. GATED SECTION (Tempo-Synced 16-Step DSP Motions + NoteFX Gate Rhythm)
  // ═══════════════════════════════════════════════════════════════════════════
  mk(
    'Classic Trance Gate Supersaw',
    'Gated',
    ['gated', 'trance', 'edm', 'supersaw', '16th'],
    'Iconic 2000s Ibiza 16-step trance-gate supersaw — hold any triad and the tempo-synced step gate chops it cleanly.',
    {
      tables: ['analog-sweep', 'pulse-pwm'],
      params: {
        [P.MASTER_GAIN]: 0.04,
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 0, [osc(0, O.LEVEL)]: 0.88,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MODE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 0, [osc(1, O.COARSE)]: st(12), [osc(1, O.LEVEL)]: 0.52,
        [P.UNISON_COUNT]: 0.64, [P.UNISON_DETUNE]: 0.34, [P.UNISON_WIDTH]: 1.0, [P.UNISON_BLEND]: 0.84,
        [flt(0, F.CUTOFF)]: 0.44, [flt(0, F.RES)]: 0.2,
        [env(0, E.ATTACK)]: 0.005, [env(0, E.SUSTAIN)]: 1.0, [env(0, E.RELEASE)]: 0.36,
      },
      motions: gateMotion('onda-gate-trance', 'Trance Gate', [1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0], 4, 0.82, 0.38),
      gate: gSpec(4, 0.78, 'x-xx-x-xx-xx-xx-'),
    },
  ),
  mk(
    'Euro-Trance Euphoric Gate Pad',
    'Gated',
    ['gated', 'trance', 'edm', 'pad', 'euphoric'],
    'Soaring harmonic-bloom + vowel choir pad sliced into an uplifting dotted-16th festival trance gate.',
    {
      tables: ['harmonic-bloom', 'formant-vowel'],
      params: {
        [P.MASTER_GAIN]: 0.08,
        [osc(0, O.MORPH)]: 0.62, [osc(0, O.LEVEL)]: 0.82,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.52, [osc(1, O.COARSE)]: st(12), [osc(1, O.LEVEL)]: 0.44,
        [P.UNISON_COUNT]: 0.56, [P.UNISON_DETUNE]: 0.26, [P.UNISON_WIDTH]: 1.0,
        [flt(0, F.CUTOFF)]: 0.4, [flt(0, F.RES)]: 0.22,
        [env(0, E.ATTACK)]: 0.01, [env(0, E.SUSTAIN)]: 1.0, [env(0, E.RELEASE)]: 0.46,
      },
      motions: gateMotion('onda-gate-euro', 'Euro Gate', [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0], 4, 0.76, 0.34, 0.22),
      gate: gSpec(4, 0.72, 'x--x--x-x-x--xx-'),
    },
  ),
  mk(
    'Melodic Techno Stutter Gate',
    'Gated',
    ['gated', 'melodic techno', 'edm', 'dark', 'stutter'],
    'Hypnotic Afterlife-style dark poly-chord sliced by a driving syncopated 16th-note filter + amp gate.',
    {
      tables: ['analog-sweep', 'fold'],
      params: {
        [P.MASTER_GAIN]: 0.06,
        [osc(0, O.MODE)]: 1, [osc(0, O.ANALOG_SHAPE)]: 0, [osc(0, O.LEVEL)]: 0.84,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.34, [osc(1, O.COARSE)]: st(7), [osc(1, O.LEVEL)]: 0.46,
        [P.UNISON_COUNT]: 0.38, [P.UNISON_DETUNE]: 0.24, [P.UNISON_WIDTH]: 0.9, [P.ANALOG_DRIFT]: 0.38,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.28, [flt(0, F.RES)]: 0.36, [flt(0, F.DRIVE)]: 0.34,
        [env(0, E.ATTACK)]: 0.004, [env(0, E.SUSTAIN)]: 1.0, [env(0, E.RELEASE)]: 0.28,
      },
      motions: gateMotion('onda-gate-mtech', 'Techno Gate', [1, 0.25, 0, 1, 0.4, 0, 1, 0.2, 1, 0, 0.7, 0.2, 1, 0.4, 0.85, 0], 4, 0.78, 0.42),
    },
  ),
  mk(
    'Future Bass Sidechain Chopper',
    'Gated',
    ['gated', 'future bass', 'edm', 'sidechain', 'chords'],
    'Huge supersaw chord wall with built-in half-bar rhythmic swell-and-chop gating — instant festival drop energy.',
    {
      tables: ['analog-sweep', 'glass'],
      params: {
        [P.MASTER_GAIN]: 0.04,
        [osc(0, O.MORPH)]: 0.68, [osc(0, O.LEVEL)]: 0.88,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.COARSE)]: st(12), [osc(1, O.MORPH)]: 0.3, [osc(1, O.LEVEL)]: 0.4,
        [P.UNISON_COUNT]: 0.68, [P.UNISON_DETUNE]: 0.34, [P.UNISON_WIDTH]: 1.0,
        [flt(0, F.CUTOFF)]: 0.36, [flt(0, F.RES)]: 0.16,
        [env(0, E.ATTACK)]: 0.005, [env(0, E.SUSTAIN)]: 1.0, [env(0, E.RELEASE)]: 0.32,
      },
      motions: gateMotion('onda-gate-fbass', 'Future Gate', [0.1, 0.5, 0.95, 1, 0, 0.85, 0, 1, 0.15, 0.6, 1, 1, 0, 1, 0.6, 0], 4, 0.84, 0.46),
    },
  ),
  mk(
    'Cyberpunk Matrix 16th Gate',
    'Gated',
    ['gated', 'cyberpunk', 'darksynth', 'cinematic', 'industrial'],
    'Dystopian folded-reese synth chopped by a tight mechanical 16th-note gate with snarling midrange bite.',
    {
      tables: ['reese', 'fold'],
      params: {
        [P.MASTER_GAIN]: 0.04,
        [osc(0, O.MORPH)]: 0.68, [osc(0, O.LEVEL)]: 0.88, [osc(0, O.DRIVE)]: 0.5, [osc(0, O.DRIVE_MODE)]: 1,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.56, [osc(1, O.COARSE)]: st(-12), [osc(1, O.LEVEL)]: 0.52,
        [P.SUB_LEVEL]: 0.54, [P.UNISON_COUNT]: 0.4, [P.UNISON_DETUNE]: 0.28, [P.UNISON_WIDTH]: 0.88,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.32, [flt(0, F.RES)]: 0.42, [flt(0, F.DRIVE)]: 0.46,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.SUSTAIN)]: 1.0, [env(0, E.RELEASE)]: 0.22,
      },
      motions: gateMotion('onda-gate-cyber', 'Cyber Gate', [1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1], 4, 0.82, 0.4, 0.28),
      gate: gSpec(4, 0.68, 'xx-x-xx-x-xx-x-x'),
    },
  ),
  mk(
    'Dark Cinema Tension Gate',
    'Gated',
    ['gated', 'cinematic', 'thriller', 'tension', 'scoring'],
    'Pulse-pounding Hollywood chase underscore combining low analog strings with a brooding 16th-note pulse gate.',
    {
      tables: ['reese', 'harmonic-bloom'],
      params: {
        [P.MASTER_GAIN]: 0.1,
        [osc(0, O.MORPH)]: 0.4, [osc(0, O.COARSE)]: st(-12), [osc(0, O.LEVEL)]: 0.84,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.48, [osc(1, O.LEVEL)]: 0.54,
        [P.SUB_LEVEL]: 0.64, [P.UNISON_COUNT]: 0.46, [P.UNISON_DETUNE]: 0.26, [P.UNISON_WIDTH]: 0.92,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.24, [flt(0, F.RES)]: 0.3, [flt(0, F.DRIVE)]: 0.32,
        [env(0, E.ATTACK)]: 0.02, [env(0, E.SUSTAIN)]: 1.0, [env(0, E.RELEASE)]: 0.5,
      },
      motions: gateMotion('onda-gate-cinema', 'Tension Pulse', [1, 0.3, 0.55, 0.3, 1, 0.25, 0.7, 0.25, 1, 0.3, 0.55, 0.3, 0.9, 0.65, 0.8, 0.2], 4, 0.74, 0.36),
    },
  ),
  mk(
    'Trap Soul Underwater Gate Pad',
    'Gated',
    ['gated', 'trap soul', 'rnb', 'hiphop', 'moody'],
    'Dreamy low-passed R&B/Trap Soul pad with hypnotic half-time breathing gate pulses for moody late-night hooks.',
    {
      tables: ['formant-vowel', 'analog-sweep'],
      params: {
        [P.MASTER_GAIN]: 0.12,
        [osc(0, O.MORPH)]: 0.34, [osc(0, O.LEVEL)]: 0.82,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.24, [osc(1, O.LEVEL)]: 0.56,
        [P.UNISON_COUNT]: 0.42, [P.UNISON_DETUNE]: 0.18, [P.UNISON_WIDTH]: 0.92,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.24, [flt(0, F.RES)]: 0.16,
        [env(0, E.ATTACK)]: 0.04, [env(0, E.SUSTAIN)]: 1.0, [env(0, E.RELEASE)]: 0.52,
      },
      motions: gateMotion('onda-gate-tsoul', 'Soul Breath', [1, 0.75, 0.2, 0.9, 0.6, 0.15, 0.85, 0.3, 1, 0.8, 0.2, 0.7, 0.95, 0.5, 0.15, 0.4], 4, 0.68, 0.24, 0.18),
    },
  ),
  mk(
    'UKG 2-Step Shuffle Gate Organ',
    'Gated',
    ['gated', 'ukg', 'garage', 'house', 'edm'],
    'Bouncy UK Garage organ-chord synth chopped into an infectious skippy 2-step rhythmic gate.',
    {
      tables: ['harmonic-bloom', 'pulse-pwm'],
      params: {
        [P.MASTER_GAIN]: 0.04,
        [osc(0, O.MORPH)]: 0.34, [osc(0, O.LEVEL)]: 0.84,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.COARSE)]: st(12), [osc(1, O.MORPH)]: 0.26, [osc(1, O.LEVEL)]: 0.48,
        [P.UNISON_COUNT]: 0.26, [P.UNISON_DETUNE]: 0.16, [P.UNISON_WIDTH]: 0.82,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.4, [flt(0, F.RES)]: 0.26,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.SUSTAIN)]: 1.0, [env(0, E.RELEASE)]: 0.24,
      },
      motions: gateMotion('onda-gate-ukg', '2-Step Gate', [1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0], 4, 0.82, 0.34),
      gate: gSpec(4, 0.64, 'x--x--x--x--x-x-'),
    },
  ),
  mk(
    'Psytrance Triplet Gate Acid',
    'Gated',
    ['gated', 'psytrance', 'edm', 'acid', 'triplet'],
    'Rolling 12-step triplet psytrance gate slamming a resonant FM-acid pad through ecstatic filter swells.',
    {
      tables: ['fm-metal', 'analog-sweep'],
      params: {
        [P.MASTER_GAIN]: 0.04,
        [osc(0, O.MORPH)]: 0.46, [osc(0, O.LEVEL)]: 0.84, [osc(0, O.DRIVE)]: 0.36,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MODE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 0, [osc(1, O.LEVEL)]: 0.56,
        [P.UNISON_COUNT]: 0.32, [P.UNISON_DETUNE]: 0.24, [P.UNISON_WIDTH]: 0.9,
        [flt(0, F.TYPE)]: 1, [flt(0, F.CUTOFF)]: 0.3, [flt(0, F.RES)]: 0.62, [flt(0, F.DRIVE)]: 0.44,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.SUSTAIN)]: 1.0, [env(0, E.RELEASE)]: 0.22,
      },
      motions: gateMotion('onda-gate-psy', 'Triplet Gate', [1, 0, 1, 1, 0, 1, 0, 1, 1, 1, 0, 1], 4, 0.82, 0.46, 0.32),
      gate: gSpec(3, 0.68, 'x-xx-x-xxx-x'),
    },
  ),
  mk(
    'Industrial Nu-Metal Noise Gate',
    'Gated',
    ['gated', 'numetal', 'metal', 'industrial', 'crazy'],
    'Brutal stutter-gated metal synth wall with metallic fold harmonics and razor-sharp rhythmic cutouts.',
    {
      tables: ['fold', 'fm-metal'],
      params: {
        [P.MASTER_GAIN]: 0.02,
        [osc(0, O.MORPH)]: 0.72, [osc(0, O.LEVEL)]: 0.9, [osc(0, O.DRIVE)]: 0.68, [osc(0, O.DRIVE_MODE)]: 1,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.58, [osc(1, O.COARSE)]: st(-12), [osc(1, O.LEVEL)]: 0.64,
        [P.NOISE_LEVEL]: 0.2, [P.NOISE_COLOR]: 0, [P.UNISON_COUNT]: 0.42, [P.UNISON_DETUNE]: 0.32, [P.UNISON_WIDTH]: 0.88,
        [flt(0, F.CUTOFF)]: 0.42, [flt(0, F.RES)]: 0.46, [flt(0, F.DRIVE)]: 0.58,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.SUSTAIN)]: 1.0, [env(0, E.RELEASE)]: 0.18,
      },
      motions: gateMotion('onda-gate-numetal', 'Chug Gate', [1, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 0], 4, 0.86, 0.44, 0.36),
      gate: gSpec(4, 0.74, 'xx-xx--xx-x-xxx-'),
    },
  ),
  mk(
    'Ambient Polyrhythm Shimmer Gate',
    'Gated',
    ['gated', 'ambient', 'cinematic', 'glass', 'polyrhythm'],
    'Ethereal 7-step polymetric glass-choir gate that drifts gently across barlines for lush electronic and film beds.',
    {
      tables: ['glass', 'formant-vowel'],
      params: {
        [P.MASTER_GAIN]: 0.14,
        [osc(0, O.MORPH)]: 0.54, [osc(0, O.LEVEL)]: 0.76,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.COARSE)]: st(12), [osc(1, O.MORPH)]: 0.44, [osc(1, O.LEVEL)]: 0.46,
        [P.UNISON_COUNT]: 0.48, [P.UNISON_DETUNE]: 0.2, [P.UNISON_WIDTH]: 1.0,
        [flt(0, F.CUTOFF)]: 0.48, [flt(0, F.RES)]: 0.2,
        [env(0, E.ATTACK)]: 0.06, [env(0, E.SUSTAIN)]: 1.0, [env(0, E.RELEASE)]: 0.68,
      },
      motions: gateMotion('onda-gate-poly', 'Poly Shimmer', [1, 0.4, 0, 0.9, 0.3, 0.8, 0], 3.5, 0.7, 0.3, 0.26),
    },
  ),
  mk(
    'Glitch Formant Stutter Gate',
    'Gated',
    ['gated', 'crazy', 'glitch', 'edm', 'formant'],
    'Wild hyper-chopped talking vowel synth cycling through 16 stuttering formant levels at 32nd-note speed.',
    {
      tables: ['formant-vowel', 'fold'],
      params: {
        [P.MASTER_GAIN]: 0.02,
        [osc(0, O.MORPH)]: 0.25, [osc(0, O.LEVEL)]: 0.88, [osc(0, O.DRIVE)]: 0.46,
        [osc(1, O.ENABLE)]: 1, [osc(1, O.MORPH)]: 0.54, [osc(1, O.LEVEL)]: 0.48,
        [P.UNISON_COUNT]: 0.3, [P.UNISON_DETUNE]: 0.22, [P.UNISON_WIDTH]: 0.92,
        [flt(0, F.CUTOFF)]: 0.46, [flt(0, F.RES)]: 0.42,
        [env(0, E.ATTACK)]: 0.0, [env(0, E.SUSTAIN)]: 1.0, [env(0, E.RELEASE)]: 0.2,
      },
      motions: gateMotion('onda-gate-glitch', 'Formant Stutter', [1, 0, 1, 0, 0.8, 0.9, 0, 1, 0, 0.7, 1, 0, 1, 1, 0, 0.85], 2, 0.84, 0.36, 0.68),
      gate: gSpec(8, 0.62, 'x-x-xx-x-xx-xx-x'),
    },
  ),
];
