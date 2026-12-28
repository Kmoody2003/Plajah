/**
 * hairEngine.ts — Plajah Universal MetaHuman Hair Card & Grooming Engine (v4).
 *
 * Production real-time hair architecture inspired by MetaHuman / RE Engine / Naughty Dog grooming,
 * automatically used as the universal standard for ALL hairstyles (short crops, fades, quiffs,
 * curly/afro coils, buns/updos, ponytails, bob/lob, half-up waves, and long layered hair):
 *   1. Synchronized 1024×1024 4-Tier Procedural Hair Atlas:
 *        • Cols 0–1 (Tier 1): Dense inner volume clumps (~90% cohesive coverage, deep inter-clump shadow grooves)
 *        • Cols 2–4 (Tier 2): Sculpted mid-detail wavy locks (~74% coverage, crisp strand ridges & tapered tips)
 *        • Cols 5–6 (Tier 3): Silky outer breakup wisps & rim flyaways (~46% coverage)
 *        • Col  7   (Tier 4): Feathered hairline & baby-hair transition fringe
 *      Generates 3 synchronized textures:
 *        • Albedo + Coverage-Preserving Alpha (alpha-dilated non-black RGB gutters — zero mipmap halos!)
 *        • Cylindrical Strand & Clump Normal Map (3D light wrap around individual hair locks)
 *        • Hair Property Map (R = Kajiya-Kay tangent shift jitter, G = strand roughness, B = crevice AO)
 *   2. Skinning-Aware Dual-Scattering Marschner / Kajiya-Kay Anisotropic Hair Material (`aHairTangent`):
 *        • Uses TRUE per-vertex 3D curve tangents (`aHairTangent`, transformed by `skinMatrix` & `normalMatrix`)
 *          so swept-back crown locks, over-ear temple sweeps, curled coils, and helical S-waves ALL receive
 *          physically accurate curved anisotropic specular ribbons!
 *        • Full 3-lobe Marschner hair shading: primary cuticle highlight (R lobe) + warm melanin internal
 *          bounce (TRT lobe) + backlit forward-scatter rim transmission (TT lobe) + Zinke/Marschner multi-scatter
 *          diffuse wrap so dark hair preserves luminous warmth without ever crushing to flat black.
 *        • Exports structured shader metadata (`userData.isAaaHair`) for 1:1 WebGPU TSL parity (`livingHairMaterial`).
 *   3. Exact Morphed-Skull Root Insertion & Zero-Float Geometry:
 *        • Every guide root (`i = 0`) plants `-2.0 mm` INSIDE the actual morphed skull surface and rises
 *          smoothly along `crownProfileMm` (anatomically capped — ZERO floating beehive or double-shell look!).
 *        • Volumetric 3-vertex arched C-profile cards with ±42° cylindrical normals and 6–22 spline samples.
 *   4. Universal Automatic Groom Modes & Sheet-Driven Grooming (`HairSheetProfile` v2):
 *        • Automatically dispatches hanging/parted/half-up styles, short/fade/textured/quiff/pixie grooms,
 *          volumetric curly/coily/afro spiral clusters, spirally-wrapped sculpted buns/updos, and arched
 *          multi-tier ponytails through the same AAA card + dual-scattering + spring-chain pipeline.
 */

import * as THREE from 'three';
import { REGION, type BodyMap } from './bodyMap';
import type { HairStyle } from './hair';
import type { Scalp } from '../../../services/argilla/creature/hairSystem';

type V3 = [number, number, number];

/** Continuous grooming parameters measured directly from a character sheet (front / 3/4 / profile / back). */
export interface HairSheetProfile {
  /** Horizontal part position on forehead (-1 = far left, 0 = center, +1 = far right). */
  partPosition: number;
  /** Hair loft above the top of the skull dome in metres (e.g. 0.008..0.024). */
  crownLiftM: number;
  /** Side temple fullness past cheeks/ears in metres (e.g. 0.006..0.028). */
  templeVolumeM: number;
  /** Back occipital volume / half-up puff in metres (e.g. 0.010..0.030). */
  backVolumeM: number;
  /** Drop length below crown normalized to total figure height (0.06..0.52). */
  leftLengthRatio: number;
  rightLengthRatio: number;
  backLengthRatio: number;
  /** Wave / curl amplitude (0 = pin-straight, 0.35 = soft S-waves, 0.85 = deep curls). */
  waveAmplitude: number;
  /** Wave / curl cycles along length (1.5..5.5). */
  waveFrequency: number;
  /** Forehead bangs / fringe coverage (0 = open forehead / swept back, 1 = full blunt fringe). */
  bangsCoverage: number;
  /** Upper temple hair swept back toward crown gather while lower locks cascade down (half-up style). */
  halfUpGather: boolean;
  /** Multi-tone melanin palette measured from the character sheet. */
  rootHex: string;
  midHex: string;
  tipHex: string;
  /** Optional 8-band front hair silhouette widths (crown -> shoulder, normalized to head width). */
  frontEnvelope8?: number[];
  /** Whether the character's ears are exposed on the reference sheet (routes temple hair strictly ABOVE & BEHIND ears). */
  earExposed?: boolean;
  /** Measured hair loft above the skull dome in millimetres at [forehead, crownApex, upperOcciput, nape]. */
  crownProfileMm?: [number, number, number, number];
  /** Rear half-up gather height ratio (0 = nape, 0.5 = mid-occiput, 1 = high crown). */
  gatherHeightRatio?: number;
  /** Relative flare width of hanging waves at shoulder/collarbone level (0.8..1.6). */
  shoulderWidthRatio?: number;
}

export interface AaaHairAtlas {
  albedoMap: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  propMap: THREE.DataTexture;
  size: number;
  columns: number;
}

export interface CurvedHairCardGuide {
  points: V3[];
  facing: V3[];
  width: number;
  /** Cross-sectional arch depth ratio (0.16..0.32 gives solid cylindrical volume without harsh edges). */
  arch?: number;
  /** Atlas column index (0..7: 0-1 dense core, 2-4 sculpted locks, 5-6 wispy breakup, 7 hairline fringe). */
  column: number;
  /** Per-card melanin variation multiplier (0.84..1.20). */
  toneJitter?: number;
  /** Root shadow darkening factor (0.44..0.82; inner layers darker than outer layers). */
  rootAo?: number;
  /** Tip width taper ratio (0.14..0.52). */
  tipTaper?: number;
  /** Optional smooth banking twist angle along the hanging length (radians) for organic 3D ribbon waves. */
  bankTwist?: number;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const norm3 = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

// ── 1. Synchronized 1024×1024 4-Tier Procedural AAA Hair Atlas ─────────────────────────────────────────────────

let cachedAtlas: AaaHairAtlas | null = null;

/**
 * Generate (or return cached) synchronized Albedo+Alpha, Cylindrical Normal, and Property (Shift/Rough/AO)
 * maps for Plajah's 4-tier hair card system. Runs in pure typed arrays (safe in Browser and Node tests).
 */
export function getAaaHairAtlas(size = 1024): AaaHairAtlas {
  if (cachedAtlas && cachedAtlas.size === size) return cachedAtlas;
  const steps = hairAtlasSteps(size);
  for (;;) { const s = steps.next(); if (s.done) return s.value; }
}

/** Make the atlas ahead of the first head of hair, a clump of strands at a time: `rest` is awaited whenever `budgetMs` is spent, so a running game keeps its
 *  frames (in one go it is over half a second of the game thread). Same pixels as getAaaHairAtlas, which then returns it from the cache. */
export async function warmAaaHairAtlas(rest: () => Promise<void>, budgetMs = 10, size = 1024): Promise<void> {
  if (cachedAtlas && cachedAtlas.size === size) return;
  const steps = hairAtlasSteps(size);
  for (let from = performance.now(); !steps.next().done;) {
    if (performance.now() - from < budgetMs) continue;
    await rest(); from = performance.now();
    if (cachedAtlas && cachedAtlas.size === size) return;                       // someone needed it at once and made it
  }
}

function* hairAtlasSteps(size: number): Generator<void, AaaHairAtlas> {

  const columns = 8;
  const colW = size / columns;
  const N = size * size;

  const albedoPx = new Uint8Array(N * 4);
  const normalPx = new Uint8Array(N * 4);
  const propPx = new Uint8Array(N * 4);

  const accA = new Float32Array(N);
  const accLum = new Float32Array(N);
  const accWarm = new Float32Array(N);
  const accNx = new Float32Array(N);
  const accNy = new Float32Array(N);
  const accShift = new Float32Array(N);
  const accRough = new Float32Array(N);
  const accDepth = new Float32Array(N);
  const accW = new Float32Array(N);

  let s = 4219;
  const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };

  // Column tier definitions calibrated for sharp multi-strand lock readability even on dark brunette hair:
  //   0,1: Dense inner volume clumps (deep valley grooves between 3-4 sub-clumps, solid core silhouette)
  //   2,3,4: Sculpted mid-detail wavy locks (distinct silky sub-locks with high strand-to-groove contrast)
  //   5,6: Silky outer breakup wisps & specular flyaways
  //   7: Soft feathered hairline & baby-hair transition fringe
  const colSpecs = [
    { clumps: 3, strandsPerClump: 120, baseFill: 0.76, widthPx: 2.0, wave: 0.036, tipStart: 0.78, rootSoft: 0.045, spread: 0.45 },
    { clumps: 4, strandsPerClump: 105, baseFill: 0.72, widthPx: 1.9, wave: 0.046, tipStart: 0.76, rootSoft: 0.045, spread: 0.44 },
    { clumps: 3, strandsPerClump: 86,  baseFill: 0.42, widthPx: 1.7, wave: 0.058, tipStart: 0.72, rootSoft: 0.052, spread: 0.42 },
    { clumps: 4, strandsPerClump: 78,  baseFill: 0.38, widthPx: 1.65, wave: 0.066, tipStart: 0.70, rootSoft: 0.052, spread: 0.41 },
    { clumps: 5, strandsPerClump: 68,  baseFill: 0.34, widthPx: 1.55, wave: 0.052, tipStart: 0.72, rootSoft: 0.055, spread: 0.43 },
    { clumps: 2, strandsPerClump: 26,  baseFill: 0.0,  widthPx: 1.15, wave: 0.076, tipStart: 0.58, rootSoft: 0.08,  spread: 0.35 },
    { clumps: 2, strandsPerClump: 22,  baseFill: 0.0,  widthPx: 1.05, wave: 0.088, tipStart: 0.54, rootSoft: 0.08,  spread: 0.33 },
    { clumps: 6, strandsPerClump: 54,  baseFill: 0.0,  widthPx: 1.20, wave: 0.028, tipStart: 0.46, rootSoft: 0.14,  spread: 0.46 },
  ];

  const colScale = colW / 128;

  for (let c = 0; c < columns; c++) {
    const spec = colSpecs[c];
    const xMinCol = Math.floor(c * colW);
    const xMaxCol = Math.floor((c + 1) * colW) - 1;
    const xMidCol = (xMinCol + xMaxCol) * 0.5;

    // Cohesive shaded under-clump body fill for Tier 1 & Tier 2:
    // Begins right behind the delicate micro-strand tips (`v = 0.03..0.14`) so zero skin gap or headband strip appears!
    if (spec.baseFill > 0) {
      const bodyHalfW = colW * spec.spread;
      for (let y = 0; y < size; y++) {
        const v = y / (size - 1);
        const rootEnv = smoothstep(0.004, 0.038, v);
        const tipEnv = 1 - smoothstep(spec.tipStart, 0.99, v);
        const taperW = bodyHalfW * (0.94 - 0.58 * Math.pow(v, 2.2));
        const sway = Math.sin(v * Math.PI * 2.2 + c * 1.4) * colW * spec.wave * 0.55;
        const cx = xMidCol + sway;
        const x0 = Math.max(xMinCol, Math.floor(cx - taperW));
        const x1 = Math.min(xMaxCol, Math.ceil(cx + taperW));
        for (let x = x0; x <= x1; x++) {
          const uLocal = (x - cx) / Math.max(1, taperW);
          const edge = 1 - smoothstep(0.50, 1.0, Math.abs(uLocal));
          const a = spec.baseFill * edge * rootEnv * tipEnv;
          if (a < 0.01) continue;
          const idx = y * size + x;
          accA[idx] = 1 - (1 - accA[idx]) * (1 - a);
          const w = a * 0.52;
          // Recessed base mass carries deeper AO (`0.38`) so upper micro-strands pop sharply in 3D relief
          accLum[idx] += (0.58 - 0.14 * Math.abs(uLocal)) * w;
          accWarm[idx] += 0.45 * w;
          accNx[idx] += uLocal * 0.58 * w;
          accNy[idx] += -0.10 * w;
          accShift[idx] += 0.45 * w;
          accRough[idx] += 0.50 * w;
          accDepth[idx] += 0.36 * w;
          accW[idx] += w;
        }
      }
    }

    // Layered coherent hair sub-clumps + high-contrast tapered micro-strands
    for (let cl = 0; cl < spec.clumps; cl++) {
      const clFrac = (cl + 0.5) / spec.clumps;
      const clumpCenter = xMinCol + colW * (0.14 + 0.72 * clFrac) + (rand() - 0.5) * colW * 0.05;
      const clumpHalfW = (colW * spec.spread) / Math.max(1.25, spec.clumps * 0.62);
      const clumpFreq = 1.6 + rand() * 1.3;
      const clumpPhase = rand() * Math.PI * 2;
      const clumpAmp = colW * spec.wave * (0.65 + rand() * 0.55);
      const clumpLen = spec.tipStart + (1 - spec.tipStart) * (0.35 + rand() * 0.65);
      // Stronger clump-to-clump tone separation so individual waves read clearly on dark hair
      const clumpTone = 0.78 + rand() * 0.42;
      const clumpShift = 0.18 + rand() * 0.64;

      for (let st = 0; st < spec.strandsPerClump; st++) {
        if (st % 12 === 11) yield;
        const depthLayer = st / Math.max(1, spec.strandsPerClump - 1);
        const offsetFrac = (rand() - 0.5) * 2;
        const sLen = clamp(clumpLen * (0.74 + rand() * 0.30), 0.32, 0.995);
        // Tight organic strand root stagger (`v = 0.002..0.024`) seals roots flush to the scalp without losing top coverage!
        const sRoot = c === 7 ? rand() * 0.10 : 0.002 + rand() * 0.022;
        const sWidth = Math.max(0.70, spec.widthPx * colScale * (0.60 + rand() * 0.75));
        const sWaveAmp = clumpAmp * (0.75 + rand() * 0.45);
        const sDrift = (rand() - 0.5) * clumpHalfW * 0.55;
        const sPhase = clumpPhase + (rand() - 0.5) * 0.55;
        // Upper strands sit brighter and glossier; recessed inner strands form crisp shadow valleys
        const ridgeBoost = 1 - 0.28 * Math.abs(offsetFrac);
        const sLum = clamp(clumpTone * ridgeBoost * (0.62 + rand() * 0.52) * (0.65 + 0.55 * depthLayer), 0.32, 1.38);
        const sWarm = 0.20 + rand() * 0.65;
        const sShift = clamp(clumpShift + (rand() - 0.5) * 0.42, 0.04, 0.96);
        const sRough = clamp(0.24 + (1 - depthLayer) * 0.22 + (rand() - 0.5) * 0.08, 0.18, 0.62);

        const yStart = Math.floor(sRoot * size);
        const yEnd = Math.min(size - 1, Math.floor(sLen * size));
        for (let y = yStart; y <= yEnd; y++) {
          const v = y / (size - 1);
          const vNorm = (v - sRoot) / Math.max(0.05, sLen - sRoot);
          const pinch = 1 - 0.72 * Math.pow(vNorm, 2.1);
          const rootFade = smoothstep(0.0, spec.rootSoft, vNorm);
          const tipFade = 1 - smoothstep(0.75, 1.0, vNorm);
          const wave = Math.sin(v * Math.PI * 2 * clumpFreq + sPhase) * sWaveAmp * (0.25 + 0.75 * vNorm);
          const cx = clumpCenter + offsetFrac * clumpHalfW * pinch + sDrift * vNorm + wave;
          const halfW = sWidth * (1 - 0.68 * Math.pow(vNorm, 2.4));
          const x0 = Math.max(xMinCol, Math.floor(cx - halfW - 1));
          const x1 = Math.min(xMaxCol, Math.ceil(cx + halfW + 1));

          for (let x = x0; x <= x1; x++) {
            const dx = (x - cx) / Math.max(0.50, halfW);
            const adx = Math.abs(dx);
            if (adx >= 1.0) continue;
            const profile = Math.sqrt(Math.max(0, 1 - dx * dx));
            const a = clamp(profile * rootFade * tipFade * (0.78 + 0.22 * depthLayer), 0, 1);
            if (a < 0.015) continue;
            const idx = y * size + x;
            accA[idx] = 1 - (1 - accA[idx]) * (1 - a);
            const w = a * (0.35 + 1.15 * depthLayer);
            const strandNx = clamp(dx * 0.82 + offsetFrac * 0.28, -0.96, 0.96);
            accLum[idx] += sLum * w;
            accWarm[idx] += sWarm * w;
            accNx[idx] += strandNx * w;
            accNy[idx] += -0.16 * w;
            accShift[idx] += sShift * w;
            accRough[idx] += sRough * w;
            accDepth[idx] += (0.38 + 0.62 * depthLayer) * w;
            accW[idx] += w;
          }
        }
      }
    }
  }

  for (let y = 0; y < size; y++) {
    if ((y & 31) === 31) yield;
    const v = y / (size - 1);
    const rootToTip = 0.68 + 0.34 * smoothstep(0.0, 0.26, v) + 0.12 * smoothstep(0.62, 1.0, v);
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const o = idx * 4;
      const w = accW[idx];
      const alpha = clamp(accA[idx], 0, 1);
      if (w > 1e-4) {
        const lum = clamp((accLum[idx] / w) * rootToTip * 0.92, 0.24, 1.12);
        const warm = accWarm[idx] / w;
        const ao = clamp(accDepth[idx] / w, 0.34, 1.0);
        const r = clamp(lum * (0.95 + 0.10 * warm) * (0.72 + 0.28 * ao), 0, 1);
        const g = clamp(lum * (0.94 + 0.05 * warm) * (0.70 + 0.30 * ao), 0, 1);
        const b = clamp(lum * (0.97 - 0.07 * warm) * (0.68 + 0.32 * ao), 0, 1);
        albedoPx[o] = Math.round(r * 255);
        albedoPx[o + 1] = Math.round(g * 255);
        albedoPx[o + 2] = Math.round(b * 255);
        albedoPx[o + 3] = Math.round(clamp(Math.pow(alpha, 0.78), 0, 1) * 255);

        const nx = clamp(accNx[idx] / w, -0.96, 0.96);
        const ny = clamp(accNy[idx] / w, -0.5, 0.5);
        const nz = Math.sqrt(Math.max(0.08, 1 - nx * nx - ny * ny));
        normalPx[o] = Math.round((nx * 0.5 + 0.5) * 255);
        normalPx[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        normalPx[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        normalPx[o + 3] = 255;

        propPx[o] = Math.round(clamp(accShift[idx] / w, 0, 1) * 255);
        propPx[o + 1] = Math.round(clamp(accRough[idx] / w, 0.18, 0.68) * 255);
        propPx[o + 2] = Math.round(ao * 255);
        propPx[o + 3] = 255;
      } else {
        const gVal = Math.round(clamp(0.62 * rootToTip, 0.28, 0.78) * 255);
        albedoPx[o] = gVal;
        albedoPx[o + 1] = gVal;
        albedoPx[o + 2] = gVal;
        albedoPx[o + 3] = 0;

        normalPx[o] = 128; normalPx[o + 1] = 114; normalPx[o + 2] = 255; normalPx[o + 3] = 255;
        propPx[o] = 128; propPx[o + 1] = 105; propPx[o + 2] = 175; propPx[o + 3] = 255;
      }
    }
  }

  const mkTex = (px: Uint8Array, srgb: boolean): THREE.DataTexture => {
    const t = new THREE.DataTexture(px, size, size, THREE.RGBAFormat);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  };

  cachedAtlas = {
    albedoMap: mkTex(albedoPx, true),
    normalMap: mkTex(normalPx, false),
    propMap: mkTex(propPx, false),
    size,
    columns,
  };
  return cachedAtlas;
}

// ── 2. Skinning-Aware Dual-Scattering Marschner / Kajiya-Kay Anisotropic Hair Material ────────────────────────

export interface AaaHairMaterialOpts {
  /** Primary hair mid-shaft hex color. */
  color: string;
  /** Optional root/tip colors from character sheet melanin gradient. */
  rootColor?: string;
  tipColor?: string;
  /** 'solid_cutout' for Tier 1/2 depth-writing cards; 'soft_blend' for feathered hairline & flyaways. */
  mode?: 'solid_cutout' | 'soft_blend';
}

/**
 * Create a production MetaHuman-grade Dual-Scattering Marschner anisotropic hair material driven by TRUE
 * per-vertex 3D curve tangents (`aHairTangent`):
 *   • R   lobe: crisp shifted primary cuticle specular band
 *   • TRT lobe: warm melanin internal bounce shifted toward roots
 *   • TT  lobe: backlit forward-scattered transmission halo along hair silhouettes & wispy tips
 *   • Dual-scattering diffuse wrap: prevents dark espresso/black hair from crushing into flat charcoal
 * Also attaches structured metadata (`userData.isAaaHair`) so `livingHairMaterial` upgrades it 1:1 on WebGPU.
 */
export function createAaaHairMaterial(opts: AaaHairMaterialOpts): THREE.MeshPhysicalMaterial {
  const atlas = getAaaHairAtlas(1024);
  const base = new THREE.Color(opts.color || '#2d2520');
  const soft = opts.mode === 'soft_blend';

  // Warm melanin internal-scatter tint (TRT shifts dark brunette warmly toward deep chestnut-mahogany in LINEAR space!)
  const hsl = { h: 0, s: 0, l: 0 };
  base.getHSL(hsl);
  const trtTint = new THREE.Color().setHSL(
    (hsl.h + 0.016) % 1,
    Math.min(1, Math.max(0.32, hsl.s * 1.45 + 0.12)),
    clamp(hsl.l * 1.38 + 0.035, 0.05, 0.42),
  );
  // Transmitted backlit rim halo tint (TT: warm chestnut-amber rim proportional to base luminance so dark hair stays rich!)
  const ttTint = new THREE.Color().setHSL(
    (hsl.h + 0.028) % 1,
    Math.min(1, Math.max(0.36, hsl.s * 1.50 + 0.15)),
    clamp(hsl.l * 1.65 + 0.055, 0.08, 0.56),
  );

  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xffffff),
    map: atlas.albedoMap,
    normalMap: atlas.normalMap,
    normalScale: new THREE.Vector2(0.92, 0.92),
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.44,
    metalness: 0.0,
    envMapIntensity: 0.24,
    specularIntensity: 0.18,
    specularColor: new THREE.Color(0xf6ece3),
    sheen: 0.12,
    sheenRoughness: 0.46,
    sheenColor: trtTint,
    ...(soft
      ? { transparent: true, depthWrite: false, alphaTest: 0.02, opacity: 0.78 }
      : { alphaTest: 0.30, alphaToCoverage: true }),
  });

  mat.userData.isAaaHair = true;
  mat.userData.hairSoft = soft;
  mat.userData.hairBaseColor = base.clone();
  mat.userData.hairPropMap = { value: atlas.propMap };
  mat.userData.hairTrtColor = { value: trtTint };
  mat.userData.hairTtColor = { value: ttTint };
  mat.customProgramCacheKey = () => `plajah_aaa_hair_v6_${soft ? 'soft' : 'cut'}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHairPropMap = mat.userData.hairPropMap;
    shader.uniforms.uHairTrtColor = mat.userData.hairTrtColor;
    shader.uniforms.uHairTtColor = mat.userData.hairTtColor;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec3 aHairTangent;
varying vec2 vHairUv;
varying vec3 vHairViewPos;
varying vec3 vHairBitangent;`)
      .replace('#include <skinnormal_vertex>', `#include <skinnormal_vertex>
vec3 plajahHairTan = length(aHairTangent) > 0.1 ? aHairTangent : vec3(0.0, -1.0, 0.0);
#ifdef USE_SKINNING
  plajahHairTan = mat3(skinMatrix) * plajahHairTan;
#endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vHairUv = uv;
vHairBitangent = normalize(normalMatrix * plajahHairTan);`)
      .replace('#include <project_vertex>', `#include <project_vertex>
vHairViewPos = -mvPosition.xyz;`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uHairPropMap;
uniform vec3 uHairTrtColor;
uniform vec3 uHairTtColor;
varying vec2 vHairUv;
varying vec3 vHairViewPos;
varying vec3 vHairBitangent;

float plajahKajiyaSpec(vec3 T, vec3 V, vec3 L, float exponent) {
  vec3 H = (L + V) * inversesqrt(max(dot(L + V,L + V),1e-7));
  float dotTH = dot(T, H);
  float sinTH = sqrt(max(0.0, 1.0 - dotTH * dotTH));
  float dirAtten = smoothstep(-0.85, 0.15, dotTH);
  return dirAtten * pow(sinTH, exponent);
}
float plajahMarschnerTT(vec3 T, vec3 V, vec3 L) {
  float backAlign = clamp(dot(V, -L), 0.0, 1.0);
  float dotTL = dot(T, L);
  float sinTL = sqrt(max(0.0, 1.0 - dotTL * dotTL));
  return pow(backAlign, 2.6) * sinTL * sinTL;
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 hairProp = texture2D(uHairPropMap, vHairUv).rgb;
// Deep clump-valley AO + lifted ridge contrast gives visible individual locks on dark hair
diffuseColor.rgb *= mix(0.54, 1.18, hairProp.b);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(mix(0.32, 0.58, texture2D(uHairPropMap, vHairUv).g), 0.28, 0.68);`)
      .replace('#include <opaque_fragment>', `
{
  vec3 hProp = texture2D(uHairPropMap, vHairUv).rgb;
  vec3 Vh = normalize(vHairViewPos);
  vec3 Nh = normalize(normal);
  vec3 Th = normalize(vHairBitangent);
  float shiftNoise = (hProp.r - 0.5) * 0.30;
  // Primary cuticle lobe (R): crisp anisotropic ribbon perpendicular to real 3D strand tangent
  vec3 T1 = normalize(Th + Nh * (-0.085 + shiftNoise));
  // Secondary internal-scatter lobe (TRT): warm melanin sheen shifted slightly toward roots
  vec3 T2 = normalize(Th + Nh * (0.145 + shiftNoise * 1.35));
  // Three supplies directional lights in the same view space as the strand tangent.
  #if NUM_DIR_LIGHTS > 0
    vec3 hairScatter = vec3(0.0);
    float fresnel = pow(1.0 - clamp(abs(dot(Nh,Vh)),0.0,1.0),3.1);
    for(int h=0; h<NUM_DIR_LIGHTS; ++h){
      vec3 L = directionalLights[h].direction;
      float gate = smoothstep(-0.22,0.62,dot(Nh,L));
      float surface = plajahKajiyaSpec(T1,Vh,L,108.0)*0.046*gate;
      float internal = plajahKajiyaSpec(T2,Vh,L,26.0)*0.135*gate;
      float through = plajahMarschnerTT(Th,Vh,L)*(0.025+0.17*fresnel);
      hairScatter += directionalLights[h].color *
        (vec3(surface) + uHairTrtColor * internal + uHairTtColor * through);
    }
    outgoingLight += hairScatter * smoothstep(0.10,0.30,vHairUv.y) * (0.42+0.58*hProp.b);
  #endif
}
#include <opaque_fragment>`);
  };

  return mat;
}

