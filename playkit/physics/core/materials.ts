// playkit/physics/core/materials.ts
//
// Step 0: Unified Material Record linking mechanics, particles, sound, and visual materials
// (`playkit/materials/texgen.ts`). Numeric IDs and mechanical/acoustic constants mirror
// `rust/plajah-physics/src/material.rs` identically.

import type { MaterialId as VisualMaterialId } from '../../materials/texgen';

export type PhysicsMaterialId = number;

export type FailureMode = 'bend' | 'shatter' | 'splinter' | 'crumble' | 'tear';
export const FAILURE_MODE_CODE: Record<FailureMode, number> = {
  bend: 0,
  shatter: 1,
  splinter: 2,
  crumble: 3,
  tear: 4,
};

export type ParticleCue = 'none' | 'spark' | 'dust' | 'chip' | 'splinter' | 'spray' | 'smoke';
export const PARTICLE_CUE_CODE: Record<ParticleCue, number> = {
  none: 0,
  spark: 1,
  dust: 2,
  chip: 3,
  splinter: 4,
  spray: 5,
  smoke: 6,
};

/** Maps 1:1 to `rust/plajah-audio/src/modal.rs` Material enum. */
export type ModalMaterialKind = 'bronze' | 'glass' | 'iron' | 'wood' | 'skin' | 'air';
export const MODAL_MATERIAL_CODE: Record<ModalMaterialKind, number> = {
  bronze: 0,
  glass: 1,
  iron: 2,
  wood: 3,
  skin: 4,
  air: 5,
};

export interface MaterialMechanics {
  /** kg/m^3 */
  density: number;
  /** Relative stiffness (GPa) */
  stiffness: number;
  /** Coulomb friction coefficient */
  friction: number;
  /** Bounce / restitution (0..1) */
  restitution: number;
  /** Yield / denting impulse density (N*s / m^2) */
  yieldStrength: number;
  /** Bond fracture impulse density (N*s / m^2) */
  fractureStrength: number;
  failureMode: FailureMode;
}

export interface MaterialParticles {
  onHit: ParticleCue;
  onScrape: ParticleCue;
  onBurn: ParticleCue;
  intensity: number;
  tintRgb: number;
}

export interface MaterialSound {
  modalMaterial: ModalMaterialKind;
  ringDecay: number;
  pitchScale: number;
  scrapeRoughness: number;
  absorption: number;
  reflection: number;
  transmission: number;
}

export interface MaterialRecord {
  id: PhysicsMaterialId;
  key: string;
  mechanics: MaterialMechanics;
  particles: MaterialParticles;
  sound: MaterialSound;
  /** Link to `playkit/materials` visual material set, when one exists. */
  visualMaterialId: VisualMaterialId | null;
}

export const MAT_STONE = 0;
export const MAT_STEEL = 1;
export const MAT_ALUMINIUM = 2;
export const MAT_GLASS = 3;
export const MAT_BRICK = 4;
export const MAT_CONCRETE = 5;
export const MAT_ASPHALT = 6;
export const MAT_OAK = 7;
export const MAT_WOOD = 8;
export const MAT_LIMESTONE = 9;
export const MAT_STUCCO = 10;
export const MAT_SLATE = 11;
export const MAT_RUBBER = 12;
export const MAT_SKIN = 13;
export const MAT_CLOTH = 14;
export const MAT_WATER = 15;
export const MAT_ICE = 16;
export const MAT_GRASS = 17;
export const MAT_MUD = 18;
export const MAT_BRONZE = 19;

