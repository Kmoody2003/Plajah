// Recording chains: how a real engineer would record each acoustic instrument, built as
// ordinary insert devices (micsim → pre/EQ → compressor → tape) so the chain can be reordered,
// bypassed or edited like any other device.
//
// Chora's acoustic instruments are physical models, not samples: what comes out of the model is
// the instrument's own vibration with no microphone in it. "Recording" it means putting a mic
// somewhere near it. So mic modelling is the first insert on the channel. Every channel strip
// offers it, OFF until a chain, a mix template or an instrument preset turns it on.
//
// Two ways to get a chain:
//   • a placement setup (Close / Near / Mid / Far) — the textbook way to mic that source;
//   • an engineer's chain — one of the ten Engineer Council seats doing it their way.
// Every device a chain adds carries `data.chain`, so picking another chain swaps those devices and
// leaves anything you added yourself in place.

import { newInstance, type FxInstance } from './devices';
import { MIC_MODELS, MIC_SOURCES } from './micModels';
import { ENGINEER_SEATS, engineerById, type EngineerSeat, type SourceFamily } from '../../council/engineerCouncil';

/** MIC_SOURCES index → the family the council talks about. */
const FAMILY: SourceFamily[] = [
  'vocal', 'guitar', 'guitar', 'keys', 'keys', 'strings', 'strings', 'bass', 'drums', 'drums', 'drums',
  'drums', 'perc', 'brass', 'brass', 'woodwind', 'woodwind', 'vocal', 'ensemble', 'amp', 'perc', 'world',
];
export const sourceFamily = (source: number): SourceFamily => FAMILY[source] ?? 'vocal';

/** The textbook main mic for each source (MIC_MODELS index). */
const TEXTBOOK_MIC = [2, 5, 5, 4, 2, 5, 2, 0, 12, 6, 8, 4, 6, 10, 10, 0, 5, 0, 13, 6, 4, 5];

export interface ChainChoice {
  id: string;
  label: string;
  group: 'Placement' | 'Engineer Council';
  /** One line on what it is / why, shown under the picker. */
  note: string;
}

/** The chain choices for a source: four placements, then the ten engineers. */
export function chainChoices(source: number): ChainChoice[] {
  const src = MIC_SOURCES[source] ?? MIC_SOURCES[0];
  const placements: ChainChoice[] = src.places.map((p, i) => ({
    id: `place:${i}`, label: `${['Close', 'Near', 'Mid', 'Far'][i]} · ${p}`, group: 'Placement',
    note: `${MIC_MODELS[TEXTBOOK_MIC[source] ?? 2].name} at ${fmtCm(src.startCm[i])}${i === 3 ? ', with the room' : ''}.`,
  }));
  const seats = ENGINEER_SEATS.map((s): ChainChoice => ({ id: `seat:${s.id}`, label: `${s.name} · ${s.title}`, group: 'Engineer Council', note: engineerNote(s, source) }));
  return [...placements, ...seats];
}

const fmtCm = (cm: number) => (cm >= 100 ? `${(cm / 100).toFixed(1)} m` : `${cm} cm`);

/** What this engineer would say about recording this source. */
export function engineerNote(seat: EngineerSeat, source: number): string {
  const st = seat.style;
  const mic = MIC_MODELS[drumMic(st.mics[sourceFamily(source)] ?? st.anyMic, source)];
  const src = MIC_SOURCES[source] ?? MIC_SOURCES[0];
  const place = src.places[bestPlace(seat, source)];
  const far = st.farMic >= 0 ? ` plus ${MIC_MODELS[st.farMic].name} ${st.farDist} m back` : '';
  const tape = st.tape ? `, to tape at ${['7.5', '15', '30'][st.tape.speed]} ips` : '';
  const comp = st.comp === 'none' ? 'no compression' : { fetcomp: 'FET', optocomp: 'opto', ferrobus: 'VCA', comp: 'clean digital' }[st.comp] + ' compression';
  return `${mic.name} at the ${place.toLowerCase()}${far}; ${comp}${tape}. ${seat.philosophy.split('. ')[0]}.`;
}

/** Where each seat puts the main mic: close-in seats take placement 0–1, distant ones 2–3. */
function bestPlace(seat: EngineerSeat, source: number): number {
  const d = seat.style.distance;
  if (source === 17) return d < 0.8 ? 0 : d < 1.3 ? 1 : d < 2 ? 2 : 3; // vocal: distance is the placement
  return d < 0.8 ? 0 : d < 1.3 ? 1 : d < 2.2 ? 2 : 3;
}

const tag = (inst: FxInstance | null, chain: string): FxInstance | null => (inst ? { ...inst, data: { ...(inst.data ?? {}), chain } } : null);
function make(type: string, chain: string, params: Record<string, number>): FxInstance | null {
  const inst = tag(newInstance(type), chain);
  if (inst) Object.assign(inst.params, params);
  return inst;
}

