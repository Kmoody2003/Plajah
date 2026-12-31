// playkit/parts/photorealArchMaterials.ts
//
// Photoreal v4 Architectural Material Engine for Plajah Ironport (WebGL + WebGPU TSL):
//   - Real 2K photographic PBR texture sets from Apex (/games/apex/tex/bld/tex-shared-*)
//   - TRUE World-Space Metric Triplanar 2K Sampling (zero UV stretching on domes, spires, chamfers, gables & gargoyles!)
//   - Authentic multi-scale architectural weathering: cornice drop-shadow AO, rain-runoff streaks,
//     ashlar stone-block mineral variance, coal-soot street splash, mottled verdigris patina & weathered rooftop ballast
//   - Weathering-driven PBR roughness modulation (matte soot vs rain-washed satin granite/marble/bronze)
//   - 3-Tier City Architectural Night Lighting (O(1) GPU cost, zero extra lights!):
//       * Historic Masonry, 1920s-40s Art Deco, Gothic & Cathedrals: selective warm 2750K tungsten facade uplighting
//       * ~28% Signature Modern Glass/Steel Towers: tasteful architectural LED crown/fin/setback accent strips
//       * ~42% Conservative Corporate Towers: warm-white crown wash + realistic scattered office floors + lit lobbies
//       * ~30% Quiet Residential / Dark-Sky Towers: cozy sparse warm apartment windows & restrained silhouettes
//       * Cathedral Stained Glass: deep dark leaded antique glass by day -> warm candlelit ruby/amber/sapphire by night

import { bootPreviews } from '../stream/bootPreviews';
import * as THREE from 'three';
import * as THREE_GPU from 'three/webgpu';
import {
  sqrt,
  dFdy,
  dFdx,
  abs,
  cameraPosition,
  cameraViewMatrix,
  clamp,
  color,
  dot,
  float,
  floor,
  fract,
  length,
  max,
  min,
  mix,
  normalWorldGeometry,
  normalize,
  positionWorld,
  positionGeometry,
  pow,
  sin,
  smoothstep,
  step,
  texture,
  
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { frameUniform as uniform } from '../render/frameUniform';
import { ACROSS, PANES, acrossStreetTsl, facingLitTsl } from '../render/acrossStreet';
import type { PartMaterial } from './materials';
import type { DesignedLight } from './designedLight';

// Materials with the same shader key share one compiled shader, and with it these nodes. So the value must come from the
// material being drawn: a node tied to the material that built the shader gives its tint to every other one.
// The shadow pass draws with its own material, which has none of these properties; there it reads `own`.
class ArchMaterialReference extends THREE_GPU.MaterialReferenceNode {
  static get type() { return 'ArchMaterialReference'; }
  constructor(property: string, inputType: string, private own: THREE.Material) { super(property, inputType); }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  updateReference(state: any) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return ((this as any).reference = state.material?.pjPhys ? state.material : this.own);
  }
}

export type ArchLightRole = 'heritage' | 'patina' | 'modern_metal' | 'glass' | 'stained' | 'roof_organic' | 'beacon';

export interface PhotorealTexSpec {
  /** Base filename prefix under /games/apex/tex/bld/ (appends _base.jpg, _nrm.jpg, _rgh.jpg) */
  file: string;
  /** Real-world tile span in meters [U, V] */
  tileM: [number, number];
  /** Subtle material tint (sRGB hex) preserving architectural fidelity */
  tint: number;
  roughness: number;
  metalness: number;
  normalScale: number;
  /** Glass mode enables 3D interior room parallax, venetian blinds, per-pane waviness & night offices */
  isGlass?: boolean;
  /** Cathedral stained glass mode enables deep dark leaded lancets & warm candlelit dusk/night glow */
  isStainedGlass?: boolean;
  /** Optional custom Fresnel reflection tint for glass (prevents blue wash on emerald/gold/obsidian glass!) */
  glassReflectTint?: number;
  /** Weathering / rain-streak / street-grime intensity (0..1.25) */
  weatherStrength: number;
  /** Architectural night-lighting & rooftop role */
  role: ArchLightRole;
  /** Skip flat dark rooftop ballast overlay (for pitched slate, terracotta, copper patina, greenery) */
  keepTopColor?: boolean;
  /** Env-map reflection intensity */
  envIntensity: number;
  emissive?: number;
  emissiveIntensity?: number;
}

const ARCH_TEX_MAP: Record<string, PhotorealTexSpec> = {
  // ── Photographic Masonry, Carved Stonework, Timber & Concrete ──
  b_limestone:       { file: 'tex-shared-04-limestone',            tileM: [5.6, 5.6],   tint: 0xf0e7d6, roughness: 0.80, metalness: 0.00, normalScale: 1.25, weatherStrength: 0.96, role: 'heritage', envIntensity: 0.72 },
  b_carved_limestone:{ file: 'tex-shared-04-limestone',            tileM: [4.4, 4.4],   tint: 0xe6dac2, roughness: 0.84, metalness: 0.00, normalScale: 1.55, weatherStrength: 1.12, role: 'heritage', envIntensity: 0.68 },
  b_gothic_stone:    { file: 'tex-shared-24-stone-rubble',         tileM: [3.4, 3.4],   tint: 0xdad0be, roughness: 0.86, metalness: 0.00, normalScale: 1.45, weatherStrength: 1.05, role: 'heritage', envIntensity: 0.66 },
  b_travertine:      { file: 'tex-shared-04-limestone',            tileM: [4.8, 4.8],   tint: 0xeee0c4, roughness: 0.76, metalness: 0.00, normalScale: 1.35, weatherStrength: 0.86, role: 'heritage', envIntensity: 0.78 },
  b_aged_granite:    { file: 'tex-shared-06-granite',              tileM: [4.2, 4.2],   tint: 0x82807c, roughness: 0.72, metalness: 0.04, normalScale: 1.45, weatherStrength: 1.08, role: 'heritage', envIntensity: 0.76 },
  b_cast_stone:      { file: 'tex-shared-04-limestone',            tileM: [4.8, 4.8],   tint: 0xe9dfd0, roughness: 0.82, metalness: 0.00, normalScale: 1.15, weatherStrength: 0.90, role: 'heritage', envIntensity: 0.70 },
  b_marble:          { file: 'tex-shared-05-white-marble',         tileM: [5.4, 5.4],   tint: 0xf4efe6, roughness: 0.44, metalness: 0.03, normalScale: 0.92, weatherStrength: 0.46, role: 'heritage', envIntensity: 1.10 },
  b_sandstone:       { file: 'tex-shared-04-limestone',            tileM: [5.0, 5.0],   tint: 0xe2c496, roughness: 0.78, metalness: 0.00, normalScale: 1.25, weatherStrength: 0.86, role: 'heritage', envIntensity: 0.72 },
  b_granite:         { file: 'tex-shared-06-granite',              tileM: [4.4, 4.4],   tint: 0x8e95a0, roughness: 0.50, metalness: 0.06, normalScale: 1.12, weatherStrength: 0.62, role: 'heritage', envIntensity: 0.96 },
  b_terracotta:      { file: 'tex-shared-10-terracotta',           tileM: [3.8, 3.8],   tint: 0xecd2be, roughness: 0.68, metalness: 0.00, normalScale: 1.32, weatherStrength: 0.84, role: 'heritage', keepTopColor: true, envIntensity: 0.76 },
  b_terracotta_red:  { file: 'tex-shared-10-terracotta',           tileM: [3.5, 3.5],   tint: 0xcf5d44, roughness: 0.62, metalness: 0.05, normalScale: 1.35, weatherStrength: 0.66, role: 'heritage', keepTopColor: true, envIntensity: 0.82 },
  b_tank_wood:       { file: 'tex-shared-18-timber-siding',        tileM: [2.8, 3.4],   tint: 0xb59a80, roughness: 0.86, metalness: 0.00, normalScale: 1.15, weatherStrength: 0.82, role: 'roof_organic', keepTopColor: true, envIntensity: 0.54 },
  b_timber_louver:   { file: 'tex-shared-18-timber-siding',        tileM: [3.4, 3.4],   tint: 0xcc9b6a, roughness: 0.76, metalness: 0.00, normalScale: 1.35, weatherStrength: 0.54, role: 'modern_metal', envIntensity: 0.64 },
  b_brick_red:       { file: 'tex-shared-01-red-brick',            tileM: [3.2, 3.2],   tint: 0xebd8d0, roughness: 0.88, metalness: 0.00, normalScale: 1.45, weatherStrength: 1.06, role: 'heritage', envIntensity: 0.64 },
  b_brick_buff:      { file: 'tex-shared-03-orange-brick',         tileM: [3.2, 3.2],   tint: 0xe6d2b6, roughness: 0.86, metalness: 0.00, normalScale: 1.35, weatherStrength: 0.98, role: 'heritage', envIntensity: 0.66 },
  b_brick_brown:     { file: 'tex-shared-02-weathered-brick',      tileM: [3.2, 3.2],   tint: 0xdcd2ca, roughness: 0.88, metalness: 0.00, normalScale: 1.42, weatherStrength: 1.06, role: 'heritage', envIntensity: 0.64 },
  b_precast:         { file: 'tex-shared-15-concrete-boardformed', tileM: [5.0, 5.0],   tint: 0xe2dcd2, roughness: 0.82, metalness: 0.00, normalScale: 1.18, weatherStrength: 0.86, role: 'heritage', envIntensity: 0.70 },
  b_boardformed:     { file: 'tex-shared-15-concrete-boardformed', tileM: [4.8, 4.8],   tint: 0xd4d0c6, roughness: 0.85, metalness: 0.00, normalScale: 1.25, weatherStrength: 0.94, role: 'heritage', envIntensity: 0.68 },
  b_concrete:        { file: 'tex-shared-16-concrete-weathered',   tileM: [5.6, 5.6],   tint: 0xdad6ce, roughness: 0.88, metalness: 0.00, normalScale: 1.28, weatherStrength: 1.02, role: 'heritage', envIntensity: 0.66 },
  b_foundation:      { file: 'tex-shared-16-concrete-weathered',   tileM: [5.0, 5.0],   tint: 0xbcb8b0, roughness: 0.92, metalness: 0.00, normalScale: 1.15, weatherStrength: 0.75, role: 'roof_organic', envIntensity: 0.55 },
  b_stucco:          { file: 'tex-shared-17-white-stucco',         tileM: [4.6, 4.6],   tint: 0xefe9de, roughness: 0.86, metalness: 0.00, normalScale: 1.05, weatherStrength: 0.76, role: 'heritage', envIntensity: 0.74 },
  b_slate:           { file: 'tex-shared-23-slate-roof',           tileM: [4.2, 4.2],   tint: 0xbac4d0, roughness: 0.70, metalness: 0.05, normalScale: 1.35, weatherStrength: 0.78, role: 'roof_organic', keepTopColor: true, envIntensity: 0.82 },
  b_roof:            { file: 'tex-shared-23-slate-roof',           tileM: [5.2, 5.2],   tint: 0x868c94, roughness: 0.88, metalness: 0.02, normalScale: 0.95, weatherStrength: 0.85, role: 'roof_organic', keepTopColor: true, envIntensity: 0.64 },

  // ── Photographic Architectural Metals & Patinas ──
  b_bronze:          { file: 'tex-shared-12-bronze-metal',         tileM: [3.8, 3.8],   tint: 0xdfc09a, roughness: 0.36, metalness: 0.82, normalScale: 1.05, weatherStrength: 0.48, role: 'heritage', envIntensity: 1.45 },
  b_champagne_metal: { file: 'tex-shared-14-steel-panel',          tileM: [4.6, 4.6],   tint: 0xe2c794, roughness: 0.30, metalness: 0.86, normalScale: 0.85, weatherStrength: 0.28, role: 'modern_metal', envIntensity: 1.65 },
  b_copper_bright:   { file: 'tex-shared-12-bronze-metal',         tileM: [3.8, 3.8],   tint: 0xec9e70, roughness: 0.34, metalness: 0.86, normalScale: 0.95, weatherStrength: 0.38, role: 'modern_metal', keepTopColor: true, envIntensity: 1.55 },
  b_gold_trim:       { file: 'tex-shared-12-bronze-metal',         tileM: [3.8, 3.8],   tint: 0xf4cf76, roughness: 0.28, metalness: 0.88, normalScale: 0.75, weatherStrength: 0.24, role: 'heritage', keepTopColor: true, envIntensity: 1.75 },
  b_copper_patina:   { file: 'tex-shared-04-limestone',            tileM: [5.0, 5.0],   tint: 0x5c9080, roughness: 0.62, metalness: 0.26, normalScale: 1.15, weatherStrength: 0.92, role: 'patina', keepTopColor: true, envIntensity: 0.92 },
  b_gunmetal:        { file: 'tex-shared-14-steel-panel',          tileM: [4.4, 4.4],   tint: 0x56606e, roughness: 0.38, metalness: 0.82, normalScale: 1.00, weatherStrength: 0.44, role: 'modern_metal', envIntensity: 1.35 },
  b_steel_frame:     { file: 'tex-shared-14-steel-panel',          tileM: [4.4, 4.4],   tint: 0xaeb8c6, roughness: 0.40, metalness: 0.82, normalScale: 1.00, weatherStrength: 0.50, role: 'modern_metal', envIntensity: 1.42 },
  b_metal_panel:     { file: 'tex-shared-14-steel-panel',          tileM: [4.8, 4.8],   tint: 0xbac4d0, roughness: 0.38, metalness: 0.78, normalScale: 0.95, weatherStrength: 0.44, role: 'modern_metal', envIntensity: 1.42 },
  b_metal_dark:      { file: 'tex-shared-14-steel-panel',          tileM: [4.4, 4.4],   tint: 0x3b424c, roughness: 0.46, metalness: 0.72, normalScale: 1.00, weatherStrength: 0.52, role: 'roof_organic', envIntensity: 1.15 },
  b_spandrel:        { file: 'tex-shared-14-steel-panel',          tileM: [4.4, 4.4],   tint: 0x8694a4, roughness: 0.36, metalness: 0.74, normalScale: 0.85, weatherStrength: 0.36, role: 'modern_metal', envIntensity: 1.38 },
  b_titanium:        { file: 'tex-shared-14-steel-panel',          tileM: [4.6, 4.6],   tint: 0xe8eef6, roughness: 0.25, metalness: 0.88, normalScale: 0.75, weatherStrength: 0.20, role: 'modern_metal', keepTopColor: true, envIntensity: 1.78 },
  b_alu:             { file: 'tex-shared-14-steel-panel',          tileM: [4.4, 4.4],   tint: 0xe0e8f0, roughness: 0.28, metalness: 0.86, normalScale: 0.78, weatherStrength: 0.24, role: 'modern_metal', envIntensity: 1.68 },

  // ── 8 Distinct Photographic Curtain-Wall Glazings + Cathedral Antique Stained Glass ──
  // Low normalScale keeps architectural plate glass crisp & flat (no orange-peel ripples); physical envIntensity prevents mirror blowout.
  b_glass:           { file: 'tex-shared-07-glass-curtain-blue',     tileM: [12.0, 11.1], tint: 0xaec4d4, glassReflectTint: 0xa2bcd4, roughness: 0.14, metalness: 0.28, normalScale: 0.18, isGlass: true, weatherStrength: 0.10, role: 'glass', envIntensity: 1.05 },
  b_glass_blue:      { file: 'tex-shared-07-glass-curtain-blue',     tileM: [12.0, 11.1], tint: 0x86c0f0, glassReflectTint: 0x82bcf4, roughness: 0.12, metalness: 0.30, normalScale: 0.18, isGlass: true, weatherStrength: 0.08, role: 'glass', envIntensity: 1.12 },
  b_glass_cerulean:  { file: 'tex-shared-08-glass-curtain-cerulean', tileM: [11.2, 11.1], tint: 0x5cd0e8, glassReflectTint: 0x6cd6ee, roughness: 0.12, metalness: 0.30, normalScale: 0.16, isGlass: true, weatherStrength: 0.06, role: 'glass', envIntensity: 1.16 },
  b_glass_emerald:   { file: 'tex-shared-08-glass-curtain-cerulean', tileM: [11.4, 11.1], tint: 0x46c89a, glassReflectTint: 0x58d0a4, roughness: 0.12, metalness: 0.28, normalScale: 0.16, isGlass: true, weatherStrength: 0.06, role: 'glass', envIntensity: 1.12 },
  b_glass_teal:      { file: 'tex-shared-07-glass-curtain-blue',     tileM: [11.0, 11.1], tint: 0x38a2b4, glassReflectTint: 0x46aebc, roughness: 0.12, metalness: 0.30, normalScale: 0.16, isGlass: true, weatherStrength: 0.06, role: 'glass', envIntensity: 1.12 },
  b_glass_warm:      { file: 'tex-shared-09-glass-curtain-bronze',   tileM: [11.8, 11.1], tint: 0xebc086, glassReflectTint: 0xf0c68e, roughness: 0.14, metalness: 0.30, normalScale: 0.18, isGlass: true, weatherStrength: 0.08, role: 'glass', envIntensity: 1.10 },
  b_glass_silver:    { file: 'tex-shared-09-glass-curtain-bronze',   tileM: [10.4, 11.1], tint: 0xe0e8f0, glassReflectTint: 0xeaf2fa, roughness: 0.10, metalness: 0.38, normalScale: 0.14, isGlass: true, weatherStrength: 0.04, role: 'glass', envIntensity: 1.26 },
  b_glass_obsidian:  { file: 'tex-shared-09-glass-curtain-bronze',   tileM: [12.4, 11.1], tint: 0x6e8094, glassReflectTint: 0x8ea2ba, roughness: 0.11, metalness: 0.34, normalScale: 0.16, isGlass: true, weatherStrength: 0.08, role: 'glass', envIntensity: 1.35 },
  b_stained_glass:   { file: 'tex-shared-09-glass-curtain-bronze',   tileM: [6.0, 8.0],   tint: 0x221b18, glassReflectTint: 0x887864, roughness: 0.14, metalness: 0.14, normalScale: 0.55, isStainedGlass: true, weatherStrength: 0.10, role: 'stained', envIntensity: 1.15 },

  // ── Biophilic Sky-Gardens & Illuminated Accents ──
  b_greenery:        { file: 'tex-shared-24-stone-rubble',         tileM: [2.4, 2.4],   tint: 0x367d3d, roughness: 0.88, metalness: 0.00, normalScale: 1.65, weatherStrength: 0.25, role: 'roof_organic', keepTopColor: true, envIntensity: 0.58 },
  b_shop_interior:   { file: 'tex-shared-09-glass-curtain-bronze', tileM: [8.0, 5.5],   tint: 0xffe0b2, roughness: 0.52, metalness: 0.10, normalScale: 0.40, weatherStrength: 0.00, role: 'beacon', keepTopColor: true, envIntensity: 0.80, emissive: 0xffc87e, emissiveIntensity: 0.65 },
  b_beacon:          { file: 'tex-shared-17-white-stucco',         tileM: [4.0, 4.0],   tint: 0xf4e4c8, roughness: 0.28, metalness: 0.18, normalScale: 0.22, weatherStrength: 0.00, role: 'beacon', keepTopColor: true, envIntensity: 1.15, emissive: 0xffc870, emissiveIntensity: 0.45 },

  // ── Industrial, Steelworks, Refinery, Warehouse, Logistics, Port & Rail Photoreal PBR ──
  // Reuses existing real 2K texture triplets on disk (only `tex-shared-21-corrugated-steel` adds 1 shared pipeline!).
  b_corrugated_steel:    { file: 'tex-shared-21-corrugated-steel', tileM: [4.2, 4.2], tint: 0xbac2c8, roughness: 0.58, metalness: 0.58, normalScale: 1.55, weatherStrength: 1.15, role: 'roof_organic', keepTopColor: true, envIntensity: 1.18 },
  b_corrugated_rust:     { file: 'tex-shared-21-corrugated-steel', tileM: [4.0, 4.0], tint: 0x9b6d52, roughness: 0.80, metalness: 0.34, normalScale: 1.65, weatherStrength: 1.25, role: 'roof_organic', keepTopColor: true, envIntensity: 0.78 },
  b_corrugated_blue:     { file: 'tex-shared-21-corrugated-steel', tileM: [4.4, 4.4], tint: 0x627c92, roughness: 0.62, metalness: 0.42, normalScale: 1.50, weatherStrength: 1.05, role: 'roof_organic', keepTopColor: true, envIntensity: 1.05 },
  b_corrugated_green:    { file: 'tex-shared-21-corrugated-steel', tileM: [4.4, 4.4], tint: 0x5c7364, roughness: 0.66, metalness: 0.36, normalScale: 1.50, weatherStrength: 1.08, role: 'roof_organic', keepTopColor: true, envIntensity: 0.96 },
  b_corrugated_cream:    { file: 'tex-shared-21-corrugated-steel', tileM: [4.6, 4.6], tint: 0xd0c9ba, roughness: 0.72, metalness: 0.22, normalScale: 1.40, weatherStrength: 1.00, role: 'roof_organic', keepTopColor: true, envIntensity: 0.86 },
  b_corten_rust:         { file: 'tex-shared-14-steel-panel',      tileM: [3.8, 3.8], tint: 0x7e4830, roughness: 0.84, metalness: 0.38, normalScale: 1.42, weatherStrength: 1.25, role: 'roof_organic', keepTopColor: true, envIntensity: 0.74 },
  b_painted_steel_red:   { file: 'tex-shared-14-steel-panel',      tileM: [3.8, 3.8], tint: 0x9b362a, roughness: 0.56, metalness: 0.48, normalScale: 1.15, weatherStrength: 0.96, role: 'roof_organic', keepTopColor: true, envIntensity: 1.08 },
  b_painted_steel_navy:  { file: 'tex-shared-14-steel-panel',      tileM: [3.8, 3.8], tint: 0x304a64, roughness: 0.54, metalness: 0.52, normalScale: 1.15, weatherStrength: 0.96, role: 'roof_organic', keepTopColor: true, envIntensity: 1.12 },
  b_painted_steel_yellow:{ file: 'tex-shared-14-steel-panel',      tileM: [3.6, 3.6], tint: 0xd19f2e, roughness: 0.56, metalness: 0.34, normalScale: 1.10, weatherStrength: 0.92, role: 'roof_organic', keepTopColor: true, envIntensity: 1.00 },
  b_tank_white:          { file: 'tex-shared-14-steel-panel',      tileM: [5.4, 4.8], tint: 0xd8d5cc, roughness: 0.58, metalness: 0.24, normalScale: 0.95, weatherStrength: 1.18, role: 'roof_organic', keepTopColor: true, envIntensity: 0.96 },
  b_tank_silver:         { file: 'tex-shared-14-steel-panel',      tileM: [5.0, 4.4], tint: 0xc4cbd2, roughness: 0.38, metalness: 0.74, normalScale: 0.95, weatherStrength: 0.94, role: 'roof_organic', keepTopColor: true, envIntensity: 1.48 },
  b_soot_brick:          { file: 'tex-shared-02-weathered-brick',  tileM: [3.0, 3.0], tint: 0x926856, roughness: 0.92, metalness: 0.00, normalScale: 1.55, weatherStrength: 1.25, role: 'roof_organic', envIntensity: 0.56 },
  b_industrial_concrete: { file: 'tex-shared-16-concrete-weathered', tileM: [5.4, 5.4], tint: 0xb6b0a6, roughness: 0.90, metalness: 0.00, normalScale: 1.42, weatherStrength: 1.24, role: 'roof_organic', envIntensity: 0.62 },
  b_dock_door:           { file: 'tex-shared-21-corrugated-steel', tileM: [2.4, 2.4], tint: 0x454b52, roughness: 0.60, metalness: 0.52, normalScale: 1.65, weatherStrength: 0.95, role: 'roof_organic', keepTopColor: true, envIntensity: 1.00 },
  b_slag_dark:           { file: 'tex-shared-24-stone-rubble',     tileM: [4.6, 4.6], tint: 0x464440, roughness: 0.96, metalness: 0.04, normalScale: 1.48, weatherStrength: 1.15, role: 'roof_organic', keepTopColor: true, envIntensity: 0.46 },
  b_skylight_glass:      { file: 'tex-shared-07-glass-curtain-blue', tileM: [6.4, 4.2], tint: 0x7e96a6, glassReflectTint: 0x8ea4b4, roughness: 0.22, metalness: 0.22, normalScale: 0.85, isGlass: true, weatherStrength: 0.35, role: 'glass', envIntensity: 1.38 },
  b_steam_pipe:          { file: 'tex-shared-14-steel-panel',      tileM: [2.8, 2.8], tint: 0xb6bcc2, roughness: 0.44, metalness: 0.68, normalScale: 0.90, weatherStrength: 0.82, role: 'roof_organic', keepTopColor: true, envIntensity: 1.36 },
  b_hazard_amber:        { file: 'tex-shared-17-white-stucco',     tileM: [2.0, 2.0], tint: 0xffb347, roughness: 0.28, metalness: 0.08, normalScale: 0.20, weatherStrength: 0.00, role: 'beacon', keepTopColor: true, envIntensity: 1.00, emissive: 0xff8a22, emissiveIntensity: 1.45 },
};

