// Shared loader for the rail tools: the hi-res heightmap (height2.u16, the map grown north) and the map editor's features.
import fs from 'node:fs';
import path from 'node:path';
import { featuresToSim, type UserMapData } from '../src/sim/data';

export const REG = path.resolve(import.meta.dirname, '../../../public/games/apex/region');
export function loadHeights(): (x: number, z: number) => number {
  const m = JSON.parse(fs.readFileSync(path.join(REG, 'height2.json'), 'utf8')) as { w: number; h: number; mpp: number; min: number; max: number; ox?: number; oz?: number };
  const buf = fs.readFileSync(path.join(REG, 'height2.u16')), u = new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2);
  const W = m.w, H = m.h, MPP = m.mpp, ox = m.ox ?? 0, oz = m.oz ?? 0, k = (m.max - m.min) / 65535;
  const at = (i: number): number => m.min + u[i] * k;
  return (x: number, z: number): number => {
    const fx = Math.max(0, Math.min(W - 1.001, (x - ox) / MPP + W / 2)), fz = Math.max(0, Math.min(H - 1.001, (z - oz) / MPP + H / 2)), ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    return (at(iz * W + ix) * (1 - tx) + at(iz * W + ix + 1) * tx) * (1 - tz) + (at((iz + 1) * W + ix) * (1 - tx) + at((iz + 1) * W + ix + 1) * tx) * tz;
  };
}
export const loadMap = (): UserMapData => JSON.parse(fs.readFileSync(path.join(REG, 'user_map.json'), 'utf8'));
export const loadSimData = () => featuresToSim(loadMap());
