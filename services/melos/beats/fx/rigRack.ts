// The Rig Rack — a Guitar Rig–style rack device for Chora Studio (docs/chora/rig-rack.md).
//
// One FxInstance ('rigrack') holds a whole rack: stomp boxes, amp heads, cabinets, studio rack FX,
// splits with a crossfader, and eight macros. Every module is a real device from the Pressing
// catalog (devices.ts) — most of them running in Rust (rust/plajah-fx), the amps and pedals being
// the FULGUR instrument's circuit-solved rig ('tubeamp') — wired into one Web Audio graph. The
// offline render (render.ts / masterProject.ts) builds the same graph in its OfflineAudioContext
// and waits for every Rust module (airwindowsSettled), so it prints exactly what plays live.
//
// SERIALIZATION. FxInstance.params is Record<string, number> everywhere (doc sync, undo, presets,
// automation), so the rack's structure is flattened into numbered keys — no strings, no nesting:
//   input, output, mix, macro1..macro8          the rack's own knobs (the descriptor's params)
//   n                                           slot count; nid = next slot id
//   s{i}_id  s{i}_c  s{i}_on  s{i}_ln           slot i: stable id, module code, on, lane
//   s{i}__{key}                                 slot i's module parameter {key}
//   t{m}_n, t{m}_{j}_id/_p/_lo/_hi              macro m's targets: slot id, param index, range
// Lanes: 0 = the main rack; 1/2 = lane A/B of the split slot above. A split is followed by its
// lane slots; the first lane-0 slot after it closes it. Module codes are permanent (append only).
//
// This file must not import values from devices.ts (it imports this one): the catalog lookup is
// handed in (RigRackDevice's constructor, bindRigCatalog).

import type { FxDescriptor, FxNode, FxParamSpec } from './devices';
import { pitchLatency, tubeAmpLatency } from './tubeAmp';

export const RIG_MACROS = ['macro1', 'macro2', 'macro3', 'macro4', 'macro5', 'macro6', 'macro7', 'macro8'] as const;
export const RIG_MAX_SLOTS = 32;
export const RIG_MAX_TARGETS = 6;

export type RigModuleKind = 'stomp' | 'amp' | 'cab' | 'rack' | 'routing';

export interface RigModuleDef {
  /** Permanent number stored in s{i}_c. */
  code: number;
  id: string;
  label: string;
  kind: RigModuleKind;
  /** The catalog device this module runs (devices.ts type); 'split' for the splitter. */
  device: string;
  blurb: string;
  /** Params forced on the device (what makes a tubeamp a pedal, a head or a cabinet). */
  fixed?: Record<string, number>;
  /** Starting values that differ from the device's own defaults. */
  defaults?: Record<string, number>;
  /** The knobs this module shows, in order (default: every param not fixed). */
  keys?: string[];
  /** Panel colour (face) and accent. */
  face: string;
  accent: string;
}

const STOMP = { face: '#2A1F1A', accent: '#FF7A45' };
const AMPF = { face: '#1E1A14', accent: '#F2B544' };
const CABF = { face: '#17191C', accent: '#C9B79C' };
const RACKF = { face: '#14181F', accent: '#59C3FF' };
const ROUTE = { face: '#1A1622', accent: '#C08CFF' };

export const SPLIT_CODE = 90;

/** The splitter's own parameters (not a catalog device). */
export const SPLIT_PARAMS: FxParamSpec[] = [
  { key: 'mode', label: 'Mode', min: 0, max: 2, default: 0, step: 1, format: (v) => ['Parallel', 'Crossover', 'Left / Right'][Math.round(v)] ?? 'Parallel' },
  { key: 'xfade', label: 'A ⇄ B', min: 0, max: 1, default: 0.5, format: (v) => (v < 0.02 ? 'A' : v > 0.98 ? 'B' : `${Math.round((1 - v) * 100)}/${Math.round(v * 100)}`) },
  { key: 'freq', label: 'X-over', min: 60, max: 8000, default: 400, unit: 'Hz', curve: 'log' },
  { key: 'levelA', label: 'Level A', min: -24, max: 12, default: 0, unit: 'dB' },
  { key: 'levelB', label: 'Level B', min: -24, max: 12, default: 0, unit: 'dB' },
  { key: 'panA', label: 'Pan A', min: -1, max: 1, default: 0, format: (v) => (Math.abs(v) < 0.02 ? 'C' : v < 0 ? `L${Math.round(-v * 100)}` : `R${Math.round(v * 100)}`) },
  { key: 'panB', label: 'Pan B', min: -1, max: 1, default: 0, format: (v) => (Math.abs(v) < 0.02 ? 'C' : v < 0 ? `L${Math.round(-v * 100)}` : `R${Math.round(v * 100)}`) },
];

const HEAD_KEYS = ['amp', 'input', 'gain', 'bass', 'mid', 'treble', 'presence', 'cut', 'master', 'gate', 'output'];