// Street surfaces reuse the tower texture cache without roof ballast or facade lighting.
for(const [name,source,tile,roughness,relief] of [
  ['plaza','b_concrete',3.6,.96,1.05],
  ['curb','b_granite',1.65,.82,.38],
  ['entry','b_marble',2.2,.49,.24],
  ['frame','b_titanium',2.8,.32,.42],
] as const){
  ARCH_TEX_MAP['street_'+name]={...ARCH_TEX_MAP[source],tileM:[tile,tile],roughness,normalScale:relief,
    tint:name==='entry' ? 0xd3cec6 : 0xffffff,weatherStrength:name==='plaza' ? .78 : .19,keepTopColor:true,role:'roof_organic'};
}

// The plaza's clipped hedges, and the lit entrance lobbies (each is one box: its height is the storey, wherever the street lies).
ARCH_TEX_MAP.street_hedge = { ...ARCH_TEX_MAP.b_greenery, weatherStrength: 0.12 };
ARCH_TEX_MAP.street_lobby = { ...ARCH_TEX_MAP.b_glass };

const FALLBACK_SPEC: PhotorealTexSpec = ARCH_TEX_MAP.b_limestone;

export function getPhotorealTexSpec(matId: string): PhotorealTexSpec {
  return ARCH_TEX_MAP[matId] ?? FALLBACK_SPEC;
}

/** Average colour of each wall photo (linear RGB, measured from its _base.jpg). */
const ARCH_PHOTO_MEAN: Record<string, readonly [number, number, number]> = {
  'tex-shared-01-red-brick': [0.179, 0.084, 0.060],
  'tex-shared-02-weathered-brick': [0.111, 0.074, 0.058],
  'tex-shared-03-orange-brick': [0.123, 0.052, 0.033],
  'tex-shared-04-limestone': [0.478, 0.393, 0.294],
  'tex-shared-06-granite': [0.142, 0.143, 0.142],
  'tex-shared-10-terracotta': [0.250, 0.095, 0.046],
  'tex-shared-12-bronze-metal': [0.117, 0.039, 0.016],
  'tex-shared-14-steel-panel': [0.179, 0.188, 0.192],
  'tex-shared-15-concrete-boardformed': [0.273, 0.270, 0.251],
  'tex-shared-16-concrete-weathered': [0.201, 0.201, 0.181],
  'tex-shared-17-white-stucco': [0.444, 0.426, 0.378],
  'tex-shared-18-timber-siding': [0.099, 0.080, 0.064],
  'tex-shared-23-slate-roof': [0.028, 0.030, 0.034],
  'tex-shared-24-stone-rubble': [0.115, 0.088, 0.059],
};
/**
 * The colour each tower material should average (sRGB). The photos are already dark and coloured, so photo x tint alone gave buff brick and
 * granite 4% reflectance (real ones are 20-40%): walls went near-black in shade and heavily saturated in sun. WebGPU towers only.
 */
const ARCH_WALL_COLOR: Record<string, number> = {
  b_limestone: 0xb8ad9b, b_carved_limestone: 0xb0a592, b_gothic_stone: 0xa09888, b_travertine: 0xbcae98, b_aged_granite: 0x7d7a74,
  b_cast_stone: 0xb5ab9c, b_sandstone: 0xb79f7c, b_granite: 0x868a8e, b_terracotta: 0xb5866a, b_terracotta_red: 0x9a5240,
  b_tank_wood: 0x7d6a56, b_timber_louver: 0x8c6b4c, b_brick_red: 0x8f5a49, b_brick_buff: 0xb39a7c, b_brick_brown: 0x7a6254,
  b_precast: 0xaaa59b, b_boardformed: 0xa09c93, b_concrete: 0x9c9890, b_foundation: 0x8a877f, b_stucco: 0xb9b2a4,
  b_slate: 0x565c64, b_roof: 0x5a5c60, b_greenery: 0x55703a, street_hedge: 0x4f6b36,
  b_bronze: 0x7d6a56, b_champagne_metal: 0xb3aa9c, b_copper_bright: 0xb57a58, b_gold_trim: 0x9f8e70, b_copper_patina: 0x7ba08e,
  b_gunmetal: 0x666c74, b_steel_frame: 0xa0a5ab, b_metal_panel: 0xa4a9ae, b_metal_dark: 0x4c5056, b_spandrel: 0x747c85,
  b_titanium: 0xb4b7ba, b_alu: 0xb2b6ba,
};
/** `?wallcolor=0`: the old photo x tint colours, for A/B */
const OLD_WALL_COLOR = typeof location !== 'undefined' && /[?&]wallcolor=0/.test(location.search);

