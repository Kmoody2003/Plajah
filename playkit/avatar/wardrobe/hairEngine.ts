/**
 * hairEngine.ts — Plajah AAA Multi-Tier Hair Card & Grooming Engine.
 *
 * Replaces flat noisy alpha-cutout ribbons and jagged polygon scalp helmets with an industry-standard
 * real-time hair architecture inspired by MetaHuman / RE Engine / Naughty Dog production grooming:
 *   1. Synchronized 1024×1024 4-Tier Procedural Hair Atlas:
 *        • Cols 0–1 (Tier 1): Dense inner volume clumps (~90% cohesive coverage, deep strand ridges)
 *        • Cols 2–4 (Tier 2): Sculpted mid-detail wavy locks (~72% coverage, tapered tips)
 *        • Cols 5–6 (Tier 3): Silky outer breakup wisps & flyaways (~46% coverage)
 *        • Col  7   (Tier 4): Feathered hairline & baby-hair transition fringe
 *      Generates 3 synchronized textures:
 *        • Albedo + Coverage-Preserving Alpha (with alpha-dilated non-black RGB gutters — zero mipmap halos!)
 *        • Cylindrical Strand & Clump Normal Map (3D light wrap around individual hair locks)
 *        • Hair Property Map (R = Kajiya-Kay tangent shift jitter, G = strand roughness, B = crevice AO)
 *   2. Dual-Lobe Marschner / Kajiya-Kay Anisotropic Hair Material (WebGL + WebGPU compatible):
 *        • Primary white cuticle highlight (R lobe) shifted toward tips along hair tangent
 *        • Secondary colored internal-scatter sheen (TRT lobe) shifted toward roots
 *        • Translucent rim backlight scatter + root-to-tip melanin gradient & scalp occlusion AO
 *   3. Volumetric 3-Vertex Curved Cross-Section Hair Cards:
 *        • Arched V/C-profile cross-sections with cylindrical normals so cards hold volume from every angle
 *   4. Sheet-Driven Grooming (`HairSheetProfile`):
 *        • Directly conforms crown lift, part line, temple fullness, half-up sweep, bangs, left/right/back
 *          length, wave amplitude/frequency, and root/mid/tip melanin colors to the uploaded character sheet!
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
  /** Hair loft above the top of the skull dome in metres (e.g. 0.010..0.045). */
  crownLiftM: number;
  /** Side temple fullness past cheeks/ears in metres (e.g. 0.008..0.040). */
  templeVolumeM: number;
  /** Back occipital volume / half-up puff in metres (e.g. 0.014..0.050). */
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
  /** Cross-sectional arch depth ratio (0.14..0.28 gives solid cylindrical volume without harsh edges). */
  arch?: number;
  /** Atlas column index (0..7: 0-1 dense core, 2-4 sculpted locks, 5-6 wispy breakup, 7 hairline fringe). */
  column: number;
  /** Per-card melanin variation multiplier (0.86..1.16). */
  toneJitter?: number;
  /** Root shadow darkening factor (0.42..0.78; inner layers darker than outer layers). */
  rootAo?: number;
  /** Tip width taper ratio (0.15..0.55). */
  tipTaper?: number;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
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

  // Floating accumulation buffers per pixel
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

  // Column tier definitions:
  //   0,1: Dense inner volume clumps (cohesive high coverage so silhouette never looks like confetti)
  //   2,3,4: Sculpted mid-detail locks (3-4 cohesive sub-clumps with clean shadow valleys & tapered tips)
  //   5,6: Outer silky breakup wisps & flyaways
  //   7: Soft feathered hairline & baby-hair transition fringe
  const colSpecs = [
    { clumps: 3, strandsPerClump: 115, baseFill: 0.78, widthPx: 2.3, wave: 0.032, tipStart: 0.78, rootSoft: 0.07, spread: 0.44 },
    { clumps: 4, strandsPerClump: 100, baseFill: 0.74, widthPx: 2.1, wave: 0.042, tipStart: 0.74, rootSoft: 0.08, spread: 0.43 },
    { clumps: 4, strandsPerClump: 78,  baseFill: 0.46, widthPx: 1.9, wave: 0.052, tipStart: 0.68, rootSoft: 0.09, spread: 0.41 },
    { clumps: 3, strandsPerClump: 82,  baseFill: 0.42, widthPx: 1.85, wave: 0.062, tipStart: 0.65, rootSoft: 0.10, spread: 0.40 },
    { clumps: 5, strandsPerClump: 66,  baseFill: 0.38, widthPx: 1.75, wave: 0.048, tipStart: 0.66, rootSoft: 0.10, spread: 0.42 },
    { clumps: 2, strandsPerClump: 24,  baseFill: 0.0,  widthPx: 1.25, wave: 0.072, tipStart: 0.56, rootSoft: 0.12, spread: 0.36 },
    { clumps: 2, strandsPerClump: 20,  baseFill: 0.0,  widthPx: 1.10, wave: 0.085, tipStart: 0.50, rootSoft: 0.14, spread: 0.34 },
    { clumps: 6, strandsPerClump: 44,  baseFill: 0.0,  widthPx: 1.25, wave: 0.030, tipStart: 0.45, rootSoft: 0.22, spread: 0.45 },
  ];

  const colScale = colW / 128;

  for (let c = 0; c < columns; c++) {
    const spec = colSpecs[c];
    const xMinCol = Math.floor(c * colW);
    const xMaxCol = Math.floor((c + 1) * colW) - 1;
    const xMidCol = (xMinCol + xMaxCol) * 0.5;

    // Cohesive under-clump body fill for Tier 1 & Tier 2 columns so cards hold rich solid mass at all mip levels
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
          const uLocal = (x - cx) / Math.max(1, taperW); // -1..1 across clump
          const edge = 1 - smoothstep(0.52, 1.0, Math.abs(uLocal));
          const a = spec.baseFill * edge * rootEnv * tipEnv;
          if (a < 0.01) continue;
          const idx = y * size + x;
          accA[idx] = 1 - (1 - accA[idx]) * (1 - a);
          const w = a * 0.6;
          accLum[idx] += (0.76 - 0.14 * Math.abs(uLocal)) * w;
          accWarm[idx] += 0.5 * w;
          accNx[idx] += uLocal * 0.52 * w;
          accNy[idx] += -0.10 * w;
          accShift[idx] += 0.45 * w;
          accRough[idx] += 0.46 * w;
          accDepth[idx] += 0.55 * w;
          accW[idx] += w;
        }
      }
    }

    // Layered coherent hair clumps + individual tapered micro-strands
    for (let cl = 0; cl < spec.clumps; cl++) {
      const clFrac = (cl + 0.5) / spec.clumps;
      const clumpCenter = xMinCol + colW * (0.14 + 0.72 * clFrac) + (rand() - 0.5) * colW * 0.06;
      const clumpHalfW = (colW * spec.spread) / Math.max(1.2, spec.clumps * 0.58);
      const clumpFreq = 1.6 + rand() * 1.4;
      const clumpPhase = rand() * Math.PI * 2;
      const clumpAmp = colW * spec.wave * (0.65 + rand() * 0.6);
      const clumpLen = spec.tipStart + (1 - spec.tipStart) * (0.35 + rand() * 0.65);
      const clumpTone = 0.86 + rand() * 0.26;
      const clumpShift = 0.25 + rand() * 0.50;

      for (let st = 0; st < spec.strandsPerClump; st++) {
        // Depth layering: later strands sit on top of earlier ones (higher AO & slightly brighter specular)
        const depthLayer = st / Math.max(1, spec.strandsPerClump - 1);
        const offsetFrac = (rand() - 0.5) * 2; // -1..1 within clump
        const sLen = clamp(clumpLen * (0.74 + rand() * 0.30), 0.32, 0.995);
        const sRoot = c === 7 ? rand() * 0.18 : rand() * 0.07;
        const sWidth = Math.max(0.75, spec.widthPx * colScale * (0.65 + rand() * 0.75));
        const sWaveAmp = clumpAmp * (0.75 + rand() * 0.50);
        const sDrift = (rand() - 0.5) * clumpHalfW * 0.65;
        const sPhase = clumpPhase + (rand() - 0.5) * 0.65;
        const sLum = clamp(clumpTone * (0.72 + rand() * 0.42) * (0.74 + 0.32 * depthLayer), 0.38, 1.22);
        const sWarm = 0.25 + rand() * 0.55;
        const sShift = clamp(clumpShift + (rand() - 0.5) * 0.36, 0.05, 0.95);
        const sRough = clamp(0.30 + (1 - depthLayer) * 0.18 + (rand() - 0.5) * 0.10, 0.22, 0.62);

        const yStart = Math.floor(sRoot * size);
        const yEnd = Math.min(size - 1, Math.floor(sLen * size));
        for (let y = yStart; y <= yEnd; y++) {
          const v = y / (size - 1);
          const vNorm = (v - sRoot) / Math.max(0.05, sLen - sRoot);
          // Clump pinches smoothly toward a natural point at the tip
          const pinch = 1 - 0.72 * Math.pow(vNorm, 2.1);
          const rootFade = smoothstep(0.0, spec.rootSoft, vNorm);
          const tipFade = 1 - smoothstep(0.76, 1.0, vNorm);
          const wave = Math.sin(v * Math.PI * 2 * clumpFreq + sPhase) * sWaveAmp * (0.25 + 0.75 * vNorm);
          const cx = clumpCenter + offsetFrac * clumpHalfW * pinch + sDrift * vNorm + wave;
          const halfW = sWidth * (1 - 0.68 * Math.pow(vNorm, 2.4));
          const x0 = Math.max(xMinCol, Math.floor(cx - halfW - 1));
          const x1 = Math.min(xMaxCol, Math.ceil(cx + halfW + 1));

          for (let x = x0; x <= x1; x++) {
            const dx = (x - cx) / Math.max(0.55, halfW);
            const adx = Math.abs(dx);
            if (adx >= 1.0) continue;
            // Smooth cylindrical cross-section falloff
            const profile = Math.sqrt(Math.max(0, 1 - dx * dx));
            const a = clamp(profile * rootFade * tipFade * (0.78 + 0.22 * depthLayer), 0, 1);
            if (a < 0.015) continue;
            const idx = y * size + x;
            accA[idx] = 1 - (1 - accA[idx]) * (1 - a);
            const w = a * (0.45 + 0.95 * depthLayer);
            const strandNx = clamp(dx * 0.78 + offsetFrac * 0.24, -0.95, 0.95);
            accLum[idx] += sLum * w;
            accWarm[idx] += sWarm * w;
            accNx[idx] += strandNx * w;
            accNy[idx] += -0.14 * w; // cuticle shingle tilt toward tips
            accShift[idx] += sShift * w;
            accRough[idx] += sRough * w;
            accDepth[idx] += (0.48 + 0.52 * depthLayer) * w;
            accW[idx] += w;
          }
        }
      }
    }
  }

  // Finalize synchronized RGBA buffers — importantly, fill transparent gutter pixels with neutral
  // mid-strand RGB (NOT black 0,0,0) so hardware mipmaps never create dark grey halos around strands!
  for (let y = 0; y < size; y++) {
    const v = y / (size - 1);
    // Natural root-to-tip melanin gradient: shaded roots (0.64) -> rich body (1.0) -> subtle lit tip (1.08)
    const rootToTip = 0.64 + 0.36 * smoothstep(0.0, 0.28, v) + 0.08 * smoothstep(0.65, 1.0, v);
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const o = idx * 4;
      const w = accW[idx];
      const alpha = clamp(accA[idx], 0, 1);
      if (w > 1e-4) {
        const lum = clamp((accLum[idx] / w) * rootToTip * 0.88, 0.24, 1.04);
        const warm = accWarm[idx] / w; // 0..1 subtle natural warm/cool fiber diversity
        const ao = clamp(accDepth[idx] / w, 0.42, 1.0);
        const r = clamp(lum * (0.96 + 0.08 * warm) * (0.78 + 0.22 * ao), 0, 1);
        const g = clamp(lum * (0.95 + 0.04 * warm) * (0.76 + 0.24 * ao), 0, 1);
        const b = clamp(lum * (0.98 - 0.06 * warm) * (0.74 + 0.26 * ao), 0, 1);
        albedoPx[o] = Math.round(r * 255);
        albedoPx[o + 1] = Math.round(g * 255);
        albedoPx[o + 2] = Math.round(b * 255);
        // Coverage boost keeps hair dense and lush under linear mipmapping
        albedoPx[o + 3] = Math.round(clamp(Math.pow(alpha, 0.78), 0, 1) * 255);

        const nx = clamp(accNx[idx] / w, -0.95, 0.95);
        const ny = clamp(accNy[idx] / w, -0.5, 0.5);
        const nz = Math.sqrt(Math.max(0.08, 1 - nx * nx - ny * ny));
        normalPx[o] = Math.round((nx * 0.5 + 0.5) * 255);
        normalPx[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        normalPx[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        normalPx[o + 3] = 255;

        propPx[o] = Math.round(clamp(accShift[idx] / w, 0, 1) * 255);
        propPx[o + 1] = Math.round(clamp(accRough[idx] / w, 0.2, 0.7) * 255);
        propPx[o + 2] = Math.round(ao * 255);
        propPx[o + 3] = 255;
      } else {
        // Non-black dilated gutter value eliminates dark/grey bilinear filtering fringes
        const gVal = Math.round(clamp(0.62 * rootToTip, 0.28, 0.76) * 255);
        albedoPx[o] = gVal;
        albedoPx[o + 1] = gVal;
        albedoPx[o + 2] = gVal;
        albedoPx[o + 3] = 0;

        normalPx[o] = 128; normalPx[o + 1] = 116; normalPx[o + 2] = 255; normalPx[o + 3] = 255;
        propPx[o] = 128; propPx[o + 1] = 110; propPx[o + 2] = 180; propPx[o + 3] = 255;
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

// ── 2. Dual-Lobe Marschner / Kajiya-Kay Anisotropic Hair Material ──────────────────────────────────────────────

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
 * Create a production AAA anisotropic hair material with dual-lobe Kajiya-Kay / Marschner-inspired
 * specular sheen (shifted white primary cuticle reflection + warm colored secondary internal scatter +
 * translucent rim backlight) and per-strand normal/shift/AO modulation. Safe on both WebGL and WebGPU.
 */
export function createAaaHairMaterial(opts: AaaHairMaterialOpts): THREE.MeshPhysicalMaterial {
  const atlas = getAaaHairAtlas(1024);
  const base = new THREE.Color(opts.color || '#2d2520');
  const soft = opts.mode === 'soft_blend';

  // Compute warm secondary scatter tint (TRT internal reflection shifts hair subtly warmer in linear space)
  const hsl = { h: 0, s: 0, l: 0 };
  base.getHSL(hsl);
  const trtTint = new THREE.Color().setHSL(
    (hsl.h + 0.016) % 1,
    Math.min(1, hsl.s * 1.18 + 0.08),
    clamp(hsl.l * 1.35 + 0.055, 0.10, 0.46),
  );

  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xffffff), // actual melanin tint lives in vertexColors (root->mid->tip + jitter)
    map: atlas.albedoMap,
    normalMap: atlas.normalMap,
    normalScale: new THREE.Vector2(0.72, 0.72),
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.58,
    metalness: 0.0,
    envMapIntensity: 0.25,
    specularIntensity: 0.16,
    specularColor: new THREE.Color(0xe8dfd8),
    sheen: 0.06,
    sheenRoughness: 0.58,
    sheenColor: trtTint,
    ...(soft
      ? { transparent: true, depthWrite: false, alphaTest: 0.02, opacity: 0.76 }
      : { alphaTest: 0.28, alphaToCoverage: true }),
  });

  // WebGL dual-lobe Kajiya-Kay / Marschner hair specular + subtle rim scatter calibrated in linear HDR space
  // (Prevents bright silver/white blowouts on dark hair while preserving silky brunette/blonde anisotropic sheen!)
  mat.userData.hairPropMap = { value: atlas.propMap };
  mat.userData.hairTrtColor = { value: trtTint };
  mat.customProgramCacheKey = () => `plajah_aaa_hair_v2_${soft ? 'soft' : 'cut'}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHairPropMap = mat.userData.hairPropMap;
    shader.uniforms.uHairTrtColor = mat.userData.hairTrtColor;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
varying vec2 vHairUv;
varying vec3 vHairViewPos;
varying vec3 vHairBitangent;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vHairUv = uv;
// Approximate strand tangent along -Y / surface tangent for Kajiya-Kay specular highlight band
vec3 hairDown = normalize(vec3(0.0, -1.0, 0.0) - normal * dot(vec3(0.0, -1.0, 0.0), normal) + vec3(0.0001, 0.0, 0.0));
vHairBitangent = normalize(normalMatrix * hairDown);`)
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
  float dirAtten = smoothstep(-1.0, 0.0, dotTH);
  return dirAtten * pow(sinTH, exponent);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 hairProp = texture2D(uHairPropMap, vHairUv).rgb;
// Inter-strand crevice occlusion darkens grooves between micro-locks for rich 3D clump depth
diffuseColor.rgb *= mix(0.66, 1.02, hairProp.b);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(mix(0.46, 0.68, texture2D(uHairPropMap, vHairUv).g), 0.38, 0.76);`)
      .replace('#include <opaque_fragment>', `
{
  vec3 hProp = texture2D(uHairPropMap, vHairUv).rgb;
  vec3 Vh = normalize(vHairViewPos);
  vec3 Nh = normalize(normal);
  vec3 Th = normalize(vHairBitangent);
  float shiftNoise = (hProp.r - 0.5) * 0.24;
  // Primary cuticle lobe (R): subtle crisp reflection shifted toward tips
  vec3 T1 = normalize(Th + Nh * (-0.08 + shiftNoise));
  // Secondary internal-scatter lobe (TRT): warm colored hair sheen shifted toward roots
  vec3 T2 = normalize(Th + Nh * (0.12 + shiftNoise * 1.30));
  vec3 keyL = normalize(vec3(0.42, 0.74, 0.54));
  vec3 fillL = normalize(vec3(-0.55, 0.35, 0.45));
  float keyGate = smoothstep(-0.08, 0.65, dot(Nh, keyL));
  float fillGate = smoothstep(-0.15, 0.60, dot(Nh, fillL));
  float specR = plajahKajiyaSpec(T1, Vh, keyL, 78.0) * 0.068 * keyGate + plajahKajiyaSpec(T1, Vh, fillL, 60.0) * 0.022 * fillGate;
  float specTRT = plajahKajiyaSpec(T2, Vh, keyL, 26.0) * 0.22 * keyGate + plajahKajiyaSpec(T2, Vh, fillL, 20.0) * 0.075 * fillGate;
  float rim = pow(1.0 - clamp(abs(dot(Nh, Vh)), 0.0, 1.0), 3.0) * 0.085 * keyGate;
  float tipMask = smoothstep(0.08, 0.38, vHairUv.y);
  outgoingLight += (vec3(1.0, 0.96, 0.92) * specR + uHairTrtColor * (specTRT + rim)) * tipMask * hProp.b;
}
#include <opaque_fragment>`);
  };

  return mat;
}