export const BUILTIN_MATERIALS: readonly MaterialRecord[] = [
  {
    id: MAT_STONE, key: 'stone', visualMaterialId: 'cast_stone',
    mechanics: { density: 2450, stiffness: 45, friction: 0.72, restitution: 0.14, yieldStrength: 1800, fractureStrength: 5200, failureMode: 'crumble' },
    particles: { onHit: 'chip', onScrape: 'dust', onBurn: 'smoke', intensity: 0.9, tintRgb: 0x9b978e },
    sound: { modalMaterial: 'iron', ringDecay: 0.18, pitchScale: 0.82, scrapeRoughness: 0.82, absorption: 0.08, reflection: 0.86, transmission: 0.06 },
  },
  {
    id: MAT_STEEL, key: 'steel', visualMaterialId: 'metal_dark',
    mechanics: { density: 7850, stiffness: 205, friction: 0.48, restitution: 0.28, yieldStrength: 6500, fractureStrength: 24000, failureMode: 'bend' },
    particles: { onHit: 'spark', onScrape: 'spark', onBurn: 'smoke', intensity: 1.25, tintRgb: 0xffbb55 },
    sound: { modalMaterial: 'iron', ringDecay: 0.85, pitchScale: 1.18, scrapeRoughness: 0.45, absorption: 0.04, reflection: 0.92, transmission: 0.04 },
  },
  {
    id: MAT_ALUMINIUM, key: 'aluminium', visualMaterialId: 'metal_alu',
    mechanics: { density: 2700, stiffness: 70, friction: 0.45, restitution: 0.30, yieldStrength: 3600, fractureStrength: 14000, failureMode: 'bend' },
    particles: { onHit: 'spark', onScrape: 'chip', onBurn: 'smoke', intensity: 1.0, tintRgb: 0xd8e2ec },
    sound: { modalMaterial: 'iron', ringDecay: 0.72, pitchScale: 1.38, scrapeRoughness: 0.35, absorption: 0.05, reflection: 0.89, transmission: 0.06 },
  },
  {
    id: MAT_GLASS, key: 'glass', visualMaterialId: 'glass',
    mechanics: { density: 2500, stiffness: 72, friction: 0.32, restitution: 0.22, yieldStrength: 220, fractureStrength: 520, failureMode: 'shatter' },
    particles: { onHit: 'chip', onScrape: 'chip', onBurn: 'none', intensity: 1.5, tintRgb: 0xcce8f4 },
    sound: { modalMaterial: 'glass', ringDecay: 0.95, pitchScale: 1.65, scrapeRoughness: 0.12, absorption: 0.06, reflection: 0.72, transmission: 0.22 },
  },
  {
    id: MAT_BRICK, key: 'brick', visualMaterialId: 'brick_red',
    mechanics: { density: 1920, stiffness: 18, friction: 0.78, restitution: 0.12, yieldStrength: 950, fractureStrength: 2800, failureMode: 'crumble' },
    particles: { onHit: 'dust', onScrape: 'dust', onBurn: 'smoke', intensity: 1.2, tintRgb: 0xa85840 },
    sound: { modalMaterial: 'iron', ringDecay: 0.14, pitchScale: 0.92, scrapeRoughness: 0.90, absorption: 0.12, reflection: 0.78, transmission: 0.10 },
  },
  {
    id: MAT_CONCRETE, key: 'concrete', visualMaterialId: 'concrete',
    mechanics: { density: 2400, stiffness: 32, friction: 0.76, restitution: 0.12, yieldStrength: 1600, fractureStrength: 4800, failureMode: 'crumble' },
    particles: { onHit: 'dust', onScrape: 'dust', onBurn: 'smoke', intensity: 1.15, tintRgb: 0xb2b0a8 },
    sound: { modalMaterial: 'iron', ringDecay: 0.16, pitchScale: 0.76, scrapeRoughness: 0.85, absorption: 0.09, reflection: 0.85, transmission: 0.06 },
  },
  {
    id: MAT_ASPHALT, key: 'asphalt', visualMaterialId: 'asphalt',
    mechanics: { density: 2320, stiffness: 14, friction: 0.88, restitution: 0.10, yieldStrength: 1200, fractureStrength: 3400, failureMode: 'crumble' },
    particles: { onHit: 'chip', onScrape: 'spark', onBurn: 'smoke', intensity: 0.95, tintRgb: 0x3d3e42 },
    sound: { modalMaterial: 'iron', ringDecay: 0.11, pitchScale: 0.70, scrapeRoughness: 0.92, absorption: 0.16, reflection: 0.78, transmission: 0.06 },
  },
  {
    id: MAT_OAK, key: 'oak', visualMaterialId: 'wood_paint',
    mechanics: { density: 740, stiffness: 12.5, friction: 0.62, restitution: 0.24, yieldStrength: 1100, fractureStrength: 3200, failureMode: 'splinter' },
    particles: { onHit: 'splinter', onScrape: 'dust', onBurn: 'smoke', intensity: 1.1, tintRgb: 0x8f6741 },
    sound: { modalMaterial: 'wood', ringDecay: 0.28, pitchScale: 1.0, scrapeRoughness: 0.60, absorption: 0.18, reflection: 0.64, transmission: 0.18 },
  },
  {
    id: MAT_WOOD, key: 'wood', visualMaterialId: 'bark',
    mechanics: { density: 580, stiffness: 9.5, friction: 0.65, restitution: 0.22, yieldStrength: 750, fractureStrength: 2100, failureMode: 'splinter' },
    particles: { onHit: 'splinter', onScrape: 'dust', onBurn: 'smoke', intensity: 1.15, tintRgb: 0xa67b52 },
    sound: { modalMaterial: 'wood', ringDecay: 0.24, pitchScale: 1.06, scrapeRoughness: 0.68, absorption: 0.22, reflection: 0.56, transmission: 0.22 },
  },
  {
    id: MAT_LIMESTONE, key: 'limestone', visualMaterialId: 'limestone',
    mechanics: { density: 2300, stiffness: 36, friction: 0.74, restitution: 0.14, yieldStrength: 1450, fractureStrength: 4200, failureMode: 'crumble' },
    particles: { onHit: 'dust', onScrape: 'dust', onBurn: 'smoke', intensity: 1.05, tintRgb: 0xd2c8b4 },
    sound: { modalMaterial: 'iron', ringDecay: 0.19, pitchScale: 0.85, scrapeRoughness: 0.78, absorption: 0.10, reflection: 0.83, transmission: 0.07 },
  },
  {
    id: MAT_STUCCO, key: 'stucco', visualMaterialId: 'stucco',
    mechanics: { density: 1750, stiffness: 12, friction: 0.75, restitution: 0.10, yieldStrength: 520, fractureStrength: 1450, failureMode: 'crumble' },
    particles: { onHit: 'dust', onScrape: 'dust', onBurn: 'smoke', intensity: 1.35, tintRgb: 0xddd4c4 },
    sound: { modalMaterial: 'wood', ringDecay: 0.12, pitchScale: 0.88, scrapeRoughness: 0.88, absorption: 0.18, reflection: 0.66, transmission: 0.16 },
  },
  {
    id: MAT_SLATE, key: 'slate', visualMaterialId: 'slate',
    mechanics: { density: 2720, stiffness: 55, friction: 0.64, restitution: 0.18, yieldStrength: 900, fractureStrength: 2400, failureMode: 'shatter' },
    particles: { onHit: 'chip', onScrape: 'dust', onBurn: 'smoke', intensity: 1.15, tintRgb: 0x4e5660 },
    sound: { modalMaterial: 'glass', ringDecay: 0.34, pitchScale: 1.24, scrapeRoughness: 0.62, absorption: 0.07, reflection: 0.85, transmission: 0.08 },
  },
  {
    id: MAT_RUBBER, key: 'rubber', visualMaterialId: 'roof_membrane',
    mechanics: { density: 1150, stiffness: 0.08, friction: 1.05, restitution: 0.52, yieldStrength: 1400, fractureStrength: 4500, failureMode: 'tear' },
    particles: { onHit: 'dust', onScrape: 'smoke', onBurn: 'smoke', intensity: 0.85, tintRgb: 0x24262a },
    sound: { modalMaterial: 'skin', ringDecay: 0.09, pitchScale: 0.58, scrapeRoughness: 0.72, absorption: 0.45, reflection: 0.35, transmission: 0.20 },
  },
  {
    id: MAT_SKIN, key: 'skin', visualMaterialId: null,
    mechanics: { density: 1050, stiffness: 0.02, friction: 0.58, restitution: 0.15, yieldStrength: 600, fractureStrength: 1800, failureMode: 'tear' },
    particles: { onHit: 'none', onScrape: 'none', onBurn: 'smoke', intensity: 0.0, tintRgb: 0xd2a084 },
    sound: { modalMaterial: 'skin', ringDecay: 0.08, pitchScale: 0.62, scrapeRoughness: 0.30, absorption: 0.55, reflection: 0.20, transmission: 0.25 },
  },
  {
    id: MAT_CLOTH, key: 'cloth', visualMaterialId: 'canvas',
    mechanics: { density: 350, stiffness: 0.05, friction: 0.68, restitution: 0.05, yieldStrength: 260, fractureStrength: 700, failureMode: 'tear' },
    particles: { onHit: 'dust', onScrape: 'none', onBurn: 'smoke', intensity: 0.4, tintRgb: 0xc8c0b2 },
    sound: { modalMaterial: 'air', ringDecay: 0.05, pitchScale: 0.50, scrapeRoughness: 0.40, absorption: 0.68, reflection: 0.08, transmission: 0.24 },
  },
  {
    id: MAT_WATER, key: 'water', visualMaterialId: null,
    mechanics: { density: 1000, stiffness: 2.2, friction: 0.05, restitution: 0.0, yieldStrength: 10, fractureStrength: 20, failureMode: 'tear' },
    particles: { onHit: 'spray', onScrape: 'spray', onBurn: 'smoke', intensity: 1.6, tintRgb: 0x9cd0e8 },
    sound: { modalMaterial: 'air', ringDecay: 0.22, pitchScale: 0.75, scrapeRoughness: 0.10, absorption: 0.05, reflection: 0.80, transmission: 0.15 },
  },
  {
    id: MAT_ICE, key: 'ice', visualMaterialId: 'glass',
    mechanics: { density: 917, stiffness: 9.0, friction: 0.06, restitution: 0.18, yieldStrength: 380, fractureStrength: 950, failureMode: 'shatter' },
    particles: { onHit: 'chip', onScrape: 'spray', onBurn: 'spray', intensity: 1.35, tintRgb: 0xdceffa },
    sound: { modalMaterial: 'glass', ringDecay: 0.55, pitchScale: 1.45, scrapeRoughness: 0.15, absorption: 0.08, reflection: 0.78, transmission: 0.14 },
  },
  {
    id: MAT_GRASS, key: 'grass', visualMaterialId: 'leaf',
    mechanics: { density: 1350, stiffness: 0.4, friction: 0.78, restitution: 0.08, yieldStrength: 320, fractureStrength: 800, failureMode: 'crumble' },
    particles: { onHit: 'dust', onScrape: 'dust', onBurn: 'smoke', intensity: 0.8, tintRgb: 0x5a7a3c },
    sound: { modalMaterial: 'skin', ringDecay: 0.06, pitchScale: 0.52, scrapeRoughness: 0.75, absorption: 0.62, reflection: 0.22, transmission: 0.16 },
  },
  {
    id: MAT_MUD, key: 'mud', visualMaterialId: 'brick_brown',
    mechanics: { density: 1650, stiffness: 0.15, friction: 0.52, restitution: 0.02, yieldStrength: 120, fractureStrength: 300, failureMode: 'crumble' },
    particles: { onHit: 'spray', onScrape: 'spray', onBurn: 'smoke', intensity: 1.1, tintRgb: 0x5c4430 },
    sound: { modalMaterial: 'skin', ringDecay: 0.05, pitchScale: 0.42, scrapeRoughness: 0.55, absorption: 0.65, reflection: 0.20, transmission: 0.15 },
  },
  {
    id: MAT_BRONZE, key: 'bronze', visualMaterialId: 'metal_alu',
    mechanics: { density: 8800, stiffness: 115, friction: 0.44, restitution: 0.30, yieldStrength: 5200, fractureStrength: 19000, failureMode: 'bend' },
    particles: { onHit: 'spark', onScrape: 'spark', onBurn: 'smoke', intensity: 1.1, tintRgb: 0xd8a24a },
    sound: { modalMaterial: 'bronze', ringDecay: 1.45, pitchScale: 1.05, scrapeRoughness: 0.38, absorption: 0.03, reflection: 0.93, transmission: 0.04 },
  },
];

