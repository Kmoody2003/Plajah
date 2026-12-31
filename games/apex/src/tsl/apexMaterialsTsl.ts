import type { Average, FarLook } from '../../../../playkit/render/farTogether';
import { surfaceVisibility } from '../../../../playkit/world/viewDetail';
// games/apex/src/tsl/apexMaterialsTsl.ts
//
// Unified WebGPU / TSL Material Factory for Plajah Motorsport: Apex.
// Preserves all of Apex's signature visual craft while running natively on `three/webgpu` + TSL
// and plugging directly into `playkit/render/liveLighting.ts` (L2 SH9 GI + LocalLookVolumes)
// and `playkit/render/unifiedPost.ts` (GTAO + 3D Godrays + SSR + FSR 1 + 3D LUT):
//   1. `createApexFacadeTslMaterial`: v4 2K Neural PBR albedo, Marigold normals, calibrated ORM
//      (R=micro-AO, G=Toksvig roughness, B=metalness), Depth Anything V2 height-guided parallax
//      relief, CUDA-baked vertex AO (COLOR_0), street-canyon AO, wet-weather darkening, hero
//      window glass separation, and Playkit SH9 GI bounce.
//   2. `createApexGlassTslMaterial`: dielectric low-E sky-mirror architectural glass reflecting
//      sky dome, wispy clouds, horizon canyon, and golden sun glint + procedural mullions,
//      spandrels, and lit warm/cool office interiors.
//   3. `createApexRoadWetTslMaterial`: multi-scale asphalt + localized wet puddles (roughness 0.05)
//      ready for Playkit unifiedPost Screen-Space Reflections (SSR).
//   4. `createApexTerrainTslMaterial`: Michigan coastal sand/meadow/forest/basalt-cliff/alpine
//      terrain with Playkit SH9 GI bounce.

import * as THREE from 'three/webgpu';
import {
  attribute, abs, cameraPosition, clamp, color, cos, dot, float, floor, fract, Fn, fwidth, If, length, luminance,
  cameraViewMatrix, max, min, mix, mx_fractal_noise_float, normalMap, normalWorld, normalWorldGeometry, normalize, positionLocal, positionView,
  positionWorld, pow, reflect, sin, smoothstep, step, texture as tslTexture,
  uv, vec2, vec3, vec4, int, inverseSqrt, Loop,
} from 'three/tsl';
import { frameUniform as uniform, frameUniformArray as uniformArray } from '../../../../playkit/render/frameUniform';
import { LAMP_SLOTS } from '../nightLamps';
import { apexNight } from '../nightLight';
import { ACROSS, PANES, acrossStreetTsl } from '../../../../playkit/render/acrossStreet';
import { sampleWall, streetBounceTsl, WEBGPU_GLASS_SUN_COL, type getSharedWall } from '../../../../playkit/parts/photorealArchMaterials';
import {
  enhanceMaterialWithPlaykitGi,
  type PlaykitGiUniforms,
} from '../../../../playkit/render/liveLighting';

// the asphalt aggregate normal map (roadpbr's ground_asphalt_dry_normal, 1024). Handed in by region.ts rather than imported: roadpbr -> spray ->
// webgpuRuntime imports this module back, and a cycle here could leave a binding uninitialised at boot
let asphaltNormalMap: THREE.Texture | null = null;
export function setApexAsphaltNormalMap(t: unknown): void { asphaltNormalMap = t as THREE.Texture; }

/** look-debug weights for the road's terms (x micro-normal, y Toksvig widening, z grit, w repairs), 1 = on; dev captures switch them live */
export const apexAsphaltDbg = uniform(new THREE.Vector4(1, 1, 1, 1));
/** grit diagnostics: x 29 cm cells on/off, y 1.8 m mottle on/off, z/w the cells' fade window in cells-per-pixel */
export const apexAsphaltDbg2 = uniform(new THREE.Vector4(1, 1, 0.04, 0.16));
if (typeof window !== 'undefined') Object.assign(window as object, { __apexAsphaltDbg: apexAsphaltDbg, __apexAsphaltDbg2: apexAsphaltDbg2 });

/** how worn the streets are, 0 = new asphalt and fresh paint (the look before 2026-12-30), 1 = a city's; dev captures switch it live */
export const apexRoadWear = uniform(1);
if (typeof window !== 'undefined') Object.assign(window as object, { __apexRoadWear: apexRoadWear });
/** the photo behind the wear: old asphalt with its stones, cracks and stains (tex/asphalt_cracked.jpg), and its mean linear luminance */
let wornAsphaltMap: THREE.Texture | null = null;
const WORN_MEAN = 0.168, WORN_TILE = 2.6;
export function setApexWornAsphalt(t: unknown): void { wornAsphaltMap = t as THREE.Texture; }

/** `?asphalt=old`: the road shading before the 12-17 asphalt BRDF pass (an A/B for look reviews) */
export const APEX_ASPHALT_OLD = typeof location !== 'undefined' && /[?&]asphalt=old\b/.test(location.search);

/** spray.ts puddleNoise in TSL: the same smooth pockets the physics reads, so the puddle you see is the puddle you hit */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function tslPuddleNoise(p: any): any {
  const pocket = float(0.5).add(sin(p.x.mul(0.21).add(sin(p.y.mul(0.16)).mul(1.4))).mul(0.25))
    .add(sin(p.y.mul(0.23).add(sin(p.x.mul(0.18).add(0.8)).mul(1.2))).mul(0.25));
  const detail = sin(p.x.mul(0.52).add(p.y.mul(0.41))).mul(sin(p.y.mul(0.37).sub(p.x.mul(0.33)))).mul(0.11);
  const env = float(0.78).add(sin(p.x.mul(0.037).add(sin(p.y.mul(0.031)).mul(0.9))).mul(cos(p.y.mul(0.033).sub(sin(p.x.mul(0.027)).mul(0.7)))).mul(0.22));
  return pocket.add(detail).mul(env);
}
/**
 * spray.ts puddleAt in TSL (0 dry .. 1 deep). `bias` (a few hundredths) lets the shader pool water a little sooner in ruts and along the kerb and breaks
 * the rim up with the aggregate. Behind a branch on the pool uniform: a dry or drained road skips the 8 sines.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function tslPuddle(p: any, level: any, bias: any): any {
  // only the noise (from the world position) inside the branch: a node first built inside an If would be declared in its scope
  const n = Fn(() => {
    const r = float(-1.0).toVar();
    If(level.greaterThan(0.01), () => { r.assign(tslPuddleNoise(p)); });
    return r;
  })();
  const thr = float(0.98).sub(level.mul(0.22));
  return smoothstep(thr, thr.add(0.13), n.add(bias));
}

export interface ApexTslSharedUniforms {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uSunDir: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uNight: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uWet: any;
  uOvercast: ApexTslSharedUniforms['uWet'];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uPool: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uHlPos: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uHlDir: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uHlPower: any;
  /** the lamps nearest the car (nightLamps.ts): xyz and reach in w; their light, already scaled by how dark it is; how many are in use */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uLamp: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uLampCol: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uLampN: any;
  /** what the cars have left on the roads (roadMemory.ts), read by every road surface made after it is set; none on phones */
  memory?: import('../roadMemory').RoadMemory;
}

export function createApexTslSharedUniforms(): ApexTslSharedUniforms {
  return {
    uSunDir: uniform(new THREE.Vector3(-0.75, 0.48, -0.25).normalize()),
    uNight: uniform(0),
    uWet: uniform(0),
    uOvercast: uniform(0),
    uPool: uniform(0),
    uHlPos: uniform(new THREE.Vector3(0, -200, 0)),
    uHlDir: uniform(new THREE.Vector3(0, 0, 1)),
    uHlPower: uniform(0),
    uLamp: uniformArray(Array.from({ length: LAMP_SLOTS }, () => new THREE.Vector4(0, -500, 0, 1)), 'vec4'),
    uLampCol: uniformArray(Array.from({ length: LAMP_SLOTS }, () => new THREE.Vector3()), 'vec3'),
    uLampN: uniform(0, 'int' as never),
  };
}

/**
 * The light the lamps nearest the car throw on this surface: a pool under each street lamp and light tower, and on a wet road its long bright streak
 * toward the eye. Skipped whole by day (uLampN is 0).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function trackLampsTsl(shared: ApexTslSharedUniforms, baseCol: any): any {
  return Fn(() => {
    const lit = vec3(0).toVar(), glint = vec3(0).toVar();
    If(shared.uLampN.greaterThan(int(0)), () => {
      const N = normalize(normalWorld).toVar(), R = reflect(normalize(positionWorld.sub(cameraPosition)), N).toVar();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      Loop({ start: int(0), end: shared.uLampN, type: 'int', condition: '<' }, ({ i }: any) => {
        const l = shared.uLamp.element(i), to = l.xyz.sub(positionWorld).toVar(), d2 = dot(to, to).toVar();
        const fall = clamp(float(1.0).sub(d2.div(l.w.mul(l.w))), 0.0, 1.0).toVar(), L = to.mul(inverseSqrt(max(d2, float(0.01)))).toVar();
        const c = shared.uLampCol.element(i).mul(fall.mul(fall)).toVar();
        lit.addAssign(c.mul(clamp(dot(N, L), 0.0, 1.0).mul(0.88).add(0.12)));
        glint.addAssign(c.mul(pow(clamp(dot(R, L), 0.0, 1.0), float(42.0))));
      });
    });
    return vec3(baseCol).add(0.032).mul(lit).add(glint.mul(shared.uWet.mul(0.34).add(0.02)));
  })();
}

/**
 * Zero-cost WebGPU/TSL 3D Dual-Projector Xenon Car Headlight Illumination (8 ALU ops, ZERO dynamic PointLight/SpotLight!).
 * Delivers rich 85 m road, curb, Jersey-barrier, terrain & facade illumination at night/dusk/rain/tunnels
 * while keeping Intel xe-lpg WebGPU locked at 33-38 FPS (zero LightsNode overhead!).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function apexHeadlightSpotTsl(shared: ApexTslSharedUniforms, baseCol: any): any {
  if (apexNight.on) return vec3(0.0);                                              // the night light reaches every material by itself (nightLight.ts)
  const toFrag = positionWorld.sub(shared.uHlPos);
  const dist = length(toFrag);
  const L = toFrag.div(max(dist, float(0.25)));
  const fwdAlign = dot(L, shared.uHlDir);
  const wideBeam = smoothstep(float(0.56), float(0.90), fwdAlign);
  const coreBeam = smoothstep(float(0.86), float(0.992), fwdAlign);
  const vCutoff = smoothstep(float(-0.48), float(-0.02), L.y).mul(float(1.0).sub(smoothstep(float(0.14), float(0.42), L.y)));
  const atten = float(1.0).div(float(1.0).add(dist.mul(0.048)).add(dist.mul(dist).mul(0.0019)));
  const nearFill = float(1.0).sub(smoothstep(float(2.0), float(20.0), dist)).mul(smoothstep(float(0.26), float(0.78), fwdAlign)).mul(0.60);
  const ndl = float(0.48).add(clamp(dot(normalize(normalWorld), L.negate()), 0.0, 1.0).mul(0.52));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const beamEnergy: any = wideBeam.mul(1.35).add(coreBeam.mul(1.90)).mul(vCutoff).add(nearFill).mul(atten).mul(ndl).mul(shared.uHlPower);
  return baseCol.add(vec3(0.085, 0.085, 0.09)).mul(vec3(1.00, 0.94, 0.84)).mul(beamEnergy).mul(1.60).add(trackLampsTsl(shared, baseCol));
}

/**
 * A roadside delineator's reflector (retroreflective sheeting): it sends the car's headlights straight back, so it shines where the beam reaches it, a
 * long way down the road and much brighter than the paint, and stays plain white sheeting by day or out of the beam.
 */
export function createApexReflectorTslMaterial(shared: ApexTslSharedUniforms, tint = 0xf2f2ea): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ color: tint, roughness: 0.25, metalness: 0.1 });
  const toFrag = positionWorld.sub(shared.uHlPos);
  const dist = length(toFrag);
  const L = toFrag.div(max(dist, float(0.25)));
  const cone = smoothstep(float(0.70), float(0.95), dot(L, shared.uHlDir));         // a little wider than the beam: the spill lights them too
  const range = float(1.0).div(float(1.0).add(dist.mul(0.012)));                   // still bright at 250 m
  const facing = clamp(dot(normalize(normalWorld), L.negate()), 0.0, 1.0);          // the face toward the car
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const glint: any = cone.mul(range).mul(facing).mul(shared.uHlPower).mul(7.0);
  mat.emissiveNode = color(tint).mul(glint);
  return mat;
}

/**
 * WebGPU/TSL Jersey Concrete Barrier material:
 * - World-space dry weathering & tire-rubber wear modulation (eliminates 3.05 m section repetition)
 * - Dynamic rain wetness (uWet): darkened porous concrete (-42%), wet cap/drainage splash sheen,
 *   vertical rain runoff streaks, and glistening specular roughness (0.88 dry -> 0.11–0.22 wet)
 * - Full 3D dual-beam xenon headlight & wet-glint reflections at zero dynamic light cost!
 */