export const RIG_MODULES: RigModuleDef[] = [
  // ── stomp boxes ──
  { code: 1, id: 'od', label: 'Mid Overdrive', kind: 'stomp', device: 'tubeamp', blurb: 'The lab-solved mid-hump overdrive circuit', fixed: { amp: 5, cab: 6, pedal: 1, mix: 100, gate: 0 }, defaults: { pedalDrive: 0.5, pedalLevel: 0.6 }, keys: ['pedalDrive', 'pedalLevel', 'input', 'output'], ...STOMP },
  { code: 2, id: 'fuzz', label: 'Germanium Fuzz', kind: 'stomp', device: 'tubeamp', blurb: 'Two germanium transistors, solved per sample', fixed: { amp: 5, cab: 6, pedal: 2, mix: 100, gate: 0 }, defaults: { pedalDrive: 0.7, pedalLevel: 0.5 }, keys: ['pedalDrive', 'pedalLevel', 'input', 'output'], face: '#2B1420', accent: '#FF4F8B' },
  { code: 3, id: 'drive', label: 'Hot Drive', kind: 'stomp', device: 'saturator', blurb: 'Curve-selectable distortion: tube, tape, diode, fold', defaults: { drive: 0.6, mix: 1, mode: 3 }, ...STOMP },
  { code: 4, id: 'boost', label: 'Clean Boost', kind: 'stomp', device: 'trim', blurb: 'Hit the next stage harder', defaults: { gain: 6 }, face: '#13202A', accent: '#4FC3F7' },
  { code: 5, id: 'squeeze', label: 'Squeeze', kind: 'stomp', device: 'comp', blurb: 'Stomp compressor for sustain and snap', defaults: { threshold: -30, ratio: 6, attack: 4, release: 120, makeup: 9 }, face: '#1F2614', accent: '#B5E655' },
  { code: 6, id: 'wah', label: 'Auto-Wah', kind: 'stomp', device: 'autofilter', blurb: 'Band-pass sweep on an LFO', defaults: { mode: 2, cutoff: 900, res: 6, rate: 1.6, depth: 0.7 }, face: '#2A1E0E', accent: '#FFB13B' },
  { code: 7, id: 'octaver', label: 'Octaver', kind: 'stomp', device: 'pitch', blurb: 'An octave below blended under the dry', defaults: { semis: 0, mix: 60, octave: 100, window: 35 }, face: '#1D1530', accent: '#9F7BFF' },
  { code: 8, id: 'crusher', label: 'Bit Crusher', kind: 'stomp', device: 'bitcrush', blurb: 'Bits and rate, digital grime', defaults: { bits: 6, rateHz: 8000 }, face: '#10261F', accent: '#3DDC97' },
  { code: 9, id: 'gate', label: 'Noise Gate', kind: 'stomp', device: 'gate', blurb: 'Kills the hiss between riffs', defaults: { threshold: -52, range: 60, attack: 0.5, release: 60 }, face: '#1C1C1C', accent: '#E0E0E0' },
  { code: 10, id: 'trem', label: 'Tremolo', kind: 'stomp', device: 'tremolo', blurb: 'Amp-style volume throb', defaults: { rate: 5.5, depth: 0.6 }, face: '#231A10', accent: '#F59E0B' },
  { code: 11, id: 'stompchorus', label: 'Chorus Pedal', kind: 'stomp', device: 'chorus', blurb: 'Bucket-brigade style shimmer', defaults: { rate: 0.9, depth: 0.45, mix: 45 }, face: '#0F2026', accent: '#5EE0E6' },
  // ── amps ──
  { code: 20, id: 'head', label: 'Tube Amp Head', kind: 'amp', device: 'tubeamp', blurb: 'Circuit-solved amp, line out — add a cabinet after it', fixed: { cab: 6, pedal: 0, mix: 100 }, keys: HEAD_KEYS, ...AMPF },
  { code: 21, id: 'combo', label: 'Tube Combo', kind: 'amp', device: 'tubeamp', blurb: 'Amp, pedal, cabinet and mic in one unit', ...AMPF },
  { code: 22, id: 'voiced', label: 'Voiced Amp', kind: 'amp', device: 'amprig', blurb: 'Ten fast voiced amps with pedals, cab and dual mic (incl. bass and doom)', face: '#201811', accent: '#E8A33D' },
  // ── cabinets ──
  { code: 30, id: 'cab', label: 'Cabinet & Mic', kind: 'cab', device: 'tubeamp', blurb: 'Six cabinets, four mics, mic position, room', fixed: { amp: 5, pedal: 0, mix: 100, gate: 0, input: 0 }, keys: ['cab', 'mic', 'micPos', 'room', 'width', 'lowCut', 'highCut', 'output'], ...CABF },
  // ── studio rack ──
  { code: 40, id: 'comp', label: 'Studio Comp', kind: 'rack', device: 'comp', blurb: 'Feed-forward compressor with lookahead', ...RACKF },
  { code: 41, id: 'glue', label: 'Bus Glue', kind: 'rack', device: 'gluecomp', blurb: 'Gentle mix-bus glue', ...RACKF },
  { code: 42, id: 'eq', label: 'Parametric EQ', kind: 'rack', device: 'eq', blurb: 'Six bands with HP/LP', ...RACKF },
  { code: 43, id: 'consoleeq', label: 'Console EQ', kind: 'rack', device: 'consoleeq', blurb: 'Broad musical console bands with drive', ...RACKF },
  { code: 44, id: 'chorus', label: 'Chorus', kind: 'rack', device: 'chorus', blurb: 'Stereo chorus', ...RACKF },
  { code: 45, id: 'ensemble', label: 'Ensemble', kind: 'rack', device: 'ensemble', blurb: 'String-machine ensemble', ...RACKF },
  { code: 46, id: 'flanger', label: 'Flanger', kind: 'rack', device: 'flanger', blurb: 'Jet sweep with feedback', ...RACKF },
  { code: 47, id: 'phaser', label: 'Phaser', kind: 'rack', device: 'phaser', blurb: 'Swirling all-pass stages', ...RACKF },
  { code: 48, id: 'rotary', label: 'Rotary', kind: 'rack', device: 'rotary', blurb: 'Rotating speaker', ...RACKF },
  { code: 49, id: 'vibrato', label: 'Vibrato', kind: 'rack', device: 'vibrato', blurb: 'True pitch vibrato', ...RACKF },
  { code: 50, id: 'delay', label: 'Stereo Delay', kind: 'rack', device: 'delay', blurb: 'Clean digital delay', ...RACKF },
  { code: 51, id: 'echo', label: 'Tape Echo', kind: 'rack', device: 'echo', blurb: 'Tape / analog / ping-pong echo with wow and ducking', defaults: { mode: 1, wow: 0.25 }, ...RACKF },
  { code: 52, id: 'reverb', label: 'Reverb', kind: 'rack', device: 'reverb', blurb: 'Algorithmic hall/room', ...RACKF },
  { code: 53, id: 'spaces', label: 'Spaces', kind: 'rack', device: 'spaces', blurb: 'Convolution rooms, plates, springs', ...RACKF },
  { code: 54, id: 'shimmer', label: 'Shimmer', kind: 'rack', device: 'cosmos', blurb: 'Huge shimmer delay-reverb', ...RACKF },
  { code: 55, id: 'pitch', label: 'Harmonizer', kind: 'rack', device: 'pitch', blurb: 'Pitch shift by semitones and cents', defaults: { semis: 7, mix: 40 }, ...RACKF },
  { code: 56, id: 'freqshift', label: 'Freq Shifter', kind: 'rack', device: 'freqshift', blurb: 'Single-sideband shift — metallic, inharmonic', ...RACKF },
  { code: 57, id: 'ringmod', label: 'Ring Mod', kind: 'rack', device: 'ringmod', blurb: 'Carrier multiply — bells and robots', ...RACKF },
  { code: 58, id: 'tape', label: 'Tape Machine', kind: 'rack', device: 'tape', blurb: 'Saturation, head bump, wow and flutter', ...RACKF },
  { code: 59, id: 'exciter', label: 'Exciter', kind: 'rack', device: 'exciter', blurb: 'Synthesised upper harmonics', ...RACKF },
  { code: 60, id: 'deess', label: 'De-esser', kind: 'rack', device: 'deess', blurb: 'Tames sibilance', ...RACKF },
  { code: 61, id: 'limiter', label: 'Limiter', kind: 'rack', device: 'limiter', blurb: 'True-peak-safe ceiling', ...RACKF },
  { code: 62, id: 'imager', label: 'Stereo Width', kind: 'rack', device: 'imager', blurb: 'Width with mono-below', ...RACKF },
  { code: 63, id: 'lofi', label: 'Lo-Fi', kind: 'rack', device: 'lofi', blurb: 'Worn tape and vinyl', ...RACKF },
  { code: 64, id: 'radio', label: 'Radio', kind: 'rack', device: 'radio', blurb: 'AM transmitter and telephone band', ...RACKF },
  { code: 65, id: 'stutter', label: 'Stutter', kind: 'rack', device: 'stutter', blurb: 'Tempo-synced repeats', defaults: { on: 1 }, ...RACKF },
  { code: 66, id: 'gater', label: 'Gater', kind: 'rack', device: 'gater', blurb: 'Rhythmic tempo-synced gate', ...RACKF },
  { code: 67, id: 'comb', label: 'Comb Filter', kind: 'rack', device: 'comb', blurb: 'Tuned resonance', ...RACKF },
  { code: 68, id: 'filter', label: 'Filter', kind: 'rack', device: 'autofilter', blurb: 'LP/HP/BP with drive and an LFO', ...RACKF },
  { code: 69, id: 'transient', label: 'Transient', kind: 'rack', device: 'transient', blurb: 'Attack and sustain shaping', ...RACKF },
  { code: 70, id: 'freeze', label: 'Freeze Cloud', kind: 'rack', device: 'freeze', blurb: 'Granular hold and spray', ...RACKF },
  // ── routing ──
  { code: 80, id: 'gain', label: 'Gain', kind: 'routing', device: 'trim', blurb: 'A clean level trim', ...ROUTE },
  { code: SPLIT_CODE, id: 'split', label: 'Split', kind: 'routing', device: 'split', blurb: 'Two parallel lanes with a crossfader — parallel, crossover or L/R', ...ROUTE },
];

