/**
 * animalLibrary.ts — Domestic & Farm Animal Base Model Library with Real Species Anatomy & Physiology Science.
 *
 * Covers 12 foundational real-world species/breeds across Dogs (4), Cats (3), and Farm Animals (5):
 *   • Dogs: German Shepherd, Golden Retriever, Racing Greyhound, English Bulldog
 *   • Cats: Domestic Shorthair, Maine Coon, Hairless Sphynx
 *   • Farm: Quarter Horse, Dairy / Beef Cow, Farm Pig, Wool Sheep, Alpine Goat
 *
 * Every base model carries:
 *   • Species-authentic Argilla skeleton/muscle/coat blueprint (`CodexEntry` + `AnimalAnatomyFeatures`)
 *   • Veterinary cardiovascular, respiratory, thermoregulatory & visceral physiology (resting/max BPM,
 *     breath rate, core temp °C, ruminant vs monogastric organ layout, subcutaneous blood perfusion)
 *   • Zero-DOM `stepAnimalPhysiology(...)` integrator driving live 3D beating heart, breathing lungs,
 *     muscle tension, fur/wool/mane aerodynamics, and bare-skin blood flushing (Sphynx, Pig, ears/snout).
 */

import type { CodexEntry, BodyTune, MotionStyle, SurfaceBrief } from '../../services/argilla/creature/codex';

export type AnimalCategory = 'dog' | 'cat' | 'farm';

export interface AnimalAnatomyFeatures {
  hooves?: boolean;
  horns?: 'none' | 'bull' | 'goat';
  horseMane?: boolean;
  cowUdder?: boolean;
  dewlap?: boolean;
  pigSnoutDisc?: boolean;
  curlyTail?: boolean;
  floppyEars?: boolean;
  woolFleece?: boolean;
  goatee?: boolean;
  sighthoundTuck?: boolean;
  barrelBody?: boolean;
  /** Extra neck elongation multiplier (e.g., horses, giraffes, goats). */
  neckReach?: number;
  /** Extra fur strand density / shell count hint for plush coats or wool. */
  furShells?: number;
}

export interface AnimalPhysiologySpec {
  weightKg: number;
  /** Standing height in metres at crown/head for realistic turntable staging. */
  heightMeters: number;
  restingBpm: number;
  maxBpm: number;
  breathRateRest: number;
  breathRatePeak: number;
  bodyTempC: number;
  isRuminant: boolean;
  /** 0..1 visible skin blood perfusion intensity (high on Hairless Sphynx, Pink Farm Pig, thin ears/snout). */
  skinBloodFlush: number;
  coatSummary: string;
  eyeColor: string;
}

export interface AnimalBaseSpec {
  id: string;
  name: string;
  category: AnimalCategory;
  breedNote: string;
  /** Regex used by Prompt-to-Character to recognize this species/breed cleanly. */
  words: RegExp;
  entry: CodexEntry;
  features: AnimalAnatomyFeatures;
  physiology: AnimalPhysiologySpec;
}

