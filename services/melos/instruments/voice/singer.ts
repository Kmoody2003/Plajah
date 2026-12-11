// VOX singer bodies: a voice is a person. Instead of hand-setting forty engine numbers, describe
// the singer — voice type (fach), age, height, training, lungs, support — and this file derives
// the physiology the engine needs. Every mapping below is a published average, not a guess at a
// sound; sources in docs/endless-hour/voice-study.md Part 8.
//
//   fach      → range, passaggi (where chest thins to mix and head), fold mass (open quotient,
//               closure, brightness), how far up the register ladder the voice climbs
//   height    → vocal-tract length → every formant (Fitch & Giedd 1999: VTL tracks body size)
//   age       → children: short tract, no singer's ring, breathy posterior gap, mostly head voice
//               elders (presbyphonia): jitter/shimmer up, 4–6 Hz tremor, wider slower vibrato,
//               bowed folds (air leak), women lower (fold oedema), men higher (fold atrophy),
//               top of the range shrinks, larynx descends (longer tract)
//   training  → intonation accuracy, blended vs. breaking registers, steady vibrato, the singer's
//               formant (classical), efficient airflow, support
//   lungs     → vital capacity from height/age/sex (ERS 1993 reference equations); how much is
//               usable; how fast a phrase spends it; what happens when it runs out

import type { VoiceParams } from './engine';

export type Fach = 'soprano' | 'mezzo' | 'contralto' | 'treble' | 'countertenor' | 'tenor' | 'baritone' | 'bass';
export type School = 'classical' | 'folk' | 'chant' | 'pop';

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);
const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
const lerp = (a: number, b: number, x: number) => a + (b - a) * x;

interface FachSpec {
  sex: number;      // tract table (0 male … 1 female)
  lo: number; hi: number;        // MIDI, a working range for a trained adult
  pass1: number; pass2: number;  // MIDI passaggi (Miller, "Training Soprano Voices" / "Training Tenor Voices")
  regBase: number; headTop: number; cover: number;
  oq: number; closure: number; tilt: number;
}

export const FACH: Record<Fach, FachSpec> = {
  //            sex  lo  hi  pass1 pass2 regBase headTop cover  oq    closure tilt
  soprano:      { sex: 1, lo: 60, hi: 84, pass1: 64, pass2: 78, regBase: 0.05, headTop: 0.78, cover: 0, oq: 0.62, closure: 0.08, tilt: 4800 },
  mezzo:        { sex: 1, lo: 57, hi: 81, pass1: 64, pass2: 76, regBase: 0.03, headTop: 0.68, cover: 0, oq: 0.58, closure: 0.07, tilt: 4400 },
  contralto:    { sex: 1, lo: 53, hi: 77, pass1: 62, pass2: 74, regBase: 0, headTop: 0.55, cover: 0, oq: 0.55, closure: 0.055, tilt: 4000 },
  treble:       { sex: 1, lo: 57, hi: 79, pass1: 62, pass2: 70, regBase: 0.3, headTop: 0.8, cover: 0, oq: 0.64, closure: 0.1, tilt: 4600 },
  countertenor: { sex: 0, lo: 55, hi: 76, pass1: 52, pass2: 57, regBase: 0.1, headTop: 0.85, cover: 0, oq: 0.6, closure: 0.06, tilt: 4200 },
  tenor:        { sex: 0, lo: 48, hi: 72, pass1: 62, pass2: 67, regBase: 0, headTop: 0.15, cover: 0.8, oq: 0.5, closure: 0, tilt: 4600 },
  baritone:     { sex: 0, lo: 45, hi: 69, pass1: 59, pass2: 64, regBase: 0, headTop: 0.12, cover: 0.8, oq: 0.48, closure: 0, tilt: 4000 },
  bass:         { sex: 0, lo: 40, hi: 64, pass1: 55, pass2: 60, regBase: 0, headTop: 0.1, cover: 0.8, oq: 0.46, closure: 0, tilt: 3400 },
};

