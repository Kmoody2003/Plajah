// VOX sacred voices from across cultures, set 2: Indian taan and Arab mawwal runs (women and
// men), Central African yodel polyphony, Xhosa umngqokolo, Zulu isicathamiya, Northern Plains
// powwow, Inuit katajjaq, and Latin monastic hymnody (monks and nuns).
//
// Every melody here is written for Plajah in the grammar of its tradition, not transcribed from a
// recording or a ceremony. Non-Latin pieces are wordless (vowels, hums, vocables).
// Ceremonial traditions (powwow, katajjaq, BaAka song) are evoked by vocal technique only. Before
// anything goes on air, it should be reviewed with people from those communities
// (docs/endless-hour/voice-study.md §6).

import type { VNote, VoiceParams, Ornament, Vowel } from './engine';
import type { Section } from './ensemble';
import { chain, YAMAN, type VoxPreset } from './presets';
import { hymnLine } from './latin';
import * as VT from './voiceTypes';

type Step = [number, number, Partial<VNote>?];
const phrases = (...cs: { notes: VNote[] }[]) => cs.flatMap((c) => c.notes);
const scoop = (c: number, d: number): Ornament => ({ k: 'scoop', c, d });
const fall = (c: number, d: number): Ornament => ({ k: 'fall', c, d });
const kampita = (ext: number, rate = 4.5, delay = 0.12): Ornament => ({ k: 'kampita', ext, rate, delay });
const andolan = (ext: number, rate = 1.3): Ornament => ({ k: 'andolan', ext, rate });
/** fast run: each note glides 25–35 ms and gets a light aakar re-articulation */
const run = (cs: number[], d: number, x: Partial<VNote> = {}): Step[] => cs.map((c) => [c, d, { glide: 0.03, art: 0.4, ...x }]);
/** gamak taan: every note shaken by a full oscillation */
const gamak = (cs: number[], d: number): Step[] => cs.map((c) => [c, d, { glide: 0.04, art: 0.25, orn: [kampita(65, 1 / d, 0)] }]);
/** tahrir: rapid flips between a note and its upper neighbour with a register break (Arab ornament) */
const tahrir = (lo: number, hi: number, n: number, d = 0.07): Step[] =>
  Array.from({ length: n }, (_, i) => [i % 2 ? hi : lo, d, { glide: 0.012, reg: i % 2 ? 0.65 : 0 }] as Step);

/** Generic woman: female vowel table (not a scaled man), longer open phase, posterior-gap breath.
 *  Culture presets below use the specific singer types in voiceTypes.ts instead. */
export const FEMALE: Partial<VoiceParams> = {
  sex: 1, closure: 0.06, tract: 1, oq: 0.62, sq: 2.3, tiltHz: 4800, aspiration: 0.18, leak: 0.02, jitter: 0.004, shimmer: 0.03,
  drift: 5, vibRate: 5.6, vibExt: 18, vibDelay: 0.6, singer: 0.15, attack: 0.12, release: 0.4, bloom: 0.25, softBreathy: 0.55,
};

