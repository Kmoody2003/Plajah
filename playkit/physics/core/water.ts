// playkit/physics/core/water.ts
//
// Couples any Playkit water wave surface (`playkit/water/waves.ts`) to `CorePhysicsWorldLike`
// rigid bodies so wood floats, steel sinks, and waves push & tilt floating wreckage deterministically.

import type { CorePhysicsWorldLike, Vec3 } from './solverTs';

export interface WaveSurfaceSampler {
  heightAt(x: number, z: number): number;
  normalAt?(x: number, z: number): Vec3;
  flowAt?(x: number, z: number): Vec3;
}

/**
 * Apply Archimedes buoyancy, orbital wave flow, and hydrodynamic drag to `bodyIds`
 * from a wave surface sampler before or after stepping the rigid-body world.
 * Returns the number of partially or fully submerged bodies affected.
 */
export function stepWaterCoupling(
  world: CorePhysicsWorldLike,
  bodyIds: readonly number[],
  surface: WaveSurfaceSampler,
  dt: number,
): number {
  let submergedCount = 0;
  for (let i = 0; i < bodyIds.length; i++) {
    const id = bodyIds[i];
    const st = world.readBodyState(id);
    if (!st) continue;
    const x = st.pos[0], z = st.pos[2];
    const waterY = surface.heightAt(x, z);
    const normal = surface.normalAt ? surface.normalAt(x, z) : ([0, 1, 0] as Vec3);
    const flow = surface.flowAt ? surface.flowAt(x, z) : ([0, 0, 0] as Vec3);
    const frac = world.applyWaterBuoyancy(id, waterY, flow, normal, dt);
    if (frac > 0) submergedCount++;
  }
  return submergedCount;
}