export interface AnimalPhysiologyLiveState {
  heartRateBpm: number;
  systolicPulsePhase: number;
  heartBeatSpike: number;
  breathRateBpm: number;
  breathPhase: number;
  lungInflation: number;
  coreTempC: number;
  exertion: number;
  bloodPerfusion: number;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

const QUAD_BASE: BodyTune = {
  quadruped: 1,
  digitigrade: 1,
  hunch: 0.12,
  mass: 0.45,
  definition: 0.40,
  head: 1.08,
  shoulders: 0.80,
  hips: 0.76,
  armLength: 1.0,
  legLength: 1.0,
  handSize: 0.72,
  muzzle: 0.90,
  ears: 0.85,
  tail: 0.95,
  claws: 0.25,
};

const DOG_MOTION: MotionStyle = {
  gait: 'lope',
  stride: 0.95,
  cadence: 2.35,
  bounce: 0.028,
  armSwing: 0.95,
  lean: 0,
  sway: 0.014,
  tension: 0.40,
  runsOnAllFours: true,
  signature: 'howl',
};

const CAT_MOTION: MotionStyle = {
  gait: 'prowl',
  stride: 0.82,
  cadence: 1.85,
  bounce: 0.012,
  armSwing: 0.92,
  lean: 0,
  sway: 0.016,
  tension: 0.35,
  runsOnAllFours: true,
  signature: 'hiss',
};

const FARM_MOTION: MotionStyle = {
  gait: 'lumber',
  stride: 0.72,
  cadence: 1.45,
  bounce: 0.020,
  armSwing: 0.82,
  lean: 0,
  sway: 0.026,
  tension: 0.18,
  runsOnAllFours: true,
  signature: 'roar',
};

function makeFur(
  furLength: number,
  colors: { base: string; under: string; accent: string },
  roughness: number,
  furBy: SurfaceBrief['furBy'],
  covering: SurfaceBrief['covering'] = 'fur',
): SurfaceBrief {
  return { covering, furLength, furBy, colors, roughness };
}

export const ANIMAL_BASE_LIBRARY: AnimalBaseSpec[] = [
  // ═══════════════════════════════════════════════ DOGS (4) ═══════════════════════════════════════════════
  {
    id: 'dog-shepherd',
    name: 'German Shepherd',
    category: 'dog',
    breedNote: 'Athletic working canine · deep chest, erect pointed ears, plush double coat & bushy tail',
    words: /\b(german\s+shepherd|alsatian|shepherd\s+dog|police\s+dog|k9|k-9|dog)\b/i,
    entry: {
      id: 'dog-shepherd',
      name: 'German Shepherd',
      understood: 'An athletic German Shepherd: deep muscular chest, erect pointed ears, long snout, double saddle coat and bushy tail.',
      words: /\b(german\s+shepherd|alsatian)\b/i,
      visionPhrases: ['a german shepherd dog'],
      tune: { ...QUAD_BASE, mass: 0.48, definition: 0.52, head: 1.12, shoulders: 0.84, hips: 0.74, muzzle: 0.95, ears: 1.0, tail: 0.96, claws: 0.22 },
      motion: { ...DOG_MOTION, cadence: 2.35, stride: 0.98 },
      surface: makeFur(0.052, { base: '#8d5b34', under: '#cfa370', accent: '#1d1816' }, 0.78, {
        crown: 0.42, face: 0.22, muzzle: 0.14, ruff: 1.0, back: 0.82, chest: 0.86, belly: 0.55,
        arm: 0.52, forearm: 0.30, hand: 0.12, thigh: 0.62, shin: 0.28, foot: 0.12, tail: 1.0,
      }),
    },
    features: { furShells: 9 },
    physiology: {
      weightKg: 36, heightMeters: 0.94, restingBpm: 72, maxBpm: 220,
      breathRateRest: 18, breathRatePeak: 90, bodyTempC: 38.5, isRuminant: false,
      skinBloodFlush: 0.18, coatSummary: 'Double black-and-tan fur', eyeColor: '#5c3416',
    },
  },
  {
    id: 'dog-retriever',
    name: 'Golden Retriever',
    category: 'dog',
    breedNote: 'Feathered golden sporting dog · soft floppy ears, broad friendly muzzle & plumed tail',
    words: /\b(golden\s+retriever|retriever|labrador|lab\s+dog|spaniel)\b/i,
    entry: {
      id: 'dog-retriever',
      name: 'Golden Retriever',
      understood: 'A Golden Retriever: warm feathered coat, soft drooping ears, sturdy balanced frame and plumed tail.',
      words: /\b(golden\s+retriever|retriever|labrador)\b/i,
      visionPhrases: ['a golden retriever dog'],
      tune: { ...QUAD_BASE, mass: 0.52, definition: 0.36, head: 1.14, shoulders: 0.86, hips: 0.82, muzzle: 0.86, ears: 0.25, tail: 0.95, claws: 0.18 },
      motion: { ...DOG_MOTION, cadence: 2.20, bounce: 0.032, tension: 0.25 },
      surface: makeFur(0.064, { base: '#c99346', under: '#ebd09a', accent: '#7a4f22' }, 0.76, {
        crown: 0.48, face: 0.25, muzzle: 0.16, ruff: 0.95, back: 0.86, chest: 1.0, belly: 0.78,
        arm: 0.65, forearm: 0.55, hand: 0.16, thigh: 0.76, shin: 0.38, foot: 0.16, tail: 1.0,
      }),
    },
    features: { floppyEars: true, furShells: 10 },
    physiology: {
      weightKg: 32, heightMeters: 0.90, restingBpm: 68, maxBpm: 215,
      breathRateRest: 18, breathRatePeak: 85, bodyTempC: 38.5, isRuminant: false,
      skinBloodFlush: 0.20, coatSummary: 'Long feathered golden coat', eyeColor: '#4a2b14',
    },
  },
  {
    id: 'dog-greyhound',
    name: 'Racing Greyhound',
    category: 'dog',
    breedNote: 'Aerodynamic sighthound · deep chest, tucked waist, long sprint legs & 54 BPM athlete heart',
    words: /\b(greyhound|whippet|sighthound|racing\s+dog|saluki|doberman)\b/i,
    entry: {
      id: 'dog-greyhound',
      name: 'Racing Greyhound',
      understood: 'A racing Greyhound: ultra-lean muscular sighthound with deep narrow ribcage, dramatic abdominal tuck and explosive sprint legs.',
      words: /\b(greyhound|whippet|sighthound)\b/i,
      visionPhrases: ['a greyhound dog'],
      tune: {
        ...QUAD_BASE,
        mass: 0.28, definition: 0.86, head: 0.96, shoulders: 0.68, hips: 0.64,
        armLength: 1.18, legLength: 1.22, handSize: 0.62, muzzle: 1.0, ears: 0.35, tail: 0.92, claws: 0.22,
      },
      motion: { ...DOG_MOTION, stride: 1.18, cadence: 2.65, bounce: 0.036, tension: 0.55 },
      surface: makeFur(0.012, { base: '#8c8075', under: '#c4b8ac', accent: '#302b27' }, 0.62, {
        crown: 0.25, ruff: 0.35, back: 0.35, chest: 0.30, thigh: 0.32, tail: 0.28,
      }),
    },
    features: { sighthoundTuck: true, floppyEars: true, neckReach: 1.18, furShells: 5 },
    physiology: {
      weightKg: 31, heightMeters: 0.98, restingBpm: 54, maxBpm: 240,
      breathRateRest: 16, breathRatePeak: 95, bodyTempC: 38.6, isRuminant: false,
      skinBloodFlush: 0.36, coatSummary: 'Sleek short coat · crisp muscles', eyeColor: '#3a2618',
    },
  },
  {
    id: 'dog-bulldog',
    name: 'English Bulldog',
    category: 'dog',
    breedNote: 'Stocky compact powerhouse · broad chest, heavy jaw, short legs & wrinkled hide',
    words: /\b(bulldog|pug|mastiff|boxer\s+dog|pitbull|pit\s+bull|frenchie)\b/i,
    entry: {
      id: 'dog-bulldog',
      name: 'English Bulldog',
      understood: 'An English Bulldog: low wide muscular frame, heavy square head, short snout, stocky bowed legs and short tail.',
      words: /\b(bulldog|mastiff|pug)\b/i,
      visionPhrases: ['an english bulldog'],
      tune: {
        ...QUAD_BASE,
        digitigrade: 0.55, hunch: 0.22, mass: 0.82, definition: 0.42, head: 1.32, shoulders: 1.18, hips: 0.88,
        armLength: 0.66, legLength: 0.64, handSize: 0.88, muzzle: 0.36, ears: 0.22, tail: 0.16, claws: 0.18,
      },
      motion: { ...DOG_MOTION, gait: 'lumber', stride: 0.62, cadence: 1.95, bounce: 0.022, sway: 0.042, tension: 0.28 },
      surface: makeFur(0.014, { base: '#a67b56', under: '#e6ded2', accent: '#3b2c22' }, 0.72, {
        crown: 0.25, ruff: 0.40, back: 0.35, chest: 0.35, thigh: 0.30,
      }),
    },
    features: { floppyEars: true, barrelBody: true, furShells: 5 },
    physiology: {
      weightKg: 24, heightMeters: 0.62, restingBpm: 82, maxBpm: 195,
      breathRateRest: 22, breathRatePeak: 75, bodyTempC: 38.5, isRuminant: false,
      skinBloodFlush: 0.30, coatSummary: 'Short pied coat · heavy folds', eyeColor: '#362112',
    },
  },

  // ═══════════════════════════════════════════════ CATS (3) ═══════════════════════════════════════════════
  {
    id: 'cat-shorthair',
    name: 'Domestic Shorthair Cat',
    category: 'cat',
    breedNote: 'Supple agile house cat · lithe spine, erect triangular ears, sleek fur & long balance tail',
    words: /\b(house\s+cat|domestic\s+cat|shorthair\s+cat|tabby|kitty|kitten|feline|cat)\b/i,
    entry: {
      id: 'cat-shorthair',
      name: 'Domestic Shorthair Cat',
      understood: 'A Domestic Shorthair cat: supple feline spine, nimble paws, erect pointed ears, plush short coat and expressive balance tail.',
      words: /\b(domestic\s+cat|house\s+cat|tabby|kitty|kitten)\b/i,
      visionPhrases: ['a domestic house cat'],
      tune: {
        ...QUAD_BASE,
        hunch: 0.08, mass: 0.38, definition: 0.45, head: 1.16, shoulders: 0.76, hips: 0.74,
        armLength: 0.86, legLength: 0.90, handSize: 0.70, muzzle: 0.36, ears: 0.88, tail: 1.05, claws: 0.28,
      },
      motion: { ...CAT_MOTION, cadence: 1.95, stride: 0.86 },
      surface: makeFur(0.032, { base: '#c47b42', under: '#efe0c8', accent: '#4d2b16' }, 0.70, {
        crown: 0.55, face: 0.35, muzzle: 0.22, ruff: 0.78, back: 0.72, chest: 0.78, belly: 0.72,
        arm: 0.50, forearm: 0.36, hand: 0.20, thigh: 0.58, shin: 0.36, foot: 0.20, tail: 0.82,
      }),
    },
    features: { furShells: 8 },
    physiology: {
      weightKg: 4.8, heightMeters: 0.46, restingBpm: 138, maxBpm: 220,
      breathRateRest: 22, breathRatePeak: 52, bodyTempC: 38.6, isRuminant: false,
      skinBloodFlush: 0.22, coatSummary: 'Sleek ginger-tabby short fur', eyeColor: '#5cb85c',
    },
  },
  {
    id: 'cat-mainecoon',
    name: 'Maine Coon Cat',
    category: 'cat',
    breedNote: 'Giant long-haired feline · lion-like neck ruff, tall lynx ears & thick plumed tail',
    words: /\b(maine\s+coon|persian\s+cat|fluffy\s+cat|longhair\s+cat|ragdoll\s+cat)\b/i,
    entry: {
      id: 'cat-mainecoon',
      name: 'Maine Coon Cat',
      understood: 'A giant Maine Coon cat: broad rectangular body, tall tufted ears, dense lion-like neck ruff and full plumed tail.',
      words: /\b(maine\s+coon|persian\s+cat|fluffy\s+cat)\b/i,
      visionPhrases: ['a fluffy maine coon cat'],
      tune: {
        ...QUAD_BASE,
        hunch: 0.10, mass: 0.56, definition: 0.35, head: 1.18, shoulders: 0.88, hips: 0.84,
        armLength: 0.88, legLength: 0.92, handSize: 0.82, muzzle: 0.42, ears: 1.0, tail: 1.12, claws: 0.30,
      },
      motion: { ...CAT_MOTION, cadence: 1.72, stride: 0.84, bounce: 0.015 },
      surface: makeFur(0.078, { base: '#6e5c52', under: '#cbbba8', accent: '#241d19' }, 0.82, {
        crown: 0.65, face: 0.38, muzzle: 0.24, ruff: 1.0, back: 0.92, chest: 1.0, belly: 0.95,
        arm: 0.72, forearm: 0.58, hand: 0.28, thigh: 0.85, shin: 0.56, foot: 0.26, tail: 1.0,
      }),
    },
    features: { furShells: 11 },
    physiology: {
      weightKg: 8.5, heightMeters: 0.56, restingBpm: 126, maxBpm: 210,
      breathRateRest: 20, breathRatePeak: 48, bodyTempC: 38.6, isRuminant: false,
      skinBloodFlush: 0.16, coatSummary: 'Long dense tabby coat + ruff', eyeColor: '#d4a62a',
    },
  },
  {
    id: 'cat-sphynx',
    name: 'Hairless Sphynx Cat',
    category: 'cat',
    breedNote: 'Hairless lean feline · visible muscle tone, huge ears, 39°C warm skin & live blood flush',
    words: /\b(sphynx|sphinx\s+cat|hairless\s+cat|naked\s+cat)\b/i,
    entry: {
      id: 'cat-sphynx',
      name: 'Hairless Sphynx Cat',
      understood: 'A Hairless Sphynx cat: lean muscular feline with oversized erect ears, warm pink-peach skin and visible subcutaneous blood perfusion.',
      words: /\b(sphynx|hairless\s+cat)\b/i,
      visionPhrases: ['a hairless sphynx cat'],
      tune: {
        ...QUAD_BASE,
        hunch: 0.10, mass: 0.30, definition: 0.72, head: 1.14, shoulders: 0.70, hips: 0.68,
        armLength: 0.92, legLength: 0.96, handSize: 0.72, muzzle: 0.38, ears: 1.25, tail: 1.05, claws: 0.24,
      },
      motion: { ...CAT_MOTION, cadence: 2.05, tension: 0.45 },
      surface: makeFur(0, { base: '#d9a998', under: '#ebc8ba', accent: '#8c6158' }, 0.52, {}, 'skin'),
    },
    features: { furShells: 0 },
    physiology: {
      weightKg: 4.2, heightMeters: 0.44, restingBpm: 148, maxBpm: 230,
      breathRateRest: 24, breathRatePeak: 54, bodyTempC: 39.0, isRuminant: false,
      skinBloodFlush: 0.74, coatSummary: 'Bare peach skin · live blood flush', eyeColor: '#3cb3c9',
    },
  },

  // ═══════════════════════════════════════════════ FARM ANIMALS (5) ═══════════════════════════════════════════════
  {
    id: 'farm-horse',
    name: 'Quarter Horse',
    category: 'farm',
    breedNote: '520 kg equine athlete · 36–210 BPM heart, arched mane crest, hooves & flowing tail plume',
    words: /\b(horse|stallion|mare|mustang|equine|pony|colt|bronco)\b/i,
    entry: {
      id: 'farm-horse',
      name: 'Quarter Horse',
      understood: 'A Quarter Horse: powerful arched neck with flowing mane, slender hooved sprint legs, deep muscular hindquarters and 36–210 BPM equine heart.',
      words: /\b(horse|stallion|mare|mustang|equine)\b/i,
      visionPhrases: ['a brown horse standing'],
      tune: {
        ...QUAD_BASE,
        digitigrade: 0.85, hunch: 0.04, mass: 0.62, definition: 0.68, head: 1.05, shoulders: 0.88, hips: 0.96,
        armLength: 1.32, legLength: 1.34, handSize: 0.56, muzzle: 1.05, ears: 0.62, tail: 1.08, claws: 0,
      },
      motion: { ...DOG_MOTION, stride: 1.12, cadence: 2.0, bounce: 0.030, sway: 0.015, tension: 0.35, signature: 'rear' },
      surface: makeFur(0.024, { base: '#6e3a20', under: '#8c5232', accent: '#1a120e' }, 0.56, {
        crown: 0.55, ruff: 1.0, back: 0.22, chest: 0.20, thigh: 0.20, tail: 1.0,
      }),
    },
    features: { hooves: true, horseMane: true, neckReach: 1.35, furShells: 8 },
    physiology: {
      weightKg: 520, heightMeters: 1.98, restingBpm: 36, maxBpm: 210,
      breathRateRest: 12, breathRatePeak: 75, bodyTempC: 37.8, isRuminant: false,
      skinBloodFlush: 0.24, coatSummary: 'Glossy bay coat · dark mane & tail', eyeColor: '#2c190e',
    },
  },
  {
    id: 'farm-cow',
    name: 'Dairy / Beef Cow',
    category: 'farm',
    breedNote: '680 kg ruminant · barrel rumen organ, curved horns, dewlap, udder & cloven hooves',
    words: /\b(cow|cattle|bull|ox|heifer|bovine|steer|calf)\b/i,
    entry: {
      id: 'farm-cow',
      name: 'Dairy / Beef Cow',
      understood: 'A heavy farm cow: broad ruminant barrel torso, curved horns, ventral dewlap and udder, stout hooved legs and tufted swishing tail.',
      words: /\b(cow|cattle|bull|bovine|ox)\b/i,
      visionPhrases: ['a farm cow'],
      tune: {
        ...QUAD_BASE,
        digitigrade: 0.65, hunch: 0.14, mass: 0.88, definition: 0.28, head: 1.12, shoulders: 1.06, hips: 1.08,
        armLength: 1.04, legLength: 1.04, handSize: 0.62, muzzle: 0.82, ears: 0.45, tail: 0.96, claws: 0,
      },
      motion: { ...FARM_MOTION, cadence: 1.32, stride: 0.72, sway: 0.032 },
      surface: makeFur(0.018, { base: '#ebe6dc', under: '#d6cdc0', accent: '#1f1c1a' }, 0.74, {
        crown: 0.32, ruff: 0.35, back: 0.32, chest: 0.30, thigh: 0.28, tail: 0.82,
      }, 'hide'),
    },
    features: { hooves: true, horns: 'bull', cowUdder: true, dewlap: true, barrelBody: true, furShells: 5 },
    physiology: {
      weightKg: 680, heightMeters: 1.68, restingBpm: 56, maxBpm: 115,
      breathRateRest: 24, breathRatePeak: 56, bodyTempC: 38.6, isRuminant: true,
      skinBloodFlush: 0.24, coatSummary: 'Pied bovine hide · ruminant physiology', eyeColor: '#291a10',
    },
  },
  {
    id: 'farm-pig',
    name: 'Farm Pig',
    category: 'farm',
    breedNote: '165 kg swine · flat snout disc, floppy ears, curly tail, hooves & live pink blood perfusion',
    words: /\b(pig|hog|boar|sow|swine|piglet|porker)\b/i,
    entry: {
      id: 'farm-pig',
      name: 'Farm Pig',
      understood: 'A stout Farm Pig: rounded barrel body, flat circular rooting snout, drooping ears, short hooved legs, curly tail and warm pink vascular skin.',
      words: /\b(pig|hog|boar|swine)\b/i,
      visionPhrases: ['a pink farm pig'],
      tune: {
        ...QUAD_BASE,
        digitigrade: 0.55, hunch: 0.22, mass: 0.92, definition: 0.18, head: 1.24, shoulders: 1.08, hips: 1.12,
        armLength: 0.62, legLength: 0.64, handSize: 0.62, muzzle: 0.78, ears: 0.30, tail: 0.24, claws: 0,
      },
      motion: { ...FARM_MOTION, cadence: 1.75, stride: 0.62, bounce: 0.022, sway: 0.036 },
      surface: makeFur(0, { base: '#e4a6a0', under: '#f2c6c0', accent: '#9e6260' }, 0.58, {}, 'skin'),
    },
    features: { hooves: true, pigSnoutDisc: true, curlyTail: true, floppyEars: true, barrelBody: true, furShells: 0 },
    physiology: {
      weightKg: 165, heightMeters: 0.96, restingBpm: 74, maxBpm: 180,
      breathRateRest: 18, breathRatePeak: 62, bodyTempC: 39.0, isRuminant: false,
      skinBloodFlush: 0.80, coatSummary: 'Pink bristled skin · live blood flush', eyeColor: '#3b2820',
    },
  },
  {
    id: 'farm-sheep',
    name: 'Wool Sheep',
    category: 'farm',
    breedNote: '78 kg wool ruminant · dense plush fleece coat, dark legs/face, hooves & rumen organ',
    words: /\b(sheep|lamb|ewe|ram|flock|wool\s+animal)\b/i,
    entry: {
      id: 'farm-sheep',
      name: 'Wool Sheep',
      understood: 'A Wool Sheep: thick cloud-like fleece over a sturdy ruminant body, dark face and slender hooved legs.',
      words: /\b(sheep|lamb|ewe|ram)\b/i,
      visionPhrases: ['a woolly white sheep'],
      tune: {
        ...QUAD_BASE,
        digitigrade: 0.75, hunch: 0.12, mass: 0.74, definition: 0.12, head: 1.02, shoulders: 0.98, hips: 1.02,
        armLength: 0.92, legLength: 0.94, handSize: 0.52, muzzle: 0.68, ears: 0.35, tail: 0.30, claws: 0,
      },
      motion: { ...FARM_MOTION, cadence: 1.85, stride: 0.74, bounce: 0.028 },
      surface: makeFur(0.088, { base: '#eee9dc', under: '#d8d0be', accent: '#36322e' }, 0.94, {
        crown: 0.72, face: 0.12, muzzle: 0.05, ruff: 1.0, back: 1.0, chest: 1.0, belly: 0.95,
        arm: 0.78, forearm: 0.12, hand: 0.05, thigh: 0.88, shin: 0.12, foot: 0.05, tail: 0.88,
      }),
    },
    features: { hooves: true, woolFleece: true, floppyEars: true, barrelBody: true, furShells: 11 },
    physiology: {
      weightKg: 78, heightMeters: 0.96, restingBpm: 72, maxBpm: 160,
      breathRateRest: 20, breathRatePeak: 65, bodyTempC: 39.1, isRuminant: true,
      skinBloodFlush: 0.14, coatSummary: 'Dense curly wool fleece', eyeColor: '#9c7c32',
    },
  },
  {
    id: 'farm-goat',
    name: 'Alpine Goat',
    category: 'farm',
    breedNote: '68 kg agile ruminant · swept-back horns, chin goatee, cloven hooves & nimble climb',
    words: /\b(goat|billy\s+goat|nanny\s+goat|ibex|kid\s+goat)\b/i,
    entry: {
      id: 'farm-goat',
      name: 'Alpine Goat',
      understood: 'An Alpine Goat: lean agile ruminant with swept-back horns, chin goatee beard, cloven hooves and lively upturned tail.',
      words: /\b(goat|ibex)\b/i,
      visionPhrases: ['a farm goat with horns'],
      tune: {
        ...QUAD_BASE,
        digitigrade: 0.85, hunch: 0.06, mass: 0.44, definition: 0.50, head: 1.02, shoulders: 0.78, hips: 0.82,
        armLength: 1.04, legLength: 1.08, handSize: 0.54, muzzle: 0.74, ears: 0.72, tail: 0.28, claws: 0,
      },
      motion: { ...DOG_MOTION, stride: 0.88, cadence: 2.15, bounce: 0.036, tension: 0.42, signature: 'rear' },
      surface: makeFur(0.044, { base: '#9e846a', under: '#e0d6c6', accent: '#29221c' }, 0.82, {
        crown: 0.42, face: 0.20, muzzle: 0.12, ruff: 0.82, back: 0.72, chest: 0.65, belly: 0.55,
        arm: 0.48, forearm: 0.24, thigh: 0.62, shin: 0.22, tail: 0.65,
      }),
    },
    features: { hooves: true, horns: 'goat', goatee: true, neckReach: 1.18, furShells: 8 },
    physiology: {
      weightKg: 68, heightMeters: 1.02, restingBpm: 76, maxBpm: 165,
      breathRateRest: 18, breathRatePeak: 58, bodyTempC: 39.1, isRuminant: true,
      skinBloodFlush: 0.18, coatSummary: 'Two-tone alpine coat + goatee', eyeColor: '#bfa138',
    },
  },
];

export const ANIMAL_BY_ID: Record<string, AnimalBaseSpec> = Object.fromEntries(
  ANIMAL_BASE_LIBRARY.map((a) => [a.id, a]),
);

/** Match any prompt string to a Domestic / Farm Animal base model (checks specific breeds before broad "dog"/"cat"). */
export function matchAnimalFromPrompt(prompt: string): AnimalBaseSpec | null {
  const cleaned = prompt
    .replace(/\bwolf\s*cut\b/gi, 'layered shag')
    .replace(/\bcat[- ]?eye\b/gi, 'winged')
    .replace(/\bpony\s*tail\b/gi, 'tied hair')
    .replace(/\bcat[- ]?(woman|man)\b/gi, 'feline hybrid')
    .replace(/\bdog[- ]?(man|woman)\b/gi, 'canine hybrid')
    .replace(/\bhot\s*dog\b/gi, 'snack')
    .replace(/\bgoat[- ]?ee\b/gi, 'chin beard');

  // If the prompt clearly describes a biped/human hybrid ("cat-woman", "horse man", "minotaur"), let Argilla hybrid handle it!
  if (/\b(hybrid|were-?wolf|half[- ]|-(man|woman)|minotaur|centaur)\b/i.test(prompt)) return null;

  // Specific multi-word breeds first so "golden retriever dog" hits Retriever, not generic Shepherd
  const ordered = [
    ...ANIMAL_BASE_LIBRARY.filter((a) => a.id !== 'dog-shepherd' && a.id !== 'cat-shorthair'),
    ANIMAL_BY_ID['dog-shepherd'],
    ANIMAL_BY_ID['cat-shorthair'],
  ];
  for (const spec of ordered) {
    if (spec && spec.words.test(cleaned)) return spec;
  }
  return null;
}

export function createInitialAnimalPhysiology(spec: AnimalBaseSpec): AnimalPhysiologyLiveState {
  return {
    heartRateBpm: spec.physiology.restingBpm,
    systolicPulsePhase: 0,
    heartBeatSpike: 0,
    breathRateBpm: spec.physiology.breathRateRest,
    breathPhase: 0,
    lungInflation: 0.5,
    coreTempC: spec.physiology.bodyTempC,
    exertion: 0,
    bloodPerfusion: 0.10,
  };
}

/**
 * Step live veterinary physiology for any animal base model (drives internal 3D beating heart,
 * breathing lungs/rumen, muscle tension & subcutaneous blood perfusion flush).
 */
export function stepAnimalPhysiology(
  prev: AnimalPhysiologyLiveState,
  spec: AnimalBaseSpec,
  dt: number,
  motion: 'still' | 'walk' | 'run' | 'jump',
  arousal = 0.2,
): AnimalPhysiologyLiveState {
  const safeDt = Math.max(0.001, Math.min(0.1, dt));
  const p = spec.physiology;
  const targetEx = clamp(
    (motion === 'run' ? 0.85 : motion === 'jump' ? 0.72 : motion === 'walk' ? 0.30 : 0.04) + arousal * 0.22,
    0,
    1,
  );
  const exertion = prev.exertion + (targetEx - prev.exertion) * Math.min(1, safeDt * 1.4);

  const hrTarget = p.restingBpm + (p.maxBpm - p.restingBpm) * exertion;
  const heartRateBpm = prev.heartRateBpm + (hrTarget - prev.heartRateBpm) * Math.min(1, safeDt * 1.9);
  const systolicPulsePhase = (prev.systolicPulsePhase + safeDt * (heartRateBpm / 60) * Math.PI * 2) % (Math.PI * 2);
  const sWave = Math.sin(systolicPulsePhase);
  const dWave = Math.sin(systolicPulsePhase * 2 - 0.8);
  const heartBeatSpike = clamp(Math.pow(Math.max(0, sWave), 3) * 0.85 + Math.pow(Math.max(0, dWave), 4) * 0.22, 0, 1);

  const breathTarget = p.breathRateRest + (p.breathRatePeak - p.breathRateRest) * exertion;
  const breathRateBpm = prev.breathRateBpm + (breathTarget - prev.breathRateBpm) * Math.min(1, safeDt * 1.2);
  const breathPhase = (prev.breathPhase + safeDt * (breathRateBpm / 60) * Math.PI * 2) % (Math.PI * 2);
  const lungInflation = 0.5 - 0.5 * Math.cos(breathPhase);

  const coreTempC = prev.coreTempC + ((p.bodyTempC + exertion * 1.1) - prev.coreTempC) * Math.min(1, safeDt * 0.4);
  const bloodPerfusion = clamp(0.10 + exertion * 0.82 + arousal * 0.16, 0, 1);

  return {
    heartRateBpm,
    systolicPulsePhase,
    heartBeatSpike,
    breathRateBpm,
    breathPhase,
    lungInflation,
    coreTempC,
    exertion,
    bloodPerfusion,
  };
}