// ── India: taan (fast runs) ─────────────────────────────────────────────────────────────────
const Y = YAMAN;
const S2 = 1200;
export const TAAN_FEMALE: VoxPreset = {
  id: 'taan-female', name: 'Hindustani taan, woman (Yaman)', seconds: 24,
  blurb: 'Sa = A3. A short alap, then a straight run up and down (sapat taan, ~11 notes/s), a pattern run in threes, and a gamak taan with every note shaken; home to Sa.',
  params: { ...VT.HINDUSTANI_F, tonicHz: 220, vowel: 'a' },
  notes: () => phrases(
    chain(0.5, [[Y.N_, 0.7, { orn: [scoop(80, 0.2)] }], [Y.S, 1.6, { glide: 0.6 }], [Y.G, 1.8, { glide: 0.6 }], [Y.R, 0.6, { glide: 0.3 }], [Y.S, 1.4, { glide: 0.5 }]], { a: 0.75 }),
    chain(7.4, [...run([Y.S, Y.R, Y.G, Y.Mt, Y.P, Y.D, Y.N, S2, Y.N, Y.D, Y.P, Y.Mt, Y.G, Y.R], 0.088), [Y.S, 1.3, { glide: 0.05 }]], { a: 0.85 }),
    chain(10.4, [...run([Y.S, Y.R, Y.G, Y.R, Y.G, Y.Mt, Y.G, Y.Mt, Y.P, Y.Mt, Y.P, Y.D, Y.P, Y.D, Y.N, Y.D, Y.N, S2], 0.085), [S2, 1.4, { glide: 0.05 }],
      ...run([Y.N, Y.D, Y.P, Y.Mt, Y.G, Y.R], 0.09), [Y.S, 1.2, { glide: 0.06 }]], { a: 0.88 }),
    chain(17.2, [...gamak([S2, Y.N, Y.D, Y.P, Y.Mt, Y.G, Y.R], 0.2), [Y.S, 2.8, { glide: 0.2, orn: [fall(40, 0.7)] }], [Y.S, 1.0, { v: 'm' }]], { a: 0.85 }),
  ),
  probe: { t0: 12.1, t1: 13.0, hz: 440 },
};

// Raag Bhairav: komal Re and komal Dha sung low and swung (andolan)
const BH = { S: 0, r: 98, G: 386, M: 498, P: 702, d: 786, N: 1088, N_: -112 };
export const TAAN_MALE: VoxPreset = {
  id: 'taan-male', name: 'Hindustani alap + taan, man (Bhairav)', seconds: 25,
  blurb: 'Sa = C3, dawn raga Bhairav: andolan on low komal Re and komal Dha, then runs up two scale lengths and a descending gamak taan.',
  params: { ...VT.HINDUSTANI_M, tonicHz: 130.81, attack: 0.15, release: 0.45, bloom: 0.3, vowel: 'a' },
  notes: () => phrases(
    chain(0.5, [[BH.S, 1.4, { orn: [scoop(60, 0.2)] }], [BH.r, 2.6, { glide: 0.4, orn: [andolan(35, 1.2)] }], [BH.S, 1.6, { glide: 0.5 }]], { a: 0.75 }),
    chain(7, [[BH.G, 0.8], [BH.M, 0.8, { glide: 0.2 }], [BH.P, 1.2, { glide: 0.3 }], [BH.d, 2.4, { glide: 0.3, orn: [andolan(35, 1.1)] }], [BH.P, 1.6, { glide: 0.4 }]], { a: 0.8 }),
    chain(14.6, [...run([BH.S, BH.r, BH.G, BH.M, BH.P, BH.d, BH.N, 1200, BH.N, BH.d, BH.P, BH.M, BH.G, BH.r, BH.S, BH.r, BH.G, BH.M, BH.P], 0.09), [BH.P, 1.2, { glide: 0.05 }]], { a: 0.88 }),
    chain(19.8, [...gamak([1200, BH.N, BH.d, BH.P, BH.M, BH.G, BH.r], 0.21), [BH.S, 2.6, { glide: 0.25, orn: [fall(50, 0.7)] }]], { a: 0.85 }),
  ),
  probe: { t0: 8.9, t1: 9.7, hz: 130.81 * Math.pow(2, 702 / 1200) },
};

