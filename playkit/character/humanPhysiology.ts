/**
 * humanPhysiology.ts — Real Human Body Composition, Somatotype Science & Inherent Cardiovascular/Respiratory Physics.
 *
 * Zero-DOM, deterministic, and shared across Character Rigger, Avatar Lab, Apex, Era Clash, and Fabula:
 *   • Computes real biological metrics (height cm, weight kg, BMI, sex/age-calibrated body fat %,
 *     lean muscle kg, waist-to-hip ratio WHR, somatotype, Mifflin-St Jeor BMR, Tanaka max HR,
 *     resting HR, lung tidal/vital capacity) from body sliders + sculpts + anatomical shape controls.
 *   • Couples body composition inherently to viscoelastic soft-tissue physics (breast, glute, belly,
 *     and thigh natural frequency & damping ratios responding to adipose vs muscle mass & age).
 *   • Integrates live cardiovascular, respiratory, and thermoregulatory state every frame (BPM,
 *     cardiac output L/min, systolic pulse phase, breath rate & tidal phase, core temp, sweat,
 *     capillary blood perfusion, venous engorgement, and muscle fatigue) driving both the 3D beating
 *     internal organs (`internalAnatomy.ts`) and full-body living skin shader (`skinMaterial.ts`).
 */

export type CupSizeId = 'AA' | 'A' | 'B' | 'C' | 'D' | 'DD' | 'E' | 'F' | 'G';

export interface CupSizeSpec {
  id: CupSizeId;
  label: string;
  /** Approximate single-breast biological mass in grams (scales viscoelastic inertia & frequency). */
  massGrams: number;
  /** Default anterior volume offset (-1..+1). */
  bustSize: number;
  /** Subtle natural gravity settle for larger volumes (-1..+1). */
  gravityShapeDelta: number;
  /** Natural lower-pole fullness delta (-1..+1). */
  lowerFullnessDelta: number;
}

export const CUP_SIZES: CupSizeSpec[] = [
  { id: 'AA', label: 'AA', massGrams: 110, bustSize: -0.68, gravityShapeDelta: 0.24, lowerFullnessDelta: -0.25 },
  { id: 'A', label: 'A', massGrams: 185, bustSize: -0.40, gravityShapeDelta: 0.16, lowerFullnessDelta: -0.12 },
  { id: 'B', label: 'B', massGrams: 290, bustSize: -0.10, gravityShapeDelta: 0.06, lowerFullnessDelta: 0.0 },
  { id: 'C', label: 'C', massGrams: 430, bustSize: 0.18, gravityShapeDelta: -0.04, lowerFullnessDelta: 0.12 },
  { id: 'D', label: 'D', massGrams: 610, bustSize: 0.44, gravityShapeDelta: -0.16, lowerFullnessDelta: 0.24 },
  { id: 'DD', label: 'DD', massGrams: 820, bustSize: 0.66, gravityShapeDelta: -0.28, lowerFullnessDelta: 0.36 },
  { id: 'E', label: 'E', massGrams: 980, bustSize: 0.80, gravityShapeDelta: -0.36, lowerFullnessDelta: 0.46 },
  { id: 'F', label: 'F', massGrams: 1180, bustSize: 0.92, gravityShapeDelta: -0.46, lowerFullnessDelta: 0.56 },
  { id: 'G', label: 'G', massGrams: 1420, bustSize: 1.00, gravityShapeDelta: -0.56, lowerFullnessDelta: 0.68 },
];

export const CUP_SIZE_BY_ID: Record<CupSizeId, CupSizeSpec> = Object.fromEntries(
  CUP_SIZES.map((c) => [c.id, c]),
) as Record<CupSizeId, CupSizeSpec>;

export type BraTypeId = 'none' | 'bralette' | 'everyday' | 'pushup' | 'sports' | 'minimizer';

export interface BraTypeSpec {
  id: BraTypeId;
  label: string;
  summary: string;
  /** Morph adjustments applied over bare breast geometry when wearing this bra type. */
  sizeDelta: number;
  shapeLiftDelta: number;
  spacingDelta: number;
  /** 0..1 how strongly outer shirts/sweaters bridge smoothly over cleavage instead of dipping into sternum. */
  clothBridge: number;
  /** Viscoelastic physics multipliers (sports bra locks ~82% bounce; braless = 100% unconstrained). */
  amplitudeMult: number;
  freqMult: number;
  dampingMult: number;
  bounceReductionPct: number;
}

