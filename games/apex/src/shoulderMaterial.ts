// Gravel shoulder & unpaved road surface material (scenicRoads.ts). Material only: the strip geometry is built elsewhere and is not touched here.
// Grit and pebble speckle, darker packed-dirt patches, verge grass creeping over the strip edges (uv.x 0 / 1), roughness and a small normal tilt,
// all from world-position noise: no textures, no extra pass. WebGPU gets the TSL twin (tsl/worldTsl.ts createApexShoulderTslMaterial).
import * as THREE from 'three';
import { createApexDirtRoadTslMaterial, createApexShoulderTslMaterial } from './tsl/worldTsl';
import { cliffSurfaces } from './cliffSurfaces';
import { getRegionTslContext } from './tsl/webgpuRuntime';

/** Every unpaved road ('road': wheel tracks, a loose crown, ragged grassy edges) and the gravel beside roads ('verge') from the scanned soil. null without
 *  WebGPU or the scans: the caller keeps its plain material. */
export function makeDirtRoadMaterial(kind: 'road' | 'verge', polygonOffsetFactor = 0, polygonOffsetUnits = 0): THREE.Material | null {
  const ctx = getRegionTslContext(), cs = cliffSurfaces();
  if (!ctx || !cs) return null;
  return createApexDirtRoadTslMaterial({ kind, dirt: cs.dirt.diff, grass: cs.grass.diff, groundNrm: cs.groundNrm, wet: ctx.shared.uWet, pool: ctx.shared.uPool, gi: ctx.gi, polygonOffsetFactor, polygonOffsetUnits }) as unknown as THREE.Material;
}

export function makeShoulderMaterial(colorHex = 0x8b8274, polygonOffsetFactor = -2, polygonOffsetUnits = -4): THREE.Material {
  const tslCtx = getRegionTslContext();
  if (tslCtx) {
    return createApexShoulderTslMaterial({ colorHex, polygonOffsetFactor, polygonOffsetUnits, gi: tslCtx.gi }) as unknown as THREE.Material;
  }
  const m = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor, polygonOffsetUnits });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShW;\nvarying float vShU;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvShU = uv.x;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vShW; varying float vShU;
float shHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float shNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(shHash(i), shHash(i + vec2(1.0, 0.0)), f.x), mix(shHash(i + vec2(0.0, 1.0)), shHash(i + vec2(1.0, 1.0)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 shP = vShW.xz;
      float shNear = 1.0 - smoothstep(25.0, 140.0, distance(vShW, cameraPosition));
      float shPatch = shNoise(shP / 5.5) * 0.65 + shNoise(shP / 17.0) * 0.35;
      float shClump = shNoise(shP / 1.1);
      float shGrit = shNoise(shP * 3.3);
      float shPeb = shHash(floor(shP / 0.11));
      diffuseColor.rgb *= 0.80 + 0.34 * shClump;
      diffuseColor.rgb *= 1.0 + ((shPeb - 0.5) * 0.42 + (shGrit - 0.5) * 0.22) * shNear;
      float shDirt = smoothstep(0.55, 0.82, shPatch) * 0.65;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.105, 0.080, 0.058) * (0.85 + 0.3 * shClump), shDirt);
      float shEdge = abs(vShU * 2.0 - 1.0);
      float shGrass = smoothstep(0.62, 1.0, shEdge * 0.75 + shNoise(shP / 2.4) * 0.45) * 0.7;
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.075, 0.115, 0.042), vec3(0.13, 0.15, 0.06), shClump), shGrass);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp(mix(0.86, 1.0, shClump) - shGrass * 0.08, 0.6, 1.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        float shDX = shNoise((shP + vec2(0.35, 0.0)) / 1.1) - shClump;
        float shDZ = shNoise((shP + vec2(0.0, 0.35)) / 1.1) - shClump;
        normal = normalize(normal + (viewMatrix * vec4(-0.9 * shDX, 0.0, -0.9 * shDZ, 0.0)).xyz * (0.35 + 0.65 * shNear));
      }`);
  };
  m.customProgramCacheKey = () => 'apex-shoulder-v1';
  return m;
}