const BY_CODE = new Map(RIG_MODULES.map((m) => [m.code, m]));
const BY_ID = new Map(RIG_MODULES.map((m) => [m.id, m]));
export const rigModule = (code: number): RigModuleDef | undefined => BY_CODE.get(Math.round(code));
export const rigModuleById = (id: string): RigModuleDef | undefined => BY_ID.get(id);

// ── catalog binding ─────────────────────────────────────────────────────────────────────────────
type Resolve = (type: string) => FxDescriptor | undefined;
let catalog: Resolve = () => undefined;
/** devices.ts hands its lookup in once DEVICES exists (avoids an import cycle). */
export function bindRigCatalog(resolve: Resolve): void { catalog = resolve; }

/** The param specs a module shows/stores (descriptor order, the split's own list). */
export function moduleParamSpecs(def: RigModuleDef, resolve: Resolve = catalog): FxParamSpec[] {
  if (def.code === SPLIT_CODE) return SPLIT_PARAMS;
  return resolve(def.device)?.params ?? [];
}
/** The knobs a module's panel shows, in order. */
export function moduleKnobs(def: RigModuleDef, resolve: Resolve = catalog): FxParamSpec[] {
  const specs = moduleParamSpecs(def, resolve);
  if (def.keys) return def.keys.map((k) => specs.find((s) => s.key === k)).filter((s): s is FxParamSpec => !!s);
  return specs.filter((s) => !(def.fixed && s.key in def.fixed));
}

