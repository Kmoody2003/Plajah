// softGround.ts — snow, mud and the dirt road with real depth round the player, and the footprints everyone leaves in them (Playkit ground).
//
// Playkit draws the ground (playkit/world/ground/threeLayer.ts) and sets the footprints (footsteps.ts); this file says what Era Clash's land is and how the
// day's weather softens it. ?ground=0 turns it off.
import * as THREE from 'three/webgpu';
import { GroundLayer, CUT, type GroundWeather } from '../../../playkit/world/ground/threeLayer';
import { Footsteps, type Walker } from '../../../playkit/world/ground/footsteps';
import type { GroundTier } from '../../../playkit/world/ground/recipes';
import type { GroundUnder } from '../../../playkit/world/ground/landWindow';
import { earthColour, groundCut } from './ground';
import { setReflect } from './core/materials';
export type { Walker };

export class SoftGround {
  readonly weather: GroundWeather = { wet: 0, rain: 0, snow: 0, snowing: 0 }; private steps: Footsteps;
  /** false: as if there were none (to compare) */
  enabled = true;
  private constructor(readonly layer: GroundLayer, under: GroundUnder) { this.steps = new Footsteps(layer, under, this.weather); }
  get stats(): { prints: number } { return this.steps.stats; }

  static async create(renderer: THREE.WebGPURenderer, under: GroundUnder, tier: GroundTier): Promise<SoftGround | null> {
    const layer = await GroundLayer.create(renderer, { tier, under, tiles: '/games/shared/ground', earthColor: earthColour, finish: (m, mirror, rough) => setReflect(m, mirror, rough) });
    return layer && new SoftGround(layer, under);
  }

  /** once a frame, after everyone has moved and before the scene is drawn */
  update(dt: number, at: THREE.Vector3, people: Iterable<Walker>, sun: THREE.Vector3, sunShare: number) {
    this.steps.update(dt, at, people);
    this.layer.update(dt, at.x, at.z, this.weather, sun, sunShare); if (!this.enabled) { this.layer.focus.value.w = 0; this.layer.mesh.visible = false; } groundCut.value.set(at.x, at.z, CUT, this.layer.focus.value.w);
  }
  /** how soft the ground is here, 0..1 */
  at01(x: number, z: number): number { return this.steps.at01(x, z); }
}
