// games/apex/src/foliage/impostorRing.ts
//
// Instanced outer-ring adapter for Neon's baked 8×8 hemi-octahedral impostors.
// Directly aligned with Apex's shared `cardLodUniforms.uNearR` IGN screen-door
// cross-fade band (`smoothstep(uNearR - 12.0, uNearR + 14.0, dist)`), so the
// integrator can swap or layer Neon impostors behind a flag with zero popping
// and zero holes — 1 draw call per tree variant.

import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import {
  abs,
  attribute,
  cameraPosition,
  cameraViewMatrix,
  clamp,
  cos,
  cross,
  dot,
  float,
  floor,
  fract,
  length,
  max,
  mix,
  normalize,
  positionLocal,
  screenCoordinate,
  sin,
  smoothstep,
  texture,
  
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { frameUniform as uniform } from '../../../../playkit/render/frameUniform';
import type { FoliageImpostorManifest, FoliageVariantManifest, FoliageWeatherState } from './types';
import { SUN_WEATHER_PRESET } from './adapter';

export interface ImpostorPlacement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Uniform scale multiplier (1 = native asset height). */
  readonly scale: number;
  /** Tree yaw rotation around +Y, radians. */
  readonly yaw: number;
  /** Optional subtle per-tree tint scalar (0.8..1.15). */
  readonly tint?: number;
}

export interface ImpostorRingOptions {
  /** Shared fade radius uniform (`cardLodUniforms.uNearR` in trees.ts). Defaults to `{ value: 246 }`. */
  readonly uNearR?: { value: number };
  /** Inner fade band width below `uNearR` (matches trees.ts: 12 m). */
  readonly fadeInnerM?: number;
  /** Outer fade band width above `uNearR` (matches trees.ts: 14 m). */
  readonly fadeOuterM?: number;
  readonly alphaTest?: number;
  readonly weather?: FoliageWeatherState;
  /** When false, disables IGN near dissolve (useful in lookdev comparisons). */
  readonly enableFadeRing?: boolean;
  /**
   * Optional outer hand-back radius: impostors dissolve out across `[uFarR - fadeInnerM, uFarR + fadeOuterM]` with the exact
   * complement of the photographic card fade-in (`trees.ts` cardLod) when the cards' own uNearR is set to `uFarR`.
   * Omitted = no outer fade (the original behaviour).
   */
  readonly uFarR?: { value: number };
  /** Allocate this many instance slots (>= placements.length) so the caller can rewrite `aPosScale`/`aYawTint` and `mesh.count` later. */
  readonly capacity?: number;
}

export interface ImpostorRingBatch {
  readonly mesh: THREE.InstancedMesh;
  readonly material: THREE.ShaderMaterial;
  readonly count: number;
  readonly variantId: string;
  readonly setWeather: (weather: FoliageWeatherState) => void;
  readonly setTime: (timeSec: number) => void;
  readonly setNearRadius: (nearR: number) => void;
  readonly dispose: () => void;
}

/**
 * Create a single-draw-call instanced impostor ring mesh for one tree variant.
 * Rotates baked tree-local normals by per-instance `aYaw` for accurate 24h lighting
 * and dissolves smoothly inside `[uNearR - fadeInnerM, uNearR + fadeOuterM]` using
 * the same interleaved gradient noise (IGN) threshold as `trees.ts`.
 */
