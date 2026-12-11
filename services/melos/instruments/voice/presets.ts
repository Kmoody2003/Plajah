// VOX presets and the phrases that show them. Everything is wordless: vowels, hums, aakar,
// shouted syllables with no meaning. Phrases follow the grammars in docs/endless-hour/voice-study.md
// (opening → bloom → ornament → cadence) and are written for Plajah, not copied from recordings.

import type { VNote, VoiceParams, Vowel, Ornament } from './engine';
import type { Section } from './ensemble';

/** One legato chain. Each step: [cents, seconds, extras]. Steps after the first glide in. */
type Step = [number, number, Partial<VNote>?];
export function chain(t0: number, steps: Step[], base: Partial<VNote> = {}): { notes: VNote[]; end: number } {
  let t = t0;
  const notes: VNote[] = [];
  for (const [c, d, x] of steps) {
    notes.push({ ...base, t, d, c, ...(x ?? {}) });
    t += d;
  }
  return { notes, end: t };
}
const phrases = (...cs: { notes: VNote[] }[]) => cs.flatMap((c) => c.notes);

// Scales in cents (just / traditional intonation where it matters)
export const YAMAN = { S: 0, R: 204, G: 386, Mt: 590, P: 702, D: 884, N: 1088, N_: -112, D_: -316 };
export const BAYATI = { S: 0, Eq: 150, F: 300, G: 500, A: 700, Bb: 800, C: 1000, D2: 1200, Eq2: 1350 }; // E half-flat = quarter tone
export const DORIAN = [0, 200, 300, 500, 700, 900, 1000, 1200];

export interface VoxPreset {
  id: string;
  name: string;
  blurb: string;
  seconds: number;
  params: Partial<VoiceParams>;
  notes: () => VNote[];
  /** Render as a group instead of a single voice. */
  ensemble?: () => Section[];
  /** steady window for the measured check, and the pitch the ear should hear there */
  probe: { t0: number; t1: number; hz: number; foldHz?: number; overtoneH?: number };
}

const kampita = (ext: number, rate = 4.5, delay = 0.15): Ornament => ({ k: 'kampita', ext, rate, delay });
const scoop = (c: number, d: number): Ornament => ({ k: 'scoop', c, d });
const fall = (c: number, d: number): Ornament => ({ k: 'fall', c, d });

// ── the eight voices ────────────────────────────────────────────────────────────────────────
export const KARGYRAA: VoxPreset = {
  id: 'kargyraa', name: 'Kargyraa (Tuvan)', seconds: 22,
  blurb: 'Folds at 116 Hz, ventricular folds closing every other cycle: the heard pitch drops an octave to 58 Hz and growls. Melody comes from the vowels.',
  params: {
    tonicHz: 58.27, foldRatio: 2, sub: 0.8, subShift: 0.08, oq: 0.5, sq: 2.8, tiltHz: 3600,
    jitter: 0.01, shimmer: 0.08, drift: 4, vibExt: 0, tract: 0.92, singer: 0.12, aspiration: 0.2,
    attack: 0.25, release: 0.5, bloom: 0.2, fryOnset: 0.15, vowel: 'o',
  },
  notes: () => phrases(
    chain(0.5, [[0, 4.2, { v: 'o' }], [0, 2.4, { v: 'a' }], [0, 2.6, { v: 'oe', orn: [fall(60, 0.8)] }]], { a: 0.85 }),
    chain(11, [[0, 2.8, { v: 'u', orn: [scoop(100, 0.3)] }], [-200, 1.8, { v: 'o', glide: 0.3 }], [0, 4.6, { v: 'a', glide: 0.4, orn: [fall(150, 0.7)] }]], { a: 0.9 }),
  ),
  probe: { t0: 1.6, t1: 4.4, hz: 58.27, foldHz: 116.54 },
};