// ── the document ────────────────────────────────────────────────────────────────────────────────
export interface RigSlot { id: number; code: number; on: boolean; lane: 0 | 1 | 2; params: Record<string, number> }
export interface RigTarget { id: number; key: string; lo: number; hi: number }
export interface RigDoc {
  input: number;
  output: number;
  mix: number;
  macros: number[];
  slots: RigSlot[];
  targets: RigTarget[][];
  nextId: number;
}

export function emptyRig(): RigDoc {
  return { input: 0, output: 0, mix: 100, macros: RIG_MACROS.map(() => 0.5), slots: [], targets: RIG_MACROS.map(() => []), nextId: 1 };
}

/** A module's starting params: the device defaults, then the module's own. */
export function moduleDefaults(def: RigModuleDef, resolve: Resolve = catalog): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of moduleParamSpecs(def, resolve)) out[s.key] = s.default;
  return { ...out, ...def.defaults, ...def.fixed };
}

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** Make lanes legal: a lane slot must follow its split (or a sibling lane slot). */
export function normalizeRig(doc: RigDoc): RigDoc {
  let inSplit = false;
  const slots = doc.slots.slice(0, RIG_MAX_SLOTS).map((s) => {
    const def = rigModule(s.code);
    let lane = s.lane;
    if (def?.code === SPLIT_CODE) { inSplit = true; lane = 0; }
    else if (lane === 0) inSplit = false;
    else if (!inSplit) lane = 0;
    return { ...s, lane };
  });
  const ids = new Set(slots.map((s) => s.id));
  const targets = RIG_MACROS.map((_, m) => (doc.targets[m] ?? []).filter((t) => ids.has(t.id)).slice(0, RIG_MAX_TARGETS));
  const nextId = Math.max(doc.nextId, ...slots.map((s) => s.id + 1), 1);
  return { ...doc, slots, targets, nextId };
}

export function decodeRig(p: Record<string, number>, resolve: Resolve = catalog): RigDoc {
  const doc = emptyRig();
  doc.input = num(p.input, 0); doc.output = num(p.output, 0); doc.mix = num(p.mix, 100);
  doc.macros = RIG_MACROS.map((k) => num(p[k], 0.5));
  const n = Math.max(0, Math.min(RIG_MAX_SLOTS, Math.round(num(p.n, 0))));
  for (let i = 0; i < n; i++) {
    const code = Math.round(num(p[`s${i}_c`], -1));
    const def = rigModule(code);
    if (!def) continue;
    const params: Record<string, number> = {};
    const prefix = `s${i}__`;
    for (const s of moduleParamSpecs(def, resolve)) { const v = p[prefix + s.key]; params[s.key] = num(v, s.default); }
    const ln = Math.round(num(p[`s${i}_ln`], 0));
    doc.slots.push({ id: Math.round(num(p[`s${i}_id`], i + 1)), code, on: num(p[`s${i}_on`], 1) > 0.5, lane: (ln === 1 || ln === 2 ? ln : 0) as 0 | 1 | 2, params });
  }
  doc.nextId = Math.round(num(p.nid, 1));
  for (let m = 0; m < RIG_MACROS.length; m++) {
    const tn = Math.max(0, Math.min(RIG_MAX_TARGETS, Math.round(num(p[`t${m}_n`], 0))));
    for (let j = 0; j < tn; j++) {
      const id = Math.round(num(p[`t${m}_${j}_id`], -1));
      const slot = doc.slots.find((s) => s.id === id);
      const def = slot && rigModule(slot.code);
      if (!def) continue;
      const spec = moduleParamSpecs(def, resolve)[Math.round(num(p[`t${m}_${j}_p`], -1))];
      if (!spec) continue;
      doc.targets[m].push({ id, key: spec.key, lo: num(p[`t${m}_${j}_lo`], spec.min), hi: num(p[`t${m}_${j}_hi`], spec.max) });
    }
  }
  return normalizeRig(doc);
}

