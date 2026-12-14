// Things that float on core/ocean.ts: Floater (a hull's heave, pitch and roll) and FloatingDebris (instanced flotsam).
// The code lives in playkit/water/buoyancy.ts since 12-13, shared with Plajah Motorsport Apex.
import type { Ocean } from './ocean';
import type { Surface } from '../../../../playkit/water/buoyancy';

export { Floater, FloatingDebris } from '../../../../playkit/water/buoyancy';
export type { Surface } from '../../../../playkit/water/buoyancy';

/** Convenience: the ocean as a debris/floater surface. */
export const oceanSurface = (o: Ocean): Surface => o;
