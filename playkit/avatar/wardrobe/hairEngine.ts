/**
 * hairEngine.ts — Plajah AAA Multi-Tier Hair Card & Grooming Engine (v3).
 *
 * Production real-time hair architecture inspired by MetaHuman / RE Engine / Naughty Dog grooming:
 *   1. Synchronized 1024×1024 4-Tier Procedural Hair Atlas:
 *        • Cols 0–1 (Tier 1): Dense inner volume clumps (~90% cohesive coverage, deep inter-clump shadow grooves)
 *        • Cols 2–4 (Tier 2): Sculpted mid-detail wavy locks (~74% coverage, crisp strand ridges & tapered tips)
 *        • Cols 5–6 (Tier 3): Silky outer breakup wisps & rim flyaways (~46% coverage)
 *        • Col  7   (Tier 4): Feathered hairline & baby-hair transition fringe
 *      Generates 3 synchronized textures:
 *        • Albedo + Coverage-Preserving Alpha (alpha-dilated non-black RGB gutters — zero mipmap halos!)
 *        • Cylindrical Strand & Clump Normal Map (3D light wrap around individual hair locks)
 *        • Hair Property Map (R = Kajiya-Kay tangent shift jitter, G = strand roughness, B = crevice AO)
 *   2. Skinning-Aware Dual-Lobe Marschner / Kajiya-Kay Anisotropic Hair Material (`aHairTangent`):
 *        • Uses TRUE per-vertex 3D curve tangents (`aHairTangent`, transformed by `skinMatrix` & `normalMatrix`)
 *          so swept-back crown locks, over-ear temple sweeps, and helical S-waves ALL receive physically accurate
 *          curved anisotropic specular ribbons!
 *        • Primary cuticle highlight (R lobe) + warm melanin internal-scatter sheen (TRT lobe) + sculpted
 *          clump-ridge wrap & subtle silhouette rim fill so dark espresso hair reads as glossy layered waves
 *          instead of a flat dark blob.
 *   3. Exact Morphed-Skull Root Insertion & Zero-Float Geometry:
 *        • Every guide root (`i = 0`) plants `-2.0 mm` INSIDE the actual morphed skull surface and rises
 *          smoothly along `crownProfileMm` (anatomically capped — ZERO floating beehive or double-shell look!).
 *        • Volumetric 3-vertex arched C-profile cards with ±42° cylindrical normals and 14–22 spline samples.
 *   4. Sheet-Driven Grooming (`HairSheetProfile` v2):
 *        • Conforms part line, crown loft profile (`crownProfileMm`), ear exposure (`earExposed` — sweeps
 *          temple locks cleanly ABOVE & BEHIND ears with sculpted rear half-up twist!), left/right/back length,
 *          3D helical S-wave amplitude/frequency, bangs, and multi-tone root/mid/tip melanin colors directly to
 *          the uploaded character sheet!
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
    { clumps: 3, strandsPerClump: 120, baseFill: 0.72, widthPx: 2.0, wave: 0.036, tipStart: 0.76, rootSoft: 0.06, spread: 0.44 },
    { clumps: 4, strandsPerClump: 105, baseFill: 0.68, widthPx: 1.9, wave: 0.046, tipStart: 0.72, rootSoft: 0.07, spread: 0.43 },
    { clumps: 3, strandsPerClump: 86,  baseFill: 0.36, widthPx: 1.7, wave: 0.058, tipStart: 0.66, rootSoft: 0.08, spread: 0.41 },
    { clumps: 4, strandsPerClump: 78,  baseFill: 0.32, widthPx: 1.65, wave: 0.066, tipStart: 0.62, rootSoft: 0.09, spread: 0.40 },
    { clumps: 5, strandsPerClump: 68,  baseFill: 0.28, widthPx: 1.55, wave: 0.052, tipStart: 0.64, rootSoft: 0.09, spread: 0.42 },
    { clumps: 2, strandsPerClump: 26,  baseFill: 0.0,  widthPx: 1.15, wave: 0.076, tipStart: 0.54, rootSoft: 0.12, spread: 0.35 },
    { clumps: 2, strandsPerClump: 22,  baseFill: 0.0,  widthPx: 1.05, wave: 0.088, tipStart: 0.48, rootSoft: 0.14, spread: 0.33 },
    { clumps: 6, strandsPerClump: 46,  baseFill: 0.0,  widthPx: 1.15, wave: 0.028, tipStart: 0.42, rootSoft: 0.22, spread: 0.45 },
  ];

  const colScale = colW / 128;

  for (let c = 0; c < columns; c++) {
    const spec = colSpecs[c];
    const xMinCol = Math.floor(c * colW);
    const xMaxCol = Math.floor((c + 1) * colW) - 1;
    const xMidCol = (xMinCol + xMaxCol) * 0.5;

    // Cohesive shaded under-clump body fill for Tier 1 & Tier 2 (sits DARKER than top strands for 3D groove depth!)
    if (spec.baseFill > 0) {
      const bodyHalfW = colW * spec.spread;
      for (let y = 0; y < size; y++) {
        const v = y / (size - 1);
        const rootEnv = smoothstep(0.0, spec.rootSoft, v);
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
        const depthLayer = st / Math.max(1, spec.strandsPerClump - 1);
        const offsetFrac = (rand() - 0.5) * 2;
        const sLen = clamp(clumpLen * (0.74 + rand() * 0.30), 0.32, 0.995);
        const sRoot = c === 7 ? rand() * 0.18 : rand() * 0.06;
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

// ── 2. Skinning-Aware Dual-Lobe Marschner / Kajiya-Kay Anisotropic Hair Material ──────────────────────────────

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
 * Create a production AAA anisotropic hair material driven by TRUE per-vertex 3D curve tangents
 * (`aHairTangent`) with dual-lobe Marschner/Kajiya-Kay specular bands (R cuticle + warm TRT internal
 * melanin scatter), clump-groove AO, and studio rim readability on dark backgrounds.
 */
