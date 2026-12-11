// The Rig Rack's named rigs — pick a sound by name, then open the rack to move anything.
//
// Each rig is a list of modules (ids from RIG_MODULES), optional lanes for splits, and the macros
// a player would reach for. Built lazily (the module defaults come from the device catalog) and
// returned as the flat params a 'rigrack' FxInstance stores (encodeRig).

import { RIG_MACROS, emptyRig, encodeRig, moduleDefaults, normalizeRig, rigModuleById, type RigDoc } from './rigRack';

export type RigCategory = 'clean' | 'crunch' | 'metal' | 'bass' | 'vocal' | 'synth';
export const RIG_CATEGORY_LABEL: Record<RigCategory, string> = {
  clean: 'Clean', crunch: 'Crunch', metal: 'Metal', bass: 'Bass', vocal: 'Vocal', synth: 'Synth Mangle',
};

/** [module id, params, lane] */
type Mod = [string, Record<string, number>?, (1 | 2)?];
/** [macro slot 0..7, module position in the rig, param key, lo, hi, start value] */
type Mac = [number, number, string, number, number, number?];

interface RigSpec { id: string; label: string; category: RigCategory; blurb: string; mods: Mod[]; macros: Mac[]; input?: number; output?: number; mix?: number }

// Tube Amp indices (fx/tubeAmp.ts): amps 0 American Clean · 1 British Stack · 2 British Chime ·
// 3 Modern High Gain · 4 Tweed Combo; cabs 0 4x12 modern · 1 4x12 vintage · 2 2x12 alnico ·
// 3 1x12 open · 4 4x10 open · 5 1x15 jazz; mics 0 dynamic · 1 ribbon · 2 condenser · 3 dyn+ribbon.
/**
 * Rack output trims (dB) that land each rig's peaks near −4 dBFS on a DI peaking at −12 dBFS
 * (FULGUR's DI riff in labs/rig-rack; measured untrimmed peaks in the comments), so stepping
 * through rigs doesn't jump 20 dB. A spec's own `output` wins.
 */
const LEVEL_DB: Record<string, number> = {
  'glass-clean': -3, // −1.0
  'jazz-box': 8, // −12.4
  'ambient-swell': -13, // +8.8
  'tweed-breakup': -5, // +0.7
  'doom-sludge': -6, // +2.5
  'bass-crossover': -3, // −0.6
  'bass-grind': -10, // +6.1
  'bass-synth-octave': -8, // +3.8
  'vocal-telephone': -6, // +2.1
  'vocal-harmony': 9, // −13.6
  'vocal-distorted': -6, // +1.6
  'synth-ringbox': -4, // −0.1
  'synth-crushed-gate': 8, // −11.9
};

