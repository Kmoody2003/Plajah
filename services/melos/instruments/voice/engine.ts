// VOX — Plajah's physical-model voice (prototype, offline, pure TypeScript).
//
// Why a new engine and not more CANTUS (VELA) presets: VELA is a bank of sustained partials with
// a formant gain curve. A human voice is not that. It is a train of glottal PULSES, each one a
// little different (jitter, shimmer), pushed through a tube whose resonances move (vowels), with
// turbulent breath riding on the airflow. The "synth drone" sound the user heard is exactly what
// a voice sounds like with those three things missing. So VOX models the mechanism:
//
//   lungs (subglottal pressure → amplitude, brightness, phrase arcs, audible inhales)
//     → vocal folds   LF-style glottal flow-derivative pulse per cycle, computed analytically at
//                     sub-sample accuracy; the closure step is band-limited (polyBLEP), head voice
//                     closes on an exponential return phase (no aliasing or timing grain on high voices)
//                     open quotient + speed quotient (body-cover: pressed ↔ breathy)
//                     jitter, shimmer, slow drift, vibrato with onset delay
//                     period doubling (ventricular folds, kargyraa), pulse register (fry)
//     → glottal noise aspiration modulated by the flow, plus steady leak / whisper
//     → vocal tract   cascade of 5 formant resonators (Klatt 1980), male and female vowel tables
//                     (Peterson & Barney 1952), coefficients interpolated every sample,
//                     singer's-formant clustering, nasal antiresonance (hum, nasal colour)
//     → consonants    closures, bursts, frication (parallel branch), aspiration, nasal murmur,
//                     taps and trills, glides, and formant transitions to each place (consonants.ts)
//     → overtone      a very narrow resonance locked to harmonic n (sygyt / Tibetan tuning)
//     → lips          radiation is the derivative already taken in the source
//
// Pitch is written in cents from a tonic, so shruti, maqam quarter tones and just intervals are
// first-class. Ornaments (meend, gamaka, andolan, scoop, fall) are pitch curves over a note; the
// last stage is a ~18 ms one-pole on pitch, the laryngeal muscles' own lag, which is what makes a
// fast run sound sung instead of stepped. See docs/endless-hour/voice-study.md for the science.

import { phonemes, locus, type Cons } from './consonants';
import { renderPhys, throat, areaTrack } from './physCore';
import { ARTIC_KEYS, NASAL_TIP, PLACE_CM, PLACE_W, POSTURE, consArea } from './articulators';

/** How far the jaw closes (0..1, open) to help make a consonant at each place. */
const JAW_CONS: Record<string, number> = { lab: 0.35, ld: 0.25, den: 0.2, alv: 0.18, post: 0.22, ret: 0.25, pal: 0.3, vel: 0.4, uvu: 0.5 };

export const VOICE_SR = 44100;
export const K = 16; // control period in samples (0.36 ms)

export type Vowel = 'a' | 'ae' | 'e' | 'i' | 'o' | 'u' | 'oe' | 'y' | 'm' | 'n';

/** Adult male formants F1..F5 (Hz). Peterson & Barney 1952 / Hillenbrand et al. 1995 averages,
 *  rounded; F4/F5 typical values. 'oe' and 'y' are the rounded front vowels throat singers use. */
export const VOWELS: Record<Vowel, [number, number, number, number, number]> = {
  a: [730, 1090, 2440, 3300, 3750],
  ae: [660, 1720, 2410, 3300, 3750],
  e: [530, 1840, 2480, 3300, 3750],
  i: [270, 2290, 3010, 3400, 3850],
  o: [570, 840, 2410, 3300, 3750],
  u: [300, 870, 2240, 3300, 3750],
  oe: [460, 1400, 2300, 3300, 3750],
  y: [290, 1750, 2200, 3300, 3750],
  m: [260, 1100, 2300, 3300, 3750],
  n: [260, 1500, 2500, 3300, 3750],
};
/** Adult female formants. NOT the male table scaled: a woman's pharynx is proportionally shorter
 *  than her mouth, so F1 rises ~15–20 %, F2 of front vowels ~20 %, F3 ~15 %, F4/F5 less
 *  (Peterson & Barney 1952 women; Fant 1966 "non-uniform scaling"). Uniform scaling is exactly what
 *  makes a pitched-up man sound like a pitched-up man. */
export const VOWELS_F: Record<Vowel, [number, number, number, number, number]> = {
  a: [850, 1220, 2810, 3900, 4600],
  ae: [860, 2050, 2850, 3950, 4650],
  e: [580, 2330, 2950, 4000, 4700],
  i: [310, 2790, 3310, 4100, 4800],
  o: [620, 960, 2750, 3900, 4600],
  u: [370, 950, 2670, 3900, 4600],
  oe: [520, 1650, 2700, 3900, 4600],
  y: [330, 2000, 2600, 3900, 4600],
  m: [300, 1250, 2700, 3900, 4600],
  n: [300, 1750, 2900, 3900, 4600],
};
export const NASAL: Record<Vowel, number> = { a: 0, ae: 0, e: 0, i: 0, o: 0, u: 0, oe: 0, y: 0, m: 1, n: 0.85 };
export const BASE_BW = [60, 80, 120, 150, 200];
export const BASE_BW_F = [75, 95, 140, 190, 260]; // more glottal loss with the longer open phase

export type Ornament =
  | { k: 'kampita'; rate: number; ext: number; delay?: number }   // gamaka: oscillation around the note
  | { k: 'andolan'; rate: number; ext: number }                   // slow swing down to the lower shruti and back
  | { k: 'scoop'; c: number; d: number }                          // start c cents below, rise over d s
  | { k: 'fall'; c: number; d: number }                           // drop c cents over the last d s
  | { k: 'shake'; rate: number; ext: number };                    // fast tremolo of pitch (war cry / tahrir)

export interface VNote {
  t: number;          // start, seconds (the vowel lands here; onset consonants come before it)
  d: number;          // duration, seconds
  c: number;          // cents above the tonic (fractional = shruti / quarter tone)
  v?: Vowel;          // vowel (else preset vowel)
  a?: number;         // loudness 0..1 (subglottal pressure)
  glide?: number;     // portamento into this note from the previous legato note (meend), seconds
  orn?: Ornament[];
  h?: number;         // overtone: harmonic number to lock the narrow resonance to (0 = off)
  art?: number;       // re-articulate a legato note (aakar "ha" pulse), 0..1
  reg?: number;       // register: 0 chest (TA, thick folds) … 1 head/falsetto (CT, thin). Flips fast: yodel, tahrir
  rough?: number;     // 0..1 extra irregularity + period doubling on this note (growl, katajjaq gruff)
  breath?: number;    // 0..1 extra aspiration on this note
  trem?: { rate: number; depth: number }; // loudness pulsation (powwow pulses, dhikr pumping)
  pre?: string;       // onset consonants, sung before t (consonants.ts alphabet: "kr", "st", "tS")
  post?: string;      // coda consonants, taken from the end of the note ("m", "s", "nt")
  /** articulation: legato (default), staccato (short, detached), marcato (accented attack),
   *  tenuto (held full value, no swell), accent (lighter push) */
  style?: 'legato' | 'staccato' | 'marcato' | 'tenuto' | 'accent';
  /** how the folds start a vowel with no consonant: soft (balanced), breathy (air first), hard (glottal attack) */
  onset?: 'soft' | 'breathy' | 'hard';
  // ── accents (accents.ts writes these) ──
  /** formant multipliers on this note's vowel (F1, F2, F3): a language's own vowel quality */
  fx?: [number, number, number];
  /** text: 1 on a stressed syllable, 0 unstressed (accents reduce unstressed vowels); unset = unknown */
  stress?: number;
  /** text: this note ends a word */
  wend?: boolean;
  /** a diphthong: the vowel moves to `off` from `offAt` (fraction of the note, default 0.65) */
  off?: Vowel;
  offAt?: number;
  /** a nasal vowel (French, Portuguese, Hindi): the velum open on the vowel itself, 0..1 */
  nas?: number;
}