// ── Arab world: mawwal (free improvised vocal), tarab style ──────────────────────────────────
const HJ = { S: 0, b2: 110, M3: 390, P4: 500, P5: 700, b6: 800, b7: 1000, O: 1200 }; // Hijaz: the augmented 2nd 110→390
export const MAWWAL_FEMALE: VoxPreset = {
  id: 'mawwal-female', name: 'Arab mawwal, woman (maqam Hijaz)', seconds: 25,
  blurb: 'Alto tarab voice on C4: scooped call on the 5th, tahrir register flips, melisma through the augmented second, climb to the octave with vibrato, Hijaz cadence home.',
  params: { ...VT.TARAB, tonicHz: 261.63, vowel: 'a' },
  notes: () => phrases(
    chain(0.5, [[HJ.P5, 2.4, { v: 'a', orn: [scoop(300, 0.3)] }], ...tahrir(HJ.P5, HJ.b6, 7), [HJ.P5, 0.9, { glide: 0.04 }],
      ...run([HJ.b6, HJ.P5, HJ.P4, HJ.M3, HJ.P4, HJ.M3, HJ.b2], 0.13), [HJ.S, 2.2, { glide: 0.15, orn: [fall(50, 0.6)] }]], { a: 0.85 }),
    chain(8.6, [[HJ.M3, 0.6, { v: 'e', orn: [scoop(100, 0.12)] }], ...run([HJ.P4, HJ.P5, HJ.b6, HJ.b7], 0.15, { v: 'e' }), [HJ.O, 2.8, { v: 'a', glide: 0.12 }],
      ...tahrir(HJ.O, HJ.O + 200, 9, 0.065), [HJ.b7, 0.5, { glide: 0.05 }], [HJ.b6, 1.2, { glide: 0.1, orn: [kampita(22, 6, 0.3)] }]], { a: 0.92 }),
    chain(17.4, [...run([HJ.P5, HJ.b6, HJ.P5, HJ.P4, HJ.M3, HJ.P4, HJ.M3], 0.14, { v: 'a' }), [HJ.b2, 1.4, { glide: 0.12, orn: [kampita(18, 5.5, 0.4)] }], [HJ.S, 3.6, { glide: 0.35, orn: [fall(60, 0.9)] }]], { a: 0.88 }),
  ),
  probe: { t0: 10.6, t1: 11.6, hz: 523.25 },
};

const RAST = { S: 0, T: 200, Q: 350, F: 500, P: 700, L: 900, Bq: 1050, O: 1200 }; // E and B half-flat
export const MAWWAL_MALE: VoxPreset = {
  id: 'mawwal-male', name: 'Arab mawwal, man (maqam Rast)', seconds: 24,
  blurb: 'Baritone on C3 in Rast: neutral thirds and sevenths (350 / 1050 cents), sikah note held with a shake, octave climax, tahrir, slow cadence.',
  params: { ...VT.MAQAM_NASAL, tonicHz: 130.81, attack: 0.1, release: 0.45, bloom: 0.15, vowel: 'a' },
  notes: () => phrases(
    chain(0.5, [[RAST.P, 2.6, { orn: [scoop(250, 0.3)] }], ...run([RAST.L, RAST.P, RAST.F, RAST.Q, RAST.F, RAST.Q, RAST.T], 0.14), [RAST.Q, 2.0, { glide: 0.1, orn: [kampita(25, 6, 0.4)] }], [RAST.T, 0.6, { glide: 0.12 }], [RAST.S, 1.8, { glide: 0.2 }]], { a: 0.85 }),
    chain(9.6, [...run([RAST.S, RAST.T, RAST.Q, RAST.F, RAST.P, RAST.L, RAST.Bq], 0.15, { v: 'o' }), [RAST.O, 2.6, { v: 'a', glide: 0.1 }], ...tahrir(RAST.O, RAST.O + 200, 7, 0.07), [RAST.Bq, 1.2, { glide: 0.08 }], [RAST.L, 0.8, { glide: 0.1 }], [RAST.P, 1.8, { glide: 0.15 }]], { a: 0.92 }),
    chain(19, [...run([RAST.F, RAST.Q, RAST.T, RAST.Q], 0.16, { v: 'e' }), [RAST.S, 3.6, { v: 'a', glide: 0.3, orn: [fall(60, 1)] }]], { a: 0.85 }),
  ),
  probe: { t0: 11.4, t1: 12.6, hz: 261.63 },
};