/**
 * Walls drawn at real size with their own relief and roughness (games/apex/tools/bld/walls.py), the way the subway station's surfaces are. The photos
 * above had almost no relief, bricks 3.7 times too big, and rusty tiles for bronze. `units` across x courses up fill one repeat of `size` metres;
 * every other course is shifted half a unit where `bond` is .5. `mean`: the picture's average colour (linear), as walls.py prints it.
 */
interface WallSet { a: string; n: string; size: number; units: [number, number]; bond: number; mean: readonly [number, number, number] }
const wallSet = (a: string, n: string, size: number, units: [number, number], bond: number, mean: readonly [number, number, number]): WallSet => ({ a, n, size, units, bond, mean });
export const WALL_SETS = {
  brick_red: wallSet('brick_red_a', 'brick_n', 1.626, [8, 24], 0.5, [0.257, 0.126, 0.095]),
  brick_buff: wallSet('brick_buff_a', 'brick_n', 1.626, [8, 24], 0.5, [0.399, 0.293, 0.190]),
  brick_brown: wallSet('brick_brown_a', 'brick_n', 1.626, [8, 24], 0.5, [0.188, 0.135, 0.106]),
  ashlar: wallSet('ashlar_a', 'ashlar_n', 4.8, [4, 8], 0.5, [0.461, 0.398, 0.348]),
  granite: wallSet('granite_a', 'granite_n', 2.4, [2, 4], 0.5, [0.246, 0.243, 0.234]),
  terracotta: wallSet('terracotta_a', 'terracotta_n', 2.4, [4, 8], 0.5, [0.383, 0.287, 0.210]),
  concrete: wallSet('concrete_a', 'concrete_n', 4.8, [2, 4], 0, [0.353, 0.345, 0.311]),
  metal: wallSet('metal_a', 'metal_n', 3.0, [2, 2], 0, [0.587, 0.582, 0.573]),
  hedge: wallSet('hedge_a', 'hedge_n', 1.2, [1, 2], 0, [0.057, 0.086, 0.025]),
} satisfies Record<string, WallSet>;
/** which materials use them, and how rough each is against the drawn surface (1 = as drawn) */
const WALL_OF: Record<string, [keyof typeof WALL_SETS, number]> = {
  b_brick_red: ['brick_red', 1], b_brick_buff: ['brick_buff', 1], b_brick_brown: ['brick_brown', 1],
  b_limestone: ['ashlar', 1], b_carved_limestone: ['ashlar', 1.03], b_gothic_stone: ['ashlar', 1.05], b_travertine: ['ashlar', 0.80], b_cast_stone: ['ashlar', 1], b_sandstone: ['ashlar', 1.04],
  b_granite: ['granite', 1], b_aged_granite: ['granite', 1.7], b_terracotta: ['terracotta', 1], b_terracotta_red: ['terracotta', 1.1],
  b_precast: ['concrete', 0.95], b_boardformed: ['concrete', 1], b_concrete: ['concrete', 1.03], b_foundation: ['concrete', 1.08],
  b_bronze: ['metal', 1.15], b_champagne_metal: ['metal', 1], b_copper_bright: ['metal', 1.05], b_gold_trim: ['metal', 0.85], b_gunmetal: ['metal', 1.15], b_steel_frame: ['metal', 1.2],
  b_metal_panel: ['metal', 1.1], b_metal_dark: ['metal', 1.4], b_spandrel: ['metal', 1], b_titanium: ['metal', 0.9], b_alu: ['metal', 0.95],
  b_greenery: ['hedge', 1], street_hedge: ['hedge', 1],
};
/** `?wallmat=0`: the old photographs, for A/B */
const OLD_WALL_MAT = typeof location !== 'undefined' && /[?&]wallmat=0/.test(location.search);
export function getWallSet(matId: string): { key: keyof typeof WALL_SETS; set: WallSet; rough: number } | null {
  const w = OLD_WALL_MAT ? undefined : WALL_OF[matId];
  return w ? { key: w[0], set: WALL_SETS[w[0]], rough: w[1] } : null;
}

/** The multiplier that brings a material's photo to its wall colour, and how much brighter that is than the old tint. */
export function getArchWallTint(matId: string, set: WallSet | null = null): { tint: THREE.Color; gain: number } {
  const spec = getPhotorealTexSpec(matId), old = new THREE.Color(spec.tint), target = ARCH_WALL_COLOR[matId], photo = ARCH_PHOTO_MEAN[spec.file], mean = set?.mean ?? photo;
  if ((OLD_WALL_COLOR && !set) || target === undefined || !mean || !photo) return { tint: old, gain: 1 };
  const t = new THREE.Color(target), luma = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return {
    tint: new THREE.Color(t.r / mean[0], t.g / mean[1], t.b / mean[2]),
    gain: luma(t.r, t.g, t.b) / luma(old.r * photo[0], old.g * photo[1], old.b * photo[2]),
  };
}

interface LoadedTriplet {
  base: THREE.Texture;
  nrm: THREE.Texture;
  rgh: THREE.Texture;
}

const tripletCache = new Map<string, LoadedTriplet>();
let sharedLoader: THREE.TextureLoader | null = null;
const placeholderCanvases = new Map<string, HTMLCanvasElement>();

function getLoader(): THREE.TextureLoader {
  if (!sharedLoader) sharedLoader = new THREE.TextureLoader();
  return sharedLoader;
}

function getPlaceholderCanvas(fill: string): HTMLCanvasElement {
  let c = placeholderCanvases.get(fill);
  if (!c) {
    c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, 1, 1);
    }
    placeholderCanvases.set(fill, c);
  }
  return c;
}

function loadTex(
  url: string,
  kind: 'base' | 'nrm' | 'rgh',
  maxTexSize = 2048,
  anisotropy = 2,
): THREE.Texture {
  const isColor = kind === 'base';
  // Fast downscaled ImageBitmap decode for integrated Arc / mobile (cuts 2K VRAM by 4–16× with zero main-thread resize jank!)
  if (maxTexSize < 2048 && typeof fetch === 'function' && typeof createImageBitmap === 'function' && typeof document !== 'undefined') {
    const placeholder = getPlaceholderCanvas(kind === 'nrm' ? '#8080ff' : kind === 'rgh' ? '#c8c8c8' : '#808080');
    const tx: THREE.Texture = new THREE.Texture(placeholder);
    tx.wrapS = THREE.RepeatWrapping;
    tx.wrapT = THREE.RepeatWrapping;
    tx.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tx.anisotropy = anisotropy;
    tx.generateMipmaps = true;
    tx.minFilter = THREE.LinearMipmapLinearFilter;
    tx.magFilter = THREE.LinearFilter;
    tx.needsUpdate = true;

    const show = async (blob: Blob | null): Promise<void> => {
        if (!blob) throw new Error('Missing architecture map');
        // ImageBitmap ignores Texture.flipY. Match the full-resolution TextureLoader orientation.
        const raw = await createImageBitmap(blob, { imageOrientation: 'flipY' });
        if (raw.width > maxTexSize || raw.height > maxTexSize) {
          const scale = maxTexSize / Math.max(raw.width, raw.height);
          const rw = Math.max(1, Math.round(raw.width * scale));
          const rh = Math.max(1, Math.round(raw.height * scale));
          const resized = await createImageBitmap(raw, { resizeWidth: rw, resizeHeight: rh, resizeQuality: 'high' });
          raw.close();
          tx.dispose();   // another size needs another GPU texture
          tx.image = resized;
        } else {
          tx.dispose();
          tx.image = raw;
        }
        tx.needsUpdate = true;
    };
    const load = (): Promise<Blob> => fetch(url).then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.blob(); });
    const original = (): Promise<void> => load().then(show);
    const previews = bootPreviews();
    void (previews
      ? previews.preview(url).then((small) => small ? show(small).then(() => { void previews.upgrade(url, load, show); }) : original())
      : original())
      .catch(error => {
        console.warn('Retrying architecture texture via image loader', url, error);
        new THREE.ImageLoader().load(url, image => {
          tx.image = image;
          tx.needsUpdate = true;
        }, undefined, () => console.error('Architecture map unavailable', url));
      });
    return tx;
  }

  const tx = getLoader().load(url);
  tx.wrapS = THREE.RepeatWrapping;
  tx.wrapT = THREE.RepeatWrapping;
  tx.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tx.anisotropy = anisotropy;
  tx.generateMipmaps = true;
  tx.minFilter = THREE.LinearMipmapLinearFilter;
  tx.magFilter = THREE.LinearFilter;
  return tx;
}

const wallCache = new Map<string, THREE.Texture>();
function wallTex(name: string, texBase: string, maxTexSize: number, anisotropy: number): THREE.Texture {
  const url = `${texBase.replace(/bld\/$/, 'wall/')}${name}.webp`, key = `${url}|${maxTexSize}`;
  let t = wallCache.get(key);
  if (!t) wallCache.set(key, t = loadTex(url, name.endsWith('_a') ? 'base' : 'nrm', maxTexSize, Math.max(anisotropy, 4)));
  return t;
}

/**
 * A drawn wall at `m` (metres along the wall, metres up). Each brick, block or panel borrows the picture of another one, so a tower never shows the
 * repeat. They all meet at the same joints, and the gradients are those of the plain coordinates, so nothing seams.
 */
export function sampleWall(set: WallSet, a: THREE.Texture, n: THREE.Texture, m: N): { rgb: N; rough: N; xy: N } {
  const [nx, ny] = set.units, wuv: N = m.div(set.size), course: N = floor(wuv.y.mul(ny));
  const unit: N = vec2(floor(wuv.x.mul(nx).add(fract(course.mul(0.5)).mul(2 * set.bond))), course);
  const pick: N = fract(sin(vec2(dot(unit, vec2(127.1, 311.7)), dot(unit, vec2(269.5, 183.3)))).mul(43758.5453));
  const cells: N = vec2(nx, ny / 2), suv: N = wuv.add(floor(pick.mul(cells)).div(cells));   // whole units across, pairs of courses up: the bond still fits
  const gx: N = dFdx(wuv), gy: N = dFdy(wuv), nr: N = (texture(n, suv) as N).grad(gx, gy);
  // each block its own shade of the stone; gone before a block is a pixel wide
  const tone: N = ACROSS ? pick.x.sub(0.5).mul(0.13).mul(float(1).sub(smoothstep(0.2, 0.6, max(length(gx), length(gy)).mul(nx)))).add(1) : float(1);
  return { rgb: (texture(a, suv) as N).grad(gx, gy).rgb.mul(tone), rough: nr.z, xy: nr.xy.mul(2.0).sub(1.0) };
}

/** The drawn wall for one of the city's shared photo sets ('red-brick', 'limestone', ...), or null where the photo is the better surface. */
const SHARED_WALL: Record<string, string> = { 'red-brick': 'b_brick_red', 'weathered-brick': 'b_brick_brown', 'orange-brick': 'b_brick_buff', limestone: 'b_limestone', granite: 'b_granite' };
export function getSharedWall(setName: string, maxTexSize: number): { set: WallSet; a: THREE.Texture; n: THREE.Texture; tint: THREE.Color } | null {
  const id = SHARED_WALL[setName], w = id ? getWallSet(id) : null;
  if (!w) return null;
  const base = '/games/apex/tex/bld/';
  return { set: w.set, a: wallTex(w.set.a, base, maxTexSize, 4), n: wallTex(w.set.n, base, maxTexSize, 4), tint: getArchWallTint(id, w.set).tint };
}

/**
 * Shared GPU texture cache keyed strictly by `basePath|file|maxTexSize` (NOT `tileM`, because our shaders
 * divide world coordinates by `uPjTileM` / `uInvTile` — sharing eliminates >65 duplicate 2K/1K GPU textures!).
 */
export function getTriplet(
  file: string,
  basePath: string,
  maxTexSize = 2048,
  anisotropy = 2,
): LoadedTriplet {
  const key = `${basePath}|${file}|${maxTexSize}`;
  let tr = tripletCache.get(key);
  if (!tr) {
    tr = {
      base: loadTex(`${basePath}${file}_base.jpg`, 'base', maxTexSize, anisotropy),
      nrm: loadTex(`${basePath}${file}_nrm.jpg`, 'nrm', maxTexSize, anisotropy),
      rgh: loadTex(`${basePath}${file}_rgh.jpg`, 'rgh', maxTexSize, anisotropy),
    };
    tripletCache.set(key, tr);
  }
  return tr;
}

/**
 * Load Apex's real equirectangular photographic skybox (`sky2_clear.jpg` or `sky2_golden.jpg`)
 * into BOTH a PMREM environment texture (for realistic glass/steel reflections) and a sky background!
 */
export function loadPhotorealSkyEnv(
  renderer: THREE.WebGLRenderer,
  goldenHour: boolean,
  texBase = '/games/apex/tex/',
  nightMode = false,
): Promise<{ envMap: THREE.Texture; bgTex: THREE.Texture; dispose: () => void }> {
  return new Promise((resolve) => {
    if (nightMode) {
      // Rich deep twilight-midnight urban sky dome + warm city-horizon glow for PMREM glass/metal reflections!
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      const cv = document.createElement('canvas');
      cv.width = 512; cv.height = 256;
      const g = cv.getContext('2d')!;
      const grad = g.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0.0, '#040814');
      grad.addColorStop(0.38, '#09142a');
      grad.addColorStop(0.50, '#1a2744');
      grad.addColorStop(0.56, '#362e34');
      grad.addColorStop(0.68, '#161820');
      grad.addColorStop(1.0, '#080a0f');
      g.fillStyle = grad;
      g.fillRect(0, 0, 512, 256);
      // Subtle crisp starfield in upper sky
      g.fillStyle = 'rgba(220,235,255,0.65)';
      for (let i = 0; i < 90; i++) {
        const sx = ((i * 197.3) % 512);
        const sy = ((i * 73.1) % 108);
        g.fillRect(sx, sy, (i % 3 === 0) ? 2 : 1, (i % 3 === 0) ? 2 : 1);
      }
      const nightTex = new THREE.CanvasTexture(cv);
      nightTex.mapping = THREE.EquirectangularReflectionMapping;
      nightTex.colorSpace = THREE.SRGBColorSpace;
      pmrem.compileEquirectangularShader();
      const rt = pmrem.fromEquirectangular(nightTex);
      pmrem.dispose();
      void envScene;
      resolve({
        envMap: rt.texture,
        bgTex: nightTex,
        dispose: () => { rt.dispose(); nightTex.dispose(); },
      });
      return;
    }

    const file = goldenHour ? 'sky2_golden.jpg' : 'sky2_clear.jpg';
    const loader = getLoader();
    loader.load(
      `${texBase}${file}`,
      (skyTex) => {
        skyTex.mapping = THREE.EquirectangularReflectionMapping;
        skyTex.colorSpace = THREE.SRGBColorSpace;
        const pmrem = new THREE.PMREMGenerator(renderer);
        pmrem.compileEquirectangularShader();
        const rt = pmrem.fromEquirectangular(skyTex);
        pmrem.dispose();
        resolve({
          envMap: rt.texture,
          bgTex: skyTex,
          dispose: () => {
            rt.dispose();
            skyTex.dispose();
          },
        });
      },
      undefined,
      () => {
        const pmrem = new THREE.PMREMGenerator(renderer);
        const envScene = new THREE.Scene();
        const g = new THREE.SphereGeometry(80, 20, 12);
        const m = new THREE.MeshBasicMaterial({ color: goldenHour ? 0x6f87aa : 0x82b4e6, side: THREE.BackSide });
        envScene.add(new THREE.Mesh(g, m));
        const rt = pmrem.fromScene(envScene, 0.02);
        g.dispose();
        m.dispose();
        pmrem.dispose();
        resolve({
          envMap: rt.texture,
          bgTex: rt.texture,
          dispose: () => rt.dispose(),
        });
      },
    );
  });
}