export const BRA_TYPES: BraTypeSpec[] = [
  {
    id: 'none',
    label: 'Braless / Natural',
    summary: 'Zero confinement · natural gravity slope, wider set & full unconstrained 3D motion',
    sizeDelta: 0,
    shapeLiftDelta: -0.24,
    spacingDelta: 0.18,
    clothBridge: 0.12,
    amplitudeMult: 1.0,
    freqMult: 0.88,
    dampingMult: 0.84,
    bounceReductionPct: 0,
  },
  {
    id: 'bralette',
    label: 'Soft Bralette',
    summary: 'Light wireless fabric cradle · subtle rounding with natural gentle bounce',
    sizeDelta: 0,
    shapeLiftDelta: 0.10,
    spacingDelta: 0.04,
    clothBridge: 0.35,
    amplitudeMult: 0.76,
    freqMult: 1.08,
    dampingMult: 1.05,
    bounceReductionPct: 24,
  },
  {
    id: 'everyday',
    label: 'Everyday Underwire',
    summary: 'Classic T-shirt bra · rounded lift, smooth outer garment drape & 48% bounce control',
    sizeDelta: 0.06,
    shapeLiftDelta: 0.38,
    spacingDelta: -0.14,
    clothBridge: 0.52,
    amplitudeMult: 0.52,
    freqMult: 1.28,
    dampingMult: 1.28,
    bounceReductionPct: 48,
  },
  {
    id: 'pushup',
    label: 'Push-Up / Plunge',
    summary: 'High upper-pole lift + close medial cleavage + firm padded projection',
    sizeDelta: 0.14,
    shapeLiftDelta: 0.64,
    spacingDelta: -0.38,
    clothBridge: 0.80,
    amplitudeMult: 0.42,
    freqMult: 1.38,
    dampingMult: 1.36,
    bounceReductionPct: 58,
  },
  {
    id: 'sports',
    label: 'High-Impact Sports',
    summary: 'Athletic compression flatten + firm chest-wall lock (82% sprint/jump bounce reduction)',
    sizeDelta: -0.24,
    shapeLiftDelta: 0.42,
    spacingDelta: 0.06,
    clothBridge: 0.92,
    amplitudeMult: 0.18,
    freqMult: 1.78,
    dampingMult: 1.68,
    bounceReductionPct: 82,
  },
  {
    id: 'minimizer',
    label: 'Full Minimizer',
    summary: 'Distributes fullness slightly wider/flatter for smooth tailored blazer & blouse fit',
    sizeDelta: -0.18,
    shapeLiftDelta: 0.18,
    spacingDelta: 0.28,
    clothBridge: 0.88,
    amplitudeMult: 0.34,
    freqMult: 1.48,
    dampingMult: 1.44,
    bounceReductionPct: 66,
  },
];

export const BRA_TYPE_BY_ID: Record<BraTypeId, BraTypeSpec> = Object.fromEntries(
  BRA_TYPES.map((b) => [b.id, b]),
) as Record<BraTypeId, BraTypeSpec>;

export interface AnatomicalShapeControls {
  // Female & Male Chest / Breast Morphology
  /** Mammary volume (-1 compact/flat .. 0 natural .. +1 voluminous full). */
  bustSize: number;
  /** Breast vertical contour (-1 natural settled/teardrop slope .. 0 classic .. +1 high round lifted). */
  bustShape: number;
  /** Breast spacing (-1 close-set .. 0 balanced .. +1 wide-set athletic). */
  bustSpacing: number;
  /** Breast pole distribution (-1 upper-full/perky .. 0 balanced .. +1 lower-pole heavy teardrop). */
  bustFullness: number;
  /** Outer garment cleavage bridging (0 natural dip into sternum .. 1 smooth bra-supported span). */
  cleavageBridge: number;
  /** Automatic baseline female chest & ribcage contour refinement (0 male .. 1 female; rounds MakeHuman cone tips). */
  femContour: number;
  // Glute & Waist-to-Hip Ratio Morphology
  /** Posterior gluteus maximus projection (-1 flat .. 0 natural .. +1 full shelf projection). */
  gluteProjection: number;
  /** Glute vertical contour (-1 lower heart/pear fullness .. 0 neutral .. +1 high athletic lift). */
  gluteLift: number;
  /** Lateral iliac/trochanteric hip flare & hourglass curve (-1 straight .. +1 wide flared). */
  hipFlare: number;
  // Male & Universal Musculature / Adipose / Somatotype Morphology
  /** Pectoral plate & upper chest thickness (-1 slight .. +1 heavy sculpted pecs). */
  pecMass: number;
  /** Chest flesh softness (-1 rock-hard athletic muscle .. 0 natural .. +1 soft adipose chest). */
  chestSoftness: number;
  /** Deltoid cap & upper trapezius yoke (-1 narrow sloped .. +1 broad capped athletic). */
  deltoidCap: number;
  /** Abdominal visceral + subcutaneous fat (-1 lean washboard .. +1 soft full belly). */
  visceralFat: number;
  /** Ectomorph stringy/wiry limb taper (-1) vs thick dense limb girth (+1). */
  limbBuild: number;
}

export const DEFAULT_ANATOMICAL_SHAPES: AnatomicalShapeControls = {
  bustSize: 0,
  bustShape: 0,
  bustSpacing: 0,
  bustFullness: 0,
  cleavageBridge: 0.45,
  femContour: 0,
  gluteProjection: 0,
  gluteLift: 0,
  hipFlare: 0,
  pecMass: 0,
  chestSoftness: 0,
  deltoidCap: 0,
  visceralFat: 0,
  limbBuild: 0,
};

/**
 * Combine base anatomical shape controls with definable Cup Size & Bra Type for feminine builds
 * (leaving male pectoral builds cleanly governed by `pecMass`, `chestSoftness`, `muscle` & `mass`).
 */
