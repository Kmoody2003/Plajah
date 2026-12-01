// The shared material library for code-built parts. Plain PBR numbers (base colour, roughness, metalness,
// emissive) map 1:1 onto glTF pbrMetallicRoughness and onto MeshStandardNodeMaterial, so the same entry renders
// in a WebGL game, a WebGPU/TSL game and any glTF viewer. `look` names an optional TSL detail layer
// (./tsl.ts) that games on three/webgpu add on top; the GLB carries the plain values.
//
// Textures: none yet. `texture` is reserved for the KTX2 tiling sets (game_dev_canon: 1k/2k tiers); budgets
// already count it so adding one can't silently blow the iGPU baseline.

export type Look = 'none' | 'runePulse' | 'grain' | 'hammered' | 'weave';

export interface PartMaterial {
  id: string;
  label: string;
  color: number;
  roughness: number;
  metalness: number;
  emissive?: number;
  emissiveIntensity?: number;
  opacity?: number;
  look?: Look;
  /** Reserved: a tiling KTX2 set and its edge size in px. */
  texture?: { set: string; size: number };
}

const M = (id: string, label: string, color: number, roughness: number, metalness: number, extra: Partial<PartMaterial> = {}): PartMaterial =>
  ({ id, label, color, roughness, metalness, ...extra });

const LIBRARY: PartMaterial[] = [
  M('steel', 'Bright steel', 0xc9ced6, 0.28, 1, { look: 'hammered' }),
  M('darksteel', 'Blackened steel', 0x3a3d44, 0.42, 1, { look: 'hammered' }),
  M('iron', 'Wrought iron', 0x4b4a48, 0.62, 0.9),
  M('bronze', 'Bronze', 0xb07a3c, 0.38, 1),
  M('gold', 'Gilt', 0xe0b25a, 0.3, 1),
  M('silver', 'Silver', 0xdfe3ea, 0.22, 1),
  M('bone', 'Bone', 0xe6dcc4, 0.58, 0, { look: 'grain' }),
  M('wood_dark', 'Dark wood', 0x4a2f1c, 0.7, 0, { look: 'grain' }),
  M('wood_light', 'Pale wood', 0x9a7350, 0.66, 0, { look: 'grain' }),
  M('leather', 'Leather wrap', 0x3b2618, 0.78, 0, { look: 'weave' }),
  M('cloth', 'Cloth', 0x2b2b36, 0.92, 0, { look: 'weave' }),
  M('string', 'Bowstring', 0xd8d2c0, 0.8, 0),
  M('glass', 'Lantern glass', 0xf4e9cf, 0.12, 0, { opacity: 0.45, emissive: 0xffc46b, emissiveIntensity: 0.6 }),
  M('flame', 'Flame core', 0xffb347, 0.5, 0, { emissive: 0xff9a2e, emissiveIntensity: 3 }),
  M('stone', 'Worked stone', 0x6f6c66, 0.85, 0),
];
export const MATERIALS: Record<string, PartMaterial> = Object.fromEntries(LIBRARY.map(m => [m.id, m]));

/**
 * Palettes pick the metal, trim and glow for a part. The vessel palettes take their glow from each vessel's
 * primaryColor in games/rift-realm/src/vessels.ts (game data, not new canon); `plain` has no glow.
 */
export interface Palette { id: string; label: string; metal: string; trim: string; glow: number; gem: number }

export const PALETTES: Record<string, Palette> = {
  plain: { id: 'plain', label: 'Plain', metal: 'steel', trim: 'iron', glow: 0x9aa4b2, gem: 0x6a7280 },
  stalker: { id: 'stalker', label: 'Void Stalker', metal: 'darksteel', trim: 'silver', glow: 0xd946ef, gem: 0x38bdf8 },
  aegis: { id: 'aegis', label: 'Aegis Automaton', metal: 'steel', trim: 'gold', glow: 0x38bdf8, gem: 0xf59e0b },
  seraph: { id: 'seraph', label: 'Seraph-9', metal: 'silver', trim: 'gold', glow: 0xfbbf24, gem: 0xa855f7 },
  sylva: { id: 'sylva', label: 'Sylva', metal: 'bronze', trim: 'wood_dark', glow: 0xf59e0b, gem: 0x4ade80 },
  pyre: { id: 'pyre', label: 'Pyre', metal: 'iron', trim: 'bronze', glow: 0xf97316, gem: 0x38bdf8 },
};

/** The two palette-made materials: the glowing inlay and the gem. Ids are stable per palette. */
export function paletteMaterials(p: Palette): PartMaterial[] {
  return [
    M(`glow_${p.id}`, `${p.label} glow`, p.glow, 0.35, 0, { emissive: p.glow, emissiveIntensity: p.id === 'plain' ? 0 : 2.2, look: 'runePulse' }),
    M(`gem_${p.id}`, `${p.label} gem`, p.gem, 0.08, 0.1, { emissive: p.gem, emissiveIntensity: 0.8 }),
  ];
}

export function resolveMaterial(id: string): PartMaterial | undefined {
  if (MATERIALS[id]) return MATERIALS[id];
  const m = id.match(/^(glow|gem)_(\w+)$/);
  const p = m && PALETTES[m[2]];
  return p ? paletteMaterials(p).find(x => x.id === id) : undefined;
}

export const hexColor = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
/** sRGB 0xRRGGBB → linear floats (glTF factors are linear). */
export function linear(c: number): [number, number, number] {
  const f = (v: number) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return [f((c >> 16) & 255), f((c >> 8) & 255), f(c & 255)];
}