export function createAaaHairMaterial(opts: AaaHairMaterialOpts): THREE.MeshPhysicalMaterial {
  const atlas = getAaaHairAtlas(1024);
  const base = new THREE.Color(opts.color || '#2d2520');
  const soft = opts.mode === 'soft_blend';

  // Warm melanin internal-scatter tint (TRT shifts brunette/espresso hair warmly toward chestnut/amber!)
  const hsl = { h: 0, s: 0, l: 0 };
  base.getHSL(hsl);
  const trtTint = new THREE.Color().setHSL(
    (hsl.h + 0.018) % 1,
    Math.min(1, Math.max(0.28, hsl.s * 1.35 + 0.14)),
    clamp(hsl.l * 1.65 + 0.10, 0.15, 0.54),
  );

  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xffffff),
    map: atlas.albedoMap,
    normalMap: atlas.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.52,
    metalness: 0.0,
    envMapIntensity: 0.34,
    specularIntensity: 0.24,
    specularColor: new THREE.Color(0xf2e7de),
    sheen: 0.14,
    sheenRoughness: 0.48,
    sheenColor: trtTint,
    ...(soft
      ? { transparent: true, depthWrite: false, alphaTest: 0.02, opacity: 0.78 }
      : { alphaTest: 0.30, alphaToCoverage: true }),
  });

  mat.userData.hairPropMap = { value: atlas.propMap };
  mat.userData.hairTrtColor = { value: trtTint };
  mat.customProgramCacheKey = () => `plajah_aaa_hair_v3_${soft ? 'soft' : 'cut'}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHairPropMap = mat.userData.hairPropMap;
    shader.uniforms.uHairTrtColor = mat.userData.hairTrtColor;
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
varying vec2 vHairUv;
varying vec3 vHairViewPos;
varying vec3 vHairBitangent;

float plajahKajiyaSpec(vec3 T, vec3 V, vec3 L, float exponent) {
  vec3 H = normalize(L + V);
  float dotTH = dot(T, H);
  float sinTH = sqrt(max(0.0, 1.0 - dotTH * dotTH));
  float dirAtten = smoothstep(-0.85, 0.15, dotTH);
  return dirAtten * pow(sinTH, exponent);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 hairProp = texture2D(uHairPropMap, vHairUv).rgb;
// Deep clump-valley AO + lifted ridge contrast gives visible individual locks on dark hair
diffuseColor.rgb *= mix(0.56, 1.14, hairProp.b);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(mix(0.36, 0.62, texture2D(uHairPropMap, vHairUv).g), 0.30, 0.72);`)
      .replace('#include <opaque_fragment>', `
{
  vec3 hProp = texture2D(uHairPropMap, vHairUv).rgb;
  vec3 Vh = normalize(vHairViewPos);
  vec3 Nh = normalize(normal);
  vec3 Th = normalize(vHairBitangent);
  float shiftNoise = (hProp.r - 0.5) * 0.28;
  // Primary cuticle lobe (R): crisp anisotropic ribbon perpendicular to real 3D strand tangent
  vec3 T1 = normalize(Th + Nh * (-0.09 + shiftNoise));
  // Secondary internal-scatter lobe (TRT): warm melanin sheen shifted slightly toward roots
  vec3 T2 = normalize(Th + Nh * (0.14 + shiftNoise * 1.35));
  vec3 keyL = normalize(vec3(0.45, 0.74, 0.50));
  vec3 fillL = normalize(vec3(-0.58, 0.42, 0.54));
  vec3 backL = normalize(vec3(0.05, 0.55, -0.82));
  float keyGate = smoothstep(-0.18, 0.62, dot(Nh, keyL));
  float fillGate = smoothstep(-0.22, 0.58, dot(Nh, fillL));
  float backGate = smoothstep(-0.15, 0.65, dot(Nh, backL));
  float specR = plajahKajiyaSpec(T1, Vh, keyL, 64.0) * 0.105 * keyGate
              + plajahKajiyaSpec(T1, Vh, fillL, 48.0) * 0.042 * fillGate;
  float specTRT = plajahKajiyaSpec(T2, Vh, keyL, 18.0) * 0.34 * keyGate
                + plajahKajiyaSpec(T2, Vh, fillL, 16.0) * 0.14 * fillGate
                + plajahKajiyaSpec(T2, Vh, backL, 20.0) * 0.12 * backGate;
  float fresnel = pow(1.0 - clamp(abs(dot(Nh, Vh)), 0.0, 1.0), 2.6);
  float rim = fresnel * (0.13 * keyGate + 0.09 * backGate + 0.05);
  float tipMask = smoothstep(0.04, 0.24, vHairUv.y);
  outgoingLight += (vec3(1.0, 0.96, 0.92) * specR + uHairTrtColor * (specTRT + rim)) * tipMask * (0.45 + 0.55 * hProp.b);
}
#include <opaque_fragment>`);
  };

  return mat;
}