export interface VoiceParams {
  tonicHz: number;
  vowel: Vowel;
  level: number;
  sex: number;         // 0 adult male tract … 1 adult female tract (vowel tables, bandwidths)
  // vocal folds (body-cover: low oq + fast closure = pressed/thick folds; high oq = breathy/thin)
  oq: number;          // open quotient 0.35 pressed … 0.85 breathy
  sq: number;          // speed quotient (opening/closing), 1.5 … 3.5
  tiltHz: number;      // source brightness at full pressure (closure speed → return phase Ta)
  foldRatio: number;   // true-fold rate / written pitch (2 for kargyraa: the heard pitch is the sub)
  sub: number;         // period doubling depth (ventricular folds damping every other cycle)
  subShift: number;    // timing asymmetry of the doubled cycles
  jitter: number;      // per-cycle period perturbation (fraction, ~0.003–0.02)
  shimmer: number;     // per-cycle amplitude perturbation (fraction, ~0.02–0.12)
  drift: number;       // slow pitch wander, cents sd
  vibRate: number;     // Hz
  vibExt: number;      // cents (half extent)
  vibDelay: number;    // seconds into a held note before vibrato blooms
  fryOnset: number;    // seconds of pulse register at the start of a phrase
  fryTail: number;     // 0..1 creak as the phrase dies away
  regBase: number;     // default register mix when a note does not set reg (0 chest … 1 head)
  closure: number;     // return phase as a fraction of the period: 0 snaps shut (male chest) … 0.05–0.12
                       // soft, incomplete closure (most women): strong fundamental, fewer high harmonics
  gti: number;         // glottis–tract interaction 0..1: F1 damped and raised while the folds are open
  // breath
  aspiration: number;  // turbulence riding the glottal flow
  leak: number;        // steady breath (posterior glottal gap)
  whisper: number;     // 0..1 voicing replaced by turbulence
  softBreathy: number; // 0..1 how much breathier (higher oq, more noise) the voice gets when soft
  inhale: number;      // audible breath intake before phrases, 0 = silent
  // tract
  formantWob: number;  // tiny wander of F1–F3 (articulators are never still), fraction sd
  tract: number;       // extra formant scale on top of sex (1 = average adult, <1 bigger/lowered larynx)
  bw: number;          // bandwidth scale
  singer: number;      // singer's formant clustering 0..1
  singerHz: number;
  nasality: number;    // steady nasal colour 0..0.5 (velum slightly open: tarab, Balkan, powwow)
  // overtone
  ot: number;          // narrow-resonance boost (linear gain, 0 = off)
  otQ: number;
  otPull: number;      // how far F2/F3 merge onto the overtone (sygyt tongue)
  // envelope and dynamics
  attack: number;
  release: number;
  bloom: number;       // messa di voce inside each note 0..1
  phraseArc: number;   // 0..1 crescendo into the phrase and taper at its end (±3 dB at 1)
  pitchLoud: number;   // 0..1 higher notes louder, as real voices are (6 dB/octave at 1)
  accent: number;      // 0..1 random per-note loudness (singers never repeat a level exactly)
  // consonants
  diction: number;     // 0..1.5 consonant strength
  consRate: number;    // consonant duration scale (1 = ordinary sung tempo)

  // ── the singer's body (singer.ts derives all of these from fach, age, height, lungs, training) ──
  regAuto: number;     // 0..1 register follows pitch through the passaggi (when a note sets no reg)
  pass1Hz: number;     // first passaggio: chest starts to thin into mix
  pass2Hz: number;     // second passaggio: head voice (women) or cover (men) above here
  headTop: number;     // register mix reached above the second passaggio
  breakiness: number;  // 0 blended (trained) … 1 abrupt flip with a wobble at the break (untrained, yodel)
  cover: number;       // 0..1 darkening above pass2 (lowered larynx, vowel modification: trained men)
  rangeLo: number;     // Hz, 0 = off: below here the voice weakens and goes breathy/gravelly
  rangeHi: number;     // Hz, 0 = off: near and above here the voice presses and strains
  lungL: number;       // usable breath per full inhale, litres (0 = never runs out)
  support: number;     // 0..1 diaphragm/abdominal support: steadiness, and holding pressure as air runs low
  flowBase: number;    // airflow at soft singing, L/s (breathy, untrained voices spend more)
  tremor: number;      // cents of physiological tremor (aged voices), 4–6 Hz, irregular
  tremorHz: number;
  tuning: number;      // per-note intonation error, cents sd
  overshoot: number;   // 0..1 pitch moves like a damped spring: overshoots a leap and settles (0 = old one-pole)
  pressureCents: number; // pitch rises with subglottal pressure (cents across the loudness range)
  /** 0..1 a living singer's small unevenness: each vibrato cycle a little wider or narrower, faster
   *  or slower; each note its own vibrato; loudness riding the vibrato and wandering; an intonation
   *  slip heard and half corrected through a held note. 0 keeps the exact older render. */
  humanize: number;
  /** physical core: corner of the frequency-rising tube losses (two poles, Hz; 0 = none, the older
   *  brighter sound with its flat 5–16 kHz sheen) */
  airHz: number;
  piriform: number;  // 0..1 depth of the piriform-sinus dip (~4.5–5 kHz): every real voice has it
  piriformHz: number;
  /** physical core only: 1 = the tube is made by a jaw, tongue and lips (articulators.ts): consonants
   *  are real closures, their hiss is made at the narrowing, and the nose is a real side branch */
  artic: number;
  /** 0 = formant core (Klatt cascade, analytic pulse). 1 = physical core (physCore.ts): the folds open
   *  and close a glottal AREA, air flows through it by aerodynamics, and that flow drives a 2·VOICE_SR
   *  waveguide tube shaped like this singer's throat. The tract loads the folds back. */
  phys: number;
}

export const DEFAULT_VOICE: VoiceParams = {
  tonicHz: 130.8, vowel: 'a', level: 1, sex: 0,
  oq: 0.6, sq: 2.4, tiltHz: 4000, foldRatio: 1, sub: 0, subShift: 0.05,
  jitter: 0.005, shimmer: 0.035, drift: 5, vibRate: 5.4, vibExt: 20, vibDelay: 0.6,
  fryOnset: 0, fryTail: 0.2, regBase: 0, closure: 0, gti: 0.6, formantWob: 0.012,
  aspiration: 0.12, leak: 0.01, whisper: 0, softBreathy: 0.5, inhale: 0.35,
  tract: 1, bw: 1, singer: 0.2, singerHz: 2800, nasality: 0,
  ot: 0, otQ: 70, otPull: 0,
  attack: 0.12, release: 0.35, bloom: 0.25, phraseArc: 0.35, pitchLoud: 0.3, accent: 0.08,
  diction: 1, consRate: 1,
  regAuto: 0, pass1Hz: 330, pass2Hz: 700, headTop: 0.6, breakiness: 0, cover: 0, rangeLo: 0, rangeHi: 0,
  lungL: 0, support: 0.6, flowBase: 0.14, tremor: 0, tremorHz: 5.2, tuning: 0, overshoot: 0,
  pressureCents: 0, humanize: 0, airHz: 7000, piriform: 0, piriformHz: 4500, artic: 0, phys: 0,
};

/** Listening-lab override merged over every voice's params (the A/B script flips phys with it). */
export const VOX_OVERRIDE: Partial<VoiceParams> = {};

// output gains of the parallel branches, calibrated so an "s" sits ~8 dB under a sung "a"
export const FRIC_GAIN = 0.31, ASP_GAIN = 0.09, INH_GAIN = 0.042;

// ── deterministic randomness ─────────────────────────────────────────────────────────────────
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function gauss(r: () => number): number {
  const u = Math.max(1e-12, r());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(x, 0, 1));
const lerp = (a: number, b: number, x: number) => a + (b - a) * x;
/** 0 before a, ramps to 1 over ra, holds, ramps back to 0 from b over rb. */
/** The tongue-tip contacts of a tap (one) or a trill (one every ~27 ms, as many as its length holds:
 *  a long Italian or Arabic rr rolls on, a short one is two or three). */
const rHits = (m: string, t0: number, t1: number): number[] => {
  if (m === 'tap') return [(t0 + t1) / 2];
  const n = Math.max(2, Math.round((t1 - t0) / 0.027));
  return Array.from({ length: n }, (_, i) => t0 + 0.013 + i * 0.027);
};
const gate = (t: number, a: number, b: number, ra: number, rb: number) =>
  ease((t - a) / ra) * (1 - ease((t - b) / rb));

/** Smoothed random walk, normalised to the given sd, one value per control frame. */
function slowNoise(n: number, r: () => number, hz: number, sd: number): Float32Array {
  const out = new Float32Array(n);
  if (sd <= 0) return out;
  const a = 1 - Math.exp(-2 * Math.PI * hz * (K / VOICE_SR));
  let y1 = 0, y2 = 0, ss = 0;
  for (let i = 0; i < n; i++) { y1 += a * (gauss(r) - y1); y2 += a * (y1 - y2); out[i] = y2; ss += y2 * y2; }
  const s = n > 0 ? Math.sqrt(ss / n) || 1 : 1;
  for (let i = 0; i < n; i++) out[i] = (out[i] / s) * sd;
  return out;
}

// ── consonant timeline ────────────────────────────────────────────────────────────────────────
interface ConsEvent { t0: number; t1: number; c: Cons; a: number; vF2: number; affr: boolean; until?: number; unrel?: boolean; bridge?: number; bridgeNasal?: boolean; noseHold?: number }

/** Durations of a cluster: each phoneme a bit shorter inside a cluster, and with the syllable. */
function clusterDurs(cs: Cons[], noteD: number, rate: number): number[] {
  const s = clamp(noteD / 0.45, 0.65, 1.15) * rate * (cs.length > 1 ? 0.82 : 1);
  return cs.map((c, i) => c.dur * s * (c.m === 'stop' && cs[i + 1]?.m === 'fric' ? 0.6 : 1));
}