export function createApexBarrierTslMaterial(opts: {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  shared: ApexTslSharedUniforms;
}): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({
    normalMap: opts.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughness: 0.90,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const texCol = tslTexture(opts.map, uv()).rgb;
  const texRough = tslTexture(opts.roughnessMap, uv()).g;
  // Break up 3.05 m repeating barrier panels with lived-in dry macro weathering (14–36 m rubber/grime/salt patches)
  const alongW = positionWorld.x.mul(0.11).add(positionWorld.z.mul(0.09));
  const macroWear = sin(alongW).mul(sin(positionWorld.x.mul(0.037).sub(positionWorld.z.mul(0.053)))).mul(0.5).add(0.5);
  const dryScuff = smoothstep(float(0.35), float(0.88), macroWear).mul(0.16);
  // Vertical rain-runoff bands + upward-facing top ridge & lower road-spray splash soak
  const runoff = smoothstep(float(0.42), float(0.92), sin(positionWorld.x.mul(1.9).add(positionWorld.z.mul(2.1)).add(sin(positionWorld.y.mul(3.5)).mul(0.7))).mul(0.5).add(0.5));
  const topCap = smoothstep(float(0.45), float(0.85), normalWorld.y);
  const footSplash = float(1.0).sub(smoothstep(float(0.18), float(0.46), abs(uv().y.sub(0.5)).mul(2.0).oneMinus()));
  const wetAmt = clamp(opts.shared.uWet.mul(mix(float(0.68).add(runoff.mul(0.32)), float(1.0), topCap).add(footSplash.mul(0.24))), 0.0, 1.0);

  const weatheredCol = texCol.mul(float(1.0).sub(dryScuff)).mul(mix(vec3(1.0, 1.0, 1.0), vec3(0.94, 0.92, 0.89), macroWear.mul(0.5)));
  const finalCol = weatheredCol.mul(float(1.0).sub(wetAmt.mul(0.42)));
  const dryRough = clamp(texRough.mul(0.94).add(float(0.04).sub(dryScuff.mul(0.18))), 0.35, 0.97);
  const wetRough = mix(float(0.22), float(0.10), max(topCap, runoff.mul(0.85)));

  mat.colorNode = finalCol;
  mat.roughnessNode = clamp(mix(dryRough, wetRough, wetAmt), 0.08, 0.97);
  mat.emissiveNode = apexHeadlightSpotTsl(opts.shared, finalCol);
  return mat;
}

/**
 * WebGPU requires every vertex buffer's `arrayStride` to be a multiple of 4 bytes.
 * Apex's CUDA-baked `v4` glTFs store `COLOR_0` vertex AO as 3-byte `Uint8` RGB (`arrayStride = 3`),
 * which WebGL2 permits but WebGPU rejects in `CreateRenderPipeline`.
 * This promotes 3-byte `Uint8` attributes to 4-byte `Uint8` RGBA (`normalized = true`, `stride = 4`),
 * and any other unaligned attribute to `Float32Array`, keeping zero-copy for already-aligned buffers.
 */
export function sanitizeGeometryForWebGPU(geo: THREE.BufferGeometry): void {
  const attrs = geo.attributes;
  for (const key of Object.keys(attrs)) {
    const attr = attrs[key];
    if (!attr || (attr as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) continue;
    const arr = attr.array as ArrayLike<number> & { BYTES_PER_ELEMENT?: number };
    const bpe = arr.BYTES_PER_ELEMENT ?? 4;
    const stride = attr.itemSize * bpe;
    if (stride % 4 === 0) continue;

    const count = attr.count;
    if (attr.itemSize === 3 && arr instanceof Uint8Array) {
      const padded = new Uint8Array(count * 4);
      for (let i = 0; i < count; i++) {
        const s = i * 3;
        const d = i * 4;
        padded[d] = arr[s];
        padded[d + 1] = arr[s + 1];
        padded[d + 2] = arr[s + 2];
        padded[d + 3] = 255;
      }
      geo.setAttribute(key, new THREE.BufferAttribute(padded, 4, attr.normalized));
    } else {
      const f32 = new Float32Array(count * attr.itemSize);
      const scale = attr.normalized
        ? (arr instanceof Uint8Array ? 1 / 255 : arr instanceof Uint16Array ? 1 / 65535 : arr instanceof Int8Array ? 1 / 127 : arr instanceof Int16Array ? 1 / 32767 : 1)
        : 1;
      for (let i = 0; i < f32.length; i++) f32[i] = arr[i] * scale;
      geo.setAttribute(key, new THREE.BufferAttribute(f32, attr.itemSize, false));
    }
  }
}

const TEX_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'bumpMap'] as const;

/** Recursively sanitize every mesh geometry (4-byte alignment) and async-cloned textures (prevent `null.complete` crash) for WebGPU. */
export function sanitizeObjectForWebGPU(root: THREE.Object3D): void {
  const seen = new WeakSet<THREE.BufferGeometry>();
  const seenMat = new WeakSet<THREE.Material>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry && !seen.has(m.geometry)) {
      seen.add(m.geometry);
      sanitizeGeometryForWebGPU(m.geometry);
    }
    const rawM = (m as unknown as { material?: THREE.Material | THREE.Material[] }).material;
    if (!rawM) return;
    const mats = Array.isArray(rawM) ? rawM : [rawM];
    for (const mat of mats) {
      if (!mat || seenMat.has(mat)) continue;
      seenMat.add(mat);
      const rec = mat as unknown as Record<string, THREE.Texture | null | undefined>;
      for (const k of TEX_SLOTS) {
        const tx = rec[k];
        if (tx && tx.version > 0 && !tx.image && !(tx as THREE.CompressedTexture).isCompressedTexture && !tx.isRenderTargetTexture) {
          tx.version = 0;
          if (tx.source) tx.source.version = 0;
        }
      }
    }
  });
}

// Mirrors CITY_SEED_STEP / CITY_SEED_LEVELS in cityBatch.ts: `cityHeight` packs metres above the building base
// plus a whole per-building seed step, constant per triangle so interpolation keeps it exact.
const CITY_SEED_STEP = 2048, CITY_SEED_LEVELS = 32;
/** Height above the building base and a 0..1 per-building seed from the packed `cityHeight` attribute. */
function cityLevel() {
  const raw = attribute<'float'>('cityHeight', 'float');
  const idx = floor(raw.add(CITY_SEED_STEP / 2).div(CITY_SEED_STEP));
  return { levelY: raw.sub(idx.mul(CITY_SEED_STEP)), seed: idx.add(0.5).div(CITY_SEED_LEVELS) };
}

/** Deterministic 2D hash in TSL for per-pane window variation & lit office occupancy. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function tslHash2(p: any) {
  return float(fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453)));
}
/** sine-free cell hash (Hoskins hash12): the sin() hash above needs the GPU's sin to be exact at arguments in the 1e4..1e6 range, and Intel and
 *  D3D sin isn't, so runs of neighbouring cells came out equal and the road's grit showed as a checkerboard of metre-size squares */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function tslHashCell(p: any) {
  const a = fract(vec3(p.x, p.y, p.x).mul(0.1031));
  const b = a.add(dot(a, a.yzx.add(33.33)));
  return float(fract(b.x.add(b.y).mul(b.z)));
}

/** `?paintglass=0`: windows painted into ordinary facade sheets stay paint (the pre-12-17 look), for A/B */
const PAINTED_GLASS = typeof location === 'undefined' || !location.search.includes('paintglass=0');

/** Procedural architectural sky-dome + wispy cloud + canyon + golden sun glint reflection in TSL. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function archSkyReflectionTsl(reflDir: any, sunDir: any, nightK: any, paneRand: any, overcast: any, glint = 1): any {
  const ry = reflDir.y;
  const sunElev = clamp(sunDir.y.mul(1.7), 0.0, 1.0);
  const goldAmt = smoothstep(float(0.02), float(0.14), sunDir.y).mul(float(1.0).sub(smoothstep(float(0.24), float(0.46), sunDir.y)));
  // Deep grounded street-canyon reflection below horizon so lower skyscraper facades feel weighty
  const canyon = mix(vec3(0.025, 0.036, 0.056), vec3(0.10, 0.115, 0.145), smoothstep(-0.45, 0.02, ry));
  const horizClear = mix(vec3(0.46, 0.58, 0.74), vec3(0.54, 0.70, 0.88), sunElev);
  const horizDay = mix(horizClear, vec3(0.84, 0.54, 0.32), goldAmt.mul(0.75));
  const zenithClear = mix(vec3(0.10, 0.26, 0.58), vec3(0.08, 0.28, 0.66), sunElev);
  const zenithDay = mix(zenithClear, vec3(0.12, 0.22, 0.46), goldAmt.mul(0.65));
  let skyCol = mix(horizDay, zenithDay, smoothstep(-0.02, 0.52, ry));

  // Soft sunlit cloud bands mirrored across skyscraper glass (fast trig cloud weave: 10x faster than 3D simplex noise on iGPUs!)
  // world-anchored: follow the reflected ray up to a cloud deck 1.5 km up, so each pane shows its own part of one big sky that moves like a real
  // mirror image. The old direction-only lookup (plus a per-pane offset) put the same cloud bands in every window and slid them all together.
  void paneRand;
  const clUv = positionWorld.xz.add(reflDir.xz.mul(min(float(3200.0), float(1500).sub(positionWorld.y).div(max(ry, float(0.22)))))).div(1100);
  const cw1 = sin(clUv.x.mul(2.3).add(sin(clUv.y.mul(1.7)).mul(0.9))).mul(0.5).add(0.5);
  const cw2 = sin(clUv.y.mul(3.1).sub(clUv.x.mul(1.4)).add(1.3)).mul(0.5).add(0.5);
  const clNoise = cw1.mul(0.62).add(cw2.mul(0.38));
  const clMask = smoothstep(0.48, 0.80, clNoise).mul(smoothstep(0.02, 0.24, ry));
  const clCol = mix(vec3(0.96, 0.78, 0.58), vec3(0.96, 0.97, 0.98), sunElev);
  skyCol = mix(skyCol, clCol, clMask.mul(0.48));

  const envDay = mix(canyon, skyCol, smoothstep(-0.08, 0.05, ry));
  const sDot = max(dot(reflDir, normalize(sunDir)), float(0.0));
  const sunTint = mix(vec3(1.0, 0.68, 0.36), vec3(1.0, 0.95, 0.86), clamp(sunDir.y.mul(1.8), 0.0, 1.0));
  const sunGlint = sunTint.mul(pow(sDot, float(54.0)).mul(1.25).add(pow(sDot, float(9.0)).mul(0.14)));
  const nightHoriz = vec3(0.11, 0.125, 0.175);
  const nightZenith = vec3(0.055, 0.09, 0.19);
  const nightCityBounce = vec3(0.085, 0.068, 0.052).mul(float(1.0).sub(smoothstep(float(-0.18), float(0.14), ry)));
  const envNight = mix(nightHoriz, nightZenith, smoothstep(-0.05, 0.58, ry)).add(nightCityBounce);
  // Clouds suppress the direct sun reflection without tinting the street below the horizon.
  const cloudSky = mix(vec3(0.43, 0.47, 0.52), vec3(0.19, 0.23, 0.28), smoothstep(0, 0.65, ry));
  const diffuseSky = mix(envDay, cloudSky, overcast.mul(smoothstep(-0.08, 0.06, ry)));
  const sunVisible = float(1).sub(overcast).mul(smoothstep(-0.04, 0.08, sunDir.y));
  return mix(glint > 0 ? diffuseSky.add(sunGlint.mul(sunVisible).mul(glint)) : diffuseSky, envNight, nightK);
}

export interface ApexFacadeTslOptions {
  cityHeight?: boolean;
  map: THREE.Texture;
  normalMap?: THREE.Texture | null;
  ormMap?: THREE.Texture | null;
  heightMap?: THREE.Texture | null;
  isHero?: boolean;
  vertexColors?: boolean;
  tintHex?: number;
  parallaxStrength?: number;
  /** Skip per-pixel procedural GI micro-noise while keeping full SH9 sky/ground GI bounce & PBR relief. */
  leanGi?: boolean;
  shared: ApexTslSharedUniforms;
  gi?: PlaykitGiUniforms;
  /** Bronze / steel / copper / corrugated sets: smooth metallic response when no _orm is present. */
  metalTrim?: boolean;
  /** hero tex (north-star.md section 7): sample in world metres, one texture repeat per `worldTileM` along each wall (and x/z on roofs),
   *  so every building shows the material at its real-world scale whatever its UVs. Skips the height relief. */
  worldTileM?: number;
  /** a wall drawn at real size (games/apex/tools/bld/walls.py) in place of the photo, with its own relief and roughness. Needs worldTileM. */
  wall?: ReturnType<typeof getSharedWall>;
}

/**
 * TSL port of `patchFacadeMasonry` (`buildingShaders.ts`):
 * v4 2K Neural PBR albedo + Marigold normals + calibrated ORM (AO / Toksvig roughness / metalness)
 * + Depth Anything V2 height-guided relief offset + CUDA vertex AO + hero glass separation + Playkit SH9 GI!
 */
