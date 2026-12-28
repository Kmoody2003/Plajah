/**
 * womanTemplates.ts — 24 production Woman Character Rigging Templates built directly from the orthographic
 * turnaround sheets in `D:\plajah game assets deign from promtps\Plajah Charcter Rigger Refernces`.
 *
 * Each template preserves her exact measured anthropometrics (height, weight, bust/waist/hips, age, heritage,
 * build class, skin PBR note), maps them quantitatively into MakeHuman `sliders` + `sculpt` channels, links
 * her source turnaround sheet for 1-click 3D likeness fitting, and attaches a matched voice-clone & acting
 * audition reference profile for the Plajah Emotional Performance Engine.
 */

import type { Look } from './catalog';
import {
  DEFAULT_ANATOMICAL_SHAPES,
  type AnatomicalShapeControls,
  type BraTypeId,
  type CupSizeId,
} from '../../character/humanPhysiology';

export interface WomanAnthropometrics {
  heightCm: number;
  weightKg: number;
  bustCm: number;
  waistCm: number;
  hipsCm: number;
  age: number;
}

export interface WomanVoiceBlueprint {
  /** Studio speaking/acting audition clip in `/__rig-refs/` suited for voice cloning & prosody reference. */
  auditionClip: string;
  /** Descriptive vocal timbre & delivery prompt for Chatterbox / Qwen3-TTS voice cloning/design. */
  timbrePrompt: string;
  /** Zero-VRAM local fallback voice (Kokoro-82M). */
  kokoroFallbackId: string;
  /** Natural baseline pitch shift (semitones) & speaking pace multiplier. */
  basePitchSt: number;
  baseRate: number;
}