export function createImpostorRingBatch(
  variant: FoliageVariantManifest,
  albedoTex: THREE.Texture,
  normalTex: THREE.Texture,
  placements: readonly ImpostorPlacement[],
  opts: ImpostorRingOptions = {},
): ImpostorRingBatch {
  const meta: FoliageImpostorManifest | undefined = variant.impostor;
  if (!meta) throw new Error(`Variant ${variant.id} lacks baked impostor metadata`);

  albedoTex.generateMipmaps = false;
  albedoTex.minFilter = THREE.LinearFilter;
  albedoTex.magFilter = THREE.LinearFilter;
  albedoTex.wrapS = albedoTex.wrapT = THREE.ClampToEdgeWrapping;

  normalTex.generateMipmaps = false;
  normalTex.minFilter = THREE.LinearFilter;
  normalTex.magFilter = THREE.LinearFilter;
  normalTex.wrapS = normalTex.wrapT = THREE.ClampToEdgeWrapping;

  const w = opts.weather ?? SUN_WEATHER_PRESET;
  const uNearR = opts.uNearR ?? { value: 246 };
  const fadeInner = opts.fadeInnerM ?? 12.0;
  const fadeOuter = opts.fadeOuterM ?? 14.0;
  const enableFade = opts.enableFadeRing ?? true;

  const count = placements.length;
  const slots = Math.max(count, opts.capacity ?? 0);
  const geo = new THREE.PlaneGeometry(1, 1);
  const posScale = new Float32Array(slots * 4);
  const yawTint = new Float32Array(slots * 2);
  for (let i = 0; i < count; i++) {
    const p = placements[i];
    posScale[i * 4 + 0] = p.x;
    posScale[i * 4 + 1] = p.y;
    posScale[i * 4 + 2] = p.z;
    posScale[i * 4 + 3] = p.scale;
    yawTint[i * 2 + 0] = p.yaw;
    yawTint[i * 2 + 1] = p.tint ?? 1.0;
  }
  geo.setAttribute('aPosScale', new THREE.InstancedBufferAttribute(posScale, 4));
  geo.setAttribute('aYawTint', new THREE.InstancedBufferAttribute(yawTint, 2));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uAlbedo: { value: albedoTex },
      uNormal: { value: normalTex },
      uFrames: { value: meta.frames },
      uRadius: { value: meta.radius },
      uCenterY: { value: meta.centerY },
      uAlphaTest: { value: opts.alphaTest ?? 0.36 },
      uNearR,
      uFadeInner: { value: fadeInner },
      uFadeOuter: { value: fadeOuter },
      uFadeEnabled: { value: enableFade ? 1.0 : 0.0 },
      uFarR: opts.uFarR ?? { value: 1e9 },
      uTime: { value: 0.0 },
      uWind: { value: w.windStrength },
      uWet: { value: w.wetness },
      uSunDir: { value: new THREE.Vector3(...w.sunDirection).normalize() },
      uSunColor: { value: new THREE.Color().setRGB(...w.sunColor) },
      uSkyColor: { value: new THREE.Color().setRGB(...w.skyColor) },
      uGroundColor: { value: new THREE.Color().setRGB(...w.groundColor) },
      uFogColor: { value: new THREE.Color().setRGB(...(w.fogColor ?? [0.64, 0.74, 0.88])) },
      uFogDensity: { value: w.fogDensity ?? 0.0014 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aPosScale;
      attribute vec2 aYawTint;
      uniform float uRadius, uCenterY, uTime, uWind;
      varying vec2 vLocalUv;
      varying vec3 vViewDirW;
      varying float vYaw;
      varying float vTint;
      varying float vDistXZ;
      varying float vCamDist;

      void main() {
        vLocalUv = uv;
        vYaw = aYawTint.x;
        vTint = aYawTint.y;
        float sc = aPosScale.w;
        vec3 basePos = aPosScale.xyz;
        vec3 center = basePos + vec3(0.0, uCenterY * sc, 0.0);
        vec3 toCam = normalize(cameraPosition - center);
        vViewDirW = toCam;
        vDistXZ = distance(cameraPosition.xz, basePos.xz);
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
        if (length(right) < 1e-4) right = vec3(1.0, 0.0, 0.0);
        vec3 up = cross(toCam, right);
        float sway = sin(uTime * 1.12 + basePos.x * 0.07 + basePos.z * 0.05) * uWind * 0.24 * sc * uv.y * uv.y;
        vec3 worldPos = center + right * (position.x * uRadius * 2.0 * sc + sway) + up * (position.y * uRadius * 2.0 * sc);
        vec4 mvPos = viewMatrix * vec4(worldPos, 1.0);
        vCamDist = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAlbedo, uNormal;
      uniform float uFrames, uAlphaTest, uNearR, uFadeInner, uFadeOuter, uFadeEnabled, uWet, uFogDensity, uFarR;
      uniform vec3 uSunDir, uSunColor, uSkyColor, uGroundColor, uFogColor;
      varying vec2 vLocalUv;
      varying vec3 vViewDirW;
      varying float vYaw;
      varying float vTint;
      varying float vDistXZ;
      varying float vCamDist;

      vec2 hemiOctEncode(vec3 d) {
        float y = max(0.0, d.y);
        float s = max(1e-4, abs(d.x) + y + abs(d.z));
        float px = d.x / s;
        float pz = d.z / s;
        return vec2((px + pz) * 0.5 + 0.5, (px - pz) * 0.5 + 0.5);
      }

      void main() {
        // Shared IGN screen-door cross-fade ring aligned with trees.ts cardLod (uNearR-12 .. uNearR+14)
        if (uFadeEnabled > 0.5) {
          float cardFade = smoothstep(uNearR - uFadeInner, uNearR + uFadeOuter, vDistXZ);
          if (cardFade <= 0.005) discard;
          if (cardFade < 0.995) {
            float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            if (ign < (1.0 - cardFade)) discard;
          }
          // Optional outer hand-back to the photographic cards (complement of their fade-in at uFarR)
          float farFade = smoothstep(uFarR - uFadeInner, uFarR + uFadeOuter, vDistXZ);
          if (farFade >= 0.995) discard;
          if (farFade > 0.005) {
            float ign2 = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            if (ign2 >= (1.0 - farFade)) discard;
          }
        }

        // Transform world view vector into tree-local frame by -yaw around +Y.
        float cy = cos(vYaw);
        float sy = sin(vYaw);
        vec3 vw = normalize(vViewDirW);
        vec3 vLocal = vec3(vw.x * cy - vw.z * sy, vw.y, vw.x * sy + vw.z * cy);

        vec2 oct = hemiOctEncode(vLocal);
        vec2 cell = clamp(floor(oct * (uFrames - 1.0) + 0.5), vec2(0.0), vec2(uFrames - 1.0));
        vec2 innerUv = clamp(vLocalUv, vec2(0.004), vec2(0.996));
        vec2 atlasUv = (cell + innerUv) / uFrames;
        vec4 col = texture2D(uAlbedo, atlasUv);
        if (col.a < uAlphaTest) discard;

        // Rotate baked tree-local normal back into world space by +yaw.
        vec3 nRaw = texture2D(uNormal, atlasUv).rgb * 2.0 - 1.0;
        vec3 nW = normalize(vec3(nRaw.x * cy + nRaw.z * sy, nRaw.y, nRaw.z * cy - nRaw.x * sy));

        vec3 sunDir = normalize(uSunDir);
        float ndl = clamp(dot(nW, sunDir), 0.0, 1.0);
        float wrapNdl = clamp((dot(nW, sunDir) + 0.25) / 1.25, 0.0, 1.0);
        float hemi = clamp(nW.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 amb = mix(uGroundColor, uSkyColor, hemi) * 0.34;
        vec3 direct = uSunColor * (mix(ndl, wrapNdl, 0.35) * 0.22);
        float backSun = pow(clamp(dot(vw, -sunDir), 0.0, 1.0), 3.2);
        vec3 sss = uSunColor * backSun * 0.14 * vec3(1.1, 1.25, 0.5) * (1.0 - 0.65 * uWet);
        vec3 hVec = normalize(sunDir + vw);
        float spec = pow(clamp(dot(nW, hVec), 0.0, 1.0), mix(16.0, 42.0, uWet)) * mix(0.01, 0.10, uWet);
        vec3 albedo = col.rgb * vTint * mix(1.0, 0.80, uWet);
        vec3 lit = albedo * (amb + direct + sss) + uSunColor * spec * 0.32;

        // Match scene FogExp2 so distant impostors blend into rain mist & aerial horizon.
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vCamDist * vCamDist);
        lit = mix(lit, uFogColor, clamp(fogF, 0.0, 1.0));

        gl_FragColor = vec4(lit, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.InstancedMesh(geo, material, slots);
  mesh.name = `neon-impostor-ring:${variant.id}`;
  mesh.frustumCulled = false;
  mesh.count = count;
  const identity = new THREE.Matrix4();
  for (let i = 0; i < slots; i++) mesh.setMatrixAt(i, identity);
  mesh.instanceMatrix.needsUpdate = true;

  const setWeather = (next: FoliageWeatherState): void => {
    material.uniforms.uWind.value = next.windStrength;
    material.uniforms.uWet.value = next.wetness;
    material.uniforms.uSunDir.value.set(...next.sunDirection).normalize();
    material.uniforms.uSunColor.value.setRGB(...next.sunColor);
    material.uniforms.uSkyColor.value.setRGB(...next.skyColor);
    material.uniforms.uGroundColor.value.setRGB(...next.groundColor);
    if (next.fogColor) material.uniforms.uFogColor.value.setRGB(...next.fogColor);
    if (next.fogDensity !== undefined) material.uniforms.uFogDensity.value = next.fogDensity;
  };

  return {
    mesh,
    material,
    count,
    variantId: variant.id,
    setWeather,
    setTime: (t) => { material.uniforms.uTime.value = t; },
    setNearRadius: (r) => { uNearR.value = r; },
    dispose: () => {
      geo.dispose();
      material.dispose();
    },
  };
}

/** Declarative descriptor for integrating the 8×8 impostor ring into `worldTsl.ts`. */
export function createImpostorRingTslSpec(variant: FoliageVariantManifest) {
  return {
    variantId: variant.id,
    frames: variant.impostor?.frames ?? 8,
    fadeInnerM: 12,
    fadeOuterM: 14,
    attributes: ['aPosScale', 'aYawTint'] as const,
    sharedUniform: 'cardLodUniforms.uNearR',
    relightable: true,
    lambertianScale: 0.34,
  };
}

export interface ImpostorRingMaps {
  readonly albedo: THREE.Texture;
  readonly normal: THREE.Texture;
}

export interface ImpostorRingNodeUniforms {
  readonly uNearR: { value: number };
  readonly uTime: { value: number };
  readonly uWind: { value: number };
  readonly uWet: { value: number };
}

export interface ImpostorRingNodeOptions {
  /** Shared fade radius (`cardLodUniforms.uNearR` or a TSL `uniform()` node). Defaults to `246`. */
  readonly uNearR?: { value: number } | { isNode: boolean; value: number };
  /** Inner fade band width below `uNearR` (matches `trees.ts`: 12 m). */
  readonly fadeInnerM?: number;
  /** Outer fade band width above `uNearR` (matches `trees.ts`: 14 m). */
  readonly fadeOuterM?: number;
  readonly alphaTest?: number;
  readonly wetness?: number;
  readonly windStrength?: number;
  readonly timeSec?: number;
  /** When false, disables IGN near dissolve (useful in lookdev comparisons). */
  readonly enableFadeRing?: boolean;
  /** Optional external TSL uniform nodes to share directly across batches. */
  readonly nodes?: {
    readonly uNearR?: ReturnType<typeof uniform>;
    readonly uTime?: ReturnType<typeof uniform>;
    readonly uWind?: ReturnType<typeof uniform>;
    readonly uWet?: ReturnType<typeof uniform>;
    /** Optional outer hand-back radius (see `ImpostorRingOptions.uFarR`); omitted = no outer fade, shader unchanged. */
    readonly uFarR?: ReturnType<typeof uniform>;
  };
}

/**
 * WebGPU/TSL counterpart of `createImpostorRingBatch`'s GLSL `ShaderMaterial`.
 * Covers ONLY the outer card ring beyond `cardLodUniforms.uNearR` (where photographic
 * sprite cards from `trees.ts` draw today — NOT `EzTreeField` trees handled by `TreeAtlasBatch`).
 *
 * Geometry contract: `PlaneGeometry(1, 1)` `InstancedMesh` with identity `instanceMatrix`
 * and per-instance attributes:
 *   - `aPosScale` (`vec4`): `(x, y, z, scale)` in world metres, Y up
 *   - `aYawTint` (`vec2`): `(yawRad, tintScalar)`
 *
 * Frame lookup & cell UV margin (`0.976 + 0.012`) match `treeAtlas.ts` (`treeFrame`).
 * IGN fade is the exact complement of `treeAtlas.ts` (`ign >= 1.0 - fadeIn`) so near/mid
 * trees fading out and outer impostor cards fading in never leave see-through holes.
 * Exposes live uniform nodes on `material.userData.impostorRingUniforms`.
 */
export function createImpostorRingNodeMaterial(
  variant: FoliageVariantManifest,
  maps: ImpostorRingMaps,
  opts: ImpostorRingNodeOptions = {},
): MeshStandardNodeMaterial {
  const meta: FoliageImpostorManifest | undefined = variant.impostor;
  if (!meta) throw new Error(`Variant ${variant.id} lacks baked impostor metadata`);

  maps.albedo.generateMipmaps = false;
  maps.albedo.minFilter = THREE.LinearFilter;
  maps.albedo.magFilter = THREE.LinearFilter;
  maps.albedo.wrapS = maps.albedo.wrapT = THREE.ClampToEdgeWrapping;
  maps.albedo.colorSpace = THREE.SRGBColorSpace;

  maps.normal.generateMipmaps = false;
  maps.normal.minFilter = THREE.LinearFilter;
  maps.normal.magFilter = THREE.LinearFilter;
  maps.normal.wrapS = maps.normal.wrapT = THREE.ClampToEdgeWrapping;

  const isUniformNode = (v: unknown): v is ReturnType<typeof uniform> =>
    typeof v === 'object' && v !== null && 'isNode' in v && Boolean((v as { isNode?: unknown }).isNode);

  const uNearRNode = opts.nodes?.uNearR
    ?? (isUniformNode(opts.uNearR) ? opts.uNearR : uniform(opts.uNearR?.value ?? 246));
  const uTimeNode = opts.nodes?.uTime ?? uniform(opts.timeSec ?? 0);
  const uWindNode = opts.nodes?.uWind ?? uniform(opts.windStrength ?? SUN_WEATHER_PRESET.windStrength);
  const uWetNode = opts.nodes?.uWet ?? uniform(opts.wetness ?? SUN_WEATHER_PRESET.wetness);

  const fadeInner = float(opts.fadeInnerM ?? 12.0);
  const fadeOuter = float(opts.fadeOuterM ?? 14.0);
  const frames = meta.frames;
  const fFrames = float(frames);
  const fMax = float(frames - 1);
  const diameter = float(meta.radius * 2.0);
  const centerY = float(meta.centerY);
  const enableFade = opts.enableFadeRing ?? true;

  const aPosScale = attribute('aPosScale', 'vec4');
  const aYawTint = attribute('aYawTint', 'vec2');
  const basePos = aPosScale.xyz;
  const sc = aPosScale.w;
  const yaw = aYawTint.x;
  const tint = aYawTint.y;

  const center = basePos.add(vec3(float(0), centerY.mul(sc), float(0)));
  const toCam = normalize(cameraPosition.sub(center));
  const rightRaw = cross(vec3(float(0), float(1), float(0)), toCam);
  const right = length(rightRaw).lessThan(float(1e-4)).select(vec3(float(1), float(0), float(0)), normalize(rightRaw));
  const up = cross(toCam, right);

  const localUv = uv();
  const sway = sin(uTimeNode.mul(1.12).add(basePos.x.mul(0.07)).add(basePos.z.mul(0.05)))
    .mul(uWindNode)
    .mul(0.24)
    .mul(sc)
    .mul(localUv.y)
    .mul(localUv.y);
  const billPos = center
    .add(right.mul(positionLocal.x.mul(diameter).mul(sc).add(sway)))
    .add(up.mul(positionLocal.y.mul(diameter).mul(sc)));

  const vViewDirW = varying(toCam, 'vImpostorViewDir');
  const vYaw = varying(yaw, 'vImpostorYaw');
  const vTint = varying(tint, 'vImpostorTint');
  const vDistXZ = varying(length(cameraPosition.xz.sub(basePos.xz)), 'vImpostorDistXZ');

  // Transform world view vector into tree-local space (-yaw around +Y) and encode hemi-oct cell,
  // matching `treeAtlas.ts` (`treeFrame`) and `bakeEntry.hemiOctDecode`.
  const cy = cos(vYaw);
  const sy = sin(vYaw);
  const vw = normalize(vViewDirW);
  const vx = vw.x.mul(cy).sub(vw.z.mul(sy));
  const vy = max(float(0), vw.y);
  const vz = vw.x.mul(sy).add(vw.z.mul(cy));
  const denom = max(float(1e-6), abs(vx).add(vy).add(abs(vz)));
  const cellX = clamp(floor(vx.add(vz).div(denom).add(1).mul(0.5).mul(fMax).add(0.5)), float(0), fMax);
  const cellY = clamp(floor(vx.sub(vz).div(denom).add(1).mul(0.5).mul(fMax).add(0.5)), float(0), fMax);
  const atlasUv = localUv.mul(0.976).add(0.012).add(vec2(cellX, cellY)).div(fFrames);

  const col = texture(maps.albedo, atlasUv);
  const nAtlas = texture(maps.normal, atlasUv).xyz.mul(2).sub(1);
  const nWorld = vec3(
    nAtlas.x.mul(cy).add(nAtlas.z.mul(sy)),
    nAtlas.y,
    nAtlas.z.mul(cy).sub(nAtlas.x.mul(sy)),
  );

  const fadeIn = smoothstep(uNearRNode.sub(fadeInner), uNearRNode.add(fadeOuter), vDistXZ);
  const ign = fract(float(52.9829189).mul(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715)))));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const farNode = opts.nodes?.uFarR as any;
  // Outer hand-back: keep while ign < 1 - fadeOut, the exact complement of the cards' `ign >= 1 - cardFade` at uFarR.
  const keepIn = ign.greaterThanEqual(float(1).sub(fadeIn));
  const keep = farNode
    ? keepIn.and(ign.lessThan(float(1).sub(smoothstep(farNode.sub(fadeInner), farNode.add(fadeOuter), vDistXZ))))
    : keepIn;
  const opacityNode = enableFade ? keep.select(col.a, float(0)) : col.a;

  const mat = new MeshStandardNodeMaterial({
    alphaTest: opts.alphaTest ?? 0.36,
    roughness: 0.94,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  mat.positionNode = billPos;
  mat.normalNode = normalize(cameraViewMatrix.mul(vec4(nWorld, float(0))).xyz);
  mat.colorNode = col.rgb.mul(vTint).mul(mix(float(1.0), float(0.80), uWetNode));
  // Keep wet distant impostor roughness soft (0.76) so 8-bit quantized atlas normals never break into shiny outline patches.
  mat.roughnessNode = mix(float(0.94), float(0.76), uWetNode);
  mat.opacityNode = opacityNode;
  mat.userData.impostorRingUniforms = {
    uNearR: uNearRNode,
    uTime: uTimeNode,
    uWind: uWindNode,
    uWet: uWetNode,
  } as ImpostorRingNodeUniforms;
  return mat;
}