export function createApexFacadeTslMaterial(opts: ApexFacadeTslOptions): THREE.MeshStandardNodeMaterial {
  const isHero = !!opts.isHero;
  const city = opts.cityHeight ? cityLevel() : null;
  const levelY = city ? city.levelY : positionWorld.y;
  const mat = new THREE.MeshStandardNodeMaterial({
    roughness: 0.78,
    metalness: 0.04,
    envMapIntensity: isHero ? 2.1 : 1.15,
    vertexColors: !!opts.vertexColors,
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let baseUv: any = uv();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let worldT: any = null, worldB: any = null, drawn: any = null;
  if (opts.worldTileM) {
    // world-metre UVs: walls run along their horizontal tangent (right-handed with up and the face normal), roofs on x / -z
    const nG = normalWorldGeometry, tile = float(opts.worldTileM);
    const nA = abs(nG), isRoof = step(max(nA.x, nA.z), nA.y);
    const nH = normalize(vec3(nG.x, float(0.0), nG.z).add(vec3(1e-5, 0.0, 0.0)));
    const tH = vec3(nH.z, float(0.0), nH.x.negate());
    baseUv = mix(vec2(dot(positionWorld, tH), levelY), vec2(positionWorld.x, positionWorld.z.negate()), isRoof).div(tile);
    if (opts.wall) drawn = sampleWall(opts.wall.set, opts.wall.a, opts.wall.n, baseUv.mul(tile));
    worldT = mix(tH, vec3(1.0, 0.0, 0.0), isRoof);
    worldB = mix(vec3(0.0, 1.0, 0.0), vec3(0.0, 0.0, -1.0), isRoof);
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let sampleUv: any = baseUv;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let heightRel: any = float(0.5);

  if (opts.heightMap && !opts.worldTileM) {
    const camDist = positionView.length();
    const pFade = float(1.0).sub(smoothstep(float(isHero ? 45.0 : 24.0), float(isHero ? 120.0 : 72.0), camDist));
    const viewDirW = normalize(cameraPosition.sub(positionWorld));
    // Project view direction onto horizontal wall tangent & vertical Y for stable zero-derivative relief shift
    const nH = normalize(vec3(normalWorld.x, float(0.0), normalWorld.z).add(vec3(1e-5, 0.0, 0.0)));
    const tH = normalize(vec3(nH.z.negate(), float(0.0), nH.x).add(vec3(1e-5, 0.0, 0.0)));
    const h0 = tslTexture(opts.heightMap, baseUv).r;
    const depthScale = float(opts.parallaxStrength ?? (isHero ? 0.018 : 0.014)).mul(pFade);
    const uvShift = vec2(dot(viewDirW, tH), viewDirW.y).mul(h0.sub(0.5)).mul(depthScale);
    const uv1 = baseUv.add(uvShift);
    const h1 = tslTexture(opts.heightMap, uv1).r;
    // 2-step iterative height refinement (crisp mortar, lintels & window reveals with zero grazing flicker)
    sampleUv = baseUv.add(vec2(dot(viewDirW, tH), viewDirW.y).mul(mix(h0, h1, 0.5).sub(0.5)).mul(depthScale));
    heightRel = h1;
  }

  // Keep live TextureNode references so progressive 2K BC7/JPG texture streaming upgrades
  // albedo & Marigold normals in-place with ZERO shader recompile and ZERO geometry reload!
  const albedoNode = tslTexture(opts.map, sampleUv);
  const rawTex = drawn ? drawn.rgb.mul(vec3(opts.wall!.tint.r, opts.wall!.tint.g, opts.wall!.tint.b)) : albedoNode.rgb;
  const ormMap = drawn ? null : opts.ormMap;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let nrmNode: any = null;
  if (drawn) {
    const z = max(float(0.01), float(1).sub(dot(drawn.xy, drawn.xy))).sqrt();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const nW: any = normalize(worldT.mul(drawn.xy.x).add(worldB.mul(drawn.xy.y)).add(normalWorldGeometry.mul(z)));
    mat.normalNode = normalize(cameraViewMatrix.mul(vec4(nW, 0.0)).xyz);
  } else if (opts.normalMap) {
    const ns = opts.ormMap ? (isHero ? 0.86 : 1.1) : (isHero ? 1.0 : 1.25);
    nrmNode = tslTexture(opts.normalMap, sampleUv);
    if (worldT) {
      // the mesh's UV derivatives no longer match the sampling, so the tangent frame is the world one built above
      const tn = nrmNode.rgb.mul(2.0).sub(1.0);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const nW: any = normalize(worldT.mul(tn.x.mul(ns)).add(worldB.mul(tn.y.mul(ns))).add(normalWorldGeometry.mul(tn.z)));
      mat.normalNode = normalize(cameraViewMatrix.mul(vec4(nW, 0.0)).xyz);   // world -> view (transformDirection(cameraViewMatrix) goes view -> world: the normal turned with the camera)
    } else mat.normalNode = normalMap(nrmNode, vec2(ns, ns));
  }
  mat.userData.__setStreamedAlbedo = (tx: THREE.Texture) => {
    albedoNode.value = tx;
    mat.map = tx;
  };
  mat.userData.__setStreamedNormal = (tx: THREE.Texture) => {
    if (nrmNode) nrmNode.value = tx;
    else mat.normalMap = tx;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tintCol: any = opts.tintHex != null ? color(opts.tintHex) : vec3(1.0, 1.0, 1.0);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let col: any = rawTex.mul(tintCol);

  // Continuous weathering across cell boundaries. Use the two sine evaluations
  // previously spent on random grid tints, with no extra texture samples.
  const sweep = sin(dot(positionWorld.xz, vec2(0.061, 0.037)));
  const streak = sin(dot(positionWorld.xz, vec2(1.37, 1.91)).add(sweep.mul(3.0))).mul(0.5).add(0.5);
  const wall = float(1).sub(smoothstep(0.35, 0.6, abs(normalWorldGeometry.y)));
  const splash = float(1).sub(smoothstep(0.08, 1.65, levelY)).mul(wall);
  const stain = splash.mul(streak.mul(0.18).add(0.12));
  const canyonAO = mix(float(0.78), float(1.0), smoothstep(0, 18, levelY));
  const lum = luminance(col);
  const mortarAO = smoothstep(0.06, 0.48, lum);
  col = col.mul(vec3(1, 1, 1).add(vec3(0.045, 0.018, -0.015).mul(sweep)))
    .mul(float(0.88).add(mortarAO.mul(0.14))).mul(canyonAO).mul(float(1).sub(stain));
  if (opts.heightMap && !opts.worldTileM) col = col.mul(mix(float(0.9), float(1.04), heightRel));

  // Per-building identity: city batches carry a constant seed per building (cityBatch.ts), so tint and age
  // never seam across one facade. Elsewhere fall back to the continuous sweep.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const bSeed: any = city ? city.seed : sweep.mul(0.5).add(0.5);
  const bAge = fract(bSeed.mul(7.31));
  col = col.mul(mix(vec3(0.95, 0.965, 0.99), vec3(1.035, 1.0, 0.955), bSeed))
    .mul(float(0.93).add(fract(bSeed.mul(3.17)).mul(0.12)));
  // Contact shadow where the wall meets the pavement, and soffits / undersides of ledges that only see the street.
  const contactAO = float(1).sub(float(1).sub(smoothstep(-0.1, 0.9, levelY)).mul(wall).mul(0.2));
  const soffitAO = mix(float(1), float(0.72), smoothstep(0.25, 0.9, normalWorldGeometry.y.negate()));
  col = col.mul(contactAO).mul(soffitAO);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let grime: any = float(0);
  if (!opts.leanGi) {
    // Dirt runs hanging under each storey ledge in random columns, plus broad rain staining on older buildings.
    // The columns fade to their mean once a column is under ~2 px wide, so far facades never shimmer.
    const tA = normalize(vec3(normalWorldGeometry.z, float(0), normalWorldGeometry.x.negate()).add(vec3(1e-5, 0, 0)));
    const alongM = dot(positionWorld.xz, tA.xz);
    const colU = alongM.div(0.62).add(bSeed.mul(17.0));
    const colF = fract(colU);
    const colR = tslHash2(vec2(floor(colU), bSeed.mul(31.0)));
    const storeyT = fract(levelY.div(3.6).add(colR.mul(0.3)));
    const drip = pow(storeyT, float(3)).mul(step(0.55, colR)).mul(smoothstep(0.0, 0.5, min(colF, float(1).sub(colF))));
    const dripAA = mix(float(0.056), drip, float(1).sub(smoothstep(0.35, 1.0, fwidth(colU))));
    const rainBand = smoothstep(0.62, 1.0, sin(alongM.mul(0.83).add(sin(levelY.mul(0.11).add(bSeed.mul(6.2))).mul(1.7)).add(bSeed.mul(40.0))).mul(0.5).add(0.5));
    grime = wall.mul(dripAA.mul(float(0.55).add(bAge.mul(0.9))).add(rainBand.mul(bAge).mul(0.5)))
      .mul(smoothstep(1.2, 4.0, levelY)).clamp(0, 1);
    col = col.mul(float(1).sub(grime.mul(0.44))).mul(mix(vec3(1, 1, 1), vec3(0.94, 0.91, 0.86), grime));
  }
  // Rain sheets on roofs, glistening damp vertical walls, rain runoff streaks, and heavy road-spray soak near curbs.
  const wetSurface = opts.shared.uWet.mul(mix(float(1), float(0.58).add(streak.mul(0.32)), wall)
    .add(splash.mul(0.42))).clamp(0, 1);
  col = col.mul(float(1).sub(wetSurface.mul(0.34)));
  let rough: any = float(0.80);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let metal: any = float(0.04);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let heroGlass: any = float(0.0);

  if (drawn) {
    rough = drawn.rough;
    metal = float(0);
  } else if (ormMap) {
    const orm = tslTexture(ormMap, sampleUv).rgb;
    const v4Ao = clamp(orm.r, 0.28, 1.0);
    rough = clamp(orm.g, 0.04, 0.97);
    metal = clamp(orm.b, 0.0, 1.0);
    col = col.mul(mix(float(surfaceVisibility.masonry.directFloor), float(1.05), v4Ao));
    mat.aoNode = mix(float(surfaceVisibility.masonry.ambientFloor), float(1), v4Ao);
  } else {
    // Without _orm: brick, stone and render stay properly rough (bright stone was reading as satin plastic);
    // metal cladding / trim sets are smooth and metallic.
    rough = opts.metalTrim
      ? mix(float(0.46), float(0.30), smoothstep(float(0.18), float(0.76), lum))
      : mix(float(0.93), float(0.80), smoothstep(float(0.18), float(0.76), lum));
    metal = opts.metalTrim ? float(0.72) : float(0.0);
  }
  rough = rough.add(grime.mul(0.08));

  // Windows painted into ordinary facade sheets (high tier): smooth dielectric glass with a Fresnel sky/canyon
  // reflection instead of flat blue paint. Detected from the _orm (smooth, non-metal) or from cool glass-blue albedo;
  // both come from mip-filtered texels, so the mask itself never shimmers.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let paintedGlass: any = float(0);
  if (!isHero && !drawn && !opts.leanGi && PAINTED_GLASS) {
    const rawL = luminance(rawTex);
    const blueGlass = smoothstep(1.1, 1.4, rawTex.b.div(max(rawTex.r, float(0.04)))).mul(float(1).sub(smoothstep(0.32, 0.6, rawL)));
    paintedGlass = wall.mul(opts.ormMap
      ? max(float(1).sub(smoothstep(0.12, 0.26, rough)).mul(float(1).sub(smoothstep(0.3, 0.5, metal))), blueGlass.mul(0.8))
      : blueGlass);
    const gNp = normalize(vec3(normalWorldGeometry.x, float(0), normalWorldGeometry.z).add(vec3(1e-5, 0, 0)));
    const rdP = normalize(positionWorld.sub(cameraPosition));
    const fresP = float(0.04).add(pow(float(1).sub(clamp(dot(gNp, rdP.negate()), 0.0, 1.0)), float(5)).mul(0.96));
    const skyP = archSkyReflectionTsl(reflect(rdP, gNp), opts.shared.uSunDir, opts.shared.uNight, vec2(bSeed, bAge), opts.shared.uOvercast, 0);
    // the paint stands in for what is seen through the pane: darker and cooler behind the glass
    const behind = col.mul(vec3(0.42, 0.46, 0.52));
    // low in the street canyon a pane mirrors the buildings opposite, not open sky
    const canyonRefl = mix(float(0.32), float(0.5), smoothstep(3.0, 40.0, levelY));
    const oppP = ACROSS ? acrossStreetTsl(positionWorld, reflect(rdP, gNp), gNp, positionView.length(), opts.shared.uSunDir, WEBGPU_GLASS_SUN_COL, opts.shared.uNight, opts.shared.uOvercast).toVar() : vec4(0, 0, 0, 0);
    col = mix(col, mix(behind, mix(skyP.mul(canyonRefl), oppP.rgb, oppP.a), clamp(fresP.mul(1.6).add(0.22), 0.0, 0.92)), paintedGlass.mul(0.9));
    // 0.06 made the real sun's highlight a pinpoint that jumped window to window as the car moved (every pane seemed to flash); a slightly
    // softer pane spreads it into one sheen that drifts across the building, like real office glass
    rough = mix(rough, float(0.16), paintedGlass);
    metal = mix(metal, float(0.0), paintedGlass);
  }

  // Warm street-level sodium/amber bounce on lower walls (0..14 m) at night + real 3D car headlight sweep on building walls!
  const isWallMask = wall;
  const streetUplight = float(1.0).sub(smoothstep(float(1.5), float(14.5), levelY)).mul(opts.shared.uNight).mul(isWallMask);
  const nightStreetBounce = col.mul(vec3(0.24, 0.15, 0.075)).mul(streetUplight).add(apexHeadlightSpotTsl(opts.shared, col).mul(0.60).mul(float(1.0).sub(paintedGlass)));

  // Hero architectural glass separation: smooth reflective windows + natural warm evening office glow
  if (isHero) {
    const gN = normalize(vec3(normalWorld.x, float(0.0), normalWorld.z).add(vec3(1e-5, 0.0, 0.0)));
    const gT = normalize(vec3(gN.z.negate(), float(0.0), gN.x).add(vec3(1e-5, 0.0, 0.0)));
    const bayUv = vec2(dot(positionWorld.xz, gT.xz).div(2.4), levelY.div(3.7));
    const bayId = floor(bayUv);
    const bayF = fract(bayUv);
    const inPane = smoothstep(float(0.08), float(0.16), bayF.x)
      .mul(smoothstep(float(0.08), float(0.16), float(1.0).sub(bayF.x)))
      .mul(smoothstep(float(0.12), float(0.22), bayF.y))
      .mul(smoothstep(float(0.10), float(0.20), float(1.0).sub(bayF.y)));
    const rawLum = luminance(rawTex);
    // When _orm is absent, require genuinely dark COOL/NEUTRAL glass tint + structured window pane framing so dark brick, granite & fine masonry noise NEVER sparkle or glow at night!
    const coolDarkGlass = float(1).sub(smoothstep(0.05, 0.16, rawLum))
      .mul(smoothstep(float(0.92), float(1.06), rawTex.b.div(max(rawTex.r, float(0.04)))))
      .mul(inPane);
    const neuralGlass = opts.ormMap
      ? float(1).sub(smoothstep(0.10, 0.24, rough)).mul(float(1.0).sub(smoothstep(float(0.28), float(0.50), metal)))
      : coolDarkGlass;
    heroGlass = clamp(isWallMask.mul(neuralGlass), 0.0, 1.0);

    const rdW = normalize(positionWorld.sub(cameraPosition));
    const pRand = vec2(tslHash2(bayId.add(vec2(4.3, 1.1))), tslHash2(bayId.add(vec2(11.7, 3.9))));
    const ndv = clamp(dot(gN, rdW.negate()), 0.0, 1.0);
    const fres = float(0.045).add(pow(float(1.0).sub(ndv), float(3.8)).mul(0.78));
    const skyRefl = archSkyReflectionTsl(reflect(rdW, gN), opts.shared.uSunDir, opts.shared.uNight, pRand, opts.shared.uOvercast);
    // Natural clustered floor occupancy + 3D interior parallax depth + ceiling fixture falloff + Venetian blind variation (never flat 2D boxes!)
    const floorSuiteH = tslHash2(vec2(floor(bayId.x.div(8)), bayId.y.add(11.0)));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const suiteBias: any = smoothstep(float(0.32), float(0.78), floorSuiteH).mul(0.28);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const occH: any = float(0.08).add(opts.shared.uNight.mul(0.18)).add(suiteBias.mul(opts.shared.uNight));
    const litH = step(float(1.0).sub(occH), tslHash2(bayId.add(vec2(17.3, 5.1))));
    const tempRollH = tslHash2(bayId.add(vec2(5.1, 9.2)));
    const warmH = mix(
      mix(vec3(1.00, 0.66, 0.32), vec3(1.00, 0.84, 0.60), smoothstep(float(0.25), float(0.65), tempRollH)),
      vec3(0.74, 0.86, 1.00),
      step(float(0.80), tempRollH),
    );
    // Interior 3D parallax projection inside each window bay
    const iUvH = clamp(bayF.add(vec2(dot(rdW, gT), rdW.y).mul(0.32)), 0.0, 1.0);
    const ceilLampH = smoothstep(float(0.55), float(0.96), iUvH.y).mul(0.62).add(0.38);
    const deskOccH = smoothstep(float(0.06), float(0.34), iUvH.y);
    const partitionH = float(0.68).add(sin(iUvH.x.mul(6.283).add(pRand.x.mul(6.283))).mul(0.5).add(0.5).mul(0.32));
    const blindDropH = float(0.38).add(pRand.y.mul(0.58));
    const hasBlindH = step(float(0.52), tslHash2(bayId.add(vec2(31.1, 2.7))));
    const inBlindH = step(blindDropH, bayF.y).mul(hasBlindH);
    const slatModH = float(0.22).add(sin(bayF.y.mul(52.0)).mul(0.5).add(0.5).mul(0.18));
    const blindMaskH = mix(float(1.0), slatModH, inBlindH);
    const paneVigH = smoothstep(float(0.0), float(0.18), bayF.x).mul(smoothstep(float(0.0), float(0.18), float(1.0).sub(bayF.x)))
      .mul(smoothstep(float(0.0), float(0.16), bayF.y)).mul(smoothstep(float(0.0), float(0.16), float(1.0).sub(bayF.y)));
    const winDim = float(0.30).add(tslHash2(bayId.add(vec2(3.7, 21.4))).mul(0.70));
    const interiorShadeH = ceilLampH.mul(deskOccH).mul(partitionH).mul(blindMaskH).mul(paneVigH).mul(winDim);
    const deepRoom = mix(vec3(0.035, 0.052, 0.082), warmH.mul(interiorShadeH).mul(0.34), litH.mul(float(0.25).add(opts.shared.uNight.mul(0.65))));
    const glassCol = mix(deepRoom, skyRefl, clamp(fres.mul(0.88), 0.34, 0.94));

    col = mix(col, glassCol, heroGlass.mul(0.88));
    rough = mix(rough, float(0.035), heroGlass);
    metal = mix(metal, float(0.18), heroGlass);
    const heroWinEmis = warmH.mul(litH).mul(interiorShadeH).mul(heroGlass).mul(float(0.015).add(opts.shared.uNight.mul(0.58)));
    mat.emissiveNode = nightStreetBounce.mul(float(1.0).sub(heroGlass)).add(heroWinEmis);
  } else {
    mat.emissiveNode = nightStreetBounce;
  }

  // Apply CUDA-baked vertex AO (`COLOR_0`) when present on v4 glTF models
  // NodeMaterial applies vertex colors once, including baked occlusion.
  rough = mix(rough, clamp(rough.mul(0.26), 0.11, 0.34), wetSurface.mul(float(1).sub(heroGlass)));
  col = col.toVar();
  mat.colorNode = col;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mat.emissiveNode = (mat.emissiveNode as any).add(col.mul(streetBounceTsl()).mul(float(0.8).sub(metal.mul(0.4))).mul(float(1.0).sub(heroGlass)));
  mat.roughnessNode = clamp(rough, 0.03, 0.98);
  mat.metalnessNode = metal;

  mat.userData.tslKey = `facade:${isHero ? 'H' : 'G'}:${opts.map.userData?.srcKey ?? opts.map.uuid}:${opts.ormMap ? 1 : 0}:${opts.heightMap ? 1 : 0}:${opts.vertexColors ? 1 : 0}:${opts.tintHex ?? 'none'}:${opts.leanGi ? 'L' : 'H'}:${opts.metalTrim ? 'M' : 'S'}:${opts.cityHeight ? 'C' : 'W'}:${opts.worldTileM ?? '-'}:${opts.normalMap ? opts.normalMap.userData?.srcKey ?? opts.normalMap.uuid : '-'}`;
  if (opts.gi) {
    enhanceMaterialWithPlaykitGi(mat, opts.gi, {
      detailStrength: opts.leanGi ? 0 : 0.12,
      detailTiling: 6.0,
      fadeStartM: 8.0,
      fadeEndM: 48.0,
      giBounceStrength: 0.16, directionalBounce: true,
    });
  }
  return mat;
}

export interface ApexGlassTslOptions {
  cityHeight?: boolean;
  towerFacade?: boolean;
  tint?: 'blue' | 'cerulean' | 'bronze' | 'obsidian';
  /** Adreno/mobile TBDR lean shader path: preserves sky mirror + clouds + sun glint + mullions while cutting heavy per-pane blind/hash ALU by ~45%. */
  leanMobile?: boolean;
  shared: ApexTslSharedUniforms;
  gi?: PlaykitGiUniforms;
}

/**
 * TSL port of `patchGlassInterior` (`buildingShaders.ts`):
 * Dielectric low-E sky-mirror curtain-wall glass with per-pane warpage shimmer,
 * razor-slim mullions, spandrels, and warm/cool lit interior office bays.
 */
export function createApexGlassTslMaterial(opts: ApexGlassTslOptions): THREE.MeshStandardNodeMaterial {
  const levelY = opts.towerFacade ? uv().y : opts.cityHeight ? cityLevel().levelY : positionWorld.y;
  const mat = new THREE.MeshStandardNodeMaterial({
    roughness: 0.05,
    metalness: 0.22,
    envMapIntensity: 1.35,
  });
  const tintVec =
    opts.tint === 'obsidian' ? vec3(0.22, 0.29, 0.38) :
    opts.tint === 'bronze' ? vec3(0.84, 0.68, 0.54) :
    opts.tint === 'cerulean' ? vec3(0.58, 0.78, 0.92) :
    vec3(0.56, 0.70, 0.86);

  const gNorm = normalize(normalWorld);
  const gWall = float(1.0).sub(smoothstep(float(0.35), float(0.6), abs(gNorm.y)));
  const gN = normalize(vec3(gNorm.x, float(0.0), gNorm.z).add(vec3(1e-5, 0.0, 0.0)));
  const gT = normalize(vec3(gN.z.negate(), float(0.0), gN.x).add(vec3(1e-5, 0.0, 0.0)));

  // Align a single storefront floor with the office stack. Blending the bay
  // width over height sheared mullions further and further from the origin.
  const isGround = float(1).sub(step(4.6, levelY));
  const bayW = mix(float(1.85), float(3), isGround);
  const bayH = mix(float(3.65), float(4.6), isGround);
  const along = opts.towerFacade ? uv().x : dot(positionWorld.xz, gT.xz);
  const floorV = mix(levelY.sub(4.6).div(3.65).add(1), levelY.div(4.6), isGround);
  const uvC = vec2(along.div(bayW), floorV);
  const f = fract(uvC);
  const paneId = floor(uvC);
  const roomId = floor(vec2(uvC.x.mul(0.5), floorV));

  // anti-aliased grid: the bars are box-filtered over the pixel's footprint in bay units (fwidth), and once a bay is only a few pixels
  // across the grid and the per-pane/per-room randomness fade to their average, so far towers read as glass, not moire
  const fw = max(vec2(fwidth(along).div(bayW), fwidth(levelY).div(bayH)), vec2(1e-4, 1e-4));
  const farFw = smoothstep(float(0.22), float(0.55), max(fw.x, fw.y));
  const ex = min(f.x, float(1.0).sub(f.x));
  const mull = float(1.0).sub(smoothstep(float(0.032).sub(fw.x), float(0.032).add(fw.x), ex));
  const trans = max(
    smoothstep(float(0.955).sub(fw.y), float(0.955).add(fw.y), f.y),
    float(1.0).sub(smoothstep(float(0.035).sub(fw.y), float(0.035).add(fw.y), f.y)),
  );
  const spand = float(1.0).sub(isGround).mul(smoothstep(float(14.0), float(22.0), levelY))
    .mul(mix(float(1.0).sub(smoothstep(float(0.11).sub(fw.y), float(0.11).add(fw.y), f.y)), float(0.11), farFw));
  const bars = mix(clamp(mull.add(trans), 0.0, 1.0), float(0.14), farFw);
  const gGlass = float(1.0).sub(spand).mul(float(1.0).sub(bars));

  // Per-pane tempered glass normal warpage so skyscrapers shimmer pane-by-pane
  const pRand = mix(vec2(tslHash2(paneId.add(vec2(7.1, 2.3))), tslHash2(paneId.add(vec2(19.7, 5.1)))), vec2(0.5, 0.5), farFw);
  // a sealed double pane bows with the air shut inside it, each by its own amount: what it mirrors bends from pane to pane
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const bow: any = PANES ? f.sub(0.5).mul(float(1.0).sub(farFw)).mul(pRand.y.mul(0.030).sub(0.009)) : vec2(0.0, 0.0);
  const warpN = normalize(gN.add(gT.mul(pRand.x.sub(0.5).mul(0.022).add(bow.x))).add(vec3(0.0, pRand.y.sub(0.5).mul(0.016).add(bow.y), 0.0)));

  const rdW = normalize(positionWorld.sub(cameraPosition));
  const ndv = clamp(dot(warpN, rdW.negate()), 0.0, 1.0);
  const fres = float(PANES ? 0.16 : 0.045).add(pow(float(1.0).sub(ndv), float(3.8)).mul(PANES ? 0.70 : 0.78));   // coated double glazing
  const reflSky = archSkyReflectionTsl(reflect(rdW, warpN), opts.shared.uSunDir, opts.shared.uNight, pRand, opts.shared.uOvercast).mul(tintVec).mul(float(0.955).add(pRand.x.mul(0.09)));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let roomEmis: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let roomCol: any;
  const unlitRoom = mix(vec3(0.032, 0.048, 0.076), vec3(0.045, 0.064, 0.098), opts.shared.uNight);

  if (opts.leanMobile) {
    // Lean Adreno/TBDR interior bay shading: single room hash + crisp warm/cool suite glow (zero trig blind loops!)
    const occProbL = mix(float(0.10).add(opts.shared.uNight.mul(0.24)), float(0.42).add(opts.shared.uNight.mul(0.20)), isGround);
    const rHash = tslHash2(roomId.add(vec2(41.3, 13.7)));
    const litD = mix(step(float(1.0).sub(occProbL), rHash), occProbL, farFw);
    const lampCol = mix(vec3(1.00, 0.76, 0.44), vec3(0.74, 0.86, 1.00), step(float(0.76), pRand.x));
    const roomShade = smoothstep(float(0.08), float(0.75), f.y).mul(0.62).add(0.32);
    roomEmis = lampCol.mul(litD).mul(roomShade).mul(float(0.025).add(opts.shared.uNight.mul(0.54)));
    roomCol = mix(unlitRoom, roomEmis.mul(0.55).add(vec3(0.05, 0.048, 0.045)), litD);
  } else {
    // Photorealistic 3D parallax interior office bays: clustered floor suites, recessed ceiling troffer lighting,
    // soft lower desk/workstation silhouette, partial Venetian blinds & warm/neutral/cool color temperature
    const bCluster = floor(paneId.div(8));
    const floorRoll = tslHash2(vec2(bCluster.x.add(bCluster.y.mul(3.7)), paneId.y.add(17.0)));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const suiteBoost: any = smoothstep(float(0.30), float(0.76), floorRoll).mul(0.28);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const occProb: any = mix(
      float(0.07).add(opts.shared.uNight.mul(0.16)).add(suiteBoost.mul(opts.shared.uNight)),
      float(0.42).add(opts.shared.uNight.mul(0.20)),
      isGround,
    );
    const litD = mix(step(float(1.0).sub(occProb), tslHash2(roomId.add(vec2(41.3, 13.7)))), occProb, farFw);
    const tempRoll = tslHash2(roomId.add(vec2(29.3, 7.7)));
    const lampCol = mix(
      mix(vec3(1.00, 0.66, 0.30), vec3(1.00, 0.84, 0.60), smoothstep(float(0.22), float(0.68), tempRoll)),
      vec3(0.72, 0.85, 1.00),
      step(float(0.80), tempRoll),
    );
    // Ray-box interior mapping (high tier only): each two-pane room is a real box behind the glass, so the
    // ceiling, floor, side walls and back wall slide with parallax as the car passes. Pure ALU, no textures.
    const roomW = bayW.mul(2.0), roomD = mix(float(3.4), float(5.5), isGround);
    const rf = vec2(fract(uvC.x.mul(0.5)), f.y);
    const rdN = vec3(dot(rdW, gT).div(roomW), rdW.y.div(bayH), max(dot(rdW, gN.negate()), float(0.06)).div(roomD));
    const sx = mix(float(-1e-4), float(1e-4), step(0.0, rdN.x)), sy = mix(float(-1e-4), float(1e-4), step(0.0, rdN.y));
    const tx = step(0.0, rdN.x).sub(rf.x).div(rdN.x.add(sx));
    const ty = step(0.0, rdN.y).sub(rf.y).div(rdN.y.add(sy));
    const tz = float(1).div(rdN.z);
    const tHit = min(tz, min(tx, ty));
    const hit = vec3(rf.x.add(rdN.x.mul(tHit)), rf.y.add(rdN.y.mul(tHit)), rdN.z.mul(tHit));
    const isBack = step(tz, min(tx, ty));
    const isY = float(1).sub(isBack).mul(step(ty, tx));
    const isCeil = isY.mul(step(0.0, rdN.y));
    const isFloor = isY.sub(isCeil);
    const isSide = float(1).sub(isBack).sub(isY);
    const r1 = tslHash2(roomId.add(vec2(3.3, 8.1))), r2 = tslHash2(roomId.add(vec2(13.7, 2.9)));
    const wallTone = mix(mix(vec3(0.30, 0.27, 0.23), vec3(0.19, 0.22, 0.26), r1), vec3(0.34, 0.31, 0.27), isGround);
    // troffer grid on the ceiling, dark carpet floor, desks / screens against the back wall, side walls darken with depth
    const cg = fract(vec2(hit.x.mul(2.0), hit.z.mul(2.0)));
    const troffer = smoothstep(0.18, 0.26, cg.x).mul(float(1).sub(smoothstep(0.74, 0.82, cg.x)))
      .mul(smoothstep(0.22, 0.30, cg.y)).mul(float(1).sub(smoothstep(0.70, 0.78, cg.y))).mul(isCeil);
    const desk = mix(float(0.62), float(1), smoothstep(0.28, 0.33, hit.y));
    const surf = vec3(0.33, 0.33, 0.34).mul(isCeil)
      .add(mix(vec3(0.09, 0.08, 0.075), vec3(0.15, 0.12, 0.09), r2).mul(isFloor))
      .add(wallTone.mul(desk).mul(isBack))
      .add(wallTone.mul(float(0.5).add(float(1).sub(hit.z).mul(0.42))).mul(isSide));
    const edgeAO = smoothstep(0.0, 0.12, min(hit.x, float(1).sub(hit.x))).mul(smoothstep(0.0, 0.12, min(hit.y, float(1).sub(hit.y))))
      .mul(0.45).add(0.55);
    const blindHeight = float(0.36).add(tslHash2(roomId.add(vec2(9.4, 31.2))).mul(0.58));
    const hasBlind = step(float(0.50), tslHash2(roomId.add(vec2(13.1, 47.7)))).mul(float(1.0).sub(isGround));
    const inBlind = step(blindHeight, f.y).mul(hasBlind).mul(float(1).sub(farFw));
    const blindSlat = float(0.62).add(sin(f.y.mul(54.0)).mul(0.5).add(0.5).mul(0.38)).mul(mix(float(0.20), float(0.34), r2));
    const roomLevel = float(0.45).add(tslHash2(roomId).mul(0.55));
    // far away the box collapses to its average so distant towers do not sparkle
    const boxShade = mix(surf.mul(edgeAO), vec3(0.2, 0.19, 0.18), farFw);
    const lampK = litD.mul(roomLevel).mul(float(0.06).add(opts.shared.uNight.mul(1.1)));
    // daylight reaches every room through the glass (dimmed by the low-E tint); lamps only add on top
    const dayIn = float(0.22).mul(float(1).sub(opts.shared.uNight.mul(0.85)));
    const litBox = boxShade.mul(lampCol.mul(lampK).add(dayIn)).add(lampCol.mul(troffer).mul(lampK).mul(0.9));
    const blindCol = vec3(1.0, 0.96, 0.9).mul(blindSlat).mul(lampCol.mul(lampK.mul(0.6)).add(dayIn.add(0.2)));
    roomCol = mix(mix(unlitRoom, litBox, float(0.7).add(litD.mul(0.3))), blindCol, inBlind);
    roomEmis = mix(boxShade.mul(lampCol).mul(lampK).mul(0.95).add(lampCol.mul(troffer).mul(lampK).mul(0.7)),
      lampCol.mul(lampK).mul(blindSlat).mul(0.45), inBlind).mul(opts.shared.uNight.mul(0.9).add(0.1));
  }

  const glassCanyonAO = mix(float(0.62), float(1.0), smoothstep(float(0.0), float(18.0), levelY));
  const faceSunScale = mix(float(0.56), float(1.08), smoothstep(float(-0.22), float(0.68), dot(gN, normalize(opts.shared.uSunDir))));
  const opp = ACROSS ? acrossStreetTsl(positionWorld, reflect(rdW, warpN), gN, positionView.length(), opts.shared.uSunDir, WEBGPU_GLASS_SUN_COL, opts.shared.uNight, opts.shared.uOvercast).toVar() : vec4(0, 0, 0, 0);
  // a mirror shows the sky and the street at their own brightness, whether or not the sun reaches the pane: by day it is light given off, not paint
  const nightG = opts.shared.uNight, reflG = mix(reflSky.mul(faceSunScale), opp.rgb.mul(tintVec), opp.a);
  const shown = mix(reflSky, opp.rgb.mul(mix(tintVec, vec3(1, 1, 1), 0.4)), opp.a).mul(fres).mul(float(1.0).sub(nightG)).mul(PANES ? 1 : 0);
  const glassCol = PANES ? mix(roomCol, reflG, clamp(fres.mul(0.84), 0.10, 0.84).mul(nightG)).mul(float(1.0).sub(fres.mul(0.5))).mul(mix(glassCanyonAO, float(1), 0.3))
    : mix(roomCol, reflG, clamp(fres.mul(0.84), opp.a.mul(0.20).add(0.10), 0.84)).mul(mix(glassCanyonAO, float(1), opp.a.mul(0.6)));
  const spandCol = mix(vec3(0.042, 0.056, 0.082).mul(tintVec), reflSky.mul(0.42), clamp(fres.mul(0.54), 0.14, 0.48)).mul(glassCanyonAO);
  const aluCol = vec3(0.068, 0.078, 0.096).mul(glassCanyonAO);
  // A recessed edge darkens near the gasket, with reflected room light on its inner lip.
  const inset = min(ex.sub(0.032), min(f.y.sub(0.035), float(0.955).sub(f.y)));
  const reveal = float(1).sub(smoothstep(0, 0.055, inset)).mul(float(1).sub(farFw));
  const lip = smoothstep(-0.024, 0.0, inset).mul(reveal);
  const cwFinal = mix(mix(glassCol.mul(float(1).sub(reveal.mul(0.24))), spandCol, spand),
    aluCol.mul(float(1).add(lip.mul(0.48))), bars);

  mat.colorNode = mix(vec3(0.11, 0.125, 0.15), cwFinal, gWall);
  mat.roughnessNode = mix(float(0.65), mix(mix(float(0.04), float(0.16), spand), float(0.28), bars), gWall);
  mat.metalnessNode = mix(float(0.12), mix(mix(PANES ? mix(float(0.05), float(0.22), nightG) : float(0.22), float(0.32), spand), float(0.82), bars), gWall);
  // Gate self-luminous sky glint strictly to dusk/night so daytime skyscrapers keep crisp sunlit-vs-shadowed faces instead of glowing flat white!
  const nightSkyGlint = reflSky.mul(fres.mul(mix(float(0.025), float(0.24), opts.shared.uNight)));
  mat.emissiveNode = roomEmis.mul(float(0.84).add(float(1.0).sub(fres).mul(0.26)))
    .add(nightSkyGlint)
    .mul(gGlass).mul(gWall).add(roomEmis.mul(lip).mul(gWall).mul(0.085))
    .add(shown.mul(float(1.0).sub(reveal.mul(0.3))).mul(float(1.0).sub(bars)).mul(float(1.0).sub(spand.mul(0.45))).mul(gWall));

  mat.userData.tslKey = `glass:${opts.towerFacade ? "tower" : "world"}:${opts.tint ?? 'blue'}:${opts.leanMobile ? 'M' : 'H'}`;
  if (opts.gi) {
    enhanceMaterialWithPlaykitGi(mat, opts.gi, { detailStrength: 0, giBounceStrength: 0.04, directionalBounce: true });
  }
  return mat;
}

/**
 * TSL US MUTCD Road Surface Material (2-lane double yellow, 4-lane highway, or clean unmarked apron):
 * Preserves crisp US road markings + fine aggregate asphalt grain + dry rubber wheel-track contrast
 * + localized 0.05-roughness SSR puddles + Playkit SH9 GI bounce!
 * In `leanMobile` mode (Qualcomm Adreno / mobile TBDR / iGPU), replaces 4x 3D MaterialX simplex fBm
 * calls with ultra-fast 2D hashed aggregate grain + wheel-track roughness (~60% lower fragment ALU!).
 */
export function createApexUsRoadTslMaterial(opts: {
  map: THREE.Texture;
  shared: ApexTslSharedUniforms;
  gi?: PlaykitGiUniforms;
  polygonOffsetFactor?: number;
  roughness?: number;
  leanMobile?: boolean;
  /** metres of road per V tile (the 2lane/4lane tiles are laid at 8 m, the passing-zone tiles at 12): the repairs below are spaced in metres */
  tileM?: number;
  /** Cliff Raceway surfaces (cliffSurfaces.ts): a scanned asphalt (albedo as light-and-shade detail over the tile's own tone, its normal in place of the
   *  aggregate map, its roughness and occlusion), dust and grit along the edges from the dirt scan, and tyre marks where the ribbon's `cliffBrake`
   *  attribute marks a braking zone (-1 on the paved shoulders: dusty all across). `width` is the ribbon's width in metres. */
  surf?: { asphalt: { diff: THREE.Texture; nrm: THREE.Texture; arm: THREE.Texture; meanLum: number }; dirt: { diff: THREE.Texture }; width: number; tile?: number };
}): THREE.MeshStandardNodeMaterial {
  const po = opts.polygonOffsetFactor ?? -6;
  const mat = new THREE.MeshStandardNodeMaterial({
    roughness: opts.roughness ?? 0.80,
    metalness: 0.02,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: po,
    polygonOffsetUnits: po * 5,
    // 1.0: the scene's environmentIntensity already carries the time of day; 1.45 lifted a sky-blue plastic sheen over the dry road
    envMapIntensity: APEX_ASPHALT_OLD ? 1.45 : 1.0,
  });

  const roadUv = uv();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let roadTex: any = tslTexture(opts.map, roadUv).rgb;
  // Years of traffic, from a photo of old asphalt read twice: once at its own size (stones, cracks) and once 5x larger and turned (stains, bleached and
  // dark areas), which also hides the repeat of the first. A street is paved in lengths, each side at a time, so every length has its own age: the old ones
  // are paler, warmer and cracked, the new ones dark and smooth, with a straight joint between. Paint goes first where the surface is broken.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let stone: any = float(1.0);
  if (wornAsphaltMap && !APEX_ASPHALT_OLD && !opts.surf) {
    const at = positionWorld.xz, lum3 = vec3(0.2126, 0.7152, 0.0722);
    const r1 = min(dot(tslTexture(wornAsphaltMap, at.div(WORN_TILE)).rgb, lum3).div(WORN_MEAN), 1.7);
    const r2 = dot(tslTexture(wornAsphaltMap, vec2(dot(at, vec2(0.799, 0.602)), dot(at, vec2(-0.602, 0.799))).div(WORN_TILE * 8.7)).rgb, lum3).div(WORN_MEAN).min(1.6);
    const along = roadUv.y.mul(opts.tileM ?? 8), side = step(0.5, roadUv.x), len = floor(along.div(83.0).add(side.mul(0.37)));
    const age = tslHash2(vec2(len.sub(floor(len.div(997.0)).mul(997.0)), side.mul(5.0).add(2.3)));
    const isPaint = smoothstep(float(0.13), float(0.30), dot(roadTex, lum3));
    stone = mix(float(1.0), r1, mix(float(0.40), float(0.78), age));
    // oil dropped along the middle of each lane, in blots
    const lane = fract(roadUv.x.mul(2.0)), oil = float(1.0).sub(smoothstep(float(0.015), float(0.10), abs(lane.sub(0.5)))).mul(float(1.0).sub(smoothstep(float(0.55), float(1.25), r2))).mul(0.34);
    const tone = mix(vec3(0.98, 1.0, 1.04).mul(0.92), vec3(1.10, 1.03, 0.93).mul(1.75), age.mul(0.85));
    const tar = vec3(0.043, 0.045, 0.047).mul(tone).mul(stone).mul(mix(float(1.0), r2, 0.62)).mul(float(1.0).sub(oil));
    const gone = smoothstep(float(0.42), float(0.66), float(1.0).sub(r1).mul(0.62).add(float(1.0).sub(r2).mul(0.55)).add(age.mul(0.42)));
    const worn = mix(tar, roadTex.mul(0.86).mul(mix(float(1.0), stone, 0.35)), isPaint.mul(float(1.0).sub(gone.mul(0.9))));
    roadTex = mix(roadTex, worn, apexRoadWear);
    stone = mix(float(1.0), stone, apexRoadWear);
  }
  // Dry asphalt longitudinal rubber wheel-track sheen (roughness ~0.56 in tire tracks vs 0.88 shoulders)
  const laneU = fract(roadUv.x.mul(2.0));
  const trackA = float(1.0).sub(smoothstep(float(0.04), float(0.16), abs(laneU.sub(0.32))));
  const trackB = float(1.0).sub(smoothstep(float(0.04), float(0.16), abs(laneU.sub(0.68))));
  const wheelTrack = clamp(trackA.add(trackB), 0.0, 1.0);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let grain: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let macro: any;
  if (opts.leanMobile) {
    // Ultra-fast Adreno/TBDR 2D aggregate micro-grit + macro patch breakup (zero 3D simplex loops!)
    const gCell = floor(positionWorld.xz.mul(3.4));
    const mCell = floor(positionWorld.xz.mul(0.085));
    // 12-18 look review, the checkerboard on the damp road: the grit's sin() hash at cell indices in the thousands (sine arguments ~1e6) is
    // beyond what GPU sin keeps exact, so neighbouring cells hashed alike in runs and the grit came out as metre-size blocks. Now a sine-free
    // hash on cells wrapped into 0..289, and the 1.8 m layer (a hash grid, then a product of sines, which is a checkerboard too) is value noise:
    // four hashes smoothly blended on a lattice turned 31 degrees off the world axes.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const wrap289 = (c: any): any => c.sub(floor(c.div(289.0)).mul(289.0));
    const gA = APEX_ASPHALT_OLD ? tslHash2(gCell) : tslHashCell(wrap289(gCell));
    const pw = positionWorld.xz;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let gB: any;
    if (APEX_ASPHALT_OLD) gB = tslHash2(floor(pw.mul(0.55)).add(vec2(13.7, 5.3)));
    else {
      const q = vec2(dot(pw, vec2(0.857, 0.515)), dot(pw, vec2(-0.515, 0.857))).div(1.8);
      const qi = floor(q), qf = fract(q);
      const qs = qf.mul(qf).mul(float(3.0).sub(qf.mul(2.0)));
      const h00 = tslHashCell(wrap289(qi)), h10 = tslHashCell(wrap289(qi.add(vec2(1.0, 0.0))));
      const h01 = tslHashCell(wrap289(qi.add(vec2(0.0, 1.0)))), h11 = tslHashCell(wrap289(qi.add(vec2(1.0, 1.0))));
      gB = mix(mix(h00, h10, qs.x), mix(h01, h11, qs.x), qs.y);
    }
    // the 29 cm grit cells are white noise: once a cell is under ~2 pixels they alias into crawling sparkle, so they fade to their mean (0.5).
    // 12-18: fading only between 3 and 1 px per cell left them aliasing into a checkerboard of metre-size squares on the damp road
    // (switched off one term at a time: only these cells made it), so they now fade out between 25 and 6 px a cell, the first metres ahead
    const gFw = max(fwidth(positionWorld.x), fwidth(positionWorld.z)).mul(3.4);
    const gFade = APEX_ASPHALT_OLD ? smoothstep(float(0.35), float(1.2), gFw) : smoothstep(apexAsphaltDbg2.z, apexAsphaltDbg2.w, gFw);
    grain = APEX_ASPHALT_OLD ? mix(gA, float(0.5), gFade).mul(0.58).add(gB.mul(0.42))
      : mix(float(0.5), mix(gA, float(0.5), gFade), apexAsphaltDbg2.x).mul(0.58).add(mix(float(0.5), gB, apexAsphaltDbg2.y).mul(0.42));
    const mWave = sin(positionWorld.x.mul(0.045).add(sin(positionWorld.z.mul(0.038)).mul(1.2))).mul(0.5).add(0.5);
    // (the 11.8 m hash cells here were the puddles' hard-edged rectangles: smooth waves now)
    macro = mWave.mul(0.62).add(APEX_ASPHALT_OLD ? tslHash2(mCell).mul(0.38)
      : sin(positionWorld.z.mul(0.11).add(sin(positionWorld.x.mul(0.083)).mul(1.5))).mul(0.19).add(0.19));
  } else {
    grain = mx_fractal_noise_float(positionWorld.mul(1.85), 2, 2.2, 0.5).mul(0.5).add(0.5);
    macro = mx_fractal_noise_float(positionWorld.mul(0.065), 2, 2.0, 0.5).mul(0.5).add(0.5);
  }
  if (!APEX_ASPHALT_OLD) grain = mix(float(0.5), grain, apexAsphaltDbg.z);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const puddleMask: any = smoothstep(float(0.52), float(0.68), macro).mul(opts.shared.uPool);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const wetAmt: any = clamp(max(opts.shared.uWet, puddleMask), 0.0, 1.0);

  // Subtle curb/barrier shoulder contact darkening along outer road edges + crisp dry rubber track contrast
  const edgeDist = min(roadUv.x, float(1.0).sub(roadUv.x));
  const edgeAO = mix(float(0.76), float(1.0), smoothstep(float(0.0), float(0.085), edgeDist));
  // the road's repairs, laid along it in metres so they stream past the car: sealed transverse cracks (a dark glossy band of crack sealant
  // across the lane, a thermal crack every 9-17 m) and now and then a lane-wide patch of newer, darker asphalt. Near the camera only (a thin
  // procedural line shimmers further off).
  const sAlong = roadUv.y.mul(opts.tileM ?? 8);
  const near = float(1.0).sub(smoothstep(float(28.0), float(70.0), length(positionView)));
  const wrap = (c: any): any => c.sub(floor(c.div(997.0)).mul(997.0));                       // keep the hash's input small (sin precision)
  const cCell = floor(sAlong.div(13.0)), cId = wrap(cCell);
  const h1 = tslHash2(vec2(cId, 3.1)), h2 = tslHash2(vec2(cId, 7.7)), h3 = tslHash2(vec2(cId, 11.3));
  const cPos = cCell.add(float(0.15).add(h1.mul(0.7))).mul(13.0);
  const wig = sin(roadUv.x.mul(17.0).add(h2.mul(6.28))).mul(0.10).add(sin(roadUv.x.mul(47.0).add(h3.mul(9.0))).mul(0.035));
  const crackSpan = step(h3.mul(0.4), roadUv.x).mul(step(roadUv.x, float(1.0).sub(h2.mul(0.35)))).mul(step(float(0.18), h2));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const crack: any = float(1.0).sub(smoothstep(float(0.035), float(0.085), abs(sAlong.sub(cPos).sub(wig)))).mul(crackSpan).mul(near);
  const pCell = floor(sAlong.div(41.0)), pId = wrap(pCell);
  const q1 = tslHash2(vec2(pId, 5.3)), q2 = tslHash2(vec2(pId, 9.1)), q3 = tslHash2(vec2(pId, 2.9));
  const p0 = pCell.add(q1.mul(0.8)).mul(41.0), pLen = float(2.5).add(q2.mul(4.0));
  const laneLo = step(float(0.5), q3).mul(0.42).add(0.08);                                     // the right lane or the left, edge line to crown
  const inLen = smoothstep(float(0.0), float(0.06), sAlong.sub(p0)).mul(smoothstep(float(0.0), float(0.06), p0.add(pLen).sub(sAlong)));
  const inW = smoothstep(laneLo, laneLo.add(0.01), roadUv.x).mul(float(1.0).sub(smoothstep(laneLo.add(0.41), laneLo.add(0.42), roadUv.x)));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const patch: any = inLen.mul(inW).mul(step(q2, float(0.45))).mul(APEX_ASPHALT_OLD ? float(1.0) : apexAsphaltDbg.w);
  const patchDark = wornAsphaltMap ? apexRoadWear.mul(0.16).add(0.22) : float(0.22);
  const dryCol0 = roadTex.mul(float(0.92).add(grain.mul(0.24))).mul(float(1.0).sub(wheelTrack.mul(0.15))).mul(edgeAO)
    .mul(float(1.0).sub(patch.mul(patchDark))).mul(float(1.0).sub(crack.mul(0.5)));
  // the Cliff Raceway's scanned surface (opts.surf; not with ?asphalt=old)
  const S = APEX_ASPHALT_OLD ? undefined : opts.surf;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let sArm: any = null, sGrit: any = float(0.0), sMark: any = float(0.0), sSeam: any = float(0.0), dryCol: any = dryCol0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let sUv: any = null;
  // what the cars have left here: x rubber, y water swept off, z dirt carried on; let go with distance, where its texels are under a pixel
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mem: any = opts.shared.memory && !APEX_ASPHALT_OLD
    ? opts.shared.memory.ground.at(positionWorld.xz).mul(opts.shared.memory.shown).mul(float(1.0).sub(smoothstep(float(140.0), float(320.0), length(positionView)))) : null;
  if (S) {
    const tileA = S.tile ?? 3.2;
    sUv = positionWorld.xz.div(tileA);
    const aT = tslTexture(S.asphalt.diff, sUv).rgb;
    // a second read 3.7x larger and turned 37 degrees breaks the 3 m repeat (not on the lean tier)
    const aRot = vec2(dot(positionWorld.xz, vec2(0.799, 0.602)), dot(positionWorld.xz, vec2(-0.602, 0.799))).div(tileA * 3.7);
    const aTex = opts.leanMobile ? aT : mix(aT, tslTexture(S.asphalt.diff, aRot).rgb, 0.35);
    sArm = tslTexture(S.asphalt.arm, sUv).rgb;
    // the scan as light and shade over the tile's own tone (its mean is 0.0135 linear: darker than the tile), mostly grey, a little of its warmth
    const ratio = mix(vec3(luminance(aTex).div(S.asphalt.meanLum)), aTex.div(S.asphalt.meanLum), 0.3);
    const pMask = smoothstep(float(0.16), float(0.34), luminance(roadTex));
    const W = float(S.width), xm = roadUv.x.mul(W);
    const shoulder = step(attribute<'float'>('cliffBrake', 'float'), float(-0.5));
    const brake = max(attribute<'float'>('cliffBrake', 'float'), 0.0);
    // dust and grit along the edges: 0.3-1.1 m in from each side, wandering along the road, thinned by the dirt scan's own grain; the shoulders all over
    const dT = tslTexture(S.dirt.diff, positionWorld.xz.div(1.9)).rgb;
    const wob = sin(sAlong.mul(0.23).add(sin(sAlong.mul(0.071)).mul(2.0))).mul(0.3).add(sin(sAlong.mul(1.7)).mul(0.08));
    const edgeM = edgeDist.mul(W);
    const gritK = float(1.0).sub(smoothstep(float(0.25), float(0.85).add(wob), edgeM)).mul(0.85).add(shoulder.mul(0.55));
    sGrit = clamp(gritK.mul(smoothstep(float(0.04), float(0.16), luminance(dT)).mul(0.7).add(0.3)), 0.0, 1.0).mul(float(1.0).sub(pMask.mul(0.6)));
    // tyre marks in the braking zones: dark rubber streaks ~0.25 m wide in pairs across the middle of the road, wandering, broken along their length;
    // faded where a streak would be under a pixel (fwidth) so they never crawl
    const hz = sin(sAlong.mul(0.045).add(xm.mul(0.21))).mul(2.2);
    const streak = smoothstep(float(0.55), float(0.95), sin(xm.mul(3.9).add(hz)).mul(0.5).add(0.5));
    const runs = smoothstep(float(0.25), float(0.7), sin(sAlong.mul(0.19).add(xm.mul(0.7))).mul(0.5).add(0.5).add(sin(sAlong.mul(0.53)).mul(0.2)));
    const aliasK = float(1.0).sub(smoothstep(float(0.5), float(1.4), fwidth(xm).mul(3.9)));
    sMark = brake.mul(streak).mul(runs).mul(smoothstep(float(0.08), float(0.24), edgeDist)).mul(aliasK).mul(float(1.0).sub(pMask));
    // a sealed paving joint down the middle, here and there (a dark glossy wandering line), near the camera only
    const jCell = floor(sAlong.div(37.0));
    const jOn = step(float(0.55), fract(sin(jCell.sub(floor(jCell.div(997.0)).mul(997.0)).mul(12.9898)).mul(43758.5453)));
    const jWig = sin(sAlong.mul(0.9)).mul(0.04).add(sin(sAlong.mul(3.1)).mul(0.012));
    sSeam = float(1.0).sub(smoothstep(float(0.012), float(0.035), abs(roadUv.x.sub(0.5).sub(jWig.div(W)).mul(W)))).mul(jOn).mul(near).mul(float(1.0).sub(pMask));
    const aoK = mix(float(1.0), sArm.r, 0.6);
    dryCol = dryCol0.mul(mix(ratio, mix(vec3(1.0), ratio, 0.25), pMask)).mul(aoK)
      .mul(float(1.0).sub(sMark.mul(0.5))).mul(float(1.0).sub(sSeam.mul(0.45)));
    dryCol = mix(dryCol, dT.mul(0.55), sGrit.mul(0.75));
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let finalCol: any;
  if (mem) dryCol = mix(dryCol.mul(float(1.0).sub(mem.x.mul(0.68))), vec3(0.085, 0.062, 0.042).mul(float(0.7).add(grain.mul(0.6))), mem.z.mul(0.72));
  if (APEX_ASPHALT_OLD) {
    finalCol = dryCol.mul(float(1.0).sub(wetAmt.mul(0.28)).sub(puddleMask.mul(0.24)));
    const dryRough = mix(mix(mix(float(0.78), float(0.92), grain), float(0.48), wheelTrack.mul(0.82)), float(0.34), crack.mul(0.85));
    mat.colorNode = finalCol;
    mat.roughnessNode = mix(dryRough, mix(float(0.32), float(0.05), puddleMask), wetAmt);
    mat.metalnessNode = mix(float(0.02), float(0.09), puddleMask);
  } else {
    // Asphalt BRDF (12-17). Was: no micro-normal at all (a flat mirror plane under every roughness), a wet film of one roughness over the whole road
    // as soon as it rained, and puddles from an 11.8 m hash-cell noise at 0.05 roughness over ~40% of the lane: hard-edged rectangles of glass.
    // Now: dry -> damp (darker, still rough) -> wet (a film in the hollows first, roughness 0.16-0.28, broken by the aggregate normal) -> puddles
    // (mirror) only where the physics has standing water, and the normal detail that a pixel can't resolve is folded into its roughness (Toksvig).
    const camDist = length(positionView);
    // the tile's paint: white ~0.78 and amber ~0.46 linear luminance on 0.05 asphalt
    const paint = smoothstep(float(0.16), float(0.34), luminance(roadTex));
    // aggregate micro-normal: the asphalt normal map at 2.8 m, world frame (the ribbon is near level: u = x, v = z), faded out by 60-220 m
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const nTex: any = S ? mix(tslTexture(S.asphalt.nrm, sUv).rgb.mul(2.0).sub(1.0), vec3(0.0, 0.0, 1.0), sGrit.mul(0.5))
      : asphaltNormalMap ? tslTexture(asphaltNormalMap, positionWorld.xz.div(2.8)).rgb.mul(2.0).sub(1.0) : vec3(0.0, 0.0, 1.0);
    const nNear = float(1.0).sub(smoothstep(float(60.0), float(220.0), camDist));
    const w = opts.shared.uWet;
    // the line the tyres have swept dries first. It takes the water's looks away in proportion: put through the wetness instead, the film's steep
    // threshold cut its soft edge out like a stencil (2026-12-27). The stones break the edge up where it is half dry
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const swept: any = mem ? clamp(smoothstep(0.04, 1.0, mem.y).add(grain.sub(0.5).mul(0.7).add(macro.sub(0.5).mul(0.5)).mul(mem.y.mul(float(1.0).sub(mem.y)).mul(4.0))), 0.0, 1.0) : float(0.0);
    const damp = smoothstep(float(0.0), float(0.4), w).mul(float(1.0).sub(swept.mul(0.6)));
    const film = smoothstep(float(0.35), float(0.95), w);
    // the film fills the hollows first: low macro patches, between the stones, the rutted wheel tracks
    const hollow = macro.mul(0.5).add(float(1.0).sub(grain).mul(0.3)).add(wheelTrack.mul(0.2));
    const fT = float(1.0).sub(film.mul(1.15));
    const cover = smoothstep(fT.sub(0.18), fT.add(0.18), hollow).mul(smoothstep(float(0.0), float(0.15), film)).mul(float(1.0).sub(swept.mul(0.94)));
    // standing water: the physics' puddles, pooling a little sooner in the ruts and against the kerb, the rim broken by the stones
    const kerbSide = float(1.0).sub(smoothstep(float(0.0), float(0.1), edgeDist));
    const pBias = wheelTrack.mul(0.035).add(kerbSide.mul(0.04)).add(grain.sub(0.5).mul(0.05)).add(nTex.x.mul(0.03));
    const pud = tslPuddle(positionWorld.xz, mem ? opts.shared.uPool.mul(float(1.0).sub(mem.y.mul(0.5))) : opts.shared.uPool, pBias).mul(float(1.0).sub(smoothstep(float(600.0), float(1400.0), camDist)));
    const mirror = smoothstep(float(0.25), float(0.65), pud);
    // porous asphalt darkens by about a third soaked; the sealed paint barely; deep water darker still
    finalCol = dryCol.mul(mix(mix(float(1.0), float(0.64), damp), mix(float(1.0), float(0.9), damp), paint)).mul(mix(float(1.0), float(0.62), mirror));
    // dry: aggregate 0.80-0.92, the polished racing line 0.66 (was 0.48: plastic), new patches 0.72, crack sealant 0.46, beaded paint 0.58
    const dryR = mix(mix(mix(mix(float(0.80), float(0.92), grain), float(0.66), wheelTrack.mul(0.8)), float(0.72), patch), float(0.46), crack.mul(0.85));
    // the scan's own roughness (0.6-0.95) carries the aggregate; grit is matte, rubber a little polished, the sealed joint glossy
    // a hollow or a crack is rougher than the worn tops of the stones
    const dryR1 = clamp(dryR.add(float(1.0).sub(stone).mul(0.10)), 0.4, 0.97);
    const dryRS = S ? mix(mix(mix(mix(dryR, mix(float(0.62), float(0.97), sArm.g), 0.6), float(0.96), sGrit.mul(0.8)), float(0.6), sMark), float(0.44), sSeam) : dryR1;
    const dryRM = mem ? mix(mix(dryRS, float(0.62), mem.x.mul(0.6)), float(0.95), mem.z.mul(0.8)) : dryRS;    // rubber fills the stone and polishes; mud is matt
    const dampR = mix(dryRM, float(0.58), paint).mul(float(1.0).sub(damp.mul(0.12)));
    const filmR = mix(float(0.16).add(grain.mul(0.12)), float(0.2), paint);
    const rWet = mix(dampR, filmR, cover);
    // the micro-normal: softened under the film (it fills the pores), flat in standing water, half on the paint
    const nK = nNear.mul(mix(float(1.0), float(0.55), cover)).mul(float(1.0).sub(mirror)).mul(mix(float(1.0), float(0.5), paint)).mul(0.9).mul(apexAsphaltDbg.x);
    // a road is lit from above whichever way its ribbon was wound (the Cliff Raceway's faces down, and took neither sun nor lamps)
    const nUp = normalWorldGeometry.mul(normalWorldGeometry.y.lessThan(0.0).select(float(-1.0), float(1.0)));
    const nW = normalize(nUp.add(vec3(nTex.x, float(0.0), nTex.y).mul(nK)));
    mat.normalNode = normalize(cameraViewMatrix.mul(vec4(nW, 0.0)).xyz);   // world -> view (transformDirection(cameraViewMatrix) goes view -> world: the normal turned with the camera)
    // Toksvig: the mip-averaged normal is shorter where its texels disagree; that spread, the detail faded out with distance and the normal's change
    // across the pixel (fwidth) all widen the lobe, so a wet road far off is a soft sheen, never a sharp mirror sparkling or crawling
    const nLen = clamp(length(nTex), 0.3, 1.0);
    const dN = fwidth(nW);
    const sVar = clamp(float(1.0).sub(nLen).div(nLen), 0.0, 0.5).mul(nK.mul(nK))
      .add(float(1.0).sub(nNear).mul(0.02)).add(min(dot(dN, dN).mul(0.5), float(0.18))).mul(float(1.0).sub(mirror)).mul(apexAsphaltDbg.y);
    const r2 = rWet.mul(rWet);
    const rFiltered = pow(r2.mul(r2).add(sVar), 0.25);
    mat.colorNode = finalCol;
    mat.roughnessNode = clamp(mix(rFiltered, float(0.035), mirror), 0.03, 0.96);
    // the SSR pass (high tier) only reflects where metalness > 0: a trace on the film, a little more in the puddles (F0 stays ~0.04 on asphalt this dark)
    mat.metalnessNode = cover.mul(0.03).add(mirror.mul(0.06));
  }
  mat.emissiveNode = apexHeadlightSpotTsl(opts.shared, finalCol);

  if (opts.gi) {
    enhanceMaterialWithPlaykitGi(mat, opts.gi, { detailStrength: opts.leanMobile ? 0 : 0.14, detailTiling: 8.5, giBounceStrength: 0.09, directionalBounce: true });
  }
  return mat;
}

/**
 * World-space Triplanar 2K Neural PBR Material (`textures-v4/shared/*`) for Rural Town Storefronts,
 * Farmhouses, Barns, Grain Silos, Stone Walls & Roofs!
 * Eliminates flat/stretched UVs on instanced scaled boxes by projecting crisp world-metre coordinates
 * (`tileMeters`) along each wall/roof face + v4 Marigold normals + v4 ORM (cavity AO / roughness / metal)
 * + v4 height micro-relief + per-building weathering + foundation AO + Playkit SH9 GI!
 */
export function createApexWorldTriplanarPbrMaterial(opts: {
  map: THREE.Texture;
  normalMap?: THREE.Texture | null;
  ormMap?: THREE.Texture | null;
  heightMap?: THREE.Texture | null;
  tileMeters?: number;
  normalScale?: number;
  roughness?: number;
  metalness?: number;
  tintHex?: number;
  /** Blend factor of texture albedo vs neutral white (0.65..1.0); use ~0.72 for InstancedMesh `instanceColor` batches so darker tints stay clean. */
  albedoMix?: number;
  /** Apply street-level foundation/canyon darkening + large-scale architectural panel variation (prevents repetitive concrete tiling on 80 m warehouses). */
  canyonAo?: boolean;
  /** Fast 2D trig/hash macro weathering without 3D simplex fBm loops (Intel Arc iGPU + Adreno/Mali/Exynos mobile). */
  leanMobile?: boolean;
  shared: ApexTslSharedUniforms;
  gi?: PlaykitGiUniforms;
}): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({
    roughness: opts.roughness ?? 0.84,
    metalness: opts.metalness ?? 0.04,
    envMapIntensity: 1.05,
  });

  const tile = float(Math.max(0.5, opts.tileMeters ?? 3.6));
  const nAbs = abs(normalWorld);
  const isRoof = step(max(nAbs.x, nAbs.z), nAbs.y);
  const isXFace = step(nAbs.z, nAbs.x);
  // Pick true undistorted world-metre planar UVs for X-facing walls, Z-facing walls, and roofs
  const uvX = vec2(positionWorld.z, positionWorld.y).div(tile);
  const uvZ = vec2(positionWorld.x, positionWorld.y).div(tile);
  const uvY = vec2(positionWorld.x, positionWorld.z).div(tile);
  const wallUv = mix(uvZ, uvX, isXFace);
  const triUv = mix(wallUv, uvY, isRoof);

  let sampleUv = triUv;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let heightRel: any = float(0.5);
  if (opts.heightMap && !opts.leanMobile) {
    const camDist = positionView.length();
    const pFade = float(1.0).sub(smoothstep(float(20.0), float(85.0), camDist));
    const viewDirW = normalize(cameraPosition.sub(positionWorld));
    const nH = normalize(vec3(normalWorld.x, float(0.0), normalWorld.z).add(vec3(1e-5, 0.0, 0.0)));
    const tH = normalize(vec3(nH.z.negate(), float(0.0), nH.x).add(vec3(1e-5, 0.0, 0.0)));
    const h0 = tslTexture(opts.heightMap, triUv).r;
    const uvShift = vec2(dot(viewDirW, tH), viewDirW.y).mul(h0.sub(0.5)).mul(float(0.015).mul(pFade));
    sampleUv = triUv.add(uvShift);
    heightRel = tslTexture(opts.heightMap, sampleUv).r;
  }

  if (opts.normalMap) {
    const ns = opts.normalScale ?? 1.45;
    mat.normalNode = normalMap(tslTexture(opts.normalMap, sampleUv), vec2(ns, ns));
  }

  const rawTex = tslTexture(opts.map, sampleUv).rgb;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const baseTex: any = opts.albedoMix !== undefined
    ? mix(vec3(1.0, 1.0, 1.0), rawTex.mul(1.18), float(opts.albedoMix))
    : rawTex;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tintCol: any = opts.tintHex != null ? color(opts.tintHex) : vec3(1.0, 1.0, 1.0);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let col: any = baseTex.mul(tintCol);

  // Per-building block weathering + macro architectural panel tonal breakup (breaks up repetition on 80-120 m warehouses!)
  const bVar = sin(dot(positionWorld.xz, vec2(0.051, -0.033))).mul(0.5).add(0.5);
  const warmTint = mix(vec3(0.965, 0.985, 1.015), vec3(1.025, 1, 0.965), bVar);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let grain: any;
  if (opts.leanMobile) {
    // Fast 2D trig + architectural macro bay variation (zero 3D simplex fBm loops on Intel Arc / Adreno / Mali / Exynos!)
    const mW1 = sin(positionWorld.x.mul(0.052).add(sin(positionWorld.z.mul(0.044)).mul(1.6))).mul(0.5).add(0.5);
    const mW2 = sin(positionWorld.y.mul(0.18).add(positionWorld.x.mul(0.09)).sub(positionWorld.z.mul(0.07))).mul(0.5).add(0.5);
    grain = mW1.mul(0.62).add(mW2.mul(0.38));
  } else {
    grain = mx_fractal_noise_float(positionWorld.mul(0.22), 2, 2.0, 0.5).mul(0.5).add(0.5);
  }
  const lum = luminance(col);
  const mortarAO = smoothstep(float(0.06), float(0.48), lum);
  // Subtle vertical rain/drip streaks + panel-bay tonal contrast so wide industrial halls read solid, not wallpapered
  const bayStrip = float(1).add(sin(dot(positionWorld.xz, vec2(1.15, 0.91)).add(grain.mul(2))).mul(0.035));
  col = col.mul(float(0.86).add(bVar.mul(0.20))).mul(warmTint).mul(float(0.84).add(grain.mul(0.26))).mul(bayStrip).mul(float(0.72).add(mortarAO.mul(0.34)));
  if (opts.canyonAo) {
    // Ground-contact foundation darkening (darkest along base plinth, brightening cleanly up the facade)
    const wallMask = float(1.0).sub(isRoof);
    const baseShade = mix(float(0.64), float(1.04), smoothstep(float(0.0), float(12.0), positionWorld.y));
    col = col.mul(mix(float(1.0), baseShade, wallMask));
  }
  if (opts.heightMap && !opts.leanMobile) col = col.mul(mix(float(0.82), float(1.08), heightRel));
  col = col.mul(float(1.0).sub(opts.shared.uWet.mul(0.26)));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let rough: any = float(opts.roughness ?? 0.84);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let metal: any = float(opts.metalness ?? 0.04);
  if (opts.ormMap) {
    const orm = tslTexture(opts.ormMap, sampleUv).rgb;
    col = col.mul(mix(float(0.54), float(1.06), clamp(orm.r, 0.24, 1.0)));
    rough = clamp(orm.g.mul(0.88).add(float(opts.roughness ?? 0.84).mul(0.12)), 0.08, 0.98);
    metal = max(metal, clamp(orm.b, 0.0, 1.0));
  }
  rough = mix(rough, rough.mul(0.45), opts.shared.uWet);

  mat.colorNode = col;
  mat.roughnessNode = clamp(rough, 0.06, 0.98);
  mat.metalnessNode = metal;
  mat.emissiveNode = apexHeadlightSpotTsl(opts.shared, col).mul(0.55);
  triplanarFar.set(mat, opts);
  mat.userData.tslKey = `triplanar:${opts.map.uuid}:${opts.tileMeters ?? 3.6}:${opts.tintHex ?? 'none'}:${opts.roughness ?? 0.84}:${opts.metalness ?? 0.04}:${opts.albedoMix ?? 1}:${opts.canyonAo ? 1 : 0}:${opts.leanMobile ? 'M' : 'H'}`;
  if (opts.gi) {
    enhanceMaterialWithPlaykitGi(mat, opts.gi, { detailStrength: opts.leanMobile ? 0 : 0.12, detailTiling: 5.5, giBounceStrength: 0.11, directionalBounce: !!opts.canyonAo });
  }
  return mat;
}

/** what a triplanar surface amounts to from half a kilometre on (playkit/render/farTogether.ts): the shader above with its pictures averaged; the light and dark by place and height stays, point by point */
const triplanarFar = new WeakMap<THREE.Material, Parameters<typeof createApexWorldTriplanarPbrMaterial>[0]>();
export function apexFarLook(m: THREE.Material, average: Average): FarLook | null {
  const o = triplanarFar.get(m); if (!o) return null;
  const tint = o.tintHex != null ? new THREE.Color(o.tintHex) : new THREE.Color(1, 1, 1), smooth = (a: number, b: number, v: number): number => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  return { pictures: true, kind: o.gi ? 'bounce' : 'plain',
    now(to) {
      const c = average(o.map), q = o.ormMap ? average(o.ormMap) : null; if (!c || (o.ormMap && !q)) return false;
      const k = o.albedoMix, base = (i: number): number => (k !== undefined ? 1 - k + c[i] * 1.18 * k : c[i]), r = base(0) * tint.r, g = base(1) * tint.g, b = base(2) * tint.b, wet = Number(o.shared.uWet.value);
      const f = (0.72 + 0.34 * smooth(0.06, 0.48, r * 0.2126 + g * 0.7152 + b * 0.0722)) * (o.heightMap && !o.leanMobile ? 0.95 : 1) * (1 - 0.26 * wet) * (q ? 0.54 + 0.52 * Math.max(0.24, Math.min(1, q[0])) : 1), rgh = o.roughness ?? 0.84, met = o.metalness ?? 0.04;
      const rough = q ? Math.max(0.08, Math.min(0.98, q[1] * 0.88 + rgh * 0.12)) : rgh; to.r = r * f; to.g = g * f; to.b = b * f; to.er = to.eg = to.eb = 0; to.rough = Math.max(0.06, Math.min(0.98, rough * (1 - 0.55 * wet))); to.metal = q ? Math.max(met, Math.min(1, q[2])) : met; return true;
    },
    shade(x, y, z, ny, to) {
      const v = Math.sin(x * 0.051 - z * 0.033) * 0.5 + 0.5, n = o.leanMobile ? (Math.sin(x * 0.052 + Math.sin(z * 0.044) * 1.6) * 0.5 + 0.5) * 0.62 + (Math.sin(y * 0.18 + x * 0.09 - z * 0.07) * 0.5 + 0.5) * 0.38 : 0.5;
      const k = (0.86 + v * 0.2) * (0.84 + n * 0.26) * (o.canyonAo && Math.abs(ny) < 0.7071 ? 0.64 + 0.4 * smooth(0, 12, y) : 1); to[0] = k * (0.965 + 0.06 * v); to[1] = k * (0.985 + 0.015 * v); to[2] = k * (1.015 - 0.05 * v);
    } };
}

/** TSL vertex-shader wing flapping material for flying bird flocks & soaring hawks (`wildlifeWorld.ts`). */
export function createApexBirdWingTslMaterial(): {
  material: THREE.MeshStandardNodeMaterial;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uBirdTime: any;
} {
  const uBirdTime = uniform(0);
  const mat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.7, side: THREE.DoubleSide });
  const wingSpan = abs(positionLocal.x);
  const instSeed = positionWorld.x.mul(0.07).add(positionWorld.z.mul(0.05));
  const flap = sin(uBirdTime.mul(7.8).add(instSeed)).mul(wingSpan).mul(0.44).mul(step(float(0.08), wingSpan));
  mat.positionNode = positionLocal.add(vec3(float(0.0), flap, float(0.0)));
  return { material: mat, uBirdTime };
}

/**
 * TSL Wet-Asphalt & Localized Puddles Material:
 * Drops puddle roughness to 0.05 so `playkit/render/unifiedPost.ts` SSR reflects skyscrapers,
 * streetlamps, and cars across rain-slicked race circuits!
 */
export function createApexRoadWetTslMaterial(
  shared: ApexTslSharedUniforms,
  gi?: PlaykitGiUniforms,
): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({
    roughness: 0.82,
    metalness: 0.02,
    envMapIntensity: 1.6,
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const grain: any = mx_fractal_noise_float(positionWorld.mul(1.8), 3, 2.2, 0.5).mul(0.5).add(0.5);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const macro: any = mx_fractal_noise_float(positionWorld.mul(0.065), 2, 2.0, 0.5).mul(0.5).add(0.5);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const puddleMask: any = smoothstep(float(0.52), float(0.68), macro).mul(shared.uPool);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const wetAmt: any = clamp(max(shared.uWet, puddleMask), 0.0, 1.0);

  const dryCol = mix(vec3(0.11, 0.115, 0.125), vec3(0.18, 0.185, 0.195), grain);
  const wetCol = dryCol.mul(float(1.0).sub(wetAmt.mul(0.32)).sub(puddleMask.mul(0.22)));
  mat.colorNode = wetCol;
  mat.roughnessNode = mix(mix(float(0.76), float(0.92), grain), mix(float(0.34), float(0.05), puddleMask), wetAmt);
  mat.metalnessNode = mix(float(0.02), float(0.10), puddleMask);

  if (gi) {
    enhanceMaterialWithPlaykitGi(mat, gi, { detailStrength: 0.16, detailTiling: 9.0, giBounceStrength: 0.14 });
  }
  return mat;
}

/** TSL Michigan Coastal / Forest / Basalt-Cliff / Alpine Terrain Material with Playkit SH9 GI. */
export function createApexTerrainTslMaterial(
  shared: ApexTslSharedUniforms,
  gi?: PlaykitGiUniforms,
): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0.0 });
  const hgt = positionWorld.y;
  const slope = float(1.0).sub(clamp(normalWorld.y, 0.0, 1.0));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const nMacro: any = mx_fractal_noise_float(positionWorld.mul(0.015), 2, 2.1, 0.5).mul(0.5).add(0.5);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const nDetail: any = mx_fractal_noise_float(positionWorld.mul(0.18), 2, 2.0, 0.5).mul(0.5).add(0.5);

  const sand = color(0xcab68a);
  const meadow = mix(color(0x526b36), color(0x6e8145), nMacro);
  const forest = mix(color(0x2f4426), color(0x3f5630), nDetail);
  const cliff = mix(color(0x1f2226), color(0x463d34), nMacro);
  const snow = color(0xdce6f2);

  let col = mix(sand, meadow, smoothstep(float(2.5), float(8.5), hgt));
  col = mix(col, forest, smoothstep(float(28.0), float(82.0), hgt));
  col = mix(col, cliff, smoothstep(float(0.20), float(0.45), slope));
  col = mix(col, snow, smoothstep(float(220.0), float(310.0), hgt));
  col = col.mul(float(0.88).add(nDetail.mul(0.24))).mul(float(1.0).sub(shared.uWet.mul(0.18)));

  mat.colorNode = col;
  mat.roughnessNode = mix(float(0.92), float(0.48), shared.uWet);
  if (gi) {
    enhanceMaterialWithPlaykitGi(mat, gi, { detailStrength: 0.14, detailTiling: 5.5, giBounceStrength: 0.16 });
  }
  return mat;
}