// ── 3. Volumetric 3-Vertex Curved Cross-Section Hair Card Geometry (`aHairTangent`) ──────────────────────────

/**
 * Endpoint-preserving 2-pass Chaikin corner-cutting subdivision on a 3D hair spline (`points` + `facing`).
 * Mathematically eliminates ALL polygonal corners, kink bends, and sharp silhouette angles across every hairstyle!
 * Leaves short 2-3 point unit-test splines untouched.
 */
function smoothHairGuideSpline(
  points: V3[],
  facing: V3[],
  passes = 2,
): { points: V3[]; facing: V3[] } {
  if (points.length < 5 || passes <= 0) return { points, facing };
  let pts = points;
  let fac = facing;
  for (let pass = 0; pass < passes; pass++) {
    const n = pts.length;
    const nextP: V3[] = [pts[0]];
    const nextF: V3[] = [fac[0]];
    for (let i = 0; i < n - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const fa = fac[i], fb = fac[i + 1];
      // Preserve root and tip endpoints cleanly while rounding every interior corner into a C2 spline
      if (i > 0) {
        nextP.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2] * 0.75 + b[2] * 0.25]);
        nextF.push(norm3([fa[0] * 0.75 + fb[0] * 0.25, fa[1] * 0.75 + fb[1] * 0.25, fa[2] * 0.75 + fb[2] * 0.25]));
      }
      if (i < n - 2) {
        nextP.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, a[2] * 0.25 + b[2] * 0.75]);
        nextF.push(norm3([fa[0] * 0.25 + fb[0] * 0.75, fa[1] * 0.25 + fb[1] * 0.75, fa[2] * 0.25 + fb[2] * 0.75]));
      }
    }
    nextP.push(pts[n - 1]);
    nextF.push(fac[n - 1]);
    pts = nextP;
    fac = nextF;
  }
  return { points: pts, facing: fac };
}

/**
 * Build a skinned `THREE.BufferGeometry` of 3-vertex-wide arched hair cards (`left -- center ridge -- right`)
 * with 2-pass Chaikin C2 spline smoothing, parallel-transport frame continuity (zero sudden ribbon folds!),
 * true per-vertex 3D curve tangents (`aHairTangent`), ±42° cylindrical normals, root-to-tip melanin + AO
 * vertex colors, and 8-column atlas UV assignment.
 */