/** The full flat param set for a rack (replace the instance's params with it — keys of removed
 *  slots must not linger). */
export function encodeRig(docIn: RigDoc, resolve: Resolve = catalog): Record<string, number> {
  const doc = normalizeRig(docIn);
  const p: Record<string, number> = { input: doc.input, output: doc.output, mix: doc.mix, n: doc.slots.length, nid: doc.nextId };
  RIG_MACROS.forEach((k, m) => { p[k] = doc.macros[m] ?? 0.5; });
  doc.slots.forEach((s, i) => {
    p[`s${i}_id`] = s.id; p[`s${i}_c`] = s.code; p[`s${i}_on`] = s.on ? 1 : 0; p[`s${i}_ln`] = s.lane;
    const def = rigModule(s.code);
    if (!def) return;
    for (const spec of moduleParamSpecs(def, resolve)) p[`s${i}__${spec.key}`] = num(s.params[spec.key], spec.default);
  });
  doc.targets.forEach((ts, m) => {
    let j = 0;
    for (const t of ts) {
      const slot = doc.slots.find((s) => s.id === t.id);
      const def = slot && rigModule(slot.code);
      const idx = def ? moduleParamSpecs(def, resolve).findIndex((s) => s.key === t.key) : -1;
      if (idx < 0) continue;
      p[`t${m}_${j}_id`] = t.id; p[`t${m}_${j}_p`] = idx; p[`t${m}_${j}_lo`] = t.lo; p[`t${m}_${j}_hi`] = t.hi;
      j++;
    }
    p[`t${m}_n`] = j;
  });
  return p;
}

/** A slot's params as the device gets them: stored values, macro overrides, then the module's
 *  fixed values (a pedal stays a pedal whatever a macro says). */
export function effectiveParams(doc: RigDoc, slot: RigSlot): Record<string, number> {
  const def = rigModule(slot.code);
  const out = { ...slot.params };
  doc.targets.forEach((ts, m) => {
    const v = doc.macros[m] ?? 0.5;
    for (const t of ts) if (t.id === slot.id) out[t.key] = t.lo + (t.hi - t.lo) * v;
  });
  if (def?.fixed) Object.assign(out, def.fixed);
  return out;
}

/** A readable name for a macro: its first target ("Amp Gain"), or "Macro n". */
export function macroLabel(doc: RigDoc, m: number, resolve: Resolve = catalog): string {
  const t = doc.targets[m]?.[0];
  if (!t) return `Macro ${m + 1}`;
  const slot = doc.slots.find((s) => s.id === t.id);
  const def = slot && rigModule(slot.code);
  const spec = def && moduleParamSpecs(def, resolve).find((s) => s.key === t.key);
  if (!def || !spec) return `Macro ${m + 1}`;
  const short = def.kind === 'amp' ? 'Amp' : def.kind === 'cab' ? 'Cab' : def.label.split(' ')[0];
  return `${short} ${spec.label}`;
}

// ── editing helpers (pure: the editor and the tests use them) ──────────────────────────────────

/** Insert a new module before index `at` (in `lane`; lane slots go right after their split). */
export function insertModule(doc: RigDoc, code: number, at: number, lane: 0 | 1 | 2 = 0, resolve: Resolve = catalog): RigDoc {
  const def = rigModule(code);
  if (!def || doc.slots.length >= RIG_MAX_SLOTS) return doc;
  if (def.code === SPLIT_CODE && lane !== 0) return doc; // one level of splits
  const slot: RigSlot = { id: doc.nextId, code, on: true, lane, params: moduleDefaults(def, resolve) };
  const slots = [...doc.slots];
  slots.splice(Math.max(0, Math.min(slots.length, at)), 0, slot);
  return normalizeRig({ ...doc, slots, nextId: doc.nextId + 1 });
}