/** A placement setup: just the mic (and pre), the textbook way. */
function placementChain(source: number, place: number): FxInstance[] {
  const src = MIC_SOURCES[source] ?? MIC_SOURCES[0];
  const far = place === 3;
  const mic = make('micsim', `place:${place}`, {
    source, place, dist: src.startCm[place], micA: TEXTBOOK_MIC[source] ?? 2, pattern: far ? 0 : 2, angle: 0,
    micB: far ? 13 : -1, distB: Math.min(10, Math.max(2, src.startCm[place] / 50)), patternB: 0, blend: far ? 0.4 : 0,
    room: far ? 0.55 : 0.3, align: 1, pre: 0, preGain: 0.2, lowCut: sourceFamily(source) === 'vocal' ? 80 : 20, width: 0.35, output: 0,
  });
  return mic ? [mic] : [];
}

/** An engineer's whole chain for this source. */
function seatChain(seat: EngineerSeat, source: number): FxInstance[] {
  const st = seat.style;
  const src = MIC_SOURCES[source] ?? MIC_SOURCES[0];
  const id = `seat:${seat.id}`;
  const place = bestPlace(seat, source);
  const fam = sourceFamily(source);
  const lowCut = fam === 'vocal' || fam === 'woodwind' || fam === 'brass' ? 75 : fam === 'bass' || fam === 'drums' ? 20 : 50;
  const out: (FxInstance | null)[] = [
    make('micsim', id, {
      source, place, dist: Math.max(2, Math.min(800, src.startCm[place] * st.distance)),
      micA: drumMic(seatMic(seat, fam), source), pattern: st.pattern, angle: fam === 'amp' && st.comp === 'optocomp' ? 15 : 0,
      micB: st.farMic, distB: st.farDist, patternB: st.farMic === 10 || st.farMic === 11 ? 5 : 0, blend: st.farMic >= 0 ? st.blend : 0,
      room: st.room, align: st.align ? 1 : 0, pre: st.pre, preGain: st.preDrive, lowCut, width: fam === 'ensemble' || fam === 'keys' ? 0.6 : 0.35, output: 0,
    }),
  ];
  if (st.eq === 'wexford') out.push(make('wexford', id, { gain: 6 + 14 * st.preDrive, hpf: fam === 'vocal' ? 2 : 0, lowFreq: fam === 'bass' || fam === 'drums' ? 2 : 3, lowGain: fam === 'vocal' ? -2 : 1.5, midFreq: fam === 'vocal' ? 3 : 2, midGain: 2, highGain: 2 }));
  if (st.eq === 'ferrostrip') out.push(make('ferrostrip', id, { input: 8 * st.preDrive, hpf: lowCut > 20 ? lowCut : 16, lfFreq: fam === 'drums' ? 100 : 200, lfGain: fam === 'drums' || fam === 'bass' ? 3 : -2, mfFreq: 1500, mfGain: fam === 'drums' ? -2 : 1, hfFreq: 10000, hfGain: 3 }));
  if (st.eq === 'programeq') out.push(make('programeq', id, { lowFreq: fam === 'bass' || fam === 'drums' ? 2 : 3, lowBoost: fam === 'bass' ? 3 : 1, lowAtten: fam === 'bass' ? 2 : 1, highFreq: 4, highBoost: 3, bandwidth: 7, highAttenFreq: 2, highAtten: 1, drive: 0.25 }));
  if (st.eq === 'eq') out.push(make('eq', id, { hp: lowCut, f2: 350, g2: -2.5, q2: 1.2, f4: 12000, g4: 1.5 }));
  const a = st.compAmount;
  if (st.comp === 'fetcomp') out.push(make('fetcomp', id, { input: 14 + 18 * a, output: -6 - 14 * a, attack: fam === 'drums' ? 3 : 5, release: 5, ratio: a > 0.8 ? 4 : 0, mix: a > 0.8 ? 60 : 100 }));
  if (st.comp === 'optocomp') out.push(make('optocomp', id, { peak: 25 + 45 * a, gain: 4 + 12 * a, mode: 0, emphasis: fam === 'vocal' ? 0.3 : 0 }));
  if (st.comp === 'ferrobus') out.push(make('ferrobus', id, { threshold: -8 - 14 * a, ratio: 2 + 4 * a, attack: 10, release: 300, knee: 0.6 }));
  if (st.comp === 'comp') out.push(make('comp', id, { threshold: -14 - 12 * a, ratio: 2 + 2 * a, attack: 15, release: 150, knee: 12, makeup: 0 }));
  if (st.tape) out.push(make('tapedeck', id, { speed: st.tape.speed, formula: st.tape.formula, input: st.tape.level, bump: 0.5, flutter: 0.2, hiss: 0.1 }));
  return out.filter((x): x is FxInstance => !!x);
}

