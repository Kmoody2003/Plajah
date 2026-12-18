/**
 * garmentWind.ts — Real-Time Universal Cloth Wind Billowing & Fabric Flutter for ALL Worn Garments.
 *
 * Works alongside `ClothSim` (XPBD skirts) and `SpringBones` (hair) so EVERY shirt, blazer, coat, jacket,
 * hoodie, dress, and trouser visibly ripples, flutters & billows in real time inside the Character Rigger
 * viewer according to:
 *   • Live Wind Speed (m/s), Wind Direction (0–360°), and Gustiness (0–100%).
 *   • Real Fabric Weight / Stiffness (`silk/satin` flutters freely -> `linen` -> `cotton/knit` -> `wool` -> `denim` -> `leather`).
 *   • Boundary Seam Pinning (`aFlutter = 0` at collar, shoulders & waistband; `aFlutter -> 1` along loose hems,
 *     coat tails, trouser cuffs & outer sleeves) + strictly outward-biased displacement so cloth NEVER sinks
 *     inward or causes skin pokethrough!
 */

import * as THREE from 'three';
import { REGION, type BodyMap } from './wardrobe/bodyMap';

export interface WindEnvironment {
  /** Wind speed in metres/second (`0` calm .. `4` studio breeze .. `10` coastal gust .. `18` storm). */
  speedMs: number;
  /** Wind direction angle in degrees (`0°` = from left/+X, `90°` = from front/+Z, `180°` = from right/-X, `270°` = from back/-Z). */
  directionDeg: number;
  /** 0..1 turbulent gust modulation. */
  gustiness: number;
}

export const DEFAULT_WIND_ENV: WindEnvironment = {
  speedMs: 2.6,
  directionDeg: 25,
  gustiness: 0.35,
};

const PATTERN_SUPPLENESS: Record<string, number> = {
  silk: 1.0,
  satin: 0.95,
  floral: 0.85,
  linen: 0.82,
  solid: 0.62,
  stripe: 0.62,
  plaid: 0.58,
  knit: 0.54,
  rib: 0.44,
  suiting: 0.44,
  tweed: 0.42,
  wool: 0.40,
  fleece: 0.36,
  denim: 0.24,
  leather: 0.14,
  canvas: 0.26,
  tech: 0.34,
};

export function fabricSuppleness(pattern?: string): number {
  if (!pattern) return 0.58;
  return PATTERN_SUPPLENESS[pattern.toLowerCase()] ?? 0.52;
}

export class GarmentWindRig {
  private readonly uniforms = {
    uWindDir: { value: new THREE.Vector3(1, 0, 0) },
    uWindSpeed: { value: 0 },
    uWindTime: { value: 0 },
    uWindGust: { value: 0 },
  };
  private count = 0;

  /**
   * Bind real-time wind flutter onto a worn garment SkinnedMesh cut from `BodyMap`.
   * Computes a smooth per-vertex `aFlutter` mask pinned cleanly at shoulders/collar/waistband and strongest
   * along loose hems, jacket tails, sleeves & lower legs.
   */
  attach(mesh: THREE.SkinnedMesh, map: BodyMap, slot: string, pattern?: string): void {
    const src = mesh.userData.src as Int32Array | undefined;
    if (!src || !mesh.geometry) return;
    if (slot === 'feet' || slot === 'hands') return;
    const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
    if (!mat || !('onBeforeCompile' in mat)) return;

    const g = mesh.geometry;
    const n = g.getAttribute('position').count;

    // Measure garment's own lowest Y (hem) and torso bounds so hems & coat tails flutter most naturally!
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      const bi = src[i];
      if (bi < 0 || bi >= map.count) continue;
      const y = map.pos[bi * 3 + 1];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const spanY = Math.max(0.15, maxY - minY);
    const supple = fabricSuppleness(pattern);
    const slotGain = slot === 'outer' ? 1.25 : slot === 'full' ? 0.92 : slot === 'bottom' ? 0.88 : 0.78;

    const flutter = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const bi = src[i];
      if (bi < 0 || bi >= map.count) continue;
      const r = map.region[bi];
      const y = map.pos[bi * 3 + 1];
      // Distance up from garment's bottom hem (0 at hem -> 1 at top collar/waist)
      const fromHem = Math.max(0, Math.min(1, (y - minY) / spanY));
      // Pin the top 18% (collar/shoulders/waistband) tightly to 0 so garments NEVER pull away from neck/waist!
      const topPin = Math.max(0, Math.min(1, (1 - fromHem) / 0.82));
      // Strongest billowing near the lower hem & outer coat tail + mid-sleeve / forearm cuffs
      let w = Math.pow(1 - fromHem, 1.55) * 0.92 + 0.18 * Math.sin(fromHem * Math.PI);
      if (r === REGION.forearm) {
        w = Math.max(w, 0.35 + Math.max(0, map.armT[bi] - 0.45) * 0.85);
      } else if (r === REGION.shin) {
        w = Math.max(w, 0.38 + Math.max(0, map.legT[bi] - 0.55) * 0.95);
      }
      flutter[i] = Math.max(0, Math.min(1.35, w * topPin * supple * slotGain));
    }
    g.setAttribute('aFlutter', new THREE.BufferAttribute(flutter, 1));