/** Move the slot `id` (and, for a split, its lanes) to before index `at`, into `lane`. */
export function moveSlot(doc: RigDoc, id: number, at: number, lane: 0 | 1 | 2 = 0): RigDoc {
  const from = doc.slots.findIndex((s) => s.id === id);
  if (from < 0) return doc;
  const isSplit = doc.slots[from].code === SPLIT_CODE;
  let count = 1;
  if (isSplit) while (from + count < doc.slots.length && doc.slots[from + count].lane !== 0) count++;
  if (isSplit && lane !== 0) return doc;
  if (at > from && at <= from + count) return doc; // onto itself
  const slots = [...doc.slots];
  const moved = slots.splice(from, count);
  moved[0] = { ...moved[0], lane };
  const dest = at > from ? at - count : at;
  slots.splice(Math.max(0, Math.min(slots.length, dest)), 0, ...moved);
  return normalizeRig({ ...doc, slots });
}

export function removeSlot(doc: RigDoc, id: number): RigDoc {
  const from = doc.slots.findIndex((s) => s.id === id);
  if (from < 0) return doc;
  let count = 1;
  if (doc.slots[from].code === SPLIT_CODE) while (from + count < doc.slots.length && doc.slots[from + count].lane !== 0) count++;
  const slots = [...doc.slots];
  slots.splice(from, count);
  return normalizeRig({ ...doc, slots });
}

export function patchSlot(doc: RigDoc, id: number, fn: (s: RigSlot) => RigSlot): RigDoc {
  return { ...doc, slots: doc.slots.map((s) => (s.id === id ? fn(s) : s)) };
}

/** Assign (or re-range) a macro target; a target already on that knob is replaced. */
export function assignMacro(doc: RigDoc, m: number, t: RigTarget): RigDoc {
  const targets = doc.targets.map((ts, i) => (i !== m ? ts : [...ts.filter((x) => !(x.id === t.id && x.key === t.key)), t].slice(-RIG_MAX_TARGETS)));
  return { ...doc, targets };
}
export function unassignMacro(doc: RigDoc, m: number, id: number, key: string): RigDoc {
  return { ...doc, targets: doc.targets.map((ts, i) => (i !== m ? ts : ts.filter((x) => !(x.id === id && x.key === key)))) };
}

// ── topology ────────────────────────────────────────────────────────────────────────────────────
export type RigGroup = { kind: 'series'; slot: RigSlot } | { kind: 'split'; slot: RigSlot; a: RigSlot[]; b: RigSlot[] };

export function rigGroups(doc: RigDoc): RigGroup[] {
  const out: RigGroup[] = [];
  for (const s of doc.slots) {
    if (s.lane === 0) {
      out.push(s.code === SPLIT_CODE ? { kind: 'split', slot: s, a: [], b: [] } : { kind: 'series', slot: s });
    } else {
      const g = out[out.length - 1];
      if (g?.kind === 'split') (s.lane === 1 ? g.a : g.b).push(s);
    }
  }
  return out;
}

/** Latency (samples) a module adds, as far as the graph knows it. */
export function moduleLatency(slot: RigSlot, params: Record<string, number>, sr: number, node?: FxNode): number {
  const def = rigModule(slot.code);
  if (!def || !slot.on) return 0;
  const reported = (node as { latency?: number } | undefined)?.latency ?? 0;
  if (def.device === 'tubeamp') return reported + tubeAmpLatency(params, sr);
  if (def.device === 'pitch') return reported + pitchLatency(params, sr);
  return reported;
}

// ── the live device ─────────────────────────────────────────────────────────────────────────────
const dbToGain = (db: number) => Math.pow(10, db / 20);

interface SplitNodes {
  inA: GainNode; inB: GainNode; outA: GainNode; outB: GainNode; delayA: DelayNode; delayB: DelayNode;
  panA: StereoPannerNode; panB: StereoPannerNode; sum: GainNode;
  lp: BiquadFilterNode[]; hp: BiquadFilterNode[];
  splitter: ChannelSplitterNode; mergeA: ChannelMergerNode; mergeB: ChannelMergerNode;
  input: GainNode;
}

/**
 * The rack as one FxNode: input → input trim → [modules / splits] → output trim, blended with a
 * latency-matched dry path by Mix. Structure changes rewire; knob moves only push params.
 */
export class RigRackDevice implements FxNode {
  readonly input: GainNode;
  readonly output: GainNode;
  readonly pre: AnalyserNode;
  readonly post: AnalyserNode;
  private readonly ctx: BaseAudioContext;
  private readonly resolve: Resolve;
  private readonly inGain: GainNode;
  private readonly wet: GainNode;
  private readonly dry: GainNode;
  private readonly dryDelay: DelayNode;
  private readonly outGain: GainNode;
  private nodes = new Map<number, { node: FxNode; code: number; sig: string }>();
  private splits = new Map<number, SplitNodes>();
  private topo = '';
  private doc: RigDoc = emptyRig();
  private bpm = 120;
  private disposed = false;