// ── 3. Volumetric 3-Vertex Curved Cross-Section Hair Card Geometry (`aHairTangent`) ──────────────────────────

/**
 * Build a skinned `THREE.BufferGeometry` of 3-vertex-wide arched hair cards (`left -- center ridge -- right`)
 * with true per-vertex 3D curve tangents (`aHairTangent`), ±42° cylindrical normals, root-to-tip melanin + AO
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
    const nPts = g.points.length;
    if (nPts < 2) continue;

    const colIdx = ((Math.floor(g.column) % columns) + columns) % columns;
    const u0 = (colIdx + 0.02) / columns;
    const u1 = (colIdx + 0.98) / columns;
    const uMid = (u0 + u1) * 0.5;
    const archRatio = g.arch ?? 0.24;
    const jitter = g.toneJitter ?? 1.0;
    const rootAo = g.rootAo ?? 0.62;
    const tipTaper = g.tipTaper ?? 0.28;
    const bankTwist = g.bankTwist ?? 0;

    const arcLen = new Float32Array(nPts);
    for (let i = 1; i < nPts; i++) {
      const a = g.points[i - 1], b = g.points[i];
      arcLen[i] = arcLen[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    }
    const totalLen = Math.max(1e-5, arcLen[nPts - 1]);
    const baseVert = pos.length / 3;

    for (let i = 0; i < nPts; i++) {
      const p = g.points[i];
      const f = g.facing[i];
      const fl = Math.hypot(f[0], f[1], f[2]) || 1;
      let fnx = f[0] / fl, fny = f[1] / fl, fnz = f[2] / fl;

      // Exact unit tangent along the 3D hair spline
      const pPrev = g.points[Math.max(0, i - 1)];
      const pNext = g.points[Math.min(nPts - 1, i + 1)];
      let tx = pNext[0] - pPrev[0], ty = pNext[1] - pPrev[1], tz = pNext[2] - pPrev[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;

      // Gram-Schmidt orthogonalize facing vector against tangent so ribbon never collapses
      const fDotT = fnx * tx + fny * ty + fnz * tz;
      fnx -= tx * fDotT; fny -= ty * fDotT; fnz -= tz * fDotT;
      const fnl = Math.hypot(fnx, fny, fnz);
      if (fnl > 1e-4) { fnx /= fnl; fny /= fnl; fnz /= fnl; }
      else { fnx = 0; fny = 0; fnz = 1; }

      // Side vector = cross(tangent, facing)
      let sx = ty * fnz - tz * fny;
      let sy = tz * fnx - tx * fnz;
      let sz = tx * fny - ty * fnx;
      const sl = Math.hypot(sx, sy, sz);
      if (sl > 1e-5) { sx /= sl; sy /= sl; sz /= sl; }
      else { sx = 1; sy = 0; sz = 0; }

      const v = arcLen[i] / totalLen;
      // Optional gentle ribbon banking twist on hanging waves so locks catch light from all viewing angles
      if (bankTwist !== 0 && v > 0.25) {
        const ang = bankTwist * Math.sin((v - 0.25) * Math.PI * 1.5);
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const nsx = sx * ca + fnx * sa, nsy = sy * ca + fny * sa, nsz = sz * ca + fnz * sa;
        const nfx = fnx * ca - sx * sa, nfy = fny * ca - sy * sa, nfz = fnz * ca - sz * sa;
        sx = nsx; sy = nsy; sz = nsz;
        fnx = nfx; fny = nfy; fnz = nfz;
      }

      const rootPinch = 0.52 + 0.48 * smoothstep(0.0, 0.20, v);
      const tipPinch = 1 - (1 - tipTaper) * Math.pow(v, 2.1);
      const halfW = g.width * 0.5 * rootPinch * tipPinch;
      // Arched C-section ridge depth (capped to <= 3.5 mm so cards look sculpted, never puffy blocks)
      const ridgeOut = Math.min(0.0035, halfW * archRatio * (1 - 0.35 * v));

      const lx = p[0] - sx * halfW, ly = p[1] - sy * halfW, lz = p[2] - sz * halfW;
      const mx = p[0] + fnx * ridgeOut, my = p[1] + fny * ridgeOut, mz = p[2] + fnz * ridgeOut;
      const rx = p[0] + sx * halfW, ry = p[1] + sy * halfW, rz = p[2] + sz * halfW;

      // Cylindrical normals tilted ±42° at card edges for genuine tubular light wrap
      const tilt = 0.68;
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

      // Left edge vertex
      pos.push(lx, ly, lz);
      nor.push(nlx / nll, nly / nll, nlz / nll);
      tan.push(tx, ty, tz);
      uv.push(u0, v);
      col.push(cr * 0.84, cg * 0.84, cb * 0.84);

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
      col.push(cr * 0.84, cg * 0.84, cb * 0.84);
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
  const halfUp = s?.from === 'back' || style.id === 'halfUpWaves';
  const lengthM = s?.length ?? 0.22;
  const lenRatio = clamp(0.10 + lengthM * 0.56, 0.12, 0.46);
  return {
    partPosition: style.id === 'sidepart' ? -0.35 : halfUp ? 0.0 : 0.14,
    crownLiftM: halfUp ? 0.011 : 0.010 + (style.shell?.volume ?? 0.15) * 0.012,
    templeVolumeM: halfUp ? 0.007 : 0.013,
    backVolumeM: halfUp ? 0.013 : 0.015,
    leftLengthRatio: lenRatio,
    rightLengthRatio: lenRatio,
    backLengthRatio: lenRatio,
    waveAmplitude: clamp((s?.wave ?? 0.35) * 0.65, 0.05, 0.85),
    waveFrequency: (s?.wave ?? 0.35) > 0.6 ? 2.6 : 2.0,
    bangsCoverage: s?.bangs ? 0.72 : 0.0,
    halfUpGather: halfUp,
    earExposed: halfUp,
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
}

/**
 * Generate a unified, zero-float 4-tier volumetric hair groom conformed directly to the morphed skull mesh,
 * ears, neck, shoulders, and sheet-measured `HairSheetProfile`.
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

  // Realistic crown thickness profile in metres from [forehead, crownApex, upperOcciput, nape]
  const rawCrownMm = prof.crownProfileMm ?? [
    clamp(prof.crownLiftM * 380, 4, 11),
    clamp(prof.crownLiftM * 1000, 7, 20),
    clamp(prof.backVolumeM * 820, 8, 22),
    clamp(prof.backVolumeM * 560, 6, 16),
  ];
  const crownM: [number, number, number, number] = [
    clamp(rawCrownMm[0], 3.5, 13) * 0.001,
    clamp(rawCrownMm[1], 6.0, 22) * 0.001,
    clamp(rawCrownMm[2], 7.0, 24) * 0.001,
    clamp(rawCrownMm[3], 5.0, 18) * 0.001,
  ];
  const crownLoftAt = (t: number): number => {
    // Root `t = 0` plants -2.0 mm INSIDE the skull so zero floating gap can ever exist!
    if (t <= 0.001) return -0.0020;
    const u = clamp(t, 0, 1);
    const bodyLift = u < 0.35
      ? crownM[0] + (crownM[1] - crownM[0]) * smoothstep(0.0, 0.35, u)
      : u < 0.72
        ? crownM[1] + (crownM[2] - crownM[1]) * smoothstep(0.35, 0.72, u)
        : crownM[2] + (crownM[3] - crownM[2]) * smoothstep(0.72, 1.0, u);
    const emerge = smoothstep(0.0, 0.16, u);
    return -0.0020 * (1 - emerge) + bodyLift * emerge;
  };

  const earExposed = prof.earExposed ?? prof.halfUpGather;
  const bodyH = Math.max(1.45, H.crown + 0.02);
  const leftDropM = clamp((prof.leftLengthRatio - 0.08) * bodyH, 0.06, 0.54);
  const rightDropM = clamp((prof.rightLengthRatio - 0.08) * bodyH, 0.06, 0.54);
  const backDropM = clamp((prof.backLengthRatio - 0.08) * bodyH, 0.09, 0.58);
  const partAz = clamp(prof.partPosition * 0.52, -0.52, 0.52);
  const waveAmpM = 0.005 + clamp(prof.waveAmplitude, 0.05, 0.90) * 0.015;
  const waveFreq = clamp(prof.waveFrequency, 1.5, 4.8);
  const shoulderFlare = clamp(prof.shoulderWidthRatio ?? 1.05, 0.85, 1.45);

  /**
   * Append a structured 3D helical S-wave hanging lock with smooth neck/collar clearance,
   * gentle collarbone/shoulder drape, and optional lower-neck front peek below jaw level.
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
    const start = points[points.length - 1];
    const outX = Math.sin(aHang), outZ = Math.cos(aHang);
    // Tangent around head (perpendicular to radial outward in XZ)
    const latX = -outZ, latZ = outX;
    const steps = Math.max(8, Math.min(18, Math.round(dropM / 0.016)));
    const shoulderY = H.chinY - 0.068;
    const baseX = start[0] + outX * outPadM * 0.45;
    const baseZ = start[2] + outZ * outPadM * (outZ < 0 ? 0.55 : 0.30);

    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const nextY = start[1] - dropM * t;

      // Smooth drape over shoulders/trapezius + natural gentle S-wave flare near collarbone tips
      const shoulderBump = nextY < shoulderY + 0.045 && nextY > shoulderY - 0.13
        ? 0.016 * shoulderFlare * Math.sin(clamp((shoulderY + 0.045 - nextY) / 0.175, 0, 1) * Math.PI)
        : 0;
      // Subtle lower-neck framing forward-outward peek ONLY below jaw level (`nextY < H.chinY - 0.01`)
      const belowJaw = smoothstep(H.chinY + 0.01, H.chinY - 0.085, nextY);
      const peekZ = lowerNeckForwardPeek * belowJaw * 0.036;
      const peekX = Math.sign(outX || 1) * Math.abs(lowerNeckForwardPeek) * belowJaw * 0.016;

      // Soft outward tip flip / S-curl at bottom of waves (matches Rhea's shoulder-grazing waves!)
      const tipCurl = Math.sin(t * Math.PI * 1.15) * 0.008 - 0.006 * t * t;
      const radialDrift = shoulderBump + tipCurl;

      // True 3D helical S-wave: lateral oscillation + orthogonal depth ripple
      const env = 0.18 + 0.82 * smoothstep(0.05, 0.72, t);
      const waveAng = t * Math.PI * 2 * waveFreq + phase;
      const waveLat = Math.sin(waveAng) * waveAmpM * ampScale * env;
      const waveRad = Math.cos(waveAng) * waveAmpM * 0.46 * ampScale * env;

      let p: V3 = [
        baseX + outX * (radialDrift + waveRad) + latX * waveLat + peekX,
        nextY,
        baseZ + outZ * (radialDrift + waveRad) + latZ * waveLat + peekZ,
      ];

      // Enforce clean anatomical neck/shoulder clearance (never pokes inside neck or chin, never floats far out)
      const rx = p[0] - H.centre.x, rz = p[2] - H.centre.z;
      const rHoriz = Math.hypot(rx, rz);
      const minNeckR = nextY < H.chinY - 0.025 ? 0.084 : 0.074;
      if (rHoriz > 1e-4 && rHoriz < minNeckR && nextY < H.chinY + 0.01) {
        const sc = minNeckR / rHoriz;
        p = [H.centre.x + rx * sc, p[1], H.centre.z + rz * sc];
      }

      // Compute outward facing normal that incorporates wave slope for vivid curved specular highlights
      const fn = norm3([
        p[0] - H.centre.x + latX * Math.cos(waveAng) * 0.022,
        (p[1] - H.centre.y) * 0.14 + Math.sin(waveAng) * 0.015,
        p[2] - H.centre.z + latZ * Math.cos(waveAng) * 0.022,
      ]);
      points.push(p);
      facing.push(fn);
    }
  };

  // ── LAYER 1: Sculpted Crown & Temple Cap (Planted -2mm Inside Skull — Zero Float, True Hairstyle Match!) ──
  if (!paintedScalp && prof.halfUpGather) {
    // 1A. Swept-back crown locks (forehead hairline -> smooth low crown dome -> rear half-up gather behind occiput)
    //     Outer temple locks route strictly ABOVE the ear helix (`e >= +0.20`) so both ears stay 100% exposed!
    const sweepCount = 46;
    const gatherEl = 0.06 + (prof.gatherHeightRatio ?? 0.58) * 0.18;
    for (let k = 0; k < sweepCount; k++) {
      const frac = (k + 0.5) / sweepCount; // 0..1 left temple -> forehead center -> right temple
      const u = frac * 2 - 1;              // -1..+1
      const absU = Math.abs(u);
      const sideSign = u >= 0 ? 1 : -1;

      // Natural curved human hairline: slightly arched at center forehead, dipping smoothly to temples (above ear)
      const a0 = u * 1.06 + (rand() - 0.5) * 0.04;
      const e0 = 0.58 - 0.24 * Math.pow(absU, 1.5) + (rand() - 0.5) * 0.022;
      const dStart: V3 = [Math.sin(a0) * Math.cos(e0), Math.sin(e0), Math.cos(a0) * Math.cos(e0)];

      // Mid-crown control point sweeps straight up-and-back; temple strands stay well ABOVE ear top (`y >= 0.28`)
      const dMid = norm3([
        Math.sin(a0) * (0.44 + 0.42 * absU),
        Math.max(0.32, 0.96 - 0.54 * absU * absU),
        0.12 - 0.26 * absU,
      ]);

      // Converge cleanly into the rear half-up gather behind the upper occiput (`|aEnd| in [2.35, π]`)
      const aEnd = sideSign * (Math.PI - 0.10 - absU * 0.56 - rand() * 0.10);
      const eEnd = gatherEl - absU * 0.14 + (rand() - 0.5) * 0.06;
      const dEnd: V3 = [Math.sin(aEnd) * Math.cos(eEnd), Math.sin(eEnd), Math.cos(aEnd) * Math.cos(eEnd)];

      const points: V3[] = [], facing: V3[] = [];
      const segs = 10;
      const cardOffset = (k % 3 === 0 ? 0.0018 : k % 3 === 1 ? 0.0005 : -0.0006);
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const s = t * t * (3 - 2 * t);
        const dir = norm3([
          (1 - s) * (1 - s) * dStart[0] + 2 * (1 - s) * s * dMid[0] + s * s * dEnd[0],
          (1 - s) * (1 - s) * dStart[1] + 2 * (1 - s) * s * dMid[1] + s * s * dEnd[1],
          (1 - s) * (1 - s) * dStart[2] + 2 * (1 - s) * s * dMid[2] + s * s * dEnd[2],
        ]);
        // Scale loft slightly tighter along temples so side silhouette stays sleek like Rhea's head sheet
        const templeTight = 1 - 0.32 * absU;
        const lift = i === 0 ? -0.0022 : crownLoftAt(t) * templeTight + cardOffset * smoothstep(0.12, 0.5, t);
        const hit = onSkullDir(dir, lift);
        points.push(hit.p);
        facing.push(hit.n);
      }

      // Central crown locks cascade smoothly from the rear gather down into the back waves;
      // temple locks taper cleanly into the rear half-up twist!
      if (absU < 0.72) {
        const drop = backDropM * (0.76 + 0.22 * (1 - absU)) * (0.88 + rand() * 0.22);
        appendWaveHang(points, facing, aEnd, drop, 0.006, k * 0.79, 0.92, 0);
      }

      coreGuides.push({
        points,
        facing,
        width: (absU < 0.48 ? 0.025 : 0.021) + rand() * 0.007,
        arch: 0.24,
        column: absU < 0.45 ? (k % 2) : (2 + (k % 3)),
        toneJitter: 0.88 + rand() * 0.24,
        rootAo: 0.56,
        tipTaper: absU < 0.72 ? 0.26 : 0.34,
        bankTwist: absU < 0.72 ? (sideSign * 0.16) : 0,
      });
    }

    // 1B. Sleek Temple & Over-Ear Sweep Locks (16 per side): note `H.centre.y` sits ~4.5 cm above eye/ear top,
    //     so the lower temple / sideburn hairline runs from `e = -0.34` up to `+0.26` and skims cleanly OVER
    //     the top rim of the ear helix (`eOverEar = -0.22..+0.28`) straight into the rear half-up knot!
    for (const sideSign of [-1, 1] as const) {
      const tuckCount = 16;
      for (let k = 0; k < tuckCount; k++) {
        const f = k / (tuckCount - 1); // 0 = low temple/sideburn right in front of ear top, 1 = upper temple
        const a0 = sideSign * (0.94 + (1 - f) * 0.24 + (rand() - 0.5) * 0.03);
        const e0 = -0.34 + f * 0.60 + (rand() - 0.5) * 0.018;
        const aOverEar = sideSign * (1.58 + (rand() - 0.5) * 0.05);
        // Skim cleanly just above the upper ear helix (`eOverEar = -0.22` at lowest lock -> `+0.28` at upper temple)
        const eOverEar = -0.22 + f * 0.50;
        const aBack = sideSign * (2.52 + (1 - f) * 0.42 + (rand() - 0.5) * 0.06);
        const eBack = -0.14 + f * 0.34;

        const points: V3[] = [], facing: V3[] = [];
        const segs = 10;
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          const s = t * t * (3 - 2 * t);
          const a = (1 - s) * (1 - s) * a0 + 2 * (1 - s) * s * aOverEar + s * s * aBack;
          const e = (1 - s) * (1 - s) * e0 + 2 * (1 - s) * s * eOverEar + s * s * eBack;
          const lift = i === 0 ? -0.0022 : (0.0026 + Math.sin(t * Math.PI) * (0.0040 + 0.0025 * f) + t * 0.003);
          const hit = onSkull(a, e, lift);
          points.push(hit.p);
          facing.push(hit.n);
        }
        coreGuides.push({
          points,
          facing,
          width: (f < 0.35 ? 0.018 : 0.022) + rand() * 0.005,
          arch: 0.22,
          column: f < 0.3 ? (2 + (k % 2)) : (k % 3 === 0 ? 1 : 2 + (k % 3)),
          toneJitter: 0.86 + rand() * 0.24,
          rootAo: 0.56,
          tipTaper: 0.30,
        });
      }
    }

    // 1C. Sculpted Rear Half-Up Cross-Twist Band (10 locks crossing smoothly behind upper occiput — matches back view!)
    for (let k = 0; k < 10; k++) {
      const fromSide = k % 2 === 0 ? 1 : -1;
      const tier = Math.floor(k / 2) / 4; // 0..1 vertical stack across twist band
      const eBand = gatherEl - 0.06 + tier * 0.14;
      const aStart = fromSide * (2.22 + rand() * 0.16);
      const aEnd = fromSide * (Math.PI + 0.18 + rand() * 0.18); // wraps gently past midline
      const points: V3[] = [], facing: V3[] = [];
      for (let i = 0; i <= 7; i++) {
        const t = i / 7;
        const a = aStart + (aEnd - aStart) * t;
        const e = eBand + Math.sin(t * Math.PI) * 0.045 - t * 0.03;
        const lift = i === 0 ? -0.001 : (crownM[2] * 0.85 + Math.sin(t * Math.PI) * 0.006);
        const hit = onSkull(a, e, lift);
        points.push(hit.p);
        facing.push(hit.n);
      }
      coreGuides.push({
        points,
        facing,
        width: 0.019 + rand() * 0.005,
        arch: 0.26,
        column: 2 + (k % 3),
        toneJitter: 0.90 + rand() * 0.20,
        rootAo: 0.62,
        tipTaper: 0.35,
      });
    }
  } else if (!paintedScalp) {
    // Parted / Loose Styles (`bob`, `lob`, `longWavy`, `longStraight`, `mediumWavy`, `shag`, `longCurly`)
    const crownCount = 52;
    for (let k = 0; k < crownCount; k++) {
      const frac = (k + 0.5) / crownCount;
      const sideSign = k % 2 === 0 ? 1 : -1;
      const alongPart = frac;
      const aRoot = partAz + sideSign * (-0.010 + 0.020 * alongPart) + (rand() - 0.5) * 0.02;
      const eRoot = 0.58 + alongPart * 0.78;
      const aMid = sideSign * ((earExposed ? 1.15 : 0.80) + alongPart * 1.45 + (rand() - 0.5) * 0.12);
      const aEnd = sideSign * ((earExposed ? 2.02 : 0.96) + alongPart * (earExposed ? 1.05 : 1.75) + (rand() - 0.5) * 0.14);
      const eEnd = -0.26 - alongPart * 0.20;

      const points: V3[] = [], facing: V3[] = [];
      const segs = 9;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const s = t * t * (3 - 2 * t);
        const aCur = (1 - s) * (1 - s) * aRoot + 2 * (1 - s) * s * aMid + s * s * aEnd;
        const eCur = clamp(eRoot + (eEnd - eRoot) * s + Math.sin(t * Math.PI) * 0.10 * (1 - alongPart * 0.5), -0.52, Math.PI * 0.48);
        const lift = i === 0 ? -0.0022 : crownLoftAt(t) * (0.78 + 0.22 * (1 - alongPart * 0.4));
        const hit = onSkull(aCur, eCur, lift);
        points.push(hit.p);
        facing.push(hit.n);
      }

      const drop = (sideSign > 0 ? leftDropM : rightDropM) * (0.72 + 0.28 * alongPart) * (0.86 + rand() * 0.24);
      appendWaveHang(points, facing, aEnd, drop, 0.007, k * 0.77, 1.0, 0);

      coreGuides.push({
        points,
        facing,
        width: 0.024 + rand() * 0.009,
        arch: 0.24,
        column: alongPart < 0.25 ? (2 + (k % 2)) : (k % 3 === 0 ? 1 : 2 + (k % 3)),
        toneJitter: 0.88 + rand() * 0.24,
        rootAo: 0.56,
        tipTaper: 0.26,
        bankTwist: sideSign * 0.14,
      });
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

  // ── LAYER 2A: Deep Inner Back & Post-Ear Volume Cascade (Cohesive Lush Silhouette, ZERO Ear Occlusion!) ──
  // Cap count strictly (32-44 locks) so no style EVER piles 400+ opaque boards onto the head!
  const innerCount = 34;
  const minBackA = earExposed ? 2.12 : 0.88; // `2.12 rad = 121°` sits cleanly BEHIND the ear helix!
  for (let k = 0; k < innerCount; k++) {
    const frac = (k + 0.5) / innerCount;
    const sideSign = k % 2 === 0 ? 1 : -1;
    const a0 = sideSign * (minBackA + (Math.PI - minBackA) * Math.pow(frac, 0.92) + (rand() - 0.5) * 0.09);
    const e0 = -0.14 + 0.42 * rand(); // from nape up to rear gather line
    const eHang = -0.44 - 0.14 * frac;
    const aHang = a0 + (sideSign * Math.PI - a0) * 0.06;

    const points: V3[] = [], facing: V3[] = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const lift = i === 0 ? -0.0020 : (0.0025 + crownM[3] * 0.55 * smoothstep(0.1, 0.8, t));
      const hit = onSkull(a0 + (aHang - a0) * t, e0 + (eHang - e0) * t, lift);
      points.push(hit.p);
      facing.push(hit.n);
    }
    const isOuterSide = frac < 0.28;
    const targetDrop = isOuterSide ? (sideSign > 0 ? leftDropM : rightDropM) : backDropM;
    // Outermost post-ear locks gently peek beside the lower neck ONLY below jaw level (matches Rhea front sheet!)
    const neckPeek = earExposed && isOuterSide ? (0.85 - frac * 2.2) : 0;
    appendWaveHang(points, facing, aHang, targetDrop * (0.86 + rand() * 0.20), 0.005, k * 1.17, 0.82, neckPeek);

    coreGuides.push({
      points,
      facing,
      width: 0.028 + rand() * 0.008,
      arch: 0.26,
      column: k % 2, // Tier 1 dense core clumps
      toneJitter: 0.84 + rand() * 0.18,
      rootAo: 0.46,
      tipTaper: 0.34,
      bankTwist: sideSign * 0.12,
    });
  }

  // ── LAYER 2B: Signature Outer Sculpted S-Wave Locks (Crisp Layered Salon Waves Over Shoulders & Back!) ──
  const outerWaveCount = 42;
  for (let k = 0; k < outerWaveCount; k++) {
    const frac = (k + 0.5) / outerWaveCount;
    const sideSign = k % 2 === 0 ? 1 : -1;
    const a0 = sideSign * (minBackA + (Math.PI - minBackA) * frac + (rand() - 0.5) * 0.09);
    const e0 = -0.06 + 0.44 * rand();
    const eHang = -0.40 - 0.16 * frac;
    const aHang = a0 + (sideSign * Math.PI - a0) * 0.05;

    const points: V3[] = [], facing: V3[] = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const lift = i === 0 ? -0.0018 : (0.004 + crownM[2] * 0.62 * smoothstep(0.1, 0.75, t) + 0.002 * Math.sin(t * Math.PI));
      const hit = onSkull(a0 + (aHang - a0) * t, e0 + (eHang - e0) * t, lift);
      points.push(hit.p);
      facing.push(hit.n);
    }
    const isOuterSide = frac < 0.34;
    const targetDrop = isOuterSide ? (sideSign > 0 ? leftDropM : rightDropM) : backDropM;
    const neckPeek = earExposed && isOuterSide ? (1.0 - frac * 2.4) : 0;
    appendWaveHang(points, facing, aHang, targetDrop * (0.82 + rand() * 0.26), 0.009, k * 1.43, 1.18, neckPeek);

    coreGuides.push({
      points,
      facing,
      width: 0.020 + rand() * 0.008,
      arch: 0.28,
      column: 2 + (k % 3), // Tier 2 sculpted wavy locks
      toneJitter: 0.88 + rand() * 0.28,
      rootAo: 0.62,
      tipTaper: 0.22,
      bankTwist: sideSign * (0.20 + rand() * 0.18),
    });
  }

  // ── LAYER 2C: Optional Sheet-Matched Bangs / Fringe ──
  if (prof.bangsCoverage >= 0.30 && !paintedScalp) {
    const bangCount = Math.round(12 + prof.bangsCoverage * 14);
    for (let k = 0; k < bangCount; k++) {
      const u = (k + 0.5) / bangCount;
      const a0 = (u * 2 - 1) * 0.68 + (rand() - 0.5) * 0.05;
      const sweepDir = a0 >= partAz ? 1 : -1;
      const curtain = prof.bangsCoverage < 0.65 ? sweepDir * 0.24 : sweepDir * 0.05;
      const eStart = 0.64 + (rand() - 0.5) * 0.04;
      const eEnd = 0.28 + (1 - prof.bangsCoverage) * 0.16 + (rand() - 0.5) * 0.04;
      const points: V3[] = [], facing: V3[] = [];
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        const lift = i === 0 ? -0.0018 : (0.003 + Math.sin(t * Math.PI) * 0.0065 + t * 0.004);
        const hit = onSkull(a0 + curtain * t * t, eStart + (eEnd - eStart) * t, lift);
        points.push(hit.p);
        facing.push(hit.n);
      }
      coreGuides.push({
        points,
        facing,
        width: 0.017 + rand() * 0.006,
        arch: 0.20,
        column: 2 + (k % 3),
        toneJitter: 0.92 + rand() * 0.16,
        rootAo: 0.66,
        tipTaper: 0.24,
      });
    }
  }

  // ── LAYER 3 & 4 (Soft Alpha-Blended): Feathered Forehead Hairline Baby-Hair + Delicate Rim Wisps ──
  if (!paintedScalp) {
    const babyCount = 24;
    for (let k = 0; k < babyCount; k++) {
      const frac = (k + 0.5) / babyCount;
      const u = frac * 2 - 1;
      const absU = Math.abs(u);
      const a0 = u * 1.04 + (rand() - 0.5) * 0.03;
      const sideSign = a0 >= partAz ? 1 : -1;
      // Hug curved forehead/temple hairline tightly and sweep UP & BACK into the crown (never hanging onto face!)
      const eHairline = 0.57 - 0.22 * Math.pow(absU, 1.55) + (rand() - 0.5) * 0.018;
      const aEnd = a0 + sideSign * (prof.halfUpGather ? (0.30 + 0.16 * rand()) : (0.24 + 0.16 * rand()));
      const eEnd = eHairline + (prof.halfUpGather ? 0.22 : 0.16 * (1 - absU * 0.7));
      const points: V3[] = [], facing: V3[] = [];
      for (let i = 0; i <= 5; i++) {
        const t = i / 5;
        const lift = i === 0 ? -0.0012 : (0.0008 + t * 0.0028);
        const hit = onSkull(a0 + (aEnd - a0) * t, eHairline + (eEnd - eHairline) * t, lift);
        points.push(hit.p);
        facing.push(hit.n);
      }
      softGuides.push({
        points,
        facing,
        width: 0.014 + rand() * 0.005,
        arch: 0.08,
        column: 7, // Tier 4 feathered hairline baby-hair
        toneJitter: 0.86 + rand() * 0.14,
        rootAo: 0.58,
        tipTaper: 0.36,
      });
    }
  }

  // Silky outer rim & wave breakup wisps (strictly behind ears when earExposed!)
  const wispCount = 18;
  for (let k = 0; k < wispCount; k++) {
    const sideSign = k % 2 === 0 ? 1 : -1;
    const frac = (k + 0.5) / wispCount;
    const a0 = sideSign * (minBackA + (Math.PI - minBackA) * frac + (rand() - 0.5) * 0.12);
    const e0 = -0.02 + 0.42 * rand();
    const eHang = -0.38 - 0.16 * frac;
    const aHang = a0;

    const points: V3[] = [], facing: V3[] = [];
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      const lift = i === 0 ? -0.0014 : (0.006 + crownM[2] * 0.75 * smoothstep(0.1, 0.75, t));
      const hit = onSkull(a0 + (aHang - a0) * t, e0 + (eHang - e0) * t, lift);
      points.push(hit.p);
      facing.push(hit.n);
    }
    const isOuterSide = frac < 0.34;
    const targetDrop = isOuterSide ? (sideSign > 0 ? leftDropM : rightDropM) : backDropM;
    const neckPeek = earExposed && isOuterSide ? (0.95 - frac * 2.2) : 0;
    appendWaveHang(points, facing, aHang, targetDrop * (0.78 + rand() * 0.28), 0.012, k * 2.13, 1.32, neckPeek);

    softGuides.push({
      points,
      facing,
      width: 0.016 + rand() * 0.007,
      arch: 0.18,
      column: 5 + (k % 2), // Tier 3 delicate breakup wisps
      toneJitter: 0.96 + rand() * 0.24,
      rootAo: 0.70,
      tipTaper: 0.15,
      bankTwist: sideSign * 0.25,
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
  const fadeRings = 5;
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
    const lift = 0.0005 + 0.0006 * rNorm;
    pos[j * 3] = px + (nx / nl) * lift;
    pos[j * 3 + 1] = py + (ny / nl) * lift;
    pos[j * 3 + 2] = pz + (nz / nl) * lift;

    const frontAtten = pz > H.centre.z + 0.035 ? smoothstep(0.28, 0.85, rNorm) : smoothstep(0.05, 0.65, rNorm);
    col[j * 4] = base.r;
    col[j * 4 + 1] = base.g;
    col[j * 4 + 2] = base.b;
    col[j * 4 + 3] = frontAtten * 0.88;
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