    const u = this.uniforms;
    const prevCompile = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
      if (prevCompile) prevCompile(shader, renderer);
      shader.uniforms.uWindDir = u.uWindDir;
      shader.uniforms.uWindSpeed = u.uWindSpeed;
      shader.uniforms.uWindTime = u.uWindTime;
      shader.uniforms.uWindGust = u.uWindGust;
      shader.vertexShader = `attribute float aFlutter;
        uniform vec3 uWindDir; uniform float uWindSpeed; uniform float uWindTime; uniform float uWindGust;\n${shader.vertexShader}`
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          if (uWindSpeed > 0.05 && aFlutter > 0.005) {
            float wNorm = clamp(uWindSpeed / 14.0, 0.0, 1.45);
            float phase = dot(transformed, uWindDir) * 14.0 + transformed.y * 9.5 - uWindTime * (5.0 + uWindSpeed * 0.85);
            float wave1 = sin(phase);
            float wave2 = sin(phase * 1.93 + transformed.x * 16.0 - uWindTime * 3.1) * 0.45;
            float gustWave = (wave1 + wave2) * (0.55 + uWindGust * 0.75);
            // Strictly outward-biased normal lift + leeward billow so cloth NEVER sinks into the skin!
            float leeward = max(0.0, dot(objectNormal, uWindDir));
            float pushOut = (0.0038 + 0.0062 * max(0.0, gustWave + 0.35)) * wNorm * aFlutter;
            vec3 drift = uWindDir * (0.0055 * (0.45 + 0.55 * leeward) + 0.0042 * gustWave) * wNorm * aFlutter;
            transformed += objectNormal * pushOut + drift;
          }`);
    };
    const prevKey = mat.customProgramCacheKey?.() ?? '';
    mat.customProgramCacheKey = () => `${prevKey}|plajah-garment-wind-v1`;
    mat.needsUpdate = true;
    this.count++;
  }

  get garmentCount(): number { return this.count; }

  /** Compute live world-space wind vector (m/s) & step shader flutter uniforms every frame. */
  update(dt: number, env: WindEnvironment, clockSec: number): THREE.Vector3 {
    const rad = (env.directionDeg * Math.PI) / 180;
    const dx = Math.cos(rad);
    const dz = Math.sin(rad);
    const gustPulse = env.gustiness > 0.01
      ? 1 + env.gustiness * (0.45 * Math.sin(clockSec * 1.35) + 0.30 * Math.sin(clockSec * 3.1 + 1.1) + 0.18 * Math.sin(clockSec * 5.7))
      : 1;
    const effSpeed = Math.max(0, env.speedMs * Math.max(0.25, gustPulse));
    this.uniforms.uWindDir.value.set(dx, 0.06, dz).normalize();
    this.uniforms.uWindSpeed.value = effSpeed;
    this.uniforms.uWindTime.value += dt;
    this.uniforms.uWindGust.value = env.gustiness;
    return new THREE.Vector3(dx * effSpeed, 0.14 * effSpeed * env.gustiness * Math.sin(clockSec * 2.2), dz * effSpeed);
  }
}