// ── Central Africa: BaAka-style yodel polyphony (women) ──────────────────────────────────────
// Anhemitonic pentatonic, interlocking ostinatos, chest↔head flips on every leap (Arom 1991).
const PULSE = 0.2;
type Hit = [number, number, number, number, Vowel]; // pulse, length, cents, register, vowel
function ostinato(hits: Hit[], cycles: number, t0: number, seed: number): VNote[] {
  const out: VNote[] = [];
  let r = seed;
  for (let cyc = 0; cyc < cycles; cyc++) {
    for (const [p, len, c, reg, v] of hits) {
      r = (r * 1103515245 + 12345) & 0x7fffffff;
      if (cyc > 0 && r % 11 === 0) continue; // singers vary: sometimes a note is left out
      out.push({ t: t0 + (cyc * 12 + p) * PULSE, d: len * PULSE, c, v, reg, a: reg > 0.5 ? 0.7 : 0.85, glide: 0.015, art: 0.5 });
    }
  }
  return out;
}
const YODEL_F: Partial<VoiceParams> = { ...VT.ALTO_CHEST, tonicHz: 261.63, tract: 1, oq: 0.52, vibExt: 0, drift: 6, attack: 0.03, release: 0.12, bloom: 0, phraseArc: 0.15, inhale: 0.2 };
const YODEL_PARTS: Hit[][] = [
  [[0, 2, 0, 0, 'o'], [2, 1, 400, 0, 'o'], [3, 1, 900, 1, 'e'], [4, 2, 400, 0, 'o'], [6, 2, 0, 0, 'o'], [8, 1, 700, 1, 'e'], [9, 1, 400, 0, 'o'], [10, 2, 200, 0, 'o']],
  [[1, 1, 1200, 1, 'i'], [2, 1, 700, 0, 'o'], [3, 1, 1200, 1, 'i'], [5, 1, 1400, 1, 'i'], [6, 1, 900, 0, 'o'], [7, 1, 1200, 1, 'i'], [9, 1, 1600, 1, 'i'], [10, 1, 900, 0, 'o'], [11, 1, 1200, 1, 'i']],
  [[0, 1, 700, 0, 'a'], [1, 1, 1400, 1, 'e'], [4, 1, 700, 0, 'a'], [5, 1, 1200, 1, 'e'], [8, 1, 400, 0, 'a'], [9, 2, 1200, 1, 'e']],
  [[0, 3, 0, 0, 'a'], [4, 3, -500, 0, 'a'], [8, 3, 0, 0, 'a']],
  [[3, 1, 1900, 1, 'i'], [7, 1, 1600, 1, 'i'], [11, 1, 1900, 1, 'i']],
];
export const AKA_YODEL: VoxPreset = {
  id: 'aka-yodel', name: 'Central African yodel polyphony (5 women)', seconds: 19,
  blurb: 'Five women, five interlocking ostinatos on a pentatonic scale, every leap a chest-to-head flip; the parts enter one by one and drift and vary like a real circle.',
  params: YODEL_F, notes: () => ostinato(YODEL_PARTS[0], 7, 0.5, 1),
  ensemble: () => YODEL_PARTS.map((part, i): Section => ({
    notes: ostinato(part, 7 - Math.min(i, 2), 0.5 + Math.min(i, 2) * 12 * PULSE, 17 + i * 31),
    params: { ...YODEL_F, tract: 1 + (i - 2) * 0.025, tiltHz: 5400 * (1 + (i - 2) * 0.06) }, voices: 1, panPos: [-0.2, 0.55, -0.6, 0.1, 0.8][i], scatter: 0.008, detune: 10, breathStagger: false,
  })),
  probe: { t0: 6.0, t1: 8.4, hz: 261.63 },
};