export function buildCurvedHairCardsGeometry(
  guides: CurvedHairCardGuide[],
  palette: { root: THREE.Color; mid: THREE.Color; tip: THREE.Color },
  columns = 8,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const tan: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const cTmp = new THREE.Color();

  for (const g of guides) {
    if (g.points.length < 2) continue;
    // 2-pass Chaikin C2 smoothing on real guides (>= 5 pts) eliminates all hard geometric angles!
    const smoothPasses = g.points.length >= 18 ? 1 : g.points.length >= 5 ? 2 : 0;
    const sm = smoothHairGuideSpline(g.points, g.facing, smoothPasses);
    const pts = sm.points;
    const facs = sm.facing;
    const nPts = pts.length;

    const colIdx = ((Math.floor(g.column) % columns) + columns) % columns;
    const u0 = (colIdx + 0.02) / columns;
    const u1 = (colIdx + 0.98) / columns;
    const uMid = (u0 + u1) * 0.5;
    const archRatio = g.arch ?? 0.24;
    const jitter = g.toneJitter ?? 1.0;
    const rootAo = g.rootAo ?? 0.62;
    const tipTaper = g.tipTaper ?? 0.14;
    const bankTwist = g.bankTwist ?? 0;

    const arcLen = new Float32Array(nPts);
    for (let i = 1; i < nPts; i++) {
      const a = pts[i - 1], b = pts[i];
      arcLen[i] = arcLen[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    }
    const totalLen = Math.max(1e-5, arcLen[nPts - 1]);
    const baseVert = pos.length / 3;

    // Parallel-transport previous side axis to prevent ribbon flip/sawtooth twists along curved splines
    let prevSx = 0, prevSy = 0, prevSz = 0;

    for (let i = 0; i < nPts; i++) {
      const p = pts[i];
      const f = facs[i];
      const fl = Math.hypot(f[0], f[1], f[2]) || 1;
      let fnx = f[0] / fl, fny = f[1] / fl, fnz = f[2] / fl;

      // Exact unit tangent along the C2-smoothed 3D hair spline
      const pPrev = pts[Math.max(0, i - 1)];
      const pNext = pts[Math.min(nPts - 1, i + 1)];
      let tx = pNext[0] - pPrev[0], ty = pNext[1] - pPrev[1], tz = pNext[2] - pPrev[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;

      // Gram-Schmidt orthogonalize facing vector against tangent so ribbon never collapses
      const fDotT = fnx * tx + fny * ty + fnz * tz;
      fnx -= tx * fDotT; fny -= ty * fDotT; fnz -= tz * fDotT;
      const fnl = Math.hypot(fnx, fny, fnz);
      if (fnl > 1e-4) { fnx /= fnl; fny /= fnl; fnz /= fnl; }
      else { fnx = 0; fny = 0; fnz = 1; }

      // Side vector = cross(tangent, facing), sign-stabilized against previous segment for silky continuous flow
      let sx = ty * fnz - tz * fny;
      let sy = tz * fnx - tx * fnz;
      let sz = tx * fny - ty * fnx;
      const sl = Math.hypot(sx, sy, sz);
      if (sl > 1e-5) { sx /= sl; sy /= sl; sz /= sl; }
      else { sx = 1; sy = 0; sz = 0; }
      if (i > 0) {
        const align = sx * prevSx + sy * prevSy + sz * prevSz;
        if (align < 0) { sx = -sx; sy = -sy; sz = -sz; }
        // Blend smoothly with parallel-transported previous side vector so card edges NEVER jerk!
        let psx = prevSx - tx * (prevSx * tx + prevSy * ty + prevSz * tz);
        let psy = prevSy - ty * (prevSx * tx + prevSy * ty + prevSz * tz);
        let psz = prevSz - tz * (prevSx * tx + prevSy * ty + prevSz * tz);
        const psl = Math.hypot(psx, psy, psz);
        if (psl > 1e-4) {
          psx /= psl; psy /= psl; psz /= psl;
          sx = sx * 0.55 + psx * 0.45;
          sy = sy * 0.55 + psy * 0.45;
          sz = sz * 0.55 + psz * 0.45;
          const nsl = Math.hypot(sx, sy, sz) || 1;
          sx /= nsl; sy /= nsl; sz /= nsl;
          // Re-orthogonalize facing from smoothed (side, tangent)
          fnx = sy * tz - sz * ty;
          fny = sz * tx - sx * tz;
          fnz = sx * ty - sy * tx;
          const nfl = Math.hypot(fnx, fny, fnz) || 1;
          fnx /= nfl; fny /= nfl; fnz /= nfl;
        }
      }
      prevSx = sx; prevSy = sy; prevSz = sz;

      const v = arcLen[i] / totalLen;
      // Gentle ribbon banking twist on hanging waves (eased smoothly out at tips so tips never flare horizontally!)
      if (bankTwist !== 0 && v > 0.22) {
        const ang = bankTwist * Math.sin((v - 0.22) * Math.PI * 1.15) * (1 - smoothstep(0.72, 1.0, v));
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const nsx = sx * ca + fnx * sa, nsy = sy * ca + fny * sa, nsz = sz * ca + fnz * sa;
        const nfx = fnx * ca - sx * sa, nfy = fny * ca - sy * sa, nfz = fnz * ca - sz * sa;
        sx = nsx; sy = nsy; sz = nsz;
        fnx = nfx; fny = nfy; fnz = nfz;
      }

      const rootPinch = 0.78 + 0.22 * smoothstep(0.0, 0.12, v);
      // Soft salon-layered tip taper (prevents sharp spiky needle-triangle card ends in side profile!)
      const tipPinch = 1 - (1 - tipTaper) * smoothstep(0.52, 1.0, v);
      const halfW = g.width * 0.5 * rootPinch * tipPinch;
      // Arched C-section ridge depth starts nearly flat (`0.03` = ~0.06 mm) at the root and ramps smoothly
      // past the forehead hairline so card centers NEVER poke through skin or rib edge-on in 90° profile!
      const archEnv = smoothstep(0.10, 0.34, v) * (1 - 0.85 * smoothstep(0.75, 1.0, v));
      const ridgeOut = Math.min(0.0030, halfW * archRatio * (0.03 + 0.97 * archEnv));

      const lx = p[0] - sx * halfW, ly = p[1] - sy * halfW, lz = p[2] - sz * halfW;
      const mx = p[0] + fnx * ridgeOut, my = p[1] + fny * ridgeOut, mz = p[2] + fnz * ridgeOut;
      const rx = p[0] + sx * halfW, ry = p[1] + sy * halfW, rz = p[2] + sz * halfW;

      // Cylindrical normals ramp smoothly from flush skull normal at hairline root (`v <= 0.05`) to ±42° on locks,
      // dissolving every trace of vertical strand ribbing right at the 90° forehead edge!
      const rootSmooth = smoothstep(0.05, 0.24, v);
      const tilt = 0.68 * rootSmooth;
      const nlx = fnx - sx * tilt, nly = fny - sy * tilt, nlz = fnz - sz * tilt;
      const nll = Math.hypot(nlx, nly, nlz) || 1;
      const nrx = fnx + sx * tilt, nry = fny + sy * tilt, nrz = fnz + sz * tilt;
      const nrl = Math.hypot(nrx, nry, nrz) || 1;

      if (v < 0.32) {
        cTmp.copy(palette.root).lerp(palette.mid, smoothstep(0.0, 0.32, v));
      } else {
        cTmp.copy(palette.mid).lerp(palette.tip, smoothstep(0.32, 1.0, v));
      }
      const ao = rootAo + (1 - rootAo) * smoothstep(0.0, 0.28, v);
      const cr = clamp(cTmp.r * jitter * ao, 0, 1.35);
      const cg = clamp(cTmp.g * jitter * ao, 0, 1.35);
      const cb = clamp(cTmp.b * jitter * ao, 0, 1.35);
      const edgeShade = 1 - 0.16 * smoothstep(0.04, 0.22, v);

      // Left edge vertex
      pos.push(lx, ly, lz);
      nor.push(nlx / nll, nly / nll, nlz / nll);
      tan.push(tx, ty, tz);
      uv.push(u0, v);
      col.push(cr * edgeShade, cg * edgeShade, cb * edgeShade);

      // Center ridge vertex
      pos.push(mx, my, mz);
      nor.push(fnx, fny, fnz);
      tan.push(tx, ty, tz);
      uv.push(uMid, v);
      col.push(cr, cg, cb);

      // Right edge vertex
      pos.push(rx, ry, rz);
      nor.push(nrx / nrl, nry / nrl, nrz / nrl);
      tan.push(tx, ty, tz);
      uv.push(u1, v);
      col.push(cr * edgeShade, cg * edgeShade, cb * edgeShade);
    }

    for (let i = 0; i < nPts - 1; i++) {
      const r0 = baseVert + i * 3;
      const r1 = baseVert + (i + 1) * 3;
      idx.push(r0, r1, r0 + 1, r0 + 1, r1, r1 + 1);
      idx.push(r0 + 1, r1 + 1, r0 + 2, r0 + 2, r1 + 1, r1 + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('aHairTangent', new THREE.Float32BufferAttribute(tan, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  return geo;
}

// ── 4. Sheet-Driven Multi-Tier Grooming Generator (Zero-Float, Exposed-Ear Half-Up & Parted Styles) ─────────

/** Build default `HairSheetProfile` from a catalog `HairStyle` + base color when no sheet profile was supplied. */
export function defaultProfileForStyle(style: HairStyle, baseHex: string): HairSheetProfile {
  const s = style.strands;
  const base = new THREE.Color(baseHex || '#2d2520');
  const root = base.clone().multiplyScalar(0.72);
  const tip = base.clone().offsetHSL(0.008, 0.05, 0.08);
  const halfUp = (s?.from === 'back' && style.crest !== 'mullet') || style.id === 'halfUpWaves';
  const lengthM = s?.length ?? style.ponytail?.length ?? 0.22;
  const lenRatio = clamp(0.10 + lengthM * 0.56, 0.12, 0.46);
  const bangsDef = style.fringe === 'curtain' ? 0.56 : style.fringe === 'sideSweep' ? 0.64 : s?.bangs ? 0.72 : 0.0;
  const partDef = style.fringe === 'sideSweep' ? -0.58 : style.id === 'sidepart' || style.id === 'ivy' ? -0.35 : style.fringe === 'curtain' || style.braidStyle === 'twin' || style.bun?.twin || style.ponytail?.twin ? 0.0 : halfUp ? 0.0 : 0.14;
  return {
    partPosition: partDef,
    crownLiftM: halfUp ? 0.011 : 0.010 + (style.shell?.volume ?? 0.15) * 0.012,
    templeVolumeM: halfUp ? 0.007 : 0.013,
    backVolumeM: halfUp ? 0.013 : 0.015,
    leftLengthRatio: lenRatio,
    rightLengthRatio: lenRatio,
    backLengthRatio: lenRatio,
    waveAmplitude: clamp((s?.wave ?? (style.id === 'highPonyWaves' ? 0.75 : 0.35)) * 0.65, 0.05, 0.90),
    waveFrequency: (s?.wave ?? 0.35) > 0.9 ? 3.8 : (s?.wave ?? 0.35) > 0.6 ? 2.6 : 2.0,
    bangsCoverage: bangsDef,
    halfUpGather: halfUp,
    earExposed: halfUp || style.crest === 'slickback' || style.crest === 'pompadour' || style.crest === 'undercut' || style.crest === 'mohawk',
    crownProfileMm: halfUp ? [4.5, 11.0, 12.5, 8.5] : [4.5, 10.5, 13.0, 10.0],
    gatherHeightRatio: 0.58,
    shoulderWidthRatio: 1.05,
    rootHex: `#${root.getHexString()}`,
    midHex: `#${base.getHexString()}`,
    tipHex: `#${tip.getHexString()}`,
  };
}

export interface GroomedHairTierGuides {
  /** Dense Tier 1 + sculpted Tier 2 volume & flowing lock cards (depth-writing alpha-to-coverage). */
  coreGuides: CurvedHairCardGuide[];
  /** Soft feathered hairline baby-hair + wispy outer flyaways (alpha-blended, zero hard cutouts). */
  softGuides: CurvedHairCardGuide[];
  palette: { root: THREE.Color; mid: THREE.Color; tip: THREE.Color };
  /** Optional single ponytail / updo tie attachment position + radius (body space). */
  tieAt?: { center: V3; dir: V3; radius: number };
  /** Optional multiple hair ties (space buns, twin pigtails, twin braids, french braid end tie). */
  ties?: Array<{ center: V3; dir: V3; radius: number }>;
}

/**
 * Determine which automatic universal groom family builds a given catalog `HairStyle`.
 * Every non-bald hairstyle automatically uses the AAA Hair Card Grooming Engine with zero manual toggles.
 */
type ScalpCapMode = 'full' | 'mohawk' | 'highfade' | 'undercut' | 'curlytop';
const scalpCapModeByMap = new WeakMap<BodyMap, ScalpCapMode>();

export function resolveGroomMode(
  style: HairStyle,
): 'hanging' | 'short' | 'curly' | 'bun' | 'ponytail' | 'twinBun' | 'twinPony' | 'braidCards' | 'locsCards' | 'cornrowsCards' | 'mohawk' | 'mullet' {
  if (style.strands?.kind === 'loc') return 'locsCards';
  if (style.id === 'cornrows') return 'cornrowsCards';
  if (style.braidStyle || style.strands?.kind === 'braid') return 'braidCards';
  if (style.crest === 'mohawk') return 'mohawk';
  if (style.crest === 'mullet') return 'mullet';
  if (style.ponytail?.twin) return 'twinPony';
  if (style.ponytail) return 'ponytail';
  if (style.bun?.twin) return 'twinBun';
  if (style.bun) return 'bun';
  if (style.strands?.kind === 'ribbon') return 'hanging';
  if (style.group === 'Curly & coily') return 'curly';
  return 'short';
}

/**
 * Generate a unified, zero-float 4-tier volumetric hair groom conformed directly to the morphed skull mesh,
 * ears, neck, shoulders, and sheet-measured `HairSheetProfile`.
 * Automatically handles ALL hairstyle archetypes: hanging/parted/half-up waves, short/fade/textured/quiff/pixie,
 * volumetric curly/coily/afro coils, sculpted updos/buns, and multi-tier arched ponytails.
 */
export function generateAaaHairGuides(
  map: BodyMap,
  style: HairStyle,
  color: string,
  scalp: Scalp,
  snap: (p: V3, lift: number) => { p: V3; n: V3 },
  profileIn?: HairSheetProfile | null,
  paintedScalp = false,
): GroomedHairTierGuides {
  const fallback = defaultProfileForStyle(style, color);
  const prof: HairSheetProfile = profileIn ? { ...fallback, ...profileIn } : fallback;
  const H = map.head;
  const coreGuides: CurvedHairCardGuide[] = [];
  const softGuides: CurvedHairCardGuide[] = [];

  const midCol = new THREE.Color(prof.midHex || color || '#2d2520');
  const rootCol = new THREE.Color(prof.rootHex || color || '#2d2520').lerp(midCol.clone().multiplyScalar(0.68), 0.30);
  const tipCol = new THREE.Color(prof.tipHex || color || '#2d2520');
  const palette = { root: rootCol, mid: midCol, tip: tipCol };

  let seed = 7919;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  // Project directly from `H.centre` along spherical direction `(az, el)` onto the EXACT morphed skull triangles!
  const onSkullDir = (dir: V3, lift: number): { p: V3; n: V3 } => {
    const u = norm3(dir);
    return snap([H.centre.x + u[0] * 0.12, H.centre.y + u[1] * 0.12, H.centre.z + u[2] * 0.12], lift);
  };
  const onSkull = (a: number, e: number, lift: number): { p: V3; n: V3 } => {
    const ce = Math.cos(e);
    return onSkullDir([Math.sin(a) * ce, Math.sin(e), Math.cos(a) * ce], lift);
  };
  // Measured MakeHuman body.glb scalp hairline (`H.centre`-relative elevation):
  //   az = 0° -> +0.294 | 30° -> +0.049 | 45° -> -0.294 | 60° -> -0.570 | 90° (over ear top -0.470) -> -0.517
  const hairlineElAt = (absAz: number): number => {
    if (absAz <= 1.15) {
      const t = clamp(absAz / 1.15, 0, 1);
      return 0.31 - 0.81 * Math.pow(t, 1.85);
    }
    if (absAz <= 1.85) {
      // Smoothly clear the ear pinna top (-0.47) while covering temple & mastoid skin
      const t = (absAz - 1.15) / 0.70;
      return -0.50 + Math.sin(t * Math.PI) * 0.14 - t * 0.12;
    }
    const t = clamp((absAz - 1.85) / (Math.PI - 1.85), 0, 1);
    return -0.62 - t * 0.24;
  };

  const groomMode = resolveGroomMode(style);
  const capMode: ScalpCapMode = groomMode === 'mohawk'
    ? 'mohawk'
    : style.id === 'highfade'
      ? 'highfade'
      : style.crest === 'undercut'
        ? 'undercut'
        : style.id === 'curlytop'
          ? 'curlytop'
          : 'full';
  scalpCapModeByMap.set(map, capMode);

  // C2-continuous anatomical neck-to-collar/shoulder clearance ellipse: zero step discontinuity at the jaw,
  // smoothly draping long hair, locs & box braids OVER shoulders & jacket collars while keeping turn angles < 22°.
  const shoulderYRef = map.joints?.leftUpperArm?.y ?? (H.chinY - 0.095);
  const rawArmX = Math.abs((map.joints?.leftUpperArm?.x ?? (H.centre.x + 0.165)) - H.centre.x);
  const collarMaxX = clamp(rawArmX * 0.66, 0.102, 0.124);
  const pushOutsideBodyCollar = (px: number, py: number, pz: number): [number, number] => {
    const yGate = 1 - smoothstep(H.chinY - 0.06, H.chinY + 0.05, py);
    if (yGate <= 1e-4) return [px, pz];
    const tCollar = 1 - smoothstep(shoulderYRef - 0.16, H.chinY + 0.02, py);
    const radX = 0.072 + (collarMaxX - 0.072) * tCollar;
    const radZ = 0.072 + (0.100 - 0.072) * tCollar;
    const rx = px - H.centre.x;
    const rz = pz - H.centre.z;
    const normR = Math.hypot(rx / radX, rz / radZ);
    if (normR < 1e-4) return [px, pz];
    const deficit = 1.0 - normR;
    if (deficit > -0.30) {
      const softScale = 0.18 * Math.log(1 + Math.exp(deficit / 0.18));
      const mult = (normR + softScale * yGate * 0.85) / normR;
      return [H.centre.x + rx * mult, H.centre.z + rz * mult];
    }
    return [px, pz];
  };

  // ── UNIVERSAL MODE A: Short / Fade / Textured / Quiff / Pompadour / Slickback / Undercut / High-Top / Pixie ─
  if (groomMode === 'short') {
    const sh = style.shell ?? { top: 0.014, fade: 0.5 };
    const crownMul = clamp(prof.crownLiftM / Math.max(0.008, fallback.crownLiftM), 0.55, 1.85);
    const topThick = clamp((sh.top ?? 0.014) * crownMul, 0.003, 0.074);
    const fadeAmt = clamp(sh.fade ?? 0.5, 0, 1);
    const isPompadour = style.crest === 'pompadour';
    const isHighFade = style.id === 'highfade';
    const isSlickBack = style.crest === 'slickback';
    const isUndercut = style.crest === 'undercut';
    const isQuiff = style.id === 'quiff';
    const isSpiky = style.id === 'spiky' || style.id === 'textured';
    const isPixie = style.id === 'pixie';
    const isSidePart = style.id === 'sidepart' || style.id === 'ivy' || isUndercut;
    const partX = clamp(prof.partPosition * 0.60, -0.50, 0.50);

    if (!paintedScalp) {
      if (isHighFade) {
        // Crisp geometric High-Top Fade: clean shaved lower sides + tight flush fade-lip ring + 220 dense 4C flat-top stalks!
        const flatTopY = H.crown + clamp(topThick * 0.90, 0.036, 0.072);
        const goldenAngle = Math.PI * (3 - Math.sqrt(5));
        // 1. Continuous razor-clean barber fade-lip band (64 overlapping flat cards, ZERO spaced beads!)
        for (let k = 0; k < 64; k++) {
          const az0 = ((k + 0.5) / 64) * Math.PI * 2 - Math.PI;
          const el0 = 0.26 + (k % 2) * 0.032;
          const points: V3[] = [], facing: V3[] = [];
          for (let i = 0; i <= 5; i++) {
            const t = i / 5;
            const hit = onSkull(az0, el0 + 0.15 * t, i === 0 ? 0.0002 : 0.0012 + 0.0042 * t);
            points.push(hit.p); facing.push(hit.n);
          }
          coreGuides.push({ points, facing, width: 0.028, arch: 0.06, column: k % 2, toneJitter: 0.86 + rand() * 0.12, rootAo: 0.72, tipTaper: 0.62 });
        }
        // 2. 220 area-uniform vertical 4C coil stalks clipped squarely at flatTopY
        for (let k = 0; k < 220; k++) {
          const f = (k + 0.5) / 220;
          const az0 = ((k * goldenAngle) % (Math.PI * 2)) - Math.PI;
          // Area-uniform spherical cap from el=0.30 (perimeter wall) up to el=1.54 (crown apex)
          const sinEl = Math.sin(0.30) + (1 - Math.sin(0.30)) * (1 - f);
          const el0 = Math.asin(clamp(sinEl, 0.295, 0.999));
          const baseHit = onSkull(az0, el0, 0.00025);
          const rise = Math.max(0.016, flatTopY - baseHit.p[1]);
          const coilR = 0.0045 + rand() * 0.0032;
          const phase = rand() * Math.PI * 2;
          const points: V3[] = [], facing: V3[] = [];
          for (let i = 0; i <= 7; i++) {
            const t = i / 7;
            const ang = phase + t * Math.PI * 3.8;
            const sideX = Math.cos(ang) * coilR * Math.sin(t * Math.PI * 0.85 + 0.15);
            const sideZ = Math.sin(ang) * coilR * Math.sin(t * Math.PI * 0.85 + 0.15);
            const px = baseHit.p[0] + baseHit.n[0] * 0.0035 * (1 - t) + sideX;
            const py = Math.min(flatTopY, baseHit.p[1] + rise * t);
            const pz = baseHit.p[2] + baseHit.n[2] * 0.0035 * (1 - t) + sideZ;
            points.push([px, py, pz]);
            facing.push(norm3([baseHit.n[0] + Math.cos(ang) * 0.35, 0.60, baseHit.n[2] + Math.sin(ang) * 0.35]));
          }
          coreGuides.push({
            points,
            facing,
            width: 0.018 + rand() * 0.005,
            arch: 0.32,
            column: k % 4 === 0 ? (2 + (k % 3)) : (k % 2),
            toneJitter: 0.82 + rand() * 0.24,
            rootAo: 0.44,
            tipTaper: 0.56,
            bankTwist: (k % 2 === 0 ? 1 : -1) * 0.40,
          });
        }
        return { coreGuides, softGuides, palette };
      }

      if (isPompadour || isQuiff) {
        // Sculpted rolled Pompadour / Quiff: sleek tight sides + full curved wave rolling smoothly BACK from the forehead hairline!
        const rollH = clamp(topThick * (isPompadour ? 0.92 : 0.72), 0.020, 0.056);
        // 1. Sleek tapered combed sides & nape
        for (const sideSign of [-1, 1] as const) {
          for (let k = 0; k < 28; k++) {
            const frac = (k + 0.5) / 28;
            const a0 = sideSign * (0.78 + frac * (Math.PI - 0.84));
            const e0 = hairlineElAt(Math.abs(a0)) + 0.02;
            const eTop = 0.52 + (1 - frac) * 0.24;
            const points: V3[] = [], facing: V3[] = [];
            for (let i = 0; i <= 7; i++) {
              const t = i / 7;
              const s = t * t * (3 - 2 * t);
              const a = a0 + sideSign * 0.36 * s * (1 - frac * 0.6);
              const e = e0 + (eTop - e0) * (isPompadour ? 0.42 : 0.32) * s;
              const lift = i === 0 ? 0.00025 : (0.0028 + 0.0065 * smoothstep(0.15, 1.0, t) * (1 - fadeAmt * 0.45));
              const hit = onSkull(a, clamp(e, -0.82, 1.38), lift);
              points.push(hit.p); facing.push(hit.n);
            }
            coreGuides.push({ points, facing, width: 0.020 + rand() * 0.004, arch: 0.14, column: 2 + (k % 3), toneJitter: 0.86 + rand() * 0.20, rootAo: 0.68, tipTaper: 0.30 });
          }
        }
        // 2. Sculpted front-to-back pompadour wave starting RIGHT at the exact forehead hairline (`el = hairlineElAt`)
        //    arching up gracefully over the brow and rolling smoothly back into the upper occiput!
        const crestLocks = 56;
        for (let k = 0; k < crestLocks; k++) {
          const frac = (k + 0.5) / crestLocks;
          const u = frac * 2 - 1; // -1..+1 across front pompadour width
          const absU = Math.abs(u);
          const a0 = u * 0.86 + (rand() - 0.5) * 0.025;
          const e0 = hairlineElAt(Math.abs(a0)) + (rand() - 0.5) * 0.015;
          const dStart = norm3([Math.sin(a0) * Math.cos(e0), Math.sin(e0), Math.cos(a0) * Math.cos(e0)]);
          const aBack = (u >= 0 ? 1 : -1) * (Math.PI - 0.18 - absU * 0.55);
          const eBack = 0.22 - absU * 0.16;
          const dEnd = norm3([Math.sin(aBack) * Math.cos(eBack), Math.sin(eBack), Math.cos(aBack) * Math.cos(eBack)]);
          const dMid = norm3([Math.sin(a0 * 0.65) * 0.38, 0.94, 0.18]);
          const archScale = (1 - 0.42 * absU * absU) * (0.90 + 0.18 * rand());
          const points: V3[] = [], facing: V3[] = [];
          for (let i = 0; i <= 12; i++) {
            const t = i / 12;
            const s = t * t * (3 - 2 * t);
            const dir = norm3([
              (1 - s) * (1 - s) * dStart[0] + 2 * (1 - s) * s * dMid[0] + s * s * dEnd[0],
              (1 - s) * (1 - s) * dStart[1] + 2 * (1 - s) * s * dMid[1] + s * s * dEnd[1],
              (1 - s) * (1 - s) * dStart[2] + 2 * (1 - s) * s * dMid[2] + s * s * dEnd[2],
            ]);
            // Front roll rises gently out of the forehead (`t=0.05..0.38`), peaks cleanly over front crown, then tapers smoothly into back!
            const rollCurve = Math.sin(Math.pow(t, 0.72) * Math.PI) * rollH * archScale;
            const lift = i === 0 ? 0.00025 : (0.0045 + rollCurve);
            const hit = onSkullDir(dir, lift);
            // Subtle forward pompadour overhang right at front roll peak (`t ~ 0.22`)
            const browOverhang = isPompadour ? Math.sin(clamp(t / 0.45, 0, 1) * Math.PI) * 0.010 * (1 - absU * 0.7) : 0;
            points.push([hit.p[0], hit.p[1], hit.p[2] + browOverhang]);
            facing.push(hit.n);
          }
          coreGuides.push({ points, facing, width: 0.024 + rand() * 0.005, arch: 0.18, column: k % 3 === 0 ? 0 : (2 + (k % 3)), toneJitter: 0.86 + rand() * 0.22, rootAo: 0.58, tipTaper: 0.26 });
        }
        // Feathered forehead baby-hair transition
        for (let k = 0; k < 18; k++) {
          const u = ((k + 0.5) / 18) * 2 - 1;
          const a0 = u * 1.04;
          const e0 = hairlineElAt(Math.abs(a0));
          const points: V3[] = [], facing: V3[] = [];
          for (let i = 0; i <= 4; i++) {
            const t = i / 4;
            const hit = onSkull(a0 * (1 - 0.06 * t), e0 + 0.18 * t, i === 0 ? 0.00025 : 0.0014 + t * 0.006);
            points.push(hit.p); facing.push(hit.n);
          }
          softGuides.push({ points, facing, width: 0.013 + rand() * 0.004, arch: 0.05, column: 7, toneJitter: 0.88 + rand() * 0.14, rootAo: 0.68, tipTaper: 0.24 });
        }
        return { coreGuides, softGuides, palette };
      }

      if (isPixie) {
        // Editorial asymmetrical side-swept layered Pixie cut: silky sweeping crown layers + feathered side fringe!
        const pAz = clamp(prof.partPosition !== 0 ? prof.partPosition * 0.68 : -0.44, -0.62, 0.62);
        const sweepMain = pAz <= 0 ? 1 : -1;
        // 1. 78 smooth layered crown & temple sweeping locks rooted cleanly from the side part across crown & nape
        for (let k = 0; k < 78; k++) {
          const frac = (k + 0.5) / 78;
          const sideSign = k % 3 === 0 ? -sweepMain : sweepMain;
          const a0 = pAz + sideSign * (-0.03 + 0.18 * (k % 4) * 0.35) + (rand() - 0.5) * 0.06;
          const e0 = 0.25 + frac * 1.18;
          const spanAz = sideSign === sweepMain ? (0.95 + (1 - frac) * 0.55) : (0.70 + frac * 0.45);
          const aEnd = clamp(a0 + sideSign * spanAz, -Math.PI, Math.PI);
          const eEnd = clamp(e0 - (0.55 + frac * 0.45), -0.82, 1.10);
          const points: V3[] = [], facing: V3[] = [];
          for (let i = 0; i <= 9; i++) {
            const t = i / 9;
            const s = t * t * (3 - 2 * t);
            const lift = i === 0 ? 0.0003 : (0.0042 + Math.sin(t * Math.PI * 0.85) * (0.0095 + topThick * 0.32));
            const hit = onSkull(a0 + (aEnd - a0) * s, e0 + (eEnd - e0) * s, lift);
            points.push(hit.p); facing.push(hit.n);
          }
          coreGuides.push({
            points,
            facing,
            width: 0.020 + rand() * 0.005,
            arch: 0.10,
            column: k % 3 === 0 ? (k % 2) : (2 + (k % 3)),
            toneJitter: 0.88 + rand() * 0.20,
            rootAo: 0.72,
            tipTaper: 0.12,
          });
        }
        // 2. 44 tapered back & nape layered pixie locks hugging the occiput cleanly behind ears
        for (let k = 0; k < 44; k++) {
          const frac = (k + 0.5) / 44;
          const sideSign = k % 2 === 0 ? 1 : -1;
          const a0 = sideSign * (1.35 + frac * (Math.PI - 1.35));
          const e0 = 0.35 - (k % 3) * 0.26;
          const points: V3[] = [], facing: V3[] = [];
          for (let i = 0; i <= 7; i++) {
            const t = i / 7;
            const lift = i === 0 ? 0.0003 : (0.0038 + Math.sin(t * Math.PI) * 0.0060 * (1 - t * 0.4));
            const hit = onSkull(a0 + sideSign * 0.06 * t, clamp(e0 - 0.52 * t, -0.86, 1.30), lift);
            points.push(hit.p); facing.push(hit.n);
          }
          coreGuides.push({ points, facing, width: 0.019 + rand() * 0.004, arch: 0.10, column: k % 2 === 0 ? (k % 2) : (2 + (k % 3)), toneJitter: 0.86 + rand() * 0.18, rootAo: 0.64, tipTaper: 0.14 });
        }
        // 3. 26 wispy side-swept forehead bangs & temple feathers softening the asymmetric fringe
        for (let k = 0; k < 26; k++) {
          const u = (k + 0.5) / 26;
          const a0 = pAz + sweepMain * (u * 0.48 - 0.06);
          const e0 = 0.46 + (rand() - 0.5) * 0.10;
          const aEnd = a0 + sweepMain * (0.68 + 0.32 * (1 - u));
          const eEnd = 0.08 - 0.24 * u;
          const points: V3[] = [], facing: V3[] = [];
          for (let i = 0; i <= 7; i++) {
            const t = i / 7;
            const lift = i === 0 ? 0.0003 : (0.0030 + Math.sin(t * Math.PI) * 0.0055);
            const hit = onSkull(a0 + (aEnd - a0) * Math.pow(t, 1.15), e0 + (eEnd - e0) * t, lift);
            points.push(hit.p); facing.push(hit.n);
          }
          (k % 3 === 0 ? softGuides : coreGuides).push({
            points,
            facing,
            width: (k % 3 === 0 ? 0.013 : 0.016) + rand() * 0.004,
            arch: 0.08,
            column: k % 3 === 0 ? 5 : (2 + (k % 3)),
            toneJitter: 0.90 + rand() * 0.18,
            rootAo: 0.78,
            tipTaper: 0.08,
          });
        }
        return { coreGuides, softGuides, palette };
      }

      // All other short/fade/slickback/undercut/textured/spiky/sidepart/crew/buzz styles — aligned to EXACT hairlineElAt!
      const lockCount = topThick < 0.006 ? 168 : (isPixie || isSlickBack || isUndercut) ? 196 : 210;
      const goldenAngle = Math.PI * (3 - Math.sqrt(5));
      for (let k = 0; k < lockCount; k++) {
        const f = (k + 0.5) / lockCount;
        const az0 = ((k * goldenAngle) % (Math.PI * 2)) - Math.PI;
        const absAz = Math.abs(az0);
        const eMin = hairlineElAt(absAz);
        // Distribute uniformly from exact forehead/temple/nape hairline up to crown apex (ZERO bald upper forehead!)
        const el0 = eMin + (1.50 - eMin) * (1 - Math.pow(f, 0.88)) + (rand() - 0.5) * 0.05;
        if (el0 < eMin - 0.02) continue;
        const heightNorm = smoothstep(eMin, 0.95, el0);
        const undercutScale = isUndercut && el0 < 0.34 ? 0.14 : 1.0;
        const fadeScale = (1 - fadeAmt * (1 - heightNorm) * 0.78) * undercutScale;
        const lockLift = Math.max(0.0032, topThick * fadeScale * (0.76 + 0.45 * heightNorm));
        const arcAngle = (isSlickBack ? 0.58 : isPixie ? 0.50 : 0.32) * (0.45 + 0.55 * fadeScale);

        let dAz = 0;
        let dEl = -arcAngle * (0.50 + 0.50 * (1 - heightNorm));
        if (isSlickBack) {
          dAz = absAz < 0.25 ? 0 : (az0 >= 0 ? 1 : -1) * Math.min(0.45, (Math.PI - absAz) * 0.30);
          dEl = el0 > 0.18 ? (absAz < 1.25 ? 0.26 : -0.16) : -0.22;
        } else if (isSidePart && el0 > 0.16) {
          const sideSign = az0 >= partX ? 1 : -1;
          dAz = sideSign * (isUndercut ? 0.48 : 0.36);
          dEl = -0.14;
        } else if (absAz > 0.65 && absAz < 1.85) {
          dAz = (az0 >= 0 ? 1 : -1) * 0.26;
          dEl = isPixie ? -0.24 : -0.10;
        }

        const segs = isSlickBack ? 8 : 6;
        const points: V3[] = [], facing: V3[] = [];
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          const s = t * t * (3 - 2 * t);
          const spikeOut = isSpiky ? Math.pow(t, 1.30) * topThick * (0.38 + 0.46 * heightNorm) : 0;
          const lift = i === 0 ? 0.0018 : (lockLift * (0.56 + 0.44 * Math.sin(t * Math.PI * 0.85)) + spikeOut);
          const hit = onSkull(az0 + dAz * s, clamp(el0 + dEl * s, -0.82, 1.52), lift);
          points.push(hit.p);
          facing.push(hit.n);
        }
        coreGuides.push({
          points,
          facing,
          width: (topThick < 0.008 ? 0.022 : isPixie || isSlickBack ? 0.025 : 0.026) * (0.84 + 0.34 * fadeScale) + rand() * 0.004,
          arch: isSpiky ? 0.24 : isSlickBack ? 0.12 : 0.10,
          column: heightNorm > 0.55 ? (2 + (k % 3)) : (k % 2),
          toneJitter: 0.86 + rand() * 0.26,
          rootAo: 0.64,
          tipTaper: isSpiky ? 0.14 : 0.26,
        });
      }

      // Soft feathered forehead & temple baby-hair hairline transition aligned to exact hairlineElAt
      for (let k = 0; k < 22; k++) {
        const u = ((k + 0.5) / 22) * 2 - 1;
        const a0 = u * 1.12 + (rand() - 0.5) * 0.03;
        const e0 = hairlineElAt(Math.abs(a0));
        const sideSign = a0 >= partX ? 1 : -1;
        const points: V3[] = [], facing: V3[] = [];
        for (let i = 0; i <= 4; i++) {
          const t = i / 4;
          const hit = onSkull(a0 + sideSign * (isSlickBack ? 0.05 : 0.14) * t, e0 + (isSlickBack ? 0.22 : 0.14) * t, i === 0 ? 0.00025 : 0.0012 + t * Math.min(0.008, topThick * 0.35));
          points.push(hit.p);
          facing.push(hit.n);
        }
        softGuides.push({ points, facing, width: 0.014 + rand() * 0.004, arch: 0.05, column: 7, toneJitter: 0.88 + rand() * 0.16, rootAo: 0.70, tipTaper: 0.28 });
      }
    }
    return { coreGuides, softGuides, palette };
  }

  // ── UNIVERSAL MODE A2: Sculpted Mohawk Crest (Starts at True Forehead Hairline -> Lower Nape!) ─────────
  if (groomMode === 'mohawk') {
    const crestH = clamp((style.shell?.top ?? 0.062) * (prof.crownLiftM / Math.max(0.01, fallback.crownLiftM)), 0.036, 0.094);
    const crestLocks = 140;
    for (let k = 0; k < crestLocks; k++) {
      const f = k / (crestLocks - 1); // 0 = true forehead hairline (+0.27) -> 1 = lower nape (-0.78)
      const lane = (k % 7) - 3; // -3..+3 cohesive 7-lane crest width
      const lat = lane * 0.044 + (rand() - 0.5) * 0.016;
      const elArch = f < 0.52 ? (0.27 + (1.52 - 0.27) * (f / 0.52)) : (1.52 - (1.52 + 0.78) * ((f - 0.52) / 0.48));
      const azBase = f < 0.52 ? lat : (lat >= 0 ? Math.PI - lat : -Math.PI - lat);
      const env = Math.sin(clamp(f * 0.90 + 0.07, 0.06, 0.98) * Math.PI);
      const laneScale = 1 - Math.abs(lane) * 0.09;
      const hLock = crestH * laneScale * (0.48 + 0.66 * env) * (0.88 + 0.24 * rand());
      const baseHit = onSkull(azBase, clamp(elArch, -0.80, 1.54), 0.00025);
      const n = baseHit.n;
      const points: V3[] = [], facing: V3[] = [];
      const segs = 7;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        // Converge outer lanes gently toward the center crest spine as they rise
        const pinchX = -lane * 0.0042 * Math.pow(t, 1.25);
        const fanZ = (f < 0.35 ? 0.008 : -0.022) * t * t;
        const tipSway = Math.sin(k * 1.3 + t * 2.2) * 0.003 * t;
        const p: V3 = [
          baseHit.p[0] + n[0] * hLock * t + pinchX + tipSway,
          baseHit.p[1] + n[1] * hLock * t + 0.006 * env * t,
          baseHit.p[2] + n[2] * hLock * t + fanZ,
        ];
        points.push(p);
        facing.push(norm3([lane === 0 ? (k % 2 === 0 ? 0.9 : -0.9) : (lane > 0 ? 0.88 : -0.88), 0.35, f < 0.5 ? 0.22 : -0.22]));
      }
      const isOuterWisp = k % 9 === 0;
      const isCoreLane = Math.abs(lane) <= 1;
      (isOuterWisp ? softGuides : coreGuides).push({
        points,
        facing,
        width: (isOuterWisp ? 0.015 : isCoreLane ? 0.027 : 0.023) + rand() * 0.005,
        arch: 0.26,
        column: isOuterWisp ? 5 : isCoreLane ? (k % 2) : (2 + (k % 3)),
        toneJitter: 0.86 + rand() * 0.26,
        rootAo: 0.50,
        tipTaper: isOuterWisp ? 0.16 : 0.28,
      });
    }
    return { coreGuides, softGuides, palette };
  }

  // ── UNIVERSAL MODE E: Sculpted AAA Natural Locs (`locsShort`, `locsLong`, `locsTied`) ──────────────────
  // Cleanly parted around the face (ZERO locs hanging across eyes/nose/mouth!), built from dense intertwined
  // 2-ribbon twisted dreadlock ropes conformed to the real skull hairline + full Live Hair Sculpt support!
  if (groomMode === 'locsCards') {
    const isTied = style.id === 'locsTied' || style.strands?.from === 'back' || !!prof.halfUpGather;
    const bodyH = Math.max(1.45, H.crown + 0.02);
    const locDropM = clamp((prof.backLengthRatio - 0.05) * bodyH, 0.10, 0.50);
    const partAz = clamp(prof.partPosition * 0.55, -0.45, 0.45);
    const locCount = style.id === 'locsLong' ? 92 : isTied ? 70 : 76;
    const ties: Array<{ center: V3; dir: V3; radius: number }> = [];

    // Emit one textured 3D dreadlock as 2 orthogonal intertwined ribbons along its spine (reads round from every angle!)
    const emitTwistedLoc = (spine: V3[], outDirs: V3[], radius: number, locIdx: number) => {
      const m = spine.length;
      if (m < 3) return;
      for (let rib = 0; rib < 2; rib++) {
        const phase0 = rib * Math.PI * 0.5 + locIdx * 1.13;
        const points: V3[] = [], facing: V3[] = [];
        for (let i = 0; i < m; i++) {
          const u = i / (m - 1);
          const p = spine[i];
          const prev = spine[Math.max(0, i - 1)], next = spine[Math.min(m - 1, i + 1)];
          const tang = norm3([next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]]);
          const out = outDirs[i];
          const side = norm3([tang[1] * out[2] - tang[2] * out[1], tang[2] * out[0] - tang[0] * out[2], tang[0] * out[1] - tang[1] * out[0]]);
          const bin = norm3([tang[1] * side[2] - tang[2] * side[1], tang[2] * side[0] - tang[0] * side[2], tang[0] * side[1] - tang[1] * side[0]]);
          const twistAng = phase0 + u * Math.PI * (6.0 + locDropM * 14.0);
          const spiralR = radius * 0.24 * smoothstep(0.05, 0.25, u);
          points.push([
            p[0] + (side[0] * Math.cos(twistAng) + bin[0] * Math.sin(twistAng)) * spiralR,
            p[1] + (side[1] * Math.cos(twistAng) + bin[1] * Math.sin(twistAng)) * spiralR,
            p[2] + (side[2] * Math.cos(twistAng) + bin[2] * Math.sin(twistAng)) * spiralR,
          ]);
          facing.push(norm3([
            side[0] * Math.cos(twistAng + Math.PI * 0.5) + bin[0] * Math.sin(twistAng + Math.PI * 0.5),
            side[1] * Math.cos(twistAng + Math.PI * 0.5) + bin[1] * Math.sin(twistAng + Math.PI * 0.5),
            side[2] * Math.cos(twistAng + Math.PI * 0.5) + bin[2] * Math.sin(twistAng + Math.PI * 0.5),
          ]));
        }
        coreGuides.push({
          points,
          facing,
          width: radius * 2.15,
          arch: 0.36,
          column: rib === 0 ? 0 : 1,
          toneJitter: 0.84 + rand() * 0.28,
          rootAo: 0.52,
          tipTaper: 0.58, // natural rounded loc tip (NOT razor-thin wispy tip)
          bankTwist: (rib === 0 ? 1 : -1) * 0.22,
        });
      }
    };

    if (isTied) {
      // Locs, tied back: all crown & temple locs sweep cleanly BACK over the skull to a rear gather tie, then cascade down the back!
      const tieHit = onSkull(Math.PI, 0.14, 0.012);
      const dEnd = norm3([Math.sin(Math.PI) * Math.cos(0.14), Math.sin(0.14), Math.cos(Math.PI) * Math.cos(0.14)]);
      ties.push({ center: tieHit.p, dir: tieHit.n, radius: 0.022 });
      const goldenAngle = Math.PI * (3 - Math.sqrt(5));
      for (let k = 0; k < locCount; k++) {
        const f = (k + 0.5) / locCount;
        const a0 = ((k * goldenAngle) % (Math.PI * 2)) - Math.PI;
        const absA = Math.abs(a0);
        const eMin = hairlineElAt(absA);
        const e0 = eMin + (1.46 - eMin) * (1 - Math.sqrt(f));
        const dStart = norm3([Math.sin(a0) * Math.cos(e0), Math.sin(e0), Math.cos(a0) * Math.cos(e0)]);
        const dMid = norm3([(dStart[0] + dEnd[0]) * 0.55, Math.max(0.24, (dStart[1] + dEnd[1]) * 0.62 + 0.22), (dStart[2] + dEnd[2]) * 0.55]);
        const spine: V3[] = [], outs: V3[] = [];
        for (let i = 0; i <= 7; i++) {
          const t = i / 7;
          const s = t * t * (3 - 2 * t);
          const dir = norm3([
            (1 - s) * (1 - s) * dStart[0] + 2 * (1 - s) * s * dMid[0] + s * s * dEnd[0],
            (1 - s) * (1 - s) * dStart[1] + 2 * (1 - s) * s * dMid[1] + s * s * dEnd[1],
            (1 - s) * (1 - s) * dStart[2] + 2 * (1 - s) * s * dMid[2] + s * s * dEnd[2],
          ]);
          const hit = onSkullDir(dir, i === 0 ? 0.0004 : 0.0065 + Math.sin(t * Math.PI) * 0.0055);
          spine.push(hit.p); outs.push(hit.n);
        }
        // Cascade thickly out from rear tie down the upper back
        const spreadAng = (k / locCount) * Math.PI * 2;
        const spreadR = 0.012 + 0.032 * Math.sqrt((k % 17) / 16);
        const drop = locDropM * (0.76 + rand() * 0.30);
        const pTie = spine[spine.length - 1];
        for (let i = 1; i <= 10; i++) {
          const u = i / 10;
          const archBack = 0.030 * Math.sin(Math.min(1, u * 1.4) * Math.PI * 0.65) + 0.015 * u;
          const wob = Math.sin(u * Math.PI * 3.0 + k * 1.2) * 0.006 * u;
          spine.push([
            pTie[0] + Math.cos(spreadAng) * spreadR * (0.4 + 0.8 * u) + wob,
            pTie[1] - drop * Math.pow(u, 1.08),
            pTie[2] - archBack - Math.abs(Math.sin(spreadAng)) * spreadR * 0.55 * u,
          ]);
          outs.push(norm3([Math.cos(spreadAng) * 0.45, 0.08, -0.90]));
        }
        emitTwistedLoc(spine, outs, 0.0062 + rand() * 0.0014, k);
      }
    } else {
      // Natural parted locs (`locsLong` / `locsShort`):
      // 1. Dedicated 28-loc Front-Crown Parting Row rooted tightly along partAz from el=0.27..1.48 so top-front is 100% lush!
      // 2. Full dome coverage parting cleanly LEFT/RIGHT around the face so EYES, NOSE, AND MOUTH STAY 100% CLEAR!
      const emitPartedLoc = (a0: number, e0: number, sideSign: number, targetAzAbs: number, eHang: number, locIdx: number, rBase: number) => {
        const absA = Math.abs(a0);
        const aHang = sideSign * targetAzAbs;
        const spine: V3[] = [], outs: V3[] = [];
        for (let i = 0; i <= 8; i++) {
          const t = i / 8;
          const s = t * t * (3 - 2 * t);
          const aCur = a0 + (aHang - a0) * s;
          const eCur = e0 + (eHang - e0) * Math.pow(s, 1.15) + Math.sin(t * Math.PI) * 0.14 * (1 - smoothstep(0.4, 1.4, absA));
          const lift = i === 0 ? 0.0004 : (0.0068 + Math.sin(t * Math.PI * 0.85) * (0.0075 + prof.crownLiftM * 0.45));
          const hit = onSkull(aCur, clamp(eCur, -0.85, 1.52), lift);
          const hp: V3 = [hit.p[0], hit.p[1], hit.p[2]];
          if (hp[1] < H.eyeL.y + 0.025 && hp[2] > H.centre.z + 0.042 && Math.abs(hp[0] - H.centre.x) < H.radius * 0.94) {
            hp[0] = H.centre.x + sideSign * (H.radius * 0.96 + 0.006);
          }
          spine.push(hp); outs.push(hit.n);
        }
        const start = spine[spine.length - 1];
        const isFrontSide = targetAzAbs < 1.72;
        const drop = locDropM * (isFrontSide ? 0.88 : 1.0) * (0.82 + rand() * 0.28);
        const outX = Math.sin(aHang), outZ = Math.cos(aHang);
        for (let i = 1; i <= 12; i++) {
          const u = i / 12;
          const shoulderFlare = smoothstep(0.28, 0.82, u) * 0.026;
          const chestPullZ = isFrontSide ? smoothstep(0.18, 0.85, u) * 0.024 : 0;
          const wob = Math.sin(u * Math.PI * (2.6 + prof.waveAmplitude * 2.0) + locIdx * 1.37) * (0.004 + prof.waveAmplitude * 0.006) * u;
          let px = start[0] + outX * (0.012 * u + shoulderFlare) - outZ * wob;
          const py = start[1] - drop * u;
          let pz = start[2] + outZ * (0.012 * u + shoulderFlare) + chestPullZ + outX * wob;
          [px, pz] = pushOutsideBodyCollar(px, py, pz);
          if (pz > H.centre.z + 0.045 && Math.abs(px - H.centre.x) < H.radius * 0.94) {
            px = H.centre.x + sideSign * (H.radius * 0.96 + 0.008);
          }
          spine.push([px, py, pz]);
          outs.push(norm3([outX, 0.08, outZ]));
        }
        emitTwistedLoc(spine, outs, rBase, locIdx);
      };

      for (let pIdx = 0; pIdx < 34; pIdx++) {
        const pf = (pIdx + 0.5) / 34;
        const sideSign = pIdx % 2 === 0 ? 1 : -1;
        const tightFront = pf < 0.35 ? 0.014 : 0.055;
        const a0 = partAz + sideSign * (tightFront * ((pIdx % 3) * 0.45)) + (rand() - 0.5) * 0.025;
        const e0 = 0.24 + pf * 1.24;
        const targetAzAbs = 1.24 + pf * 0.72 + (rand() - 0.5) * 0.10;
        emitPartedLoc(a0, e0, sideSign, targetAzAbs, -0.32 - pf * 0.20, 1000 + pIdx, 0.0068 + rand() * 0.0014);
      }

      const goldenAngle = Math.PI * (3 - Math.sqrt(5));
      for (let k = 0; k < locCount; k++) {
        const f = (k + 0.5) / locCount;
        const a0 = ((k * goldenAngle) % (Math.PI * 2)) - Math.PI;
        const absA = Math.abs(a0);
        const eMin = hairlineElAt(absA);
        const e0 = eMin + (1.48 - eMin) * (1 - f);
        const sideSign = a0 >= partAz ? 1 : -1;
        const targetAzAbs = absA < 1.25
          ? (1.22 + (absA / 1.25) * 0.52 + (rand() - 0.5) * 0.14)
          : clamp(absA + (rand() - 0.5) * 0.12, 1.22, Math.PI);
        const eHang = absA < 1.45 ? -0.34 : -0.68;
        emitPartedLoc(a0, e0, sideSign, targetAzAbs, eHang, k, 0.0062 + rand() * 0.0014);
      }
    }
    return { coreGuides, softGuides, palette, tieAt: ties[0], ties };
  }

  // ── UNIVERSAL MODE F: Sculpted AAA Cornrows (14 Raised Skull-Hugging Braided Rows + Nape Gather!) ──────
  if (groomMode === 'cornrowsCards') {
    const ties: Array<{ center: V3; dir: V3; radius: number }> = [];
    const rowCount = 14;
    const napeHit = onSkull(Math.PI, -0.78, 0.009);
    ties.push({ center: napeHit.p, dir: napeHit.n, radius: 0.016 });

    for (let r = 0; r < rowCount; r++) {
      const frac = (r + 0.5) / rowCount;
      const u = frac * 2 - 1; // -1..+1 across skull from right temple -> crown center -> left temple
      const absU = Math.abs(u);
      const a0 = u * 1.34;
      const e0 = hairlineElAt(Math.abs(a0)) + 0.02;
      const dStart = norm3([Math.sin(a0) * Math.cos(e0), Math.sin(e0), Math.cos(a0) * Math.cos(e0)]);
      const aEnd = (u >= 0 ? 1 : -1) * (Math.PI - 0.05 - absU * 0.30);
      const eEnd = -0.78 + absU * 0.10;
      const dEnd = norm3([Math.sin(aEnd) * Math.cos(eEnd), Math.sin(eEnd), Math.cos(aEnd) * Math.cos(eEnd)]);
      const dMid = norm3([Math.sin(a0) * 0.58, Math.max(0.08, 0.96 - absU * 0.85), -0.05 - absU * 0.15]);

      const spine: V3[] = [], sNorms: V3[] = [], oNorms: V3[] = [];
      const steps = 22;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const s = t * t * (3 - 2 * t);
        const dir = norm3([
          (1 - s) * (1 - s) * dStart[0] + 2 * (1 - s) * s * dMid[0] + s * s * dEnd[0],
          (1 - s) * (1 - s) * dStart[1] + 2 * (1 - s) * s * dMid[1] + s * s * dEnd[1],
          (1 - s) * (1 - s) * dStart[2] + 2 * (1 - s) * s * dMid[2] + s * s * dEnd[2],
        ]);
        const hit = onSkullDir(dir, 0.0045 + Math.sin(t * Math.PI) * 0.0030);
        spine.push(hit.p);
        oNorms.push(hit.n);
      }
      for (let i = 0; i <= steps; i++) {
        const prev = spine[Math.max(0, i - 1)], next = spine[Math.min(steps, i + 1)];
        const tang = norm3([next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]]);
        const n = oNorms[i];
        sNorms.push(norm3([tang[1] * n[2] - tang[2] * n[1], tang[2] * n[0] - tang[0] * n[2], tang[0] * n[1] - tang[1] * n[0]]));
      }
      // 2 braided interlocking chevron strands forming each crisp raised cornrow ridge!
      for (let strand = 0; strand < 2; strand++) {
        const pts: V3[] = [], fac: V3[] = [];
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const ang = t * Math.PI * 16 + strand * Math.PI;
          const lat = Math.sin(ang) * 0.0038;
          const dep = (0.5 + 0.5 * Math.cos(ang)) * 0.0028;
          pts.push([
            spine[i][0] + sNorms[i][0] * lat + oNorms[i][0] * dep,
            spine[i][1] + sNorms[i][1] * lat + oNorms[i][1] * dep,
            spine[i][2] + sNorms[i][2] * lat + oNorms[i][2] * dep,
          ]);
          fac.push(oNorms[i]);
        }
        coreGuides.push({ points: pts, facing: fac, width: 0.0095, arch: 0.34, column: strand, toneJitter: 0.86 + (r % 3) * 0.05, rootAo: 0.48, tipTaper: 0.55 });
      }
      // Neat short braided tail hanging cleanly below the nape tie
      const tailStart = spine[steps];
      const tPts: V3[] = [], tFac: V3[] = [];
      for (let i = 0; i <= 5; i++) {
        const t = i / 5;
        tPts.push([tailStart[0] + u * 0.014 * t, tailStart[1] - 0.065 * t, tailStart[2] - 0.014 * t]);
        tFac.push([u * 0.3, 0.1, -0.95]);
      }
      coreGuides.push({ points: tPts, facing: tFac, width: 0.008, arch: 0.28, column: 2, toneJitter: 0.88, rootAo: 0.62, tipTaper: 0.30 });
    }
    return { coreGuides, softGuides, palette, tieAt: ties[0], ties };
  }

  // ── UNIVERSAL MODE A3: Modern Mullet (Short Textured Crown/Sides + Flowing Shaggy Nape Cascade) ────────
  if (groomMode === 'mullet') {
    const bodyH = Math.max(1.45, H.crown + 0.02);
    const napeDropM = clamp((prof.backLengthRatio - 0.06) * bodyH, 0.11, 0.38);
    const waveA = 0.005 + clamp(prof.waveAmplitude, 0.10, 0.85) * 0.009;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    // Short shaggy crown & tight above-ear sides
    for (let k = 0; k < 78; k++) {
      const f = (k + 0.5) / 78;
      const el0 = 1.48 - f * 1.45 + (rand() - 0.5) * 0.08;
      const az0 = ((k * goldenAngle) % (Math.PI * 2)) - Math.PI;
      const absAz = Math.abs(az0);
      if (absAz < 0.72 && el0 < 0.44) continue;
      if (absAz < 1.65 && el0 < -0.15) continue;
      const isBack = absAz >= 1.85;
      const points: V3[] = [], facing: V3[] = [];
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        const dEl = absAz < 0.85 && el0 < 0.75 ? -0.24 * t : -0.34 * t;
        const lift = i === 0 ? 0.0002 : (0.005 + Math.sin(t * Math.PI * 0.85) * (isBack ? 0.014 : 0.018));
        const hit = onSkull(az0 + (az0 >= 0 ? 1 : -1) * 0.16 * t, clamp(el0 + dEl, -0.65, 1.50), lift);
        points.push(hit.p);
        facing.push(hit.n);
      }
      coreGuides.push({ points, facing, width: 0.019 + rand() * 0.005, arch: 0.22, column: 2 + (k % 3), toneJitter: 0.86 + rand() * 0.26, rootAo: 0.62, tipTaper: 0.18 });
    }
    // Flowing layered rear nape cascade behind the ears (|az| >= 1.96)
    for (let k = 0; k < 46; k++) {
      const frac = (k + 0.5) / 46;
      const sideSign = k % 2 === 0 ? 1 : -1;
      const a0 = sideSign * (1.96 + (Math.PI - 1.96) * frac + (rand() - 0.5) * 0.08);
      const e0 = 0.08 - 0.52 * (k % 3) / 2 + (rand() - 0.5) * 0.10;
      const points: V3[] = [], facing: V3[] = [];
      for (let i = 0; i <= 5; i++) {
        const t = i / 5;
        const hit = onSkull(a0, e0 - 0.36 * t, i === 0 ? -0.0012 : 0.005 + 0.006 * t);
        points.push(hit.p);
        facing.push(hit.n);
      }
      const start = points[points.length - 1];
      const drop = napeDropM * (0.68 + 0.36 * (k % 3) / 2) * (0.85 + rand() * 0.22);
      const outX = Math.sin(a0), outZ = Math.cos(a0);
      for (let i = 1; i <= 14; i++) {
        const t = i / 14;
        const flip = Math.pow(smoothstep(0.60, 1.0, t), 1.5) * 0.014;
        const w = Math.sin(t * Math.PI * 3.5 + k * 1.3) * waveA * t;
        points.push([
          start[0] + outX * (0.014 * t + flip) - outZ * w,
          start[1] - drop * t,
          start[2] + outZ * (0.018 * t + flip) + outX * w,
        ]);
        facing.push(norm3([outX, 0.12, outZ]));
      }
      (k % 5 === 0 ? softGuides : coreGuides).push({ points, facing, width: (k % 5 === 0 ? 0.013 : 0.021) + rand() * 0.005, arch: 0.22, column: k % 5 === 0 ? 5 : (2 + (k % 3)), toneJitter: 0.86 + rand() * 0.26, rootAo: 0.58, tipTaper: 0.16 });
    }
    return { coreGuides, softGuides, palette };
  }

  // ── UNIVERSAL MODE C2: Twin Space Buns & Twin Arched Pigtails ──────────────────────────────────────────
  if (groomMode === 'twinBun' || groomMode === 'twinPony') {
    const isBun = groomMode === 'twinBun';
    const ties: Array<{ center: V3; dir: V3; radius: number }> = [];
    const gatherEl = isBun ? 0.92 : 0.34;
    const gatherAzAbs = isBun ? 0.88 : 1.44;
    const bodyH = Math.max(1.45, H.crown + 0.02);
    const ponyLen = clamp((prof.backLengthRatio - 0.06) * bodyH, 0.14, 0.48);

    // Full center-parted sleek scalp coverage (perimeter hairline + upper crown fill) converging into twin gathers
    if (!paintedScalp) {
      for (const sideSign of [-1, 1] as const) {
        const gAz = sideSign * gatherAzAbs;
        const gHit = onSkull(gAz, gatherEl, 0.006);
        const dEnd = norm3([Math.sin(gAz) * Math.cos(gatherEl), Math.sin(gatherEl), Math.cos(gAz) * Math.cos(gatherEl)]);
        // 1. Full perimeter wrap (forehead hairline -> temple -> above ear -> nape) pulled smoothly up into gather
        for (let k = 0; k < 36; k++) {
          const frac = (k + 0.5) / 36;
          const a0 = sideSign * (0.025 + frac * (Math.PI - 0.05));
          const absA = Math.abs(a0);
          const e0 = hairlineElAt(absA) + (rand() - 0.5) * 0.016;
          const dStart = norm3([Math.sin(a0) * Math.cos(e0), Math.sin(e0), Math.cos(a0) * Math.cos(e0)]);
          const dMid = norm3([(dStart[0] + dEnd[0]) * 0.55, Math.max(0.18, (dStart[1] + dEnd[1]) * 0.60 + 0.22), (dStart[2] + dEnd[2]) * 0.55]);
          const points: V3[] = [], facing: V3[] = [];
          for (let i = 0; i <= 9; i++) {
            const t = i / 9;
            const s = t * t * (3 - 2 * t);
            const dir = norm3([
              (1 - s) * (1 - s) * dStart[0] + 2 * (1 - s) * s * dMid[0] + s * s * dEnd[0],
              (1 - s) * (1 - s) * dStart[1] + 2 * (1 - s) * s * dMid[1] + s * s * dEnd[1],
              (1 - s) * (1 - s) * dStart[2] + 2 * (1 - s) * s * dMid[2] + s * s * dEnd[2],
            ]);
            const hit = onSkullDir(dir, i === 0 ? 0.00025 : 0.0034 + Math.sin(t * Math.PI) * 0.0040 + t * 0.0022);
            points.push(hit.p);
            facing.push(hit.n);
          }
          coreGuides.push({ points, facing, width: 0.023 + rand() * 0.005, arch: 0.16, column: 2 + (k % 3), toneJitter: 0.88 + rand() * 0.20, rootAo: 0.66, tipTaper: 0.34 });
        }
        // 2. Center-part top crown fill sweeps closing the upper scalp dome cleanly into each gather
        for (let k = 0; k < 16; k++) {
          const frac = (k + 0.5) / 16;
          const e0 = 0.36 + frac * 1.12;
          const a0 = sideSign * (0.018 + (rand() - 0.5) * 0.015);
          const dStart = norm3([Math.sin(a0) * Math.cos(e0), Math.sin(e0), Math.cos(a0) * Math.cos(e0)]);
          const dMid = norm3([(dStart[0] + dEnd[0]) * 0.52, Math.max(0.55, (dStart[1] + dEnd[1]) * 0.55 + 0.12), (dStart[2] + dEnd[2]) * 0.52]);
          const points: V3[] = [], facing: V3[] = [];
          for (let i = 0; i <= 7; i++) {
            const t = i / 7;
            const s = t * t * (3 - 2 * t);
            const dir = norm3([
              (1 - s) * (1 - s) * dStart[0] + 2 * (1 - s) * s * dMid[0] + s * s * dEnd[0],
              (1 - s) * (1 - s) * dStart[1] + 2 * (1 - s) * s * dMid[1] + s * s * dEnd[1],
              (1 - s) * (1 - s) * dStart[2] + 2 * (1 - s) * s * dMid[2] + s * s * dEnd[2],
            ]);
            const hit = onSkullDir(dir, i === 0 ? 0.00025 : 0.0042 + Math.sin(t * Math.PI) * 0.0038);
            points.push(hit.p);
            facing.push(hit.n);
          }
          coreGuides.push({ points, facing, width: 0.022 + rand() * 0.004, arch: 0.14, column: 2 + (k % 3), toneJitter: 0.88 + rand() * 0.18, rootAo: 0.68, tipTaper: 0.34 });
        }

        // Build either sculpted Space Bun OR arched Twin Pigtail on this side
        const gCenter = gHit.p, gDir = gHit.n;
        const refA: V3 = Math.abs(gDir[1]) < 0.85 ? [0, 1, 0] : [0, 0, 1];
        const b1 = norm3([gDir[1] * refA[2] - gDir[2] * refA[1], gDir[2] * refA[0] - gDir[0] * refA[2], gDir[0] * refA[1] - gDir[1] * refA[0]]);
        const b2 = norm3([gDir[1] * b1[2] - gDir[2] * b1[1], gDir[2] * b1[0] - gDir[0] * b1[2], gDir[0] * b1[1] - gDir[1] * b1[0]]);
        ties.push({ center: gCenter, dir: gDir, radius: isBun ? 0.017 : 0.015 });

        if (isBun) {
          const bunR = clamp((style.bun?.size ?? 0.040) * (0.76 + prof.crownLiftM * 9.5), 0.030, 0.047);
          const bunCenter: V3 = [gCenter[0] + gDir[0] * bunR * 0.44, gCenter[1] + gDir[1] * bunR * 0.44, gCenter[2] + gDir[2] * bunR * 0.44];
          for (let k = 0; k < 34; k++) {
            const isInner = k < 10;
            const frac = isInner ? ((k + 0.5) / 10) : ((k - 10 + 0.5) / 24);
            const layerR = isInner ? (bunR * (0.28 + 0.32 * frac)) : (bunR * (0.60 + 0.42 * Math.sin(frac * Math.PI * 0.92)));
            const axialOff = (frac - 0.5) * bunR * (isInner ? 0.65 : 0.88);
            const thStart = k * 0.95;
            const thSpan = Math.PI * (1.45 + rand() * 0.45);
            const points: V3[] = [], facing: V3[] = [];
            for (let i = 0; i <= 10; i++) {
              const t = i / 10;
              const th = thStart + thSpan * t;
              const rad = layerR * (0.86 + 0.18 * Math.sin(t * Math.PI));
              const ax = axialOff + Math.sin(t * Math.PI) * bunR * 0.20;
              const radial: V3 = [b1[0] * Math.cos(th) + b2[0] * Math.sin(th), b1[1] * Math.cos(th) + b2[1] * Math.sin(th), b1[2] * Math.cos(th) + b2[2] * Math.sin(th)];
              points.push([
                bunCenter[0] + radial[0] * rad + gDir[0] * ax,
                bunCenter[1] + radial[1] * rad + gDir[1] * ax,
                bunCenter[2] + radial[2] * rad + gDir[2] * ax,
              ]);
              facing.push(norm3([radial[0] * 0.8 + gDir[0] * 0.48, radial[1] * 0.8 + gDir[1] * 0.48, radial[2] * 0.8 + gDir[2] * 0.48]));
            }
            (!isInner && k % 6 === 0 ? softGuides : coreGuides).push({ points, facing, width: (isInner ? 0.022 : 0.019) + rand() * 0.005, arch: 0.24, column: !isInner && k % 6 === 0 ? 5 : (isInner ? 0 : 2 + (k % 3)), toneJitter: 0.86 + rand() * 0.26, rootAo: 0.54, tipTaper: 0.24 });
          }
        } else {
          const waveA = 0.005 + clamp(prof.waveAmplitude, 0.12, 0.85) * 0.011;
          for (let k = 0; k < 30; k++) {
            const ringAngle = (k / 30) * Math.PI * 2 + (rand() - 0.5) * 0.2;
            const radialTier = 0.35 + 0.65 * ((k % 3) / 2);
            const isWisp = k % 5 === 0;
            const p0: V3 = [
              gCenter[0] + (b1[0] * Math.cos(ringAngle) + b2[0] * Math.sin(ringAngle)) * 0.009 * radialTier,
              gCenter[1] + (b1[1] * Math.cos(ringAngle) + b2[1] * Math.sin(ringAngle)) * 0.009 * radialTier,
              gCenter[2] + (b1[2] * Math.cos(ringAngle) + b2[2] * Math.sin(ringAngle)) * 0.009 * radialTier,
            ];
            const lockLen = ponyLen * (0.82 + rand() * 0.24);
            const points: V3[] = [], facing: V3[] = [];
            for (let i = 0; i <= 13; i++) {
              const t = i / 13;
              const archOut = 0.048 * Math.sin(Math.min(1, t * 1.4) * Math.PI * 0.65) + 0.018 * t;
              const spread = (0.010 + 0.028 * Math.sin(t * Math.PI * 0.8)) * radialTier;
              const dropY = -lockLen * Math.pow(t, 1.15) + 0.020 * Math.sin(t * Math.PI * 0.7);
              const wLat = Math.sin(t * Math.PI * 4.2 + k * 1.1) * waveA * t;
              points.push([
                p0[0] + sideSign * archOut + Math.cos(ringAngle) * spread * 0.7,
                p0[1] + dropY,
                p0[2] - 0.014 * t + Math.sin(ringAngle) * spread * 0.7 + wLat,
              ]);
              facing.push(norm3([sideSign * 0.78, 0.14 * (1 - t), 0.35 + Math.sin(ringAngle) * 0.45]));
            }
            (isWisp ? softGuides : coreGuides).push({ points, facing, width: (isWisp ? 0.014 : 0.020) + rand() * 0.005, arch: 0.24, column: isWisp ? 5 : (2 + (k % 3)), toneJitter: 0.88 + rand() * 0.24, rootAo: 0.52, tipTaper: isWisp ? 0.14 : 0.22, bankTwist: sideSign * 0.16 });
          }
        }
      }
      // Forehead baby-hair wisps aligned to exact MakeHuman hairline
      for (let k = 0; k < 20; k++) {
        const u = ((k + 0.5) / 20) * 2 - 1;
        const a0 = u * 1.12;
        const e0 = hairlineElAt(Math.abs(a0));
        const points: V3[] = [], facing: V3[] = [];
        for (let i = 0; i <= 4; i++) {
          const t = i / 4;
          const hit = onSkull(a0 + Math.sign(a0 || 1) * 0.16 * t, e0 + 0.16 * t, i === 0 ? 0.00025 : 0.0012 + t * 0.0025);
          points.push(hit.p);
          facing.push(hit.n);
        }
        softGuides.push({ points, facing, width: 0.013 + rand() * 0.004, arch: 0.04, column: 7, toneJitter: 0.88 + rand() * 0.14, rootAo: 0.68, tipTaper: 0.24 });
      }
    }
    return { coreGuides, softGuides, palette, tieAt: ties[0], ties };
  }

  // ── UNIVERSAL MODE C3: Sculpted AAA Twin Braids & French Braid (Interlocking Chevron Weave + Ties!) ────
  if (groomMode === 'braidCards') {
    const isTwin = style.braidStyle === 'twin';
    const ties: Array<{ center: V3; dir: V3; radius: number }> = [];
    const bodyH = Math.max(1.45, H.crown + 0.02);
    const braidDropM = clamp((prof.backLengthRatio - 0.06) * bodyH, 0.16, 0.46);

    // 1. Complete crown-to-nape sleek scalp foundation feeding cleanly into braid roots (ZERO bald top crown!)
    if (!paintedScalp) {
      // 1a. Full top crown dome sweeping smoothly from the center part ridge over the entire parietal/occipital skull!
      const crownN = 56;
      for (let k = 0; k < crownN; k++) {
        const frac = (k + 0.5) / crownN;
        const sideSign = k % 2 === 0 ? 1 : -1;
        const alongPart = Math.floor(k / 2) / Math.max(1, crownN / 2 - 1); // 0 = front hairline -> 1 = rear crown/occiput
        const a0 = sideSign * (0.018 + (rand() - 0.5) * 0.016);
        const e0 = 0.32 + alongPart * 1.14; // covers forehead hairline (+0.32) all the way up over crown vertex (+1.46)!
        const aMid = sideSign * (1.15 + alongPart * 1.35);
        const eMid = 0.25 + (1 - alongPart) * 0.32;
        const aEnd = isTwin ? sideSign * (2.22 + (1 - alongPart) * 0.18) : sideSign * (Math.PI - 0.04);
        const eEnd = isTwin ? -0.68 : (0.55 - alongPart * 1.10);
        const points: V3[] = [], facing: V3[] = [];
        for (let i = 0; i <= 10; i++) {
          const t = i / 10;
          const s = t * t * (3 - 2 * t);
          const a = (1 - s) * (1 - s) * a0 + 2 * (1 - s) * s * aMid + s * s * aEnd;
          const e = clamp((1 - s) * (1 - s) * e0 + 2 * (1 - s) * s * eMid + s * s * eEnd, -0.84, 1.50);
          const hit = onSkull(a, e, i === 0 ? 0.00025 : 0.0046 + Math.sin(t * Math.PI) * 0.0048);
          points.push(hit.p);
          facing.push(hit.n);
        }
        coreGuides.push({ points, facing, width: 0.025 + rand() * 0.005, arch: 0.16, column: 2 + (k % 3), toneJitter: 0.88 + rand() * 0.18, rootAo: 0.68, tipTaper: 0.28 });
      }
      // 1b. Temple, sideburn & lower-nape perimeter sweeps tucking cleanly behind the ears into the braid roots!
      for (const sideSign of [-1, 1] as const) {
        for (let k = 0; k < 20; k++) {
          const frac = (k + 0.5) / 20;
          const a0 = sideSign * (0.28 + frac * (Math.PI - 0.36));
          const e0 = hairlineElAt(Math.abs(a0));
          const aEnd = isTwin ? sideSign * 2.24 : sideSign * (Math.PI - 0.05);
          const eEnd = isTwin ? -0.68 : (-0.30 - frac * 0.36);
          const points: V3[] = [], facing: V3[] = [];
          for (let i = 0; i <= 8; i++) {
            const t = i / 8;
            const s = t * t * (3 - 2 * t);
            const a = a0 + (aEnd - a0) * s;
            const e = clamp(e0 + (eEnd - e0) * s + Math.sin(t * Math.PI) * 0.16, -0.84, 1.44);
            const hit = onSkull(a, e, i === 0 ? 0.00025 : 0.0038 + Math.sin(t * Math.PI) * 0.0034);
            points.push(hit.p);
            facing.push(hit.n);
          }
          coreGuides.push({ points, facing, width: 0.021 + rand() * 0.004, arch: 0.14, column: 2 + (k % 3), toneJitter: 0.88 + rand() * 0.18, rootAo: 0.70, tipTaper: 0.26 });
        }
      }
      // 1c. Feathered forehead & temple baby-hair wisps
      for (let k = 0; k < 18; k++) {
        const u = ((k + 0.5) / 18) * 2 - 1;
        const a0 = u * 1.12;
        const e0 = hairlineElAt(Math.abs(a0));
        const points: V3[] = [], facing: V3[] = [];
        for (let i = 0; i <= 4; i++) {
          const t = i / 4;
          const hit = onSkull(a0 + Math.sign(a0 || 1) * 0.18 * t, e0 + 0.14 * t, i === 0 ? 0.00025 : 0.0012 + t * 0.0024);
          points.push(hit.p);
          facing.push(hit.n);
        }
        softGuides.push({ points, facing, width: 0.013 + rand() * 0.004, arch: 0.04, column: 7, toneJitter: 0.88 + rand() * 0.14, rootAo: 0.70, tipTaper: 0.22 });
      }
    }

    // Helper: emit a dense 3-strand interlocking braided chevron plait along a 3D spine curve
    const emitBraidSpine = (spine: V3[], sideNormals: V3[], outNormals: V3[], radiusBase: number, sideHint: number) => {
      const m = spine.length;
      if (m < 3) return;
      // 3 braided strand ribbons weaving sinusoidally in phase-shifted 120° plait loops!
      for (let strand = 0; strand < 3; strand++) {
        const phase0 = (strand / 3) * Math.PI * 2;
        for (let sub = 0; sub < 2; sub++) {
          const points: V3[] = [], facing: V3[] = [];
          const steps = (m - 1) * 4;
          for (let i = 0; i <= steps; i++) {
            const u = i / steps;
            const sf = u * (m - 1);
            const idx0 = Math.min(m - 2, Math.floor(sf));
            const frac = sf - idx0;
            const p0 = spine[idx0], p1 = spine[idx0 + 1];
            const s0 = sideNormals[idx0], s1 = sideNormals[idx0 + 1];
            const o0 = outNormals[idx0], o1 = outNormals[idx0 + 1];
            const cx = p0[0] + (p1[0] - p0[0]) * frac;
            const cy = p0[1] + (p1[1] - p0[1]) * frac;
            const cz = p0[2] + (p1[2] - p0[2]) * frac;
            const sx = s0[0] + (s1[0] - s0[0]) * frac, sy = s0[1] + (s1[1] - s0[1]) * frac, sz = s0[2] + (s1[2] - s0[2]) * frac;
            const ox = o0[0] + (o1[0] - o0[0]) * frac, oy = o0[1] + (o1[1] - o0[1]) * frac, oz = o0[2] + (o1[2] - o0[2]) * frac;
            const taper = 1 - 0.42 * Math.pow(u, 1.4);
            const r = radiusBase * taper;
            const loops = Math.max(5.5, braidDropM * 30);
            const ang = u * Math.PI * 2 * loops + phase0 + sub * 0.25;
            // Classic 3-strand figure-8 braid cross-section (x = sin(ang), depth = 0.55*sin(2*ang))
            const latOff = Math.sin(ang) * r;
            const depthOff = (Math.sin(ang * 2) * 0.48 + 0.35) * r;
            points.push([cx + sx * latOff + ox * depthOff, cy + sy * latOff + oy * depthOff, cz + sz * latOff + oz * depthOff]);
            facing.push(norm3([ox + sx * Math.sin(ang) * 0.55, oy + 0.1, oz + sz * Math.sin(ang) * 0.55]));
          }
          coreGuides.push({
            points,
            facing,
            width: radiusBase * 1.42,
            arch: 0.34,
            column: sub === 0 ? (strand % 2) : (2 + (strand % 3)),
            toneJitter: 0.86 + strand * 0.08 + rand() * 0.10,
            rootAo: 0.56,
            tipTaper: 0.30,
            bankTwist: sideHint * 0.18,
          });
        }
      }
      // Hair tie + soft feathered tassel tip at bottom of braid
      const endP = spine[m - 1];
      const prevP = spine[m - 2];
      const endDir = norm3([endP[0] - prevP[0], endP[1] - prevP[1], endP[2] - prevP[2]]);
      ties.push({ center: endP, dir: endDir, radius: radiusBase * 0.72 });
      for (let t = 0; t < 8; t++) {
        const ang = (t / 8) * Math.PI * 2;
        const pts: V3[] = [], fac: V3[] = [];
        for (let i = 0; i <= 5; i++) {
          const u = i / 5;
          const spr = (0.004 + 0.012 * u) * (t % 2 === 0 ? 1 : 0.7);
          pts.push([
            endP[0] + endDir[0] * (u * 0.055) + Math.cos(ang) * spr,
            endP[1] + endDir[1] * (u * 0.055),
            endP[2] + endDir[2] * (u * 0.055) + Math.sin(ang) * spr,
          ]);
          fac.push(norm3([Math.cos(ang), 0.1, Math.sin(ang)]));
        }
        (t % 2 === 0 ? coreGuides : softGuides).push({ points: pts, facing: fac, width: 0.013, arch: 0.16, column: t % 2 === 0 ? 2 : 5, toneJitter: 0.90 + rand() * 0.16, rootAo: 0.62, tipTaper: 0.08 });
      }
    };

    if (style.id === 'boxbraids') {
      // Box Braids: dedicated 24-braid front-crown parting row + 72 sleek individual dome braids with shoulder collar clearance!
      const partAz = clamp(prof.partPosition * 0.55, -0.45, 0.45);
      const emitBoxBraid = (a0: number, e0: number, sideSign: number, targetAzAbs: number, eHang: number, bIdx: number) => {
        const absA = Math.abs(a0);
        const aHang = sideSign * targetAzAbs;
        const spine: V3[] = [], outs: V3[] = [];
        for (let i = 0; i <= 7; i++) {
          const t = i / 7;
          const s = t * t * (3 - 2 * t);
          const aCur = a0 + (aHang - a0) * s;
          const eCur = e0 + (eHang - e0) * Math.pow(s, 1.12) + Math.sin(t * Math.PI) * 0.12 * (1 - smoothstep(0.4, 1.4, absA));
          const hit = onSkull(aCur, clamp(eCur, -0.84, 1.52), i === 0 ? 0.0004 : 0.0050 + Math.sin(t * Math.PI) * 0.0042);
          const hp: V3 = [hit.p[0], hit.p[1], hit.p[2]];
          if (hp[1] < H.eyeL.y + 0.025 && hp[2] > H.centre.z + 0.042 && Math.abs(hp[0] - H.centre.x) < H.radius * 0.94) {
            hp[0] = H.centre.x + sideSign * (H.radius * 0.96 + 0.006);
          }
          spine.push(hp); outs.push(hit.n);
        }
        const start = spine[spine.length - 1];
        const isFrontSide = targetAzAbs < 1.72;
        const drop = braidDropM * (isFrontSide ? 0.88 : 1.0) * (0.85 + rand() * 0.22);
        const outX = Math.sin(aHang), outZ = Math.cos(aHang);
        for (let i = 1; i <= 11; i++) {
          const u = i / 11;
          const flare = smoothstep(0.28, 0.82, u) * 0.024;
          const chestPull = isFrontSide ? smoothstep(0.20, 0.85, u) * 0.022 : 0;
          let px = start[0] + outX * (0.010 * u + flare);
          const py = start[1] - drop * u;
          let pz = start[2] + outZ * (0.010 * u + flare) + chestPull;
          [px, pz] = pushOutsideBodyCollar(px, py, pz);
          if (pz > H.centre.z + 0.045 && Math.abs(px - H.centre.x) < H.radius * 0.94) {
            px = H.centre.x + sideSign * (H.radius * 0.96 + 0.008);
          }
          spine.push([px, py, pz]);
          outs.push(norm3([outX, 0.08, outZ]));
        }
        for (let rib = 0; rib < 2; rib++) {
          const pts: V3[] = [], fac: V3[] = [];
          const m = spine.length;
          for (let i = 0; i < m; i++) {
            const u = i / (m - 1);
            const prev = spine[Math.max(0, i - 1)], next = spine[Math.min(m - 1, i + 1)];
            const tang = norm3([next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]]);
            const o = outs[i];
            const sV = norm3([tang[1] * o[2] - tang[2] * o[1], tang[2] * o[0] - tang[0] * o[2], tang[0] * o[1] - tang[1] * o[0]]);
            const ang = u * Math.PI * (12 + braidDropM * 26) + rib * Math.PI + bIdx * 0.7;
            const r = 0.0044 * (1 - 0.35 * u * u);
            pts.push([spine[i][0] + sV[0] * Math.sin(ang) * r + o[0] * Math.cos(ang) * r * 0.5, spine[i][1] + sV[1] * Math.sin(ang) * r, spine[i][2] + sV[2] * Math.sin(ang) * r + o[2] * Math.cos(ang) * r * 0.5]);
            fac.push(norm3([o[0] + sV[0] * Math.sin(ang) * 0.5, o[1], o[2] + sV[2] * Math.sin(ang) * 0.5]));
          }
          coreGuides.push({ points: pts, facing: fac, width: 0.0102, arch: 0.34, column: rib, toneJitter: 0.86 + rand() * 0.22, rootAo: 0.54, tipTaper: 0.44 });
        }
      };

      for (let pIdx = 0; pIdx < 24; pIdx++) {
        const pf = (pIdx + 0.5) / 24;
        const sideSign = pIdx % 2 === 0 ? 1 : -1;
        const a0 = partAz + sideSign * (0.03 + 0.14 * (pIdx % 3) * 0.5) + (rand() - 0.5) * 0.04;
        const e0 = 0.27 + pf * 1.20;
        const targetAzAbs = 1.26 + pf * 0.68 + (rand() - 0.5) * 0.10;
        emitBoxBraid(a0, e0, sideSign, targetAzAbs, -0.32 - pf * 0.20, 1000 + pIdx);
      }

      const braidN = 72;
      const goldenAngle = Math.PI * (3 - Math.sqrt(5));
      for (let k = 0; k < braidN; k++) {
        const f = (k + 0.5) / braidN;
        const a0 = ((k * goldenAngle) % (Math.PI * 2)) - Math.PI;
        const absA = Math.abs(a0);
        const eMin = hairlineElAt(absA);
        const e0 = eMin + (1.48 - eMin) * (1 - f);
        const sideSign = a0 >= partAz ? 1 : -1;
        const targetAzAbs = absA < 1.24 ? (1.24 + (absA / 1.24) * 0.48 + (rand() - 0.5) * 0.12) : clamp(absA + (rand() - 0.5) * 0.10, 1.24, Math.PI);
        const eHang = absA < 1.45 ? -0.34 : -0.68;
        emitBoxBraid(a0, e0, sideSign, targetAzAbs, eHang, k);
      }
      return { coreGuides, softGuides, palette };
    }

    if (isTwin) {
      for (const sideSign of [-1, 1] as const) {
        const spine: V3[] = [], sNorm: V3[] = [], oNorm: V3[] = [];
        const rootHit = onSkull(sideSign * 2.24, -0.68, 0.010);
        const start = rootHit.p;
        for (let i = 0; i <= 10; i++) {
          const u = i / 10;
          // Drape smoothly down & slightly forward over collarbone/chest so twin braids read unmistakably from Front & Side!
          const px = start[0] + sideSign * (0.026 * Math.sin(u * Math.PI * 0.65) + 0.016 * u);
          const py = start[1] - braidDropM * u;
          const pz = start[2] + 0.055 * smoothstep(0.08, 0.75, u) + 0.018 * Math.sin(u * Math.PI);
          spine.push([px, py, pz]);
          sNorm.push([0, 0, 1]);
          oNorm.push([sideSign * 0.82, 0.08, 0.56]);
        }
        emitBraidSpine(spine, sNorm, oNorm, 0.0135, sideSign);
      }
    } else {
      // Single thick French braid starting high on crown, hugging occiput, then cascading down center back!
      const spine: V3[] = [], sNorm: V3[] = [], oNorm: V3[] = [];
      for (let i = 0; i <= 6; i++) {
        const u = i / 6;
        const el = 0.72 - 1.56 * u;
        const hit = onSkull(Math.PI, el, 0.011 + 0.003 * Math.sin(u * Math.PI));
        spine.push(hit.p);
        sNorm.push([1, 0, 0]);
        oNorm.push(hit.n);
      }
      const nape = spine[spine.length - 1];
      for (let i = 1; i <= 8; i++) {
        const u = i / 8;
        spine.push([nape[0], nape[1] - braidDropM * 0.85 * u, nape[2] - 0.016 * Math.sin(u * Math.PI * 0.65) - 0.008 * u]);
        sNorm.push([1, 0, 0]);
        oNorm.push([0, 0.08, -1]);
      }
      emitBraidSpine(spine, sNorm, oNorm, 0.0165, 1);
    }
    return { coreGuides, softGuides, palette, tieAt: ties[0], ties };
  }

  // ── UNIVERSAL MODE B: Dense 2-Tier Volumetric Curly / Coily / Afro Spiral Canopy (Exact Hairline!) ─────
  if (groomMode === 'curly') {
    const sh = style.shell ?? { top: 0.055, fade: 0.15 };
    const crownMul = clamp(prof.crownLiftM / Math.max(0.010, fallback.crownLiftM), 0.60, 1.65);
    const topThick = clamp((sh.top ?? 0.055) * crownMul, 0.020, 0.105);
    const fadeAmt = clamp(sh.fade ?? 0.15, 0, 0.9);
    const isAfro = style.id === 'afro';
    const isTwa = style.id === 'twa';
    const isCurlyTop = style.id === 'curlytop';
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));

    if (!paintedScalp) {
      const emitSpiralCoil = (
        az0: number,
        el0: number,
        volR: number,
        coilRadius: number,
        turns: number,
        width: number,
        droopAmt: number,
        isWisp: boolean,
        colIdx: number,
        kIdx: number,
      ) => {
        const baseHit = onSkull(az0, el0, 0.00025);
        const n = baseHit.n;
        const refAxis: V3 = Math.abs(n[1]) < 0.85 ? [0, 1, 0] : [1, 0, 0];
        const t1 = norm3([n[1] * refAxis[2] - n[2] * refAxis[1], n[2] * refAxis[0] - n[0] * refAxis[2], n[0] * refAxis[1] - n[1] * refAxis[0]]);
        const t2 = norm3([n[1] * t1[2] - n[2] * t1[1], n[2] * t1[0] - n[0] * t1[2], n[0] * t1[1] - n[1] * t1[0]]);
        const phase = rand() * Math.PI * 2;
        const segs = 9;
        const points: V3[] = [], facing: V3[] = [];
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          const ang = phase + t * Math.PI * 2 * turns;
          const rad = coilRadius * Math.sin(t * Math.PI * 0.88 + 0.12);
          const outD = 0.0004 + volR * Math.pow(t, 0.78);
          const droopY = -droopAmt * t * t;
          points.push([
            baseHit.p[0] + n[0] * outD + (t1[0] * Math.cos(ang) + t2[0] * Math.sin(ang)) * rad,
            baseHit.p[1] + n[1] * outD + (t1[1] * Math.cos(ang) + t2[1] * Math.sin(ang)) * rad + droopY,
            baseHit.p[2] + n[2] * outD + (t1[2] * Math.cos(ang) + t2[2] * Math.sin(ang)) * rad,
          ]);
          facing.push(norm3([n[0] + t1[0] * Math.cos(ang) * 0.5 + t2[0] * Math.sin(ang) * 0.5, n[1] + 0.14, n[2] + t1[2] * Math.cos(ang) * 0.5 + t2[2] * Math.sin(ang) * 0.5]));
        }
        (isWisp ? softGuides : coreGuides).push({
          points,
          facing,
          width,
          arch: 0.34,
          column: colIdx,
          toneJitter: 0.80 + rand() * 0.28,
          rootAo: 0.42,
          tipTaper: isWisp ? 0.30 : 0.52,
          bankTwist: (kIdx % 2 === 0 ? 1 : -1) * 0.52,
        });
      };

      // TIER 0: Dedicated 56-coil flush hairline ring sealing the forehead & temple boundary with ZERO floating gap!
      for (let k = 0; k < 56; k++) {
        const az0 = ((k + 0.5) / 56) * Math.PI * 2 - Math.PI;
        const absAz = Math.abs(az0);
        const eBase = isCurlyTop ? Math.max(0.24, hairlineElAt(absAz)) : (hairlineElAt(absAz) - 0.014);
        const el0 = eBase + (k % 2) * 0.045;
        const ringVol = topThick * (isCurlyTop ? 0.58 : absAz < 1.15 ? 0.52 : 0.68) * (0.85 + 0.25 * rand());
        emitSpiralCoil(az0, el0, ringVol, isTwa ? 0.0055 : 0.0085, isAfro ? 2.6 : 2.1, 0.017 + rand() * 0.004, style.id === 'curls' ? 0.012 : 0.003, false, k % 2, k);
      }

      // TIER 1: Dense matte 4B/4C inner coil bed across the entire skull dome
      const innerCount = isAfro ? 132 : 104;
      for (let k = 0; k < innerCount; k++) {
        const f = (k + 0.5) / innerCount;
        const az0 = ((k * goldenAngle) % (Math.PI * 2)) - Math.PI;
        const absAz = Math.abs(az0);
        const eMin = isCurlyTop ? Math.max(0.26, hairlineElAt(absAz)) : hairlineElAt(absAz);
        const el0 = eMin + (1.50 - eMin) * (1 - f);
        const heightNorm = smoothstep(eMin, 0.82, el0);
        const fadeScale = 1 - fadeAmt * (1 - heightNorm) * 0.80;
        const volR = topThick * fadeScale * (0.50 + 0.24 * rand());
        emitSpiralCoil(az0, el0, volR, (isTwa ? 0.006 : 0.0095) * (0.8 + 0.4 * rand()), isAfro ? 2.7 : 2.2, (isTwa ? 0.016 : 0.020) + rand() * 0.004, style.id === 'curls' ? 0.014 : 0.003, false, k % 2, k);
      }

      // TIER 2: Lush sculpted outer 4B/4C spiral cloud forming the authentic full Afro / curls / TWA silhouette!
      const clusterCount = isAfro ? 200 : 164;
      for (let k = 0; k < clusterCount; k++) {
        const f = (k + 0.5) / clusterCount;
        const az0 = ((k * goldenAngle + 1.1) % (Math.PI * 2)) - Math.PI;
        const absAz = Math.abs(az0);
        const eMin = isCurlyTop ? Math.max(0.28, hairlineElAt(absAz)) : hairlineElAt(absAz);
        const el0 = eMin + (1.50 - eMin) * (1 - f) + (rand() - 0.5) * 0.04;
        const heightNorm = smoothstep(eMin, 0.80, el0);
        const fadeScale = 1 - fadeAmt * (1 - heightNorm) * 0.82;
        const browEase = absAz < 1.05 ? smoothstep(eMin - 0.02, eMin + 0.18, el0) * 0.34 + 0.66 : 1.0;
        const volR = topThick * fadeScale * browEase * (0.80 + 0.30 * rand());
        const isHaloWisp = k % 7 === 0;
        const colIdx = isHaloWisp ? (5 + (k % 2)) : (k % 4 === 0 ? (2 + (k % 3)) : (k % 2));
        emitSpiralCoil(
          az0,
          el0,
          volR,
          (isTwa ? 0.0055 : isAfro ? 0.0092 : 0.0115) * (0.75 + 0.48 * rand()),
          isAfro ? 2.9 : isTwa ? 2.2 : 1.85,
          (isHaloWisp ? 0.013 : isTwa ? 0.015 : 0.0185) + rand() * 0.005,
          style.id === 'curls' ? 0.024 : 0.004,
          isHaloWisp,
          colIdx,
          k,
        );
      }
    }
    return { coreGuides, softGuides, palette };
  }

  // ── UNIVERSAL MODE C: Sculpted Updos / Buns / Afro Puff & Multi-Tier AAA Ponytail Groom ─────────────────
  if (groomMode === 'bun' || groomMode === 'ponytail') {
    const atKind = groomMode === 'bun' ? (style.bun?.at ?? 'crown') : (style.ponytail?.at ?? 'crown');
    const gatherAz = Math.PI;
    // (a sleek period tie sits right down at the nape, just above the collar: Sayo's Flow back view)
    const gatherEl = atKind === 'top'
      ? 1.18
      : atKind === 'crown'
        ? (groomMode === 'ponytail' ? (style.id === 'highPonyWaves' ? 0.68 : 0.58) : 0.56)
        : style.ponytail?.sleek ? -0.46 : -0.22;
    const gatherHit = onSkull(gatherAz, gatherEl, 0.008);
    const gCenter = gatherHit.p;
    const gDir = gatherHit.n;

    // 1. Dual-ring flat silky swept-up scalp foundation (ZERO forehead accordion scallops!)
    if (!paintedScalp) {
      const dEnd = norm3([Math.sin(gatherAz) * Math.cos(gatherEl), Math.sin(gatherEl), Math.cos(gatherAz) * Math.cos(gatherEl)]);
      const emitSweepRing = (count: number, elOffset: number, archAmt: number, baseW: number, rootAoVal: number) => {
        for (let k = 0; k < count; k++) {
          const frac = (k + 0.5) / count;
          const a0 = (frac * 2 - 1) * Math.PI;
          const absA = Math.abs(a0);
          const e0 = clamp(hairlineElAt(absA) + elOffset + (rand() - 0.5) * 0.012, -0.78, 1.32);
          const dStart = norm3([Math.sin(a0) * Math.cos(e0), Math.sin(e0), Math.cos(a0) * Math.cos(e0)]);
          const dMid = norm3([(dStart[0] + dEnd[0]) * 0.55, Math.max(0.20, (dStart[1] + dEnd[1]) * 0.65 + 0.22), (dStart[2] + dEnd[2]) * 0.55]);
          const points: V3[] = [], facing: V3[] = [];
          for (let i = 0; i <= 10; i++) {
            const t = i / 10;
            const s = t * t * (3 - 2 * t);
            const dir = norm3([
              (1 - s) * (1 - s) * dStart[0] + 2 * (1 - s) * s * dMid[0] + s * s * dEnd[0],
              (1 - s) * (1 - s) * dStart[1] + 2 * (1 - s) * s * dMid[1] + s * s * dEnd[1],
              (1 - s) * (1 - s) * dStart[2] + 2 * (1 - s) * s * dMid[2] + s * s * dEnd[2],
            ]);
            const lift = i === 0 ? 0.00025 : (0.0026 + Math.sin(t * Math.PI) * 0.0042 + t * 0.0028);
            const hit = onSkullDir(dir, lift);
            points.push(hit.p);
            facing.push(hit.n);
          }
          coreGuides.push({
            points,
            facing,
            width: baseW + rand() * 0.004,
            arch: archAmt,
            column: elOffset > 0.1 ? (k % 2) : (k % 3 === 0 ? (k % 2) : (2 + (k % 3))),
            toneJitter: 0.90 + rand() * 0.18,
            rootAo: rootAoVal,
            tipTaper: 0.36,
          });
        }
      };
      emitSweepRing(64, -0.012, 0.07, 0.026, 0.84);
      emitSweepRing(36, 0.34, 0.10, 0.024, 0.72);
      // Romantic feathered forehead/temple baby-hair & soft nape tendrils
      for (let k = 0; k < 28; k++) {
        const u = ((k + 0.5) / 28) * 2 - 1;
        const a0 = u * 1.16;
        const e0 = hairlineElAt(Math.abs(a0)) - 0.006;
        const points: V3[] = [], facing: V3[] = [];
        for (let i = 0; i <= 5; i++) {
          const t = i / 5;
          const hit = onSkull(a0 + Math.sign(a0 || 1) * 0.18 * t, e0 + 0.18 * t, i === 0 ? 0.00025 : 0.0010 + t * 0.0024);
          points.push(hit.p);
          facing.push(hit.n);
        }
        softGuides.push({ points, facing, width: 0.014 + rand() * 0.004, arch: 0.03, column: 7, toneJitter: 0.90 + rand() * 0.12, rootAo: 0.82, tipTaper: 0.24 });
      }
    }

    // Orthonormal frame around the gather axis `gDir`
    const refA: V3 = Math.abs(gDir[1]) < 0.85 ? [0, 1, 0] : [1, 0, 0];
    const b1 = norm3([gDir[1] * refA[2] - gDir[2] * refA[1], gDir[2] * refA[0] - gDir[0] * refA[2], gDir[0] * refA[1] - gDir[1] * refA[0]]);
    const b2 = norm3([gDir[1] * b1[2] - gDir[2] * b1[1], gDir[2] * b1[0] - gDir[0] * b1[2], gDir[0] * b1[1] - gDir[1] * b1[0]]);

    if (groomMode === 'bun') {
      const bunR = clamp(style.bun?.size ?? 0.050, 0.032, 0.072);
      const isPuff = style.id === 'afropuff';
      const isBraidedUpdo = style.id === 'braidedUpdo';
      const bunCenter: V3 = [gCenter[0] + gDir[0] * bunR * 0.48, gCenter[1] + gDir[1] * bunR * 0.48, gCenter[2] + gDir[2] * bunR * 0.48];
      if (isBraidedUpdo) {
        // Sculpted 3-strand braided rope halo coiled tightly around the base of the high braided bun!
        for (let strand = 0; strand < 3; strand++) {
          const pts: V3[] = [], fac: V3[] = [];
          const ph0 = (strand / 3) * Math.PI * 2;
          const haloSteps = 40;
          for (let i = 0; i <= haloSteps; i++) {
            const u = i / haloSteps;
            const th = u * Math.PI * 2;
            const plaitAng = u * Math.PI * 24 + ph0;
            const rad = bunR * 0.94 + Math.sin(plaitAng) * 0.0045;
            const ax = -bunR * 0.28 + Math.cos(plaitAng) * 0.0045;
            const radial: V3 = [b1[0] * Math.cos(th) + b2[0] * Math.sin(th), b1[1] * Math.cos(th) + b2[1] * Math.sin(th), b1[2] * Math.cos(th) + b2[2] * Math.sin(th)];
            pts.push([bunCenter[0] + radial[0] * rad + gDir[0] * ax, bunCenter[1] + radial[1] * rad + gDir[1] * ax, bunCenter[2] + radial[2] * rad + gDir[2] * ax]);
            fac.push(norm3([radial[0] * 0.85 + gDir[0] * 0.45, radial[1] * 0.85 + gDir[1] * 0.45, radial[2] * 0.85 + gDir[2] * 0.45]));
          }
          coreGuides.push({ points: pts, facing: fac, width: 0.015, arch: 0.34, column: strand % 2, toneJitter: 0.86 + strand * 0.07, rootAo: 0.50, tipTaper: 0.48 });
        }
      }
      const wraps = isPuff ? 56 : 48;
      for (let k = 0; k < wraps; k++) {
        const frac = (k + 0.5) / wraps;
        const points: V3[] = [], facing: V3[] = [];
        const segs = 12;
        if (isPuff) {
          // Volumetric curly afro-puff spiral locks radiating out from gather band
          const phi = Math.acos(1 - 1.55 * frac);
          const th0 = k * 2.39996;
          const dir: V3 = norm3([
            gDir[0] * Math.cos(phi) + (b1[0] * Math.cos(th0) + b2[0] * Math.sin(th0)) * Math.sin(phi),
            gDir[1] * Math.cos(phi) + (b1[1] * Math.cos(th0) + b2[1] * Math.sin(th0)) * Math.sin(phi),
            gDir[2] * Math.cos(phi) + (b1[2] * Math.cos(th0) + b2[2] * Math.sin(th0)) * Math.sin(phi),
          ]);
          for (let i = 0; i <= 8; i++) {
            const t = i / 8;
            const r = bunR * (0.20 + 0.92 * t);
            const curl = Math.sin(t * Math.PI * 3.0 + k) * 0.008;
            const p: V3 = [
              bunCenter[0] + dir[0] * r + b1[0] * curl,
              bunCenter[1] + dir[1] * r + b2[1] * curl,
              bunCenter[2] + dir[2] * r + gDir[2] * curl * 0.4,
            ];
            points.push(p);
            facing.push(dir);
          }
          (k % 5 === 0 ? softGuides : coreGuides).push({ points, facing, width: 0.022 + rand() * 0.008, arch: 0.30, column: k % 5 === 0 ? 5 : (2 + (k % 3)), toneJitter: 0.84 + rand() * 0.32, rootAo: 0.46, tipTaper: 0.30 });
        } else {
          // Solid multi-layer spirally-wrapped sculpted chignon / high bun (inner core + dense outer coil!)
          const isInner = k < 14;
          const fLayer = isInner ? ((k + 0.5) / 14) : ((k - 14 + 0.5) / (wraps - 14));
          const layerR = isInner ? (bunR * (0.24 + 0.36 * fLayer)) : (bunR * (0.58 + 0.42 * Math.sin(fLayer * Math.PI * 0.92)));
          const axialOff = (fLayer - 0.5) * bunR * (isInner ? 0.68 : 0.92);
          const thStart = k * 0.88;
          const thSpan = Math.PI * (1.45 + rand() * 0.50);
          for (let i = 0; i <= segs; i++) {
            const t = i / segs;
            const th = thStart + thSpan * t;
            const rad = layerR * (0.86 + 0.20 * Math.sin(t * Math.PI));
            const ax = axialOff + Math.sin(t * Math.PI) * bunR * 0.22;
            const radial: V3 = [b1[0] * Math.cos(th) + b2[0] * Math.sin(th), b1[1] * Math.cos(th) + b2[1] * Math.sin(th), b1[2] * Math.cos(th) + b2[2] * Math.sin(th)];
            points.push([
              bunCenter[0] + radial[0] * rad + gDir[0] * ax,
              bunCenter[1] + radial[1] * rad + gDir[1] * ax,
              bunCenter[2] + radial[2] * rad + gDir[2] * ax,
            ]);
            facing.push(norm3([radial[0] * 0.82 + gDir[0] * (ax >= 0 ? 0.52 : -0.35), radial[1] * 0.82 + gDir[1] * 0.52, radial[2] * 0.82 + gDir[2] * 0.52]));
          }
          (!isInner && k % 6 === 0 ? softGuides : coreGuides).push({ points, facing, width: (isInner ? 0.025 : 0.021) + rand() * 0.006, arch: 0.26, column: !isInner && k % 6 === 0 ? 5 : (isInner || k % 3 === 0 ? 0 : 2 + (k % 3)), toneJitter: 0.86 + rand() * 0.26, rootAo: 0.54, tipTaper: 0.26 });
        }
      }
      return { coreGuides, softGuides, palette, tieAt: { center: gCenter, dir: gDir, radius: isPuff ? 0.022 : 0.020 } };
    }

    // Multi-tier sculpted arched ponytail cascade (rigs automatically onto dual-blended spring chains!)
    const ponyLen = clamp(style.ponytail?.length ?? 0.30, 0.16, 0.54);
    const ponyLocks = 72;
    const waveA = 0.007 + clamp(prof.waveAmplitude, 0.14, 0.78) * 0.013;
    for (let k = 0; k < ponyLocks; k++) {
      const ringAngle = (k / ponyLocks) * Math.PI * 2 + (rand() - 0.5) * 0.16;
      const radialTier = 0.32 + 0.68 * ((k % 3) / 2);
      const isWisp = k % 6 === 0;
      const startOffR = 0.012 * radialTier;
      const p0: V3 = [
        gCenter[0] + (b1[0] * Math.cos(ringAngle) + b2[0] * Math.sin(ringAngle)) * startOffR,
        gCenter[1] + (b1[1] * Math.cos(ringAngle) + b2[1] * Math.sin(ringAngle)) * startOffR,
        gCenter[2] + (b1[2] * Math.cos(ringAngle) + b2[2] * Math.sin(ringAngle)) * startOffR,
      ];
      const lockLen = ponyLen * (0.82 + rand() * 0.28);
      const segs = 15;
      const points: V3[] = [], facing: V3[] = [];
      const phase = k * 1.13;
      const sleek = !!style.ponytail?.sleek;
      const outBias = atKind === 'crown' ? 0.078 : sleek ? 0.01 : 0.042;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        // Graceful gravity fountain arch out from the tie, then smooth wavy cascade
        // a sleek tail hangs straight down the back of the neck (it stood 3 cm off her back in profile: Flow side view)
        const archOut = outBias * Math.sin(Math.min(1, t * 1.35) * Math.PI * 0.65) + (sleek ? 0.004 : 0.026) * t;
        const spread = (sleek ? 0.006 + 0.009 * Math.sin(t * Math.PI * 0.6) : 0.016 + 0.046 * Math.sin(t * Math.PI * 0.78)) * radialTier;
        const dropY = -lockLen * Math.pow(t, 1.16) + (atKind === 'crown' ? 0.036 * Math.sin(t * Math.PI * 0.68) : 0);
        const wLat = Math.sin(t * Math.PI * 4.2 + phase) * waveA * t;
        const rx = Math.cos(ringAngle) * spread + Math.sin(ringAngle) * wLat;
        const rz = Math.sin(ringAngle) * spread - Math.cos(ringAngle) * wLat;
        const px = p0[0] + rx;
        const py = p0[1] + dropY;
        const pz = p0[2] - archOut + rz * 0.65;
        points.push([px, py, pz]);
        facing.push(norm3([Math.cos(ringAngle) * 0.75, 0.15 * (1 - t), -0.65 + Math.sin(ringAngle) * 0.45]));
      }
      (isWisp ? softGuides : coreGuides).push({
        points,
        facing,
        width: (isWisp ? 0.015 : 0.022) + rand() * 0.006,
        arch: 0.26,
        column: isWisp ? (5 + (k % 2)) : (radialTier < 0.6 ? (k % 2) : (2 + (k % 3))),
        toneJitter: 0.88 + rand() * 0.26,
        rootAo: 0.50,
        tipTaper: isWisp ? 0.16 : 0.24,
        bankTwist: (k % 2 === 0 ? 1 : -1) * 0.18,
      });
    }
    // a sleek period tail is tied a hand's width below the gather, the band wrapped round the hanging tail (Sayo's Flow back
    // view: the motoyui sits at the nape over the collar); around the scalp normal it read as a hoop on the back of the head
    if (style.ponytail?.sleek) return { coreGuides, softGuides, palette, tieAt: { center: [gCenter[0], gCenter[1] - 0.042, gCenter[2] - 0.006] as V3, dir: [0, -1, 0] as V3, radius: 0.014 } };
    return { coreGuides, softGuides, palette, tieAt: { center: gCenter, dir: gDir, radius: 0.018 } };
  }

  // ── UNIVERSAL MODE D: Hanging / Parted / Half-Up Layered Wave Groom ─────────────────────────────────────
  // Realistic crown thickness profile in metres from [forehead, crownApex, upperOcciput, nape]
  const rawCrownMm = prof.crownProfileMm ?? [
    clamp(prof.crownLiftM * 380, 4, 11),
    clamp(prof.crownLiftM * 1000, 7, 20),
    clamp(prof.backVolumeM * 820, 8, 22),
    clamp(prof.backVolumeM * 560, 6, 16),
  ];
  const crownM: [number, number, number, number] = [
    clamp(rawCrownMm[0] * 0.52, 2.0, 5.2) * 0.001,
    clamp(rawCrownMm[1], 6.0, 18) * 0.001,
    clamp(rawCrownMm[2], 7.0, 20) * 0.001,
    clamp(rawCrownMm[3], 5.0, 16) * 0.001,
  ];
  const crownLoftAt = (t: number): number => {
    // Root `t = 0` sits FLUSH on the skull (`+0.25 mm`) so the atlas's own soft feathered root alpha (`v = 0..0.14`)
    // blends invisibly onto the forehead skin instead of being buried under skin and popping out as a solid ribbed band!
    const u = clamp(t, 0, 1);
    const bodyLift = u < 0.42
      ? crownM[0] + (crownM[1] - crownM[0]) * smoothstep(0.06, 0.42, u)
      : u < 0.74
        ? crownM[1] + (crownM[2] - crownM[1]) * smoothstep(0.42, 0.74, u)
        : crownM[2] + (crownM[3] - crownM[2]) * smoothstep(0.74, 1.0, u);
    const emerge = smoothstep(0.0, 0.32, u);
    return 0.00025 * (1 - emerge) + bodyLift * emerge;
  };

  const earExposed = prof.earExposed ?? prof.halfUpGather;
  const bodyH = Math.max(1.45, H.crown + 0.02);
  const leftDropM = clamp((prof.leftLengthRatio - 0.08) * bodyH, 0.06, 0.54);
  const rightDropM = clamp((prof.rightLengthRatio - 0.08) * bodyH, 0.06, 0.54);
  const backDropM = clamp((prof.backLengthRatio - 0.08) * bodyH, 0.09, 0.58);
  const partAz = clamp(prof.partPosition * 0.52, -0.52, 0.52);
  // Lush dimensional salon S-wave / curly-bob / wolf-cut parameters
  const isCurlyHanging = style.id === 'curlyBob' || style.id === 'longCurly';
  const isWolfCut = style.id === 'wolfcut';
  const waveAmpM = (isCurlyHanging ? 0.0088 : 0.0062) + clamp(prof.waveAmplitude, 0.05, 0.95) * (isCurlyHanging ? 0.0125 : 0.0098);
  const waveFreq = isCurlyHanging
    ? clamp(prof.waveFrequency * 1.25, 2.8, 4.6)
    : clamp(prof.waveFrequency * 0.78, 1.35, 2.55);
  const shoulderFlare = clamp(prof.shoulderWidthRatio ?? (isWolfCut ? 1.22 : 1.05), 0.85, 1.38);

  /**
   * Append a tangent-continuous C2 gravity-draped wave lock:
   *   • Matches exact entry tangent `(dStart)` of the skull sweep so ZERO angle kink occurs at the transition!
   *   • Uses smooth softplus neck/shoulder clearance (never hard-clips radially into a sawtooth corner!).
   *   • Gentle, organic salon S-waves that drape softly around the nape & shoulders without jutting sideways.
   */
  const appendWaveHang = (
    points: V3[],
    facing: V3[],
    aHang: number,
    dropM: number,
    outPadM: number,
    phase: number,
    ampScale = 1.0,
    lowerNeckForwardPeek = 0,
  ) => {
    const nPrev = points.length;
    const start = points[nPrev - 1];
    // Preserve incoming skull tangent over the first ~25% of drop so the lock curves smoothly down by gravity!
    const prev = nPrev >= 2 ? points[nPrev - 2] : [start[0], start[1] + 0.015, start[2]];
    const inDir = norm3([start[0] - prev[0], start[1] - prev[1], start[2] - prev[2]]);
    const outX = Math.sin(aHang), outZ = Math.cos(aHang);
    const latX = -outZ, latZ = outX;
    const steps = Math.max(18, Math.min(28, Math.round(dropM / 0.010)));
    const shoulderY = H.chinY - 0.072;

    // Smooth entry curvature: blends gracefully from skull surface tangent into gravity drape
    const cur: V3 = [start[0], start[1], start[2]];
    const segLen = dropM / steps;

    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      // Blend from incoming tangent `(t=0)` cleanly into downward gravity + subtle back-shoulder flow
      const gravBlend = smoothstep(0.0, 0.36, t);
      const shoulderCurve = Math.exp(-Math.pow((cur[1] - shoulderY) / 0.075, 2)) * 0.14 * shoulderFlare;
      // Very gentle gradual collarbone curve on outer side locks ONLY (no sudden forward step!)
      const gentleForward = lowerNeckForwardPeek * smoothstep(0.28, 0.92, t) * 0.12;
      const goalDir = norm3([
        outX * (0.04 + shoulderCurve + outPadM * 2.2 * (1 - t)) + Math.sign(outX || 1) * Math.abs(gentleForward) * 0.5,
        -1.0,
        outZ * (0.06 + shoulderCurve + outPadM * 2.8 * (1 - t)) + gentleForward,
      ]);
      const stepDir = norm3([
        inDir[0] * (1 - gravBlend) + goalDir[0] * gravBlend,
        inDir[1] * (1 - gravBlend) + goalDir[1] * gravBlend,
        inDir[2] * (1 - gravBlend) + goalDir[2] * gravBlend,
      ]);
      cur[0] += stepDir[0] * segLen;
      cur[1] += stepDir[1] * segLen;
      cur[2] += stepDir[2] * segLen;

      // Soft, dimensional 3D salon S-wave offset (both lateral AND radial depth so 90° profile shows flowing waves!)
      const env = smoothstep(0.08, 0.45, t) * (1 - 0.18 * smoothstep(0.86, 1.0, t));
      const waveAng = t * Math.PI * 2 * waveFreq + phase;
      const waveLat = Math.sin(waveAng) * waveAmpM * ampScale * env;
      // Graceful front-to-back S-wave fullness (`52%` of lateral + gentle outward mid-back swell & soft inward tip curl!)
      const backBodySwell = Math.sin(t * Math.PI * 0.92) * 0.0085 * ampScale;
      const tipCurl = -Math.pow(smoothstep(0.68, 1.0, t), 1.6) * 0.0065 * ampScale;
      const waveRad = (Math.cos(waveAng) - Math.cos(phase)) * waveAmpM * 0.52 * ampScale * env + backBodySwell + tipCurl;

      let px = cur[0] + outX * waveRad + latX * waveLat;
      const py = cur[1];
      let pz = cur[2] + outZ * waveRad + latZ * waveLat;

      // Smooth C2 anatomical neck-to-shoulder-collar ellipse cushion so hair drapes OVER shoulders & jackets!
      [px, pz] = pushOutsideBodyCollar(px, py, pz);

      const fn = norm3([
        px - H.centre.x + latX * Math.cos(waveAng) * 0.010,
        (py - H.centre.y) * 0.12 + Math.sin(waveAng) * 0.006,
        pz - H.centre.z + latZ * Math.cos(waveAng) * 0.010,
      ]);
      points.push([px, py, pz]);
      facing.push(fn);
    }
  };

  // ── LAYER 1: Unified Organic Curved Crown & Temple Cap (Conformed to Measured body.glb Scalp Hairline!) ──
  if (!paintedScalp && prof.halfUpGather) {
    // 1A. Unified swept-back crown & upper-temple locks tucked 4 mm behind the feathered alpha-blended fringe
    //     with flat tangential root emergence (ZERO accordion scallops, ZERO Elvis pompadour bump!)
    const sweepCount = 64;
    const gatherEl = 0.04 + (prof.gatherHeightRatio ?? 0.58) * 0.14;
    const uPart = clamp(prof.partPosition * 1.6, -0.35, 0.35);
    for (let k = 0; k < sweepCount; k++) {
      const frac = (k + 0.5) / sweepCount; // 0..1 left temple -> forehead center -> right temple
      const u = frac * 2 - 1;              // -1..+1
      const absU = Math.abs(u);
      const sideSign = u >= uPart ? 1 : -1;

      const a0 = u * 1.14 + (rand() - 0.5) * 0.022;
      // Plant core hairline FLUSH on `hairlineElAt` with natural organic stagger so soft feathered atlas roots blend cleanly into forehead skin!
      const e0 = hairlineElAt(Math.abs(a0)) + (rand() - 0.5) * 0.022;
      const dStart: V3 = [Math.sin(a0) * Math.cos(e0), Math.sin(e0), Math.cos(a0) * Math.cos(e0)];

      // Soft natural salon sweep up & back over crown and upper temple
      const sweepShift = sideSign * (0.14 + 0.10 * (1 - absU));
      const dMid = norm3([
        Math.sin(a0 + sweepShift * 0.35) * (0.42 + 0.50 * absU),
        Math.max(0.02, 0.90 - 0.92 * Math.pow(absU, 1.80)),
        0.14 - 0.36 * absU,
      ]);

      // Converge smoothly into the rear half-up tuck behind upper occiput (`|aEnd| in [2.32, π]`)
      const aEnd = sideSign * (Math.PI - 0.06 - absU * 0.68 - rand() * 0.08);
      const eEnd = gatherEl - absU * 0.28 + (rand() - 0.5) * 0.05;
      const dEnd: V3 = [Math.sin(aEnd) * Math.cos(eEnd), Math.sin(eEnd), Math.cos(aEnd) * Math.cos(eEnd)];

      const points: V3[] = [], facing: V3[] = [];
      const segs = 14;
      const cardOffset = (k % 3 === 0 ? 0.0012 : k % 3 === 1 ? 0.0004 : -0.0004);
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const s = t * t * (3 - 2 * t);
        const dir = norm3([
          (1 - s) * (1 - s) * dStart[0] + 2 * (1 - s) * s * dMid[0] + s * s * dEnd[0],
          (1 - s) * (1 - s) * dStart[1] + 2 * (1 - s) * s * dMid[1] + s * s * dEnd[1],
          (1 - s) * (1 - s) * dStart[2] + 2 * (1 - s) * s * dMid[2] + s * s * dEnd[2],
        ]);
        const templeTight = 1 - 0.45 * smoothstep(0.28, 1.0, absU);
        const lift = i === 0 ? 0.00025 : crownLoftAt(t) * templeTight + cardOffset * smoothstep(0.24, 0.62, t);
        const hit = onSkullDir(dir, lift);
        points.push(hit.p);
        facing.push(hit.n);
      }

      // Crown locks cascade seamlessly from the rear tuck into lush staggered back S-waves!
      if (absU < 0.72) {
        const drop = backDropM * (0.70 + 0.28 * (1 - absU)) * (0.84 + rand() * 0.24);
        appendWaveHang(points, facing, aEnd, drop, 0.006, k * 0.83, 1.02, 0);
      }

      coreGuides.push({
        points,
        facing,
        width: (absU < 0.48 ? 0.026 : 0.022) + rand() * 0.005,
        arch: 0.16,
        column: 2 + (k % 3),
        toneJitter: 0.90 + rand() * 0.20,
        rootAo: 0.86,
        tipTaper: absU < 0.72 ? 0.20 : 0.16,
        bankTwist: absU < 0.72 ? (sideSign * 0.14) : 0,
      });
    }

    // 1B. Full Supra-Auricular Temple & Sideburn Curtain (32 per side):
    //     Anchored along the sideburn/temple hairline (`el = -0.46..+0.02`), arching cleanly ABOVE the ear helix
    //     (`el = -0.32..+0.14`, ear top is `-0.470`) and sweeping all the way BEHIND the ear (`|aBack| >= 2.02 rad`)
    //     so the entire ear & broadcast earpiece stay 100% exposed (`0 ear pts`) with ZERO temple buzzcut gap!
    for (const sideSign of [-1, 1] as const) {
      const tuckCount = 32;
      for (let k = 0; k < tuckCount; k++) {
        const f = k / (tuckCount - 1); // 0 = pre-ear temple right ahead of upper helix, 1 = seamlessly merges into Layer 1A
        const a0 = sideSign * (1.26 - f * 0.34 + (rand() - 0.5) * 0.020);
        const e0 = -0.52 + f * 0.56 + (rand() - 0.5) * 0.014;
        // Sweep gracefully JUST ABOVE the ear pinna top (`-0.34` at `f=0`, rising smoothly to `+0.14` at `f=1`)
        const aOverEar = sideSign * (1.58 + (1 - f) * 0.10 + (rand() - 0.5) * 0.020);
        const eOverEar = -0.34 + f * 0.48;
        // Clear completely behind the ear (`aBack >= 2.02 rad = 116°`) before turning down or tucking into rear gather!
        const flowsDown = f < 0.36;
        const aBack = sideSign * (flowsDown ? (2.06 + f * 0.52) : (2.38 + (1 - f) * 0.50)) + (rand() - 0.5) * 0.04;
        const eBack = flowsDown ? (-0.64 + f * 0.38) : (gatherEl - 0.24 + f * 0.30);

        const points: V3[] = [], facing: V3[] = [];
        const segs = 13;
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          const s = t * t * (3 - 2 * t);
          const a = (1 - s) * (1 - s) * a0 + 2 * (1 - s) * s * aOverEar + s * s * aBack;
          const e = (1 - s) * (1 - s) * e0 + 2 * (1 - s) * s * eOverEar + s * s * eBack;
          const lift = i === 0 ? -0.0014 : (0.0020 + smoothstep(0.08, 0.45, t) * (0.0034 + 0.0022 * f));
          const hit = onSkull(a, e, lift);
          points.push(hit.p);
          facing.push(hit.n);
        }
        if (flowsDown) {
          const drop = (sideSign > 0 ? leftDropM : rightDropM) * (0.68 + 0.24 * rand());
          appendWaveHang(points, facing, aBack, drop, 0.005, k * 1.13 + sideSign, 0.96, 0.18);
        }
        coreGuides.push({
          points,
          facing,
          width: (0.017 + f * 0.005) + rand() * 0.003,
          arch: 0.16,
          column: 2 + (k % 3),
          toneJitter: 0.86 + rand() * 0.24,
          rootAo: 0.78,
          tipTaper: flowsDown ? 0.20 : 0.16,
          bankTwist: flowsDown ? (sideSign * 0.12) : 0,
        });
      }
      // 18 delicate alpha-blended baby-hair wisps softening the temple, sideburn & supra-auricular curve
      for (let w = 0; w < 18; w++) {
        const wf = w / 17;
        const a0 = sideSign * (1.28 - wf * 0.40);
        const e0 = -0.50 + wf * 0.64;
        const a1 = sideSign * (1.66 - wf * 0.12);
        const e1 = -0.28 + wf * 0.54;
        const points: V3[] = [], facing: V3[] = [];
        for (let i = 0; i <= 6; i++) {
          const t = i / 6;
          const hit = onSkull(a0 + (a1 - a0) * t, e0 + (e1 - e0) * t, i === 0 ? -0.0010 : 0.0006 + t * 0.0016);
          points.push(hit.p);
          facing.push(hit.n);
        }
        softGuides.push({
          points,
          facing,
          width: 0.012 + rand() * 0.004,
          arch: 0.04,
          column: 7,
          toneJitter: 0.88 + rand() * 0.16,
          rootAo: 0.76,
          tipTaper: 0.18,
        });
      }
    }

    // 1D. Sheer Alpha-Blended Forehead & Temple Baby-Hair Wisps (28 fine `column: 7` wisps):
    //     Overlaps right over Layer 1A's flush feathered root (never forming an isolated front headband!).
    for (let k = 0; k < 28; k++) {
      const u = ((k + 0.5) / 28) * 2 - 1;
      const absU = Math.abs(u);
      const sideSign = u >= uPart ? 1 : -1;
      const a0 = u * 1.14 + (rand() - 0.5) * 0.036;
      const e0 = hairlineElAt(Math.abs(a0)) - 0.004 + rand() * 0.016;
      const sweepBack = 0.30 + rand() * 0.14;
      const points: V3[] = [], facing: V3[] = [];
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        const a = a0 + sideSign * (0.14 + 0.18 * absU) * t;
        const e = e0 + sweepBack * t * (1 - 0.30 * absU);
        const lift = 0.0006 + smoothstep(0.0, 0.85, t) * (0.0022 + crownM[0] * 0.48);
        const hit = onSkull(a, e, lift);
        points.push(hit.p);
        facing.push(hit.n);
      }
      softGuides.push({
        points,
        facing,
        width: 0.015 + rand() * 0.004,
        arch: 0.01,
        column: 7,
        toneJitter: 0.90 + rand() * 0.14,
        rootAo: 0.90,
        tipTaper: 0.18,
      });
    }

    // 1C. Low-Profile Seamless Rear Half-Up Tuck (8 flat overlapping locks — matches Rhea's subtle back clip,
    //     never sticking out like a bulky bun lump in 90° profile!)
    for (let k = 0; k < 8; k++) {
      const fromSide = k % 2 === 0 ? 1 : -1;
      const tier = Math.floor(k / 2) / 3;
      const eBand = gatherEl - 0.06 + tier * 0.10;
      const aStart = fromSide * (2.28 + rand() * 0.14);
      const aEnd = fromSide * (Math.PI + 0.12 + rand() * 0.14);
      const points: V3[] = [], facing: V3[] = [];
      for (let i = 0; i <= 7; i++) {
        const t = i / 7;
        const a = aStart + (aEnd - aStart) * t;
        const e = eBand + Math.sin(t * Math.PI) * 0.025 - t * 0.02;
        const lift = i === 0 ? -0.0010 : (crownM[2] * 0.52 + Math.sin(t * Math.PI) * 0.0024);
        const hit = onSkull(a, e, lift);
        points.push(hit.p);
        facing.push(hit.n);
      }
      coreGuides.push({
        points,
        facing,
        width: 0.017 + rand() * 0.004,
        arch: 0.16,
        column: 2 + (k % 3),
        toneJitter: 0.90 + rand() * 0.18,
        rootAo: 0.72,
        tipTaper: 0.20,
      });
    }

    // 1E. Post-Ear Mastoid & Lower-Nape Fullness Bridge (28 locks):
    //     Starts cleanly BEHIND the ear helix (`az = 1.96..π`, `112°..180°` -> front card edge sits 4 mm behind ear
    //     with ZERO ear occlusion!) and tucks roots strictly underneath Layer 1A/1B down to the lower nape (`el = -1.04`)!
    const napeCount = 28;
    for (let k = 0; k < napeCount; k++) {
      const frac = (k + 0.5) / napeCount;
      const sideSign = k % 2 === 0 ? 1 : -1;
      const a0 = sideSign * (1.96 + (Math.PI - 1.96) * Math.pow(frac, 0.88) + (rand() - 0.5) * 0.05);
      const e0 = -0.34 + 0.18 * rand();
      const eHang = -0.82 - 0.22 * smoothstep(0.0, 0.55, frac);
      const aHang = a0 + (sideSign * Math.PI - a0) * 0.05;
      const points: V3[] = [], facing: V3[] = [];
      for (let i = 0; i <= 9; i++) {
        const t = i / 9;
        // Tuck roots deep underneath Layer 1A/1B over `t = 0..0.38` so ZERO horizontal root seam pokes out!
        const lift = i === 0 ? -0.0020 : (-0.0004 + 0.0056 * smoothstep(0.22, 0.90, t));
        const hit = onSkull(a0 + (aHang - a0) * t, e0 + (eHang - e0) * t, lift);
        points.push(hit.p);
        facing.push(hit.n);
      }
      const isPostEar = frac < 0.36;
      const baseDrop = isPostEar ? (sideSign > 0 ? leftDropM : rightDropM) : backDropM;
      const layerDrop = baseDrop * (0.66 + 0.34 * (k % 3) / 2) * (0.88 + rand() * 0.18);
      appendWaveHang(points, facing, aHang, layerDrop, 0.004, k * 1.31, 0.94, isPostEar ? 0.22 : 0);
      coreGuides.push({
        points,
        facing,
        width: 0.022 + rand() * 0.006,
        arch: 0.20,
        column: k % 2 === 0 ? (k % 2) : (2 + (k % 3)),
        toneJitter: 0.84 + rand() * 0.22,
        rootAo: 0.52,
        tipTaper: 0.20,
        bankTwist: sideSign * 0.10,
      });
    }
  } else if (!paintedScalp) {
    // Parted / Loose Styles (`bob`, `lob`, `longWavy`, `longStraight`, `mediumWavy`, `shag`, `longCurly`, `wolfcut`, `curtainBangs`, `curlyBob`, `sideSweep`)
    const crownCount = 72;
    for (let k = 0; k < crownCount; k++) {
      const frac = (k + 0.5) / crownCount;
      const sideSign = k % 2 === 0 ? 1 : -1;
      const alongPart = frac;
      // Overlap slightly across the part ridge & start flush at the true forehead hairline (+0.26 -> +1.44)
      const aRoot = partAz + sideSign * (-0.046 + 0.018 * alongPart) + (rand() - 0.5) * 0.016;
      const eRoot = 0.26 + alongPart * 1.18;
      const aMid = sideSign * ((earExposed ? 0.92 : 0.54) + alongPart * 1.45 + (rand() - 0.5) * 0.10);
      const aEnd = sideSign * ((earExposed ? 2.02 : 0.96) + alongPart * (earExposed ? 1.05 : 1.75) + (rand() - 0.5) * 0.14);
      const eEnd = -0.26 - alongPart * 0.22;

      const points: V3[] = [], facing: V3[] = [];
      const segs = 10;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const s = t * t * (3 - 2 * t);
        const aCur = (1 - s) * (1 - s) * aRoot + 2 * (1 - s) * s * aMid + s * s * aEnd;
        const eCur = clamp(eRoot + (eEnd - eRoot) * s + Math.sin(t * Math.PI) * 0.10 * (1 - alongPart * 0.5), -0.56, Math.PI * 0.48);
        const lift = i === 0 ? 0.0024 : crownLoftAt(t) * (0.86 + 0.20 * (1 - alongPart * 0.4));
        const hit = onSkull(aCur, eCur, lift);
        points.push(hit.p);
        facing.push(hit.n);
      }

      const drop = (sideSign > 0 ? leftDropM : rightDropM) * (0.72 + 0.28 * alongPart) * (0.86 + rand() * 0.24);
      appendWaveHang(points, facing, aEnd, drop, 0.007, k * 0.77, 1.0, 0);

      coreGuides.push({
        points,
        facing,
        width: 0.026 + rand() * 0.008,
        arch: 0.22,
        column: alongPart < 0.25 ? (2 + (k % 2)) : (k % 3 === 0 ? 1 : 2 + (k % 3)),
        toneJitter: 0.88 + rand() * 0.24,
        rootAo: 0.64,
        tipTaper: 0.26,
        bankTwist: sideSign * 0.14,
      });
    }
    // Dense Part-Line Root Seam Closer: tightly overlapping root-crossing locks right along `partAz`
    // eliminating the bright center-part scalp wedge in tight close-ups while keeping a natural 1–2mm scalp part!
    for (let k = 0; k < 28; k++) {
      const frac = (k + 0.5) / 28;
      const sideSign = k % 2 === 0 ? 1 : -1;
      const aStart = partAz - sideSign * (0.026 + rand() * 0.014);
      const eStart = 0.27 + frac * 1.14;
      const aEnd = partAz + sideSign * (0.28 + frac * 0.42 + rand() * 0.08);
      const eEnd = clamp(eStart - 0.14 - frac * 0.12, -0.18, Math.PI * 0.47);
      const points: V3[] = [], facing: V3[] = [];
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        const s = t * t * (3 - 2 * t);
        const lift = i === 0 ? -0.0014 : (0.0008 + Math.sin(t * Math.PI) * 0.0036 + t * 0.0022);
        const hit = onSkull(aStart + (aEnd - aStart) * s, eStart + (eEnd - eStart) * s, lift);
        points.push(hit.p);
        facing.push(hit.n);
      }
      coreGuides.push({
        points,
        facing,
        width: 0.022 + rand() * 0.006,
        arch: 0.10,
        column: k % 2, // Tier 1 dense root fill bridging the parting line
        toneJitter: 0.82 + rand() * 0.14,
        rootAo: 0.48,
        tipTaper: 0.22,
      });
    }
    // Feathered forehead & part transition wisps so parted crown never shows a hard front scalp seam
    for (let k = 0; k < 18; k++) {
      const u = ((k + 0.5) / 18) * 2 - 1;
      const a0 = partAz + u * 1.02;
      const e0 = hairlineElAt(Math.abs(a0));
      const sideSign = a0 >= partAz ? 1 : -1;
      const points: V3[] = [], facing: V3[] = [];
      for (let i = 0; i <= 5; i++) {
        const t = i / 5;
        const hit = onSkull(a0 + sideSign * 0.16 * t, e0 + 0.18 * t, i === 0 ? 0.00025 : 0.0012 + t * 0.0028);
        points.push(hit.p);
        facing.push(hit.n);
      }
      softGuides.push({ points, facing, width: 0.014 + rand() * 0.004, arch: 0.04, column: 7, toneJitter: 0.90 + rand() * 0.14, rootAo: 0.76, tipTaper: 0.20 });
    }
  } else {
    // Photo-painted scalp: clean behind-ear occipital sweeps matching the photo hairline
    const templeCount = 28;
    for (let k = 0; k < templeCount; k++) {
      const sideSign = k % 2 === 0 ? 1 : -1;
      const frac = Math.floor(k / 2) / Math.max(1, Math.floor(templeCount / 2) - 1);
      const a0 = sideSign * (1.15 + frac * 0.65 + (rand() - 0.5) * 0.06);
      const eStart = 0.24 + (1 - frac) * 0.46;
      const aEnd = sideSign * (Math.PI - 0.20 - rand() * 0.42);
      const eEnd = -0.22 - rand() * 0.20;
      const points: V3[] = [], facing: V3[] = [];
      for (let i = 0; i <= 7; i++) {
        const t = i / 7;
        const s = t * t * (3 - 2 * t);
        const lift = i === 0 ? -0.0018 : (0.003 + Math.sin(t * Math.PI) * 0.005 + t * 0.003);
        const hit = onSkull(a0 + (aEnd - a0) * s, eStart + (eEnd - eStart) * (t * t * 0.65 + t * 0.35), lift);
        points.push(hit.p);
        facing.push(hit.n);
      }
      appendWaveHang(points, facing, aEnd, backDropM * (0.72 + rand() * 0.28), 0.007, k * 0.9, 0.95, 0);
      coreGuides.push({
        points,
        facing,
        width: 0.024 + rand() * 0.008,
        arch: 0.22,
        column: 2 + (k % 3),
        toneJitter: 0.90 + rand() * 0.20,
        rootAo: 0.58,
        tipTaper: 0.28,
      });
    }
  }

  // ── LAYER 2A: Deep Inner Back & Post-Ear Volume Cascade (Starts at 1.98 rad = 113° -> ZERO Ear Occlusion!) ──
  // Ear pinna ends at 1.733 rad (99.3°); accounting for ±0.13 rad card half-width, `minBackA = 1.98 rad` places
  // the front edge cleanly 5 mm BEHIND the ear helix while sealing the entire nape!
  const innerCount = 38;
  const minBackA = earExposed ? 1.98 : 0.88;
  for (let k = 0; k < innerCount; k++) {
    const frac = (k + 0.5) / innerCount;
    const sideSign = k % 2 === 0 ? 1 : -1;
    const a0 = sideSign * (minBackA + (Math.PI - minBackA) * Math.pow(frac, 0.90) + (rand() - 0.5) * 0.06);
    const e0 = -0.18 + 0.32 * rand(); // tucked smoothly under the rear half-up tuck
    const eHang = -0.68 - 0.26 * frac;
    const aHang = a0 + (sideSign * Math.PI - a0) * 0.05;

    const points: V3[] = [], facing: V3[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      // Stay deeply tucked under Layer 1A/1B over upper third (`t < 0.35`) so ZERO root seam line shows!
      const lift = i === 0 ? -0.0020 : (-0.0005 + crownM[3] * 0.62 * smoothstep(0.24, 0.88, t));
      const hit = onSkull(a0 + (aHang - a0) * t, e0 + (eHang - e0) * t, lift);
      points.push(hit.p);
      facing.push(hit.n);
    }
    const isOuterSide = frac < 0.30;
    const targetDrop = isOuterSide ? (sideSign > 0 ? leftDropM : rightDropM) : backDropM;
    const layerMul = 0.72 + 0.30 * ((k % 3) / 2);
    const neckPeek = earExposed && isOuterSide ? (0.28 - frac * 0.85) : 0;
    appendWaveHang(points, facing, aHang, targetDrop * layerMul * (0.88 + rand() * 0.16), 0.005, k * 1.17, 0.95, neckPeek);

    coreGuides.push({
      points,
      facing,
      width: 0.024 + rand() * 0.006,
      arch: 0.22,
      column: k % 2, // Tier 1 dense core clumps
      toneJitter: 0.84 + rand() * 0.18,
      rootAo: 0.48,
      tipTaper: 0.20,
      bankTwist: sideSign * 0.10,
    });
  }

  // ── LAYER 2B: Signature Outer Sculpted S-Wave Locks (Staggered Salon-Layered Waves — ZERO Spiky Curtain!) ──
  const outerWaveCount = 48;
  for (let k = 0; k < outerWaveCount; k++) {
    const frac = (k + 0.5) / outerWaveCount;
    const sideSign = k % 2 === 0 ? 1 : -1;
    const a0 = sideSign * (minBackA + (Math.PI - minBackA) * frac + (rand() - 0.5) * 0.06);
    const e0 = -0.14 + 0.34 * rand();
    const eHang = -0.60 - 0.26 * frac;
    const aHang = a0 + (sideSign * Math.PI - a0) * 0.04;

    const points: V3[] = [], facing: V3[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      // Tuck upper root smoothly underneath Layer 1A/1B so the side of the crown flows seamlessly into waves!
      const lift = i === 0 ? -0.0020 : (-0.0002 + crownM[2] * 0.65 * smoothstep(0.24, 0.85, t) + 0.0014 * Math.sin(t * Math.PI));
      const hit = onSkull(a0 + (aHang - a0) * t, e0 + (eHang - e0) * t, lift);
      points.push(hit.p);
      facing.push(hit.n);
    }
    const isOuterSide = frac < 0.36;
    const targetDrop = isOuterSide ? (sideSign > 0 ? leftDropM : rightDropM) : backDropM;
    const layerMul = 0.68 + 0.34 * ((k % 3) / 2);
    const neckPeek = earExposed && isOuterSide ? (0.32 - frac * 0.90) : 0;
    appendWaveHang(points, facing, aHang, targetDrop * layerMul * (0.86 + rand() * 0.20), 0.007, k * 1.43, 1.15, neckPeek);

    coreGuides.push({
      points,
      facing,
      width: 0.020 + rand() * 0.007,
      arch: 0.22,
      column: 2 + (k % 3), // Tier 2 sculpted wavy locks
      toneJitter: 0.88 + rand() * 0.28,
      rootAo: 0.62,
      tipTaper: 0.19,
      bankTwist: sideSign * (0.14 + rand() * 0.12),
    });
  }

  // ── LAYER 2B-FLY: Organic Translucent Silhouette Flyaways (22 airy outer strands breaking up uniform edges) ──
  for (let k = 0; k < 22; k++) {
    const frac = (k + 0.5) / 22;
    const sideSign = k % 2 === 0 ? 1 : -1;
    const a0 = sideSign * (minBackA + 0.04 + (Math.PI - minBackA - 0.04) * frac + (rand() - 0.5) * 0.10);
    const e0 = 0.04 + 0.42 * rand();
    const eHang = -0.38 - 0.16 * rand();
    const aHang = a0 + (sideSign * Math.PI - a0) * 0.04;
    const points: V3[] = [], facing: V3[] = [];
    for (let i = 0; i <= 7; i++) {
      const t = i / 7;
      const lift = i === 0 ? -0.0010 : (0.0055 + crownM[2] * 0.68 * smoothstep(0.1, 0.8, t) + 0.0030 * Math.sin(t * Math.PI));
      const hit = onSkull(a0 + (aHang - a0) * t, e0 + (eHang - e0) * t, lift);
      points.push(hit.p);
      facing.push(hit.n);
    }
    const targetDrop = (frac < 0.35 ? (sideSign > 0 ? leftDropM : rightDropM) : backDropM) * (0.75 + rand() * 0.30);
    appendWaveHang(points, facing, aHang, targetDrop, 0.011 + rand() * 0.004, k * 2.13, 1.35, 0);
    softGuides.push({
      points,
      facing,
      width: 0.010 + rand() * 0.004,
      arch: 0.16,
      column: 5 + (k % 2), // Tier 3 airy flyaway columns
      toneJitter: 0.92 + rand() * 0.24,
      rootAo: 0.68,
      tipTaper: 0.08,
      bankTwist: sideSign * (0.20 + rand() * 0.18),
    });
  }

  // ── LAYER 2C: Optional Sheet-Matched Bangs / Curtain Bangs / Asymmetric Side-Swept Fringe ──
  if (prof.bangsCoverage >= 0.25 && !paintedScalp) {
    const isCurtain = style.fringe === 'curtain' || (prof.bangsCoverage >= 0.30 && prof.bangsCoverage < 0.65 && style.fringe !== 'sideSweep');
    const isSideSweep = style.fringe === 'sideSweep';
    const bangCount = Math.round(14 + prof.bangsCoverage * 14);
    for (let k = 0; k < bangCount; k++) {
      const u = (k + 0.5) / bangCount;
      const a0 = isSideSweep
        ? (partAz + (u * 0.95) * (partAz < 0 ? 1 : -1))
        : ((u * 2 - 1) * 0.72 + (rand() - 0.5) * 0.04);
      const sweepDir = isSideSweep ? (partAz < 0 ? 1 : -1) : (a0 >= partAz ? 1 : -1);
      const curtainSweep = isSideSweep
        ? sweepDir * (0.48 + 0.22 * (1 - u))
        : isCurtain
          ? sweepDir * (0.34 + 0.18 * Math.abs(a0 - partAz))
          : sweepDir * 0.05;
      const eStart = 0.62 + (rand() - 0.5) * 0.04;
      const eEnd = isCurtain
        ? (0.04 - 0.22 * Math.abs(u * 2 - 1) + (rand() - 0.5) * 0.04)
        : isSideSweep
          ? (0.20 - 0.26 * u + (rand() - 0.5) * 0.03)
          : (0.28 + (1 - prof.bangsCoverage) * 0.16 + (rand() - 0.5) * 0.04);
      const points: V3[] = [], facing: V3[] = [];
      const segs = isCurtain || isSideSweep ? 8 : 6;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const lift = i === 0 ? 0.0002 : (0.0038 + Math.sin(t * Math.PI) * 0.0072 + t * 0.0045);
        const hit = onSkull(a0 + curtainSweep * Math.pow(t, 1.35), eStart + (eEnd - eStart) * t, lift);
        points.push(hit.p);
        facing.push(hit.n);
      }
      coreGuides.push({
        points,
        facing,
        width: (isCurtain ? 0.019 : 0.017) + rand() * 0.006,
        arch: 0.20,
        column: 2 + (k % 3),
        toneJitter: 0.92 + rand() * 0.16,
        rootAo: 0.70,
        tipTaper: isCurtain ? 0.18 : 0.24,
      });
    }
  }

  // ── LAYER 3 & 4 (Soft Alpha-Blended): Feathered Forehead Hairline Baby-Hair + Delicate Rim Wisps ──
  if (!paintedScalp && !prof.halfUpGather) {
    const babyCount = 28;
    for (let k = 0; k < babyCount; k++) {
      const frac = (k + 0.5) / babyCount;
      const u = frac * 2 - 1;
      const absU = Math.abs(u);
      const a0 = u * 1.18 + (rand() - 0.5) * 0.028;
      const sideSign = a0 >= partAz ? 1 : -1;
      // Follow the exact measured forehead-to-temple hairline arc so zero corner gap shows!
      const eHairline = hairlineElAt(Math.abs(a0)) + (rand() - 0.5) * 0.014;
      const aEnd = a0 + sideSign * (prof.halfUpGather ? (0.34 + 0.16 * rand()) : (0.24 + 0.16 * rand()));
      const eEnd = eHairline + (prof.halfUpGather ? (0.24 - 0.08 * absU) : 0.16 * (1 - absU * 0.7));
      const points: V3[] = [], facing: V3[] = [];
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        const lift = i === 0 ? -0.0012 : (0.0008 + t * 0.0024);
        const hit = onSkull(a0 + (aEnd - a0) * t, eHairline + (eEnd - eHairline) * t, lift);
        points.push(hit.p);
        facing.push(hit.n);
      }
      softGuides.push({
        points,
        facing,
        width: 0.013 + rand() * 0.004,
        arch: 0.06,
        column: 7, // Tier 4 feathered hairline baby-hair
        toneJitter: 0.86 + rand() * 0.14,
        rootAo: 0.58,
        tipTaper: 0.14,
      });
    }
  }

  // Silky outer rim & wave breakup wisps (strictly behind ears when earExposed!)
  const wispCount = 20;
  for (let k = 0; k < wispCount; k++) {
    const sideSign = k % 2 === 0 ? 1 : -1;
    const frac = (k + 0.5) / wispCount;
    const a0 = sideSign * (minBackA + (Math.PI - minBackA) * frac + (rand() - 0.5) * 0.10);
    const e0 = -0.02 + 0.40 * rand();
    const eHang = -0.38 - 0.16 * frac;
    const aHang = a0;

    const points: V3[] = [], facing: V3[] = [];
    for (let i = 0; i <= 7; i++) {
      const t = i / 7;
      const lift = i === 0 ? -0.0014 : (0.005 + crownM[2] * 0.70 * smoothstep(0.1, 0.75, t));
      const hit = onSkull(a0 + (aHang - a0) * t, e0 + (eHang - e0) * t, lift);
      points.push(hit.p);
      facing.push(hit.n);
    }
    const isOuterSide = frac < 0.34;
    const targetDrop = isOuterSide ? (sideSign > 0 ? leftDropM : rightDropM) : backDropM;
    const neckPeek = earExposed && isOuterSide ? (0.42 - frac * 1.1) : 0;
    appendWaveHang(points, facing, aHang, targetDrop * (0.78 + rand() * 0.28), 0.009, k * 2.13, 1.12, neckPeek);

    softGuides.push({
      points,
      facing,
      width: 0.014 + rand() * 0.006,
      arch: 0.14,
      column: 5 + (k % 2), // Tier 3 delicate breakup wisps
      toneJitter: 0.96 + rand() * 0.24,
      rootAo: 0.70,
      tipTaper: 0.08,
      bankTwist: sideSign * 0.14,
    });
  }

  return { coreGuides, softGuides, palette };
}