export const SYGYT: VoxPreset = {
  id: 'sygyt', name: 'Sygyt overtone', seconds: 21,
  blurb: 'Pressed drone on D3; the tongue merges F2 and F3 into one needle resonance locked to a single harmonic, which sings the melody (harmonics 8–13).',
  params: {
    tonicHz: 146.83, oq: 0.5, sq: 3, tiltHz: 7500, tract: 1.12, jitter: 0.004, shimmer: 0.03, drift: 3, vibExt: 0,
    ot: 14, otQ: 60, otPull: 0.85, singer: 0, aspiration: 0.06, attack: 0.2, release: 0.45, bloom: 0.1, vowel: 'y',
  },
  notes: () => phrases(
    chain(0.5, [[0, 1.4], [0, 1.2, { h: 9 }], [0, 1.0, { h: 10 }], [0, 1.6, { h: 12 }], [0, 0.9, { h: 10 }], [0, 0.9, { h: 9 }], [0, 0.8, { h: 8 }], [0, 1.8, { h: 9 }]], { a: 0.85 }),
    chain(11, [[0, 0.8], [0, 1.4, { h: 12 }], [0, 0.6, { h: 13 }], [0, 1.0, { h: 12 }], [0, 0.8, { h: 10 }], [0, 1.2, { h: 12 }], [0, 0.8, { h: 10 }], [0, 0.8, { h: 9 }], [0, 2.4, { h: 8 }]], { a: 0.85 }),
  ),
  probe: { t0: 4.3, t1: 5.5, hz: 146.83, overtoneH: 12 },
};

export const TIBETAN: VoxPreset = {
  id: 'tibetan', name: 'Tibetan low roar (Gyuto style)', seconds: 25,
  blurb: 'C2 at 65 Hz, lowered larynx and pressed, irregular folds; the tract rings harmonic 10, the faint "second voice" a major third up over the roar. OM on o → u → m.',
  params: {
    tonicHz: 65.41, foldRatio: 1, sub: 0.25, subShift: 0.04, oq: 0.42, sq: 3, tiltHz: 2900,
    jitter: 0.015, shimmer: 0.12, drift: 4, vibExt: 0, tract: 0.9, singer: 0.1, aspiration: 0.14,
    ot: 10, otQ: 35, otPull: 0.5, attack: 0.3, release: 0.6, bloom: 0.2, vowel: 'o',
  },
  notes: () => phrases(
    chain(0.6, [[0, 3.6, { v: 'o', h: 10 }], [0, 2.0, { v: 'u', h: 10 }], [0, 2.0, { v: 'm', h: 10 }]], { a: 0.9 }),
    chain(9.4, [[0, 3.4, { v: 'o', h: 10 }], [0, 2.2, { v: 'u', h: 10 }], [-100, 1.8, { v: 'm', h: 10, glide: 0.8 }]], { a: 0.9 }),
    chain(18, [[0, 2.6, { v: 'a', h: 10 }], [0, 2.0, { v: 'o', h: 10 }], [0, 2.0, { v: 'm', h: 10, orn: [fall(80, 1)] }]], { a: 0.95 }),
  ),
  probe: { t0: 1.4, t1: 3.8, hz: 65.41, overtoneH: 10 },
};

const Y = YAMAN;
export const ALAP: VoxPreset = {
  id: 'alap', name: 'Hindustani alap (Yaman)', seconds: 26,
  blurb: 'Aakar on Sa = C#3, just intonation. Opens from lower Ni by meend, rises through Re to a steady Ga, kampita on the return, cadences home with a hum.',
  params: {
    tonicHz: 138.59, oq: 0.56, sq: 2.4, tiltHz: 4800, jitter: 0.005, shimmer: 0.035, drift: 4,
    vibRate: 5, vibExt: 9, vibDelay: 1.2, singer: 0.3, aspiration: 0.1, attack: 0.18, release: 0.45, bloom: 0.3, vowel: 'a',
  },
  notes: () => phrases(
    chain(0.6, [[Y.N_, 0.9, { orn: [scoop(80, 0.2)] }], [Y.S, 3.6, { glide: 0.7 }]], { a: 0.7 }),
    chain(6.2, [[Y.S, 0.8], [Y.R, 1.0, { glide: 0.25 }], [Y.G, 3.2, { glide: 0.5 }], [Y.R, 0.8, { glide: 0.35 }], [Y.S, 1.8, { glide: 0.6 }], [Y.S, 1.2, { v: 'm' }]], { a: 0.8 }),
    chain(16, [[Y.N_, 0.7], [Y.R, 0.7, { glide: 0.2 }], [Y.G, 0.9, { glide: 0.15 }], [Y.Mt, 1.1, { glide: 0.25 }], [Y.G, 1.8, { glide: 0.4, orn: [kampita(38, 4.2, 0.3)] }], [Y.R, 0.7, { glide: 0.3 }], [Y.S, 3.0, { glide: 0.8, orn: [fall(40, 0.8)] }]], { a: 0.85 }),
  ),
  probe: { t0: 8.8, t1: 10.8, hz: 138.59 * Math.pow(2, 386 / 1200) },
};

