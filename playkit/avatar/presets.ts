/**
 * presets.ts — diverse, anatomically sculpted & fully-rigged starter body archetypes, shared by the export
 * pipeline (scripts/avatar/makeBases.ts), Character Designer Body tab, and games.
 *
 * Every archetype defines BOTH macro sliders (`sex`, `age`, `height`, `mass`, `muscle`, `proportions`) AND
 * anatomical body sculpt morphs (`shoulders`, `chest`, `waist`, `hips`, `vShape`, `belly`, `glutes`,
 * `upperArms`, `thighs`, `calves`, `neckWidth`, `neckLength`) — paired with sculpt-aware skeleton fitting
 * (`skeletonFit.ts`), adaptive soft-tissue physics (`softBody.ts`), scaled garment/hair capsules (`dress.ts`),
 * and body-aware arm/leg clearance (`avatarPoser.ts`).
 */
import type { SliderValues } from './bodyContract';

export type BodyPresetGroup = 'Feminine' | 'Masculine' | 'Neutral';

export interface BodyPreset {
  id: string;
  label: string;
  group: BodyPresetGroup;
  summary: string;
  sliders: SliderValues;
  /** Anatomical body sculpt targets (−1..+1, `sculpt.ts` non-face channels). */
  sculpt?: Record<string, number>;
  /** UI silhouette icon scale hint [widthScale, heightScale]. */
  iconScale?: [number, number];
}