const seatMic = (seat: EngineerSeat, fam: SourceFamily) => seat.style.mics[fam] ?? seat.style.anyMic;
const DYNAMICS = new Set([6, 7, 8, 9, 12]);
/**
 * Inside the drum family the drum decides the dynamic: an engineer who reaches for a dynamic puts
 * the kick dynamic in the kick, the large-capsule dynamic on toms, and a condenser over the kit.
 * Engineers who mic drums with condensers, omnis or ribbons keep their choice.
 */
function drumMic(mic: number, source: number): number {
  if (!DYNAMICS.has(mic)) return mic;
  if (source === 8) return mic === 9 ? 9 : 12; // kick (variable-D stays: it is a kick mic too)
  if (source === 10) return 8;                 // toms
  if (source === 11) return 4;                 // overheads: never a dynamic
  return mic;
}

/** The devices a chain choice builds for a source. */
export function buildChain(choiceId: string, source: number): FxInstance[] {
  if (choiceId.startsWith('place:')) return placementChain(source, Number(choiceId.slice(6)) || 0);
  if (choiceId.startsWith('seat:')) { const seat = engineerById(choiceId.slice(5)); return seat ? seatChain(seat, source) : []; }
  return [];
}

/** Apply a chain to a channel: the previous chain's devices go, yours stay, the new chain leads. */
export function applyChain(inserts: FxInstance[], choiceId: string, source: number): FxInstance[] {
  const keep = inserts.filter((i) => !(i.data && typeof i.data.chain === 'string'));
  return [...buildChain(choiceId, source), ...keep];
}

/** The plain mic the strip's (off) recording slot becomes when you switch it on. */
/** Chain mics placed inside the instrument (an instrument with its own mic geometry —
 *  fx/inModelMic.ts). Only the chain's own mics change; a mic the user added keeps its setting. */
export function markInModel(inserts: FxInstance[]): FxInstance[] {
  return inserts.map((f) => (f.type === 'micsim' && f.data?.chain && (f.params.inModel ?? 0) < 0.5 ? { ...f, params: { ...f.params, inModel: 1 } } : f));
}

export function defaultMic(source: number): FxInstance[] { return placementChain(source, 1).map((m) => ({ ...m, data: { ...(m.data ?? {}), chain: 'strip' } })); }

/** The chain id currently on a channel (or null). */
export const currentChain = (inserts: FxInstance[]): string | null => {
  const c = inserts.find((i) => i.data && typeof i.data.chain === 'string')?.data?.chain;
  return typeof c === 'string' ? c : null;
};

// ── Which source an instrument is ────────────────────────────────────────────
const KEYWORDS: [RegExp, number][] = [
  [/nylon|classical guitar|flamenco/i, 2],
  [/upright piano|honky|spinet/i, 4],
  [/upright bass|double bass|contrabass|acoustic bass/i, 7],
  [/acoustic|steel.?string|dreadnought|12.?string|folk guitar/i, 1],
  [/grand|concert piano|piano/i, 3],
  [/violin|viola|fiddle/i, 5],
  [/cello/i, 6],
  [/kick|bass drum/i, 8],
  [/snare/i, 9],
  [/\btoms?\b/i, 10],
  [/\bkit\b|drums|overhead/i, 11],
  [/conga|bongo|djembe|tabla|cajon|cajón|darbuka|hand ?drum|frame drum|taiko/i, 12],
  [/trumpet|cornet|flugel/i, 13],
  [/trombone|french horn|\bhorns?\b|tuba|euphonium|brass/i, 14],
  [/sax/i, 15],
  [/flute|clarinet|oboe|bassoon|recorder|whistle|woodwind|shakuhachi|duduk|\bney\b/i, 16],
  [/vocal|voice|singer|soprano|\balto\b|tenor|baritone/i, 17],
  [/choir|ensemble|chorus|section|orchestra/i, 18],
  [/\bamp\b|\bcab\b|electric guitar|fulgur/i, 19],
  [/marimba|vibes|vibraphone|xylophone|glock|harp|kalimba|mallet|celesta/i, 20],
  [/oud|kora|sitar|koto|banjo|bouzouki|charango|\bsaz\b|pipa|guzheng|erhu|balalaika|mandolin|ukulele/i, 21],
];
const ENGINE_DEFAULT: Record<string, number> = { tonos: 21, soma: 11, voice: 17, vox: 17, fulgur: 19, gravis: 7, orchestra: 18, kera: 3, clavis: 3 };

/** Best guess at which source an instrument track is, from its engine and preset name. */
export function sourceForInstrument(engine?: string, presetName?: string): number {
  const text = `${presetName ?? ''} ${engine ?? ''}`;
  for (const [re, idx] of KEYWORDS) if (re.test(text)) return idx;
  return ENGINE_DEFAULT[engine ?? ''] ?? 0;
}