const B = BAYATI;
const run = (cs: number[], d: number, x: Partial<VNote> = {}): Step[] => cs.map((c) => [c, d, { glide: 0.035, art: 0.35, ...x }]);
export const SUFI_RUN: VoxPreset = {
  id: 'sufi', name: 'Sufi run (maqam Bayati)', seconds: 21,
  blurb: 'Chest-voice call on D3 Bayati: held high note with vibrato and tahrir shake, then fast melismatic runs (~8–9 notes/s) through the quarter-tone E half-flat, cadence home.',
  params: {
    tonicHz: 146.83, oq: 0.46, sq: 2.8, tiltHz: 7000, jitter: 0.005, shimmer: 0.04, drift: 4,
    vibRate: 5.8, vibExt: 30, vibDelay: 0.5, singer: 0.5, aspiration: 0.08, attack: 0.1, release: 0.4, bloom: 0.15, vowel: 'a',
  },
  notes: () => phrases(
    chain(0.5, [
      [B.A, 2.4, { orn: [scoop(250, 0.25)] }],
      ...run([B.C, B.D2, B.C, B.Bb, B.A, B.Bb, B.A, B.G, B.F, B.G, B.F, B.Eq], 0.115),
      [B.S, 2.2, { glide: 0.12, orn: [fall(60, 0.5)] }],
    ], { a: 0.9 }),
    chain(7.6, [
      ...run([B.S, B.Eq, B.F, B.G, B.A, B.Bb, B.C, B.D2], 0.12),
      [B.Eq2, 0.35, { glide: 0.05 }],
      [B.D2, 2.2, { glide: 0.08, orn: [{ k: 'shake', rate: 7, ext: 22 }] }],
      ...run([B.C, B.Bb, B.A, B.Bb, B.A, B.G, B.F, B.G], 0.13),
      [B.Eq, 1.2, { glide: 0.08, orn: [kampita(25, 6, 0.2)] }],
      [B.S, 2.8, { glide: 0.2, orn: [fall(90, 0.6)] }],
    ], { a: 0.92 }),
  ),
  probe: { t0: 9.3, t1: 10.9, hz: 146.83 * 2 },
};

// Vedic-style recitation: anudatta (low), udatta (reference), svarita (falls from high to low).
const ACC = { A: -200, U: 0, S: 0 };
function recitation(t0: number, pattern: string, vowels: Vowel[]): { notes: VNote[]; end: number } {
  const steps: Step[] = [...pattern].map((ch, i) => {
    const last = i === pattern.length - 1;
    const c = ACC[ch as 'A' | 'U' | 'S'];
    const orn: Ornament[] = ch === 'S' ? [fall(200, 0.3)] : [];
    return [c, last ? 1.6 : 0.42, { v: last ? 'm' : vowels[i % vowels.length], art: 0.9, glide: 0.06, orn }];
  });
  return chain(t0, steps, { a: 0.75 });
}
export const WHISPER_CHANT: VoxPreset = {
  id: 'whisper', name: 'Soft whisper chant', seconds: 21,
  blurb: 'Half-voiced recitation on A2: three Vedic-style pitch accents (low, reference, falling), each syllable a breath-borne vowel, lines closing on a hum.',
  params: {
    tonicHz: 110, whisper: 0.62, aspiration: 0.5, leak: 0.04, oq: 0.78, sq: 2, tiltHz: 1700,
    jitter: 0.008, shimmer: 0.05, drift: 6, vibExt: 0, tract: 1.02, bw: 1.3, singer: 0,
    attack: 0.06, release: 0.3, bloom: 0.4, vowel: 'a',
  },
  notes: () => phrases(
    recitation(0.5, 'AUUSAUAUS', ['a', 'u', 'o', 'e', 'a', 'i', 'o', 'a']),
    recitation(7.0, 'UAUUSAAUS', ['o', 'a', 'e', 'u', 'a', 'o', 'i', 'a']),
    recitation(13.6, 'AAUSUAUUS', ['a', 'e', 'o', 'a', 'u', 'a', 'o', 'e']),
  ),
  probe: { t0: 4.3, t1: 5.6, hz: 110 },
};