export interface SingerBody {
  fach: Fach;
  age?: number;          // years (default 30; treble 10)
  heightCm?: number;     // default: average for sex and age
  training?: number;     // 0 untrained … 1 professional (default 0.6)
  school?: School;       // default classical (chant for the sacred presets is a good alternative)
  support?: number;      // 0..1 breath support; default follows training and age
  vitalCapacityL?: number; // override the reference-equation lung volume
  breathy?: number;      // 0..1 personal breathiness (a posterior glottal gap some people just have)
  nasal?: number;        // 0..0.5 habitual nasal colour (velum)
  bright?: number;       // -1..1 personal brightness of the folds' closure
  weight?: number;       // -1 light/thin folds … 1 heavy/thick folds (darker, more closed)
}

export interface SingerVoice {
  params: Partial<VoiceParams>;
  lo: number; hi: number;   // Hz, this body's working range
  center: number;           // Hz, middle of the comfortable tessitura
  vtlCm: number;            // vocal-tract length
  vitalCapacityL: number;
}

/** Average height by age and sex (rough WHO/CDC medians), cm. */
function defaultHeight(age: number, female: number): number {
  if (age < 18) return Math.min(lerp(176, 163, female), 78 + 6.2 * age);
  return lerp(177, 163, female) - Math.max(0, age - 60) * 0.12; // a little stature lost with age
}

/** Vital capacity, litres. Adults: ERS 1993 (Quanjer); children: height power law. */
function vitalCapacity(hCm: number, age: number, female: number): number {
  const H = hCm / 100;
  const A = Math.max(25, age);
  const adult = lerp(6.10 * H - 0.028 * A - 4.65, 4.66 * H - 0.026 * A - 3.28, female);
  const child = Math.pow(H, 2.7) * lerp(1.0, 0.92, female);
  const c = clamp((18 - age) / 6, 0, 1);
  return Math.max(0.8, lerp(adult, child, c));
}

