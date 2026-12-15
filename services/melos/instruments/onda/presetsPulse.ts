// ONDA — "Discovered by Pulse" custom synth presets distilled from the Apex Elohim & Noir Rodeo study
// (docs/pulse/APEX_ELOHIM_STUDY.md). Strictly zero hidden noise floors (NOISE_LEVEL=0, Air Grain 1102=0).

import { E, F, MOD_SOURCE, O, P, env, flt, osc } from './params';
import { DEFAULT_MACROS, newPatch, type OndaPatch } from './patch';
import { defaultStep, type ArpPatch } from '../../arp';

const PULSE_CATEGORY = 'Discovered by Pulse';

function mkPulse(
  name: string,
  tags: string[],
  description: string,
  b: {
    tables?: string[];
    params: Record<number, number>;
    routes?: OndaPatch['routes'];
    arp?: Partial<ArpPatch>;
  },
): OndaPatch {
  const p = newPatch(name, PULSE_CATEGORY);
  p.tags = [...tags, 'pulse', 'discovered-by-pulse'];
  p.author = 'Pulse 8.3';
  p.description = description;
  if (b.tables) p.tables = b.tables;
  p.params = {
    [P.NOISE_LEVEL]: 0,
    1102: 0,
    ...b.params,
  };
  if (b.routes) p.routes = b.routes;
  if (b.arp) p.arp = b.arp;
  p.macros = DEFAULT_MACROS.map((m) => ({ ...m }));
  return p;
}

const phrygian16Arp: Partial<ArpPatch> = {
  enabled: true,
  order: 'up',
  rate: 4,
  octaves: 2,
  gate: 0.62,
  swing: 0.04,
  length: 8,
  steps: [120, 86, 108, 78, 116, 84, 112, 92].map((velocity, i) => ({
    ...defaultStep(),
    on: true,
    velocity,
    gate: i % 2 === 0 ? 0.68 : 0.48,
    octave: i === 6 ? 1 : 0,
  })),
  latch: false,
  seed: 0x91e7,
};

export const ONDA_PULSE_PRESETS: OndaPatch[] = [
  mkPulse(
    'Pulse Phrygian Oud Arp',
    ['arp', 'pluck', 'edm', 'cinematic', 'ritual', 'oud', 'racing'],
    'Crisp hypnotic 16th-note plucked Middle-Eastern/acid racing ostinato — sweeps energy via filter cutoff without white-noise buildup.',
    {
      tables: ['analog-sweep'],
      params: {
        [osc(0, O.MORPH)]: 0.44,
        [osc(0, O.LEVEL)]: 0.88,
        [P.SUB_LEVEL]: 0.0,
        [P.UNISON_COUNT]: 0.16,
        [P.UNISON_DETUNE]: 0.14,
        [P.UNISON_WIDTH]: 0.58,
        [flt(0, F.TYPE)]: 0,
        [flt(0, F.CUTOFF)]: 0.52,
        [flt(0, F.RES)]: 0.34,
        [flt(0, F.DRIVE)]: 0.24,
        [flt(0, F.ENV_AMT)]: 0.64,
        [env(0, E.ATTACK)]: 0.002,
        [env(0, E.DECAY)]: 0.24,
        [env(0, E.SUSTAIN)]: 0.06,
        [env(0, E.RELEASE)]: 0.16,
        [env(1, E.ATTACK)]: 0.002,
        [env(1, E.DECAY)]: 0.18,
        [env(1, E.SUSTAIN)]: 0.04,
      },
      routes: [{ source: MOD_SOURCE.Macro1, dest: flt(0, F.CUTOFF), depth: 0.55 }],
      arp: phrygian16Arp,
    },
  ),
  mkPulse(
    'Pulse Rodeo Warning Stabs',
    ['stab', 'brass', 'edm', 'club', 'footwork', 'ghettotech'],
    'Razor-tight club horn-synth warning stabs engineered to slice cleanly across micro-silence pockets and stereo-bouncing claps.',
    {
      tables: ['analog-sweep'],
      params: {
        [osc(0, O.MORPH)]: 0.70,
        [osc(0, O.LEVEL)]: 0.90,
        [P.SUB_LEVEL]: 0.18,
        [P.UNISON_COUNT]: 0.40,
        [P.UNISON_DETUNE]: 0.24,
        [P.UNISON_WIDTH]: 0.78,
        [P.UNISON_BLEND]: 0.76,
        [flt(0, F.TYPE)]: 0,
        [flt(0, F.CUTOFF)]: 0.60,
        [flt(0, F.RES)]: 0.22,
        [flt(0, F.DRIVE)]: 0.36,
        [flt(0, F.ENV_AMT)]: 0.58,
        [env(0, E.ATTACK)]: 0.005,
        [env(0, E.DECAY)]: 0.28,
        [env(0, E.SUSTAIN)]: 0.20,
        [env(0, E.RELEASE)]: 0.16,
        [env(1, E.ATTACK)]: 0.004,
        [env(1, E.DECAY)]: 0.22,
        [env(1, E.SUSTAIN)]: 0.10,
      },
      routes: [{ source: MOD_SOURCE.Macro1, dest: flt(0, F.CUTOFF), depth: 0.45 }],
    },
  ),
  mkPulse(
    'Pulse Velvet Noir Strings',
    ['strings', 'pad', 'cinematic', 'sultry', 'noir', 'rnb'],
    'Lush, seductive cinema string bed with slow velvet bloom and clean mid-high voicing that leaves the upright bass and sub untouched.',
    {
      tables: ['harmonic-bloom'],
      params: {
        [osc(0, O.MORPH)]: 0.48,
        [osc(0, O.LEVEL)]: 0.84,
        [P.SUB_LEVEL]: 0.0,
        [P.UNISON_COUNT]: 0.46,
        [P.UNISON_DETUNE]: 0.20,
        [P.UNISON_WIDTH]: 0.90,
        [P.UNISON_BLEND]: 0.82,
        [flt(0, F.TYPE)]: 0,
        [flt(0, F.CUTOFF)]: 0.64,
        [flt(0, F.RES)]: 0.14,
        [flt(0, F.DRIVE)]: 0.14,
        [flt(0, F.ENV_AMT)]: 0.24,
        [env(0, E.ATTACK)]: 0.32,
        [env(0, E.DECAY)]: 0.54,
        [env(0, E.SUSTAIN)]: 0.86,
        [env(0, E.RELEASE)]: 0.46,
        [env(1, E.ATTACK)]: 0.36,
        [env(1, E.DECAY)]: 0.60,
        [env(1, E.SUSTAIN)]: 0.72,
      },
      routes: [{ source: MOD_SOURCE.Macro1, dest: flt(0, F.CUTOFF), depth: 0.4 }],
    },
  ),
];