// War chant: a call of short shouted syllables at 92 bpm, then a long rising cry.
function warNotes(): VNote[] {
  const beat = 60 / 92;
  const shout = (t: number, v: Vowel, d = 0.3): VNote => ({ t, d, c: 0, v, a: 1, orn: [scoop(180, 0.05), fall(260, 0.14)] });
  const out: VNote[] = [];
  let t = 0.5;
  for (let bar = 0; bar < 5; bar++) {
    out.push(shout(t, 'a'), shout(t + beat, 'a'), shout(t + 2 * beat, 'o', 0.55));
    if (bar % 2 === 1) out.push(shout(t + 3.5 * beat, 'e', 0.2));
    t += 4 * beat;
  }
  out.push(...chain(t + 0.2, [[0, 0.6, { v: 'o', orn: [scoop(300, 0.15)] }], [500, 2.6, { v: 'o', glide: 0.5, orn: [{ k: 'shake', rate: 7.5, ext: 35 }, fall(700, 0.6)] }]], { a: 1 }).notes);
  return out;
}
const WAR_PARAMS: Partial<VoiceParams> = {
  tonicHz: 155.56, oq: 0.38, sq: 3.2, tiltHz: 9000, sub: 0.18, subShift: 0.05, jitter: 0.015, shimmer: 0.1,
  drift: 8, vibExt: 0, singer: 0.35, aspiration: 0.18, attack: 0.02, release: 0.12, bloom: 0, vowel: 'a',
};
export const WAR_CHANT: VoxPreset = {
  id: 'war', name: 'War chant (18 voices)', seconds: 19,
  blurb: 'Pressed, rough shouting at D#3 with a growling octave-down section; scooped attacks, falling releases, then a long rising cry with a shake.',
  params: WAR_PARAMS,
  notes: warNotes,
  ensemble: () => [
    { notes: warNotes(), params: WAR_PARAMS, voices: 12, detune: 22, scatter: 0.025, tractSpread: 0.05, pan: 0.9, breathStagger: false },
    { notes: warNotes(), params: { ...WAR_PARAMS, sub: 0.35, tract: 0.94 }, voices: 6, octave: -1200, detune: 18, scatter: 0.03, pan: 0.7, gain: 0.9, breathStagger: false },
  ],
  probe: { t0: 14.9, t1: 15.9, hz: (155.56 / 2) * Math.pow(2, 500 / 1200) },
};

export const SULTRY: VoxPreset = {
  id: 'sultry', name: 'Sultry low female', seconds: 21,
  blurb: 'Contralto on F3, breathy and close: creaky onsets, scoops into notes, a blue note, late slow vibrato, phrases dying into fry.',
  params: {
    tonicHz: 174.61, tract: 1.16, oq: 0.7, sq: 2, tiltHz: 2700, aspiration: 0.35, leak: 0.04,
    jitter: 0.006, shimmer: 0.04, drift: 6, vibRate: 4.8, vibExt: 28, vibDelay: 0.9, fryOnset: 0.14, fryTail: 0.5,
    singer: 0.1, attack: 0.2, release: 0.6, bloom: 0.35, vowel: 'o',
  },
  notes: () => phrases(
    chain(0.5, [[0, 2.0, { v: 'm', orn: [scoop(120, 0.25)] }], [300, 1.4, { v: 'a', glide: 0.35 }], [500, 0.6, { glide: 0.15 }], [300, 2.6, { glide: 0.25, orn: [fall(100, 0.5)] }]], { a: 0.7 }),
    chain(7.8, [[700, 1.2, { v: 'o', orn: [scoop(200, 0.3)] }], [600, 0.5, { glide: 0.15 }], [500, 0.5, { glide: 0.12 }], [300, 1.0, { glide: 0.2 }], [0, 3.0, { v: 'a', glide: 0.6 }]], { a: 0.75 }),
    chain(15, [[-200, 1.0, { v: 'm', orn: [scoop(100, 0.2)] }], [0, 4.0, { v: 'o', glide: 0.5, orn: [fall(150, 0.8)] }]], { a: 0.72 }),
  ),
  probe: { t0: 2.7, t1: 3.7, hz: 174.61 * Math.pow(2, 300 / 1200) },
};