export function resolveEffectiveAnatomicalShapes(
  base: Partial<AnatomicalShapeControls>,
  sex: number,
  cupSize?: CupSizeId,
  braType?: BraTypeId,
): AnatomicalShapeControls {
  const out: AnatomicalShapeControls = { ...DEFAULT_ANATOMICAL_SHAPES, ...base };
  const femWeight = clamp(1 - sex * 1.45, 0, 1);
  if (femWeight <= 0.05) {
    out.cleavageBridge = 0;
    out.femContour = 0;
    return out;
  }
  out.femContour = femWeight;
  const bra = braType ? BRA_TYPE_BY_ID[braType] : BRA_TYPE_BY_ID.everyday;
  const cup = cupSize ? CUP_SIZE_BY_ID[cupSize] : null;
  if (cup) {
    // Combine base manual offset gently with cup/bra biomechanics
    out.bustSize = clamp(out.bustSize + bra.sizeDelta * femWeight, -1, 1.25);
    out.bustShape = clamp(out.bustShape + (cup.gravityShapeDelta * 0.35 + bra.shapeLiftDelta) * femWeight, -1, 1.15);
    out.bustSpacing = clamp(out.bustSpacing + bra.spacingDelta * femWeight, -1, 1);
    out.bustFullness = clamp(out.bustFullness + (cup.lowerFullnessDelta * (1 - bra.bounceReductionPct / 130)) * femWeight, -1, 1);
  } else {
    out.bustSize = clamp(out.bustSize + bra.sizeDelta * femWeight, -1, 1.25);
    out.bustShape = clamp(out.bustShape + bra.shapeLiftDelta * femWeight, -1, 1.15);
    out.bustSpacing = clamp(out.bustSpacing + bra.spacingDelta * femWeight, -1, 1);
  }
  out.cleavageBridge = bra.clothBridge * femWeight;
  return out;
}

export interface AnatomicalBodyProfile {
  id: string;
  label: string;
  group: 'Female' | 'Male';
  summary: string;
  sliders: Record<string, number>;
  sculpt: Record<string, number>;
  anatomy: Partial<AnatomicalShapeControls>;
}