  constructor(ctx: BaseAudioContext, resolve: Resolve) {
    this.ctx = ctx;
    this.resolve = resolve;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.pre = ctx.createAnalyser(); this.pre.fftSize = 2048; this.pre.smoothingTimeConstant = 0.7;
    this.post = ctx.createAnalyser(); this.post.fftSize = 2048; this.post.smoothingTimeConstant = 0.7;
    this.inGain = ctx.createGain();
    this.wet = ctx.createGain();
    this.dry = ctx.createGain();
    this.dryDelay = ctx.createDelay(1);
    this.outGain = ctx.createGain();
    this.input.connect(this.pre);
    this.input.connect(this.inGain);
    this.input.connect(this.dryDelay); this.dryDelay.connect(this.dry); this.dry.connect(this.output);
    this.wet.connect(this.outGain); this.outGain.connect(this.output);
    this.output.connect(this.post);
    this.inGain.connect(this.wet); // an empty rack passes its input
  }

  /** The module device of slot `id` — the editor reads its meters. */
  slotNode(id: number): FxNode | undefined { return this.nodes.get(id)?.node; }
  /** The decoded rack the graph is running. */
  get rig(): RigDoc { return this.doc; }

  setParams(p: Record<string, number>): void {
    if (this.disposed) return;
    const doc = decodeRig(p, this.resolve);
    this.doc = doc;
    this.inGain.gain.value = dbToGain(doc.input);
    this.outGain.gain.value = dbToGain(doc.output);
    const mix = Math.max(0, Math.min(1, doc.mix / 100));
    this.wet.gain.value = mix;
    this.dry.gain.value = 1 - mix;
    // Devices: create what's new, drop what's gone, push params only where they changed.
    const want = new Map(doc.slots.filter((s) => s.code !== SPLIT_CODE).map((s) => [s.id, s]));
    for (const [id, e] of [...this.nodes]) {
      const s = want.get(id);
      if (!s || s.code !== e.code || !s.on) { e.node.dispose(); this.nodes.delete(id); this.topo = '#'; }
    }
    for (const s of want.values()) {
      if (!s.on) continue;
      let e = this.nodes.get(s.id);
      if (!e) {
        const def = rigModule(s.code)!;
        const d = this.resolve(def.device);
        if (!d) continue;
        e = { node: d.create(this.ctx), code: s.code, sig: '' };
        e.node.setTempo?.(this.bpm);
        // a Rust module reports its latency once it is in the path: line the lanes up again then
        void e.node.ready?.().then(() => { if (!this.disposed) this.compensate(); });
        this.nodes.set(s.id, e);
        this.topo = '#';
      }
      const eff = effectiveParams(doc, s);
      const sig = JSON.stringify(eff);
      if (sig !== e.sig) { e.node.setParams(eff); e.sig = sig; }
    }
    const topo = rigGroups(doc).map((g) => (g.kind === 'series' ? `${g.slot.id}${g.slot.on ? '' : 'x'}` : `S${g.slot.id}${g.slot.on ? '' : 'x'}[${g.a.map((s) => s.id + (s.on ? '' : 'x')).join(',')}|${g.b.map((s) => s.id + (s.on ? '' : 'x')).join(',')}]m${Math.round(g.slot.params.mode ?? 0)}`)).join('>');
    if (topo !== this.topo) { this.topo = topo; this.rewire(); }
    this.updateSplits();
    this.compensate();
  }

  private disconnectAll(): void {
    try { this.inGain.disconnect(); } catch { /* */ }
    for (const { node } of this.nodes.values()) { try { node.output.disconnect(); } catch { /* */ } if (node.post) { try { node.output.connect(node.post); } catch { /* */ } } }
    for (const sp of this.splits.values()) this.disposeSplit(sp);
    this.splits.clear();
  }

  private disposeSplit(sp: SplitNodes): void {
    for (const n of [sp.input, sp.inA, sp.inB, sp.outA, sp.outB, sp.delayA, sp.delayB, sp.panA, sp.panB, sp.sum, sp.splitter, sp.mergeA, sp.mergeB, ...sp.lp, ...sp.hp]) { try { n.disconnect(); } catch { /* */ } }
  }

  /** Chain `slots` from `from`; returns the last node. Bypassed slots are skipped. */
  private chain(from: AudioNode, slots: RigSlot[]): AudioNode {
    let at = from;
    for (const s of slots) {
      const e = this.nodes.get(s.id);
      if (!s.on || !e) continue;
      at.connect(e.node.input);
      at = e.node.output;
    }
    return at;
  }