const KEY_TO_ID = new Map<string, PhysicsMaterialId>();
const REGISTRY: MaterialRecord[] = [];

function initDefaults(): void {
  REGISTRY.length = 0;
  KEY_TO_ID.clear();
  for (const m of BUILTIN_MATERIALS) {
    REGISTRY.push(m);
    KEY_TO_ID.set(m.key, m.id);
  }
  // Aliases covering `playkit/materials/texgen.ts` and `playkit/physics/runtime.ts` surface tags
  const aliases: Record<string, PhysicsMaterialId> = {
    metal: MAT_STEEL,
    metal_dark: MAT_STEEL,
    metal_alu: MAT_ALUMINIUM,
    aluminum: MAT_ALUMINIUM,
    iron: MAT_STEEL,
    flesh: MAT_SKIN,
    cast_stone: MAT_STONE,
    brick_red: MAT_BRICK,
    brick_buff: MAT_BRICK,
    brick_brown: MAT_BRICK,
    concrete_sidewalk: MAT_CONCRETE,
    wood_paint: MAT_OAK,
    bark: MAT_WOOD,
    timber: MAT_OAK,
    canvas: MAT_CLOTH,
    fabric: MAT_CLOTH,
    leaf: MAT_GRASS,
    earth: MAT_GRASS,
    dirt: MAT_GRASS,
    roof_membrane: MAT_RUBBER,
  };
  for (const [alias, id] of Object.entries(aliases)) {
    KEY_TO_ID.set(alias, id);
  }
}