const SPECS: RigSpec[] = [
  // ── clean ──
  { id: 'glass-clean', label: 'Glass Clean', category: 'clean', blurb: 'Compressed, chorused American clean through an open 2×12',
    mods: [['squeeze', { threshold: -26, ratio: 4, makeup: 6 }], ['head', { amp: 0, gain: 0.32, bass: 0.45, mid: 0.42, treble: 0.62, presence: 0.55 }], ['cab', { cab: 2, mic: 2, micPos: 0.35, room: 0.2 }], ['chorus', { rate: 0.7, depth: 0.35, mix: 28 }], ['reverb', { size: 1.6, decay: 2.2, mix: 16 }]],
    macros: [[0, 1, 'gain', 0.1, 0.65, 0.4], [1, 3, 'mix', 0, 60, 0.45], [2, 4, 'mix', 0, 45, 0.35], [3, 0, 'threshold', -10, -40, 0.5]] },
  { id: 'jazz-box', label: 'Jazz Box', category: 'clean', blurb: 'Round, dark clean into a closed 1×15 on a ribbon',
    mods: [['head', { amp: 0, gain: 0.22, bass: 0.62, mid: 0.5, treble: 0.36, presence: 0.35 }], ['cab', { cab: 5, mic: 1, micPos: 0.55, room: 0.3 }], ['reverb', { size: 1.2, decay: 1.6, damping: 5000, mix: 14 }]],
    macros: [[0, 0, 'treble', 0.2, 0.7, 0.32], [1, 1, 'room', 0, 0.8, 0.37], [2, 2, 'mix', 0, 40, 0.35]] },
  { id: 'surf-spring', label: 'Surf Spring', category: 'clean', blurb: 'Bright 4×10, tremolo, slapback and a drippy wash',
    mods: [['head', { amp: 0, gain: 0.45, bass: 0.4, mid: 0.45, treble: 0.72, presence: 0.62 }], ['cab', { cab: 4, mic: 0, micPos: 0.3 }], ['trem', { rate: 6.2, depth: 0.45 }], ['echo', { time: 110, feedback: 18, mix: 22 }], ['reverb', { size: 1.4, decay: 3.2, damping: 6500, mix: 32 }]],
    macros: [[0, 2, 'depth', 0, 0.9, 0.5], [1, 2, 'rate', 2, 10, 0.53], [2, 4, 'mix', 0, 60, 0.53]] },
  { id: 'ambient-swell', label: 'Ambient Swell', category: 'clean', blurb: 'Clean amp into ping-pong echoes and a shimmer cloud',
    mods: [['squeeze', { threshold: -30, ratio: 5, makeup: 8 }], ['head', { amp: 0, gain: 0.3, treble: 0.58 }], ['cab', { cab: 2, mic: 2, room: 0.35 }], ['echo', { time: 480, feedback: 55, pingpong: 1, mix: 34 }], ['shimmer', { mix: 38 }]],
    macros: [[0, 3, 'feedback', 10, 85, 0.6], [1, 4, 'mix', 0, 80, 0.47], [2, 3, 'time', 200, 900, 0.4]] },
  // ── crunch ──
  { id: 'plexi-crunch', label: 'British Crunch', category: 'crunch', blurb: 'Mid overdrive into a British stack and vintage 4×12',
    mods: [['od', { pedalDrive: 0.3, pedalLevel: 0.72 }], ['head', { amp: 1, gain: 0.6, bass: 0.5, mid: 0.62, treble: 0.58, presence: 0.55 }], ['cab', { cab: 1, mic: 0, micPos: 0.3, room: 0.12 }], ['reverb', { size: 1.2, decay: 1.4, mix: 12 }]],
    macros: [[0, 1, 'gain', 0.3, 0.9, 0.5], [1, 0, 'pedalDrive', 0, 1, 0.3], [2, 1, 'mid', 0.2, 0.9, 0.6], [3, 2, 'micPos', 0, 1, 0.3]] },
  { id: 'tweed-breakup', label: 'Tweed Breakup', category: 'crunch', blurb: 'Small cathode-biased combo on the edge, slapback echo',
    mods: [['head', { amp: 4, gain: 0.55, bass: 0.5, treble: 0.55 }], ['cab', { cab: 3, mic: 3, micPos: 0.4, room: 0.18 }], ['echo', { time: 115, feedback: 12, mix: 20 }]],
    macros: [[0, 0, 'gain', 0.25, 0.9, 0.46], [1, 2, 'mix', 0, 45, 0.44]] },
  { id: 'chime-jangle', label: 'Chime Jangle', category: 'crunch', blurb: 'Top-boost chime, compressed for jangle, a touch of chorus',
    mods: [['squeeze', { threshold: -24, ratio: 3, makeup: 4 }], ['head', { amp: 2, gain: 0.5, cut: 0.42, treble: 0.6 }], ['cab', { cab: 2, mic: 0, micPos: 0.35 }], ['chorus', { rate: 0.5, depth: 0.3, mix: 20 }]],
    macros: [[0, 1, 'gain', 0.2, 0.85, 0.46], [1, 1, 'cut', 0, 1, 0.42], [2, 3, 'mix', 0, 60, 0.33]] },
  { id: 'dual-amp-crunch', label: 'Dual Amp Crunch', category: 'crunch', blurb: 'Split: British stack panned left, chime panned right',
    mods: [['split', { mode: 0, xfade: 0.5, panA: -0.75, panB: 0.75 }], ['head', { amp: 1, gain: 0.58 }, 1], ['cab', { cab: 1, mic: 0 }, 1], ['head', { amp: 2, gain: 0.52, cut: 0.4 }, 2], ['cab', { cab: 2, mic: 1, micPos: 0.45 }, 2], ['reverb', { size: 1.3, decay: 1.5, mix: 12 }]],
    macros: [[0, 0, 'xfade', 0, 1, 0.5], [1, 1, 'gain', 0.3, 0.9, 0.47], [2, 3, 'gain', 0.3, 0.9, 0.37], [3, 5, 'mix', 0, 40, 0.3]] },
  // ── metal ──
  { id: 'modern-djent', label: 'Modern Djent', category: 'metal', blurb: 'Gated, tight-boosted high gain into a modern 4×12',
    mods: [['gate', { threshold: -50, range: 60, release: 40 }], ['od', { pedalDrive: 0.08, pedalLevel: 0.95 }], ['head', { amp: 3, gain: 0.72, bass: 0.55, mid: 0.45, treble: 0.6, presence: 0.62 }], ['cab', { cab: 0, mic: 0, micPos: 0.22, room: 0.05, lowCut: 0.35 }], ['eq', { hp: 70, f2: 450, g2: -3, q2: 1.2 }]],
    macros: [[0, 2, 'gain', 0.4, 0.95, 0.58], [1, 0, 'threshold', -70, -30, 0.5], [2, 2, 'mid', 0.2, 0.75, 0.45], [3, 3, 'micPos', 0, 0.8, 0.27]] },
  { id: 'thrash-scoop', label: 'Thrash Scoop', category: 'metal', blurb: 'Scooped mids, gated, fast and brutal',
    mods: [['gate', { threshold: -48, range: 60 }], ['head', { amp: 3, gain: 0.85, bass: 0.6, mid: 0.22, treble: 0.66, presence: 0.66 }], ['cab', { cab: 0, mic: 0, micPos: 0.3 }]],
    macros: [[0, 1, 'gain', 0.5, 1, 0.7], [1, 1, 'mid', 0, 0.7, 0.3]] },
  { id: 'doom-sludge', label: 'Doom Sludge', category: 'metal', blurb: 'Germanium fuzz into a cranked stack, dark mic on the edge',
    mods: [['fuzz', { pedalDrive: 0.85, pedalLevel: 0.55 }], ['head', { amp: 1, gain: 0.75, bass: 0.72, mid: 0.58, treble: 0.38, presence: 0.32 }], ['cab', { cab: 1, mic: 1, micPos: 0.8, room: 0.25 }], ['reverb', { size: 2.4, decay: 3.5, damping: 4000, mix: 18 }]],
    macros: [[0, 0, 'pedalDrive', 0.3, 1, 0.78], [1, 1, 'bass', 0.3, 1, 0.6], [2, 3, 'mix', 0, 50, 0.36]] },
  { id: 'shred-lead', label: 'Shred Lead', category: 'metal', blurb: 'Compressed, boosted high gain with delay and a little hall',
    mods: [['squeeze', { threshold: -22, ratio: 3, makeup: 3 }], ['od', { pedalDrive: 0.2, pedalLevel: 0.85 }], ['head', { amp: 3, gain: 0.8, mid: 0.65, treble: 0.58 }], ['cab', { cab: 0, mic: 3, micPos: 0.35 }], ['delay', { time: 380, feedback: 32, mix: 24 }], ['reverb', { size: 2, decay: 2.6, mix: 18 }]],
    macros: [[0, 2, 'gain', 0.5, 1, 0.6], [1, 4, 'mix', 0, 50, 0.48], [2, 5, 'mix', 0, 45, 0.4], [3, 4, 'time', 150, 700, 0.42]] },
  // ── bass ──
  { id: 'bass-crossover', label: 'Bass Split Drive', category: 'bass', blurb: 'Crossover split: clean lows below 250 Hz, driven stack above',
    mods: [['split', { mode: 1, freq: 250, xfade: 0.5 }], ['comp', { threshold: -20, ratio: 4, makeup: 3 }, 1], ['od', { pedalDrive: 0.5, pedalLevel: 0.6 }, 2], ['head', { amp: 1, gain: 0.55, bass: 0.4 }, 2], ['cab', { cab: 1, mic: 0 }, 2], ['glue', { threshold: -16, ratio: 2 }]],
    macros: [[0, 0, 'freq', 120, 600, 0.3], [1, 0, 'xfade', 0, 1, 0.5], [2, 2, 'pedalDrive', 0, 1, 0.5]] },
  { id: 'bass-vintage', label: 'Vintage Bass', category: 'bass', blurb: 'Compressed tweed bass head into a closed 1×15 on a ribbon',
    mods: [['comp', { threshold: -22, ratio: 4, attack: 15, release: 200, makeup: 4 }], ['head', { amp: 4, gain: 0.32, bass: 0.72, mid: 0.48, treble: 0.35 }], ['cab', { cab: 5, mic: 1, micPos: 0.5, room: 0.08 }]],
    macros: [[0, 1, 'gain', 0.15, 0.7, 0.3], [1, 1, 'treble', 0.15, 0.7, 0.36]] },
  { id: 'bass-grind', label: 'Bass Grind', category: 'bass', blurb: 'Voiced bass amp with a bass driver and the deep 1×15',
    mods: [['voiced', { amp: 0, gain: 0.42, bass: 0.72, mid: 0.62, treble: 0.46, presence: 0.5, resonance: 0.7, master: 0.74, cab: 5, mic: 3, micEdge: 0.62, pedal1: 6, pedal1On: 1, pedal1Drive: 0.64, sagAmt: 0.18 }], ['glue', { threshold: -18, ratio: 3 }]],
    macros: [[0, 0, 'pedal1Drive', 0, 1, 0.64], [1, 0, 'gain', 0.1, 0.8, 0.46]] },
  { id: 'bass-synth-octave', label: 'Octave Fuzz Bass', category: 'bass', blurb: 'Octave down, germanium fuzz, a low-pass sweep',
    mods: [['octaver', { mix: 55, octave: 100 }], ['fuzz', { pedalDrive: 0.7, pedalLevel: 0.5 }], ['filter', { mode: 0, cutoff: 900, res: 3, rate: 0.25, depth: 0.4 }], ['comp', { threshold: -20, ratio: 4, makeup: 4 }]],
    macros: [[0, 2, 'cutoff', 200, 4000, 0.3], [1, 0, 'mix', 0, 100, 0.55], [2, 1, 'pedalDrive', 0, 1, 0.7]] },
  // ── vocal ──
  { id: 'vocal-telephone', label: 'Telephone Vocal', category: 'vocal', blurb: 'Band-limited, a little AM grit and a slap',
    mods: [['eq', { hp: 380, lp: 3600, f3: 1800, g3: 4 }], ['radio', { grit: 0.25, static: 0.12, whistle: 0, mix: 1 }], ['delay', { time: 140, feedback: 10, mix: 14 }]],
    macros: [[0, 1, 'grit', 0, 1, 0.25], [1, 2, 'mix', 0, 40, 0.35]] },
  { id: 'vocal-amp', label: 'Vocal Through Amp', category: 'vocal', blurb: 'Chime amp and open 1×12 blended under the dry vocal',
    mods: [['comp', { threshold: -24, ratio: 3, makeup: 4 }], ['head', { amp: 2, gain: 0.35, cut: 0.5 }], ['cab', { cab: 3, mic: 2, micPos: 0.35, room: 0.2 }], ['reverb', { size: 1.4, decay: 1.8, mix: 14 }]],
    mix: 70, macros: [[0, 1, 'gain', 0.1, 0.8, 0.36], [1, 3, 'mix', 0, 45, 0.31]] },
  { id: 'vocal-harmony', label: 'Harmony Stack', category: 'vocal', blurb: 'Split: dry lane and a fifth-up harmonizer lane, chorused',
    mods: [['split', { mode: 0, xfade: 0.38, panB: 0.35 }], ['gain', { gain: 0 }, 1], ['pitch', { semis: 7, mix: 100, window: 40 }, 2], ['chorus', { mix: 40 }, 2], ['reverb', { size: 1.8, decay: 2.4, mix: 18 }]],
    macros: [[0, 0, 'xfade', 0, 1, 0.38], [1, 2, 'semis', -12, 12, 0.79], [2, 4, 'mix', 0, 50, 0.36]] },
  { id: 'vocal-distorted', label: 'Distorted Vocal', category: 'vocal', blurb: 'De-essed, tube-driven, through a small stack',
    mods: [['deess', { threshold: -30 }], ['drive', { drive: 0.45, mode: 1, mix: 1 }], ['head', { amp: 1, gain: 0.35 }], ['cab', { cab: 3, mic: 0 }], ['echo', { time: 260, feedback: 25, mix: 16 }]],
    macros: [[0, 1, 'drive', 0, 1, 0.45], [1, 2, 'gain', 0.1, 0.8, 0.36], [2, 4, 'mix', 0, 45, 0.36]] },
  // ── synth mangle ──
  { id: 'synth-ringbox', label: 'Ring Box', category: 'synth', blurb: 'Ring mod into a tuned comb, phaser and ping-pong echo',
    mods: [['ringmod', { freq: 420, mix: 60 }], ['comb', { freq: 180, feedback: 60, mix: 40 }], ['phaser', { rate: 0.3, depth: 0.7, mix: 50 }], ['echo', { time: 300, feedback: 45, pingpong: 1, mix: 30 }]],
    macros: [[0, 0, 'freq', 40, 2000, 0.2], [1, 1, 'freq', 60, 800, 0.16], [2, 3, 'feedback', 0, 85, 0.53]] },
  { id: 'synth-crushed-gate', label: 'Crushed Gate', category: 'synth', blurb: 'Bit crusher, tempo gater and a swept low-pass',
    mods: [['crusher', { bits: 5, rateHz: 6000 }], ['gater', { division: 2, depth: 0.9 }], ['filter', { mode: 0, cutoff: 1500, res: 5, rate: 0.5, depth: 0.6 }], ['reverb', { size: 1.2, decay: 1.4, mix: 14 }]],
    macros: [[0, 0, 'bits', 16, 2, 0.73], [1, 2, 'cutoff', 200, 8000, 0.3], [2, 1, 'depth', 0, 1, 0.9]] },
  { id: 'synth-stack', label: 'Synth Through Stack', category: 'synth', blurb: 'A synth into a driven high-gain head, 2×12 and a flanger',
    mods: [['drive', { drive: 0.4, mode: 1, mix: 1 }], ['head', { amp: 3, gain: 0.5, mid: 0.55 }], ['cab', { cab: 2, mic: 0 }], ['flanger', { rate: 0.2, depth: 0.6, feedback: 50, mix: 35 }]],
    macros: [[0, 1, 'gain', 0.2, 1, 0.38], [1, 3, 'mix', 0, 80, 0.44]] },
  { id: 'synth-freeze-shimmer', label: 'Freeze Shimmer', category: 'synth', blurb: 'Frequency shift into a granular freeze and shimmer, wide',
    mods: [['freqshift', { shift: 7, feedback: 0.3, mix: 60 }], ['freeze', { freeze: 0.3, mix: 40 }], ['shimmer', { mix: 45 }], ['imager', { width: 140 }]],
    macros: [[0, 1, 'freeze', 0, 1, 0.3], [1, 0, 'shift', -200, 200, 0.52], [2, 2, 'mix', 0, 90, 0.5]] },
];