// ── control curves (pitch, loudness, vowel, consonants, overtone) ─────────────────────────────
export interface Controls {
  frames: number;
  f0: Float32Array; amp: Float32Array; asp: Float32Array; fry: Float32Array;
  F: Float32Array[]; B: Float32Array[]; nasal: Float32Array; zf: Float32Array; otHz: Float32Array; otOn: Float32Array;
  reg: Float32Array; rough: Float32Array; breath: Float32Array;
  vg: Float32Array; fa: Float32Array; fc: Float32Array; fq: Float32Array; ha: Float32Array; inh: Float32Array;
  press: Float32Array; // 0..1 pressed phonation (straining at the top of the range)
  // ── articulated throats (p.artic): what the speech organs are asked to do ──
  ar?: Float32Array[];  // posture prior per frame: jaw, tongue place, tongue height, lip opening, protrusion
  tip?: Float32Array;   // tongue tip sealed at the ridge (hummed n)
  cCm?: Float32Array; cW?: Float32Array; cA?: Float32Array; cWt?: Float32Array; // consonant gesture: place (cm on a 17 cm tract), width, target area, weight
  cfr?: Float32Array;   // frication made at the constriction (air through the narrow gap)
}

export function buildControls(notesIn: VNote[], p: VoiceParams, seconds: number, r: () => number): Controls {
  const sorted = [...notesIn].sort((x, y) => x.t - y.t).map((n) => {
    let m = n;
    // staccato: the singer stops the air early; the beat stays where it was
    if (n.style === 'staccato') m = { ...m, d: Math.min(n.d, Math.max(0.07, n.d * 0.45)) };
    // a vowel with no consonant starts with the folds: a glottal attack, or air before tone
    if (!n.pre && n.onset === 'hard') m = { ...m, pre: "'" };
    if (!n.pre && n.onset === 'breathy') m = { ...m, pre: 'h' };
    return m;
  });
  const sex = clamp(p.sex, 0, 1);
  const vowelF = (v: Vowel) => VOWELS[v].map((m, k) => lerp(m, VOWELS_F[v][k], sex) * p.tract);
  const locScale = [lerp(1, 1.12, sex) * p.tract, lerp(1, 1.15, sex) * p.tract, lerp(1, 1.14, sex) * p.tract];

  // onset consonants move each note's internal start earlier so the vowel lands on the beat
  const pre = sorted.map((n) => phonemes(n.pre));
  const preD = sorted.map((n, i) => clusterDurs(pre[i], n.d, p.consRate));
  const notes: VNote[] = sorted.map((n, i) => {
    const lead = preD[i].reduce((a, b) => a + b, 0);
    const t = Math.max(0, n.t - lead);
    return { ...n, t, d: n.d + (n.t - t) };
  });
  const legatoN = (i: number) => i > 0 && i < notes.length && notes[i - 1].t + notes[i - 1].d >= notes[i].t - 0.03;

  const events: ConsEvent[] = [];
  notes.forEach((n, i) => {
    const vF2 = VOWELS[(n.v ?? p.vowel) as Vowel][1];
    const a = n.a ?? 0.8;
    let t = n.t;
    pre[i].forEach((c, k) => { const d = preD[i][k]; events.push({ t0: t, t1: t + d, c, a, vF2, affr: c.m === 'stop' && pre[i][k + 1]?.m === 'fric', unrel: c.m === 'stop' && pre[i][k + 1]?.m === 'stop' }); t += d; });
    const post = phonemes(n.post);
    if (post.length) {
      const durs = clusterDurs(post, sorted[i].d, p.consRate);
      // a held final nasal is hummed longer (chant line endings)
      if (post.length === 1 && post[0].m === 'nasal' && !legatoN(i + 1)) durs[0] = Math.max(durs[0], Math.min(0.35, n.d * 0.22));
      const next = notes[i + 1];
      const end = next && next.t < n.t + n.d + 0.03 ? Math.min(n.t + n.d, next.t) : n.t + n.d;
      let s = end - durs.reduce((x, y) => x + y, 0);
      // the word ends on its last consonant: the voice does not fade out on the vowel again
      // after it ("sanctus", not "sanctus-uh"). Held until the next note (or for good)
      const until = next && next.t < n.t + n.d + 0.03 ? undefined : next ? next.t : Infinity;
      post.forEach((c, k) => { events.push({ t0: s, t1: s + durs[k], c, a, vF2, affr: c.m === 'stop' && post[k + 1]?.m === 'fric', unrel: c.m === 'stop' && post[k + 1]?.m === 'stop', until: k === post.length - 1 ? until : undefined }); s += durs[k]; });
    }
  });
  events.sort((x, y) => x.t0 - y.t0);
  // consonants back to back with no vowel between keep the mouth shaped (m + m, n + k: the lips
  // or tongue do not open and reclose in 20 ms, which pops)
  for (let j = 0; j + 1 < events.length; j++) if (events[j + 1].t0 - events[j].t1 < 0.05) { events[j].bridge = events[j + 1].t0 + 0.012; events[j].bridgeNasal = events[j + 1].c.m === 'nasal'; }
  // n or m straight into a voiceless stop ("sanctus", "tempus"): the velum stays down until the voice
  // has died in the closure; shutting the nose while the hum still runs seals it in and it pops
  for (let j = 0; j + 1 < events.length; j++) {
    const a = events[j], b = events[j + 1];
    if (a.c.m === 'nasal' && b.c.m === 'stop' && !b.c.voiced && b.t0 - a.t1 < 0.05) a.noseHold = b.t0 + 0.02;
  }

  // phrase dynamics: breath groups, an arc over each, louder high notes, per-note accents
  const gain = new Float32Array(notes.length).fill(1);
  const inhales: { t0: number; t1: number; a: number }[] = [];
  // breath groups with the air each one starts with (lungs: a full breath needs time to take)
  const groups: { g0: number; g1: number; air: number }[] = [];
  // intonation: nobody lands every note dead centre (trained ±4 c, untrained ±15 c)
  const tune = notes.map(() => (p.tuning > 0 ? p.tuning * gauss(r) : 0));
  for (let i = 0; i < notes.length;) {
    let j = i;
    while (j + 1 < notes.length && notes[j + 1].t - (notes[j].t + notes[j].d) < 0.25) j++;
    const g0 = notes[i].t, g1 = notes[j].t + notes[j].d, gd = Math.max(0.05, g1 - g0);
    let mc = 0, w = 0;
    for (let k = i; k <= j; k++) { mc += notes[k].c * notes[k].d; w += notes[k].d; }
    mc /= w || 1;
    const arcScale = clamp(gd / 2.5, 0.25, 1);
    for (let k = i; k <= j; k++) {
      const x = clamp((notes[k].t + notes[k].d * 0.5 - g0) / gd, 0, 1);
      const db = p.phraseArc * arcScale * (6 * Math.sin(Math.PI * Math.pow(x, 0.75)) - 3)
        + p.pitchLoud * 6 * clamp((notes[k].c - mc) / 1200, -1, 1)
        + p.accent * 3 * gauss(r);
      gain[k] = Math.pow(10, db / 20);
    }
    // inhale before the group when there is room for one
    const prevEnd = i > 0 ? notes[i - 1].t + notes[i - 1].d : -1;
    const room = g0 - Math.max(0, prevEnd);
    // a full breath takes ~0.6 s; a catch breath between phrases fills the lungs only partly
    const fill = i === 0 ? 1 : clamp(room / 0.6, 0.3, 1);
    groups.push({ g0, g1, air: p.lungL * fill });
    if (p.inhale > 0 && room >= 0.3) {
      const d = Math.min(0.5, room * 0.6);
      inhales.push({ t0: g0 - 0.04 - d, t1: g0 - 0.04, a: p.lungL > 0 ? 0.4 + 0.6 * fill : notes[i].a ?? 0.8 });
    }
    i = j + 1;
  }

  const frames = Math.ceil((seconds * VOICE_SR) / K) + 2;
  const dt = K / VOICE_SR;
  const f0 = new Float32Array(frames), amp = new Float32Array(frames), asp = new Float32Array(frames), fry = new Float32Array(frames);
  const F = [0, 1, 2, 3, 4].map(() => new Float32Array(frames));
  const B = [0, 1, 2, 3, 4].map(() => new Float32Array(frames));
  const nasal = new Float32Array(frames), zf = new Float32Array(frames), otHz = new Float32Array(frames), otOn = new Float32Array(frames);
  const reg = new Float32Array(frames), rough = new Float32Array(frames), breath = new Float32Array(frames);
  const vg = new Float32Array(frames), fa = new Float32Array(frames), fc = new Float32Array(frames), fq = new Float32Array(frames);
  const ha = new Float32Array(frames), inh = new Float32Array(frames), press = new Float32Array(frames);
  // articulated throat: posture prior, hummed-n tip, consonant gesture, frication at the narrowing
  const articOn = p.phys > 0 && p.artic > 0;
  const AF = articOn ? frames : 0;
  const ar = [0, 1, 2, 3, 4].map(() => new Float32Array(AF));
  const tipA = new Float32Array(AF), cCm = new Float32Array(AF), cW = new Float32Array(AF).fill(1), cA = new Float32Array(AF).fill(1), cWt = new Float32Array(AF), cfr = new Float32Array(AF);
  const art = ARTIC_KEYS.map((k) => POSTURE[p.vowel][k]);
  let tipS = NASAL_TIP[p.vowel] ?? 0;
  // the consonant gesture's place, width, seal and jaw glide (k straight into t slides the closure
  // forward; jumping places in one frame steps the whole tube and clicks). The place slides over
  // ~16 ms (the tongue between n and k: 8 ms still clicked); seal, width of opening and jaw over ~8 ms
  let sCm = 0, sW = 1, sLA = 0, sJaw = 1, sOn = false;
  const aG = 1 - Math.exp(-dt / 0.008), aP = 1 - Math.exp(-dt / 0.016);
  const TONGUE_V = 150; // cm/s: the closure slides no faster than a tongue can move (dental n → k is ~4 cm)
  const drift = slowNoise(frames, r, 0.7, p.drift);
  const flutter = slowNoise(frames, r, 4, p.drift * 0.25); // fast small wander (tremor)
  const vibWob = slowNoise(frames, r, 0.4, 0.08);
  const ampWob = slowNoise(frames, r, 1.3, 0.035);           // breath pressure is never perfectly steady
  const fWob = [0, 1, 2].map((k) => slowNoise(frames, r, 2.5 + k, p.formantWob));
  // aged voices: an irregular 4–6 Hz tremor in pitch and loudness (drawn only when asked, so
  // every older preset keeps its exact random sequence)
  const tremEnv = p.tremor > 0 ? slowNoise(frames, r, 0.5, 0.35) : null;
  const tremWob = p.tremor > 0 ? slowNoise(frames, r, 0.8, 0.12) : null;
  // a living singer (humanize): measured vibrato varies ~15–25 % in extent and ~5 % in rate from
  // one cycle to the next (Prame 1994, 1997), each note sets its own, and the wave is a little
  // lopsided; loudness rides the vibrato (~±0.5 dB) and wanders; an off-pitch landing is heard and
  // mostly corrected within ~0.4 s (auditory feedback). Its own random stream, drawn only when on,
  // so every older voice keeps its exact sequence.
  const hu = p.humanize;
  const rh = hu > 0 ? rng(((r() * 4294967296) >>> 0) ^ 0x51ed27) : null;
  const noteVib = notes.map(() => (rh
    ? { ext: clamp(1 + 0.14 * hu * gauss(rh), 0.6, 1.5), rate: 1 + 0.04 * hu * gauss(rh), del: 0.12 * hu * gauss(rh), asym: 0.24 * hu * (rh() - 0.5) }
    : null));
  const loudWob = rh ? slowNoise(frames, rh, 0.45, 0.05 * hu) : null;
  let cycExt = 1, cycExtT = 1, cycRate = 1, cycRateT = 1;
  const aCyc = 1 - Math.exp(-dt / 0.06);
  let tremPh = 0, cb = notes.length ? notes[0].c : 0, cv = 0, gi = -1, used = 0, deficit = 0;
  const wobF = p.lungL > 0 ? 1.5 - p.support : 1; // support steadies the breath pressure
  const zeta = lerp(0.95, 0.42, p.overshoot), wn = 2 * Math.PI * lerp(10, 6.5, p.overshoot);

  let idx = -1, chainStart = 0, vibPh = r() * 6.283, ev0 = 0;
  let tail: ConsEvent | null = null, tailC: Cons | null = null, tailW = 0; // the word-final consonant being held
  let cents = notes.length ? notes[0].c : 0, ampS = 0, tremS = 1;
  const vt = vowelF(p.vowel);
  let nas = NASAL[p.vowel], harmS = 0, otS = 0, regS = p.regBase, roughS = 0, brS = 0;
  const aReg = 1 - Math.exp(-dt / 0.009); // register flips are fast (yodel break ~10–20 ms)
  const aRough = 1 - Math.exp(-dt / 0.02);
  const aPitch = 1 - Math.exp(-dt / 0.018);
  const aVowel = 1 - Math.exp(-dt / 0.06);
  const aHarm = 1 - Math.exp(-dt / 0.045);
  const fricScale = 1 + 0.12 * sex;
  for (let fi = 0; fi < frames; fi++) {
    const tt = fi * dt;
    while (idx + 1 < notes.length && notes[idx + 1].t <= tt) {
      idx++;
      if (!legatoN(idx)) chainStart = notes[idx].t;
    }
    const cur = idx >= 0 ? notes[idx] : null;
    const active = !!cur && tt < cur.t + cur.d;
    const u = cur ? tt - cur.t : 0;
    // lungs: which breath group, how much air is left in it
    while (gi + 1 < groups.length && groups[gi + 1].g0 - 0.05 <= tt) { gi++; used = 0; }
    if (p.lungL > 0 && gi >= 0) {
      if (active) used += p.flowBase * (0.35 + 0.9 * ampS) * (1 + 8 * p.leak + 1.5 * brS) * dt;
      const rem = 1 - used / Math.max(0.05, groups[gi].air);
      // the last fifth of the breath: pressure is hard to hold; weak support lets it go
      deficit = clamp((0.2 - rem) / 0.2, 0, 1.5) * (1 - 0.65 * p.support);
    }
    // pitch target
    const tn = idx >= 0 ? tune[idx] * (rh && active ? 0.35 + 0.65 * Math.exp(-u / 0.4) : 1) : 0;
    let target = cur ? cur.c + tn : notes.length ? notes[0].c : 0;
    if (cur && legatoN(idx) && (cur.glide ?? 0) > 0 && u < cur.glide!) {
      const prev = notes[idx - 1];
      target = prev.c + tune[idx - 1] + (cur.c + tn - prev.c - tune[idx - 1]) * ease(u / cur.glide!);
    }
    if (cur && !active) target -= Math.min(70, (tt - cur.t - cur.d) * 160); // pitch sags as breath ends
    target -= 30 * deficit;                                                  // and goes flat as air runs out
    const baseT = target;
    if (cur && active) for (const o of cur.orn ?? []) {
      if (o.k === 'kampita') target += o.ext * Math.sin(2 * Math.PI * o.rate * u) * clamp((u - (o.delay ?? 0.12)) / 0.15, 0, 1);
      else if (o.k === 'andolan') target -= o.ext * (0.5 - 0.5 * Math.cos(2 * Math.PI * o.rate * u));
      else if (o.k === 'scoop' && u < o.d) target -= o.c * (1 - ease(u / o.d));
      else if (o.k === 'fall' && u > cur.d - o.d) target -= o.c * ease((u - (cur.d - o.d)) / o.d);
      else if (o.k === 'shake') target += o.ext * Math.sin(2 * Math.PI * o.rate * u) * clamp(u / 0.1, 0, 1);
    }
    // vibrato: only on held notes, blooming after vibDelay
    const nv = idx >= 0 ? noteVib[idx] : null;
    const ph0 = vibPh;
    vibPh += 2 * Math.PI * p.vibRate * (1 + vibWob[fi]) * (nv ? nv.rate * cycRate : 1) * dt;
    if (rh) {
      if (Math.floor(vibPh / (2 * Math.PI)) !== Math.floor(ph0 / (2 * Math.PI))) {
        cycExtT = clamp(1 + 0.2 * hu * gauss(rh), 0.55, 1.5);
        cycRateT = clamp(1 + 0.05 * hu * gauss(rh), 0.85, 1.15);
      }
      cycExt += aCyc * (cycExtT - cycExt); cycRate += aCyc * (cycRateT - cycRate);
    }
    const vibAmt = active ? clamp((u - p.vibDelay - (nv?.del ?? 0)) / 0.5, 0, 1) : 0;
    const vibW = nv ? (Math.sin(vibPh) + nv.asym * Math.cos(2 * vibPh)) * nv.ext * cycExt : Math.sin(vibPh);
    if (p.overshoot > 0) {
      // the larynx moves like a damped spring (Saitou et al. 2005): a leap overshoots and settles;
      // ornaments ride on top unfiltered by the spring
      cv += (wn * wn * (baseT - cb) - 2 * zeta * wn * cv) * dt;
      cb += cv * dt;
      cents += aPitch * (cb + (target - baseT) - cents);
    } else cents += aPitch * (target - cents);
    let cNow = cents + drift[fi] + flutter[fi] + p.vibExt * vibAmt * (1 + 0.25 * deficit) * vibW;
    cNow += p.pressureCents * (ampS - 0.6);
    let tremV = 0;
    if (tremEnv && tremWob) {
      tremPh += 2 * Math.PI * p.tremorHz * (1 + tremWob[fi]) * dt;
      tremV = Math.sin(tremPh) * clamp(0.75 + tremEnv[fi], 0.2, 1.5);
      cNow += p.tremor * tremV;
    }
    f0[fi] = p.tonicHz * Math.pow(2, cNow / 1200);

    // the body's registers and range, read off the sung pitch (not the vibrato)
    const hzN = p.tonicHz * Math.pow(2, cents / 1200);
    let regT = cur?.reg ?? p.regBase, xRough = 0, xBreath = 0, cover = 0, strain = 0, weak = 0;
    if (p.regAuto > 0 && cur?.reg === undefined) {
      const s = 12 * Math.log2(hzN / p.pass1Hz), span = Math.max(1, 12 * Math.log2(p.pass2Hz / p.pass1Hz));
      // trained: the mix grows across the whole zone; untrained: one abrupt flip in its middle
      const wdt = lerp(1, 0.12, p.breakiness);
      const x = clamp((s - span / 2) / (span * wdt) + 0.5, 0, 1);
      const above = clamp((s - span) / 5, 0, 1); // keeps thinning above pass2
      regT = p.regBase + (p.headTop - p.regBase) * p.regAuto * (0.8 * ease(x) + 0.2 * above);
      const bump = Math.exp(-(((s - span / 2) / 1.2) ** 2)) * p.breakiness;
      xRough += 0.3 * bump; xBreath += 0.15 * bump;
      cover = p.cover * clamp((12 * Math.log2(hzN / p.pass2Hz) + 3) / 5, 0, 1);
    }
    if (p.rangeHi > 0) strain = clamp((12 * Math.log2(hzN / p.rangeHi) + 3) / 4, 0, 1.5);
    if (p.rangeLo > 0) weak = clamp((12 * Math.log2(p.rangeLo / hzN) + 2) / 4, 0, 1.2);
    xRough += 0.15 * strain + 0.25 * weak + 0.2 * deficit;
    xBreath += 0.25 * weak + 0.35 * deficit;
    press[fi] = active ? Math.min(1, strain * 0.8) : 0;

    // loudness (subglottal pressure)
    let aT = 0;
    let artPulse = 0;
    if (active && cur) {
      const x = u / Math.max(0.05, cur.d);
      const s = Math.pow(Math.sin(Math.PI * clamp(x, 0, 1)), 0.35);
      const bl = cur.style === 'tenuto' || cur.style === 'staccato' ? 0 : p.bloom;
      aT = (cur.a ?? 0.8) * gain[idx] * ((1 - bl) + bl * s);
      if (cur.art) { artPulse = cur.art * Math.exp(-u / 0.035); aT *= 1 - 0.55 * artPulse; }
      if (cur.style === 'marcato') aT *= 1 + 0.6 * Math.exp(-u / 0.14);
      else if (cur.style === 'accent') aT *= 1 + 0.3 * Math.exp(-u / 0.1);
      aT *= (1 - 0.4 * weak) * (1 - 0.4 * deficit) * (1 + 0.12 * strain);
    }
    const hardOn = cur && (cur.onset === 'hard' || cur.style === 'marcato' || cur.style === 'staccato');
    const tau = aT > ampS
      ? (cur && legatoN(idx) ? 0.03 : hardOn ? 0.012 : cur?.onset === 'breathy' ? p.attack * 1.6 : p.attack)
      : (cur?.style === 'staccato' ? 0.035 : p.release);
    ampS += (1 - Math.exp(-dt / tau)) * (aT - ampS);
    // pulsations are fast diaphragm/laryngeal pushes: applied after the slow breath envelope
    const tr = active && cur?.trem ? 1 - cur.trem.depth * (0.5 - 0.5 * Math.cos(2 * Math.PI * cur.trem.rate * u)) : 1;
    tremS += (1 - Math.exp(-dt / 0.012)) * (tr - tremS);
    amp[fi] = ampS * (1 + ampWob[fi] * wobF) * tremS * (1 + 0.006 * p.tremor * tremV);
    if (loudWob) amp[fi] *= (1 + loudWob[fi]) * (1 + 0.06 * hu * vibAmt * Math.sin(vibPh - 0.6));
    asp[fi] = artPulse;

    // pulse register at onsets and in the dying tail
    let fr = 0;
    if (p.fryOnset > 0 && cur) fr = Math.max(0, 1 - (tt - chainStart) / p.fryOnset);
    if (cur && !active) fr = Math.max(fr, p.fryTail * clamp((tt - cur.t - cur.d) / p.release, 0, 1));
    fry[fi] = fr;

    // vowel (coarticulation lag) and overtone lock
    const v0 = (cur?.v ?? p.vowel) as Vowel;
    // a diphthong glides to its second vowel late in the note (and through the release)
    const v = cur?.off && (!active || u >= (cur.offAt ?? 0.65) * cur.d) ? cur.off : v0;
    const tv = vowelF(v);
    if (cur?.fx) for (let k = 0; k < 3; k++) tv[k] *= cur.fx[k];
    for (let k = 0; k < 5; k++) vt[k] += aVowel * (tv[k] - vt[k]);
    nas += aVowel * (Math.max(NASAL[v], cur?.nas ?? 0) - nas);
    const h = active && cur?.h ? cur.h : 0;
    if (h > 0) harmS = harmS <= 0 ? h : harmS + aHarm * (h - harmS);
    otS += aHarm * ((h > 0 ? 1 : 0) - otS);
    const ctr = harmS * p.tonicHz * Math.pow(2, (cents + drift[fi]) / 1200) * p.foldRatio;

    // ── consonants active around this frame ──
    let vgain = 1, fAmp = 0, fCen = 5000, fQ = 1, hAmp = 0, nzC = 0, zfC = 1150, lw = 0, lk1 = 1, lk = 0;
    let gWt = 0, gCm = 0, gW = 1, gA = 1, frC = 0, gJaw = 1; // the strongest consonant gesture this frame
    let L1 = 0, L2 = 0, L3 = 0;
    let secW = 0, secC: Cons['sec'] | undefined; // a second tongue gesture (dark l, soft or emphatic consonants)
    // a word-final consonant holds past its own end: a hummed m/n/l rings on through the release;
    // after s, t, k… the voicing stays off
    // (eased in and out over ~12 ms: switching the voice or a lip seal in one step pops)
    if (tail && tt >= (tail.until ?? 0)) tail = null;
    const tailOn = tail && tt >= tail.t0 + 0.02 ? 1 : 0;
    if (tail) tailC = tail.c;
    tailW += (1 - Math.exp(-dt / 0.012)) * (tailOn - tailW);
    if (tailW > 1e-3 && tailC) {
      const c = tailC;
      if (c.voiced && (c.m === 'nasal' || c.m === 'lat')) {
        vgain *= 1 - tailW * (c.m === 'nasal' ? 0.1 : 0.2);
        if (c.m === 'nasal') { nzC = tailW; zfC = c.zf ?? 1150; }
        if (articOn && PLACE_CM[c.place] > 0) { gWt = tailW; gJaw = JAW_CONS[c.place] ?? 1; gCm = PLACE_CM[c.place]; gW = PLACE_W[c.place]; gA = consArea(c.m, c.place); }
      } else vgain *= 1 - tailW;
    }
    while (ev0 < events.length && events[ev0].t1 + 0.1 < tt) ev0++;
    for (let j = ev0; j < events.length && events[j].t0 - 0.06 <= tt; j++) {
      const e = events[j], c = e.c, a = e.a * p.diction;
      if (e.until !== undefined && tt >= e.t0) tail = e;
      if (tt > e.t1 + 0.1) continue;
      let w = 0; // locus weight
      const tin = c.m === 'glide' ? 0.04 : 0.03, tout = c.m === 'glide' ? 0.06 : 0.05;
      const trans = tt < e.t0 ? ease((tt - (e.t0 - tin)) / tin) : tt <= e.t1 ? 1 : 1 - ease((tt - e.t1) / tout);
      if (c.m === 'stop') {
        const rel = e.t1 - (!c.voiced && !e.affr ? (c.asp ?? 0) : 0);
        // (articulated: the voice dies over 15 ms into the seal; faster, a hum cut inside a closed tube pops,
        // and the nose stays open until it has — see nasal below)
        const closed = gate(tt, e.t0, rel, articOn ? 0.015 : 0.006, 0.004);
        vgain *= 1 - closed * (c.voiced ? 0.65 : 1);
        if (!c.voiced && rel < e.t1) { const ag = gate(tt, rel, e.t1, 0.0015, 0.008); vgain *= 1 - ag; hAmp += ag * 0.35 * a; }
        if (tt >= rel && tt < rel + 0.03) {
          // a stop straight into another stop (the k of "sanctus") is barely released
          const b = (c.burst ?? 0.4) * (e.unrel ? 0.2 : 1) * Math.exp(-(tt - rel) / 0.0025) * a;
          if (b > fAmp) { fCen = c.bfc || clamp(e.vF2 * 1.1, 1400, 3200); fQ = c.bq ?? 1; }
          fAmp += b;
        }
        w = trans; lk1 = 1;
      } else if (c.m === 'fric') {
        const closed = gate(tt, e.t0, e.t1 - 0.012, 0.012, 0.015);
        vgain *= 1 - closed * (c.voiced ? 0.45 : 1);
        const f = (c.fric ?? 0.5) * closed * a;
        if (f > fAmp) { fCen = c.fc || clamp(e.vF2 * 1.15, 1300, 2600); fQ = c.fq ?? 1; }
        // articulated: the hiss is made at the narrowing in the tube; the filtered branch only adds edge
        fAmp += f;
        frC += f;
        w = trans; lk1 = 0.8;
      } else if (c.m === 'h') {
        const closed = gate(tt, e.t0, e.t1 - 0.01, 0.012, 0.012);
        vgain *= 1 - closed;
        hAmp += closed * (c.place === 'phar' ? 1.3 : 0.9) * a;
        w = c.place === 'phar' ? trans : 0;
      } else if (c.m === 'nasal' || c.m === 'lat') {
        const nEnd = articOn && e.bridgeNasal && e.bridge !== undefined ? e.bridge : articOn && e.noseHold !== undefined ? e.noseHold : e.t1;
        const closed = gate(tt, e.t0, nEnd - 0.006, 0.01, articOn ? 0.02 : 0.008); // the velum lifts in ~20 ms
        vgain *= 1 - closed * (c.m === 'nasal' ? 0.1 : 0.2);
        const nz = closed * (c.m === 'nasal' ? 1 : articOn ? 0 : 0.35); // articulated l is oral (air round the tongue)
        if (nz > nzC) { nzC = nz; zfC = c.zf ?? 1150; }
        w = trans;
      } else if (c.m === 'tap' || c.m === 'trill') {
        const hits = rHits(c.m, e.t0, e.t1);
        for (const ct of hits) {
          const dip = Math.exp(-(((tt - ct) / 0.008) ** 2));
          vgain *= 1 - (c.m === 'trill' ? 0.85 : 0.7) * dip;
          fAmp += 0.04 * dip * a;
        }
        w = Math.max(...hits.map((ct) => Math.exp(-(((tt - ct) / 0.022) ** 2))));
      } else if (c.m === 'glide') {
        vgain *= 1 - 0.12 * gate(tt, e.t0, e.t1, 0.02, 0.02);
        w = trans;
      } else if (c.m === 'glottal') {
        vgain *= 1 - gate(tt, e.t0, e.t1, 0.003, 0.004);
      }
      if (articOn && PLACE_CM[c.place] > 0) {
        // the articulator's gesture: the same timing as the sound it makes
        let gw = 0;
        if (c.m === 'tap' || c.m === 'trill') {
          const hits = rHits(c.m, e.t0, e.t1);
          for (const ct of hits) gw = Math.max(gw, Math.exp(-(((tt - ct) / 0.009) ** 2)));
        } else if (c.m === 'glide') gw = gate(tt, e.t0 - 0.02, e.t1, 0.03, 0.04) * 0.9;
        else if (c.m !== 'h' || c.place === 'phar') gw = gate(tt, e.t0 - 0.01, e.bridge ?? e.t1, 0.018, 0.014);
        if (gw > gWt) { gWt = gw; gJaw = JAW_CONS[c.place] ?? 1; gCm = PLACE_CM[c.place]; gW = PLACE_W[c.place]; gA = consArea(c.m, c.place, c.m === 'glide' && c.place === 'lab' ? 'w' : undefined); }
      }
      if (c.sec) {
        // the vowels on either side take its colour too (longer ramps than the consonant itself)
        const sw = gate(tt, e.t0 - 0.05, e.t1 + 0.03, 0.06, 0.08) * c.sec.k;
        if (sw > secW) { secW = sw; secC = c.sec; }
      }
      const L = w > 0 && !articOn ? locus(c, e.vF2) : null;
      if (L && w * L.k > lw * lk) { lw = w; lk = L.k; L1 = L.F[0]; L2 = L.F[1]; L3 = L.F[2]; if (c.m === 'nasal' || c.m === 'lat' || c.m === 'glide') lk1 = 1; }
    }
    vg[fi] = Math.max(0, vgain);
    fa[fi] = fAmp; fc[fi] = Math.min(fCen * fricScale, VOICE_SR * 0.42); fq[fi] = fQ; ha[fi] = hAmp;
    let iv = 0;
    for (const b of inhales) if (tt > b.t0 && tt < b.t1) { const x = (tt - b.t0) / (b.t1 - b.t0); iv += p.inhale * (0.5 + 0.5 * b.a) * Math.pow(Math.sin(Math.PI * Math.pow(x, 0.7)), 1.5); }
    inh[fi] = iv;

    const sc = p.tract;
    let F1 = vt[0], F2 = vt[1], F3 = vt[2], F4 = vt[3], F5 = vt[4];
    F1 *= (1 + 0.06 * (ampS - 0.6)) * (1 + fWob[0][fi]); // louder = jaw opens a little
    F2 *= 1 + fWob[1][fi]; F3 *= 1 + fWob[2][fi];
    if (cover > 0) { F1 *= 1 - 0.1 * cover; F2 *= 1 - 0.07 * cover; } // covered (darkened) top notes
    if (lw > 0) {
      F1 = lerp(F1, L1 * locScale[0], lw * lk1);
      F2 = lerp(F2, L2 * locScale[1], lw * lk);
      F3 = lerp(F3, L3 * locScale[2], lw * lk);
    }
    if (secW > 0 && secC) {
      F1 *= lerp(1, secC.f1, secW);
      F2 = lerp(F2, secC.f2 * locScale[1], secW);
      if (secC.f3) F3 = lerp(F3, secC.f3 * locScale[2], secW);
    }
    F1 = Math.max(F1, f0[fi] * p.foldRatio * 1.05); // sopranos tune F1 above f0
    // singer's formant: lowered larynx clusters F3–F5 near ~2.8 kHz (Sundberg)
    const sh = p.singerHz * Math.sqrt(sc) * lerp(1, 1.1, sex);
    const sing = p.singer * (1 - lw * 0.5);
    F3 = lerp(F3, sh - 300, sing); F4 = lerp(F4, sh, sing); F5 = lerp(F5, sh + 400, sing);
    const pull = p.otPull * otS;
    if (pull > 0 && ctr > 0) { F2 = lerp(F2, ctr * 0.985, pull); F3 = lerp(F3, ctr * 1.07, pull); }
    const Fs = [F1, F2, F3, F4, F5];
    const nTot = Math.max(nas, nzC, p.nasality);
    for (let k = 0; k < 5; k++) {
      F[k][fi] = Math.min(Fs[k], VOICE_SR * 0.45);
      let bw = lerp(BASE_BW[k], BASE_BW_F[k], sex) * p.bw * (1 + (k === 0 ? 0.6 : 1.3) * nTot) * (1 + 0.6 * p.whisper);
      if ((k === 1 || k === 2) && pull > 0) bw *= 1 - 0.55 * pull;
      B[k][fi] = bw;
    }
    nasal[fi] = nTot;
    if (articOn) {
      const pv = POSTURE[v];
      for (let k = 0; k < 5; k++) { art[k] += aVowel * (pv[ARTIC_KEYS[k]] - art[k]); ar[k][fi] = art[k]; }
      // the jaw rises to help the tongue or lips make the consonant (teeth nearly meet for s, t)
      if (gWt > 0.01) {
        if (!sOn) { sCm = gCm; sW = gW; sLA = Math.log(gA); sJaw = gJaw; sOn = true; }
        else { sCm += clamp(aP * (gCm - sCm), -TONGUE_V * dt, TONGUE_V * dt); sW += aP * (gW - sW); sLA += aG * (Math.log(gA) - sLA); sJaw += aG * (gJaw - sJaw); }
        gCm = sCm; gW = sW; gA = Math.exp(sLA); gJaw = sJaw;
      } else sOn = false;
      if (gWt > 0 && art[0] > gJaw) ar[0][fi] = art[0] + (gJaw - art[0]) * gWt;
      // sh, zh, ch: the lips round and push forward (a long front cavity: the low, dark hiss)
      if (gWt > 0 && Math.abs(gCm - PLACE_CM.post) < 0.4) { ar[3][fi] += (Math.min(ar[3][fi], 0.45) - ar[3][fi]) * gWt; ar[4][fi] += (Math.max(ar[4][fi], 0.7) - ar[4][fi]) * gWt; }
      tipS += aVowel * ((NASAL_TIP[v] ?? 0) - tipS);
      tipA[fi] = tipS;
      cCm[fi] = gCm; cW[fi] = gW; cA[fi] = gA; cWt[fi] = gWt; cfr[fi] = frC;
    }
    zf[fi] = (nzC > nas && nzC >= p.nasality ? zfC : 1150) * lerp(1, 1.12, sex) * sc;
    otHz[fi] = ctr;
    otOn[fi] = otS;
    regS += aReg * (regT - regS);
    roughS += aRough * (((active && cur?.rough) || 0) + (active ? xRough : 0) - roughS);
    brS += aRough * (((cur?.breath) || 0) + (active ? xBreath : 0) - brS);
    reg[fi] = regS; rough[fi] = roughS; breath[fi] = brS;
  }
  return { frames, f0, amp, asp, fry, F, B, nasal, zf, otHz, otOn, reg, rough, breath, vg, fa, fc, fq, ha, inh, press,
    ...(articOn ? { ar, tip: tipA, cCm, cW, cA, cWt, cfr } : {}) };
}

