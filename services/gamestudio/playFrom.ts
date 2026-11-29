// "Play from here": start Play at a spot picked in the World view, facing the way the camera looks, instead of
// at the level's spawn. The pick is the Studio's, for trying a spot quickly; the project's spawns don't change.

import type { Vec3 } from './schema';

export interface PlayFrom { pos: Vec3; yaw: number }

/** Yaw (radians) that faces along (dx, dz), for games whose forward is (-sin yaw, 0, -cos yaw) (Vesselbound). */
export const yawFacing = (dx: number, dz: number) => (dx === 0 && dz === 0 ? 0 : Math.atan2(-dx, -dz) + 0); // + 0 turns -0 into 0

/** A start lifted a little so the player drops onto the ground instead of into it. */
export const startAbove = (p: Vec3, lift = 0.3): Vec3 => [round(p[0]), round(p[1] + lift), round(p[2])];
const round = (n: number) => Math.round(n * 100) / 100;

export function isPlayFrom(x: unknown): x is PlayFrom {
  const p = x as PlayFrom;
  return !!p && Array.isArray(p.pos) && p.pos.length === 3 && p.pos.every(n => Number.isFinite(n)) && Number.isFinite(p.yaw);
}