export interface RigPreset { id: string; label: string; category: RigCategory; blurb: string; params: Record<string, number> }

function build(spec: RigSpec): RigDoc {
  const doc = emptyRig();
  doc.input = spec.input ?? 0; doc.output = spec.output ?? LEVEL_DB[spec.id] ?? 0; doc.mix = spec.mix ?? 100;
  spec.mods.forEach(([id, params, lane], i) => {
    const def = rigModuleById(id);
    if (!def) throw new Error(`rig preset ${spec.id}: no module "${id}"`);
    doc.slots.push({ id: i + 1, code: def.code, on: true, lane: lane ?? 0, params: { ...moduleDefaults(def), ...params, ...def.fixed } });
  });
  doc.nextId = spec.mods.length + 1;
  for (const [m, pos, key, lo, hi, start] of spec.macros) {
    if (!doc.slots[pos]) throw new Error(`rig preset ${spec.id}: macro ${m + 1} names module ${pos}`);
    doc.targets[m].push({ id: pos + 1, key, lo, hi });
    if (start !== undefined) doc.macros[m] = start;
  }
  return normalizeRig(doc);
}

let cache: RigPreset[] | null = null;
/** Every named rig, as 'rigrack' params. Needs the device catalog (import devices.ts first). */
export function rigPresets(): RigPreset[] {
  if (!cache) cache = SPECS.map((s) => ({ id: s.id, label: s.label, category: s.category, blurb: s.blurb, params: encodeRig(build(s)) }));
  return cache;
}
export const RIG_PRESET_COUNT = SPECS.length;
/** What a freshly inserted Rig Rack loads. */
export const DEFAULT_RIG = 'plexi-crunch';
export const RIG_PRESET_IDS = SPECS.map((s) => s.id);
export { RIG_MACROS };