// ── WebGL Photoreal v4 Shaders (World-Space Triplanar 2K + Weathering + AO + 3-Tier City Night Lighting) ──

const GLSL_ARCH_COMMON = /* glsl */ `
varying vec3 vPjWorldPos;
varying vec3 vPjWorldNrm;
uniform float uPjWeatherStr;
uniform float uPjNightK;
uniform float uPjWet;
uniform float uPjOvercast;
uniform float uPjRole;        // 0=heritage, 1=patina, 2=modern_metal, 3=glass, 4=stained, 5=roof_organic, 6=beacon
uniform float uPjKeepTop;     // 1.0 = keep material on horizontal top surfaces (slate/terracotta/patina/greenery)
uniform vec2 uPjTileM;        // real-world metric tile size [U, V] for world-space triplanar sampling!
uniform vec3 uPjGlassReflTint;

float pjHash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
`;

// Dominant-Plane World-Space Metric 2K Albedo Sampling (matches WebGPU TSL: 3× fewer texture taps than 3-axis blend, zero UV stretch!)
const GLSL_TRIPLANAR_MAP_FRAG = /* glsl */ `
vec2 uvDom;
#ifdef USE_MAP
  {
    vec3 wnT = abs(vPjWorldNrm);
    uvDom = wnT.y > 0.62 ? (vPjWorldPos.xz / uPjTileM)
               : wnT.x > wnT.z ? (vPjWorldPos.zy / uPjTileM)
               : (vPjWorldPos.xy / uPjTileM);
    vec4 sampledDiffuseColor = texture2D( map, uvDom );
    diffuseColor *= sampledDiffuseColor;
  }
#endif
`;

// Dominant-Plane World-Space Roughness + Weathering Grime/Satin Modulation (injected right after #include <roughnessmap_fragment>)
const GLSL_TRIPLANAR_ROUGH_FRAG = /* glsl */ `
  {
#ifdef USE_ROUGHNESSMAP
    vec3 wnR = abs(vPjWorldNrm);
    vec2 uvDomR = wnR.y > 0.62 ? (vPjWorldPos.xz / uPjTileM)
                : wnR.x > wnR.z ? (vPjWorldPos.zy / uPjTileM)
                : (vPjWorldPos.xy / uPjTileM);
    roughnessFactor = roughness * texture2D( roughnessMap, uvDomR ).g;
#endif
    // Macro weathering breaks up uniform CG gloss: grime/soot turns matte while rain-washed ribs & active rain stay satin/glossy!
    float rNoise = sin(vPjWorldPos.x * 0.14 + vPjWorldPos.z * 0.11) * sin(vPjWorldPos.y * 0.19 - vPjWorldPos.x * 0.07) * 0.5 + 0.5;
    float baseSplash = (1.0 - smoothstep(0.0, 12.0, vPjWorldPos.y)) * 0.14 * uPjWeatherStr;
    float topMaskR = smoothstep(0.68, 0.90, normalize(vPjWorldNrm).y);
    float wallWetR = uPjWet * (0.48 + 0.34 * rNoise + 0.18 * (1.0 - smoothstep(0.0, 12.0, vPjWorldPos.y)));
    float surfWetR = mix(wallWetR, uPjWet, topMaskR);
    roughnessFactor = clamp(roughnessFactor + (rNoise - 0.42) * 0.18 * uPjWeatherStr + baseSplash, 0.16, 0.96);
    roughnessFactor = mix(roughnessFactor, max(0.14, roughnessFactor * 0.34), surfWetR);
  }
`;

// Multi-Scale Photoreal Weathering + Cornice AO + Rooftop Ballast + Patina + 3-Tier City Architectural Night Lighting!
const GLSL_WEATHER_AND_NIGHT_OPAQUE = /* glsl */ `
  {
    vec3 wp = vPjWorldPos;
    vec3 wn = normalize(vPjWorldNrm);
    float wallMask = clamp(1.0 - abs(wn.y), 0.0, 1.0);
    float topMask = smoothstep(0.68, 0.90, wn.y);
    // Distance anti-aliasing: smoothly fade sub-pixel masonry courses, ledges & rain streaks to eliminate moire/jaggies!
    float camDist = length(cameraPosition - wp);
    float aaNear = 1.0 - smoothstep(140.0, 480.0, camDist);
#ifdef PJ_DESIGNED
    wp.y -= vPjL2.z;                                     // its own storeys count from its own ground floor
#endif
#ifdef PJ_PAINTED
    diffuseColor.rgb *= vPjL4.rgb;
#endif

    // 1. Per-ashlar-block mineral variance (2.4m x 1.2m courses) + micro-mortar contrast
    float horizCoord = abs(wn.x) > 0.5 ? wp.z : wp.x;
    vec2 blkId = floor(vec2(horizCoord / 2.4, wp.y / 1.2));
    float blkH = pjHash21(blkId);
    float blkVar = 1.0 + (blkH - 0.5) * 0.09 * uPjWeatherStr * wallMask * aaNear;

    // 2. Story-ledge & cornice under-drip AO (every 3.7m floor band casts realistic ambient shadow!)
    float storyF = fract(wp.y / 3.7);
    float underLedgeAO = 1.0 - (1.0 - smoothstep(0.0, 0.24, 1.0 - storyF)) * 0.16 * uPjWeatherStr * wallMask * aaNear;

    // 3. Vertical rain-runoff streaks + coal-soot macro mottling + street-canyon splash grime (0..14m)
    float col1 = floor((wp.x + wp.z) * 2.15);
    float h1 = fract(sin(col1 * 12.9898) * 43758.5453);
    float h2 = fract(h1 * 7.13 + 0.37);
    float run1 = fract(wp.y / (4.2 + h2 * 5.8) + h1);
    float streak1 = smoothstep(0.64, 0.96, h1) * pow(run1, 1.85) * wallMask * aaNear;
    float baseGrime = (1.0 - smoothstep(0.0, 14.0, wp.y)) * 0.24 * wallMask;
    float mossSplash = (1.0 - smoothstep(0.0, 4.5, wp.y)) * 0.09 * uPjWeatherStr * wallMask;
    vec3 q = wp * 0.032;
    float macro1 = (sin(q.x * 1.7 + sin(q.z * 1.3)) * sin(q.z * 1.9 + q.y * 0.48)) * 0.5 + 0.5;
    float macro2 = (sin(wp.x * 0.11 - wp.z * 0.09) * sin(wp.y * 0.15 + wp.x * 0.06)) * 0.5 + 0.5;

    float ws = uPjWeatherStr;
    float dark = 1.0 - (streak1 * 0.18 + baseGrime + macro1 * 0.12) * ws;
    float warmShift = (macro2 - 0.5) * 0.075 * ws;
    diffuseColor.rgb *= blkVar * underLedgeAO * clamp(dark, 0.54, 1.08);
    diffuseColor.rgb *= vec3(1.0 + warmShift - mossSplash * 0.4, 1.0 + warmShift * 0.3 + mossSplash * 0.15, 1.0 - warmShift * 0.65 - mossSplash * 0.5);
    float surfWetC = mix(uPjWet * (0.48 + 0.34 * streak1 + 0.18 * (1.0 - smoothstep(0.0, 12.0, wp.y))), uPjWet, topMask);
    diffuseColor.rgb *= 1.0 - surfWetC * 0.28 * (1.0 - metalnessFactor);

    // 4. Aged Verdigris Copper Patina (uPjRole == 1): sage-teal mottled with dark oxidized bronze drainage streaks!
    if (uPjRole > 0.5 && uPjRole < 1.5) {
      float patStreak = smoothstep(0.32, 0.78, macro1 * 0.65 + streak1 * 0.7);
      vec3 verdigrisBright = vec3(0.34, 0.58, 0.50);
      vec3 oxidizedBronze  = vec3(0.19, 0.16, 0.12);
      diffuseColor.rgb = mix(diffuseColor.rgb * 0.85 + verdigrisBright * 0.22, oxidizedBronze, patStreak * 0.48);
    }

    // 5. Realistic Flat Rooftop & Setback Gravel-Ballast Membrane (eliminates bright cardboard roofs!)
    if (uPjKeepTop < 0.5 && topMask > 0.01) {
      float grav = pjHash21(floor(wp.xz * 2.2));
      vec3 ballast = mix(vec3(0.18, 0.19, 0.20), vec3(0.28, 0.27, 0.25), grav * 0.65 + macro2 * 0.35);
      diffuseColor.rgb = mix(diffuseColor.rgb, ballast, topMask * 0.78);
    }

    // 6. GORGEOUS CITY NIGHT ARCHITECTURAL LIGHTING (Zero extra lights, per-building identity via bHash!)
    float nK = smoothstep(0.12, 0.92, uPjNightK);
#ifdef PJ_DESIGNED
    if (nK > 0.001) {
      if (uPjRole > 5.5) totalEmissiveRadiance *= mix(0.25, 1.35, nK);
      vec3 pjWash = pjDesignedWash(wp.y, wn);
      totalEmissiveRadiance += (mix(diffuseColor.rgb, vec3(0.32), 0.22) * pjWash * 1.7 + pjWash * 0.08) * nK;
    }
#else
    if (nK > 0.001) {
      vec2 bCell = floor(wp.xz / 44.0);
      float bHash = pjHash21(bCell);
      float bHash2 = pjHash21(bCell + vec2(17.3, 41.9));

      if (uPjRole < 1.5) {
        // HERITAGE MASONRY, 1920s-40s ART DECO, NEO-GOTHIC & CATHOLIC CATHEDRALS:
        // Selective warm 2750K tungsten architectural facade uplighting grazing upward from setbacks & ledges!
        float hasUplight = smoothstep(0.34, 0.42, bHash); // ~62% of heritage towers & cathedrals have facade uplights
        float tierCycle = fract(wp.y / 16.0);
        // Grazing upward spotlight cone every 8.5m along the stone facade, brightest at bottom of each setback tier!
        float coneRaw = max(0.0, cos(horizCoord * 0.74 + bHash * 6.283));
        float cone2 = coneRaw * coneRaw;
        float coneX = cone2 * cone2;
        float verticalBeam = (1.0 - smoothstep(0.0, 0.88, tierCycle)) * smoothstep(0.0, 0.06, tierCycle);
        float crownWash = smoothstep(32.0, 88.0, wp.y) * (0.45 + 0.55 * coneX);
        float streetPortalGlow = (1.0 - smoothstep(1.5, 16.0, wp.y)) * smoothstep(0.2, 2.5, wp.y) * coneX * 0.65;
        float upIntensity = hasUplight * wallMask * (verticalBeam * coneX * 0.72 + crownWash * 0.68 + streetPortalGlow);
        vec3 tungstenWarm = mix(vec3(1.00, 0.74, 0.40), vec3(1.00, 0.84, 0.58), bHash2);
        totalEmissiveRadiance += diffuseColor.rgb * tungstenWarm * upIntensity * 1.15 * nK;
      } else if (uPjRole > 1.5 && uPjRole < 2.5) {
        // MODERN GLASS & STEEL ARCHITECTURAL METALS (3-Tier City Lighting Distribution!):
        //   ~28% Signature Accent Modern Towers (bHash > 0.72): refined architectural LED crown & fin lines!
        //   ~42% Conservative Corporate Towers (0.30..0.72): crisp warm-white crown parapet wash!
        //   ~30% Quiet / Dark-Sky Towers (< 0.30): restrained ambient reflections only!
        float highCrown = smoothstep(42.0, 125.0, wp.y);
        float parapetLine = smoothstep(0.90, 0.985, fract(wp.y / 14.8)) * wallMask;
        float vertFinLine = smoothstep(0.92, 0.99, abs(sin(horizCoord * 0.24 + bHash * 3.14))) * highCrown * wallMask;
        if (bHash > 0.72) {
          // Signature modern architectural LED accent palette (tasteful champagne, ice-cyan, emerald jade, sapphire, amber gold)
          vec3 accCol = bHash2 < 0.26 ? vec3(0.98, 0.90, 0.72)
                      : bHash2 < 0.52 ? vec3(0.42, 0.82, 1.00)
                      : bHash2 < 0.72 ? vec3(0.26, 0.88, 0.68)
                      : bHash2 < 0.88 ? vec3(0.44, 0.64, 1.00)
                      : vec3(1.00, 0.72, 0.32);
          float accentMask = clamp(parapetLine * (0.45 + 0.55 * highCrown) + vertFinLine * 0.65, 0.0, 1.0);
          totalEmissiveRadiance += accCol * accentMask * 1.45 * nK;
        } else if (bHash > 0.30) {
          // Conservative corporate warm-white parapet & mechanical crown wash
          float consMask = parapetLine * highCrown * 0.70;
          totalEmissiveRadiance += vec3(0.96, 0.88, 0.74) * consMask * 0.75 * nK;
        }
      } else if (uPjRole > 5.5) {
        // Beacons / shop interiors scale gracefully from subtle daytime to warm nighttime glow
        totalEmissiveRadiance *= mix(0.25, 1.35, nK);
      }
    }
#endif
  }
`;