// ── Southern Africa: Xhosa umngqokolo (women's overtone singing, after the umrhubhe mouth bow) ──
// Two fundamentals a whole tone apart, overtone melody from harmonics 4–9 (Dargie 1988, 1991).
function umngqokolo(): VNote[] {
  const out: VNote[] = [];
  const a = [6, 8, 6, 5, 6, 8, 9, 8], b = [5, 6, 8, 6, 5, 6, 8, 9];
  let t = 0.5;
  for (let k = 0; k < 6; k++) {
    const root = k % 2 ? 200 : 0;
    (k % 2 ? b : a).forEach((h, i) => out.push({ t: t + i * 0.4, d: 0.4, c: root, h, v: i === 7 ? 'u' : 'oe', a: 0.85, glide: i === 0 ? 0.08 : 0 }));
    t += 3.2;
  }
  out[out.length - 1].d = 1.8;
  return out;
}
export const UMNGQOKOLO: VoxPreset = {
  id: 'umngqokolo', name: 'Xhosa umngqokolo (woman, split-tone)', seconds: 21,
  blurb: 'A woman singing unusually low with a gritty pressed drone that alternates two roots a whole tone apart, as the mouth bow does, while a resonance picks out harmonics 5–9 in rhythm.',
  params: { ...VT.ALTO_CHEST, tonicHz: 146.83, tract: 0.95, oq: 0.42, phraseArc: 0.1, inhale: 0.25, sq: 3, tiltHz: 6500, sub: 0.2, subShift: 0.04, jitter: 0.008, shimmer: 0.06, vibExt: 0, ot: 16, otQ: 45, otPull: 0.8, singer: 0, attack: 0.15, bloom: 0, vowel: 'oe' },
  notes: umngqokolo,
  probe: { t0: 0.98, t1: 1.28, hz: 146.83, overtoneH: 8 },
};

// ── Southern Africa: isicathamiya (Zulu male a cappella, call and response) ─────────────────
// Close four-part harmony on vocables, soft "tiptoe" dynamics, deep basses, a high lead.
const CHORDS: Record<string, [number, number, number, number]> = {
  I: [0, 700, 1200, 1600], IV: [500, 900, 1200, 1700], I64: [700, 1200, 1600, 1900], V: [700, 1100, 1400, 1900],
};
function response(t: number, prog: [keyof typeof CHORDS, number, Vowel][], part: number): VNote[] {
  return prog.map(([ch, d, v], i) => ({ t: t + prog.slice(0, i).reduce((s, x) => s + x[1], 0), d, c: CHORDS[ch][part], v, a: 0.75, glide: 0.12 }));
}
const RESP1: [keyof typeof CHORDS, number, Vowel][] = [['I', 1.6, 'o'], ['IV', 1.2, 'e'], ['I64', 0.8, 'o'], ['V', 1.2, 'a'], ['I', 2.2, 'm']];
const RESP2: [keyof typeof CHORDS, number, Vowel][] = [['IV', 1.2, 'o'], ['I', 1.2, 'e'], ['V', 1.6, 'o'], ['I', 3.2, 'm']];
const ISI: Partial<VoiceParams> = { ...VT.AFRICAN_CHEST, tonicHz: 87.31, tiltHz: 3800, attack: 0.18, release: 0.4, bloom: 0.55 };
const LEAD = (t: number, cs: number[], ds: number[]): VNote[] =>
  chain(t, cs.map((c, i) => [c, ds[i], { v: (['e', 'o', 'a', 'e'] as Vowel[])[i % 4], reg: c >= 2400 ? 0.55 : 0, glide: 0.08 }] as Step), { a: 0.85 }).notes;
