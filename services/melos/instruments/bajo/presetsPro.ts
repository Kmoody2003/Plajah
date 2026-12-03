import { defaultStep, type ArpOrder, type ArpPatch } from '../../arp';
import { P, O, F, E, osc, flt, env, S, T, W, G, SC, SP, RV, MONO_BELOW, scorch } from './params';
import type { BajoMacro, BajoPreset } from './presets';

const arpPattern = (
  order: ArpOrder,
  rate: number,
  octaves: number,
  gate: number,
  swing: number,
  pat?: Array<{ on?: boolean; vel?: number; oct?: number; ratchet?: number }>,
): Partial<ArpPatch> => {
  const steps = pat?.length
    ? pat.map((s) => ({
        ...defaultStep(),
        on: s.on ?? true,
        velocity: s.vel ?? 104,
        octave: s.oct ?? 0,
        ratchet: s.ratchet ?? 1,
      }))
    : Array.from({ length: 8 }, () => defaultStep());
  return { enabled: true, order, rate, octaves, gate, swing, length: steps.length, steps };
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const cut = (hz: number) => clamp01(Math.log(hz / 20) / Math.log(1000));
const sec = (t: number) => clamp01(Math.cbrt(Math.max(0, t - 0.001) / 12));
const semi = (n: number) => clamp01(0.5 + n / 48);
const bi = (v: number) => clamp01(0.5 + v / 2);
const subHz = (hz: number) => clamp01((hz - 30) / 270);
const monoHz = (hz: number) => clamp01((hz - 20) / 300);
const ecMs = (ms: number) => clamp01((ms - 40) / 860);

const lane = (s: string): number[] => {
  const out: number[] = [];
  for (let i = 0; i < 16; i++) out.push(Math.max(0, '0123456789abc'.indexOf(s[i] ?? '6')));
  return out;
};
const grid = (rows: [string, string, string, string]): number[][] =>
  rows.map((r) => Array.from({ length: 16 }, (_, i) => (r[i] === '1' ? 1 : 0)));
const pd = (id: number, lo: number, hi: number) => ({ id, lo, hi });
const wt = (slot: number, morph: number): Record<number, number> => ({
  [osc(slot, O.ENABLE)]: 1,
  [osc(slot, O.MODE)]: 0,
  [osc(slot, O.MORPH)]: clamp01(morph),
});

const TBL = {
  analog: 'bajo-analog',
  reese: 'bajo-reese',
  growl: 'bajo-growl',
  fold: 'bajo-fold',
  metal: 'bajo-metal',
} as const;

const base = (): Record<number, number> => ({
  [P.MASTER_GAIN]: 0.7,
  [P.VOICE_MODE]: 1,
  [P.GLIDE]: 0.02,
  [P.UNISON_COUNT]: 0,
  [P.UNISON_DETUNE]: 0.15,
  [P.UNISON_WIDTH]: 0.5,
  [osc(0, O.ENABLE)]: 1,
  [osc(0, O.MODE)]: 1,
  [osc(0, O.ANALOG_SHAPE)]: 0,
  [osc(0, O.LEVEL)]: 0.8,
  [osc(0, O.COARSE)]: semi(0),
  [osc(1, O.ENABLE)]: 0,
  [osc(1, O.MODE)]: 1,
  [osc(1, O.ANALOG_SHAPE)]: 0,
  [osc(1, O.LEVEL)]: 0,
  [osc(1, O.COARSE)]: semi(0),
  [osc(1, O.FINE)]: 0.5,
  [P.SUB_LEVEL]: 0.5,
  [P.SUB_SHAPE]: 3,
  [P.SUB_OCTAVE]: 0,
  [P.NOISE_LEVEL]: 0,
  [flt(0, F.ENABLE)]: 1,
  [flt(0, F.TYPE)]: 0,
  [flt(0, F.CUTOFF)]: cut(900),
  [flt(0, F.RES)]: 0.15,
  [flt(0, F.ENV_AMT)]: bi(0.3),
  [flt(0, F.KEYTRACK)]: 0.25,
  [flt(0, F.DRIVE)]: 0.2,
  [env(0, E.ATTACK)]: sec(0.004),
  [env(0, E.DECAY)]: sec(0.5),
  [env(0, E.SUSTAIN)]: 0.85,
  [env(0, E.RELEASE)]: sec(0.25),
  [env(1, E.ATTACK)]: sec(0.002),
  [env(1, E.DECAY)]: sec(0.3),
  [env(1, E.SUSTAIN)]: 0.4,
  [env(1, E.RELEASE)]: sec(0.25),
  [SC.SAFE]: 1,
  [SC.SUB]: subHz(95),
  [MONO_BELOW]: monoHz(120),
});

const mk = (
  id: string,
  name: string,
  genre: string,
  family: 'synth' | 'phys',
  description: string,
  params: Record<number, number>,
  macros: Record<BajoMacro, number>,
  extra?: {
    lane?: number[];
    grid?: number[][];
    tables?: string[];
    padX?: Array<{ id: number; lo: number; hi: number }>;
    padY?: Array<{ id: number; lo: number; hi: number }>;
    arp?: Partial<ArpPatch>;
  },
): BajoPreset => ({
  id,
  name,
  genre,
  family,
  description,
  params: { ...base(), ...params },
  macros,
  tables: extra?.tables,
  lane: extra?.lane,
  grid: extra?.grid,
  padX: extra?.padX,
  padY: extra?.padY,
  arp: extra?.arp,
});

/**
 * 56 production-ready BAJO presets covering EDM, Hip-Hop, R&B,
 * Rock/Metal/Nu-Metal, Cinematic, 4-band Ghost Gated Bass, Arpeggiated Bass, and Crazy & FX.
 */
export const BAJO_PRO_PRESETS: BajoPreset[] = [
  // ── EDM & Club ─────────────────────────────────────────────────────────────
  mk('tech-house-rubber-roller', 'Tech House Rubber Roller', 'House', 'synth',
    'Punchy square+saw mono bass with crisp 110ms filter snap and tight mono sub floor.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 1, [osc(0, O.PULSE_WIDTH)]: 0.44, [osc(0, O.LEVEL)]: 0.82,
      [osc(1, O.ENABLE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 0, [osc(1, O.LEVEL)]: 0.46,
      [P.SUB_LEVEL]: 0.78, [flt(0, F.CUTOFF)]: cut(260), [flt(0, F.RES)]: 0.28, [flt(0, F.ENV_AMT)]: bi(0.76), [flt(0, F.DRIVE)]: 0.44,
      [env(0, E.ATTACK)]: sec(0.001), [env(0, E.DECAY)]: sec(0.24), [env(0, E.SUSTAIN)]: 0.22, [env(0, E.RELEASE)]: sec(0.08),
      [env(1, E.DECAY)]: sec(0.11), [env(1, E.SUSTAIN)]: 0.04,
      [scorch(0, SC.ALG)]: 1, [scorch(0, SC.DRIVE)]: 0.34, [SC.SUB]: subHz(90), [MONO_BELOW]: monoHz(130),
    },
    { weight: 0.78, grit: 0.36, wobble: 0, space: 0.04 }),

  mk('deep-house-warm-organ', 'Deep House Warm Sub Organ', 'House', 'synth',
    'Classic 90s deep-house M1-style hollow fifth harmonic over a buttery locked sine sub.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 2, [osc(0, O.LEVEL)]: 0.74,
      [osc(1, O.ENABLE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 3, [osc(1, O.COARSE)]: semi(19), [osc(1, O.LEVEL)]: 0.36,
      [P.SUB_LEVEL]: 0.82, [flt(0, F.CUTOFF)]: cut(640), [flt(0, F.RES)]: 0.18, [flt(0, F.ENV_AMT)]: bi(0.62),
      [env(0, E.ATTACK)]: sec(0.001), [env(0, E.DECAY)]: sec(0.28), [env(0, E.SUSTAIN)]: 0.16, [env(0, E.RELEASE)]: sec(0.12),
      [env(1, E.DECAY)]: sec(0.14), [env(1, E.SUSTAIN)]: 0.08,
      [SP.CH_ON]: 1, [SP.CH_MIX]: 0.18, [RV.MIX]: 0.08,
    },
    { weight: 0.8, grit: 0.18, wobble: 0, space: 0.14 }),

  mk('melodic-techno-warehouse', 'Melodic Techno Warehouse Pulse', 'Techno', 'synth',
    'Dark saturated Reese-saw low-end with brooding midrange bite built for Berlin peak-time rooms.',
    {
      ...wt(0, 0.42), [P.UNISON_COUNT]: 0.22, [P.UNISON_DETUNE]: 0.24, [P.UNISON_WIDTH]: 0.65,
      [P.SUB_LEVEL]: 0.82, [flt(0, F.CUTOFF)]: cut(340), [flt(0, F.RES)]: 0.34, [flt(0, F.ENV_AMT)]: bi(0.68), [flt(0, F.DRIVE)]: 0.56,
      [env(0, E.DECAY)]: sec(0.32), [env(0, E.SUSTAIN)]: 0.42, [env(0, E.RELEASE)]: sec(0.14),
      [env(1, E.DECAY)]: sec(0.18), [env(1, E.SUSTAIN)]: 0.1,
      [scorch(0, SC.ALG)]: 9, [scorch(0, SC.DRIVE)]: 0.48, [SC.SUB]: subHz(100), [MONO_BELOW]: monoHz(140),
      [RV.SIZE]: 0.56, [RV.MIX]: 0.14,
    },
    { weight: 0.82, grit: 0.54, wobble: 0, space: 0.18 },
    { tables: [TBL.reese] }),

  mk('acid-303-scorched-squelch', 'Acid 303 Scorched Squelch', 'Techno', 'synth',
    'High-Q legato 303 sawtooth slammed through diode Scorch with sub-safe low-end preservation.',
    {
      [P.VOICE_MODE]: 2, [P.GLIDE]: 0.1, [osc(0, O.ANALOG_SHAPE)]: 0, [P.SUB_LEVEL]: 0.48,
      [flt(0, F.CUTOFF)]: cut(220), [flt(0, F.RES)]: 0.84, [flt(0, F.ENV_AMT)]: bi(0.92), [flt(0, F.DRIVE)]: 0.66,
      [env(0, E.DECAY)]: sec(0.26), [env(0, E.SUSTAIN)]: 0.24, [env(0, E.RELEASE)]: sec(0.08),
      [env(1, E.DECAY)]: sec(0.19), [env(1, E.SUSTAIN)]: 0.04,
      [scorch(0, SC.ALG)]: 2, [scorch(0, SC.DRIVE)]: 0.62, [SC.SUB]: subHz(110), [SP.DL_ON]: 1, [SP.DL_DIV]: 7, [SP.DL_MIX]: 0.18,
    },
    { weight: 0.64, grit: 0.68, wobble: 0, space: 0.18 }),

  mk('trance-rolling-saw', 'Uplifting Trance Rolling Saw', 'Trance', 'synth',
    'Laser-tight 16th-note trance rolling bassline with crisp transient click and massive clean sub.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 0, [osc(1, O.ENABLE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 0, [osc(1, O.FINE)]: 0.54, [osc(1, O.LEVEL)]: 0.52,
      [P.SUB_LEVEL]: 0.74, [flt(0, F.CUTOFF)]: cut(200), [flt(0, F.RES)]: 0.24, [flt(0, F.ENV_AMT)]: bi(0.84), [flt(0, F.DRIVE)]: 0.34,
      [env(0, E.ATTACK)]: sec(0.001), [env(0, E.DECAY)]: sec(0.18), [env(0, E.SUSTAIN)]: 0.2, [env(0, E.RELEASE)]: sec(0.05),
      [env(1, E.DECAY)]: sec(0.11), [env(1, E.SUSTAIN)]: 0.04,
      [scorch(0, SC.ALG)]: 0, [scorch(0, SC.DRIVE)]: 0.28, [SC.SUB]: subHz(95), [MONO_BELOW]: monoHz(140),
    },
    { weight: 0.78, grit: 0.32, wobble: 0, space: 0.05 }),

  mk('psytrance-142-machinegun', 'Psytrance 142 Machine Gun', 'Trance', 'synth',
    'Surgical phase-locked mono sawtooth with ultra-short 75ms filter pluck engineered for 142 BPM K-B-B-B rolls.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 0, [osc(0, O.LEVEL)]: 0.92, [P.SUB_LEVEL]: 0.62,
      [flt(0, F.CUTOFF)]: cut(165), [flt(0, F.RES)]: 0.42, [flt(0, F.ENV_AMT)]: bi(0.96), [flt(0, F.DRIVE)]: 0.36,
      [env(0, E.ATTACK)]: sec(0.001), [env(0, E.DECAY)]: sec(0.12), [env(0, E.SUSTAIN)]: 0.14, [env(0, E.RELEASE)]: sec(0.03),
      [env(1, E.DECAY)]: sec(0.075), [env(1, E.SUSTAIN)]: 0.02,
      [scorch(0, SC.ALG)]: 9, [scorch(0, SC.DRIVE)]: 0.24, [SC.SUB]: subHz(85), [MONO_BELOW]: monoHz(160),
    },
    { weight: 0.74, grit: 0.28, wobble: 0, space: 0 }),

  mk('tearout-ruin-growl', 'Tearout Ruin Monster', 'Dubstep', 'synth',
    'Violent Fold + Ruin Scorch stages ripping a Throat formant growl above a surgically clean 90 Hz sub.',
    {
      ...wt(0, 0.76), ...wt(1, 0.64), [osc(1, O.LEVEL)]: 0.72, [osc(1, O.COARSE)]: semi(-12),
      [P.SUB_LEVEL]: 0.88, [P.VOICE_MODE]: 2, [P.GLIDE]: 0.08,
      [flt(0, F.CUTOFF)]: cut(480), [flt(0, F.RES)]: 0.58, [flt(0, F.DRIVE)]: 0.74,
      [T.AMOUNT]: 0.72, [T.VOWEL]: 0.42, [T.Q]: 0.64,
      [W.ENABLE]: 1, [W.SHAPE]: 6, [W.SMOOTH]: 0.04, [W.DEST1]: 2, [W.DEPTH1]: 0.88, [W.DEST2]: 0, [W.DEPTH2]: 0.72,
      [scorch(0, SC.ALG)]: 4, [scorch(0, SC.DRIVE)]: 0.68,
      [scorch(1, SC.ALG)]: 5, [scorch(1, SC.DRIVE)]: 0.58, [scorch(1, SC.MIX)]: 0.78,
      [SC.FOCUS]: bi(0.62), [SC.SUB]: subHz(90), [RV.SIZE]: 0.42, [RV.MIX]: 0.12,
    },
    { weight: 0.86, grit: 0.84, wobble: 0.9, space: 0.16 },
    { tables: [TBL.growl, TBL.metal], lane: lane('6699bb996688cc66'), padX: [pd(T.VOWEL, 0.05, 0.95)], padY: [pd(scorch(1, SC.DRIVE), 0.15, 0.9)] }),

  mk('riddim-vowel-chop', 'Riddim Metallic Vowel Chop', 'Dubstep', 'synth',
    'Aggressive square+metal formant chop locked to a bouncing quarter/eighth triplet wobble lane.',
    {
      ...wt(0, 0.62), [osc(1, O.ENABLE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 1, [osc(1, O.PULSE_WIDTH)]: 0.28, [osc(1, O.LEVEL)]: 0.64,
      [P.SUB_LEVEL]: 0.78, [flt(0, F.CUTOFF)]: cut(620), [flt(0, F.RES)]: 0.66, [flt(0, F.DRIVE)]: 0.64,
      [T.AMOUNT]: 0.68, [T.VOWEL]: 0.62, [T.Q]: 0.68,
      [W.ENABLE]: 1, [W.SHAPE]: 8, [W.SMOOTH]: 0.02, [W.DEST1]: 0, [W.DEPTH1]: 0.92, [W.DEST2]: 2, [W.DEPTH2]: 0.64,
      [scorch(0, SC.ALG)]: 6, [scorch(0, SC.DRIVE)]: 0.54, [scorch(1, SC.ALG)]: 1, [scorch(1, SC.DRIVE)]: 0.48,
      [SC.SUB]: subHz(95), [RV.SIZE]: 0.48, [RV.MIX]: 0.16,
    },
    { weight: 0.78, grit: 0.74, wobble: 0.92, space: 0.18 },
    { tables: [TBL.metal], lane: lane('5555888855559999') }),

  mk('neurofunk-foghorn-ripper', 'Neurofunk Foghorn Ripper', 'D&B', 'synth',
    'Brutal foghorn mid-range growl using wavefold + metallic comb wavetable over a menacing gliding sub.',
    {
      ...wt(0, 0.68), ...wt(1, 0.44), [osc(1, O.LEVEL)]: 0.78, [osc(1, O.FINE)]: bi(0.24),
      [P.VOICE_MODE]: 2, [P.GLIDE]: 0.12, [P.UNISON_COUNT]: 0.34, [P.UNISON_DETUNE]: 0.32, [P.UNISON_WIDTH]: 0.86, [P.SUB_LEVEL]: 0.88,
      [flt(0, F.CUTOFF)]: cut(1100), [flt(0, F.RES)]: 0.56, [flt(0, F.DRIVE)]: 0.72,
      [T.AMOUNT]: 0.44, [T.VOWEL]: 0.22, [T.Q]: 0.58,
      [scorch(0, SC.ALG)]: 4, [scorch(0, SC.DRIVE)]: 0.62, [scorch(1, SC.ALG)]: 2, [scorch(1, SC.DRIVE)]: 0.54,
      [SC.SUB]: subHz(95), [MONO_BELOW]: monoHz(145), [SP.CH_ON]: 1, [SP.CH_MIX]: 0.28,
    },
    { weight: 0.84, grit: 0.78, wobble: 0.3, space: 0.18 },
    { tables: [TBL.metal, TBL.fold] }),

  mk('liquid-dnb-butter-sub', 'Liquid DnB Butter Reese', 'D&B', 'synth',
    'Silky warm beating Reese gliding smoothly under a dark ladder low-pass for 174 BPM liquid rollers.',
    {
      ...wt(0, 0.38), [P.VOICE_MODE]: 2, [P.GLIDE]: 0.14, [P.UNISON_COUNT]: 0.32, [P.UNISON_DETUNE]: 0.28, [P.UNISON_WIDTH]: 0.8,
      [P.SUB_LEVEL]: 0.86, [flt(0, F.CUTOFF)]: cut(380), [flt(0, F.RES)]: 0.2, [flt(0, F.DRIVE)]: 0.36,
      [env(0, E.ATTACK)]: sec(0.015), [env(0, E.SUSTAIN)]: 0.94, [env(0, E.RELEASE)]: sec(0.32),
      [scorch(0, SC.ALG)]: 9, [scorch(0, SC.DRIVE)]: 0.34, [SC.SUB]: subHz(100), [MONO_BELOW]: monoHz(140),
    },
    { weight: 0.86, grit: 0.32, wobble: 0, space: 0.14 },
    { tables: [TBL.reese] }),

  mk('ukg-2step-organ-donk', 'UKG 2-Step Bounce Organ', 'UK Garage', 'synth',
    'Classic London 2-step bouncy organ bass with woody fifth overtone and punchy sub-safe decay.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 1, [osc(0, O.PULSE_WIDTH)]: 0.5, [osc(0, O.LEVEL)]: 0.76,
      [osc(1, O.ENABLE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 3, [osc(1, O.COARSE)]: semi(19), [osc(1, O.LEVEL)]: 0.44,
      [P.SUB_LEVEL]: 0.76, [flt(0, F.CUTOFF)]: cut(460), [flt(0, F.RES)]: 0.24, [flt(0, F.ENV_AMT)]: bi(0.74),
      [env(0, E.ATTACK)]: sec(0.001), [env(0, E.DECAY)]: sec(0.22), [env(0, E.SUSTAIN)]: 0.12, [env(0, E.RELEASE)]: sec(0.09),
      [env(1, E.DECAY)]: sec(0.12), [env(1, E.SUSTAIN)]: 0.04,
      [scorch(0, SC.ALG)]: 1, [scorch(0, SC.DRIVE)]: 0.26, [SC.SUB]: subHz(90),
    },
    { weight: 0.76, grit: 0.28, wobble: 0, space: 0.1 }),

  mk('future-bass-wide-subsaw', 'Future Bass Wide Sub-Saw', 'Future Bass', 'synth',
    'Huge mono-folded sine sub anchored underneath a wide stereo detuned sawtooth upper layer.',
    {
      ...wt(0, 0.48), [P.UNISON_COUNT]: 0.48, [P.UNISON_DETUNE]: 0.32, [P.UNISON_WIDTH]: 0.94,
      [P.SUB_LEVEL]: 0.92, [flt(0, F.CUTOFF)]: cut(1600), [flt(0, F.RES)]: 0.16, [flt(0, F.DRIVE)]: 0.34,
      [scorch(0, SC.ALG)]: 1, [scorch(0, SC.DRIVE)]: 0.32, [SC.SUB]: subHz(105), [MONO_BELOW]: monoHz(160),
      [SP.CH_ON]: 1, [SP.CH_MIX]: 0.36, [RV.MIX]: 0.14,
    },
    { weight: 0.88, grit: 0.36, wobble: 0, space: 0.2 },
    { tables: [TBL.reese] }),

  mk('hardstyle-reverse-bass', 'Hardstyle Reverse Bass Pump', 'Hardstyle', 'synth',
    'Pumping 150 BPM offbeat distorted saw+sub reverse bass with upward ramp wobble on amp & cutoff.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 0, [osc(0, O.LEVEL)]: 0.92, [P.SUB_LEVEL]: 0.86,
      [flt(0, F.CUTOFF)]: cut(420), [flt(0, F.RES)]: 0.38, [flt(0, F.DRIVE)]: 0.74,
      [W.ENABLE]: 1, [W.SHAPE]: 3, [W.SMOOTH]: 0.06, [W.DEST1]: 3, [W.DEPTH1]: 0.82, [W.DEST2]: 0, [W.DEPTH2]: 0.72,
      [scorch(0, SC.ALG)]: 10, [scorch(0, SC.DRIVE)]: 0.66, [scorch(1, SC.ALG)]: 2, [scorch(1, SC.DRIVE)]: 0.48,
      [SC.SUB]: subHz(80), [MONO_BELOW]: monoHz(150),
    },
    { weight: 0.86, grit: 0.76, wobble: 0.82, space: 0.08 },
    { lane: lane('3333333333333333') }),

  mk('amapiano-log-drum-bass', 'Amapiano Deep Log Drum Bass', 'Afro / Amapiano', 'synth',
    'South African log-drum bass knock marrying percussive triangle attack with long warm pitch-locked sine bloom.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 2, [osc(0, O.LEVEL)]: 0.76,
      [osc(1, O.ENABLE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 3, [osc(1, O.COARSE)]: semi(12), [osc(1, O.LEVEL)]: 0.24,
      [P.SUB_LEVEL]: 0.92, [flt(0, F.CUTOFF)]: cut(240), [flt(0, F.RES)]: 0.32, [flt(0, F.ENV_AMT)]: bi(0.84), [flt(0, F.DRIVE)]: 0.42,
      [env(0, E.ATTACK)]: sec(0.001), [env(0, E.DECAY)]: sec(0.38), [env(0, E.SUSTAIN)]: 0.04, [env(0, E.RELEASE)]: sec(0.22),
      [env(1, E.DECAY)]: sec(0.055), [env(1, E.SUSTAIN)]: 0.02,
      [scorch(0, SC.ALG)]: 1, [scorch(0, SC.DRIVE)]: 0.36, [SC.SUB]: subHz(75), [MONO_BELOW]: monoHz(120),
    },
    { weight: 0.88, grit: 0.36, wobble: 0, space: 0.08 }),

  // ── Hip-Hop & R&B ──────────────────────────────────────────────────────────
  mk('spinz-808-punch-master', 'Spinz 808 Punch Master', 'Trap & Hip-Hop', 'synth',
    'Radio-ready Atlanta Spinz 808 with crisp transient thump, warm tube saturation, and chest-rattling decay.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 3, [osc(0, O.LEVEL)]: 0.92, [P.SUB_LEVEL]: 0.94, [P.VOICE_MODE]: 2, [P.GLIDE]: 0.06,
      [flt(0, F.CUTOFF)]: cut(320), [flt(0, F.RES)]: 0.16, [flt(0, F.ENV_AMT)]: bi(0.68), [flt(0, F.DRIVE)]: 0.56,
      [env(0, E.ATTACK)]: sec(0.001), [env(0, E.DECAY)]: sec(1.25), [env(0, E.SUSTAIN)]: 0.04, [env(0, E.RELEASE)]: sec(0.22),
      [env(1, E.DECAY)]: sec(0.045), [env(1, E.SUSTAIN)]: 0.06,
      [scorch(0, SC.ALG)]: 1, [scorch(0, SC.DRIVE)]: 0.54, [scorch(0, SC.BIAS)]: bi(0.18),
      [SC.SUB]: subHz(70), [MONO_BELOW]: monoHz(110),
    },
    { weight: 0.94, grit: 0.54, wobble: 0, space: 0 }),

  mk('zay-808-short-clip', 'Zay 808 Short Clip Punch', 'Trap & Hip-Hop', 'synth',
    'Punchy short-tail Zaytoven/Pi’erre-style clipped 808 built for bouncy rapid-fire trap patterns.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 2, [osc(0, O.LEVEL)]: 0.88, [P.SUB_LEVEL]: 0.9, [P.VOICE_MODE]: 1,
      [flt(0, F.CUTOFF)]: cut(360), [flt(0, F.RES)]: 0.22, [flt(0, F.ENV_AMT)]: bi(0.76), [flt(0, F.DRIVE)]: 0.62,
      [env(0, E.ATTACK)]: sec(0.001), [env(0, E.DECAY)]: sec(0.46), [env(0, E.SUSTAIN)]: 0.02, [env(0, E.RELEASE)]: sec(0.12),
      [env(1, E.DECAY)]: sec(0.05), [env(1, E.SUSTAIN)]: 0.06,
      [scorch(0, SC.ALG)]: 10, [scorch(0, SC.DRIVE)]: 0.58, [SC.SUB]: subHz(75), [MONO_BELOW]: monoHz(115),
    },
    { weight: 0.9, grit: 0.62, wobble: 0, space: 0 }),

  mk('uk-drill-octave-slide', 'UK Drill Octave Slide 808', 'Trap & Hip-Hop', 'synth',
    'Sustained wavefolded drill 808 tuned for expressive high-octave slides with cutting harmonic midrange.',
    {
      ...wt(0, 0.34), [P.VOICE_MODE]: 2, [P.GLIDE]: 0.16, [P.SUB_LEVEL]: 0.92,
      [flt(0, F.CUTOFF)]: cut(540), [flt(0, F.RES)]: 0.24, [flt(0, F.DRIVE)]: 0.66,
      [env(0, E.ATTACK)]: sec(0.001), [env(0, E.DECAY)]: sec(1.4), [env(0, E.SUSTAIN)]: 0.72, [env(0, E.RELEASE)]: sec(0.18),
      [scorch(0, SC.ALG)]: 4, [scorch(0, SC.DRIVE)]: 0.52, [scorch(1, SC.ALG)]: 1, [scorch(1, SC.DRIVE)]: 0.42,
      [SC.SUB]: subHz(80), [MONO_BELOW]: monoHz(120),
    },
    { weight: 0.92, grit: 0.64, wobble: 0, space: 0.04 },
    { tables: [TBL.fold] }),

  mk('rage-hypertrap-distort-808', 'Rage Hyper-Trap Blown 808', 'Trap & Hip-Hop', 'synth',
    'Wall-rattling fuzz+diode crushed festival trap 808 that still stays mono-safe below 80 Hz.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 2, [osc(0, O.LEVEL)]: 0.94, [P.SUB_LEVEL]: 0.96, [P.VOICE_MODE]: 2, [P.GLIDE]: 0.08,
      [flt(0, F.CUTOFF)]: cut(820), [flt(0, F.RES)]: 0.28, [flt(0, F.DRIVE)]: 0.86,
      [env(0, E.ATTACK)]: sec(0.001), [env(0, E.DECAY)]: sec(1.6), [env(0, E.SUSTAIN)]: 0.44, [env(0, E.RELEASE)]: sec(0.2),
      [scorch(0, SC.ALG)]: 3, [scorch(0, SC.DRIVE)]: 0.76, [scorch(1, SC.ALG)]: 2, [scorch(1, SC.DRIVE)]: 0.64,
      [SC.SUB]: subHz(80), [MONO_BELOW]: monoHz(125),
    },
    { weight: 0.96, grit: 0.88, wobble: 0, space: 0 }),

  mk('gfunk-moog-bounce', 'West Coast G-Funk Moog Bass', 'Trap & Hip-Hop', 'synth',
    'Fat 90s Compton ladder-filter mono bass with rubbery portamento glide and warm analog body.',
    {
      [P.VOICE_MODE]: 2, [P.GLIDE]: 0.09, [osc(0, O.ANALOG_SHAPE)]: 0, [osc(1, O.ENABLE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 1, [osc(1, O.LEVEL)]: 0.56,
      [P.SUB_LEVEL]: 0.72, [flt(0, F.CUTOFF)]: cut(340), [flt(0, F.RES)]: 0.42, [flt(0, F.ENV_AMT)]: bi(0.84), [flt(0, F.DRIVE)]: 0.42,
      [env(0, E.DECAY)]: sec(0.38), [env(0, E.SUSTAIN)]: 0.58, [env(0, E.RELEASE)]: sec(0.14),
      [env(1, E.DECAY)]: sec(0.22), [env(1, E.SUSTAIN)]: 0.12,
      [scorch(0, SC.ALG)]: 1, [scorch(0, SC.DRIVE)]: 0.34,
    },
    { weight: 0.78, grit: 0.38, wobble: 0, space: 0.06 }),

  mk('phonk-saturated-sub', 'Memphis Phonk Tape Sub', 'Trap & Hip-Hop', 'synth',
    'Lo-fi cassette-crushed Memphis sub bass humming with gritty odd harmonics for drift and dark phonk.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 2, [P.SUB_LEVEL]: 0.92, [flt(0, F.CUTOFF)]: cut(460), [flt(0, F.DRIVE)]: 0.78,
      [env(0, E.DECAY)]: sec(0.92), [env(0, E.SUSTAIN)]: 0.36, [env(0, E.RELEASE)]: sec(0.16),
      [scorch(0, SC.ALG)]: 9, [scorch(0, SC.DRIVE)]: 0.74, [scorch(1, SC.ALG)]: 3, [scorch(1, SC.DRIVE)]: 0.44,
      [SC.SUB]: subHz(75), [MONO_BELOW]: monoHz(120),
    },
    { weight: 0.9, grit: 0.74, wobble: 0, space: 0.04 }),

  mk('boombap-dusty-upright', 'Boom Bap Dusty Upright', 'Trap & Hip-Hop', 'phys',
    'Woody sampled-feeling upright acoustic bass plucked softly through warm tape saturation for 90s hip-hop.',
    {
      [osc(0, O.LEVEL)]: 0.0, [P.SUB_LEVEL]: 0.28,
      [S.LEVEL]: 1.0, [S.DAMP]: 0.48, [S.TONE]: 0.34, [S.PICK]: 0.24, [S.BODY]: 0.92,
      [flt(0, F.CUTOFF)]: cut(980), [flt(0, F.RES)]: 0.14,
      [env(0, E.DECAY)]: sec(0.85), [env(0, E.SUSTAIN)]: 0.18, [env(0, E.RELEASE)]: sec(0.24),
      [scorch(0, SC.ALG)]: 9, [scorch(0, SC.DRIVE)]: 0.36, [RV.SIZE]: 0.32, [RV.MIX]: 0.1,
    },
    { weight: 0.68, grit: 0.26, wobble: 0, space: 0.12 }),

  mk('trapsoul-velvet-sub', 'Trap Soul Velvet Warm Sub', 'R&B & Soul', 'synth',
    'Pillow-soft deep sine+triangle sub with gentle tube rounding that hugs late-night R&B vocals effortlessly.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 3, [osc(0, O.LEVEL)]: 0.86, [P.SUB_LEVEL]: 0.94, [P.VOICE_MODE]: 2, [P.GLIDE]: 0.11,
      [flt(0, F.CUTOFF)]: cut(220), [flt(0, F.RES)]: 0.1, [flt(0, F.DRIVE)]: 0.28,
      [env(0, E.ATTACK)]: sec(0.012), [env(0, E.DECAY)]: sec(1.2), [env(0, E.SUSTAIN)]: 0.86, [env(0, E.RELEASE)]: sec(0.32),
      [scorch(0, SC.ALG)]: 1, [scorch(0, SC.DRIVE)]: 0.26, [SC.SUB]: subHz(90), [MONO_BELOW]: monoHz(110),
    },
    { weight: 0.92, grit: 0.22, wobble: 0, space: 0.06 }),

  mk('neosoul-flatwound-pbass', 'Neo-Soul Flatwound P-Bass', 'R&B & Soul', 'phys',
    'Round thumpy Motown/Soulquarians muted flatwound electric bass with rich low-mid tube warmth.',
    {
      [osc(0, O.LEVEL)]: 0.0, [P.SUB_LEVEL]: 0.24,
      [S.LEVEL]: 1.0, [S.DAMP]: 0.56, [S.TONE]: 0.38, [S.PICK]: 0.28, [S.BODY]: 0.42,
      [flt(0, F.CUTOFF)]: cut(1200), [flt(0, F.RES)]: 0.16,
      [env(0, E.DECAY)]: sec(0.76), [env(0, E.SUSTAIN)]: 0.26, [env(0, E.RELEASE)]: sec(0.18),
      [scorch(0, SC.ALG)]: 1, [scorch(0, SC.DRIVE)]: 0.3, [RV.MIX]: 0.08,
    },
    { weight: 0.66, grit: 0.24, wobble: 0, space: 0.08 }),

  mk('boogie-funk-slap-synth', '80s Boogie Slap Synth', 'R&B & Soul', 'synth',
    'Snappy resonant square+saw funk mono bass with crispy slap filter pop and vintage chorus sheen.',
    {
      [P.VOICE_MODE]: 2, [P.GLIDE]: 0.06, [osc(0, O.ANALOG_SHAPE)]: 0, [osc(1, O.ENABLE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 1, [osc(1, O.PULSE_WIDTH)]: 0.38, [osc(1, O.LEVEL)]: 0.6,
      [P.SUB_LEVEL]: 0.64, [flt(0, F.CUTOFF)]: cut(280), [flt(0, F.RES)]: 0.54, [flt(0, F.ENV_AMT)]: bi(0.92), [flt(0, F.DRIVE)]: 0.38,
      [env(0, E.DECAY)]: sec(0.32), [env(0, E.SUSTAIN)]: 0.44, [env(0, E.RELEASE)]: sec(0.12),
      [env(1, E.DECAY)]: sec(0.16), [env(1, E.SUSTAIN)]: 0.08,
      [SP.CH_ON]: 1, [SP.CH_MIX]: 0.24,
    },
    { weight: 0.72, grit: 0.38, wobble: 0, space: 0.14 }),

  // ── Rock, Metal, Nu-Metal & Cinematic ──────────────────────────────────────
  mk('numetal-drop-a-clank', 'Nu-Metal Drop-A Steel Clank', 'Rock & Metal', 'phys',
    'Detuned 5-string slap/pick steel bass clank with aggressive Darkglass-style diode midrange grit and locked sub.',
    {
      [osc(0, O.LEVEL)]: 0.18, [osc(0, O.ANALOG_SHAPE)]: 0, [P.SUB_LEVEL]: 0.58,
      [S.LEVEL]: 1.0, [S.DAMP]: 0.24, [S.TONE]: 0.88, [S.PICK]: 0.92, [S.BODY]: 0.26,
      [flt(0, F.CUTOFF)]: cut(4600), [flt(0, F.RES)]: 0.26, [flt(0, F.DRIVE)]: 0.58,
      [env(0, E.DECAY)]: sec(0.95), [env(0, E.SUSTAIN)]: 0.42, [env(0, E.RELEASE)]: sec(0.14),
      [scorch(0, SC.ALG)]: 2, [scorch(0, SC.DRIVE)]: 0.64, [scorch(1, SC.ALG)]: 1, [scorch(1, SC.DRIVE)]: 0.42,
      [SC.FOCUS]: bi(0.56), [SC.SUB]: subHz(120), [MONO_BELOW]: monoHz(140),
    },
    { weight: 0.78, grit: 0.72, wobble: 0, space: 0.06 }),

  mk('djent-darkglass-clank', 'Djent Scooped Dingwall Clank', 'Rock & Metal', 'phys',
    'Razor-sharp multiscale picked steel string grinding through split-band fuzz above an airtight 115 Hz sub.',
    {
      [osc(0, O.LEVEL)]: 0.12, [P.SUB_LEVEL]: 0.62,
      [S.LEVEL]: 1.0, [S.DAMP]: 0.2, [S.TONE]: 0.94, [S.PICK]: 0.96, [S.BODY]: 0.18,
      [flt(0, F.CUTOFF)]: cut(5800), [flt(0, F.RES)]: 0.3, [flt(0, F.DRIVE)]: 0.64,
      [env(0, E.DECAY)]: sec(0.84), [env(0, E.SUSTAIN)]: 0.34, [env(0, E.RELEASE)]: sec(0.1),
      [scorch(0, SC.ALG)]: 2, [scorch(0, SC.DRIVE)]: 0.72, [scorch(1, SC.ALG)]: 3, [scorch(1, SC.DRIVE)]: 0.46,
      [SC.FOCUS]: bi(0.72), [SC.SUB]: subHz(115), [MONO_BELOW]: monoHz(140),
    },
    { weight: 0.76, grit: 0.82, wobble: 0, space: 0.04 }),

  mk('metalcore-sub-drop-boom', 'Metalcore Breakdown Sub-Drop', 'Rock & Metal', 'synth',
    'Colossal breakdown sub-drop engineered to slam beneath palm-muted drop-C/drop-B metalcore chugs.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 3, [osc(0, O.LEVEL)]: 0.94, [P.SUB_LEVEL]: 1.0, [P.SUB_OCTAVE]: 1, [P.NOISE_LEVEL]: 0.14,
      [flt(0, F.CUTOFF)]: cut(160), [flt(0, F.RES)]: 0.24, [flt(0, F.ENV_AMT)]: bi(0.82), [flt(0, F.DRIVE)]: 0.66,
      [env(0, E.ATTACK)]: sec(0.001), [env(0, E.DECAY)]: sec(2.4), [env(0, E.SUSTAIN)]: 0.0, [env(0, E.RELEASE)]: sec(0.5),
      [env(1, E.DECAY)]: sec(0.35), [env(1, E.SUSTAIN)]: 0.0,
      [scorch(0, SC.ALG)]: 1, [scorch(0, SC.DRIVE)]: 0.62, [SC.SUB]: subHz(65), [MONO_BELOW]: monoHz(110),
    },
    { weight: 1.0, grit: 0.58, wobble: 0, space: 0.12 }),

  mk('classic-rock-picked-pbass', 'Classic Rock Picked P-Bass', 'Rock & Metal', 'phys',
    'Punchy Ampeg-driven picked rock bass with woody midrange bark ready for 70s/80s/90s rock mixes.',
    {
      [osc(0, O.LEVEL)]: 0.0, [P.SUB_LEVEL]: 0.22,
      [S.LEVEL]: 1.0, [S.DAMP]: 0.32, [S.TONE]: 0.74, [S.PICK]: 0.78, [S.BODY]: 0.34,
      [flt(0, F.CUTOFF)]: cut(3200), [flt(0, F.RES)]: 0.18,
      [env(0, E.DECAY)]: sec(1.05), [env(0, E.SUSTAIN)]: 0.38, [env(0, E.RELEASE)]: sec(0.18),
      [scorch(0, SC.ALG)]: 1, [scorch(0, SC.DRIVE)]: 0.46, [SC.SUB]: subHz(100),
    },
    { weight: 0.64, grit: 0.44, wobble: 0, space: 0.06 }),

  mk('grunge-fuzz-tube-bass', '90s Grunge Big-Muff Fuzz Bass', 'Rock & Metal', 'phys',
    'Saturated Seattle fuzz bass roaring through tube and diode stages while keeping sub weight grounded.',
    {
      [osc(0, O.LEVEL)]: 0.14, [P.SUB_LEVEL]: 0.52,
      [S.LEVEL]: 1.0, [S.DAMP]: 0.28, [S.TONE]: 0.82, [S.PICK]: 0.84, [S.BODY]: 0.3,
      [flt(0, F.CUTOFF)]: cut(3800), [flt(0, F.DRIVE)]: 0.72,
      [scorch(0, SC.ALG)]: 3, [scorch(0, SC.DRIVE)]: 0.76, [scorch(1, SC.ALG)]: 1, [scorch(1, SC.DRIVE)]: 0.48,
      [SC.SUB]: subHz(110), [MONO_BELOW]: monoHz(140),
    },
    { weight: 0.76, grit: 0.84, wobble: 0, space: 0.08 }),

  mk('cyberpunk-industrial-ruin', 'Cyberpunk Industrial Ruin Bass', 'Cinematic', 'synth',
    'Raging wavefold+ruin dystopian action bass cutting sharply through dense trailer percussion.',
    {
      ...wt(0, 0.74), [osc(1, O.ENABLE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 1, [osc(1, O.PULSE_WIDTH)]: 0.26, [osc(1, O.LEVEL)]: 0.64,
      [P.SUB_LEVEL]: 0.84, [flt(0, F.CUTOFF)]: cut(1100), [flt(0, F.RES)]: 0.44, [flt(0, F.ENV_AMT)]: bi(0.72), [flt(0, F.DRIVE)]: 0.78,
      [scorch(0, SC.ALG)]: 5, [scorch(0, SC.DRIVE)]: 0.66, [scorch(1, SC.ALG)]: 4, [scorch(1, SC.DRIVE)]: 0.52,
      [SC.SUB]: subHz(95), [MONO_BELOW]: monoHz(140), [RV.SIZE]: 0.58, [RV.MIX]: 0.14,
    },
    { weight: 0.84, grit: 0.82, wobble: 0, space: 0.16 },
    { tables: [TBL.fold] }),

  mk('trailer-imax-braam-bass', 'IMAX Trailer Brass-Sub Braam', 'Cinematic', 'synth',
    'Monumental cinema trailer low-end brass swell stacking detuned Reese saws over a thunderous -2 octave sub.',
    {
      ...wt(0, 0.66), [P.UNISON_COUNT]: 0.5, [P.UNISON_DETUNE]: 0.34, [P.UNISON_WIDTH]: 0.92,
      [P.SUB_LEVEL]: 0.96, [P.SUB_OCTAVE]: 1,
      [flt(0, F.CUTOFF)]: cut(680), [flt(0, F.RES)]: 0.26, [flt(0, F.ENV_AMT)]: bi(0.76), [flt(0, F.DRIVE)]: 0.74,
      [env(0, E.ATTACK)]: sec(0.14), [env(0, E.SUSTAIN)]: 0.9, [env(0, E.RELEASE)]: sec(0.68),
      [env(1, E.ATTACK)]: sec(0.24), [env(1, E.DECAY)]: sec(0.9), [env(1, E.SUSTAIN)]: 0.38,
      [scorch(0, SC.ALG)]: 1, [scorch(0, SC.DRIVE)]: 0.64, [RV.SIZE]: 0.9, [RV.DECAY]: 0.82, [RV.MIX]: 0.34,
    },
    { weight: 0.96, grit: 0.68, wobble: 0, space: 0.42 },
    { tables: [TBL.reese] }),

  mk('horror-bowed-contrabass', 'Horror Bowed Contrabass', 'Cinematic', 'phys',
    'Resinous bowed acoustic contrabass scraped near the bridge through dark cathedral hall decay.',
    {
      [osc(0, O.LEVEL)]: 0.0, [P.SUB_LEVEL]: 0.34, [P.VOICE_MODE]: 2, [P.GLIDE]: 0.16,
      [S.LEVEL]: 1.0, [S.BOW]: 0.92, [S.DAMP]: 0.24, [S.TONE]: 0.68, [S.BODY]: 0.96, [S.PICK]: 0.4,
      [flt(0, F.CUTOFF)]: cut(1600), [flt(0, F.RES)]: 0.34,
      [env(0, E.ATTACK)]: sec(0.42), [env(0, E.SUSTAIN)]: 0.92, [env(0, E.RELEASE)]: sec(0.74),
      [scorch(0, SC.ALG)]: 9, [scorch(0, SC.DRIVE)]: 0.34, [RV.SIZE]: 0.88, [RV.DECAY]: 0.84, [RV.MIX]: 0.42,
    },
    { weight: 0.72, grit: 0.36, wobble: 0, space: 0.48 }),

  // ── Gated Bass (4-Band Ghost Gate!) ────────────────────────────────────────
  mk('gate-trance-4band-bass', 'Ibiza Trance 4-Band Gate Bass', 'Gated', 'synth',
    'Ghost-gated trance saw bass locking the sub band downbeat while mid & air bands dance in classic 16th stabs.',
    {
      ...wt(0, 0.56), [P.UNISON_COUNT]: 0.34, [P.UNISON_DETUNE]: 0.26, [P.UNISON_WIDTH]: 0.82, [P.SUB_LEVEL]: 0.82,
      [flt(0, F.CUTOFF)]: cut(1600), [flt(0, F.RES)]: 0.28, [flt(0, F.DRIVE)]: 0.44,
      [G.ENABLE]: 1, [G.DEPTH]: 1.0, [G.SLEW]: 0.08, [G.SPILL]: 0.38, [G.RATE]: 1,
      [scorch(0, SC.ALG)]: 1, [scorch(0, SC.DRIVE)]: 0.38, [SC.SUB]: subHz(95), [RV.MIX]: 0.14,
    },
    { weight: 0.82, grit: 0.42, wobble: 0, space: 0.18 },
    {
      tables: [TBL.reese],
      grid: grid(['1011101110111011', '1011011010110101', '1010110110101101', '1001010110010110']),
    }),

  mk('gate-berlin-techno-poly', 'Berlin Techno Polyrhythm Gate', 'Gated', 'synth',
    'Gritty warehouse mono bass chopped in hypnotic 3-against-4 industrial Ghost Gate polyrhythms.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 0, [osc(1, O.ENABLE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 1, [osc(1, O.COARSE)]: semi(7), [osc(1, O.LEVEL)]: 0.52,
      [P.SUB_LEVEL]: 0.84, [flt(0, F.CUTOFF)]: cut(1200), [flt(0, F.RES)]: 0.48, [flt(0, F.DRIVE)]: 0.68,
      [G.ENABLE]: 1, [G.DEPTH]: 1.0, [G.SLEW]: 0.05, [G.SPILL]: 0.28, [G.RATE]: 1,
      [scorch(0, SC.ALG)]: 2, [scorch(0, SC.DRIVE)]: 0.58, [SC.SUB]: subHz(100), [SP.DL_ON]: 1, [SP.DL_DIV]: 5, [SP.DL_MIX]: 0.22,
    },
    { weight: 0.84, grit: 0.64, wobble: 0, space: 0.2 },
    {
      grid: grid(['1101110111011101', '1001001001001010', '1010010100101001', '0100100101001010']),
    }),

  mk('gate-riddim-sub-solid', 'Riddim Sub-Solid Cyber Chop', 'Gated', 'synth',
    'Unbroken heavy sub underneath brutally scissored metallic growl mid/air bands.',
    {
      ...wt(0, 0.7), ...wt(1, 0.52), [osc(1, O.LEVEL)]: 0.72, [P.SUB_LEVEL]: 0.88,
      [flt(0, F.CUTOFF)]: cut(1800), [flt(0, F.RES)]: 0.54, [flt(0, F.DRIVE)]: 0.72,
      [T.AMOUNT]: 0.58, [T.VOWEL]: 0.48, [T.Q]: 0.62,
      [G.ENABLE]: 1, [G.DEPTH]: 1.0, [G.SLEW]: 0.04, [G.SPILL]: 0.5, [G.RATE]: 1,
      [scorch(0, SC.ALG)]: 5, [scorch(0, SC.DRIVE)]: 0.62, [SC.SUB]: subHz(95), [RV.MIX]: 0.14,
    },
    { weight: 0.88, grit: 0.76, wobble: 0, space: 0.16 },
    {
      tables: [TBL.metal, TBL.growl],
      grid: grid(['1111111111111111', '1010110010101100', '1100101011001010', '1001010101101001']),
    }),

  mk('gate-future-sidechain-sub', 'Future Bass Sidechain Gate Sub', 'Gated', 'synth',
    'Instant syncopated future-bass pump carving space around the kick across all four frequency bands.',
    {
      ...wt(0, 0.44), [P.UNISON_COUNT]: 0.44, [P.UNISON_DETUNE]: 0.28, [P.UNISON_WIDTH]: 0.9, [P.SUB_LEVEL]: 0.9,
      [flt(0, F.CUTOFF)]: cut(1400), [flt(0, F.RES)]: 0.2, [flt(0, F.DRIVE)]: 0.36,
      [G.ENABLE]: 1, [G.DEPTH]: 0.92, [G.SLEW]: 0.22, [G.SPILL]: 0.44, [G.RATE]: 1,
      [scorch(0, SC.ALG)]: 1, [scorch(0, SC.DRIVE)]: 0.34, [SC.SUB]: subHz(95), [SP.CH_ON]: 1, [SP.CH_MIX]: 0.32,
    },
    { weight: 0.9, grit: 0.36, wobble: 0, space: 0.18 },
    {
      tables: [TBL.reese],
      grid: grid(['0111011101110111', '0111011101110110', '0110111001101110', '0011011000110111']),
    }),

  mk('gate-psy-strobe-bass', 'Psytrance Strobe Ghost Gate', 'Gated', 'synth',
    'Acidic high-resonance psy bass sliced into relentless offbeat gallops leaving beat 1 clean for the kick.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 0, [P.SUB_LEVEL]: 0.76,
      [flt(0, F.CUTOFF)]: cut(900), [flt(0, F.RES)]: 0.68, [flt(0, F.DRIVE)]: 0.56,
      [G.ENABLE]: 1, [G.DEPTH]: 1.0, [G.SLEW]: 0.04, [G.SPILL]: 0.22, [G.RATE]: 1,
      [scorch(0, SC.ALG)]: 2, [scorch(0, SC.DRIVE)]: 0.48, [SC.SUB]: subHz(90),
    },
    { weight: 0.78, grit: 0.54, wobble: 0, space: 0.08 },
    {
      grid: grid(['0111011101110111', '0111011101110111', '0101011001010111', '0010010100100110']),
    }),

  mk('gate-cyberpunk-16th-shred', 'Cyberpunk Industrial 16th Gate', 'Gated', 'synth',
    'Wavefolded dystopian bass hammered into razor-sharp 16th industrial machine stutters.',
    {
      ...wt(0, 0.8), [P.SUB_LEVEL]: 0.84, [flt(0, F.CUTOFF)]: cut(2200), [flt(0, F.RES)]: 0.42, [flt(0, F.DRIVE)]: 0.78,
      [G.ENABLE]: 1, [G.DEPTH]: 1.0, [G.SLEW]: 0.03, [G.SPILL]: 0.34, [G.RATE]: 1,
      [scorch(0, SC.ALG)]: 4, [scorch(0, SC.DRIVE)]: 0.7, [SC.SUB]: subHz(95),
    },
    { weight: 0.84, grit: 0.8, wobble: 0, space: 0.1 },
    {
      tables: [TBL.fold],
      grid: grid(['1101101111011010', '1010111010101110', '1110010111100101', '1011010110110111']),
    }),

  mk('gate-neuro-mid-scissors', 'Neurofunk Scissored Mid-Gate', 'Gated', 'synth',
    'Continuous rolling sub + wide Reese mids sliced into syncopated 174 BPM DnB ghost rhythms.',
    {
      ...wt(0, 0.62), ...wt(1, 0.56), [osc(1, O.LEVEL)]: 0.72, [P.UNISON_COUNT]: 0.38, [P.UNISON_DETUNE]: 0.36, [P.UNISON_WIDTH]: 0.9,
      [P.SUB_LEVEL]: 0.88, [flt(0, F.CUTOFF)]: cut(1800), [flt(0, F.RES)]: 0.46, [flt(0, F.DRIVE)]: 0.64,
      [G.ENABLE]: 1, [G.DEPTH]: 0.95, [G.SLEW]: 0.06, [G.SPILL]: 0.52, [G.RATE]: 1,
      [scorch(0, SC.ALG)]: 6, [scorch(0, SC.DRIVE)]: 0.52, [SC.SUB]: subHz(95), [MONO_BELOW]: monoHz(140),
    },
    { weight: 0.86, grit: 0.68, wobble: 0, space: 0.16 },
    {
      tables: [TBL.reese, TBL.fold],
      grid: grid(['1111111111111111', '1101011011010110', '1011001110110010', '0110100101101101']),
    }),

  mk('gate-neosoul-funk-chop', 'Neo-Soul Ghost-Gate Funk', 'Gated', 'synth',
    'Swung 16th Ghost-Gated funk synth bass bouncing warmly with gentle slew and stereo chorus.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 1, [osc(0, O.PULSE_WIDTH)]: 0.42, [P.SUB_LEVEL]: 0.76,
      [flt(0, F.CUTOFF)]: cut(880), [flt(0, F.RES)]: 0.38, [flt(0, F.DRIVE)]: 0.34,
      [G.ENABLE]: 1, [G.DEPTH]: 0.88, [G.SLEW]: 0.14, [G.SWING]: 0.34, [G.SPILL]: 0.4, [G.RATE]: 1,
      [SP.CH_ON]: 1, [SP.CH_MIX]: 0.24, [RV.MIX]: 0.12,
    },
    { weight: 0.76, grit: 0.32, wobble: 0, space: 0.16 },
    {
      grid: grid(['1001001010010100', '1010011010100110', '1011010010110101', '0101001001010010']),
    }),

  // ── Arpeggiated Bass (built-in ArpPatch) ───────────────────────────────────
  mk('arp-synthwave-outrun-8th', 'Synthwave Outrun 8th Arp Bass', 'Arp & Seq', 'synth',
    'Punchy 1984 neon analog saw bass automatically driving an octave-jumping 8th-note Kavinsky groove.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 0, [osc(1, O.ENABLE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 1, [osc(1, O.LEVEL)]: 0.48,
      [P.SUB_LEVEL]: 0.68, [flt(0, F.CUTOFF)]: cut(300), [flt(0, F.RES)]: 0.32, [flt(0, F.ENV_AMT)]: bi(0.84), [flt(0, F.DRIVE)]: 0.44,
      [env(0, E.ATTACK)]: sec(0.001), [env(0, E.DECAY)]: sec(0.24), [env(0, E.SUSTAIN)]: 0.14, [env(0, E.RELEASE)]: sec(0.1),
      [env(1, E.DECAY)]: sec(0.15), [env(1, E.SUSTAIN)]: 0.05,
      [SP.CH_ON]: 1, [SP.CH_MIX]: 0.28,
    },
    { weight: 0.78, grit: 0.42, wobble: 0, space: 0.14 },
    {
      arp: arpPattern('up', 2, 2, 0.68, 0, [
        { vel: 120, oct: 0 }, { vel: 88, oct: 0 }, { vel: 108, oct: 1 }, { vel: 86, oct: 0 },
      ]),
    }),

  mk('arp-melodic-techno-seq', 'Melodic Techno 16th Bass Seq', 'Arp & Seq', 'synth',
    'Relentless dark warehouse 16th-note arpeggiated bassline with accented fifths and tape delay.',
    {
      ...wt(0, 0.46), [P.SUB_LEVEL]: 0.78, [flt(0, F.CUTOFF)]: cut(260), [flt(0, F.RES)]: 0.44, [flt(0, F.ENV_AMT)]: bi(0.88), [flt(0, F.DRIVE)]: 0.54,
      [env(0, E.ATTACK)]: sec(0.001), [env(0, E.DECAY)]: sec(0.18), [env(0, E.SUSTAIN)]: 0.12, [env(0, E.RELEASE)]: sec(0.08),
      [env(1, E.DECAY)]: sec(0.12), [env(1, E.SUSTAIN)]: 0.04,
      [scorch(0, SC.ALG)]: 9, [scorch(0, SC.DRIVE)]: 0.46, [SP.DL_ON]: 1, [SP.DL_DIV]: 5, [SP.DL_MIX]: 0.22,
    },
    { weight: 0.8, grit: 0.52, wobble: 0, space: 0.18 },
    {
      tables: [TBL.reese],
      arp: arpPattern('updown', 4, 2, 0.58, 0, [
        { vel: 124, oct: 0 }, { vel: 82, oct: 0 }, { on: false }, { vel: 114, oct: 1 },
        { vel: 86, oct: 0 }, { vel: 100, oct: 0 }, { vel: 118, oct: 0 }, { vel: 80, oct: 0 },
      ]),
    }),

  mk('arp-acid-303-step', 'Acid 303 Glide Step Arp', 'Arp & Seq', 'synth',
    'TB-303 squelching acid bass armed with accents, rests, and octave jumps straight out of the box.',
    {
      [P.VOICE_MODE]: 2, [P.GLIDE]: 0.1, [osc(0, O.ANALOG_SHAPE)]: 0, [P.SUB_LEVEL]: 0.52,
      [flt(0, F.CUTOFF)]: cut(210), [flt(0, F.RES)]: 0.86, [flt(0, F.ENV_AMT)]: bi(0.95), [flt(0, F.DRIVE)]: 0.68,
      [env(0, E.DECAY)]: sec(0.22), [env(0, E.SUSTAIN)]: 0.18, [env(0, E.RELEASE)]: sec(0.06),
      [env(1, E.DECAY)]: sec(0.16), [env(1, E.SUSTAIN)]: 0.04,
      [scorch(0, SC.ALG)]: 2, [scorch(0, SC.DRIVE)]: 0.6,
    },
    { weight: 0.66, grit: 0.68, wobble: 0, space: 0.1 },
    {
      arp: arpPattern('up', 4, 2, 0.52, 0.06, [
        { vel: 126, oct: 0 }, { vel: 80, oct: 1 }, { on: false }, { vel: 116, oct: 0 },
        { vel: 84, oct: 0 }, { vel: 110, oct: -1 }, { vel: 124, oct: 1 }, { vel: 78, oct: 0 },
      ]),
    }),

  mk('arp-trance-rolling-16th', 'Trance Rolling 16th Arp Bass', 'Arp & Seq', 'synth',
    'Classic euphoric trance rolling 16th offbeat bassline leaving room on step 1 for the kick punch.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 0, [P.SUB_LEVEL]: 0.8,
      [flt(0, F.CUTOFF)]: cut(200), [flt(0, F.RES)]: 0.28, [flt(0, F.ENV_AMT)]: bi(0.86), [flt(0, F.DRIVE)]: 0.36,
      [env(0, E.ATTACK)]: sec(0.001), [env(0, E.DECAY)]: sec(0.16), [env(0, E.SUSTAIN)]: 0.16, [env(0, E.RELEASE)]: sec(0.04),
      [env(1, E.DECAY)]: sec(0.1), [env(1, E.SUSTAIN)]: 0.03,
    },
    { weight: 0.82, grit: 0.34, wobble: 0, space: 0.04 },
    {
      arp: arpPattern('played', 4, 1, 0.64, 0, [
        { on: false }, { vel: 92, oct: 0 }, { vel: 118, oct: 0 }, { vel: 96, oct: 0 },
      ]),
    }),

  mk('arp-psytrance-gallop', 'Psytrance Octave Gallop Arp', 'Arp & Seq', 'synth',
    'Hypnotic 145 BPM full-on psytrance bass arp leaping octaves on accented 16th steps.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 0, [P.SUB_LEVEL]: 0.74,
      [flt(0, F.CUTOFF)]: cut(175), [flt(0, F.RES)]: 0.46, [flt(0, F.ENV_AMT)]: bi(0.96), [flt(0, F.DRIVE)]: 0.42,
      [env(0, E.ATTACK)]: sec(0.001), [env(0, E.DECAY)]: sec(0.11), [env(0, E.SUSTAIN)]: 0.1, [env(0, E.RELEASE)]: sec(0.03),
      [env(1, E.DECAY)]: sec(0.07), [env(1, E.SUSTAIN)]: 0.02,
    },
    { weight: 0.78, grit: 0.38, wobble: 0, space: 0 },
    {
      arp: arpPattern('up', 4, 2, 0.56, 0, [
        { on: false }, { vel: 88, oct: 0 }, { vel: 124, oct: 1 }, { vel: 94, oct: 0 },
      ]),
    }),

  mk('arp-cyberpunk-riff', 'Cyberpunk Industrial Riff Arp', 'Arp & Seq', 'synth',
    'Heavy wavefolded dark-synth bass tearing through syncopated 16th dystopian action patterns.',
    {
      ...wt(0, 0.76), [P.SUB_LEVEL]: 0.82, [flt(0, F.CUTOFF)]: cut(480), [flt(0, F.RES)]: 0.44, [flt(0, F.ENV_AMT)]: bi(0.84), [flt(0, F.DRIVE)]: 0.72,
      [env(0, E.DECAY)]: sec(0.2), [env(0, E.SUSTAIN)]: 0.22, [env(0, E.RELEASE)]: sec(0.08),
      [scorch(0, SC.ALG)]: 4, [scorch(0, SC.DRIVE)]: 0.62,
    },
    { weight: 0.82, grit: 0.72, wobble: 0, space: 0.1 },
    {
      tables: [TBL.fold],
      arp: arpPattern('spiral', 4, 2, 0.62, 0, [
        { vel: 124, oct: 0 }, { vel: 84, oct: 0 }, { vel: 114, oct: 0 }, { on: false },
        { vel: 122, oct: 1 }, { vel: 88, oct: 0 },
      ]),
    }),

  mk('arp-disco-boogie-octave', 'Disco Boogie Octave Arp', 'Arp & Seq', 'synth',
    'Infectious Moroder / Daft Punk octave-pumping funk synth bass with warm swung 16th groove.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 0, [osc(1, O.ENABLE)]: 1, [osc(1, O.ANALOG_SHAPE)]: 1, [osc(1, O.LEVEL)]: 0.54,
      [P.SUB_LEVEL]: 0.7, [flt(0, F.CUTOFF)]: cut(340), [flt(0, F.RES)]: 0.42, [flt(0, F.ENV_AMT)]: bi(0.86),
      [env(0, E.DECAY)]: sec(0.24), [env(0, E.SUSTAIN)]: 0.18, [env(0, E.RELEASE)]: sec(0.1),
      [env(1, E.DECAY)]: sec(0.14), [env(1, E.SUSTAIN)]: 0.06,
      [SP.CH_ON]: 1, [SP.CH_MIX]: 0.22,
    },
    { weight: 0.76, grit: 0.34, wobble: 0, space: 0.14 },
    {
      arp: arpPattern('up', 4, 2, 0.6, 0.14, [
        { vel: 120, oct: 0 }, { vel: 92, oct: 1 }, { vel: 112, oct: 0 }, { vel: 88, oct: 1 },
      ]),
    }),

  mk('arp-numetal-chug-seq', 'Nu-Metal Syncopated Chug Arp', 'Arp & Seq', 'phys',
    'Picked steel drop-tuned metal bass locking tight syncopated 16th-note chug rhythms.',
    {
      [osc(0, O.LEVEL)]: 0.12, [P.SUB_LEVEL]: 0.56,
      [S.LEVEL]: 1.0, [S.DAMP]: 0.34, [S.TONE]: 0.88, [S.PICK]: 0.94, [S.BODY]: 0.24,
      [flt(0, F.CUTOFF)]: cut(4400), [flt(0, F.DRIVE)]: 0.58,
      [scorch(0, SC.ALG)]: 2, [scorch(0, SC.DRIVE)]: 0.62, [SC.SUB]: subHz(115),
    },
    { weight: 0.76, grit: 0.7, wobble: 0, space: 0.04 },
    {
      arp: arpPattern('played', 4, 1, 0.55, 0, [
        { vel: 124, oct: 0 }, { vel: 86, oct: 0 }, { on: false }, { vel: 116, oct: 0 },
        { vel: 82, oct: 0 }, { on: false }, { vel: 126, oct: 0 }, { on: false },
      ]),
    }),

  // ── Crazy & FX Bass ────────────────────────────────────────────────────────
  mk('fx-alien-talkbox-chaos', 'Alien Vowel Talkbox Chaos', 'Crazy & FX', 'synth',
    'Sample-and-hold wobble twisting BAJO’s vowel Throat and Ruin distortion into robotic alien chatter.',
    {
      ...wt(0, 0.72), [P.SUB_LEVEL]: 0.76, [flt(0, F.CUTOFF)]: cut(1400), [flt(0, F.RES)]: 0.68, [flt(0, F.DRIVE)]: 0.76,
      [T.AMOUNT]: 0.92, [T.VOWEL]: 0.5, [T.Q]: 0.82,
      [W.ENABLE]: 1, [W.SHAPE]: 5, [W.SMOOTH]: 0.04, [W.DEST1]: 2, [W.DEPTH1]: 0.96, [W.DEST2]: 0, [W.DEPTH2]: 0.78,
      [scorch(0, SC.ALG)]: 5, [scorch(0, SC.DRIVE)]: 0.66, [SC.SUB]: subHz(95),
      [SP.DL_ON]: 1, [SP.DL_DIV]: 7, [SP.DL_PING]: 1, [SP.DL_MIX]: 0.34,
    },
    { weight: 0.78, grit: 0.8, wobble: 0.96, space: 0.32 },
    { tables: [TBL.growl], lane: lane('99bbcc9966bb99cc') }),

  mk('fx-ruin-bitcrush-meltdown', 'Ruin Bitcrush Meltdown', 'Crazy & FX', 'synth',
    'Triple-stage Crush + Fold + Rectify mayhem modulating wavetable morph and drive above a clean sine sub.',
    {
      ...wt(0, 0.82), ...wt(1, 0.74), [osc(1, O.LEVEL)]: 0.78, [P.SUB_LEVEL]: 0.86,
      [flt(0, F.CUTOFF)]: cut(2600), [flt(0, F.RES)]: 0.62, [flt(0, F.DRIVE)]: 0.88,
      [W.ENABLE]: 1, [W.SHAPE]: 7, [W.DEST1]: 4, [W.DEPTH1]: 0.92, [W.DEST2]: 5, [W.DEPTH2]: 0.85,
      [scorch(0, SC.ALG)]: 6, [scorch(0, SC.DRIVE)]: 0.76,
      [scorch(1, SC.ALG)]: 4, [scorch(1, SC.DRIVE)]: 0.68, [scorch(1, SC.MIX)]: 0.82,
      [scorch(2, SC.ALG)]: 7, [scorch(2, SC.DRIVE)]: 0.54, [scorch(2, SC.MIX)]: 0.68,
      [SC.SUB]: subHz(90),
    },
    { weight: 0.86, grit: 0.96, wobble: 0.9, space: 0.16 },
    { tables: [TBL.metal, TBL.fold], lane: lane('669966bb88cc99bb') }),

  mk('fx-laser-pitch-drop', 'Sub-Safe Laser Pitch Drop', 'Crazy & FX', 'synth',
    'High-resonance saw-down wobble diving pitch and cutoff into rave laser zap drops.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 0, [P.SUB_LEVEL]: 0.74,
      [flt(0, F.CUTOFF)]: cut(900), [flt(0, F.RES)]: 0.88, [flt(0, F.DRIVE)]: 0.62,
      [W.ENABLE]: 1, [W.SHAPE]: 2, [W.SMOOTH]: 0.02, [W.DEST1]: 1, [W.DEPTH1]: 0.86, [W.DEST2]: 0, [W.DEPTH2]: 0.88,
      [scorch(0, SC.ALG)]: 2, [scorch(0, SC.DRIVE)]: 0.52, [SP.EC_ON]: 1, [SP.EC_TIME]: ecMs(260), [SP.EC_FB]: 0.56, [SP.EC_MIX]: 0.34,
    },
    { weight: 0.76, grit: 0.58, wobble: 0.9, space: 0.36 },
    { lane: lane('3333666699996666') }),

  mk('fx-dub-tape-warp', 'Dub Tape Echo Wobble Warp', 'Crazy & FX', 'synth',
    'Deep dub sub pulse plunging into high-feedback wobbling tape echo and degraded spring haze.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 1, [P.SUB_LEVEL]: 0.88,
      [flt(0, F.CUTOFF)]: cut(420), [flt(0, F.RES)]: 0.64, [flt(0, F.ENV_AMT)]: bi(0.84),
      [env(0, E.DECAY)]: sec(0.24), [env(0, E.SUSTAIN)]: 0.08, [env(0, E.RELEASE)]: sec(0.2),
      [SP.EC_ON]: 1, [SP.EC_TIME]: ecMs(340), [SP.EC_FB]: 0.84, [SP.EC_WOW]: 0.78, [SP.EC_DRIVE]: 0.72, [SP.EC_DEGRADE]: 0.62, [SP.EC_MIX]: 0.64,
      [RV.SIZE]: 0.76, [RV.MIX]: 0.34,
    },
    { weight: 0.88, grit: 0.54, wobble: 0, space: 0.86 }),

  mk('fx-acid-siren-howl', 'Self-Osc Acid Siren Howl', 'Crazy & FX', 'synth',
    'Screaming self-oscillating ladder filter bent by a fast pitch-and-resonance wobble lane.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 3, [osc(0, O.LEVEL)]: 0.54, [P.SUB_LEVEL]: 0.58,
      [flt(0, F.CUTOFF)]: cut(1200), [flt(0, F.RES)]: 0.94, [flt(0, F.DRIVE)]: 0.72,
      [W.ENABLE]: 1, [W.SHAPE]: 0, [W.DEST1]: 0, [W.DEPTH1]: 0.9, [W.DEST2]: 6, [W.DEPTH2]: 0.4,
      [scorch(0, SC.ALG)]: 1, [scorch(0, SC.DRIVE)]: 0.56, [SP.DL_ON]: 1, [SP.DL_DIV]: 4, [SP.DL_PING]: 1, [SP.DL_MIX]: 0.36,
    },
    { weight: 0.64, grit: 0.64, wobble: 0.9, space: 0.38 },
    { lane: lane('6666999933336666') }),

  mk('fx-horror-metal-scrape', 'Horror Bowed Metallic Scrape', 'Crazy & FX', 'phys',
    'Bowed physical string colliding with inharmonic metallic comb wavefold and cathedral distortion.',
    {
      ...wt(0, 0.88), [osc(0, O.LEVEL)]: 0.56, [P.SUB_LEVEL]: 0.44,
      [S.LEVEL]: 0.94, [S.BOW]: 0.96, [S.DAMP]: 0.14, [S.TONE]: 0.92, [S.BODY]: 0.84,
      [flt(0, F.CUTOFF)]: cut(2800), [flt(0, F.RES)]: 0.68, [flt(0, F.DRIVE)]: 0.78,
      [env(0, E.ATTACK)]: sec(0.32), [env(0, E.SUSTAIN)]: 0.94, [env(0, E.RELEASE)]: sec(0.82),
      [scorch(0, SC.ALG)]: 5, [scorch(0, SC.DRIVE)]: 0.64, [RV.SIZE]: 0.94, [RV.DECAY]: 0.88, [RV.MIX]: 0.48,
    },
    { weight: 0.66, grit: 0.74, wobble: 0, space: 0.54 },
    { tables: [TBL.metal] }),

  mk('fx-glitch-formant-chatter', 'Glitch S&H Formant Stutter', 'Crazy & FX', 'synth',
    'Ghost Gate + S&H wobble firing staccato 32nd glitch-hop vowel bursts across stereo space.',
    {
      ...wt(0, 0.66), [P.SUB_LEVEL]: 0.72, [flt(0, F.CUTOFF)]: cut(1600), [flt(0, F.RES)]: 0.64,
      [T.AMOUNT]: 0.84, [T.VOWEL]: 0.46, [T.Q]: 0.76,
      [W.ENABLE]: 1, [W.SHAPE]: 5, [W.DEST1]: 2, [W.DEPTH1]: 0.94, [W.DEST2]: 7, [W.DEPTH2]: 0.82,
      [G.ENABLE]: 1, [G.DEPTH]: 1.0, [G.SLEW]: 0.02, [G.RATE]: 2,
      [scorch(0, SC.ALG)]: 6, [scorch(0, SC.DRIVE)]: 0.58,
    },
    { weight: 0.74, grit: 0.68, wobble: 0.94, space: 0.22 },
    {
      tables: [TBL.growl],
      lane: lane('bb99cc99bb66ccbb'),
      grid: grid(['1101011011010110', '1011001101011010', '0110110110100111', '1010101101101001']),
    }),

  mk('fx-seismic-sub-bomb', 'Seismic Cinematic Sub Bomb', 'Crazy & FX', 'synth',
    'Massive -2 octave sub impact with tube drive and cavernous tail built for drops and trailer hits.',
    {
      [osc(0, O.ANALOG_SHAPE)]: 3, [osc(0, O.LEVEL)]: 0.95, [P.SUB_LEVEL]: 1.0, [P.SUB_OCTAVE]: 1, [P.NOISE_LEVEL]: 0.28,
      [flt(0, F.CUTOFF)]: cut(140), [flt(0, F.RES)]: 0.34, [flt(0, F.ENV_AMT)]: bi(0.92), [flt(0, F.DRIVE)]: 0.82,
      [env(0, E.ATTACK)]: sec(0.001), [env(0, E.DECAY)]: sec(3.2), [env(0, E.SUSTAIN)]: 0.0, [env(0, E.RELEASE)]: sec(0.8),
      [env(1, E.DECAY)]: sec(0.65), [env(1, E.SUSTAIN)]: 0.0,
      [scorch(0, SC.ALG)]: 1, [scorch(0, SC.DRIVE)]: 0.72, [SC.SUB]: subHz(65), [RV.SIZE]: 0.9, [RV.DECAY]: 0.84, [RV.MIX]: 0.28,
    },
    { weight: 1.0, grit: 0.7, wobble: 0, space: 0.36 }),
];