/**
 * Build an ultra-close feathered scalp root tint (`+0.5..+1.1 mm`) tucked safely behind the forehead
 * hairline and ears so roots look seamlessly lush without ever creating a visible secondary helmet underneath.
 */
export function buildSoftScalpUnderCap(map: BodyMap, color: string): THREE.SkinnedMesh | null {
  const H = map.head;
  const remap = new Map<number, number>();
  const verts: number[] = [];
  const tris: number[] = [];
  for (let k = 0; k < map.index.length; k += 3) {
    const a = map.index[k], b = map.index[k + 1], c = map.index[k + 2];
    if (map.region[a] !== REGION.scalp || map.region[b] !== REGION.scalp || map.region[c] !== REGION.scalp) continue;
    for (const v of [a, b, c]) {
      if (!remap.has(v)) { remap.set(v, verts.length); verts.push(v); }
    }
    tris.push(remap.get(a)!, remap.get(b)!, remap.get(c)!);
  }
  if (!verts.length || !tris.length) return null;

  const edgeCount = new Map<number, number>();
  const eKey = (a: number, b: number) => (a < b ? a * 1e6 + b : b * 1e6 + a);
  const nb: number[][] = verts.map(() => []);
  for (let k = 0; k < tris.length; k += 3) {
    const t = [tris[k], tris[k + 1], tris[k + 2]];
    for (let q = 0; q < 3; q++) {
      const a = t[q], b = t[(q + 1) % 3];
      edgeCount.set(eKey(a, b), (edgeCount.get(eKey(a, b)) ?? 0) + 1);
      nb[a].push(b); nb[b].push(a);
    }
  }
  const ring = new Float32Array(verts.length).fill(99);
  let front: number[] = [];
  for (const [k, cnt] of edgeCount) {
    if (cnt === 1) {
      const a = Math.floor(k / 1e6), b = k % 1e6;
      if (ring[a] > 0) { ring[a] = 0; front.push(a); }
      if (ring[b] > 0) { ring[b] = 0; front.push(b); }
    }
  }
  const capMode = scalpCapModeByMap.get(map) ?? 'full';
  const fadeRings = 7;
  for (let r = 1; r <= fadeRings && front.length; r++) {
    const next: number[] = [];
    for (const v of front) {
      for (const w of nb[v]) {
        if (ring[w] > r) { ring[w] = r; next.push(w); }
      }
    }
    front = next;
  }

  const pos = new Float32Array(verts.length * 3);
  const col = new Float32Array(verts.length * 4);
  const base = new THREE.Color(color || '#2d2520').multiplyScalar(0.54);
  const si = new Uint16Array(verts.length * 4);
  const sw = new Float32Array(verts.length * 4);
  const headIdx = map.body.skeleton.bones.findIndex((b) => b.name === 'head');
  const boneI = headIdx >= 0 ? headIdx : 0;

  verts.forEach((v, j) => {
    const px = map.pos[v * 3], py = map.pos[v * 3 + 1], pz = map.pos[v * 3 + 2];
    const nx = map.normal[v * 3], ny = map.normal[v * 3 + 1], nz = map.normal[v * 3 + 2];
    const nl = Math.hypot(nx, ny, nz) || 1;
    const rNorm = Math.min(1, ring[j] / fadeRings);
    // Ultra-close 0.5–1.1 mm skin-hugging tint (never lifts off the skull!)
    const lift = 0.0014 + 0.0012 * rNorm;
    pos[j * 3] = px + (nx / nl) * lift;
    pos[j * 3 + 1] = py + (ny / nl) * lift;
    pos[j * 3 + 2] = pz + (nz / nl) * lift;

    const dxH = px - H.centre.x, dyH = py - H.centre.y, dzH = pz - H.centre.z;
    const radH = Math.max(0.04, Math.hypot(dxH, dyH, dzH));
    const elH = Math.asin(clamp(dyH / radH, -1, 1));
    const styleMask = capMode === 'mohawk'
      ? (1 - smoothstep(0.018, 0.038, Math.abs(dxH)))
      : capMode === 'highfade'
        ? smoothstep(0.08, 0.36, elH)
        : capMode === 'undercut'
          ? smoothstep(0.02, 0.32, elH)
          : capMode === 'curlytop'
            ? smoothstep(0.00, 0.30, elH)
            : 1.0;
    const frontAtten = pz > H.centre.z + 0.032 ? smoothstep(0.10, 0.50, rNorm) : smoothstep(0.04, 0.42, rNorm);
    col[j * 4] = base.r;
    col[j * 4 + 1] = base.g;
    col[j * 4 + 2] = base.b;
    col[j * 4 + 3] = frontAtten * styleMask * 0.90;
    si[j * 4] = boneI;
    sw[j * 4] = 1;
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  geo.setIndex(tris);
  geo.computeVertexNormals();

  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    roughness: 0.78,
    sheen: 0.12,
    sheenColor: base,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.name = 'hair:scalp_tint';
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  mesh.bind(map.body.skeleton, map.body.bindMatrix);
  return mesh;
}