export const ISICATHAMIYA: VoxPreset = {
  id: 'isicathamiya', name: 'Zulu isicathamiya (11 men)', seconds: 26,
  blurb: 'A high lead calls (with falsetto touches); ten men answer in soft close harmony over deep basses on F2, swelling and hushing, ending on a hum.',
  params: ISI, notes: () => response(4.2, RESP1, 0),
  ensemble: () => {
    const lead = [...LEAD(0.5, [1900, 2100, 2400, 2100, 1900, 1600], [0.5, 0.5, 0.9, 0.5, 0.6, 0.9]), ...LEAD(11.6, [2100, 2400, 2600, 2400, 2100, 1900], [0.5, 0.6, 1.0, 0.5, 0.6, 1.2])];
    const r1 = 4.2, r2 = 15.6;
    const part = (k: number) => [...response(r1, RESP1, k), ...response(r2, RESP2, k)];
    return [
      { notes: lead, params: { ...ISI, oq: 0.5, tiltHz: 5000, singer: 0.3, bloom: 0.2 }, voices: 1, panPos: 0, gain: 0.8 },
      { notes: part(0), params: { ...ISI, tract: 0.93 }, voices: 4, detune: 10, scatter: 0.035, pan: 0.5, gain: 1.1 },
      { notes: part(1), params: ISI, voices: 2, detune: 10, scatter: 0.035, pan: 0.7 },
      { notes: part(2), params: ISI, voices: 2, detune: 10, scatter: 0.035, pan: 0.8 },
      { notes: part(3), params: { ...ISI, tiltHz: 4200 }, voices: 2, detune: 10, scatter: 0.035, pan: 0.9, gain: 0.85 },
    ];
  },
  probe: { t0: 4.6, t1: 5.6, hz: 87.31 },
};

// ── Northern Plains powwow style ─────────────────────────────────────────────────────────────
// High, tense, nasal lead "push-up"; the group repeats ("seconds"); a terraced descent of
// pentatonic steps with pulsations on held notes; women join an octave above (Nettl 1954, 1989).
const BEAT = 0.45;
const PW: Partial<VoiceParams> = { ...VT.HIGH_TENSE_M, tonicHz: 110, attack: 0.03, release: 0.25, bloom: 0.1, phraseArc: 0.2, vowel: 'e' };
const VOC: Vowel[] = ['e', 'a', 'e', 'o', 'a', 'e'];
function pwLine(t: number, cs: number[], beats: number[], a = 0.95): VNote[] {
  let x = t;
  return cs.map((c, i) => {
    const d = beats[i] * BEAT;
    const n: VNote = { t: x, d: d * 0.96, c, v: VOC[i % VOC.length], a, art: 0.8, orn: [scoop(70, 0.05)], trem: beats[i] >= 2 ? { rate: 1 / BEAT, depth: 0.45 } : undefined, rough: 0.15 };
    x += d;
    return n;
  });
}
const PUSH = [1900, 1900, 1700, 1500, 1700, 1500, 1200];
const PUSH_B = [1, 1, 1, 2, 1, 1, 2];
const DESC = [1000, 1200, 1000, 700, 500, 700, 500, 300, 0, 0];
const DESC_B = [1, 1, 2, 1, 1, 2, 1, 1, 2, 2];
export const POWWOW: VoxPreset = {
  id: 'powwow', name: 'Northern Plains powwow style (14 voices)', seconds: 24,
  blurb: 'A lead sings the high push-up on vocables, the men repeat it and carry the terraced descent with pulsing held notes, women join an octave above, then a second push-up and the final descent.',
  params: PW, notes: () => pwLine(0.5, PUSH, PUSH_B),
  ensemble: () => {
    const lead = [...pwLine(0.5, PUSH, PUSH_B, 1), ...pwLine(14.0, PUSH, PUSH_B, 1)];
    const g1 = 0.5 + 9 * BEAT;
    const men = [...pwLine(g1, [...PUSH, ...DESC], [...PUSH_B, ...DESC_B]), ...pwLine(14.0 + 9 * BEAT, DESC, DESC_B)];
    const women = [...pwLine(g1 + 9 * BEAT, DESC.map((c) => c + 1200), DESC_B, 0.75), ...pwLine(14.0 + 9 * BEAT, DESC.map((c) => c + 1200), DESC_B, 0.75)];
    return [
      { notes: lead, params: { ...PW, singer: 0.5 }, voices: 1, panPos: 0, gain: 1.2, breathStagger: false },
      { notes: men, params: PW, voices: 8, detune: 16, scatter: 0.02, pan: 0.8, breathStagger: false },
      { notes: women, params: { ...PW, ...VT.HIGH_TENSE_F, oq: 0.46 }, voices: 5, detune: 14, scatter: 0.02, pan: 0.9, gain: 0.7, breathStagger: false },
    ];
  },
  probe: { t0: 1.9, t1: 2.6, hz: 110 * Math.pow(2, 1500 / 1200) },
};