// Photoreal Glass (Facade-Tangent Grid + World-Anchored Clouds + 3D Ray-Box Rooms & Street Storefronts + Physical F0=0.045 Fresnel)
const GLSL_GLASS_FRAG = /* glsl */ `
  {
    vec3 wp = vPjWorldPos;
    vec3 wn = normalize(vPjWorldNrm);
    vec3 rdW = normalize(wp - cameraPosition);
    vec3 viewDirW = -rdW;
    float camDist = length(cameraPosition - wp);
#ifdef PJ_DESIGNED
    wp.y -= vPjL2.z;                                     // its own storeys count from its own ground floor
#endif
    float wallMask = clamp(1.0 - abs(wn.y), 0.0, 1.0);
    // Only apply horizontal office-floor bands & window-room patchwork on near-vertical curtain walls (keeps curved vaults/domes silky!)
    float verticalWall = smoothstep(0.45, 0.85, wallMask);

    // 1. Facade-tangent architectural glazing bays (aligned to each rotated wall, NEVER world-XZ diagonal slices!)
    vec3 gN = normalize(vec3(wn.x, 0.0, wn.z) + vec3(1e-5, 0.0, 0.0));
    vec3 gT = normalize(vec3(-gN.z, 0.0, gN.x));
    float isGround = 1.0 - step(4.6, wp.y);
    float bayW = mix(2.3, 3.0, isGround);
    float floorH = mix(3.7, 4.6, isGround);
    float along = dot(wp.xz, gT.xz);
    float floorV = mix(1.0 + (wp.y - 4.6) / 3.7, wp.y / 4.6, isGround);
    vec2 uvC = vec2(along / bayW, floorV);
    vec2 paneId = floor(uvC);
    vec2 bayF = fract(uvC);
    vec2 roomId = floor(vec2(uvC.x * 0.5, floorV));
    float farFw = smoothstep(0.18, 0.52, max(fwidth(uvC.x), fwidth(uvC.y)));
    float h = mix(pjHash21(roomId + vec2(3.1, 7.7)), 0.5, farFw);
    float h2 = mix(pjHash21(paneId + vec2(11.3, 19.7)), 0.5, farFw);
    float h3 = mix(pjHash21(roomId + vec2(29.3, 5.3)), 0.5, farFw);

    vec2 bCell = floor(wp.xz / 44.0);
    float bHash = pjHash21(bCell);
    float bHash2 = pjHash21(bCell + vec2(17.3, 41.9));
    float floorCluster = pjHash21(vec2(bHash * 19.3 + paneId.y * 0.37, floor(paneId.y * 0.5)));

    // 2. Real ALU 3D Ray-Box Interior Mapping behind every pane (ground-floor lobbies/storefronts stay open & deep!)
    float roomW = bayW * 2.0;
    float roomD = mix(3.6, 5.6, isGround);
    vec2 rf = vec2(fract(uvC.x * 0.5), bayF.y);
    vec3 rdN = vec3(dot(rdW, gT) / roomW, rdW.y / floorH, max(dot(rdW, -gN), 0.06) / roomD);
    float sx = rdN.x >= 0.0 ? 1e-4 : -1e-4;
    float sy = rdN.y >= 0.0 ? 1e-4 : -1e-4;
    float tx = (step(0.0, rdN.x) - rf.x) / (rdN.x + sx);
    float ty = (step(0.0, rdN.y) - rf.y) / (rdN.y + sy);
    float tz = 1.0 / rdN.z;
    float tHit = min(tz, min(tx, ty));
    vec3 hit = vec3(rf.x + rdN.x * tHit, rf.y + rdN.y * tHit, rdN.z * tHit);
    float isBack = step(tz, min(tx, ty));
    float isY = (1.0 - isBack) * step(ty, tx);
    float isCeil = isY * step(0.0, rdN.y);
    float isFloor = isY - isCeil;
    float isSide = 1.0 - isBack - isY;

    // Ceiling troffers, terrazzo/carpet floor, recessed walls, lower desk/retail counter silhouette, and upper-only blinds
    vec2 cg = fract(vec2(hit.x * 2.0, hit.z * 2.0));
    float troffer = smoothstep(0.18, 0.26, cg.x) * (1.0 - smoothstep(0.74, 0.82, cg.x))
                  * smoothstep(0.22, 0.30, cg.y) * (1.0 - smoothstep(0.70, 0.78, cg.y)) * isCeil;
    float desk = mix(mix(0.56, 0.72, isGround), 1.0, smoothstep(0.28, 0.34, hit.y));
    vec3 wallTone = mix(mix(vec3(0.28, 0.25, 0.21), vec3(0.18, 0.21, 0.25), h), vec3(0.36, 0.30, 0.24), isGround);
    vec3 flrTone = mix(vec3(0.08, 0.075, 0.07), vec3(0.18, 0.15, 0.12), isGround);
    vec3 boxSurf = vec3(0.32, 0.32, 0.34) * isCeil
                 + flrTone * isFloor
                 + wallTone * desk * isBack
                 + wallTone * (0.50 + 0.42 * (1.0 - hit.z)) * isSide;
    float edgeAO = 0.56 + 0.44 * smoothstep(0.0, 0.14, min(hit.x, 1.0 - hit.x)) * smoothstep(0.0, 0.14, min(hit.y, 1.0 - hit.y));
    float blindCut = 0.38 + h3 * 0.44;
    float hasBlind = step(0.52, h2) * (1.0 - isGround) * (1.0 - farFw);
    float inBlind = step(blindCut, bayF.y) * hasBlind;
    float slat = (0.62 + 0.38 * (0.5 + 0.5 * sin(bayF.y * 54.0))) * (0.22 + 0.14 * h3);
    float roomFade = smoothstep(140.0, 260.0, camDist);
    vec3 boxShade = mix(boxSurf * edgeAO, vec3(0.16, 0.16, 0.17), max(farFw, roomFade));

    // 3. 3-Tier City Night Occupancy + Warm Street-Level Retail/Hotel Lobbies
    float occThreshold = bHash > 0.68 ? 0.52 : bHash > 0.30 ? 0.66 : 0.78;
    float roomLit = mix(smoothstep(occThreshold, occThreshold + 0.10, mix(h, floorCluster, 0.48)), 1.0 - occThreshold, max(farFw, 0.0));
    float lobbyLit = isGround * smoothstep(0.22, 0.55, h3);
#ifdef PJ_DESIGNED
    roomLit *= mix(1.0, 0.7, smoothstep(0.12, 0.92, uPjNightK));
    vec3 pjReflTint = mix(uPjGlassReflTint, vPjL5.rgb, 0.75);
    diffuseColor.rgb = vPjL5.rgb * dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)) * 1.5;
#else
    vec3 pjReflTint = uPjGlassReflTint;
#endif
    float activeLit = clamp(max(roomLit, lobbyLit), 0.0, 1.0);
    vec3 officeCol = bHash < 0.30
      ? vec3(1.00, 0.78, 0.48)
      : mix(vec3(1.00, 0.84, 0.58), vec3(0.84, 0.92, 1.00), smoothstep(0.58, 0.92, h3));
    vec3 lampCol = mix(officeCol, vec3(1.00, 0.82, 0.56), isGround * 0.65);
    float dayIn = (0.28 + 0.22 * isGround) * (1.0 - uPjNightK * 0.84) * (1.0 - uPjOvercast * 0.25);
    float lampK = activeLit * (0.20 + uPjNightK * 1.15) * (0.55 + 0.45 * h2);
    vec3 roomCol = boxShade * (lampCol * lampK + dayIn) + lampCol * troffer * lampK * 0.95;
    roomCol = mix(roomCol, vec3(0.95, 0.91, 0.86) * slat * (lampCol * lampK * 0.5 + dayIn + 0.18), inBlind);

    // 4. Calm per-pane flatness + physical dielectric Fresnel (F0=0.045) + world-anchored clamped sky/cloud deck
    vec3 paneN = normalize(wn + (vec3(h2, h3, h) - 0.5) * vec3(0.020, 0.014, 0.020));
    vec3 reflDir = reflect(rdW, paneN);
    float ry = reflDir.y;
    float ndv = clamp(dot(paneN, viewDirW), 0.0, 1.0);
    float fres = clamp(0.045 + pow(1.0 - ndv, 4.2) * 0.72, 0.04, 0.80);

    vec2 clUv = (wp.xz + reflDir.xz * min(3200.0, (1500.0 - wp.y) / max(ry, 0.22))) / 1800.0;
    float clN = (sin(clUv.x * 2.3 + sin(clUv.y * 1.7) * 0.9) * 0.5 + 0.5) * 0.62
              + (sin(clUv.y * 3.1 - clUv.x * 1.4 + 1.3) * 0.5 + 0.5) * 0.38;
    float clMask = smoothstep(0.48, 0.80, clN) * smoothstep(0.06, 0.28, ry);
    vec3 skyCol = mix(vec3(0.56, 0.71, 0.90), vec3(0.11, 0.25, 0.52), smoothstep(0.0, 0.62, ry));
    skyCol = mix(skyCol, vec3(0.96, 0.96, 0.98), clMask * 0.42);
    skyCol = mix(skyCol, vec3(0.36, 0.40, 0.45), uPjOvercast);
    // Lower canyon reflects dark urban pavement & warm opposite facades instead of open blue sky!
    vec3 canyonRefl = mix(vec3(0.04, 0.045, 0.055), vec3(0.12, 0.11, 0.10), smoothstep(-0.35, 0.08, ry));
    float canyonVis = mix(0.28, 0.88, smoothstep(3.0, 38.0, wp.y));
    vec3 reflEnv = mix(canyonRefl, skyCol, smoothstep(mix(0.14, -0.02, canyonVis), mix(0.36, 0.12, canyonVis), ry));
    vec3 sheenTint = mix(pjReflTint, pjReflTint * vec3(1.12, 0.94, 0.76), clamp(uPjNightK * 1.1, 0.0, 0.6));
    sheenTint = mix(sheenTint, vec3(0.50, 0.54, 0.58), uPjOvercast * 0.62);

    // Subtle anti-aliased recessed mullion/jamb darkening aligned to facade tangent
    float edge = abs(bayF.x - 0.5);
    float jamb = 1.0 - smoothstep(0.448, 0.498, edge) * (1.0 - farFw) * 0.68 * verticalWall;
    float slabBand = mix(1.0, smoothstep(0.0, 0.05, bayF.y) * (1.0 - smoothstep(0.93, 1.0, bayF.y)), verticalWall * (1.0 - isGround * 0.4));

    // Blend clean tint + 3D interior room + canyon-weighted reflection (fade baked curtain-grid texture on ground storefronts!).
    float softVaultGrad = 0.90 + 0.10 * sin(wp.x * 0.45 + wp.z * 0.35);
    vec3 glassDay = mix(roomCol * mix(vec3(1.0), pjReflTint, 0.22), reflEnv * sheenTint, clamp(fres * mix(0.58, 0.92, canyonVis), 0.06, 0.78));
    float sheetW = mix(0.28, 0.06, isGround);
    vec3 tintSheet = diffuseColor.rgb * sheetW + glassDay * (1.0 - sheetW * 0.45);
    diffuseColor.rgb = mix(diffuseColor.rgb * softVaultGrad, mix(diffuseColor.rgb * 0.30, tintSheet, slabBand), verticalWall) * jamb;

    // Emissive holds lit interiors, street lobbies, signature crowns, and a calm F0=0.045 canyon-weighted Fresnel sky bounce
    // (no sunGlint, no un-anchored clouds — keeps shaded towers readable without daytime glare sweeping across panes!).
    float nightGain = mix(0.08, 1.25, smoothstep(0.08, 0.92, uPjNightK));
    vec3 roomEmis = mix(boxShade * lampCol * lampK * 0.90 + lampCol * troffer * lampK * 0.75,
                        lampCol * lampK * slat * 0.40, inBlind) * slabBand * verticalWall * nightGain * jamb;
    vec3 skyAmbRim = reflEnv * sheenTint * fres * mix(mix(0.22, 0.46, canyonVis), 0.14, smoothstep(0.18, 0.90, uPjNightK)) * slabBand * verticalWall * jamb;
    totalEmissiveRadiance += roomEmis + skyAmbRim;

    // Signature Modern Glass Towers (~28%) get subtle architectural crown-band glow at night
#ifdef PJ_DESIGNED
    totalEmissiveRadiance += pjDesignedWash(wp.y, wn) * 0.158 * smoothstep(0.12, 0.92, uPjNightK);
#else
    if (bHash > 0.72 && uPjNightK > 0.15) {
      float crownGlow = smoothstep(65.0, 140.0, wp.y) * smoothstep(0.88, 0.98, fract(wp.y / 14.8)) * wallMask;
      vec3 accCol = bHash2 < 0.33 ? vec3(0.98, 0.88, 0.68)
                  : bHash2 < 0.66 ? vec3(0.46, 0.84, 1.00)
                  : vec3(0.32, 0.88, 0.70);
      totalEmissiveRadiance += accCol * crownGlow * 0.95 * smoothstep(0.15, 0.90, uPjNightK);
    }
#endif
  }
`;

// Authentic Cathedral Antique Leaded Stained Glass (deep dark reflective leaded glass by day -> warm candlelit sanctuary by night!)
const GLSL_STAINED_GLASS_FRAG = /* glsl */ `
  {
    vec3 wp = vPjWorldPos;
    vec3 wn = normalize(vPjWorldNrm);
    vec3 viewDirW = normalize(cameraPosition - wp);

    float uCoord = abs(wn.x) > 0.5 ? wp.z : wp.x;
    float vCoord = wp.y;
    // Heavy charcoal Gothic iron saddle-bars + vertical lancet mullions + fine leaded diamond quarries
    float mullX = smoothstep(0.06, 0.14, abs(fract(uCoord / 1.15) - 0.5));
    float barY  = smoothstep(0.04, 0.09, abs(fract(vCoord / 1.45) - 0.5));
    vec2 qUV = vec2(uCoord * 2.8 + vCoord * 1.5, uCoord * 2.8 - vCoord * 1.5);
    vec2 qCell = floor(qUV);
    vec2 qF = fract(qUV);
    float qLead = smoothstep(0.08, 0.16, qF.x) * (1.0 - smoothstep(0.84, 0.92, qF.x))
                * smoothstep(0.08, 0.16, qF.y) * (1.0 - smoothstep(0.84, 0.92, qF.y));
    float glassMask = mullX * barY * qLead;

    // Warm sanctuary palette: amber gold + oxblood crimson + deep midnight sapphire + antique emerald
    vec2 medCell = floor(vec2(uCoord * 0.9, vCoord * 0.7));
    float h = pjHash21(medCell);
    float h2 = pjHash21(qCell + vec2(7.3, 19.1));
    vec3 cAmber  = vec3(0.68, 0.42, 0.10);
    vec3 cRuby   = vec3(0.46, 0.09, 0.08);
    vec3 cCobalt = vec3(0.09, 0.16, 0.34);
    vec3 cEmer   = vec3(0.08, 0.24, 0.14);
    vec3 jewel = h < 0.42 ? cAmber : (h < 0.70 ? cRuby : (h < 0.88 ? cCobalt : cEmer));
    jewel *= (0.62 + 0.52 * h2);

    float ndv = clamp(1.0 - abs(dot(wn, viewDirW)), 0.0, 1.0);
    float fres = pow(ndv, 3.0) * 0.26;
    vec3 leadCol = vec3(0.045, 0.045, 0.05);
    // Exterior daylight = dark leaded smoked cathedral glass; Golden Hour/Night = warm candlelit stained-glass glow!
    diffuseColor.rgb = mix(leadCol, jewel * 0.34, glassMask);
    float sanctuaryGlow = mix(0.03, 1.25, smoothstep(0.18, 0.92, uPjNightK));
    // Blend warm candlelit gold over all quarries at night so cathedrals glow warm & sacred, NEVER neon electric blue!
    vec3 litJewel = mix(jewel, vec3(0.95, 0.62, 0.22), 0.38);
    totalEmissiveRadiance += litJewel * glassMask * sanctuaryGlow + vec3(0.16, 0.20, 0.25) * fres * glassMask * (1.0 - uPjNightK * 0.65);
  }
`;

export interface PhotorealWebGLMaterialSet {
  getMaterial(matId: string, pm?: PartMaterial): THREE.MeshStandardMaterial;
  setNight(nightK: number): void;
  setAtmosphere?(nightK: number, wet: number, overcast: number): void;
  setXrayFade(xrayOn: boolean): void;
  dispose(): void;
}