// ── audio ───────────────────────────────────────────────────────────────────────────────────
function resCoef(f: number, bw: number, out: Float64Array, k: number) {
  const C = -Math.exp(-2 * Math.PI * bw / VOICE_SR);
  const Bc = 2 * Math.exp(-Math.PI * bw / VOICE_SR) * Math.cos(2 * Math.PI * f / VOICE_SR);
  out[k * 3] = 1 - Bc - C; out[k * 3 + 1] = Bc; out[k * 3 + 2] = C;
}

/** Render one voice, mono, at VOICE_SR. Deterministic for a given seed. */
export function renderVoice(notes: VNote[], params: Partial<VoiceParams>, seconds: number, seed = 1): Float32Array {
  const p: VoiceParams = { ...DEFAULT_VOICE, ...params, ...VOX_OVERRIDE };
  const r = rng(seed);
  const c = buildControls(notes, p, seconds, r);
  const N = Math.floor(seconds * VOICE_SR);
  if (p.phys > 0) return renderPhys(c, p, N, r, seed);
  const out = new Float32Array(N);

  // glottal cycle state
  let phase = 1, cyc = 0, cAmp = 1, cOq = p.oq, cInc = 0, ret = 0, retDec = 0, taS = 2, expMode = false;
  let tiltA = 0, tiltY = 0, dgHeld = 0;
  const curO = new Float64Array(3), nxtO = new Float64Array(3), incO = new Float64Array(3); // F1 with the glottis open
  let fx3 = 0, fx4 = 0, fy3 = 0, fy4 = 0;
  // filters
  let nHp = 0, nPrev = 0, aHp = 0, aPrev = 0, dcX = 0, dcY = 0;
  const ry1 = new Float64Array(5), ry2 = new Float64Array(5);
  const cur = new Float64Array(15), nxt = new Float64Array(15), inc = new Float64Array(15);
  let zx1 = 0, zx2 = 0, zA = 1, zB = 0, zC = 0;              // nasal antiresonator
  let bx1 = 0, bx2 = 0, by1 = 0, by2 = 0, b0 = 0, b2 = 0, a1 = 0, a2 = 0, otG = 0;
  let fx1 = 0, fx2 = 0, fy1 = 0, fy2 = 0, fb0 = 0, fb2 = 0, fa1 = 0, fa2 = 0; // frication band-pass
  const hpA = Math.exp(-2 * Math.PI * 900 / VOICE_SR);
  const hpB = Math.exp(-2 * Math.PI * 400 / VOICE_SR);
  const dcR = Math.exp(-2 * Math.PI * 35 / VOICE_SR);
  let px1 = 0, px2 = 0, pA = 1, pB = 0, pC = 0;
  {
    const pf = Math.min(VOICE_SR * 0.42, p.piriformHz * lerp(1, 1.12, clamp(p.sex, 0, 1)) * p.tract), pbw = 450;
    const C = -Math.exp(-2 * Math.PI * pbw / VOICE_SR);
    const Bc = 2 * Math.exp(-Math.PI * pbw / VOICE_SR) * Math.cos(2 * Math.PI * pf / VOICE_SR);
    const A = 1 - Bc - C;
    pA = 1 / A; pB = -Bc / A; pC = -C / A;
  }
  for (let k = 0; k < 5; k++) resCoef(c.F[k][0], c.B[k][0], nxt, k);
  resCoef(c.F[0][0] * (1 + 0.05 * p.gti), c.B[0][0] + 200 * p.gti, nxtO, 0);

  for (let n = 0; n < N; n++) {
    const fi = (n / K) | 0;
    const fr = (n - fi * K) / K;
    if (n % K === 0) {
      // formant coefficients: interpolate sample by sample from this frame to the next (no zipper)
      for (let k = 0; k < 15; k++) cur[k] = nxt[k];
      for (let k = 0; k < 5; k++) resCoef(c.F[k][fi + 1], c.B[k][fi + 1], nxt, k);
      for (let k = 0; k < 15; k++) inc[k] = (nxt[k] - cur[k]) / K;
      for (let k = 0; k < 3; k++) curO[k] = nxtO[k];
      resCoef(c.F[0][fi + 1] * (1 + 0.05 * p.gti), c.B[0][fi + 1] + 200 * p.gti, nxtO, 0);
      for (let k = 0; k < 3; k++) incO[k] = (nxtO[k] - curO[k]) / K;
      {
        const zfr = c.zf[fi], zbw = 200;
        const C = -Math.exp(-2 * Math.PI * zbw / VOICE_SR);
        const Bc = 2 * Math.exp(-Math.PI * zbw / VOICE_SR) * Math.cos(2 * Math.PI * zfr / VOICE_SR);
        const A = 1 - Bc - C;
        zA = 1 / A; zB = -Bc / A; zC = -C / A;
      }
      const oc = c.otHz[fi];
      otG = p.ot * c.otOn[fi];
      if (otG > 0.001 && oc > 40 && oc < VOICE_SR * 0.45) {
        const w0 = 2 * Math.PI * oc / VOICE_SR, al = Math.sin(w0) / (2 * p.otQ), a0 = 1 + al;
        b0 = al / a0; b2 = -al / a0; a1 = -2 * Math.cos(w0) / a0; a2 = (1 - al) / a0;
      } else otG = 0;
      if (c.fa[fi] > 1e-5 || c.fa[fi + 1] > 1e-5) {
        const w0 = 2 * Math.PI * c.fc[fi] / VOICE_SR, al = Math.sin(w0) / (2 * c.fq[fi]), a0 = 1 + al;
        fb0 = al / a0; fb2 = -al / a0; fa1 = -2 * Math.cos(w0) / a0; fa2 = (1 - al) / a0;
      }
      // closure sharpness rises with pressure: louder = brighter (the single most "human" coupling)
      const ampF = c.amp[fi], rgF = c.reg[fi];
      const tilt = Math.max(300, p.tiltHz * (0.3 + 0.7 * ampF) * (1 - 0.7 * rgF) * (1 + 0.5 * c.press[fi]));
      tiltA = 1 - Math.exp(-2 * Math.PI * tilt / VOICE_SR);
      // thin head-register folds close slowly: an LF return phase Ta ≈ 0.1·T
      taS = (Math.max(p.closure, 0.1 * rgF) / Math.max(30, c.f0[fi] * p.foldRatio)) * VOICE_SR;
      expMode = taS > 1.5;
      retDec = expMode ? Math.exp(-1 / taS) : 0;
    }
    for (let k = 0; k < 15; k++) cur[k] += inc[k];
    for (let k = 0; k < 3; k++) curO[k] += incO[k];
    const f0 = c.f0[fi] + (c.f0[fi + 1] - c.f0[fi]) * fr;
    const amp = c.amp[fi] + (c.amp[fi + 1] - c.amp[fi]) * fr;
    const vg = c.vg[fi] + (c.vg[fi + 1] - c.vg[fi]) * fr;
    const fry = c.fry[fi], rg = c.reg[fi], ro = c.rough[fi];
    const sub = Math.max(p.sub, ro * 0.6);

    // ── vocal folds (analytic LF-style pulse: no sampled discontinuity anywhere) ──
    const prevPhase = phase;
    phase += cInc;
    let wrapped = false;
    if (phase >= 1) {
      phase -= 1;
      wrapped = true;
      cyc++;
      const odd = (cyc & 1) === 1 && sub > 0;
      const jit = 1 + (p.jitter + fry * 0.06 + ro * 0.03) * gauss(r);
      let rate = f0 * p.foldRatio;
      if (fry > 0) rate = Math.exp(lerp(Math.log(rate), Math.log(42 * Math.max(0.4, 1 + 0.3 * gauss(r))), fry));
      const asym = sub * Math.max(p.subShift, ro * 0.08);
      rate *= odd ? 1 / (1 + asym) : 1 / Math.max(0.5, 1 - asym);
      cInc = Math.max(20, rate * jit) / VOICE_SR;
      if (!Number.isFinite(cInc)) cInc = Math.max(20, f0) / VOICE_SR; // never let the glottal clock die
      cAmp = Math.max(0, 1 + (p.shimmer + ro * 0.15) * gauss(r)) * (odd ? 1 - sub : 1) * (fry > 0 ? lerp(1, 0.55 + 0.45 * r(), fry) : 1);
      const soft = p.softBreathy * 0.15 * clamp(1 - amp, 0, 1);  // soft singing = breathier folds
      const oqR = lerp(p.oq + soft, Math.max(p.oq, 0.8), rg) * (1 - 0.22 * c.press[fi]); // head: thin folds, longer open; strain: pressed
      cOq = clamp(lerp(odd ? oqR * (1 + 0.35 * sub) : oqR, 0.28, fry), 0.2, 0.92);
    }
    const sqN = lerp(p.sq, 1.3, rg); // falsetto pulses are nearly symmetric: few high harmonics
    const Tp = cOq * sqN / (1 + sqN), Tn = cOq / (1 + sqN), Te = Tp + Tn;
    // closure: chest folds snap shut (a step in the flow derivative, band-limited with a polyBLEP at
    // its exact sub-sample time so it neither aliases nor jitters on the sample grid); head-register
    // folds close along an exponential return phase instead
    ret *= retDec;
    let blepPrev = 0, blepNow = 0;
    if (!wrapped && prevPhase < Te && phase >= Te) {
      const d = (phase - Te) / cInc; // samples since the closure instant, 0..1
      if (expMode) ret = -cAmp * Math.exp(-d / taS);
      else { blepPrev = cAmp * d * d * 0.5; blepNow = -cAmp * (1 - d) * (1 - d) * 0.5; }
    }
    let dg = ret, g = 0;
    if (phase < Tp) {
      const x = Math.PI * phase / Tp;
      dg += cAmp * (Tn / Tp) * Math.sin(x); g = 0.5 - 0.5 * Math.cos(x);
    } else if (phase < Te) {
      const x = 0.5 * Math.PI * (phase - Tp) / Tn;
      dg -= cAmp * Math.sin(x); g = Math.cos(x);
    }
    const dOut = dgHeld + blepPrev; // one sample of latency lets the BLEP correct the sample before
    dgHeld = dg + blepNow;
    tiltY += tiltA * (dOut - tiltY);
    const vs = tiltY * (1 + 0.6 * rg); // make up some level: falsetto is softer, not inaudible
    const voiced = vs * (1 - p.whisper) * vg;

    // ── breath turbulence ──
    const w = gauss(r);
    nHp = hpA * (nHp + w - nPrev); nPrev = w;
    const w2 = gauss(r);
    aHp = hpB * (aHp + w2 - aPrev); aPrev = w2;
    const soft = 1 + p.softBreathy * 1.2 * clamp(1 - amp, 0, 1);
    const turb = nHp * ((p.aspiration * soft + 0.15 * rg + 0.6 * c.breath[fi]) * g * (1 - p.whisper) * 0.9 * vg + p.leak + p.whisper * 0.55 + c.asp[fi] * 0.25 + c.breath[fi] * 0.12);
    const ha = c.ha[fi] + (c.ha[fi + 1] - c.ha[fi]) * fr;
    const inh = c.inh[fi] + (c.inh[fi + 1] - c.inh[fi]) * fr;
    const src = (voiced + turb) * amp + aHp * (ha * ASP_GAIN + inh * INH_GAIN);

    // ── vocal tract: Klatt cascade ──
    let y = src;
    for (let k = 0; k < 5; k++) {
      // F1 is damped (and lifted) while the glottis is open: energy leaks into the trachea
      const v = k === 0 && g > 0
        ? lerp(cur[0], curO[0], g) * y + lerp(cur[1], curO[1], g) * ry1[0] + lerp(cur[2], curO[2], g) * ry2[0]
        : cur[k * 3] * y + cur[k * 3 + 1] * ry1[k] + cur[k * 3 + 2] * ry2[k];
      ry2[k] = ry1[k]; ry1[k] = v; y = v;
    }
    // piriform sinuses: side branches of the lower pharynx that carve a dip near 4.5–5 kHz
    if (p.piriform > 0) {
      const z = pA * y + pB * px1 + pC * px2;
      px2 = px1; px1 = y;
      y = lerp(y, z, p.piriform);
    }
    const nz = c.nasal[fi] + (c.nasal[fi + 1] - c.nasal[fi]) * fr;
    if (nz > 0.005) {
      const z = zA * y + zB * zx1 + zC * zx2;
      zx2 = zx1; zx1 = y;
      y = lerp(y, z * 0.8, nz);
    } else { zx2 = zx1; zx1 = y; }
    if (otG > 0) {
      const bp = b0 * y + b2 * bx2 - a1 * by1 - a2 * by2;
      bx2 = bx1; bx1 = y; by2 = by1; by1 = bp;
      y += otG * bp;
    }
    // ── frication: parallel branch at the constriction (does not ring through the whole tract) ──
    const fAmp = c.fa[fi] + (c.fa[fi + 1] - c.fa[fi]) * fr;
    if (fAmp > 1e-5) {
      const w3 = gauss(r);
      const bp1 = fb0 * w3 + fb2 * fx2 - fa1 * fy1 - fa2 * fy2;
      fx2 = fx1; fx1 = w3; fy2 = fy1; fy1 = bp1;
      // second identical stage: steep skirts, so an s is a hiss up high, not a rush of air
      const bp = fb0 * bp1 + fb2 * fx4 - fa1 * fy3 - fa2 * fy4;
      fx4 = fx3; fx3 = bp1; fy4 = fy3; fy3 = bp;
      y += bp * fAmp * FRIC_GAIN * 1.6;
    } else { fx1 = fx2 = fy1 = fy2 = fx3 = fx4 = fy3 = fy4 = 0; }
    // DC block
    const o = y - dcX + dcR * dcY; dcX = y; dcY = o;
    out[n] = o * p.level;
  }
  return out;
}