/** 12 biologically grounded real-world Female & Male body type profiles (diverse shapes, ages, sizes, fat & muscle). */
export const ANATOMICAL_BODY_PROFILES: AnatomicalBodyProfile[] = [
  // ── Female Body Diversity (breast shapes, glute shapes, WHR, heights, ages, fat/muscle) ──
  {
    id: 'fem-hourglass',
    label: 'Classic Hourglass',
    group: 'Female',
    summary: 'Balanced 0.68 WHR · full teardrop bust, rounded lifted glutes & sculpted waist',
    sliders: { sex: 0.04, age: 27, height: 0.48, mass: 0.46, muscle: 0.46, proportions: 0.54 },
    sculpt: { shoulders: -0.05, chest: 0.24, waist: -0.34, hips: 0.36, glutes: 0.44, thighs: 0.18, belly: -0.18 },
    anatomy: { bustSize: 0.48, bustShape: 0.15, bustSpacing: -0.10, gluteProjection: 0.52, gluteLift: 0.30, hipFlare: 0.48, visceralFat: -0.15 },
  },
  {
    id: 'fem-pear',
    label: 'Full Pear / Wide Hips',
    group: 'Female',
    summary: 'Lower-body dominant 0.67 WHR · modest bust, wide iliac hips, deep heart-shaped glutes',
    sliders: { sex: 0.03, age: 29, height: 0.40, mass: 0.54, muscle: 0.40, proportions: 0.52 },
    sculpt: { shoulders: -0.24, chest: -0.12, waist: -0.22, hips: 0.62, glutes: 0.66, thighs: 0.48, upperArms: -0.08 },
    anatomy: { bustSize: -0.18, bustShape: -0.05, gluteProjection: 0.72, gluteLift: -0.22, hipFlare: 0.78, limbBuild: 0.10 },
  },
  {
    id: 'fem-athletic',
    label: 'Athletic Sprinter',
    group: 'Female',
    summary: 'High-power mesomorph · compact high bust, sculpted lifted glutes, strong delts & quads',
    sliders: { sex: 0.08, age: 25, height: 0.60, mass: 0.40, muscle: 0.78, proportions: 0.56 },
    sculpt: { shoulders: 0.22, chest: 0.06, waist: -0.20, hips: 0.08, glutes: 0.36, upperArms: 0.24, thighs: 0.34, calves: 0.32, belly: -0.35 },
    anatomy: { bustSize: -0.26, bustShape: 0.55, bustSpacing: 0.22, gluteProjection: 0.42, gluteLift: 0.68, deltoidCap: 0.48, visceralFat: -0.45, limbBuild: 0.18 },
  },
  {
    id: 'fem-voluptuous',
    label: 'Voluptuous Full-Figured',
    group: 'Female',
    summary: 'Plus-size curvy endomorph · generous full bust, deep plush glutes & natural soft belly',
    sliders: { sex: 0.03, age: 33, height: 0.53, mass: 0.78, muscle: 0.34, proportions: 0.50 },
    sculpt: { shoulders: 0.05, chest: 0.55, waist: 0.18, hips: 0.68, glutes: 0.74, belly: 0.34, thighs: 0.56, upperArms: 0.34 },
    anatomy: { bustSize: 0.88, bustShape: -0.24, bustSpacing: -0.20, gluteProjection: 0.80, gluteLift: -0.15, hipFlare: 0.72, visceralFat: 0.45, limbBuild: 0.36 },
  },
  {
    id: 'fem-petite-wiry',
    label: 'Petite Stringy / Wiry',
    group: 'Female',
    summary: '154 cm ectomorph · slender limbs, delicate ribcage, narrow hips & low body fat',
    sliders: { sex: 0.06, age: 23, height: 0.42, mass: 0.18, muscle: 0.38, proportions: 0.54 },
    sculpt: { shoulders: -0.22, chest: -0.26, waist: -0.30, hips: -0.22, glutes: -0.14, upperArms: -0.32, thighs: -0.30, calves: -0.24 },
    anatomy: { bustSize: -0.42, bustShape: 0.20, gluteProjection: -0.12, hipFlare: -0.18, visceralFat: -0.38, limbBuild: -0.65 },
  },
  {
    id: 'fem-mature-natural',
    label: 'Mature Natural (58y)',
    group: 'Female',
    summary: '58y realistic physiology · natural gravity-settled bust/tissue, softer waist & gentle poise',
    sliders: { sex: 0.06, age: 58, height: 0.51, mass: 0.58, muscle: 0.30, proportions: 0.50 },
    sculpt: { chest: 0.20, waist: 0.28, hips: 0.26, glutes: 0.18, belly: 0.36, upperArms: 0.14 },
    anatomy: { bustSize: 0.36, bustShape: -0.68, gluteProjection: 0.18, gluteLift: -0.52, hipFlare: 0.24, visceralFat: 0.42, limbBuild: -0.05 },
  },

  // ── Male Body Diversity (stringy/wiry, tall, short, athletic, hypertrophy, heavy fat, senior) ──
  {
    id: 'male-wiry',
    label: 'Tall Stringy Ectomorph',
    group: 'Male',
    summary: '189 cm lean wiry runner · long narrow frame, low body fat, crisp tendons & veins',
    sliders: { sex: 0.94, age: 26, height: 0.64, mass: 0.20, muscle: 0.46, proportions: 0.55 },
    sculpt: { shoulders: -0.12, chest: -0.20, waist: -0.32, hips: -0.28, upperArms: -0.36, thighs: -0.32, calves: -0.22, belly: -0.38 },
    anatomy: { pecMass: -0.18, deltoidCap: -0.12, visceralFat: -0.52, limbBuild: -0.72 },
  },
  {
    id: 'male-athletic',
    label: 'Athletic Mesomorph',
    group: 'Male',
    summary: '181 cm V-taper · sculpted pectorals, capped delts, tight core & 56 BPM athlete heart',
    sliders: { sex: 0.96, age: 29, height: 0.56, mass: 0.48, muscle: 0.80, proportions: 0.56 },
    sculpt: { shoulders: 0.36, vShape: 0.48, chest: 0.30, waist: -0.24, hips: -0.12, upperArms: 0.34, thighs: 0.28, calves: 0.24, belly: -0.35 },
    anatomy: { pecMass: 0.52, deltoidCap: 0.56, gluteProjection: 0.26, gluteLift: 0.35, visceralFat: -0.45, limbBuild: 0.26 },
  },
  {
    id: 'male-bodybuilder',
    label: 'Hypertrophy Power-Build',
    group: 'Male',
    summary: 'Massive muscle hypertrophy · thick pec shelf, huge delts/arms/quads & high vascularity',
    sliders: { sex: 0.98, age: 32, height: 0.58, mass: 0.70, muscle: 0.96, proportions: 0.58 },
    sculpt: { shoulders: 0.66, vShape: 0.62, chest: 0.62, neckWidth: 0.42, waist: -0.12, upperArms: 0.68, thighs: 0.56, calves: 0.48, glutes: 0.36, belly: -0.30 },
    anatomy: { pecMass: 0.92, deltoidCap: 0.90, gluteProjection: 0.40, gluteLift: 0.42, visceralFat: -0.35, limbBuild: 0.74 },
  },
  {
    id: 'male-short-stocky',
    label: 'Short Stocky Strongman',
    group: 'Male',
    summary: '165 cm compact power build · barrel chest, wide shoulders, thick limbs & heavy mass',
    sliders: { sex: 0.95, age: 38, height: 0.39, mass: 0.72, muscle: 0.72, proportions: 0.50 },
    sculpt: { shoulders: 0.48, chest: 0.46, neckWidth: 0.38, waist: 0.28, hips: 0.22, belly: 0.24, upperArms: 0.44, thighs: 0.42, calves: 0.38 },
    anatomy: { pecMass: 0.56, deltoidCap: 0.52, visceralFat: 0.34, limbBuild: 0.62 },
  },
  {
    id: 'male-heavy-endo',
    label: 'Heavy Endomorph (Soft Full)',
    group: 'Male',
    summary: 'Full-bodied adipose build · broad soft waist, visceral belly & realistic soft-tissue weight',
    sliders: { sex: 0.92, age: 44, height: 0.53, mass: 0.88, muscle: 0.32, proportions: 0.48 },
    sculpt: { shoulders: 0.18, chest: 0.42, neckWidth: 0.32, waist: 0.68, hips: 0.46, belly: 0.78, glutes: 0.36, thighs: 0.46, upperArms: 0.34 },
    anatomy: { pecMass: 0.20, bustSize: 0.22, bustShape: -0.60, visceralFat: 0.90, hipFlare: 0.26, limbBuild: 0.48 },
  },
  {
    id: 'male-senior',
    label: 'Senior Elder (72y)',
    group: 'Male',
    summary: '72y aging physiology · sarcopenic lean limbs, settled core, 158 BPM ceiling & soft tissue',
    sliders: { sex: 0.92, age: 72, height: 0.48, mass: 0.46, muscle: 0.24, proportions: 0.48 },
    sculpt: { shoulders: -0.14, waist: 0.24, belly: 0.30, upperArms: -0.24, thighs: -0.22, calves: -0.24, neckWidth: -0.10 },
    anatomy: { pecMass: -0.24, deltoidCap: -0.28, visceralFat: 0.32, limbBuild: -0.44 },
  },
];