// ── Inuit katajjaq (two women, throat game) ──────────────────────────────────────────────────
// Face to face, a short rhythmic motif in canon one pulse apart: low gruff breathy sounds
// alternating with voiced higher tones (Nattiez 1983).
const KP = 0.12;
function katajjaq(offset: number, transpose: number, seed: number): VNote[] {
  const motif: ('L' | 'H' | '_')[] = ['L', 'H', 'L', 'H', 'L', 'L', 'H', '_'];
  const out: VNote[] = [];
  let r = seed;
  for (let rep = 0; rep < 16; rep++) {
    const tempo = 1 - rep * 0.012; // they speed up
    motif.forEach((m, i) => {
      if (m === '_') return;
      r = (r * 1103515245 + 12345) & 0x7fffffff;
      const t = 0.5 + (rep * motif.length + i + offset) * KP * tempo;
      out.push(m === 'L'
        ? { t, d: KP * 0.8 * tempo, c: transpose, v: 'u', rough: 1, breath: 0.55, a: 0.85, art: 1 }
        : { t, d: KP * 0.85 * tempo, c: transpose + (r % 3 === 0 ? 1000 : 700), v: 'a', reg: 0.3, a: 0.8, art: 1 });
    });
  }
  return out;
}
const KAT: Partial<VoiceParams> = { ...VT.HIGH_TENSE_F, tonicHz: 174.61, oq: 0.5, tiltHz: 5000, nasality: 0.1, attack: 0.012, release: 0.03, bloom: 0, aspiration: 0.25, phraseArc: 0, accent: 0.15, inhale: 0 };
export const KATAJJAQ: VoxPreset = {
  id: 'katajjaq', name: 'Inuit katajjaq style (two women)', seconds: 17,
  blurb: 'Two women in a rhythmic canon one pulse apart: gruff breathy low sounds against voiced higher tones, speeding up as the game goes on.',
  params: KAT, notes: () => katajjaq(0, 0, 3),
  ensemble: () => [
    { notes: katajjaq(0, 0, 3), params: KAT, voices: 1, panPos: -0.5, scatter: 0.004, breathStagger: false },
    { notes: katajjaq(1, 100, 9), params: { ...KAT, tract: 1.05 }, voices: 1, panPos: 0.5, scatter: 0.004, breathStagger: false },
  ],
  probe: { t0: 3.0, t1: 5.0, hz: 174.61 },
};

