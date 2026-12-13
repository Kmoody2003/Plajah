// The Studio Collection: vintage console, tape and outboard, and the mic simulator. Descriptors
// only; the sound is rust/plajah-fx/src/studio.rs (Pressing kinds 61–68). devices.ts adds these
// to the catalog with a pass-through stand-in for the moment before the worklet is ready.
//
// PARAMETER ORDER IS THE RUST DEVICE'S INDEX ORDER AND IS PERMANENT
// (rust/plajah-fx/test/wasm.test.mjs checks it against the wasm).
//
// Names are Plajah's own. Each blurb says what class of hardware it studies, never a maker.

import { MIC_MODELS, MIC_PATTERNS, MIC_SOURCES, micModelName, micPatternName, micSourceName } from './micModels';

export interface StudioParamSpec {
  key: string; label: string; min: number; max: number; default: number;
  step?: number; unit?: string; curve?: 'lin' | 'log'; format?: (v: number) => string;
}
export interface StudioDescriptor {
  type: string; label: string; blurb: string; params: StudioParamSpec[];
  /** Where it sits on a console: input stage, channel, bus/master, or tape. */
  stage: 'input' | 'channel' | 'bus' | 'tape';
}

const pick = (names: readonly (string | number)[]) => (v: number) => String(names[Math.max(0, Math.min(names.length - 1, Math.round(v)))]);
const onOff = (off: string, on: string) => (v: number) => (v > 0.5 ? on : off);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const db = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`;
const hz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : `${Math.round(v)}`);
const cm = (v: number) => (v >= 100 ? `${(v / 100).toFixed(v >= 1000 ? 0 : 2)} m` : `${Math.round(v)} cm`);
const tenths = (v: number) => v.toFixed(1);

export const TAPE_SPEEDS = ['7.5 ips', '15 ips', '30 ips'] as const;
export const TAPE_FORMULAS = ['Modern high-output', 'Vintage standard', 'Hot +12 formula'] as const;
export const MIC_PREAMPS = ['Clean', 'Tube', 'Class-A transformer', 'Discrete op-amp'] as const;

export const STUDIO_DEVICES: StudioDescriptor[] = [
  {
    type: 'ferrostrip', label: 'Ferro 5-Series Strip', stage: 'channel',
    blurb: 'Discrete op-amp console channel: punchy pre, proportional-Q 3-band EQ, iron out',
    params: [
      { key: 'input', label: 'Pre', min: -20, max: 30, default: 0, unit: 'dB' },
      { key: 'hpf', label: 'HPF', min: 16, max: 400, default: 16, curve: 'log', format: (v) => (v <= 17 ? 'Off' : `${Math.round(v)} Hz`) },
      { key: 'lfFreq', label: 'Low', min: 30, max: 400, default: 100, curve: 'log', format: hz },
      { key: 'lfGain', label: 'Low dB', min: -12, max: 12, default: 0, format: db },
      { key: 'lfShelf', label: 'Low Shape', min: 0, max: 1, default: 1, step: 1, format: onOff('Peak', 'Shelf') },
      { key: 'mfFreq', label: 'Mid', min: 200, max: 5000, default: 1500, curve: 'log', format: hz },
      { key: 'mfGain', label: 'Mid dB', min: -12, max: 12, default: 0, format: db },
      { key: 'hfFreq', label: 'High', min: 2500, max: 20000, default: 10000, curve: 'log', format: hz },
      { key: 'hfGain', label: 'High dB', min: -12, max: 12, default: 0, format: db },
      { key: 'hfShelf', label: 'High Shape', min: 0, max: 1, default: 1, step: 1, format: onOff('Peak', 'Shelf') },
      { key: 'output', label: 'Output', min: -24, max: 12, default: 0, format: db },
    ],
  },
  {
    type: 'ferrobus', label: 'Ferro Bus Comp', stage: 'bus',
    blurb: 'VCA bus compressor: feed-forward snap or feed-back glue, thrust side-chain',
    params: [
      { key: 'threshold', label: 'Threshold', min: -40, max: 0, default: -12, unit: 'dB' },
      { key: 'ratio', label: 'Ratio', min: 1.5, max: 10, default: 4, format: (v) => `${v.toFixed(1)}:1` },
      { key: 'attack', label: 'Attack', min: 0.1, max: 30, default: 3, curve: 'log', unit: 'ms' },
      { key: 'release', label: 'Release', min: 50, max: 2000, default: 300, curve: 'log', unit: 'ms' },
      { key: 'knee', label: 'Knee', min: 0, max: 1, default: 0.5, format: (v) => (v < 0.15 ? 'Hard' : v > 0.85 ? 'Soft' : 'Medium') },
      { key: 'thrust', label: 'Thrust', min: 0, max: 1, default: 0, step: 1, format: onOff('Off', 'On') },
      { key: 'feedback', label: 'Type', min: 0, max: 1, default: 0, step: 1, format: onOff('New (FF)', 'Old (FB)') },
      { key: 'link', label: 'Link', min: 0, max: 1, default: 1, format: pct },
      { key: 'makeup', label: 'Makeup', min: 0, max: 24, default: 0, unit: 'dB' },
      { key: 'mix', label: 'Mix', min: 0, max: 100, default: 100, unit: '%' },
    ],
  },
  {
    type: 'tapedeck', label: 'Halden 24 Tape', stage: 'tape',
    blurb: '2-inch 24-track transport: hysteresis, head bump, bias, NAB/CCIR, wow & flutter',
    params: [
      { key: 'speed', label: 'Speed', min: 0, max: 2, default: 1, step: 1, format: pick(TAPE_SPEEDS) },
      { key: 'formula', label: 'Tape', min: 0, max: 2, default: 0, step: 1, format: pick(TAPE_FORMULAS) },
      { key: 'eq', label: 'EQ', min: 0, max: 1, default: 0, step: 1, format: onOff('NAB', 'CCIR') },
      { key: 'input', label: 'Record Level', min: -12, max: 18, default: 0, unit: 'dB' },
      { key: 'bias', label: 'Bias', min: -1, max: 1, default: 0, format: (v) => (Math.abs(v) < 0.05 ? 'Nominal' : v > 0 ? `Over ${pct(v)}` : `Under ${pct(-v)}`) },
      { key: 'bump', label: 'Head Bump', min: 0, max: 1, default: 0.5, format: pct },
      { key: 'flutter', label: 'Wow/Flutter', min: 0, max: 1, default: 0.3, format: pct },
      { key: 'hiss', label: 'Hiss', min: 0, max: 1, default: 0.15, format: pct },
      { key: 'output', label: 'Output', min: -24, max: 12, default: 0, format: db },
      { key: 'mix', label: 'Mix', min: 0, max: 100, default: 100, unit: '%' },
    ],
  },
  {
    type: 'micsim', label: 'Mic & Placement', stage: 'input',
    blurb: 'Record the instrument for real: mic, pattern, placement, distance, room, second mic, pre',
    params: [
      { key: 'source', label: 'Source', min: 0, max: MIC_SOURCES.length - 1, default: 0, step: 1, format: micSourceName },
      { key: 'place', label: 'Placement', min: 0, max: 3, default: 0, step: 1, format: (v) => `#${Math.round(v) + 1}` },
      { key: 'dist', label: 'Distance', min: 1, max: 800, default: 20, curve: 'log', format: cm },
      { key: 'micA', label: 'Mic', min: 0, max: MIC_MODELS.length - 1, default: 2, step: 1, format: micModelName },
      { key: 'pattern', label: 'Pattern', min: 0, max: MIC_PATTERNS.length - 1, default: 2, step: 1, format: micPatternName },
      { key: 'angle', label: 'Off-axis', min: 0, max: 180, default: 0, format: (v) => `${Math.round(v)}°` },
      { key: 'micB', label: 'Far Mic', min: -1, max: MIC_MODELS.length - 1, default: -1, step: 1, format: micModelName },
      { key: 'distB', label: 'Far Dist', min: 0.3, max: 10, default: 3, curve: 'log', format: (v) => `${v.toFixed(1)} m` },
      { key: 'patternB', label: 'Far Pattern', min: 0, max: MIC_PATTERNS.length - 1, default: 0, step: 1, format: micPatternName },
      { key: 'blend', label: 'Close↔Far', min: 0, max: 1, default: 0, format: pct },
      { key: 'room', label: 'Room', min: 0, max: 1, default: 0.35, format: (v) => (v < 0.2 ? 'Dead' : v < 0.5 ? 'Studio' : v < 0.8 ? 'Live' : 'Hall') },
      { key: 'align', label: 'Time-Align', min: 0, max: 1, default: 0, step: 1, format: onOff('Real', 'Aligned') },
      { key: 'pre', label: 'Preamp', min: 0, max: MIC_PREAMPS.length - 1, default: 0, step: 1, format: pick(MIC_PREAMPS) },
      { key: 'preGain', label: 'Pre Drive', min: 0, max: 1, default: 0.2, format: pct },
      { key: 'lowCut', label: 'Low Cut', min: 16, max: 300, default: 20, curve: 'log', format: (v) => (v <= 21 ? 'Off' : `${Math.round(v)} Hz`) },
      { key: 'width', label: 'Width', min: 0, max: 1, default: 0.35, format: pct },
      { key: 'output', label: 'Output', min: -24, max: 12, default: 0, format: db },
      // On when the instrument places its own mics (plajah-audio micfield.rs): placement,
      // distance, pattern, proximity and the far pair happen inside the model; this keeps the
      // capsule voicing, room and preamp.
      { key: 'inModel', label: 'Placed in', min: 0, max: 1, default: 0, step: 1, format: onOff('Strip', 'Model') },
    ],
  },
  {
    type: 'fetcomp', label: 'Ironclad FET Limiter', stage: 'channel',
    blurb: 'FET limiting amp: lightning attack, 4/8/12/20 and all-buttons-in',
    params: [
      { key: 'input', label: 'Input', min: 0, max: 48, default: 18, unit: 'dB' },
      { key: 'output', label: 'Output', min: -30, max: 12, default: -10, unit: 'dB' },
      { key: 'attack', label: 'Attack', min: 1, max: 7, default: 4, format: (v) => `${v.toFixed(1)}${v > 6.5 ? ' fast' : v < 1.5 ? ' slow' : ''}` },
      { key: 'release', label: 'Release', min: 1, max: 7, default: 4, format: (v) => `${v.toFixed(1)}${v > 6.5 ? ' fast' : v < 1.5 ? ' slow' : ''}` },
      { key: 'ratio', label: 'Ratio', min: 0, max: 4, default: 0, step: 1, format: pick(['4:1', '8:1', '12:1', '20:1', 'All']) },
      { key: 'mix', label: 'Mix', min: 0, max: 100, default: 100, unit: '%' },
    ],
  },
  {
    type: 'optocomp', label: 'Lumen Opto Leveler', stage: 'channel',
    blurb: 'Electro-optical tube leveler: slow, musical, program-dependent release',
    params: [
      { key: 'peak', label: 'Peak Reduction', min: 0, max: 100, default: 40, format: (v) => `${Math.round(v)}` },
      { key: 'gain', label: 'Gain', min: 0, max: 40, default: 6, unit: 'dB' },
      { key: 'mode', label: 'Mode', min: 0, max: 1, default: 0, step: 1, format: onOff('Compress', 'Limit') },
      { key: 'emphasis', label: 'HF Emphasis', min: 0, max: 1, default: 0, format: pct },
      { key: 'mix', label: 'Mix', min: 0, max: 100, default: 100, unit: '%' },
    ],
  },
  {
    type: 'programeq', label: 'Heirloom Program EQ', stage: 'channel',
    blurb: 'Passive tube program EQ: boost and cut the lows at once for that low-end trick',
    params: [
      { key: 'lowFreq', label: 'Low CPS', min: 0, max: 3, default: 2, step: 1, format: pick([20, 30, 60, 100]) },
      { key: 'lowBoost', label: 'Low Boost', min: 0, max: 10, default: 0, format: tenths },
      { key: 'lowAtten', label: 'Low Atten', min: 0, max: 10, default: 0, format: tenths },
      { key: 'highFreq', label: 'High KCS', min: 0, max: 6, default: 4, step: 1, format: pick(['3k', '4k', '5k', '8k', '10k', '12k', '16k']) },
      { key: 'highBoost', label: 'High Boost', min: 0, max: 10, default: 0, format: tenths },
      { key: 'bandwidth', label: 'Bandwidth', min: 0, max: 10, default: 5, format: (v) => (v < 3 ? 'Sharp' : v > 7 ? 'Broad' : tenths(v)) },
      { key: 'highAttenFreq', label: 'Atten Sel', min: 0, max: 2, default: 1, step: 1, format: pick(['5k', '10k', '20k']) },
      { key: 'highAtten', label: 'High Atten', min: 0, max: 10, default: 0, format: tenths },
      { key: 'output', label: 'Output', min: -12, max: 12, default: 0, format: db },
      { key: 'drive', label: 'Tube', min: 0, max: 1, default: 0.2, format: pct },
    ],
  },
  {
    type: 'wexford', label: 'Wexford 73 Pre/EQ', stage: 'input',
    blurb: 'Class-A transformer preamp + EQ: thick lows, sweet stepped mids, 12k shelf',
    params: [
      { key: 'gain', label: 'Gain', min: 0, max: 30, default: 10, unit: 'dB' },
      { key: 'hpf', label: 'HPF', min: 0, max: 4, default: 0, step: 1, format: pick(['Off', '50', '80', '160', '300']) },
      { key: 'lowFreq', label: 'Low', min: 0, max: 4, default: 2, step: 1, format: pick(['Off', '35', '60', '110', '220']) },
      { key: 'lowGain', label: 'Low dB', min: -16, max: 16, default: 0, format: db },
      { key: 'midFreq', label: 'Mid', min: 0, max: 5, default: 3, step: 1, format: pick(['360', '700', '1.6k', '3.2k', '4.8k', '7.2k']) },
      { key: 'midGain', label: 'Mid dB', min: -18, max: 18, default: 0, format: db },
      { key: 'highGain', label: '12k dB', min: -16, max: 16, default: 0, format: db },
      { key: 'output', label: 'Output', min: -24, max: 12, default: 0, format: db },
    ],
  },
];

export const STUDIO_TYPES = new Set(STUDIO_DEVICES.map((d) => d.type));