export interface SoftTissueBiomechanics {
  chestMode: 'female_breast' | 'male_pectoral' | 'mixed';
  cupSize?: CupSizeId;
  braType?: BraTypeId;
  breastMassGrams: number;
  breastBounceReductionPct: number;
  breastFreqHz: number;
  breastDamping: number;
  breastAmplitudeScale: number;
  gluteFreqHz: number;
  gluteDamping: number;
  gluteAmplitudeScale: number;
  thighFreqHz: number;
  thighDamping: number;
  thighAmplitudeScale: number;
  calfFreqHz: number;
  calfDamping: number;
  calfAmplitudeScale: number;
  bellyFreqHz: number;
  bellyDamping: number;
  bellyAmplitudeScale: number;
  armFreqHz: number;
  armDamping: number;
  armAmplitudeScale: number;
}

export interface HumanBodyComposition {
  sex: number; // 0 female .. 1 male
  age: number;
  heightCm: number;
  weightKg: number;
  bmi: number;
  bodyFatPct: number;
  leanMuscleKg: number;
  waistToHipRatio: number;
  somatotype: string;
  bmrKcal: number;
  restingHeartRateBpm: number;
  maxHeartRateBpm: number;
  vitalLungCapacityL: number;
  vascularityBaseline: number;
  softTissue: SoftTissueBiomechanics;
}