initDefaults();

export function getMaterialRecord(idOrKey: PhysicsMaterialId | string): MaterialRecord {
  if (typeof idOrKey === 'number') {
    return REGISTRY[idOrKey] ?? REGISTRY[MAT_STONE];
  }
  const id = KEY_TO_ID.get(idOrKey.toLowerCase());
  return id !== undefined ? REGISTRY[id] : REGISTRY[MAT_STONE];
}

export function resolveMaterialId(idOrKey?: PhysicsMaterialId | string): PhysicsMaterialId {
  if (idOrKey === undefined) return MAT_STONE;
  if (typeof idOrKey === 'number') return idOrKey >= 0 && idOrKey < REGISTRY.length ? idOrKey : MAT_STONE;
  return KEY_TO_ID.get(idOrKey.toLowerCase()) ?? MAT_STONE;
}

export function registerMaterialRecord(spec: Omit<MaterialRecord, 'id'> & { id?: PhysicsMaterialId }): MaterialRecord {
  const existingId = spec.id ?? KEY_TO_ID.get(spec.key.toLowerCase());
  const id = existingId !== undefined && existingId < REGISTRY.length ? existingId : REGISTRY.length;
  const rec: MaterialRecord = { ...spec, id };
  REGISTRY[id] = rec;
  KEY_TO_ID.set(rec.key.toLowerCase(), id);
  return rec;
}

export function allMaterialRecords(): readonly MaterialRecord[] {
  return REGISTRY;
}

export function combineMaterialFriction(muA: number, muB: number): number {
  return Math.fround(Math.sqrt(Math.fround(Math.max(0, muA) * Math.max(0, muB))));
}

export function combineMaterialRestitution(eA: number, eB: number): number {
  return Math.fround(Math.min(1, Math.max(0, Math.max(eA, eB))));
}