export const VOX_PRESETS: VoxPreset[] = [KARGYRAA, SYGYT, TIBETAN, ALAP, SUFI_RUN, WHISPER_CHANT, WAR_CHANT, SULTRY];

// ── groups ──────────────────────────────────────────────────────────────────────────────────
/** Small group: five monks, Gyuto style. Same chant, five bodies. */
export const SMALL_GROUP: VoxPreset = {
  ...TIBETAN, id: 'group-monks', name: 'Small group: five monks',
  blurb: 'Five low-roar voices: each its own body length, tuning, breath and timing.',
  ensemble: () => [{ notes: TIBETAN.notes(), params: TIBETAN.params, voices: 5, detune: 9, scatter: 0.05, tractSpread: 0.035, pan: 0.6 }],
};

const D = DORIAN;
function choirMelody(): VNote[] {
  return phrases(
    chain(1.5, [[D[4], 2.6, { v: 'a', orn: [scoop(60, 0.3)] }], [D[5], 0.8, { glide: 0.15 }], [D[6], 0.8, { glide: 0.15 }], [D[5], 0.8, { glide: 0.15 }], [D[4], 2.4, { glide: 0.2 }]], { a: 0.8 }),
    chain(9.8, [[D[3], 1.0, { v: 'o' }], [D[4], 0.8, { glide: 0.15 }], [D[3], 0.8, { glide: 0.15 }], [D[2], 1.0, { glide: 0.15 }], [D[1], 2.6, { glide: 0.25 }]], { a: 0.75 }),
    chain(17.4, [[D[2], 1.0, { v: 'a' }], [D[1], 0.8, { glide: 0.15 }], [D[0], 1.2, { glide: 0.2 }], [D[1], 0.8, { glide: 0.15 }], [D[0], 4.4, { v: 'o', glide: 0.3, orn: [fall(30, 1)] }]], { a: 0.8 }),
  );
}
function ison(): VNote[] {
  return phrases(
    chain(0.5, [[0, 8.8, { v: 'o' }]], { a: 0.7 }),
    chain(9.6, [[0, 7.6, { v: 'a' }]], { a: 0.7 }),
    chain(17.4, [[0, 4.0, { v: 'o' }], [0, 4.4, { v: 'm' }]], { a: 0.72 }),
  );
}
const MALE_CHOIR: Partial<VoiceParams> = { oq: 0.55, sq: 2.5, tiltHz: 4200, jitter: 0.005, shimmer: 0.035, drift: 6, vibRate: 5.2, vibExt: 18, vibDelay: 0.7, singer: 0.3, aspiration: 0.1, attack: 0.3, release: 0.6, bloom: 0.25 };
const FEMALE_CHOIR: Partial<VoiceParams> = { ...MALE_CHOIR, tract: 1.17, oq: 0.64, tiltHz: 4600, aspiration: 0.16, vibExt: 22, singer: 0.25 };

/** Massive choir: 48 singers. Ison basses hold D2 under a Dorian chant sung by men and, an octave up, women. */
export const MASSIVE_CHOIR: VoxPreset = {
  id: 'choir-massive', name: 'Massive choir (48 voices)', seconds: 27,
  blurb: 'Byzantine-style ison (14 basses on D2) under a slow Dorian chant: 14 men on D3, 20 women an octave up. Staggered breathing, real per-singer spread.',
  params: MALE_CHOIR, notes: choirMelody,
  ensemble: () => [
    { notes: ison(), params: { ...MALE_CHOIR, tonicHz: 73.42, tract: 0.95, vibExt: 10 }, voices: 14, detune: 10, scatter: 0.05, pan: 0.6, gain: 0.85 },
    { notes: choirMelody(), params: { ...MALE_CHOIR, tonicHz: 146.83 }, voices: 14, detune: 12, scatter: 0.04, pan: 0.9 },
    { notes: choirMelody(), params: { ...FEMALE_CHOIR, tonicHz: 293.66 }, voices: 20, detune: 12, scatter: 0.04, pan: 1, gain: 0.8 },
  ],
  probe: { t0: 2.4, t1: 3.9, hz: 146.83 * Math.pow(2, 700 / 1200) },
};

export const VOX_GROUPS: VoxPreset[] = [SMALL_GROUP, MASSIVE_CHOIR];