// ── 3. Volumetric 3-Vertex Curved Cross-Section Hair Card Geometry ────────────────────────────────────────────

/**
 * Build a skinned `THREE.BufferGeometry` of 3-vertex-wide arched hair cards (`left -- center ridge -- right`)
 * with cylindrical normals, root-to-tip melanin + AO vertex colors, and 8-column atlas UV assignment.
 */
export function buildCurvedHairCardsGeometry(
  guides: CurvedHairCardGuide[],
  palette: { root: THREE.Color; mid: THREE.Color; tip: THREE.Color },
  columns = 8,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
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
    const archRatio = g.arch ?? 0.22;
    const jitter = g.toneJitter ?? 1.0;
    const rootAo = g.rootAo ?? 0.62;
    const tipTaper = g.tipTaper ?? 0.32;

    // Cumulative arc length along the guide for distortion-free V UVs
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
      const fnx = f[0] / fl, fny = f[1] / fl, fnz = f[2] / fl;

      // Tangent along strand
      const pPrev = g.points[Math.max(0, i - 1)];
      const pNext = g.points[Math.min(nPts - 1, i + 1)];
      let tx = pNext[0] - pPrev[0], ty = pNext[1] - pPrev[1], tz = pNext[2] - pPrev[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;

      // Side vector = cross(tangent, facing)
      let sx = ty * fnz - tz * fny;
      let sy = tz * fnx - tx * fnz;
      let sz = tx * fny - ty * fnx;
      const sl = Math.hypot(sx, sy, sz);
      if (sl > 1e-5) { sx /= sl; sy /= sl; sz /= sl; }
      else { sx = 1; sy = 0; sz = 0; }

      const v = arcLen[i] / totalLen;
      // Natural ribbon width profile: softly tapered at scalp part insertion, full mid-shaft, tapered tip
      const rootPinch = 0.54 + 0.46 * smoothstep(0.0, 0.22, v);
      const tipPinch = 1 - (1 - tipTaper) * Math.pow(v, 2.2);
      const halfW = g.width * 0.5 * rootPinch * tipPinch;
      const ridgeOut = halfW * archRatio * (1 - 0.4 * v);

      // Left, Center Ridge, Right positions (cylindrical arch cross-section!)
      const lx = p[0] - sx * halfW, ly = p[1] - sy * halfW, lz = p[2] - sz * halfW;
      const mx = p[0] + fnx * ridgeOut, my = p[1] + fny * ridgeOut, mz = p[2] + fnz * ridgeOut;
      const rx = p[0] + sx * halfW, ry = p[1] + sy * halfW, rz = p[2] + sz * halfW;

      // Cylindrical normals tilted ±36° at card edges so light wraps smoothly around every lock
      const tilt = 0.58;
      const nlx = fnx - sx * tilt, nly = fny - sy * tilt, nlz = fnz - sz * tilt;
      const nll = Math.hypot(nlx, nly, nlz) || 1;
      const nrx = fnx + sx * tilt, nry = fny + sy * tilt, nrz = fnz + sz * tilt;
      const nrl = Math.hypot(nrx, nry, nrz) || 1;

      // Root -> mid -> tip melanin color + scalp AO + subtle card edge darkening
      if (v < 0.35) {
        cTmp.copy(palette.root).lerp(palette.mid, smoothstep(0.0, 0.35, v));
      } else {
        cTmp.copy(palette.mid).lerp(palette.tip, smoothstep(0.35, 1.0, v));
      }
      const ao = rootAo + (1 - rootAo) * smoothstep(0.0, 0.32, v);
      const cr = clamp(cTmp.r * jitter * ao, 0, 1.3);
      const cg = clamp(cTmp.g * jitter * ao, 0, 1.3);
      const cb = clamp(cTmp.b * jitter * ao, 0, 1.3);

      // Left edge vertex (slightly shaded for roundness)
      pos.push(lx, ly, lz);
      nor.push(nlx / nll, nly / nll, nlz / nll);
      uv.push(u0, v);
      col.push(cr * 0.88, cg * 0.88, cb * 0.88);

      // Center ridge vertex (catches primary specular highlight)
      pos.push(mx, my, mz);
      nor.push(fnx, fny, fnz);
      uv.push(uMid, v);
      col.push(cr, cg, cb);

      // Right edge vertex
      pos.push(rx, ry, rz);
      nor.push(nrx / nrl, nry / nrl, nrz / nrl);
      uv.push(u1, v);
      col.push(cr * 0.88, cg * 0.88, cb * 0.88);
    }

    for (let i = 0; i < nPts - 1; i++) {
      const r0 = baseVert + i * 3;
      const r1 = baseVert + (i + 1) * 3;
      // Left quad (r0, r0+1, r1, r1+1)
      idx.push(r0, r1, r0 + 1, r0 + 1, r1, r1 + 1);
      // Right quad (r0+1, r0+2, r1+1, r1+2)
      idx.push(r0 + 1, r1 + 1, r0 + 2, r0 + 2, r1 + 1, r1 + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  return geo;
}

// ── 4. Sheet-Driven Multi-Tier Grooming Generator ──────────────────────────────────────────────────────────────

/** Build default `HairSheetProfile` from a catalog `HairStyle` + base color when no sheet profile was supplied. */
export function defaultProfileForStyle(style: HairStyle, baseHex: string): HairSheetProfile {
  const s = style.strands;
  const base = new THREE.Color(baseHex || '#2d2520');
  const root = base.clone().multiplyScalar(0.68);
  const tip = base.clone().offsetHSL(0.008, 0.04, 0.06);
  const halfUp = s?.from === 'back' || style.id === 'halfUpWaves';
  const lengthM = s?.length ?? 0.22;
  const lenRatio = clamp(0.08 + lengthM * 0.65, 0.10, 0.48);
  return {
    partPosition: style.id === 'sidepart' ? -0.35 : halfUp ? 0.16 : 0.12,
    crownLiftM: halfUp ? 0.014 : 0.012 + (style.shell?.volume ?? 0.15) * 0.018,
    templeVolumeM: halfUp ? 0.014 : 0.016,
    backVolumeM: halfUp ? 0.022 : 0.018,
    leftLengthRatio: lenRatio,
    rightLengthRatio: lenRatio,
    backLengthRatio: lenRatio,
    waveAmplitude: clamp((s?.wave ?? 0.35) * 0.65, 0.05, 0.85),
    waveFrequency: (s?.wave ?? 0.35) > 0.6 ? 3.2 : 2.1,
    bangsCoverage: s?.bangs ? 0.72 : 0.0,
    halfUpGather: halfUp,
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
 * Generate a complete 3-tier volumetric hair groom (parted crown volume + sculpted temple/shoulder
 * waves + soft feathered hairline baby-hair + wispy outer flyaways) conformed to the avatar's exact
 * scalp ellipsoid, shoulders, and optional `HairSheetProfile` measured from the uploaded character sheet.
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
  const prof = profileIn ?? defaultProfileForStyle(style, color);
  const H = map.head;
  const coreGuides: CurvedHairCardGuide[] = [];
  const softGuides: CurvedHairCardGuide[] = [];

  const midCol = new THREE.Color(prof.midHex || color || '#2d2520');
  const rootCol = new THREE.Color(prof.rootHex || color || '#2d2520').lerp(midCol.clone().multiplyScalar(0.65), 0.35);
  const tipCol = new THREE.Color(prof.tipHex || color || '#2d2520');
  const palette = { root: rootCol, mid: midCol, tip: tipCol };

  let seed = 7919;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  const onScalp = (a: number, e: number, lift: number): V3 => {
    const d: V3 = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
    return snap(
      [
        scalp.centre[0] + d[0] * scalp.radii[0],
        scalp.centre[1] + d[1] * scalp.radii[1],
        scalp.centre[2] + d[2] * scalp.radii[2],
      ],
      lift,
    ).p;
  };

  // Convert normalized sheet length ratio into metres below the ears/nape
  const bodyH = Math.max(1.45, H.crown + 0.02);
  const leftDropM = clamp((prof.leftLengthRatio - 0.10) * bodyH, 0.06, 0.56);
  const rightDropM = clamp((prof.rightLengthRatio - 0.10) * bodyH, 0.06, 0.56);
  const backDropM = clamp((prof.backLengthRatio - 0.10) * bodyH, 0.08, 0.60);
  const partAz = clamp(prof.partPosition * 0.55, -0.55, 0.55); // radians around +Z forehead
  const waveAmpM = 0.004 + prof.waveAmplitude * 0.017;
  const waveFreq = clamp(prof.waveFrequency, 1.4, 5.2);

  // Helper: smoothly drape a lock vertically downward under gravity with natural S-wave & shoulder clearance
  // (NO cumulative outward push — keeps hair hugging the shoulders naturally instead of flaring into a tent!)
  const appendHang = (
    points: V3[],
    facing: V3[],
    aHang: number,
    dropM: number,
    outPadM: number,
    phase: number,
    ampScale = 1.0,
  ) => {
    const start = points[points.length - 1];
    const outX = Math.sin(aHang), outZ = Math.cos(aHang);
    const steps = Math.max(6, Math.min(18, Math.round(dropM / 0.022)));
    const shoulderY = H.chinY - 0.075;
    // Anchor drape around a gentle vertical plumb line offset slightly outward from the ear/nape
    const baseX = start[0] + outX * outPadM * 0.55;
    const baseZ = start[2] + outZ * outPadM * (outZ < 0 ? 0.65 : 0.35);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const nextY = start[1] - dropM * t;
      // Gentle shoulder drape bulge only right over the trapezius/collarbone, then soft inward tip curl
      const shoulderBump = nextY < shoulderY + 0.03 && nextY > shoulderY - 0.12
        ? 0.014 * Math.sin(clamp((shoulderY + 0.03 - nextY) / 0.15, 0, 1) * Math.PI)
        : 0;
      const tipInwardCurl = -0.012 * t * t;
      const radialDrift = shoulderBump + tipInwardCurl;
      const wave = Math.sin(t * Math.PI * 2 * waveFreq + phase) * waveAmpM * ampScale * (0.25 + 0.75 * t);
      const waveDepth = Math.cos(t * Math.PI * 2 * waveFreq + phase) * waveAmpM * 0.40 * ampScale * t;
      let p: V3 = [
        baseX + outX * radialDrift - outZ * wave * 0.52,
        nextY,
        baseZ + outZ * radialDrift + outX * wave * 0.38 + waveDepth * 0.30,
      ];
      // Enforce smooth radial clearance around neck/collarbone so locks rest gracefully outside the collar
      const rx = p[0] - H.centre.x, rz = p[2] - H.centre.z;
      const rHoriz = Math.hypot(rx, rz);
      const minNeckR = nextY < H.chinY - 0.02 ? 0.092 : 0.082;
      if (rHoriz > 1e-4 && rHoriz < minNeckR && nextY < H.chinY + 0.01) {
        const s = minNeckR / rHoriz;
        p = [H.centre.x + rx * s, p[1], H.centre.z + rz * s];
      }
      const fn = [p[0] - scalp.centre[0], (p[1] - scalp.centre[1]) * 0.18, p[2] - scalp.centre[2]];
      const fl = Math.hypot(fn[0], fn[1], fn[2]) || 1;
      points.push(p);
      facing.push([fn[0] / fl, fn[1] / fl, fn[2] / fl]);
    }
  };

  // ── TIER 1: Dense Inner Volume Clumps (Back & Sides) — forms solid lush silhouette with zero gaps ──
  const innerCount = Math.max(46, Math.round((style.strands?.count ?? 44) * 1.15));
  for (let k = 0; k < innerCount; k++) {
    const frac = (k + 0.5) / innerCount;
    // Distribute around the entire rear & side perimeter from temples (`|a| >= 0.72`) around the back (`±π`)
    const sideSign = k % 2 === 0 ? 1 : -1;
    const minFrontA = prof.halfUpGather ? 0.92 : 0.68;
    const a0 = sideSign * (minFrontA + (Math.PI - minFrontA) * Math.pow(frac, 0.88) + (rand() - 0.5) * 0.14);
    const front = Math.cos(a0);
    const e0 = 0.20 + 0.88 * Math.sqrt(rand()); // root height from temple up toward crown
    const eHang = -0.34 - 0.22 * Math.max(0, -front);
    // Sweep upper side hair gently behind shoulders if halfUpGather, or frame shoulders if loose
    let aHang = a0;
    if (prof.halfUpGather) {
      const an = Math.atan2(Math.sin(a0), Math.cos(a0));
      aHang = a0 + ((an >= 0 ? Math.PI : -Math.PI) - an) * 0.20;
    } else if (front > 0) {
      aHang = a0 + sideSign * 0.18 * front;
    }
    const baseLift = 0.004 + (front < 0 ? prof.backVolumeM * 0.45 : prof.templeVolumeM * 0.45) * (0.4 + 0.6 * (1 - frac));
    const points: V3[] = [], facing: V3[] = [];
    const over = 6;
    for (let i = 0; i <= over; i++) {
      const t = i / over;
      const p = onScalp(a0 + (aHang - a0) * t, e0 + (eHang - e0) * t, baseLift + 0.004 * Math.sin(t * Math.PI));
      const fn = [p[0] - scalp.centre[0], p[1] - scalp.centre[1], p[2] - scalp.centre[2]];
      const fl = Math.hypot(fn[0], fn[1], fn[2]) || 1;
      points.push(p);
      facing.push([fn[0] / fl, fn[1] / fl, fn[2] / fl]);
    }
    const targetDrop = front < -0.35 ? backDropM : (sideSign > 0 ? leftDropM : rightDropM);
    appendHang(points, facing, aHang, targetDrop * (0.86 + rand() * 0.24), 0.006, k * 1.13, 0.72);
    coreGuides.push({
      points,
      facing,
      width: 0.044 + rand() * 0.014,
      arch: 0.24,
      column: k % 2, // Tier 1 dense cohesive clump columns (0, 1)
      toneJitter: 0.88 + rand() * 0.16,
      rootAo: 0.48,
      tipTaper: 0.36,
    });
  }

  // ── TIER 2: Sculpted Crown & Temple Cap (swept-back half-up OR crisp parted crown — zero bald gap!) ──
  // Only build full top-crown sweep cards when scalp hair isn't already baked into a full turntable texture.
  if (!paintedScalp && prof.halfUpGather) {
    // True swept-back half-up crown (matches reference sheets like Rhea: smooth swept forehead hairline
    // arching UP and BACK over the skull dome into the rear half-up gather — ZERO center part V-gap!)
    const sweepCount = 62;
    const norm3 = (v: V3): V3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    for (let k = 0; k < sweepCount; k++) {
      const frac = (k + 0.5) / sweepCount; // 0..1 left temple -> forehead center -> right temple
      const u = frac * 2 - 1;              // -1..+1
      const absU = Math.abs(u);
      const sideSign = u >= 0 ? 1 : -1;
      // Curved human forehead hairline: slightly higher at center forehead, dipping smoothly at temples
      const a0 = u * 1.18 + (rand() - 0.5) * 0.05;
      const e0 = 0.56 - 0.28 * Math.pow(absU, 1.55) + (rand() - 0.5) * 0.03;
      const dStart: V3 = [Math.sin(a0) * Math.cos(e0), Math.sin(e0), Math.cos(a0) * Math.cos(e0)];
      // Crown apex control point sweeps straight up-and-back over the skull dome
      const dMid = norm3([
        Math.sin(a0) * (0.48 + 0.35 * absU),
        0.96 - 0.52 * absU * absU,
        0.16 - 0.25 * absU,
      ]);
      // Converge cleanly into the rear half-up gather behind the crown (aEnd near ±π)
      const aEnd = sideSign * (Math.PI - 0.14 - absU * 0.58 - rand() * 0.14);
      const eEnd = 0.08 - absU * 0.34 - rand() * 0.12;
      const dEnd: V3 = [Math.sin(aEnd) * Math.cos(eEnd), Math.sin(eEnd), Math.cos(aEnd) * Math.cos(eEnd)];
      const liftPeak = clamp(prof.crownLiftM, 0.010, 0.034) * (1.05 - 0.35 * absU) + rand() * 0.003;

      const points: V3[] = [], facing: V3[] = [];
      const segs = 9;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const s = t * t * (3 - 2 * t);
        const dir = norm3([
          (1 - s) * (1 - s) * dStart[0] + 2 * (1 - s) * s * dMid[0] + s * s * dEnd[0],
          (1 - s) * (1 - s) * dStart[1] + 2 * (1 - s) * s * dMid[1] + s * s * dEnd[1],
          (1 - s) * (1 - s) * dStart[2] + 2 * (1 - s) * s * dMid[2] + s * s * dEnd[2],
        ]);
        const lift = 0.0012 + Math.sin(Math.pow(t, 0.72) * Math.PI) * liftPeak + t * 0.005;
        const p = snap(
          [
            scalp.centre[0] + dir[0] * scalp.radii[0],
            scalp.centre[1] + dir[1] * scalp.radii[1],
            scalp.centre[2] + dir[2] * scalp.radii[2],
          ],
          lift,
        ).p;
        points.push(p);
        facing.push(dir);
      }

      // Cascade smoothly from the rear half-up gather down into the back/shoulder waves
      const drop = backDropM * (0.72 + 0.28 * (1 - absU * 0.5)) * (0.85 + rand() * 0.25);
      appendHang(points, facing, aEnd, drop, 0.010, k * 0.83, 1.0);

      coreGuides.push({
        points,
        facing,
        width: 0.036 + rand() * 0.012,
        arch: 0.22,
        column: absU < 0.45 ? (k % 2) : (2 + (k % 3)), // dense Tier 1 core over crown, sculpted Tier 2 on temples
        toneJitter: 0.90 + rand() * 0.18,
        rootAo: 0.54,
        tipTaper: 0.28,
      });
    }
  } else if (!paintedScalp) {
    const crownCount = 58;
    for (let k = 0; k < crownCount; k++) {
      const frac = (k + 0.5) / crownCount;
      // Roots fan along the natural part line from front hairline (`e = 0.68`) back over the crown (`e = 1.38`)
      const sideSign = k % 2 === 0 ? 1 : -1;
      // Split volume snugly along partAz (slight root overlap creates a tight natural 1-2 mm part with ZERO bald V-gap!)
      const alongPart = frac; // 0 = front hairline near forehead, 1 = rear crown whorl
      const aRoot = partAz + sideSign * (-0.012 + 0.022 * alongPart) + (rand() - 0.5) * 0.024;
      const eRoot = 0.56 + alongPart * 0.80;
      // Sweep over the crown arch down around the temples & ears toward the gather/drape line
      const aMid = sideSign * (0.82 + alongPart * 1.45 + (rand() - 0.5) * 0.14);
      const aEnd = sideSign * (0.95 + alongPart * 1.75 + (rand() - 0.5) * 0.18);
      const eEnd = -0.30 - alongPart * 0.20;
      const liftPeak = clamp(prof.crownLiftM, 0.007, 0.032) * (0.68 + 0.28 * (1 - alongPart * 0.45)) + rand() * 0.002;

      const points: V3[] = [], facing: V3[] = [];
      const segs = 8;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const s = t * t * (3 - 2 * t);
        // Quadratic Bezier angle sweep: hugs the scalp tightly at the part line, smoothly arches over the temple
        const aCur = (1 - s) * (1 - s) * aRoot + 2 * (1 - s) * s * aMid + s * s * aEnd;
        const crownArch = Math.sin(t * Math.PI) * 0.14 * (1 - alongPart * 0.5);
        const eCur = clamp(eRoot + (eEnd - eRoot) * s + crownArch, -0.55, Math.PI * 0.48);
        const lift = 0.001 + smoothstep(0.06, 0.55, t) * Math.sin(Math.pow(t, 0.72) * Math.PI) * liftPeak + t * 0.003;
        const p = onScalp(aCur, eCur, lift);
        const fn = [p[0] - scalp.centre[0], (p[1] - scalp.centre[1]) * 0.82, p[2] - scalp.centre[2]];
        const fl = Math.hypot(fn[0], fn[1], fn[2]) || 1;
        points.push(p);
        facing.push([fn[0] / fl, fn[1] / fl, fn[2] / fl]);
      }

      // Outer crown cards cascade into shoulder waves so the top seamlessly connects to the flowing lower hair!
      const drop = (sideSign > 0 ? leftDropM : rightDropM) * (0.65 + 0.35 * alongPart) * (0.85 + rand() * 0.25);
      appendHang(points, facing, aEnd, drop, 0.010, k * 0.77, 1.0);

      coreGuides.push({
        points,
        facing,
        width: 0.032 + rand() * 0.012,
        arch: 0.20,
        column: alongPart < 0.25 ? (2 + (k % 2)) : (k % 3 === 0 ? 1 : 2 + (k % 3)), // dense Tier 1/2
        toneJitter: 0.92 + rand() * 0.18,
        rootAo: 0.56,
        tipTaper: 0.28,
      });
    }
  } else {
    // Photo-painted scalp: add subtle behind-the-hairline temple/occipital sweeps matching the sheet's lift
    const templeCount = 34;
    for (let k = 0; k < templeCount; k++) {
      const sideSign = k % 2 === 0 ? 1 : -1;
      const frac = Math.floor(k / 2) / Math.max(1, Math.floor(templeCount / 2) - 1);
      const a0 = sideSign * (0.82 + frac * 0.75 + (rand() - 0.5) * 0.08);
      const eStart = 0.22 + (1 - frac) * 0.52 + (rand() - 0.5) * 0.05;
      const aEnd = sideSign * (Math.PI - 0.22 - rand() * 0.38);
      const eEnd = -0.22 - rand() * 0.22;
      const points: V3[] = [], facing: V3[] = [];
      for (let i = 0; i <= 7; i++) {
        const t = i / 7;
        const s = t * t * (3 - 2 * t);
        const p = onScalp(a0 + (aEnd - a0) * s, eStart + (eEnd - eStart) * (t * t * 0.65 + t * 0.35), 0.003 + Math.sin(t * Math.PI) * 0.006 + t * 0.004);
        const fn = [p[0] - scalp.centre[0], (p[1] - scalp.centre[1]) * 0.62, p[2] - scalp.centre[2] - 0.015];
        const fl = Math.hypot(fn[0], fn[1], fn[2]) || 1;
        points.push(p);
        facing.push([fn[0] / fl, fn[1] / fl, fn[2] / fl]);
      }
      appendHang(points, facing, aEnd, backDropM * (0.65 + rand() * 0.3), 0.008, k * 0.9, 0.9);
      coreGuides.push({
        points,
        facing,
        width: 0.030 + rand() * 0.010,
        arch: 0.20,
        column: 2 + (k % 3),
        toneJitter: 0.90 + rand() * 0.18,
        rootAo: 0.58,
        tipTaper: 0.30,
      });
    }
  }

  // ── TIER 2B: Sculpted Mid-Detail Flowing Outer Locks (defines the signature wave & shoulder framing!) ──
  const midLockCount = Math.max(40, Math.round((style.strands?.count ?? 44) * 0.95));
  for (let k = 0; k < midLockCount; k++) {
    const frac = (k + 0.5) / midLockCount;
    const sideSign = k % 2 === 0 ? 1 : -1;
    const minA = prof.halfUpGather ? 0.78 : 0.56;
    const a0 = sideSign * (minA + (Math.PI - minA) * frac + (rand() - 0.5) * 0.14);
    const front = Math.cos(a0);
    const e0 = 0.28 + 0.68 * rand();
    const eHang = -0.32 - 0.22 * Math.max(0, -front);
    const aHang = prof.halfUpGather
      ? a0 + (sideSign * Math.PI - a0) * 0.16
      : (front > 0 ? a0 + sideSign * 0.12 * front : a0);
    const outerLift = 0.008 + (front < 0 ? prof.backVolumeM * 0.65 : prof.templeVolumeM * 0.65) * (0.5 + 0.5 * rand());
    const points: V3[] = [], facing: V3[] = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const p = onScalp(a0 + (aHang - a0) * t, e0 + (eHang - e0) * t, outerLift + 0.004 * Math.sin(t * Math.PI));
      const fn = [p[0] - scalp.centre[0], p[1] - scalp.centre[1], p[2] - scalp.centre[2]];
      const fl = Math.hypot(fn[0], fn[1], fn[2]) || 1;
      points.push(p);
      facing.push([fn[0] / fl, fn[1] / fl, fn[2] / fl]);
    }
    const targetDrop = front < -0.35 ? backDropM : (sideSign > 0 ? leftDropM : rightDropM);
    appendHang(points, facing, aHang, targetDrop * (0.82 + rand() * 0.30), 0.011, k * 1.47, 1.15);
    coreGuides.push({
      points,
      facing,
      width: 0.028 + rand() * 0.012,
      arch: 0.22,
      column: 2 + (k % 3), // Tier 2 sculpted locks (2, 3, 4)
      toneJitter: 0.90 + rand() * 0.22,
      rootAo: 0.64,
      tipTaper: 0.24,
    });
  }

  // ── TIER 2C: Optional Sheet-Matched Bangs / Fringe ──
  if (prof.bangsCoverage >= 0.30 && !paintedScalp) {
    const bangCount = Math.round(12 + prof.bangsCoverage * 18);
    for (let k = 0; k < bangCount; k++) {
      const u = (k + 0.5) / bangCount; // 0..1 across forehead
      const a0 = (u * 2 - 1) * 0.72 + (rand() - 0.5) * 0.06;
      const sweepDir = a0 >= partAz ? 1 : -1;
      const curtain = prof.bangsCoverage < 0.65 ? sweepDir * 0.26 : sweepDir * 0.06;
      const eStart = 0.66 + (rand() - 0.5) * 0.06;
      const eEnd = 0.28 + (1 - prof.bangsCoverage) * 0.16 + (rand() - 0.5) * 0.05;
      const points: V3[] = [], facing: V3[] = [];
      for (let i = 0; i <= 5; i++) {
        const t = i / 5;
        const p = onScalp(a0 + curtain * t * t, eStart + (eEnd - eStart) * t, 0.005 + Math.sin(t * Math.PI) * 0.009 + t * 0.005);
        const fn = [p[0] - scalp.centre[0], p[1] - scalp.centre[1], p[2] - scalp.centre[2]];
        const fl = Math.hypot(fn[0], fn[1], fn[2]) || 1;
        points.push(p);
        facing.push([fn[0] / fl, fn[1] / fl, fn[2] / fl]);
      }
      coreGuides.push({
        points,
        facing,
        width: 0.020 + rand() * 0.008,
        arch: 0.18,
        column: 2 + (k % 3),
        toneJitter: 0.94 + rand() * 0.14,
        rootAo: 0.68,
        tipTaper: 0.25,
      });
    }
  }

  // ── TIER 3 & 4 (Soft Alpha-Blended): Feathered Hairline Baby-Hair + Silky Outer Flyaway Wisps ──
  // Baby-hair hairline transition along forehead & temples completely dissolves any polygonal scalp edge!
  if (!paintedScalp) {
    const babyCount = 24;
    for (let k = 0; k < babyCount; k++) {
      const frac = (k + 0.5) / babyCount;
      const a0 = (frac * 2 - 1) * (prof.halfUpGather ? 1.02 : 1.12) + (rand() - 0.5) * 0.04;
      const sideSign = a0 >= partAz ? 1 : -1;
      const absA = Math.abs(a0);
      // Follow natural curved human hairline tucked cleanly at the crown/temple edge (sweeps upward/back into hair mass)
      const eHairline = 0.58 - (prof.halfUpGather ? 0.16 : 0.22) * Math.pow(absA / 1.15, 1.5) + (rand() - 0.5) * 0.02;
      const aEnd = a0 + sideSign * (prof.halfUpGather ? (0.34 + 0.18 * rand()) : (0.26 + 0.20 * rand()));
      const eEnd = eHairline + (prof.halfUpGather ? 0.20 : 0.16 * (1 - absA / 1.35) - 0.10 * (absA / 1.2));
      const points: V3[] = [], facing: V3[] = [];
      for (let i = 0; i <= 4; i++) {
        const t = i / 4;
        const p = onScalp(a0 + (aEnd - a0) * t, eHairline + (eEnd - eHairline) * t, 0.001 + t * 0.003);
        const fn = [p[0] - scalp.centre[0], p[1] - scalp.centre[1], p[2] - scalp.centre[2]];
        const fl = Math.hypot(fn[0], fn[1], fn[2]) || 1;
        points.push(p);
        facing.push([fn[0] / fl, fn[1] / fl, fn[2] / fl]);
      }
      softGuides.push({
        points,
        facing,
        width: 0.015 + rand() * 0.006,
        arch: 0.08,
        column: 7, // Tier 4 soft feathered hairline baby-hair column!
        toneJitter: 0.85 + rand() * 0.12,
        rootAo: 0.58,
        tipTaper: 0.40,
      });
    }
  }

  // Silky outer flyaway & rim breakup wisps (catch dual-lobe rim light around silhouette!)
  const wispCount = 26;
  for (let k = 0; k < wispCount; k++) {
    const sideSign = k % 2 === 0 ? 1 : -1;
    const frac = (k + 0.5) / wispCount;
    const a0 = sideSign * (0.66 + (Math.PI - 0.66) * frac + (rand() - 0.5) * 0.18);
    const front = Math.cos(a0);
    const e0 = 0.32 + 0.55 * rand();
    const eHang = -0.30 - 0.20 * Math.max(0, -front);
    const aHang = prof.halfUpGather ? a0 + (sideSign * Math.PI - a0) * 0.14 : a0;
    const lift = 0.012 + (front < 0 ? prof.backVolumeM : prof.templeVolumeM) * 0.72;
    const points: V3[] = [], facing: V3[] = [];
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      const p = onScalp(a0 + (aHang - a0) * t, e0 + (eHang - e0) * t, lift + 0.004 * Math.sin(t * Math.PI));
      const fn = [p[0] - scalp.centre[0], p[1] - scalp.centre[1], p[2] - scalp.centre[2]];
      const fl = Math.hypot(fn[0], fn[1], fn[2]) || 1;
      points.push(p);
      facing.push([fn[0] / fl, fn[1] / fl, fn[2] / fl]);
    }
    const targetDrop = front < -0.35 ? backDropM : (sideSign > 0 ? leftDropM : rightDropM);
    appendHang(points, facing, aHang, targetDrop * (0.78 + rand() * 0.34), 0.015, k * 2.1, 1.35);
    softGuides.push({
      points,
      facing,
      width: 0.020 + rand() * 0.010,
      arch: 0.18,
      column: 5 + (k % 2), // Tier 3 delicate breakup wisps (5, 6)
      toneJitter: 0.96 + rand() * 0.22,
      rootAo: 0.72,
      tipTaper: 0.16,
    });
  }

  return { coreGuides, softGuides, palette };
}