export const voiceFrames = (seconds: number) => Math.ceil((seconds * VOICE_SR) / K);

/** What the singer's body is doing, frame by frame, for a render: drives the panel's body view. */
export interface VoiceMotion {
  fps: number; frames: number;
  n: number; lengthCm: number;
  areas: Float32Array;   // frames × n tube areas, cm² (folds → lips)
  f0: Float32Array; amp: Float32Array; voiced: Float32Array; nasal: Float32Array;
  breath: Float32Array; reg: Float32Array; inhale: Float32Array;
  lung: Float32Array;    // 0..1 air left in the lungs
  /** articulated throats: frames × 5 posture (jaw, tongue place, tongue height, lip opening, protrusion), 0..1 */
  posture?: Float32Array;
}

/** Same controls (same seed) as renderVoice, sampled at `fps`; no audio is rendered. */
export function voiceMotion(notes: VNote[], params: Partial<VoiceParams>, seconds: number, seed = 1, fps = 50): VoiceMotion {
  const p: VoiceParams = { ...DEFAULT_VOICE, ...params, ...VOX_OVERRIDE };
  const c = buildControls(notes, p, seconds, rng(seed));
  const th = throat(p, seed);
  const post = th.artic ? new Float32Array(c.frames * 5) : undefined;
  const at = areaTrack(c, th, post);
  const N = th.n, n = th.nDraw, step = VOICE_SR / K / fps;
  const frames = Math.max(1, Math.floor(c.frames / step));
  const m: VoiceMotion = {
    fps, frames, n, lengthCm: th.lengthCm, areas: new Float32Array(frames * n), ...(post ? { posture: new Float32Array(frames * 5) } : {}),
    f0: new Float32Array(frames), amp: new Float32Array(frames), voiced: new Float32Array(frames), nasal: new Float32Array(frames),
    breath: new Float32Array(frames), reg: new Float32Array(frames), inhale: new Float32Array(frames), lung: new Float32Array(frames),
  };
  const lungL = p.lungL > 0 ? p.lungL : 4;
  let vol = 1;
  for (let f = 0; f < frames; f++) {
    const fi = Math.min(c.frames - 1, Math.round(f * step));
    m.areas.set(at.subarray(fi * N, fi * N + n), f * n);
    if (post && m.posture) m.posture.set(post.subarray(fi * 5, fi * 5 + 5), f * 5);
    m.f0[f] = c.f0[fi]; m.amp[f] = c.amp[fi]; m.voiced[f] = c.vg[fi]; m.nasal[f] = c.nasal[fi];
    m.breath[f] = Math.min(1, c.breath[fi] + c.asp[fi]); m.reg[f] = c.reg[fi]; m.inhale[f] = c.inh[fi];
    // the lungs empty with the airflow and fill on each breath in
    const flow = c.amp[fi] * (0.35 + 0.65 * Math.max(c.breath[fi], 1 - c.vg[fi] * 0.6)) * (c.vg[fi] > 0.05 || c.asp[fi] > 0.02 ? 1 : 0);
    if (c.inh[fi] > 0.01) vol += (1 - vol) * (6 / fps);
    else vol -= (flow * 0.55) / lungL / fps;
    vol = Math.max(0.08, Math.min(1, vol));
    m.lung[f] = vol;
  }
  return m;
}