  private makeSplit(mode: number): SplitNodes {
    const c = this.ctx;
    const g = () => c.createGain();
    const bq = (type: BiquadFilterType) => { const f = c.createBiquadFilter(); f.type = type; f.Q.value = Math.SQRT1_2; return f; };
    const sp: SplitNodes = {
      input: g(), inA: g(), inB: g(), outA: g(), outB: g(), delayA: c.createDelay(1), delayB: c.createDelay(1),
      panA: c.createStereoPanner(), panB: c.createStereoPanner(), sum: g(),
      lp: [bq('lowpass'), bq('lowpass')], hp: [bq('highpass'), bq('highpass')],
      splitter: c.createChannelSplitter(2), mergeA: c.createChannelMerger(2), mergeB: c.createChannelMerger(2),
    };
    if (mode === 1) {
      // Linkwitz–Riley 4th order: two Butterworth sections each side, the bands sum flat.
      sp.input.connect(sp.lp[0]); sp.lp[0].connect(sp.lp[1]); sp.lp[1].connect(sp.inA);
      sp.input.connect(sp.hp[0]); sp.hp[0].connect(sp.hp[1]); sp.hp[1].connect(sp.inB);
    } else if (mode === 2) {
      // Left into lane A, right into lane B (each lane gets its side on both channels).
      sp.input.connect(sp.splitter);
      sp.splitter.connect(sp.mergeA, 0, 0); sp.splitter.connect(sp.mergeA, 0, 1);
      sp.splitter.connect(sp.mergeB, 1, 0); sp.splitter.connect(sp.mergeB, 1, 1);
      sp.mergeA.connect(sp.inA); sp.mergeB.connect(sp.inB);
    } else {
      sp.input.connect(sp.inA); sp.input.connect(sp.inB);
    }
    sp.outA.connect(sp.delayA); sp.delayA.connect(sp.panA); sp.panA.connect(sp.sum);
    sp.outB.connect(sp.delayB); sp.delayB.connect(sp.panB); sp.panB.connect(sp.sum);
    return sp;
  }

  private rewire(): void {
    this.disconnectAll();
    let at: AudioNode = this.inGain;
    for (const g of rigGroups(this.doc)) {
      if (g.kind === 'series') { at = this.chain(at, [g.slot]); continue; }
      if (!g.slot.on) { at = this.chain(at, g.a); continue; } // a bypassed split passes lane A only
      const sp = this.makeSplit(Math.round(g.slot.params.mode ?? 0));
      at.connect(sp.input);
      this.chain(sp.inA, g.a).connect(sp.outA);
      this.chain(sp.inB, g.b).connect(sp.outB);
      this.splits.set(g.slot.id, sp);
      at = sp.sum;
    }
    at.connect(this.wet);
  }

  private updateSplits(): void {
    for (const g of rigGroups(this.doc)) {
      if (g.kind !== 'split') continue;
      const sp = this.splits.get(g.slot.id);
      if (!sp) continue;
      const p = g.slot.params;
      const x = Math.max(0, Math.min(1, p.xfade ?? 0.5));
      // Parallel lanes carry the same signal: a linear crossfade keeps the centre at unity.
      // Crossover / L-R lanes carry different signals that must sum back: both at full in the
      // middle, the fader then fades one lane out.
      const parallel = Math.round(p.mode ?? 0) === 0;
      const ga = parallel ? 1 - x : Math.min(1, 2 * (1 - x));
      const gb = parallel ? x : Math.min(1, 2 * x);
      sp.outA.gain.value = ga * dbToGain(p.levelA ?? 0);
      sp.outB.gain.value = gb * dbToGain(p.levelB ?? 0);
      sp.panA.pan.value = Math.max(-1, Math.min(1, p.panA ?? 0));
      sp.panB.pan.value = Math.max(-1, Math.min(1, p.panB ?? 0));
      const f = Math.max(40, Math.min(16000, p.freq ?? 400));
      for (const b of [...sp.lp, ...sp.hp]) b.frequency.value = f;
    }
  }

  /** Line parallel lanes up and the dry path with the wet (all in samples, then seconds). */
  private compensate(): void {
    const sr = this.ctx.sampleRate;
    const lat = (s: RigSlot) => moduleLatency(s, effectiveParams(this.doc, s), sr, this.nodes.get(s.id)?.node);
    let total = 0;
    for (const g of rigGroups(this.doc)) {
      if (g.kind === 'series') { total += lat(g.slot); continue; }
      if (!g.slot.on) { total += g.a.reduce((a, s) => a + lat(s), 0); continue; }
      const la = g.a.reduce((a, s) => a + lat(s), 0);
      const lb = g.b.reduce((a, s) => a + lat(s), 0);
      const sp = this.splits.get(g.slot.id);
      if (sp) {
        sp.delayA.delayTime.value = Math.max(0, lb - la) / sr;
        sp.delayB.delayTime.value = Math.max(0, la - lb) / sr;
      }
      total += Math.max(la, lb);
    }
    this.dryDelay.delayTime.value = Math.min(1, total / sr);
  }

  setTempo(bpm: number): void {
    this.bpm = bpm;
    for (const { node } of this.nodes.values()) node.setTempo?.(bpm);
  }

  ready(): Promise<void> {
    return Promise.all([...this.nodes.values()].map(({ node }) => node.ready?.())).then(() => { if (!this.disposed) this.compensate(); });
  }

  dispose(): void {
    this.disposed = true;
    this.disconnectAll();
    for (const { node } of this.nodes.values()) node.dispose();
    this.nodes.clear();
    for (const n of [this.input, this.output, this.pre, this.post, this.inGain, this.wet, this.dry, this.dryDelay, this.outGain]) { try { n.disconnect(); } catch { /* */ } }
  }
}