export const BODY_PRESETS: BodyPreset[] = [
  // ── Feminine Body Archetypes ────────────────────────────────────────────────────────────────────────────
  {
    id: 'f-petite',
    label: 'Petite',
    group: 'Feminine',
    summary: 'Shorter, delicate frame',
    sliders: { sex: 0, age: 24, height: 0.22, mass: 0.22, muscle: 0.36, proportions: 0.56 },
    sculpt: { shoulders: -0.32, waist: -0.26, hips: -0.18, chest: -0.16, upperArms: -0.24, thighs: -0.22, neckWidth: -0.22 },
    iconScale: [0.84, 0.88],
  },
  {
    id: 'f-adult',
    label: 'Classic',
    group: 'Feminine',
    summary: 'Balanced natural build',
    sliders: { sex: 0, age: 28, height: 0.48, mass: 0.44, muscle: 0.46, proportions: 0.52 },
    sculpt: { waist: -0.12, hips: 0.08, glutes: 0.10 },
    iconScale: [1.0, 0.98],
  },
  {
    id: 'f-slender',
    label: 'Tall & Lean',
    group: 'Feminine',
    summary: 'Long limbs, runner frame',
    sliders: { sex: 0, age: 26, height: 0.80, mass: 0.24, muscle: 0.54, proportions: 0.62 },
    sculpt: { shoulders: -0.06, waist: -0.28, hips: -0.14, upperArms: -0.20, thighs: -0.18, calves: -0.10, neckLength: 0.22 },
    iconScale: [0.88, 1.08],
  },
  {
    id: 'f-athletic',
    label: 'Athletic',
    group: 'Feminine',
    summary: 'Toned sprinter build',
    sliders: { sex: 0, age: 26, height: 0.58, muscle: 0.78, mass: 0.42, proportions: 0.54 },
    sculpt: { shoulders: 0.24, waist: -0.26, hips: 0.08, glutes: 0.32, thighs: 0.24, calves: 0.22, upperArms: 0.20, vShape: 0.18 },
    iconScale: [1.06, 1.02],
  },
  {
    id: 'f-hourglass',
    label: 'Hourglass',
    group: 'Feminine',
    summary: 'Defined waist & curves',
    sliders: { sex: 0, age: 27, height: 0.50, mass: 0.52, muscle: 0.48, proportions: 0.54 },
    sculpt: { chest: 0.48, waist: -0.50, hips: 0.56, glutes: 0.55, thighs: 0.34, belly: -0.18 },
    iconScale: [1.14, 0.98],
  },
  {
    id: 'f-pear',
    label: 'Curvy / Pear',
    group: 'Feminine',
    summary: 'Full hips & lower curve',
    sliders: { sex: 0, age: 29, height: 0.46, mass: 0.60, muscle: 0.42, proportions: 0.50 },
    sculpt: { shoulders: -0.26, chest: 0.10, waist: -0.26, hips: 0.74, glutes: 0.68, thighs: 0.58, calves: 0.24 },
    iconScale: [1.18, 0.96],
  },
  {
    id: 'f-power',
    label: 'Power / Muscular',
    group: 'Feminine',
    summary: 'Strong muscular frame',
    sliders: { sex: 0.06, age: 29, height: 0.64, mass: 0.58, muscle: 0.94, proportions: 0.54 },
    sculpt: { shoulders: 0.46, chest: 0.22, waist: -0.14, hips: 0.18, glutes: 0.48, upperArms: 0.52, thighs: 0.52, calves: 0.44, vShape: 0.36, neckWidth: 0.18 },
    iconScale: [1.18, 1.04],
  },
  {
    id: 'f-full',
    label: 'Plus / Full',
    group: 'Feminine',
    summary: 'Soft fuller figure',
    sliders: { sex: 0, age: 36, height: 0.48, mass: 0.80, muscle: 0.38, proportions: 0.48 },
    sculpt: { chest: 0.54, waist: 0.34, belly: 0.34, hips: 0.58, glutes: 0.54, thighs: 0.52, upperArms: 0.38, calves: 0.30 },
    iconScale: [1.30, 0.98],
  },
  {
    id: 'f-heavy',
    label: 'Heavyweight',
    group: 'Feminine',
    summary: 'Broad plus-size build',
    sliders: { sex: 0, age: 40, height: 0.54, mass: 0.96, muscle: 0.44, proportions: 0.46 },
    sculpt: { shoulders: 0.28, chest: 0.68, waist: 0.58, belly: 0.54, hips: 0.74, glutes: 0.68, thighs: 0.70, upperArms: 0.58, calves: 0.48, neckWidth: 0.28 },
    iconScale: [1.44, 1.00],
  },
  {
    id: 'f-elder',
    label: 'Elder',
    group: 'Feminine',
    summary: 'Mature natural frame',
    sliders: { sex: 0, age: 70, height: 0.38, mass: 0.50, muscle: 0.32, proportions: 0.48 },
    sculpt: { shoulders: -0.14, waist: 0.16, belly: 0.18, hips: 0.16, upperArms: -0.06 },
    iconScale: [0.96, 0.92],
  },

  // ── Masculine Body Archetypes ───────────────────────────────────────────────────────────────────────────
  {
    id: 'm-slim',
    label: 'Slim / Lean',
    group: 'Masculine',
    summary: 'Narrow ectomorph build',
    sliders: { sex: 1, age: 23, height: 0.62, mass: 0.20, muscle: 0.36, proportions: 0.56 },
    sculpt: { shoulders: -0.26, chest: -0.24, waist: -0.28, hips: -0.22, upperArms: -0.32, thighs: -0.26, neckWidth: -0.20 },
    iconScale: [0.86, 1.02],
  },
  {
    id: 'm-adult',
    label: 'Classic',
    group: 'Masculine',
    summary: 'Balanced natural frame',
    sliders: { sex: 1, age: 28, height: 0.56, mass: 0.48, muscle: 0.52, proportions: 0.52 },
    sculpt: { shoulders: 0.10, vShape: 0.12 },
    iconScale: [1.02, 1.02],
  },
  {
    id: 'm-tall',
    label: 'Tall Athletic',
    group: 'Masculine',
    summary: 'Long frame, lean muscle',
    sliders: { sex: 1, age: 27, height: 0.88, mass: 0.44, muscle: 0.68, proportions: 0.60 },
    sculpt: { shoulders: 0.28, chest: 0.18, waist: -0.22, vShape: 0.38, upperArms: 0.22, thighs: 0.16, neckLength: 0.18 },
    iconScale: [1.04, 1.12],
  },
  {
    id: 'm-athletic',
    label: 'Athletic / V-Taper',
    group: 'Masculine',
    summary: 'Broad shoulders, lean core',
    sliders: { sex: 1, age: 26, height: 0.62, muscle: 0.80, mass: 0.48, proportions: 0.54 },
    sculpt: { shoulders: 0.44, chest: 0.36, waist: -0.28, vShape: 0.56, upperArms: 0.38, thighs: 0.32, calves: 0.28, glutes: 0.20 },
    iconScale: [1.14, 1.04],
  },
  {
    id: 'm-bodybuilder',
    label: 'Bodybuilder',
    group: 'Masculine',
    summary: 'Heavy sculpted physique',
    sliders: { sex: 1, age: 30, height: 0.66, muscle: 0.98, mass: 0.64, proportions: 0.54 },
    sculpt: { shoulders: 0.72, chest: 0.64, waist: -0.18, vShape: 0.76, upperArms: 0.76, thighs: 0.62, calves: 0.56, glutes: 0.38, neckWidth: 0.42 },
    iconScale: [1.32, 1.04],
  },
  {
    id: 'm-stocky',
    label: 'Stocky / Compact',
    group: 'Masculine',
    summary: 'Shorter, dense powerhouse',
    sliders: { sex: 1, age: 33, height: 0.28, mass: 0.66, muscle: 0.72, proportions: 0.46 },
    sculpt: { shoulders: 0.38, chest: 0.42, waist: 0.22, hips: 0.22, upperArms: 0.42, thighs: 0.44, calves: 0.48, neckWidth: 0.38, neckLength: -0.22 },
    iconScale: [1.22, 0.88],
  },
  {
    id: 'm-full',
    label: 'Full / Dad Bod',
    group: 'Masculine',
    summary: 'Relaxed fuller torso',
    sliders: { sex: 1, age: 42, height: 0.56, mass: 0.80, muscle: 0.42, proportions: 0.48 },
    sculpt: { chest: 0.34, waist: 0.46, belly: 0.52, hips: 0.36, thighs: 0.36, upperArms: 0.28, neckWidth: 0.24 },
    iconScale: [1.30, 1.02],
  },
  {
    id: 'm-heavy',
    label: 'Heavyweight',
    group: 'Masculine',
    summary: 'Big & tall powerhouse',
    sliders: { sex: 1, age: 38, height: 0.78, mass: 0.96, muscle: 0.58, proportions: 0.48 },
    sculpt: { shoulders: 0.56, chest: 0.64, waist: 0.62, belly: 0.64, hips: 0.58, glutes: 0.44, thighs: 0.64, upperArms: 0.62, calves: 0.52, neckWidth: 0.48 },
    iconScale: [1.46, 1.08],
  },
  {
    id: 'm-elder',
    label: 'Elder',
    group: 'Masculine',
    summary: 'Mature natural build',
    sliders: { sex: 1, age: 70, height: 0.46, mass: 0.54, muscle: 0.34, proportions: 0.48 },
    sculpt: { shoulders: -0.10, waist: 0.22, belly: 0.28, upperArms: -0.12 },
    iconScale: [0.98, 0.96],
  },

  // ── Neutral / Androgynous Body Archetypes ───────────────────────────────────────────────────────────────
  {
    id: 'n-balanced',
    label: 'Androgynous',
    group: 'Neutral',
    summary: 'Balanced neutral frame',
    sliders: { sex: 0.5, age: 25, height: 0.54, mass: 0.38, muscle: 0.50, proportions: 0.54 },
    sculpt: { shoulders: 0.04, waist: -0.14, hips: -0.04, chest: -0.12 },
    iconScale: [0.96, 1.00],
  },
  {
    id: 'n-athletic',
    label: 'Neutral Athletic',
    group: 'Neutral',
    summary: 'Lean sculpted androgynous',
    sliders: { sex: 0.5, age: 26, height: 0.66, mass: 0.42, muscle: 0.76, proportions: 0.56 },
    sculpt: { shoulders: 0.28, waist: -0.24, hips: -0.06, vShape: 0.32, upperArms: 0.26, thighs: 0.22, calves: 0.22 },
    iconScale: [1.06, 1.04],
  },
];

export const BODY_PRESET_BY_ID = new Map(BODY_PRESETS.map((p) => [p.id, p]));