/**
 * Build a soft, feathered scalp under-cap (zero jagged polygon edges!) that blends gently beneath
 * volumetric hair cards so no pale bald scalp shows through parting lines or neck napes.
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

  // Compute topological ring distance inward from the scalp boundary so perimeter rings fade smoothly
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
  const fadeRings = 4;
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
  const base = new THREE.Color(color || '#2d2520').multiplyScalar(0.58);
  const si = new Uint16Array(verts.length * 4);
  const sw = new Float32Array(verts.length * 4);
  const headIdx = map.body.skeleton.bones.findIndex((b) => b.name === 'head');
  const boneI = headIdx >= 0 ? headIdx : 0;

  verts.forEach((v, j) => {
    const px = map.pos[v * 3], py = map.pos[v * 3 + 1], pz = map.pos[v * 3 + 2];
    const nx = map.normal[v * 3], ny = map.normal[v * 3 + 1], nz = map.normal[v * 3 + 2];
    const nl = Math.hypot(nx, ny, nz) || 1;
    // Pull perimeter slightly back behind the forehead hairline so the feathered baby-hair cards lead
    const rNorm = Math.min(1, ring[j] / fadeRings);
    const lift = 0.0012 + 0.0022 * rNorm;
    pos[j * 3] = px + (nx / nl) * lift;
    pos[j * 3 + 1] = py + (ny / nl) * lift;
    pos[j * 3 + 2] = pz + (nz / nl) * lift;

    // Smooth fade only along the front forehead perimeter rings (keeps top crown under-part richly shaded)
    const frontAtten = pz > H.centre.z + 0.045 ? smoothstep(0.18, 0.78, rNorm) : smoothstep(0.0, 0.65, rNorm);
    col[j * 4] = base.r;
    col[j * 4 + 1] = base.g;
    col[j * 4 + 2] = base.b;
    col[j * 4 + 3] = frontAtten * 0.92;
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
    roughness: 0.72,
    sheen: 0.2,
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