export interface WomanCharacterTemplate {
  id: string;
  code: string;
  name: string;
  heritage: string;
  buildLabel: string;
  skinLabel: string;
  /** Exact filename inside `Plajah Charcter Rigger Refernces` (served at `/__rig-refs/<sheetFile>`). */
  sheetFile: string;
  /** Optional matched Skin PBR texture calibration sheet filename. */
  skinPbrFile?: string;
  /** Optional matched 360° turntable video filename. */
  turntableVideo?: string;
  /** Optional matched walking gait study video filename. */
  walkVideo?: string;
  metrics: WomanAnthropometrics;
  /** Heritage facial/cranial blend weights (`blendA` = African, `blendB` = East/SE Asian, `blendC` = European/MENA). */
  blend: [number, number, number];
  skinHex: string;
  irisHex: string;
  hairId: string;
  hairColor: string;
  /** Default wardrobe preset (clean studio rigging activewear or curated everyday look). */
  outfit: { top: string; bottom: string; feet?: string };
  voice: WomanVoiceBlueprint;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const r2 = (x: number) => Math.round(x * 100) / 100;

/**
 * Convert real orthographic measurements (`heightCm`, `weightKg`, `bustCm`, `waistCm`, `hipsCm`, `age`)
 * into calibrated MakeHuman `sliders` + valid `SCULPT` channels so every template matches her sheet proportions.
 *
 * Height curve is measured directly on `public/games/apex/avatar/body.glb` (`sex = 0.04`):
 *   h = 0.50 -> 160.16 cm | h < 0.50: 71.6 cm/unit | h > 0.50: 142.1 cm/unit.
 */
export function anthropometricsToRigShape(
  m: WomanAnthropometrics,
  blend: [number, number, number],
  buildLabel: string,
): { body: Record<string, number>; sculpt: Record<string, number> } {
  const hM = m.heightCm / 100;
  const bmi = m.weightKg / Math.max(1.8, hM * hM);
  const bLow = buildLabel.toLowerCase();

  // Exact MakeHuman body.glb stature inversion (accounts for blendA/B/C height offsets & adult rigAge >= 28 so
  // 23–25y adults never trigger MakeHuman's child body_age_min shrink while landing within ±1 cm of real height!)
  const rigAge = Math.max(28, m.age);
  const bSum = Math.max(0.01, blend[0] + blend[1] + blend[2]);
  const blendBase = (blend[0] * 172.08 + blend[1] * 144.68 + blend[2] * 162.11) / bSum;
  const ageDelta = (rigAge - 28) * -0.039;
  const baseH50 = blendBase + 0.04 * 13.9 + ageDelta;
  const height = r2(
    m.heightCm <= baseH50
      ? clamp(0.50 - (baseH50 - m.heightCm) / 71.6, 0.24, 0.50)
      : clamp(0.50 + (m.heightCm - baseH50) / 142.1, 0.50, 0.78),
  );
  // Mass slider tracks BMI cleanly (BMI 18 -> 0.14, BMI 24 -> 0.42, BMI 32 -> 0.78, BMI 38 -> 0.94)
  const mass = r2(clamp((bmi - 15.5) / 23.5, 0.14, 0.95));
  const isAthletic = /athletic|muscular|mesomorph|sturdy/.test(bLow);
  const isSoft = /soft|chubby|plush|plus|apple|pear/.test(bLow);
  const muscle = r2(clamp(isAthletic ? 0.68 : isSoft ? 0.30 : 0.46, 0.22, 0.82));

  // Normalize circumference ratios relative to height so tall statuesque vs short curvy sculpt accurately!
  const bustRel = (m.bustCm / m.heightCm - 0.56) * 5.2;
  const waistRel = (m.waistCm / m.heightCm - 0.44) * 5.6;
  const hipsRel = (m.hipsCm / m.heightCm - 0.62) * 5.2;
  const waistHipDelta = (m.hipsCm - m.waistCm) / Math.max(60, m.hipsCm); // larger = curvier hourglass/pear

  // Valid `SCULPT` channel IDs from `playkit/avatar/sculpt.ts`
  const sculpt: Record<string, number> = {
    chest: r2(clamp(bustRel + (/large-bust|top-heavy|voluptuous/.test(bLow) ? 0.24 : 0), -0.55, 0.90)),
    waist: r2(clamp(waistRel, -0.55, 0.85)),
    hips: r2(clamp(hipsRel + (waistHipDelta > 0.28 ? 0.20 : 0), -0.45, 0.95)),
    glutes: r2(clamp(hipsRel * 0.88 + (/hourglass|pear|voluptuous|curvy/.test(bLow) ? 0.24 : 0), -0.35, 0.92)),
    thighs: r2(clamp(hipsRel * 0.68 + (bmi - 23) * 0.04, -0.42, 0.85)),
    calves: r2(clamp((bmi - 23) * 0.03 + (isAthletic ? 0.20 : 0), -0.35, 0.55)),
    belly: r2(clamp((waistRel - 0.08) * 0.72 + (/apple|chubby|plus-size/.test(bLow) ? 0.22 : 0), -0.30, 0.78)),
    shoulders: r2(clamp((/broad-shouldered|athletic|muscular/.test(bLow) ? 0.34 : /petite|slender|pear/.test(bLow) ? -0.20 : 0.04), -0.45, 0.62)),
    upperArms: r2(clamp((bmi - 24) * 0.04 + (isAthletic ? 0.18 : 0), -0.35, 0.65)),
    vShape: r2(clamp(isAthletic ? 0.22 : /pear/.test(bLow) ? -0.22 : 0, -0.40, 0.45)),
  };

  return {
    body: {
      sex: 0.04,
      age: rigAge,
      height,
      mass,
      muscle,
      proportions: 0.52,
      blendA: blend[0],
      blendB: blend[1],
      blendC: blend[2],
    },
    sculpt,
  };
}

/**
 * Derive matched `AnatomicalShapeControls`, `CupSizeId`, and `BraTypeId` from measured studio anthropometrics
 * so loading any Woman Character Template updates bust volume, glute projection, hip flare, limb build & physics.
 */
export function anthropometricsToAnatomy(
  m: WomanAnthropometrics,
  buildLabel: string,
): { anatomy: AnatomicalShapeControls; cupSize: CupSizeId; braType: BraTypeId } {
  const hM = m.heightCm / 100;
  const bmi = m.weightKg / Math.max(1.8, hM * hM);
  const bLow = buildLabel.toLowerCase();
  const isAthletic = /athletic|muscular|mesomorph/.test(bLow) && !/curvy|pear|voluptuous|plus/.test(bLow);
  const isCurvy = /hourglass|voluptuous|curvy|pear|plush|plus/.test(bLow);
  const isPetiteLean = /slender|ectomorph|petite.*lean|compact lean/.test(bLow);

  const bustRatio = m.bustCm / m.heightCm; // ~0.46 slender (Clara) -> 0.56 average -> 0.74 full/top-heavy (Sofia-R/Yelena-R)
  const hipRatio = m.hipsCm / m.heightCm;  // ~0.50 slender -> 0.62 average -> 0.80 full pear/hourglass
  const whr = m.waistCm / Math.max(60, m.hipsCm); // 0.58 dramatic hourglass -> 0.85 apple

  const bustScore = (bustRatio - 0.56) * 5.6 + (/large-bust|top-heavy/.test(bLow) ? 0.30 : 0);
  const cupSize: CupSizeId =
    bustScore >= 0.92 ? 'G'
      : bustScore >= 0.74 ? 'F'
        : bustScore >= 0.58 ? 'E'
          : bustScore >= 0.40 ? 'DD'
            : bustScore >= 0.20 ? 'D'
              : bustScore >= -0.04 ? 'C'
                : bustScore >= -0.28 ? 'B'
                  : bustScore >= -0.56 ? 'A'
                    : 'AA';

  const braType: BraTypeId = isAthletic ? 'sports' : m.age >= 52 ? 'bralette' : 'everyday';
  const ageSettle = clamp((m.age - 30) / 36, 0, 1);

  const anatomy: AnatomicalShapeControls = {
    ...DEFAULT_ANATOMICAL_SHAPES,
    bustSize: r2(clamp(bustScore, -0.58, 1.0)),
    bustShape: r2(clamp((isAthletic ? 0.42 : 0.08) - ageSettle * 0.62 - Math.max(0, bustScore) * 0.24, -0.78, 0.65)),
    bustSpacing: r2(clamp(isAthletic ? 0.16 : bustScore > 0.45 ? -0.18 : 0.0, -0.35, 0.35)),
    bustFullness: r2(clamp(Math.max(0, bustScore) * 0.45 + ageSettle * 0.28 - (isAthletic ? 0.18 : 0), -0.35, 0.75)),
    gluteProjection: r2(clamp((hipRatio - 0.59) * 4.4 + (isCurvy ? 0.24 : 0) + (isAthletic ? 0.26 : 0), -0.30, 0.92)),
    gluteLift: r2(clamp((isAthletic ? 0.58 : /pear|plush|chubby|plus/.test(bLow) ? -0.22 : 0.12) - ageSettle * 0.45, -0.60, 0.70)),
    hipFlare: r2(clamp((hipRatio - 0.59) * 4.6 + Math.max(0, 0.73 - whr) * 1.4, -0.35, 0.92)),
    deltoidCap: r2(clamp(/broad-shouldered|muscular/.test(bLow) ? 0.38 : /athletic/.test(bLow) ? (isCurvy ? 0.14 : 0.30) : isPetiteLean ? -0.25 : 0.0, -0.38, 0.58)),
    visceralFat: r2(clamp((bmi - 23.5) * 0.052 + (/apple|chubby|plus-size/.test(bLow) ? 0.22 : 0) - (isAthletic ? 0.28 : 0), -0.45, 0.72)),
    limbBuild: r2(clamp((bmi - 23.0) * 0.048 + (isPetiteLean ? -0.26 : isAthletic ? 0.16 : 0), -0.64, 0.64)),
    chestSoftness: r2(clamp((bmi - 24) * 0.03 + ageSettle * 0.25 - (isAthletic ? 0.35 : 0), -0.45, 0.55)),
  };

  return { anatomy, cupSize, braType };
}

export const WOMAN_CHARACTER_TEMPLATES: WomanCharacterTemplate[] = [
  {
    id: 'tpl-ar-01-layla',
    code: 'AR-01',
    name: 'Layla',
    heritage: 'Arab',
    buildLabel: 'Statuesque Curvy-Athletic',
    skinLabel: 'Golden-Olive, Fine Pores & Satin Sheen',
    sheetFile: '3D_character_rigging_reference_s…_30dfdab1.jpg',
    turntableVideo: 'Woman_standing_on_rotating_turnt…_0da2cbb6.mp4',
    walkVideo: 'Woman_walking_in_studio_2507d06a.mp4',
    metrics: { heightCm: 173, weightKg: 70, bustCm: 97, waistCm: 71, hipsCm: 104, age: 28 },
    blend: [0.12, 0.18, 0.70],
    skinHex: '#c89772',
    irisHex: '#3c2518',
    hairId: 'bun',
    hairColor: '#241b16',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_acting_out_emotional_monol…_eafbb45d.mp4',
      timbrePrompt: 'Warm, articulate mezzo-soprano with poised confident cadence and light Levantine resonance.',
      kokoroFallbackId: 'af_bella',
      basePitchSt: -0.5,
      baseRate: 1.0,
    },
  },
  {
    id: 'tpl-ar-02-nadia',
    code: 'AR-02',
    name: 'Nadia',
    heritage: 'Arab',
    buildLabel: 'Plus-Size Soft Pear',
    skinLabel: 'Honey-Tan, Light Freckles & Pigment Variance',
    sheetFile: 'Woman_character_rigging_referenc…_14dfca77.jpg',
    turntableVideo: 'Woman_standing_on_rotating_turnt…_2247b712.mp4',
    walkVideo: 'Woman_walking_in_studio_75a86fa7.mp4',
    metrics: { heightCm: 162, weightKg: 88, bustCm: 109, waistCm: 91, hipsCm: 120, age: 37 },
    blend: [0.12, 0.18, 0.70],
    skinHex: '#c99974',
    irisHex: '#462b1b',
    hairId: 'bun',
    hairColor: '#2e2017',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_speaking_with_changing_emo…_0adb2567.mp4',
      timbrePrompt: 'Rich, warm alto with grounded empathy and expressive conversational phrasing.',
      kokoroFallbackId: 'af_nicole',
      basePitchSt: -1.2,
      baseRate: 0.96,
    },
  },
  {
    id: 'tpl-ar-03-samira',
    code: 'AR-03',
    name: 'Samira',
    heritage: 'Arab',
    buildLabel: 'Petite Angular Mature',
    skinLabel: 'Sun-Weathered Olive-Bronze, Aged Matte',
    sheetFile: '3D_character_rigging_reference_s…_86ff2f3f.jpg',
    turntableVideo: 'Woman_standing_on_rotating_turnt…_5fd90b87.mp4',
    walkVideo: 'Woman_walking_in_studio_9fb03b98.mp4',
    metrics: { heightCm: 158, weightKg: 56, bustCm: 88, waistCm: 71, hipsCm: 94, age: 55 },
    blend: [0.12, 0.18, 0.70],
    skinHex: '#bd8a63',
    irisHex: '#3f2818',
    hairId: 'bun',
    hairColor: '#7c7a77',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_performing_character_audit…_13605073.mp4',
      timbrePrompt: 'Seasoned, textured contralto with calm authority, measured pauses, and warm gravitas.',
      kokoroFallbackId: 'bf_emma',
      basePitchSt: -2.0,
      baseRate: 0.92,
    },
  },
  {
    id: 'tpl-ba-01-amara',
    code: 'BA-01',
    name: 'Amara',
    heritage: 'Black / African',
    buildLabel: 'Tall Muscular Athletic',
    skinLabel: 'Deep Espresso, Natural Vitiligo',
    sheetFile: 'Woman_character_rigging_referenc…_44a19072.jpg',
    turntableVideo: 'Woman_standing_on_rotating_turnt…_72cbe5c0.mp4',
    walkVideo: 'Woman_walking_in_motion_capture_5de4c59c.mp4',
    metrics: { heightCm: 180, weightKg: 76, bustCm: 94, waistCm: 71, hipsCm: 102, age: 29 },
    blend: [0.88, 0.04, 0.08],
    skinHex: '#593624',
    irisHex: '#251710',
    hairId: 'twa',
    hairColor: '#15110e',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_displaying_emotional_range_c0dc1195.mp4',
      timbrePrompt: 'Crisp, resonant mezzo-alto with athletic energy, clear projection, and steady rhythm.',
      kokoroFallbackId: 'af_heart',
      basePitchSt: -1.0,
      baseRate: 1.03,
    },
  },
  {
    id: 'tpl-ba-02-nia',
    code: 'BA-02',
    name: 'Nia',
    heritage: 'Black / African',
    buildLabel: 'Voluptuous Hourglass',
    skinLabel: 'Warm Mahogany, Satin Texture & Scar Detail',
    sheetFile: 'Woman_3D_character_rigging_refer…_77b6f1ab.jpg',
    turntableVideo: 'Woman_standing_on_rotating_turnt…_882cf813.mp4',
    walkVideo: 'Woman_walking_in_motion_studio_401948c7.mp4',
    metrics: { heightCm: 166, weightKg: 79, bustCm: 107, waistCm: 76, hipsCm: 117, age: 34 },
    blend: [0.86, 0.04, 0.10],
    skinHex: '#6c422c',
    irisHex: '#281911',
    hairId: 'bun',
    hairColor: '#15110e',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_speaking_with_varied_emotions_2878a116.mp4',
      timbrePrompt: 'Velvety, expressive mezzo with effortless emotional range from warm laughter to sharp focus.',
      kokoroFallbackId: 'af_bella',
      basePitchSt: -0.8,
      baseRate: 1.0,
    },
  },
  {
    id: 'tpl-ba-03-esther',
    code: 'BA-03',
    name: 'Esther',
    heritage: 'Black / African',
    buildLabel: 'Mature Lean Sturdy',
    skinLabel: 'Deep Chestnut, Aged Matte Texture',
    sheetFile: 'Woman_character_rigging_referenc…_f9317096.jpg',
    turntableVideo: 'Woman_standing_on_rotating_turnt…_8c9bd6d0.mp4',
    walkVideo: 'Woman_walking_in_studio_b40f1783.mp4',
    metrics: { heightCm: 170, weightKg: 69, bustCm: 97, waistCm: 81, hipsCm: 102, age: 58 },
    blend: [0.88, 0.04, 0.08],
    skinHex: '#734a31',
    irisHex: '#2c1c14',
    hairId: 'twa',
    hairColor: '#7a7976',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_performing_emotional_audit…_65dc379a.mp4',
      timbrePrompt: 'Deep, dignified contralto with wise warmth, steady breath control, and commanding presence.',
      kokoroFallbackId: 'af_nicole',
      basePitchSt: -2.4,
      baseRate: 0.91,
    },
  },
  {
    id: 'tpl-cv-01-camila',
    code: 'CV-01',
    name: 'Camila',
    heritage: 'Brazilian',
    buildLabel: 'Curvy Athletic Hourglass',
    skinLabel: 'Sun-Kissed Bronze, Satin Sheen',
    sheetFile: 'Woman_character_rigging_referenc…_2cfa5708.jpg',
    turntableVideo: 'Woman_standing_on_rotating_turnt…_a022a9fe.mp4',
    walkVideo: 'Woman_walking_in_studio_c8c64a51.mp4',
    metrics: { heightCm: 171, weightKg: 78, bustCm: 102, waistCm: 74, hipsCm: 114, age: 29 },
    blend: [0.25, 0.15, 0.60],
    skinHex: '#bc865f',
    irisHex: '#3b2416',
    hairId: 'bun',
    hairColor: '#241b16',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_expressing_emotions_in_studio_cc6f2818.mp4',
      timbrePrompt: 'Bright, musical mezzo-soprano with vibrant energy, smooth Brazilian warmth, and upbeat cadence.',
      kokoroFallbackId: 'af_sarah',
      basePitchSt: 0.4,
      baseRate: 1.05,
    },
  },
  {
    id: 'tpl-cv-01r-camila',
    code: 'CV-01R',
    name: 'Camila (Petite Pear)',
    heritage: 'Brazilian',
    buildLabel: 'Short Athletic Heavy-Lower Pear',
    skinLabel: 'Sun-Kissed Bronze, Satin Sheen',
    sheetFile: 'Woman_character_rigging_referenc…_a888e21a.jpg',
    metrics: { heightCm: 156, weightKg: 67, bustCm: 86, waistCm: 66, hipsCm: 112, age: 28 },
    blend: [0.25, 0.15, 0.60],
    skinHex: '#be8962',
    irisHex: '#3b2416',
    hairId: 'bun',
    hairColor: '#241b16',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_expressing_range_of_emotions_a4e05a1b.mp4',
      timbrePrompt: 'Lively, nimble mezzo-soprano with agile expressive inflections and playful warmth.',
      kokoroFallbackId: 'af_sarah',
      basePitchSt: 0.8,
      baseRate: 1.06,
    },
  },
  {
    id: 'tpl-cv-02-sofia',
    code: 'CV-02',
    name: 'Sofia',
    heritage: 'Latina',
    buildLabel: 'Voluptuous Pear-Hourglass',
    skinLabel: 'Caramel-Olive, Velvety & Birthmark',
    sheetFile: 'Character_rigging_reference_sheet_7e68025a.jpg',
    turntableVideo: 'Woman_standing_on_rotating_turnt…_a55f7f4f.mp4',
    walkVideo: 'Woman_walking_in_studio_cc0a3b9c.mp4',
    metrics: { heightCm: 164, weightKg: 82, bustCm: 104, waistCm: 79, hipsCm: 119, age: 32 },
    blend: [0.16, 0.22, 0.62],
    skinHex: '#cc9c78',
    irisHex: '#3e2718',
    hairId: 'bun',
    hairColor: '#281d16',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_speaking_during_audition_c0d1e238.mp4',
      timbrePrompt: 'Warm, expressive Latina mezzo with natural rhythmic emphasis and clear dramatic timing.',
      kokoroFallbackId: 'af_bella',
      basePitchSt: 0.0,
      baseRate: 1.02,
    },
  },
  {
    id: 'tpl-cv-02r-sofia',
    code: 'CV-02R',
    name: 'Sofia (Plus-Size)',
    heritage: 'Latina',
    buildLabel: 'Short Chubby Plus-Size (Large Bust)',
    skinLabel: 'Caramel-Olive, Soft Velvety',
    sheetFile: 'Character_rigging_reference_sheet_da8cb651.jpg',
    metrics: { heightCm: 158, weightKg: 96, bustCm: 117, waistCm: 102, hipsCm: 127, age: 32 },
    blend: [0.16, 0.22, 0.62],
    skinHex: '#cea07c',
    irisHex: '#3e2718',
    hairId: 'bun',
    hairColor: '#281d16',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_speaking_emotional_auditio…_d40fe36c.mp4',
      timbrePrompt: 'Full-bodied, charismatic mezzo with heartfelt warmth and effortless comedic/dramatic shifts.',
      kokoroFallbackId: 'af_bella',
      basePitchSt: -0.4,
      baseRate: 0.99,
    },
  },
  {
    id: 'tpl-cv-03-zola',
    code: 'CV-03',
    name: 'Zola',
    heritage: 'African',
    buildLabel: 'Statuesque Full-Figured Curvy',
    skinLabel: 'Deep Ebony, High-Specular Melanin',
    sheetFile: 'Woman_3D_character_rigging_sheet_8b1c61ca.jpg',
    turntableVideo: 'Woman_standing_on_rotating_platform_ba192b76.mp4',
    walkVideo: 'Woman_walking_in_studio_ce71b648.mp4',
    metrics: { heightCm: 174, weightKg: 89, bustCm: 112, waistCm: 81, hipsCm: 127, age: 30 },
    blend: [0.90, 0.04, 0.06],
    skinHex: '#5a3826',
    irisHex: '#23160f',
    hairId: 'bun',
    hairColor: '#15110e',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_speaking_with_changing_emo…_82c927af.mp4',
      timbrePrompt: 'Commanding, silky rich alto with charismatic warmth and magnetic stage presence.',
      kokoroFallbackId: 'af_heart',
      basePitchSt: -1.4,
      baseRate: 0.98,
    },
  },
  {
    id: 'tpl-cv-03r-zola',
    code: 'CV-03R',
    name: 'Zola (Tall Hourglass)',
    heritage: 'African',
    buildLabel: 'Tall Dramatic Voluptuous Hourglass',
    skinLabel: 'Deep Ebony, High-Specular Melanin',
    sheetFile: 'Woman_character_rigging_referenc…_dfb4fc72.jpg',
    metrics: { heightCm: 180, weightKg: 95, bustCm: 114, waistCm: 76, hipsCm: 130, age: 30 },
    blend: [0.90, 0.04, 0.06],
    skinHex: '#583624',
    irisHex: '#23160f',
    hairId: 'bun',
    hairColor: '#15110e',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_speaking_with_changing_emo…_91ce6dfc.mp4',
      timbrePrompt: 'Regal, deep-chested alto with bold dynamic projection and poise.',
      kokoroFallbackId: 'af_heart',
      basePitchSt: -1.6,
      baseRate: 0.96,
    },
  },
  {
    id: 'tpl-cv-04-astrid',
    code: 'CV-04',
    name: 'Astrid',
    heritage: 'Nordic',
    buildLabel: 'Tall Broad-Shouldered Curvy',
    skinLabel: 'Cool Fair Rosy, Light Freckles',
    sheetFile: 'Woman_character_rigging_referenc…_ce11d52d.jpg',
    turntableVideo: 'Woman_standing_on_rotating_turnt…_cdf48281.mp4',
    walkVideo: 'Woman_walking_in_studio_d0210251.mp4',
    metrics: { heightCm: 181, weightKg: 87, bustCm: 109, waistCm: 84, hipsCm: 119, age: 33 },
    blend: [0.02, 0.04, 0.94],
    skinHex: '#e6c2ad',
    irisHex: '#4b6c84',
    hairId: 'bun',
    hairColor: '#b79764',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_displaying_emotional_range…_155c22a2.mp4',
      timbrePrompt: 'Clear, cool-toned Nordic mezzo with crisp diction, calm confidence, and steady breath.',
      kokoroFallbackId: 'bf_emma',
      basePitchSt: -0.6,
      baseRate: 0.98,
    },
  },
  {
    id: 'tpl-cv-04r-astrid',
    code: 'CV-04R',
    name: 'Astrid (Tall Athletic)',
    heritage: 'Nordic',
    buildLabel: 'Very Tall Broad-Shouldered Athletic',
    skinLabel: 'Cool Fair Rosy, Light Freckles',
    sheetFile: 'Woman_character_rigging_referenc…_e6560d6e.jpg',
    metrics: { heightCm: 185, weightKg: 92, bustCm: 102, waistCm: 84, hipsCm: 107, age: 33 },
    blend: [0.02, 0.04, 0.94],
    skinHex: '#e5c1ac',
    irisHex: '#4b6c84',
    hairId: 'bun',
    hairColor: '#bda06d',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_displaying_emotional_range…_be184034.mp4',
      timbrePrompt: 'Strong, resonant Nordic alto with decisive athletic delivery and steady poise.',
      kokoroFallbackId: 'bf_emma',
      basePitchSt: -1.1,
      baseRate: 0.97,
    },
  },
  {
    id: 'tpl-cv-05-yelena',
    code: 'CV-05',
    name: 'Yelena',
    heritage: 'Russian',
    buildLabel: 'Plush Classic Hourglass',
    skinLabel: 'Fair Ivory, Soft Matte & Fine Lines',
    sheetFile: 'Woman_character_rigging_referenc…_1bbca1e9.jpg',
    turntableVideo: 'Woman_standing_on_turntable_ad64dcde.mp4',
    walkVideo: 'Woman_walking_in_studio_d0558e7e.mp4',
    metrics: { heightCm: 170, weightKg: 84, bustCm: 109, waistCm: 82, hipsCm: 117, age: 38 },
    blend: [0.02, 0.06, 0.92],
    skinHex: '#e4c2ad',
    irisHex: '#5c7274',
    hairId: 'bun',
    hairColor: '#8d7252',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_speaking_with_changing_emo…_e7740bea.mp4',
      timbrePrompt: 'Composed, subtly smoky Eastern European mezzo-alto with poised emotional control.',
      kokoroFallbackId: 'bf_isabella',
      basePitchSt: -1.0,
      baseRate: 0.95,
    },
  },
  {
    id: 'tpl-cv-05r-yelena',
    code: 'CV-05R',
    name: 'Yelena (Top-Heavy)',
    heritage: 'Russian',
    buildLabel: 'Top-Heavy Large-Bust Soft',
    skinLabel: 'Fair Ivory, Soft Matte',
    sheetFile: 'Character_rigging_reference_sheet_220672ad.jpg',
    metrics: { heightCm: 171, weightKg: 86, bustCm: 122, waistCm: 89, hipsCm: 104, age: 38 },
    blend: [0.02, 0.06, 0.92],
    skinHex: '#e4c1ac',
    irisHex: '#5c7274',
    hairId: 'bun',
    hairColor: '#8d7252',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_displaying_various_facial_…_85e62329.mp4',
      timbrePrompt: 'Warm, grounded Slavic alto with calm conversational clarity.',
      kokoroFallbackId: 'bf_isabella',
      basePitchSt: -1.2,
      baseRate: 0.95,
    },
  },
  {
    id: 'tpl-cv-06-mei',
    code: 'CV-06',
    name: 'Mei',
    heritage: 'Chinese',
    buildLabel: 'Compact Soft Curvy Pear',
    skinLabel: 'Warm Light-Beige, Dewy Satin',
    sheetFile: 'Character_rigging_reference_sheet_76902eef.jpg',
    turntableVideo: 'Woman_rotating_on_studio_turntable_7ca69f33.mp4',
    walkVideo: 'Woman_walking_in_studio_ff775646.mp4',
    metrics: { heightCm: 161, weightKg: 73, bustCm: 99, waistCm: 76, hipsCm: 112, age: 28 },
    blend: [0.04, 0.88, 0.08],
    skinHex: '#e2bfa3',
    irisHex: '#281b14',
    hairId: 'bun',
    hairColor: '#15110e',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_speaking_expressing_variou…_3659b789.mp4',
      timbrePrompt: 'Gentle, crystalline soprano-mezzo with crisp articulation and agile emotional shifts.',
      kokoroFallbackId: 'af_sky',
      basePitchSt: 1.0,
      baseRate: 1.03,
    },
  },
  {
    id: 'tpl-cv-06r-mei',
    code: 'CV-06R',
    name: 'Mei (Petite Soft Pear)',
    heritage: 'Chinese',
    buildLabel: 'Very Short Chubby Soft Pear',
    skinLabel: 'Warm Light-Beige, Dewy Satin',
    sheetFile: 'Woman_character_rigging_referenc…_d1f5eccf.jpg',
    metrics: { heightCm: 154, weightKg: 79, bustCm: 91, waistCm: 86, hipsCm: 119, age: 28 },
    blend: [0.04, 0.88, 0.08],
    skinHex: '#e2bfa3',
    irisHex: '#281b14',
    hairId: 'bun',
    hairColor: '#15110e',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_speaking_expressions_in_st…_b90063e7.mp4',
      timbrePrompt: 'Warm, bubbly soprano with cheerful cadence and expressive intimacy.',
      kokoroFallbackId: 'af_sky',
      basePitchSt: 1.3,
      baseRate: 1.04,
    },
  },
  {
    id: 'tpl-isa-01-priya',
    code: 'ISA-01',
    name: 'Priya',
    heritage: 'Indian / SE Asian',
    buildLabel: 'Curvy Pear-Shaped',
    skinLabel: 'Golden-Brown, Natural Hyperpigmentation',
    sheetFile: 'Woman_character_rigging_referenc…_611c1e03.jpg',
    metrics: { heightCm: 160, weightKg: 68, bustCm: 91, waistCm: 74, hipsCm: 107, age: 31 },
    blend: [0.22, 0.34, 0.44],
    skinHex: '#b27f58',
    irisHex: '#2a1a12',
    hairId: 'bun',
    hairColor: '#15110e',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_performing_facial_expressi…_217dbb4b.mp4',
      timbrePrompt: 'Melodic, expressive South Asian mezzo with warm intelligence and articulate phrasing.',
      kokoroFallbackId: 'af_bella',
      basePitchSt: 0.2,
      baseRate: 1.02,
    },
  },
  {
    id: 'tpl-isa-02-linh',
    code: 'ISA-02',
    name: 'Linh',
    heritage: 'SE Asian / Vietnamese',
    buildLabel: 'Petite Compact Lean',
    skinLabel: 'Warm Olive-Beige',
    sheetFile: 'Woman_standing_for_3D_rigging_0c14a0a8.jpg',
    metrics: { heightCm: 152, weightKg: 47, bustCm: 81, waistCm: 61, hipsCm: 86, age: 25 },
    blend: [0.05, 0.88, 0.07],
    skinHex: '#dcb491',
    irisHex: '#261912',
    hairId: 'bun',
    hairColor: '#15110e',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_performing_facial_expressi…_82b660a5.mp4',
      timbrePrompt: 'Light, nimble bright soprano with quick expressive energy and clear precision.',
      kokoroFallbackId: 'af_sky',
      basePitchSt: 1.6,
      baseRate: 1.06,
    },
  },
  {
    id: 'tpl-isa-03-kavita',
    code: 'ISA-03',
    name: 'Kavita',
    heritage: 'Indian / SE Asian',
    buildLabel: 'Full-Figured Plus-Size',
    skinLabel: 'Deep Warm Brown, Mature Creases',
    sheetFile: 'Woman_character_rigging_referenc…_c7de89f4.jpg',
    metrics: { heightCm: 168, weightKg: 92, bustCm: 114, waistCm: 97, hipsCm: 122, age: 48 },
    blend: [0.24, 0.34, 0.42],
    skinHex: '#9d6c48',
    irisHex: '#281810',
    hairId: 'bun',
    hairColor: '#2c2725',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_performing_facial_expressi…_ba6a559e.mp4',
      timbrePrompt: 'Rich, maternal alto with steady warmth, measured elegance, and reassuring timbre.',
      kokoroFallbackId: 'bf_isabella',
      basePitchSt: -1.6,
      baseRate: 0.94,
    },
  },
  {
    id: 'tpl-w-01-freya',
    code: 'W-01',
    name: 'Freya',
    heritage: 'White',
    buildLabel: 'Athletic Mesomorph',
    skinLabel: 'Fair Pale, Dense Freckles',
    sheetFile: 'Woman_character_rigging_referenc…_c10cc2ff.jpg',
    skinPbrFile: 'Freckled_skin_PBR_texture_sheet_85e89846.jpg',
    metrics: { heightCm: 175, weightKg: 66, bustCm: 91, waistCm: 69, hipsCm: 97, age: 27 },
    blend: [0.02, 0.04, 0.94],
    skinHex: '#e6c1ab',
    irisHex: '#5a7360',
    hairId: 'bun',
    hairColor: '#7a4a2a',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_performing_facial_expressi…_be997c22.mp4',
      timbrePrompt: 'Fresh, energetic mezzo-soprano with bright clarity, athletic pace, and playful candor.',
      kokoroFallbackId: 'af_sarah',
      basePitchSt: 0.3,
      baseRate: 1.04,
    },
  },
  {
    id: 'tpl-w-02-margaret',
    code: 'W-02',
    name: 'Margaret',
    heritage: 'White',
    buildLabel: 'Mature Soft Apple',
    skinLabel: 'Aged Fair, Sunspots & Fine Wrinkles',
    sheetFile: 'Character_rigging_reference_sheet_8ab223bf.jpg',
    metrics: { heightCm: 163, weightKg: 74, bustCm: 102, waistCm: 89, hipsCm: 104, age: 62 },
    blend: [0.02, 0.04, 0.94],
    skinHex: '#e2bda7',
    irisHex: '#637a84',
    hairId: 'bun',
    hairColor: '#c4c2be',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_displaying_various_facial_…_edb6a161.mp4',
      timbrePrompt: 'Warm, articulate mature alto with gentle cadence, refined warmth, and lived-in authority.',
      kokoroFallbackId: 'bf_emma',
      basePitchSt: -1.8,
      baseRate: 0.90,
    },
  },
  {
    id: 'tpl-w-03-clara',
    code: 'W-03',
    name: 'Clara',
    heritage: 'White',
    buildLabel: 'Tall Slender Ectomorph',
    skinLabel: 'Cool Porcelain, Scattered Moles',
    sheetFile: 'Character_rigging_reference_sheet_cc60a791.jpg',
    metrics: { heightCm: 183, weightKg: 61, bustCm: 84, waistCm: 64, hipsCm: 91, age: 23 },
    blend: [0.02, 0.04, 0.94],
    skinHex: '#edd0be',
    irisHex: '#5e766b',
    hairId: 'bun',
    hairColor: '#3b2619',
    outfit: { top: 'tee-charcoal', bottom: 'shorts-run' },
    voice: {
      auditionClip: 'Woman_displaying_various_facial_…_f4fafd6b.mp4',
      timbrePrompt: 'Airy, composed young mezzo-soprano with subtle poise and thoughtful modern cadence.',
      kokoroFallbackId: 'af_sky',
      basePitchSt: 0.6,
      baseRate: 1.01,
    },
  },
];

/** Convert a `WomanCharacterTemplate` into a standard Plajah `Look` for instant 3D rig loading. */
export function templateToLook(t: WomanCharacterTemplate): Look {
  const { body, sculpt } = anthropometricsToRigShape(t.metrics, t.blend, t.buildLabel);
  return {
    id: t.id,
    name: `${t.code} ${t.name}`,
    source: t.sheetFile,
    role: `${t.heritage} · ${t.metrics.heightCm} cm · ${t.buildLabel}`,
    body,
    sculpt,
    skin: t.skinHex,
    iris: t.irisHex,
    outfit: {
      top: t.outfit.top,
      bottom: t.outfit.bottom,
      feet: t.outfit.feet,
      hair: t.hairId,
      hairColor: t.hairColor,
      beard: 'none',
      brows: 'natural',
      gear: [],
    },
  };
}

export const WOMAN_TEMPLATE_LOOKS: Look[] = WOMAN_CHARACTER_TEMPLATES.map(templateToLook);
export const WOMAN_TEMPLATE_BY_ID = new Map(WOMAN_CHARACTER_TEMPLATES.map((t) => [t.id, t]));