export interface HumanPhysiologyLiveState {
  heartRateBpm: number;
  cardiacOutputLpm: number;
  systolicPulsePhase: number; // radians 0..2π
  /** 0..1 instantaneous ventricular contraction beat spike (drives 3D beating heart!) */
  heartBeatSpike: number;
  breathRateBpm: number; // breaths per minute
  breathPhase: number; // radians 0..2π
  /** 0..1 lung inflation factor (drives 3D lungs & diaphragm!) */
  lungInflation: number;
  coreTempC: number;
  exertion: number; // 0..1
  bloodPerfusion: number; // 0..1
  sweatRate: number; // 0..1
  venousEngorgement: number; // 0..1
  fatigue: number; // 0..1
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;

/**
 * Derive real anthropometric & physiological composition from body sliders, MakeHuman sculpts,
 * and Plajah anatomical shape controls (`bustSize`, `gluteProjection`, `hipFlare`, `visceralFat`, etc.).
 */
export function computeHumanBodyComposition(
  sliders: Record<string, number>,
  sculpt: Record<string, number> = {},
  anat: Partial<AnatomicalShapeControls> = {},
  support?: { cupSize?: CupSizeId; braType?: BraTypeId },
): HumanBodyComposition {
  const sex = clamp(sliders.sex ?? 0.5, 0, 1);
  const age = clamp(sliders.age ?? 28, 16, 90);
  const hSlider = clamp(sliders.height ?? 0.5, 0, 1);
  const mSlider = clamp(sliders.mass ?? 0.5, 0, 1);
  const musSlider = clamp(sliders.muscle ?? 0.5, 0, 1);

  const a = { ...DEFAULT_ANATOMICAL_SHAPES, ...anat };

  // Exact MakeHuman body.glb stature curve (measured across sex, ancestry blendA/B/C, age, and height morphs)
  const bA = clamp(sliders.blendA ?? 0.33, 0, 1);
  const bB = clamp(sliders.blendB ?? 0.33, 0, 1);
  const bC = clamp(sliders.blendC ?? 0.34, 0, 1);
  const bSum = Math.max(0.01, bA + bB + bC);
  const blendBase = (bA * 172.08 + bB * 144.68 + bC * 162.11) / bSum;
  const ageDelta = age < 28 ? (age - 28) * 1.885 : (age - 28) * -0.039;
  const baseH50 = blendBase + sex * 13.9 + ageDelta;
  const heightCm = r1(clamp(
    hSlider <= 0.5
      ? baseH50 - (0.5 - hSlider) * 71.6
      : baseH50 + (hSlider - 0.5) * 142.1,
    122.0,
    245.0,
  ));
  const hM = heightCm / 100;

  // Biological BMI span (16.5 ectomorph stringy -> 38.5 heavy endomorph/powerlifter)
  const rawBmi = 16.5 + mSlider * 19.5 + musSlider * 2.8 + a.visceralFat * 2.2 + a.limbBuild * 1.4;
  const bmi = r1(clamp(rawBmi, 15.8, 42.0));
  const weightKg = r1(bmi * hM * hM);

  // Sex- and age-calibrated body fat % (essential fat: female ~12%, male ~4.5%)
  const essentialFat = 12.0 * (1 - sex) + 4.5 * sex;
  const ageFatDrift = Math.max(0, age - 25) * 0.14;
  const rawFat = essentialFat + mSlider * 25.0 - musSlider * 10.5 + a.visceralFat * 6.5 + (sculpt.belly ?? 0) * 3.5 + ageFatDrift;
  const bodyFatPct = r1(clamp(rawFat, essentialFat + 1.5, 48.0));
  const leanMuscleKg = r1(weightKg * (1 - bodyFatPct / 100) * (0.42 + musSlider * 0.14 - Math.max(0, age - 50) * 0.002));

  // Waist-to-Hip Ratio (WHR): realistic female 0.64..0.88, male 0.78..1.04
  const baseWhr = 0.72 * (1 - sex) + 0.87 * sex;
  const whr = r2(clamp(
    baseWhr + (sculpt.waist ?? 0) * 0.08 + a.visceralFat * 0.07 - (sculpt.hips ?? 0) * 0.07 - a.hipFlare * 0.06 - a.gluteProjection * 0.025,
    0.61,
    1.08,
  ));

  // Somatotype classification
  const somatotype =
    mSlider < 0.30 && a.limbBuild <= -0.25 ? 'Ectomorph (Stringy / Lean)'
      : musSlider >= 0.72 && bodyFatPct < 22 ? 'Mesomorph (Athletic / Muscular)'
        : mSlider >= 0.68 && bodyFatPct >= 26 ? 'Endomorph (Soft / Full)'
          : musSlider >= 0.62 && mSlider >= 0.58 ? 'Meso-Endomorph (Power Build)'
            : mSlider < 0.38 ? 'Ecto-Mesomorph (Slender Toned)'
              : 'Balanced Natural';

  // Mifflin-St Jeor Basal Metabolic Rate (kcal/day)
  const sexOffset = sex * 166 - 161; // -161 female .. +5 male
  const bmrKcal = Math.round(clamp(10 * weightKg + 6.25 * heightCm - 5 * age + sexOffset + musSlider * 140, 1050, 3400));

  // Cardiovascular capacity (Tanaka max HR = 208 - 0.7 * age; athletic conditioning lowers resting HR)
  const maxHeartRateBpm = Math.round(clamp(208 - 0.7 * age, 140, 200));
  const fitnessScore = clamp(musSlider * 0.75 - Math.max(0, bodyFatPct - 24) * 0.025 - Math.max(0, age - 45) * 0.004, 0, 1);
  const restingHeartRateBpm = Math.round(clamp(78 - fitnessScore * 24 + (bodyFatPct > 32 ? 6 : 0), 50, 92));

  // Spirometry vital lung capacity (liters, scales with height, sex, and declines gently with age)
  const vitalLungCapacityL = r2(clamp((0.052 * heightCm - 0.022 * age - (3.6 - sex * 1.1)), 2.6, 6.8));

  // Natural baseline subcutaneous vascularity (higher when lean + muscular + lower body fat)
  const vascularityBaseline = r2(clamp((22 - bodyFatPct) / 16 * 0.55 + musSlider * 0.35 + Math.max(0, -a.limbBuild) * 0.15, 0.04, 0.85));

  // Viscoelastic soft-tissue physics coupled directly to mass, breast cup & bra type, male pec firmness, glutes, thighs, calves, muscle tone & age
  const ageSoft = clamp((age - 22) / 55, 0, 1);
  const femFactor = clamp(1 - sex * 1.25, 0, 1);
  const chestMode: SoftTissueBiomechanics['chestMode'] = sex < 0.38 ? 'female_breast' : sex > 0.62 ? 'male_pectoral' : 'mixed';
  const cupSpec = support?.cupSize ? CUP_SIZE_BY_ID[support.cupSize] : undefined;
  const braSpec = support?.braType ? BRA_TYPE_BY_ID[support.braType] : BRA_TYPE_BY_ID.everyday;

  // Breast / Chest mass & viscoelastic spring mechanics
  const rawCupMassG = cupSpec
    ? cupSpec.massGrams
    : Math.round(clamp(160 + (a.bustSize + 0.6) * 520 + mSlider * 280, 95, 1450));
  const maleChestMassG = Math.round(clamp(140 + a.pecMass * 160 + mSlider * 320 + a.chestSoftness * 260, 80, 750));
  const breastMassGrams = Math.round(rawCupMassG * femFactor + maleChestMassG * (1 - femFactor));

  const bustMassFactor = clamp((breastMassGrams / 420) * (1 + Math.max(0, a.chestSoftness) * 0.35), 0.22, 2.4);
  const braAmp = femFactor > 0.15 ? (1 - femFactor) + femFactor * braSpec.amplitudeMult : 1.0;
  const braFreq = femFactor > 0.15 ? (1 - femFactor) + femFactor * braSpec.freqMult : 1.0;
  const braDamp = femFactor > 0.15 ? (1 - femFactor) + femFactor * braSpec.dampingMult : 1.0;
  // Male muscular pecs are firm & snappy (high freq/damping, subtle micro-impact); soft male chests jiggle more freely
  const malePecFirmness = (1 - femFactor) * clamp(musSlider * 0.9 - a.chestSoftness * 0.55 - mSlider * 0.35, -0.35, 0.95);

  const breastFreqHz = r2(clamp((4.75 - Math.sqrt(bustMassFactor) * 1.15 - ageSoft * 0.58 + a.bustShape * 0.35 + musSlider * 0.30 + malePecFirmness * 1.9) * braFreq, 2.0, 8.5));
  const breastDamping = r2(clamp((0.22 + ageSoft * 0.06 + musSlider * 0.08 + Math.max(0, malePecFirmness) * 0.18 - a.chestSoftness * 0.06) * braDamp, 0.16, 0.72));
  const breastAmplitudeScale = r2(clamp(
    (0.32 + Math.pow(bustMassFactor, 0.72) * 0.78 + Math.max(0, -a.bustShape) * 0.18 + Math.max(0, a.chestSoftness) * 0.35 + ageSoft * 0.16 - Math.max(0, malePecFirmness) * 0.55) * braAmp,
    0.10,
    2.25,
  ));

  // Glutes / Buttocks shake & rebound
  const gluteMass = clamp(0.58 + a.gluteProjection * 0.52 + (sculpt.glutes ?? 0) * 0.35 + mSlider * 0.45 + (1 - sex) * 0.22, 0.28, 2.1);
  const gluteFreqHz = r2(clamp(5.1 - gluteMass * 0.82 + musSlider * 1.15 + a.gluteLift * 0.38 - ageSoft * 0.35, 2.7, 7.6));
  const gluteDamping = r2(clamp(0.25 + musSlider * 0.14 - mSlider * 0.06 + ageSoft * 0.04, 0.18, 0.56));
  const gluteAmplitudeScale = r2(clamp(0.45 + gluteMass * 0.58 - musSlider * 0.22 + ageSoft * 0.14, 0.22, 1.95));

  // Thighs wobble on heel strike & stride swing
  const thighMass = clamp(0.55 + mSlider * 0.65 + (sculpt.thighs ?? 0) * 0.42 + a.limbBuild * 0.32 + (1 - sex) * 0.20, 0.22, 2.0);
  const thighFreqHz = r2(clamp(5.8 - thighMass * 0.92 + musSlider * 1.35 - ageSoft * 0.40, 3.0, 8.2));
  const thighDamping = r2(clamp(0.26 + musSlider * 0.15 - mSlider * 0.05, 0.18, 0.58));
  const thighAmplitudeScale = r2(clamp(0.42 + thighMass * 0.62 - musSlider * 0.28 + ageSoft * 0.18, 0.18, 1.90));

  // Calves (Gastrocnemius) crisp impact tremor on every foot strike
  const calfMass = clamp(0.55 + mSlider * 0.42 + (sculpt.calves ?? 0) * 0.35 + a.limbBuild * 0.30, 0.25, 1.8);
  const calfFreqHz = r2(clamp(8.4 - calfMass * 0.95 + musSlider * 1.85 - ageSoft * 0.55, 5.4, 11.5));
  const calfDamping = r2(clamp(0.22 + musSlider * 0.10 - mSlider * 0.03, 0.16, 0.48));
  const calfAmplitudeScale = r2(clamp(0.45 + calfMass * 0.45 + musSlider * 0.18, 0.25, 1.65));

  // Belly visceral + subcutaneous motion
  const bellyMass = clamp(0.38 + mSlider * 0.72 + a.visceralFat * 0.62 + (sculpt.belly ?? 0) * 0.38, 0.18, 2.1);
  const bellyFreqHz = r2(clamp(4.1 - bellyMass * 0.85 + musSlider * 0.85 - ageSoft * 0.32, 2.0, 5.9));
  const bellyDamping = r2(clamp(0.28 + musSlider * 0.12 - mSlider * 0.04, 0.20, 0.54));
  const bellyAmplitudeScale = r2(clamp(0.28 + bellyMass * 0.72 - musSlider * 0.30 + ageSoft * 0.16, 0.12, 2.0));

  // Upper arms (tricep/deltoid soft tissue)
  const armMass = clamp(0.45 + mSlider * 0.58 + (sculpt.upperArms ?? 0) * 0.35 + a.limbBuild * 0.28, 0.20, 1.9);
  const armFreqHz = r2(clamp(6.4 - armMass * 0.95 + musSlider * 1.5 - ageSoft * 0.55, 3.4, 8.8));
  const armDamping = r2(clamp(0.28 + musSlider * 0.14 - ageSoft * 0.04, 0.20, 0.56));
  const armAmplitudeScale = r2(clamp(0.28 + armMass * 0.56 + ageSoft * 0.30 - musSlider * 0.34, 0.12, 1.75));

  return {
    sex,
    age,
    heightCm,
    weightKg,
    bmi,
    bodyFatPct,
    leanMuscleKg,
    waistToHipRatio: whr,
    somatotype,
    bmrKcal,
    restingHeartRateBpm,
    maxHeartRateBpm,
    vitalLungCapacityL,
    vascularityBaseline,
    softTissue: {
      chestMode,
      cupSize: support?.cupSize,
      braType: support?.braType,
      breastMassGrams,
      breastBounceReductionPct: femFactor > 0.15 ? braSpec.bounceReductionPct : 0,
      breastFreqHz,
      breastDamping,
      breastAmplitudeScale,
      gluteFreqHz,
      gluteDamping,
      gluteAmplitudeScale,
      thighFreqHz,
      thighDamping,
      thighAmplitudeScale,
      calfFreqHz,
      calfDamping,
      calfAmplitudeScale,
      bellyFreqHz,
      bellyDamping,
      bellyAmplitudeScale,
      armFreqHz,
      armDamping,
      armAmplitudeScale,
    },
  };
}

export function createInitialHumanPhysiology(comp: HumanBodyComposition): HumanPhysiologyLiveState {
  return {
    heartRateBpm: comp.restingHeartRateBpm,
    cardiacOutputLpm: r1((comp.restingHeartRateBpm * 0.070)),
    systolicPulsePhase: 0,
    heartBeatSpike: 0,
    breathRateBpm: 14,
    breathPhase: 0,
    lungInflation: 0.5,
    coreTempC: 36.8,
    exertion: 0,
    bloodPerfusion: 0.08,
    sweatRate: 0,
    venousEngorgement: comp.vascularityBaseline * 0.35,
    fatigue: 0,
  };
}

/**
 * Step inherent human cardiovascular, respiratory & thermoregulatory physics by `dt` seconds.
 */
export function stepHumanPhysiology(
  prev: HumanPhysiologyLiveState,
  comp: HumanBodyComposition,
  dt: number,
  input: {
    motion: 'still' | 'walk' | 'run' | 'jump';
    emotionalArousal: number; // 0..1
    manualExertion: number; // 0..1
    autoSync: boolean;
  },
): HumanPhysiologyLiveState {
  const safeDt = Math.max(0.001, Math.min(0.1, dt));
  // Metabolic demand (METs normalized to 0..1 exertion target)
  const locoExertion = !input.autoSync ? 0
    : input.motion === 'run' ? 0.82
      : input.motion === 'jump' ? 0.65
        : input.motion === 'walk' ? 0.26
          : 0;
  // Heavier BMI works slightly harder during sprint/jump locomotion
  const loadMult = 1 + Math.max(0, comp.bmi - 24) * 0.015;
  const targetExertion = clamp(Math.max(input.manualExertion, locoExertion * loadMult + input.emotionalArousal * 0.32), 0, 1);

  const riseRate = targetExertion > prev.exertion ? 1.45 : 0.55;
  const exertion = clamp(prev.exertion + (targetExertion - prev.exertion) * Math.min(1, safeDt * riseRate), 0, 1);

  // Heart rate tracks resting -> max HR smoothly with physiological cardiovascular lag
  const hrTarget = comp.restingHeartRateBpm + (comp.maxHeartRateBpm - comp.restingHeartRateBpm) * (exertion * 0.88 + input.emotionalArousal * 0.12);
  const heartRateBpm = clamp(prev.heartRateBpm + (hrTarget - prev.heartRateBpm) * Math.min(1, safeDt * 1.8), comp.restingHeartRateBpm - 4, comp.maxHeartRateBpm);

  // Stroke volume (~68..115 mL/beat) × HR = Cardiac Output (L/min, 4.5 L resting -> 22 L peak!)
  const strokeVolL = (0.065 + (comp.leanMuscleKg / 60) * 0.015) * (1 + exertion * 0.42);
  const cardiacOutputLpm = r1(heartRateBpm * strokeVolL);

  // Advance systolic cardiac cycle phase & compute sharp lub-dub systolic beat spike (0..1)
  const systolicPulsePhase = (prev.systolicPulsePhase + safeDt * (heartRateBpm / 60) * Math.PI * 2) % (Math.PI * 2);
  const sWave = Math.sin(systolicPulsePhase);
  const dWave = Math.sin(systolicPulsePhase * 2 - 0.85);
  const heartBeatSpike = clamp(Math.pow(Math.max(0, sWave), 3) * 0.85 + Math.pow(Math.max(0, dWave), 4) * 0.22, 0, 1);

  // Respiratory rate (12..42 breaths/min) & smooth diaphragmatic lung inflation wave (0..1)
  const breathRateBpm = clamp(12.5 + exertion * 26 + input.emotionalArousal * 5, 10, 44);
  const breathPhase = (prev.breathPhase + safeDt * (breathRateBpm / 60) * Math.PI * 2) % (Math.PI * 2);
  const lungInflation = 0.5 - 0.5 * Math.cos(breathPhase);

  // Thermoregulation: core temp rises slowly under sustained effort, triggering evaporative sweat & skin vasodilation
  const targetTemp = 36.8 + exertion * 1.35 + prev.fatigue * 0.25;
  const coreTempC = prev.coreTempC + (targetTemp - prev.coreTempC) * Math.min(1, safeDt * 0.45);
  const sweatRate = clamp((coreTempC - 37.1) / 0.95 + Math.max(0, exertion - 0.32) * 0.72, 0, 1);
  const bloodPerfusion = clamp(0.08 + exertion * 0.82 + input.emotionalArousal * 0.18, 0, 1);
  const venousEngorgement = clamp(comp.vascularityBaseline * (0.45 + exertion * 0.85), 0, 1);
  const fatigue = clamp(prev.fatigue + (exertion > 0.65 ? (exertion - 0.65) * 0.08 : -0.06) * safeDt, 0, 1);

  return {
    heartRateBpm,
    cardiacOutputLpm,
    systolicPulsePhase,
    heartBeatSpike,
    breathRateBpm,
    breathPhase,
    lungInflation,
    coreTempC,
    exertion,
    bloodPerfusion,
    sweatRate,
    venousEngorgement,
    fatigue,
  };
}