function roleToNum(role: ArchLightRole): number {
  switch (role) {
    case 'heritage': return 0;
    case 'patina': return 1;
    case 'modern_metal': return 2;
    case 'glass': return 3;
    case 'stained': return 4;
    case 'roof_organic': return 5;
    case 'beacon': return 6;
  }
}

/**
 * Create a cached, shared-material WebGL photoreal architectural material library using Apex's real
 * 2K `_base`, `_nrm`, `_rgh` texture sets + world-space triplanar sampling, weathering & city night lighting.
 */
export function createPhotorealWebGLArchMaterials(opts: {
  texBase?: string;
  nightK?: number;
  envScale?: number;
  maxTexSize?: number;
  anisotropy?: number;
  /** each building lit by its own design (designedLight.ts, made with `simple`); its geometry carries `pjBld` */
  designed?: DesignedLight;
} = {}): PhotorealWebGLMaterialSet {
  const texBase = opts.texBase ?? '/games/apex/tex/bld/';
  const envScale = opts.envScale ?? 1.0;
  const maxTexSize = opts.maxTexSize ?? 2048;
  const anisotropy = opts.anisotropy ?? 4;
  const nightUniform = { value: opts.nightK ?? 0.0 };
  const wetUniform = { value: 0.0 };
  const overcastUniform = { value: 0.0 };
  const cache = new Map<string, THREE.MeshStandardMaterial>();
  let xrayActive = false;

  const getMaterial = (matId: string, pm?: PartMaterial): THREE.MeshStandardMaterial => {
    let mat = cache.get(matId);
    if (mat) return mat;

    const spec = getPhotorealTexSpec(matId);
    const tr = getTriplet(spec.file, texBase, maxTexSize, anisotropy);

    mat = new THREE.MeshStandardMaterial({
      name: `photoreal-${matId}`,
      color: spec.tint,
      map: tr.base,
      normalMap: tr.nrm,
      normalScale: new THREE.Vector2(spec.normalScale, spec.normalScale),
      roughnessMap: tr.rgh,
      roughness: spec.roughness,
      metalness: spec.metalness,
      envMapIntensity: spec.envIntensity * envScale,
      emissive: spec.emissive ?? pm?.emissive ?? 0x000000,
      emissiveIntensity: spec.emissiveIntensity ?? pm?.emissiveIntensity ?? 0,
      transparent: xrayActive,
      opacity: xrayActive ? 0.52 : 1.0,
    });

    const isGlass = Boolean(spec.isGlass);
    const isStained = Boolean(spec.isStainedGlass);
    const isOpaqueArch = !isGlass && !isStained;
    const weatherStr = spec.weatherStrength;
    const roleNum = roleToNum(spec.role);
    const keepTop = spec.keepTopColor ? 1.0 : 0.0;
    const tileVec = new THREE.Vector2(spec.tileM[0], spec.tileM[1]);
    const reflTintColor = new THREE.Color(spec.glassReflectTint ?? spec.tint);

    // (stained glass and the ground carry no building number)
    const own = opts.designed && !isStained && !matId.startsWith('street_') ? opts.designed.glsl : null;
    if (own) { mat.defines = { ...mat.defines, PJ_DESIGNED: '' }; if (matId === 'b_stucco' || matId === 'b_concrete') mat.defines.PJ_PAINTED = ''; }

    mat.onBeforeCompile = (shader) => {
      if (own) shader.uniforms.uPjLight = { value: own.table };
      shader.uniforms.uPjWeatherStr = { value: weatherStr };
      shader.uniforms.uPjNightK = nightUniform;
      shader.uniforms.uPjWet = wetUniform;
      shader.uniforms.uPjOvercast = overcastUniform;
      shader.uniforms.uPjRole = { value: roleNum };
      shader.uniforms.uPjKeepTop = { value: keepTop };
      shader.uniforms.uPjTileM = { value: tileVec };
      shader.uniforms.uPjGlassReflTint = { value: reflTintColor };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec3 vPjWorldPos;
varying vec3 vPjWorldNrm;
${own ? own.vertexHead : ''}`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
vec4 pjWp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  pjWp = instanceMatrix * pjWp;
#endif
pjWp = modelMatrix * pjWp;
vPjWorldPos = pjWp.xyz;
vPjWorldNrm = inverseTransformDirection(transformedNormal, viewMatrix);
${own ? own.vertexMain : ''}`,
        );

      const fragHook = isStained ? GLSL_STAINED_GLASS_FRAG : isGlass ? GLSL_GLASS_FRAG : GLSL_WEATHER_AND_NIGHT_OPAQUE;
      let fs = shader.fragmentShader.replace('#include <common>', `#include <common>\n${GLSL_ARCH_COMMON}\n${own ? own.fragmentHead : ''}`);
      if (isOpaqueArch) {
        fs = fs
          .replace('#include <map_fragment>', GLSL_TRIPLANAR_MAP_FRAG)
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness;\n' + GLSL_TRIPLANAR_ROUGH_FRAG)
          // Both the derivative tangent frame and normal sample need the projected UV.
          .replace('#include <normal_fragment_begin>', '#define vNormalMapUv uvDom\n#include <normal_fragment_begin>')
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n#undef vNormalMapUv');
      }
      fs = fs.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${fragHook}`);
      shader.fragmentShader = fs;
    };
    mat.customProgramCacheKey = () => `pj-arch-v4-${isStained ? 'stained' : isGlass ? 'glass' : 'opaque'}`;

    cache.set(matId, mat);
    return mat;
  };

  return {
    getMaterial,
    setNight(nightK: number) {
      nightUniform.value = Math.max(0, Math.min(1, nightK));
    },
    setAtmosphere(nightK: number, wet: number, overcast: number) {
      nightUniform.value = Math.max(0, Math.min(1, nightK));
      wetUniform.value = Math.max(0, Math.min(1, wet));
      overcastUniform.value = Math.max(0, Math.min(1, overcast));
    },
    setXrayFade(xrayOn: boolean) {
      xrayActive = xrayOn;
      for (const m of cache.values()) {
        m.transparent = xrayOn;
        m.opacity = xrayOn ? 0.52 : 1.0;
        m.needsUpdate = true;
      }
    },
    dispose() {
      for (const m of cache.values()) m.dispose();
      cache.clear();
    },
  };
}

// ── WebGPU TSL Photoreal v4 Architectural Material Maker (Live Desktop/Mobile WebGPU Apex!) ──

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface PhotorealAtmosphereState {
  wet?: number;
  overcast?: number;
  sunDir?: THREE.Vector3;
  sunCol?: THREE.Color;
}

const WEBGPU_GLASS_SKY = uniform(0.75);
const WEBGPU_GLASS_NIGHT = uniform(0.0);
const WEBGPU_GLASS_SUN = uniform(new THREE.Vector3(-0.62, 0.52, 0.58).normalize());
export const WEBGPU_GLASS_SUN_COL = uniform(new THREE.Color(1.0, 0.95, 0.86));
const WEBGPU_ARCH_WET = uniform(0.0);
const WEBGPU_ARCH_OVERCAST = uniform(0.0);

/** `?bounce=0`: no light off the street, for A/B */
const STREET_BOUNCE = !(typeof location !== 'undefined' && /[?&]bounce=0/.test(location.search));
/**
 * Sunlight the street and the walls opposite throw back at a wall (radiance per unit of albedo). A shaded wall gets about as much from the sunlit
 * ground as from the sky; without it, shade went near black. Strongest low down and on soffits, none on roofs, gone at night and under cloud.
 */
export function streetBounceTsl(): N {
  const day: N = WEBGPU_GLASS_SUN.y.clamp(0, 1).mul(float(1.0).sub(WEBGPU_GLASS_NIGHT)).mul(float(1.0).sub(WEBGPU_ARCH_OVERCAST.mul(0.75)));
  const low: N = mix(float(0.42), float(1.0), positionWorld.y.max(0.0).mul(-1 / 32).exp());
  return color(0xfff0dc).mul(WEBGPU_GLASS_SUN_COL).mul(float(1.0).sub(normalWorldGeometry.y).clamp(0, 2)).mul(low).mul(day).mul(facingLitTsl(normalWorldGeometry, WEBGPU_GLASS_SUN)).mul(STREET_BOUNCE ? (ACROSS ? 0.42 : 0.26) : 0);
}

export function updatePhotorealWebGPUAtmosphere(nightK: number, sun?: THREE.DirectionalLight, atm?: PhotorealAtmosphereState): void {
  const nk = Math.max(0, Math.min(1, nightK));
  const ov = Math.max(0, Math.min(1, atm?.overcast ?? 0));
  const wt = Math.max(0, Math.min(1, atm?.wet ?? 0));
  WEBGPU_GLASS_NIGHT.value = nk;
  WEBGPU_ARCH_OVERCAST.value = ov;
  WEBGPU_ARCH_WET.value = wt;
  WEBGPU_GLASS_SKY.value = Math.max(0.14, 0.82 * (1 - nk * 0.78) * (1 - ov * 0.28));
  if (atm?.sunDir) {
    WEBGPU_GLASS_SUN.value.copy(atm.sunDir).normalize();
  } else if (sun) {
    WEBGPU_GLASS_SUN.value.copy(sun.position).normalize();
  }
  if (atm?.sunCol) {
    WEBGPU_GLASS_SUN_COL.value.copy(atm.sunCol);
  } else if (sun) {
    WEBGPU_GLASS_SUN_COL.value.copy(sun.color);
  }
}

export function createPhotorealWebGPUArchMaterial(
  matId: string,
  pm?: PartMaterial,
  opts: { texBase?: string; envScale?: number; maxTexSize?: number; anisotropy?: number; disableCrownLed?: boolean; /** each building lit by its own design (designedLight.ts); its geometry carries `pjBld` */ designed?: DesignedLight } = {},
): THREE_GPU.MeshStandardNodeMaterial {
  const texBase = opts.texBase ?? '/games/apex/tex/bld/';
  const envScale = opts.envScale ?? 1.0;
  const maxTexSize = opts.maxTexSize ?? 2048;
  const anisotropy = opts.anisotropy ?? 4;
  const spec = getPhotorealTexSpec(matId);
  const wallOf = spec.isGlass || spec.isStainedGlass ? null : getWallSet(matId);
  const wallMap = wallOf ? { a: wallTex(wallOf.set.a, texBase, maxTexSize, anisotropy), n: wallTex(wallOf.set.n, texBase, maxTexSize, anisotropy), grime: wallTex('grime', texBase, maxTexSize, 2) } : null;
  const tr = wallMap ? { base: wallMap.a, nrm: wallMap.n, rgh: wallMap.n } : getTriplet(spec.file, texBase, maxTexSize, anisotropy);

  const mat = new THREE_GPU.MeshStandardNodeMaterial();
  mat.name = `photoreal-gpu-${matId}`;
  mat.envMapIntensity = spec.envIntensity * envScale;
  // Bind real per-material textures & scalar properties onto the material object and read them via
  // ArchMaterialReference.
  // Result: ALL ~45 materials keep 100% unique textures, tints, roughness, metalness, patina & tile
  // scales while compiling into ONLY 3 shared WebGPU WGSL pipelines (opaque / glass / stained)!
  mat.map = tr.base;
  mat.normalMap = tr.nrm;
  mat.roughnessMap = tr.rgh;
  const wall = getArchWallTint(matId, wallOf?.set);
  mat.color.copy(wall.tint);
  mat.normalScale.set(spec.normalScale, spec.normalScale);
  // Keep built-in scalar keys uniform across the shared pipeline; actual physical values live in pjPhys!
  mat.roughness = 0.5;
  mat.metalness = 0.0;
  const baseEmHex = spec.emissive ?? pm?.emissive ?? 0x000000;
  const baseEmInt = baseEmHex ? (spec.emissiveIntensity ?? pm?.emissiveIntensity ?? 0.5) : 0.0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mAny = mat as any;
  mAny.pjInvTile = new THREE.Vector2(1 / spec.tileM[0], 1 / spec.tileM[1]);
  mAny.pjPhys = new THREE.Vector4(wallOf ? wallOf.rough : spec.roughness, spec.metalness, spec.weatherStrength, spec.role === 'patina' ? 1.0 : 0.0);
  mAny.pjFlags = new THREE.Vector4(
    spec.keepTopColor ? 0.0 : 1.0,
    spec.role === 'heritage' || spec.role === 'patina' ? 1.0 / wall.gain : 0.0,   // the uplights multiply the wall colour: keep the night level
    !opts.disableCrownLed && spec.role === 'modern_metal' ? 1.0 : 0.0,
    0.0,
  );
  mAny.pjBaseEm = new THREE.Color(baseEmHex).multiplyScalar(baseEmInt);
  mAny.pjReflTint = new THREE.Color(spec.glassReflectTint ?? spec.tint);

  const ref = (property: string, type: string): N => new ArchMaterialReference(property, type, mat);
  const uInvTile: N = ref('pjInvTile', 'vec2');
  const uTint: N = ref('color', 'color');
  const uNormalScale: N = ref('normalScale', 'vec2');
  const uPhys: N = ref('pjPhys', 'vec4'); // x=rough, y=metal, z=weatherStr, w=isPatina
  const uFlags: N = ref('pjFlags', 'vec4'); // x=addBallast, y=heritage uplight, z=isModernMetal
  const uRough: N = uPhys.x;
  const uMetal: N = uPhys.y;
  const uWs: N = uPhys.z;
  const uIsPatina: N = uPhys.w;
  const uAddBallast: N = uFlags.x;
  const uIsHeritage: N = uFlags.y;
  const uIsModernMetal: N = uFlags.z;
  const uBaseEmCol: N = ref('pjBaseEm', 'color');
  const uReflTintM: N = ref('pjReflTint', 'color');

  // a designed building's own storeys count from its own ground floor, not from the sea
  const lum = opts.designed && !spec.isStainedGlass ? opts.designed.rows() : null, lit = lum ? opts.designed!.light() : null;
  const pw: N = positionWorld;
  const p: N = lum ? vec3(pw.x, pw.y.sub(lum.base), pw.z) : pw;
  const Nrm: N = normalWorldGeometry.normalize();   // the wall's own normal: normalWorld is the bumped one once normalNode is set, which speckled the rooms and panes
  const wallMask: N = float(1.0).sub(Nrm.y.abs()).clamp(0, 1);
  const topMask: N = smoothstep(float(0.68), float(0.90), Nrm.y);
  const bCell: N = floor(p.xz.div(44.0));
  const bHash: N = lum ? lum.hash : fract(sin(dot(bCell, vec2(127.1, 311.7))).mul(43758.5453));
  const bHash2: N = lum ? lum.hash2 : fract(sin(dot(bCell.add(vec2(17.3, 41.9)), vec2(127.1, 311.7))).mul(43758.5453));
  const uReflTint: N = lum && spec.isGlass ? mix(uReflTintM, lum.glass, 0.75) : uReflTintM;
  const nightSmooth: N = smoothstep(float(0.12), float(0.92), WEBGPU_GLASS_NIGHT);
  const horizC: N = Nrm.x.abs().greaterThan(float(0.5)).select(p.z, p.x);

  const uvX: N = vec2(p.z, p.y).mul(uInvTile);
  const uvY: N = vec2(p.x, p.z).mul(uInvTile);
  const uvZ: N = vec2(p.x, p.y).mul(uInvTile);
  const isXDom: N = abs(Nrm.x).greaterThan(abs(Nrm.z));
  const isYDom: N = abs(Nrm.y).greaterThan(float(0.62));
  const dominantWallUv: N = isXDom.select(uvX, uvZ);
  const dominantAnyUv: N = isYDom.select(uvY, dominantWallUv);
  // Exact analytical world-space tangent basis matching the dominant world-projected UV (fixes broken UV-derivative normalMap()!)
  const wallT: N = isXDom.select(vec3(0.0, 0.0, 1.0), vec3(1.0, 0.0, 0.0));
  const wallB: N = vec3(0.0, 1.0, 0.0);
  const anyT: N = isYDom.select(vec3(1.0, 0.0, 0.0), wallT);
  const anyB: N = isYDom.select(vec3(0.0, 0.0, 1.0), wallB);

  if (spec.isStainedGlass) {
    // WebGPU TSL Antique Leaded Cathedral Stained Glass (0 extra texture fetches; dark antique leaded glass by day -> candlelit sanctuary glow by night!)
    const mullX: N = smoothstep(float(0.06), float(0.14), fract(horizC.div(1.15)).sub(0.5).abs());
    const barY: N = smoothstep(float(0.04), float(0.09), fract(p.y.div(1.45)).sub(0.5).abs());
    const qF: N = fract(vec2(horizC.mul(2.8).add(p.y.mul(1.5)), horizC.mul(2.8).sub(p.y.mul(1.5))));
    const qLead: N = smoothstep(float(0.08), float(0.16), qF.x)
      .mul(float(1).sub(smoothstep(float(0.84), float(0.92), qF.x)))
      .mul(smoothstep(float(0.08), float(0.16), qF.y))
      .mul(float(1).sub(smoothstep(float(0.84), float(0.92), qF.y)));
    const glassMask: N = mullX.mul(barY).mul(qLead);
    const medCell: N = floor(vec2(horizC.mul(0.9), p.y.mul(0.7)));
    const h: N = fract(sin(dot(medCell, vec2(127.1, 311.7))).mul(43758.5453));
    const c1: N = mix(color(0xad6b1a), color(0x751714), smoothstep(float(0.38), float(0.52), h));
    const jewel: N = mix(c1, color(0x182957), smoothstep(float(0.68), float(0.84), h));
    mat.colorNode = mix(color(0x0c0c0e), jewel.mul(0.34), glassMask);
    const litJewel: N = mix(jewel, color(0xf29e38), float(0.38));
    mat.emissiveNode = litJewel.mul(glassMask).mul(mix(float(0.03), float(1.25), smoothstep(float(0.18), float(0.92), WEBGPU_GLASS_NIGHT)));
    mat.roughnessNode = float(0.15);
    mat.metalnessNode = float(0.14);
    mat.customProgramCacheKey = () => 'pj-arch-tsl-v7-stained';
  } else if (spec.isGlass) {
    // Facade-tangent architectural bays + world-anchored clamped clouds + ALU 3D ray-box interior mapping
    // + physical dielectric Fresnel (F0=0.045) with zero unshadowed daytime emissive sky/sun double-counting!
    const baseTex: N = texture(tr.base, dominantWallUv);
    const rghTex: N = texture(tr.rgh, dominantWallUv);
    const nrmTex: N = texture(tr.nrm, dominantWallUv);
    const tnG: N = nrmTex.rgb.mul(2.0).sub(1.0);
    const nWG: N = normalize(wallT.mul(tnG.x.mul(uNormalScale.x)).add(wallB.mul(tnG.y.mul(uNormalScale.y))).add(Nrm.mul(max(float(0.18), tnG.z))));
    mat.normalNode = normalize(cameraViewMatrix.mul(vec4(nWG, 0.0)).xyz);   // world -> view (transformDirection(cameraViewMatrix) goes view -> world: the normal turned with the camera)

    const gN: N = normalize(vec3(Nrm.x, float(0.0), Nrm.z).add(vec3(1e-5, 0.0, 0.0)));
    const gT: N = normalize(vec3(gN.z.negate(), float(0.0), gN.x));
    const V: N = pw.sub(cameraPosition).normalize();
    const camDistG: N = pw.sub(cameraPosition).length();
    const verticalWallG: N = smoothstep(float(0.45), float(0.85), wallMask);
    const isLobby = matId === 'street_lobby';
    const isGroundG: N = isLobby ? float(1.0) : float(1.0).sub(step(float(4.6), p.y));
    const bayW: N = mix(float(2.3), float(3.0), isGroundG);
    const floorH: N = mix(float(3.7), float(4.6), isGroundG);
    const alongG: N = dot(p.xz, gT.xz);
    const floorV: N = isLobby ? positionGeometry.y.add(0.5).clamp(0.001, 0.999) : mix(p.y.sub(4.6).div(3.7).add(1.0), p.y.div(4.6), isGroundG);
    const uvC: N = vec2(alongG.div(bayW), floorV);
    const paneId: N = floor(uvC);
    const bayF: N = fract(uvC);
    const roomId: N = floor(vec2(uvC.x.mul(0.5), floorV));
    const farG: N = smoothstep(float(140.0), float(260.0), camDistG);

    const h: N = mix(fract(sin(dot(roomId.add(vec2(3.1, 7.7)), vec2(127.1, 311.7))).mul(43758.5453)), float(0.5), farG);
    const h2: N = mix(fract(sin(dot(paneId.add(vec2(11.3, 19.7)), vec2(127.1, 311.7))).mul(43758.5453)), float(0.5), farG);
    const h3: N = mix(fract(sin(dot(roomId.add(vec2(29.3, 5.3)), vec2(127.1, 311.7))).mul(43758.5453)), float(0.5), farG);

    // 3D Ray-Box Interior Mapping (ceiling troffers, floor, desk/counter, side wall depth AO, upper-only blinds)
    const roomW: N = bayW.mul(2.0);
    const roomD: N = mix(float(3.6), float(5.6), isGroundG);
    const rf: N = vec2(fract(uvC.x.mul(0.5)), bayF.y);
    const rdN: N = vec3(dot(V, gT).div(roomW), V.y.div(floorH), max(dot(V, gN.negate()), float(0.06)).div(roomD));
    const sx: N = mix(float(-1e-4), float(1e-4), step(0.0, rdN.x));
    const sy: N = mix(float(-1e-4), float(1e-4), step(0.0, rdN.y));
    const tx: N = step(0.0, rdN.x).sub(rf.x).div(rdN.x.add(sx));
    const ty: N = step(0.0, rdN.y).sub(rf.y).div(rdN.y.add(sy));
    const tz: N = float(1.0).div(rdN.z);
    const tHit: N = min(tz, min(tx, ty));
    const hit: N = vec3(rf.x.add(rdN.x.mul(tHit)), rf.y.add(rdN.y.mul(tHit)), rdN.z.mul(tHit));
    const isBack: N = step(tz, min(tx, ty));
    const isY: N = float(1.0).sub(isBack).mul(step(ty, tx));
    const isCeil: N = isY.mul(step(0.0, rdN.y));
    const isFloor: N = isY.sub(isCeil);
    const isSide: N = float(1.0).sub(isBack).sub(isY);
    const cg: N = fract(vec2(hit.x.mul(2.0), hit.z.mul(2.0)));
    const troffer: N = smoothstep(float(0.18), float(0.26), cg.x).mul(float(1.0).sub(smoothstep(float(0.74), float(0.82), cg.x)))
      .mul(smoothstep(float(0.22), float(0.30), cg.y)).mul(float(1.0).sub(smoothstep(float(0.70), float(0.78), cg.y))).mul(isCeil);
    const desk: N = mix(mix(float(0.56), float(0.72), isGroundG), float(1.0), smoothstep(float(0.28), float(0.34), hit.y));
    const wallTone: N = mix(mix(color(0x474036), color(0x2e3640), h), color(0xa08e78), isGroundG);
    const flrTone: N = mix(color(0x141312), color(0x746b60), isGroundG);
    const boxSurf: N = mix(color(0x525257), color(0xa6a29a), isGroundG).mul(isCeil)
      .add(flrTone.mul(isFloor))
      .add(wallTone.mul(desk).mul(isBack))
      .add(wallTone.mul(float(0.50).add(float(1.0).sub(hit.z).mul(0.42))).mul(isSide));
    const edgeAO: N = float(0.56).add(smoothstep(float(0.0), float(0.14), min(hit.x, float(1.0).sub(hit.x)))
      .mul(smoothstep(float(0.0), float(0.14), min(hit.y, float(1.0).sub(hit.y)))).mul(0.44));
    const blindCut: N = float(0.38).add(h3.mul(0.44));
    const hasBlind: N = step(float(0.52), h2).mul(float(1.0).sub(isGroundG)).mul(float(1.0).sub(farG));
    const inBlind: N = step(blindCut, bayF.y).mul(hasBlind);
    const slat: N = float(0.62).add(sin(bayF.y.mul(54.0)).mul(0.5).add(0.5).mul(0.38)).mul(float(0.22).add(h3.mul(0.14)));
    const boxShade: N = mix(boxSurf.mul(edgeAO), color(0x29292b), farG);

    const floorClust: N = fract(sin(dot(vec2(bHash.mul(19.3).add(paneId.y.mul(0.37)), floor(paneId.y.mul(0.5))), vec2(127.1, 311.7))).mul(43758.5453));
    const occCut: N = bHash.greaterThan(float(0.68)).select(float(0.52), bHash.greaterThan(float(0.30)).select(float(0.66), float(0.78)));
    const roomLit: N = mix(smoothstep(occCut, occCut.add(0.10), mix(h, floorClust, float(0.48))), float(1.0).sub(occCut), farG);
    const lobbyLit: N = isLobby ? float(1.0) : isGroundG.mul(smoothstep(float(0.22), float(0.55), h3));
    const activeLit: N = max(lit ? roomLit.mul(mix(float(1.0), lit.rooms, nightSmooth)) : roomLit, lobbyLit).clamp(0, 1);
    const officeCol: N = mix(color(0xffd694), color(0xd6ecff), smoothstep(float(0.58), float(0.92), h3));
    const lampCol: N = mix(officeCol, color(0xffd18f), isGroundG.mul(0.65));
    const dayIn: N = float(0.44).add(isGroundG.mul(0.22)).mul(float(1.0).sub(WEBGPU_GLASS_NIGHT.mul(0.84))).mul(float(1.0).sub(WEBGPU_ARCH_OVERCAST.mul(0.25)));
    const lampK: N = activeLit.mul(float(0.20).add(WEBGPU_GLASS_NIGHT.mul(1.15))).mul(float(0.55).add(h2.mul(0.45)));
    const roomBase: N = boxShade.mul(lampCol.mul(lampK).add(dayIn)).add(lampCol.mul(troffer).mul(lampK).mul(0.95));
    const roomCol: N = mix(roomBase, color(0xf2e8db).mul(slat).mul(lampCol.mul(lampK.mul(0.5)).add(dayIn.add(0.18))), inBlind);

    // Calm per-pane flatness + physical F0=0.045 Fresnel + WORLD-ANCHORED grazing-clamped cloud deck!
    const paneTilt: N = vec3(h2.sub(0.5).mul(0.020), h3.sub(0.5).mul(0.014), h.sub(0.5).mul(0.020));
    const bow: N = PANES ? bayF.sub(0.5).mul(float(1.0).sub(smoothstep(60.0, 200.0, camDistG))).mul(h2.mul(0.030).sub(0.009)) : vec2(0, 0);   // sealed panes bow, each by its own amount
    const paneNrm: N = Nrm.add(paneTilt).add(gT.mul(bow.x)).add(vec3(0, bow.y, 0)).normalize();
    const Rv: N = V.sub(paneNrm.mul(V.dot(paneNrm).mul(2)));
    const ndv: N = float(1.0).sub(V.dot(paneNrm).abs()).clamp(0, 1);
    const fres: N = float(0.11).add(pow(ndv, float(4.2)).mul(0.69)).clamp(0.04, 0.80);   // coated double glazing mirrors about 11% head-on, not 4.5%

    const sunElevG: N = clamp(WEBGPU_GLASS_SUN.y.mul(1.7), 0.0, 1.0);
    const goldAmtG: N = smoothstep(float(0.02), float(0.14), WEBGPU_GLASS_SUN.y).mul(float(1.0).sub(smoothstep(float(0.24), float(0.48), WEBGPU_GLASS_SUN.y)));
    const rayLen: N = min(float(3200.0), float(1500.0).sub(p.y).div(max(Rv.y, float(0.22))));
    const clUv: N = p.xz.add(Rv.xz.mul(rayLen)).div(1800.0);
    const cw1: N = sin(clUv.x.mul(2.3).add(sin(clUv.y.mul(1.7)).mul(0.9))).mul(0.5).add(0.5);
    const cw2: N = sin(clUv.y.mul(3.1).sub(clUv.x.mul(1.4)).add(1.3)).mul(0.5).add(0.5);
    const cloudBand: N = cw1.mul(0.62).add(cw2.mul(0.38));
    const horizClear: N = mix(color(0x9fb8d4), color(0xbfd4e8), sunElevG);
    const horizSky: N = mix(horizClear, color(0xd98f55), goldAmtG.mul(0.72));
    const zenithClear: N = mix(color(0x284d8a), color(0x1f52a0), sunElevG);
    const zenithSky: N = mix(zenithClear, color(0x243b6d), goldAmtG.mul(0.58));
    const skyBase: N = mix(horizSky, zenithSky, smoothstep(float(0.0), float(0.55), Rv.y));
    const skyClouds: N = mix(skyBase, mix(color(0xf5c898), color(0xf2f6fa), sunElevG), smoothstep(float(0.48), float(0.80), cloudBand).mul(smoothstep(float(0.06), float(0.28), Rv.y)).mul(0.42));
    const overcastSky: N = mix(color(0x6e7884), color(0x363e49), smoothstep(float(0.0), float(0.62), Rv.y));
    const skyWx: N = mix(skyClouds, overcastSky, WEBGPU_ARCH_OVERCAST);
    // by day the street and the walls opposite are lit: panes near the ground mirror them, not a black void
    const canyonDay: N = mix(color(0x5c5f61), color(0x9c968c), smoothstep(float(-0.35), float(0.08), Rv.y));
    const canyonRefl: N = mix(canyonDay, mix(color(0x0a0c0f), color(0x201d1a), smoothstep(float(-0.35), float(0.08), Rv.y)), max(WEBGPU_GLASS_NIGHT, WEBGPU_ARCH_OVERCAST.mul(0.45)));
    const canyonVis: N = mix(float(0.28), float(0.88), smoothstep(float(3.0), float(38.0), p.y));
    const reflFar: N = mix(canyonRefl, skyWx, smoothstep(mix(float(0.14), float(-0.02), canyonVis), mix(float(0.36), float(0.12), canyonVis), Rv.y));
    const opposite: N = ACROSS ? acrossStreetTsl(p, Rv, gN, camDistG, WEBGPU_GLASS_SUN, WEBGPU_GLASS_SUN_COL, WEBGPU_GLASS_NIGHT, WEBGPU_ARCH_OVERCAST).toVar() : vec4(0, 0, 0, 0);
    const refl: N = mix(reflFar, opposite.rgb, opposite.a);

    const rawGlass0: N = baseTex.rgb.mul(uTint);
    const rawGlassBase: N = lum ? lum.glass.mul(dot(rawGlass0, vec3(0.299, 0.587, 0.114)).mul(1.5)) : rawGlass0;
    const glassLuma: N = dot(rawGlassBase, vec3(0.299, 0.587, 0.114));
    const glassBase: N = mix(rawGlassBase, vec3(glassLuma, glassLuma, glassLuma).mul(0.82), WEBGPU_ARCH_OVERCAST.mul(0.70));
    const edge: N = bayF.x.sub(0.5).abs();
    const jamb: N = float(1.0).sub(smoothstep(float(0.448), float(0.498), edge).mul(float(1.0).sub(smoothstep(float(70.0), float(165.0), camDistG))).mul(verticalWallG).mul(0.68));
    const slabBand: N = mix(float(1.0), smoothstep(float(0.0), float(0.05), bayF.y).mul(float(1.0).sub(smoothstep(float(0.93), float(1.0), bayF.y))), verticalWallG.mul(float(1.0).sub(isGroundG.mul(0.4))));
    const sheenTint: N = mix(uReflTint, color(0x8a939e), WEBGPU_ARCH_OVERCAST.mul(0.60));
    const glassDay: N = mix(roomCol.mul(mix(color(0xffffff), uReflTint, float(0.22))), refl.mul(sheenTint), fres.mul(mix(float(0.58), float(0.92), canyonVis)).clamp(opposite.a.mul(0.24).add(0.06), 0.78));
    const sheetW: N = mix(float(0.28), float(0.06), isGroundG);
    const tintSheet: N = glassBase.mul(sheetW).add(glassDay.mul(float(1.0).sub(sheetW.mul(0.45))));
    mat.colorNode = mix(glassBase.mul(0.90), mix(glassBase.mul(0.30), tintSheet, slabBand), verticalWallG).mul(jamb);

    // Emissive holds lit interiors, street lobbies, signature crowns, and a calm F0=0.045 canyon-weighted Fresnel sky bounce
    // (no sunGlint, no un-anchored clouds — keeps shaded towers readable without unshadowed glare sweeping across panes!).
    const lightGain: N = mix(float(0.08), float(1.25), nightSmooth);
    const interiorGlow: N = mix(boxShade.mul(lampCol).mul(lampK).mul(0.90).add(lampCol.mul(troffer).mul(lampK).mul(0.75)),
      lampCol.mul(lampK).mul(slat).mul(0.40), inBlind).mul(slabBand).mul(verticalWallG).mul(lightGain).mul(jamb);
    // a mirror shows the lit street whether or not the sun reaches the pane; coated glass mirrors nearly neutral, whatever its body colour
    const skyAmbRim: N = refl.mul(mix(sheenTint, color(0xd8dee4), float(0.5))).mul(fres).mul(mix(mix(float(0.95), float(0.62), canyonVis), float(0.14), smoothstep(float(0.18), float(0.90), WEBGPU_GLASS_NIGHT))).mul(slabBand).mul(verticalWallG).mul(jamb);

    // Signature modern glass crown accent (~28% of towers)
    const isSigMod: N = smoothstep(float(0.71), float(0.73), bHash);
    const crownBand: N = smoothstep(float(65.0), float(140.0), p.y).mul(smoothstep(float(0.88), float(0.98), fract(p.y.div(14.8)))).mul(wallMask);
    const sigCol: N = mix(color(0xf8e0ad), color(0x6cd6ff), smoothstep(float(0.35), float(0.65), bHash2));
    const sigGlow: N = sigCol.mul(isSigMod).mul(crownBand).mul(nightSmooth).mul(0.95);

    // By day a room is lit from inside and through its own glass, not by the light on the wall outside: in shade these rooms were black.
    const dayRoom: N = lampCol.mul(activeLit).mul(0.24).add(color(0xe6f0ff).mul(rdN.z.mul(tHit).mul(-1.5).exp()).mul(WEBGPU_GLASS_SUN.y.clamp(0, 1)).mul(0.26));
    const dayGlow: N = mix(boxShade.mul(isLobby ? float(1.0) : mix(float(2.4), float(2.2), isGroundG)).mul(dayRoom).add(lampCol.mul(troffer).mul(activeLit).mul(0.42)), color(0xf2e8db).mul(slat).mul(0.10), inBlind)
      .mul(mix(color(0xffffff), uReflTint, float(0.35))).mul(float(1.0).sub(fres)).mul(float(1.0).sub(WEBGPU_GLASS_NIGHT)).mul(slabBand).mul(verticalWallG).mul(jamb);

    mat.emissiveNode = interiorGlow.add(dayGlow).add(lit ? lit.line.mul(1.1).add(lit.wash.mul(0.07)).mul(nightSmooth) : sigGlow).add(skyAmbRim);
    mat.roughnessNode = mix(rghTex.g.mul(uRough.mul(1.25)).clamp(0.06, 0.30), float(0.045), WEBGPU_ARCH_WET.mul(0.65));
    mat.metalnessNode = uMetal.mul(0.35);
    mat.customProgramCacheKey = () => `pj-arch-tsl-v15-glass-${lum ? 'designed-' : ''}${isLobby ? 'lobby-' : ''}${spec.file}`;
  } else {
    // Opaque Photoreal Masonry, Stone, Patina & Architectural Metals — keyed per texture triplet so every material samples its real maps!
    // Dominant-plane world-space metric sampling (zero UV stretch on domes/spires/buttresses, 3× fewer texture taps than 3-axis blend!)
    let baseRgb: N, roughTex: N, nWO: N;
    if (wallOf) {
      const w = sampleWall(wallOf.set, tr.base, tr.nrm, isYDom.select(p.xz, isXDom.select(vec2(p.z, p.y), vec2(p.x, p.y))));
      const xy: N = w.xy;
      baseRgb = w.rgb;
      roughTex = w.rough;
      nWO = normalize(anyT.mul(xy.x).add(anyB.mul(xy.y)).add(Nrm.mul(sqrt(max(float(0.01), float(1.0).sub(dot(xy, xy)))))));
    } else {
      baseRgb = texture(tr.base, dominantAnyUv).rgb;
      roughTex = texture(tr.rgh, dominantAnyUv).g;
      // Exact analytical world-space tangent-frame normal mapping (every stone course, flute, mortar joint & steel seam catches real sunlight!)
      const tnO: N = texture(tr.nrm, dominantAnyUv).rgb.mul(2.0).sub(1.0);
      nWO = normalize(anyT.mul(tnO.x.mul(uNormalScale.x)).add(anyB.mul(tnO.y.mul(uNormalScale.y))).add(Nrm.mul(max(float(0.08), tnO.z))));
    }
    mat.normalNode = normalize(cameraViewMatrix.mul(vec4(nWO, 0.0)).xyz);   // world -> view (transformDirection(cameraViewMatrix) goes view -> world: the normal turned with the camera)

    const blkId: N = floor(vec2(horizC.div(2.4), p.y.div(1.2)));
    const blkH: N = fract(sin(dot(blkId, vec2(127.1, 311.7))).mul(43758.5453));
    // Distance anti-aliasing: smoothly fade sub-pixel masonry courses, ledges & streaks on distant skyscrapers (zero moire/shimmer!)
    const camDist: N = pw.sub(cameraPosition).length();
    const aaNear: N = float(1.0).sub(smoothstep(float(140.0), float(480.0), camDist));
    const blkVar: N = wallOf ? float(1.0) : float(1.0).add(blkH.sub(0.5).mul(0.09).mul(uWs).mul(wallMask).mul(aaNear));

    const storyF: N = fract(p.y.div(3.7));
    const underLedgeAO: N = float(1.0).sub(float(1.0).sub(smoothstep(float(0.0), float(0.24), float(1.0).sub(storyF))).mul(0.16).mul(uWs).mul(wallMask).mul(aaNear));

    const col1: N = floor(p.x.add(p.z).mul(2.15));
    const h1: N = fract(sin(col1.mul(12.9898)).mul(43758.5453));
    const h2: N = fract(h1.mul(7.13).add(0.37));
    const run1: N = fract(p.y.div(float(4.2).add(h2.mul(5.8))).add(h1));
    // the drawn walls carry the station's grime map: soot in broad patches, and runs that start under each floor's ledge and fade on the way down
    const grimeT: N = wallMap ? texture(wallMap.grime, vec2(horizC, p.y).div(8.0)) : null;
    const streak1: N = grimeT ? smoothstep(float(0.34), float(0.86), grimeT.g).mul(float(0.35).add(storyF.mul(0.65))).mul(wallMask) : smoothstep(float(0.64), float(0.96), h1).mul(pow(run1, float(1.85))).mul(wallMask).mul(aaNear);
    const baseGrime: N = float(1.0).sub(smoothstep(float(0.0), float(14.0), p.y)).mul(0.24).mul(wallMask);
    const macro1: N = sin(p.x.mul(0.055).add(sin(p.z.mul(0.042)))).mul(sin(p.z.mul(0.06).add(p.y.mul(0.015)))).mul(0.5).add(0.5);
    const soot: N = grimeT ? smoothstep(float(0.44), float(0.80), grimeT.r) : float(0.0);
    const dark: N = float(1.0).sub(soot.mul(uMetal.oneMinus().mul(0.18).add(0.04))).mul(float(1.0).sub(streak1.mul(0.27).add(baseGrime).add(macro1.mul(0.12)).mul(uWs))).clamp(0.54, 1.08);

    const rawCol: N = (lum && (matId === 'b_stucco' || matId === 'b_concrete') ? baseRgb.mul(uTint).mul(lum.wall) : baseRgb.mul(uTint)).mul(blkVar).mul(underLedgeAO).mul(dark);
    const patS: N = smoothstep(float(0.32), float(0.78), macro1.mul(0.65).add(streak1.mul(0.7)));
    const patCol: N = mix(rawCol.mul(0.85).add(color(0x569480).mul(0.22)), color(0x30281e), patS.mul(0.48));
    const patBlended: N = mix(rawCol, patCol, uIsPatina);

    const ballast: N = mix(color(0x2e3033), color(0x474540), macro1);
    const baseCol: N = mix(patBlended, ballast, topMask.mul(0.78).mul(uAddBallast));
    // Live rain wetness: porous stone/brick/concrete darken naturally and pick up rain-slick sheen streaks along vertical ribs & pooled flat ledges!
    const wallWet: N = WEBGPU_ARCH_WET.mul(float(0.48).add(streak1.mul(0.34)).add(float(1.0).sub(smoothstep(float(0.0), float(12.0), p.y)).mul(0.18)));
    const surfWet: N = mix(wallWet, WEBGPU_ARCH_WET, topMask).clamp(0, 1);
    const colNode: N = baseCol.mul(float(1.0).sub(surfWet.mul(0.28).mul(float(1.0).sub(uMetal)))).toVar();
    const dryRough: N = roughTex.mul(uRough).add(macro1.sub(0.45).mul(wallOf ? 0.06 : 0.16).mul(uWs)).add(soot.mul(0.10)).add(baseGrime.mul(0.5)).clamp(0.12, 0.97);
    mat.colorNode = colNode;
    mat.roughnessNode = mix(dryRough, max(float(0.14), dryRough.mul(0.34)), surfWet);
    mat.metalnessNode = uMetal;

    // Unified Branchless Night Architectural Lighting (Heritage 2750K Tungsten Uplights + 3-Tier Modern Metal Accents + Beacons)
    const hasUp: N = smoothstep(float(0.34), float(0.42), bHash);
    const tierCyc: N = fract(p.y.div(16.0));
    const coneRaw: N = sin(horizC.mul(0.74).add(bHash.mul(6.283))).max(0.0);
    const cone2: N = coneRaw.mul(coneRaw);
    const coneX: N = cone2.mul(cone2);
    const vBeam: N = float(1.0).sub(smoothstep(float(0.0), float(0.88), tierCyc)).mul(smoothstep(float(0.0), float(0.06), tierCyc));
    const crnWash: N = smoothstep(float(32.0), float(88.0), p.y).mul(float(0.45).add(coneX.mul(0.55)));
    const upAmt: N = hasUp.mul(wallMask).mul(vBeam.mul(coneX).mul(0.72).add(crnWash.mul(0.68)));
    const tungCol: N = mix(color(0xffbd66), color(0xffd694), bHash2);
    const heritageEm: N = colNode.mul(tungCol).mul(upAmt).mul(nightSmooth).mul(1.15).mul(uIsHeritage);

    const highC: N = smoothstep(float(42.0), float(125.0), p.y);
    const paraL: N = smoothstep(float(0.90), float(0.985), fract(p.y.div(14.8))).mul(wallMask);
    const finL: N = smoothstep(float(0.92), float(0.99), sin(horizC.mul(0.24).add(bHash.mul(3.14))).abs()).mul(highC).mul(wallMask);
    const isSig: N = smoothstep(float(0.71), float(0.73), bHash);
    const isCons: N = smoothstep(float(0.29), float(0.31), bHash).mul(float(1.0).sub(isSig));
    const sigHue: N = mix(color(0xfce6b8), mix(color(0x6bd1ff), color(0x42e0ad), smoothstep(float(0.50), float(0.72), bHash2)), smoothstep(float(0.25), float(0.50), bHash2));
    const sigEm: N = sigHue.mul(paraL.mul(float(0.45).add(highC.mul(0.55))).add(finL.mul(0.65)).clamp(0, 1)).mul(isSig).mul(1.45);
    const consEm: N = color(0xf5e0bc).mul(paraL.mul(highC).mul(0.70)).mul(isCons).mul(0.75);
    const metalEm: N = sigEm.add(consEm).mul(nightSmooth).mul(uIsModernMetal);

    const beaconEm: N = uBaseEmCol.mul(mix(float(0.25), float(1.35), nightSmooth));
    mat.emissiveNode = (lit ? mix(colNode, vec3(0.32), 0.22).mul(lit.wash).mul(1.7).add(lit.line).mul(nightSmooth) : heritageEm.add(metalEm)).add(beaconEm).add(colNode.mul(streetBounceTsl()).mul(float(1.0).sub(uMetal.mul(0.45))));
    mat.customProgramCacheKey = () => `pj-arch-tsl-v10-opaque-${lum ? 'designed-' + (matId === 'b_stucco' || matId === 'b_concrete' ? 'painted-' : '') : ''}${wallOf ? wallOf.key : spec.file}`;
  }

  return mat;
}