export function singer(b: SingerBody): SingerVoice {
  const f = FACH[b.fach];
  const age = b.age ?? (b.fach === 'treble' ? 10 : 30);
  const training = clamp(b.training ?? (b.fach === 'treble' ? 0.5 : 0.6), 0, 1);
  const school: School = b.school ?? 'classical';
  const breathy = clamp(b.breathy ?? 0, 0, 1), weight = clamp(b.weight ?? 0, -1, 1), bright = clamp(b.bright ?? 0, -1, 1);
  const child = age < 13 ? 1 : age < 16 ? (16 - age) / 3 : 0;
  const elder = clamp((age - 55) / 30, 0, 1);
  // a treble is a child whatever the age field says; a child of either sex has a short, female-like tract
  const female = f.sex;
  const h = b.heightCm ?? defaultHeight(age, b.fach === 'treble' ? 0.5 : female);

  // ── vocal tract length from body size ──
  const refVtl = lerp(17.0, 14.7, female), refH = lerp(177, 163, female);
  const adultVtl = refVtl * Math.pow(h / refH, 0.7);
  const childVtl = 14.7 * (h / 163);
  const vtl = lerp(adultVtl, childVtl, child) * (1 + 0.04 * elder); // the larynx descends with age
  const tableSex = Math.max(female, 0.85 * child);
  const tract = lerp(17.0, 14.7, tableSex) / vtl;

  // ── range: training extends it, age narrows it ──
  const ageShift = female > 0.5 ? -2.5 * elder : 1.2 * elder;         // semitones (Linville 2001)
  const loM = f.lo + ageShift + 2 * (1 - training) + (female > 0.5 ? 0 : 1.5 * elder);
  const hiM = f.hi + ageShift - 2.5 * (1 - training) - 3 * elder;
  const lo = hz(loM), hi = hz(hiM);
  const center = hz((loM + hiM) / 2 - 1);
  const pass1Hz = hz(f.pass1 + ageShift), pass2Hz = hz(f.pass2 + ageShift);

  // ── lungs ──
  const vc = b.vitalCapacityL ?? vitalCapacity(h, age, b.fach === 'treble' ? 0.5 : female);
  const usable = vc * lerp(0.55, 0.8, training) * (1 - 0.15 * elder);
  const support = clamp(b.support ?? lerp(0.3, 0.9, training) - 0.25 * elder - 0.15 * child, 0, 1);

  // ── vibrato, by school ──
  const vibFull = female > 0.5 || b.fach === 'countertenor' ? lerp(14, 48, training) : lerp(10, 38, training);
  const vibSchool = school === 'classical' ? 1 : school === 'pop' ? 0.45 : school === 'folk' ? 0.3 : 0.18;
  const vibExt = vibFull * vibSchool * (1 - 0.6 * child) * (1 + 0.7 * elder);
  const ring = school === 'classical' ? (female > 0.5 ? lerp(0.05, 0.35, training) : lerp(0.1, 0.75, training)) : school === 'chant' ? 0.2 : 0.1;

  const params: Partial<VoiceParams> = {
    tonicHz: center,
    sex: tableSex,
    tract,
    regBase: f.regBase + 0.15 * child,
    regAuto: 1, pass1Hz, pass2Hz,
    headTop: school === 'pop' || school === 'folk' ? f.headTop * 0.6 : f.headTop,
    breakiness: (1 - training) * (school === 'folk' ? 0.9 : 0.7),
    cover: f.cover * training * (school === 'classical' ? 1 : 0.3),
    rangeLo: lo, rangeHi: hi,
    oq: clamp(f.oq + 0.06 * child + 0.04 * elder + 0.08 * breathy - 0.05 * weight, 0.35, 0.85),
    closure: f.closure + 0.03 * child + 0.02 * elder + 0.03 * breathy,
    tiltHz: f.tilt * (1 + 0.2 * bright) * (1 - 0.12 * elder) * (1 + 0.1 * training) * (1 - 0.1 * weight),
    jitter: 0.004 + 0.003 * (1 - training) + 0.01 * elder + 0.002 * child,
    shimmer: 0.03 + 0.012 * (1 - training) + 0.06 * elder,
    drift: 4 + 5 * (1 - training) + 4 * elder,
    tremor: 24 * Math.pow(elder, 1.5), tremorHz: 5 - 0.5 * elder,
    vibExt, vibRate: 5.5 - 0.9 * elder + 0.2 * female, vibDelay: lerp(0.7, 0.28, training) + (school === 'pop' ? 0.3 : 0),
    singer: ring * (1 - child), singerHz: 2800,
    aspiration: 0.1 + 0.06 * female + 0.1 * child + 0.1 * elder + 0.25 * breathy,
    leak: (female > 0.5 ? 0.018 : 0.008) + 0.02 * child + 0.015 * elder + 0.03 * breathy,
    softBreathy: 0.5 + 0.3 * child,
    nasality: b.nasal ?? 0,
    lungL: usable, support,
    flowBase: lerp(0.2, 0.11, training) * (1 + 0.6 * breathy) + 0.04 * elder,
    inhale: 0.3 + 0.2 * elder + 0.15 * (1 - training),
    tuning: lerp(16, 4, training) + 6 * elder,
    overshoot: lerp(0.9, 0.5, training),
    pressureCents: 10,
    humanize: 1,
    piriform: 0.85, piriformHz: 4500,
    phys: 1, // the physical core (folds, air, throat): judged more human by ear, 2026-12-09
    artic: 1, // the throat made by jaw, tongue and lips; real consonant closures; the nose as a branch
    phraseArc: 0.35, pitchLoud: 0.35, accent: lerp(0.12, 0.06, training),
    gti: 0.6, formantWob: 0.012 + 0.006 * (1 - training),
  };
  return { params, lo, hi, center, vtlCm: vtl, vitalCapacityL: vc };
}