// ── Latin monastic hymn: Veni Creator Spiritus (9th c. text, public domain) ──────────────────
// The melody is written for Plajah in Gregorian mode 1 (D Dorian): syllabic, a few two-note
// neumes, line endings on A, G, E, D. A cantor sings line 1, the schola joins.
const L = [
  { syl: ['Ve', 'ni', 'Cre', 'a', 'tor', 'Spi', 'ri', 'tus'], p: [0, 300, 500, [700, 900], 700, 500, [700, 500], 700] },
  { syl: ['men', 'tes', 'tu', 'o', 'rum', 'vi', 'si', 'ta'], p: [700, 1000, 900, 700, [500, 700], 700, 500, 500] },
  { syl: ['im', 'ple', 'su', 'per', 'na', 'gra', 'ti', 'a'], p: [700, 700, 500, 300, [500, 700], 500, 300, 200] },
  { syl: ['quae', 'tu', 'cre', 'a', 'sti', 'pec', 'to', 'ra'], p: [300, 500, 200, 0, [300, 200], 200, 0, 0] },
] as const;
function hymn(lines: number[], t0: number): { notes: VNote[]; end: number } {
  const notes: VNote[] = [];
  let t = t0;
  for (const i of lines) {
    const l = hymnLine(t, [...L[i].syl], L[i].p.map((x) => (Array.isArray(x) ? [...x] : x)) as (number | number[])[], 0.5, 1.3, 0.8);
    notes.push(...l.notes);
    t = l.end + 0.7; // breath between lines
  }
  return { notes, end: t };
}
function amen(t: number) { return hymnLine(t, ['A', 'men'], [[0, 200, 300, 200], [0, -200, 0]], [1.6], 2.4, 0.78); }
export const SCHOLA: Partial<VoiceParams> = { ...VT.CHANT_BARITONE, tonicHz: 146.83, vowel: 'a' };
function hymnSections(params: Partial<VoiceParams>, voices: number, cantorParams: Partial<VoiceParams>, mix?: Partial<VoiceParams>[]): Section[] {
  const cantor = hymn([0], 0.6);
  const rest = hymn([1, 2, 3], cantor.end);
  const am = amen(rest.end + 0.2);
  return [
    { notes: cantor.notes, params: cantorParams, voices: 1, panPos: 0.1, gain: 1, breathStagger: false },
    { notes: [...rest.notes, ...am.notes], params, voices, detune: 9, scatter: 0.03, tractSpread: 0.035, pan: 0.7, breathStagger: false, mix },
  ];
}
export const HYMN_MONKS: VoxPreset = {
  id: 'hymn-monks', name: 'Latin hymn: monks (Veni Creator, mode 1)', seconds: 30,
  blurb: 'A cantor intones the first line, then a schola of 10 monks sings the verse and Amen in unison: light, steady, almost no vibrato, a resonant abbey.',
  params: SCHOLA, notes: () => hymn([0, 1, 2, 3], 0.6).notes,
  ensemble: () => hymnSections(SCHOLA, 10, { ...VT.TENOR_BRIGHT, tonicHz: 146.83, vibExt: 8, vibDelay: 1, singer: 0.35 },
    [{}, { tract: 0.94, tiltHz: 3400 }, { tract: 1.04, tiltHz: 4300, singer: 0.25 }, { tract: 0.9, oq: 0.55, tiltHz: 3100 }]),
  probe: { t0: 4.4, t1: 5.2, hz: 146.83 * Math.pow(2, 700 / 1200) },
};
const NUNS: Partial<VoiceParams> = { ...VT.SOPRANO_SACRED, tonicHz: 220, vowel: 'a' };
export const HYMN_NUNS: VoxPreset = {
  id: 'hymn-nuns', name: 'Latin hymn: nuns (Veni Creator, mode 1)', seconds: 30,
  blurb: 'The same hymn sung by Benedictine-style nuns on A: one sister intones, eight answer; head-mix voice, pure vowels, breath audible between lines.',
  params: NUNS, notes: () => hymn([0, 1, 2, 3], 0.6).notes,
  ensemble: () => hymnSections(NUNS, 8, { ...NUNS, regBase: 0.3, vibExt: 8 },
    [{}, { ...VT.YOUNG_F, regBase: 0.45 }, { tract: 0.97, regBase: 0.25, oq: 0.6 }, { tract: 1.03, regBase: 0.5 }]),
  probe: { t0: 4.4, t1: 5.2, hz: 220 * Math.pow(2, 700 / 1200) },
};

export const VOX_WORLD: VoxPreset[] = [TAAN_FEMALE, TAAN_MALE, MAWWAL_FEMALE, MAWWAL_MALE, AKA_YODEL, UMNGQOKOLO, ISICATHAMIYA, POWWOW, KATAJJAQ, HYMN_MONKS, HYMN_NUNS];
