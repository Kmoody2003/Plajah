// The raiders' fleet as Flow's "Norse raider ship fleet lineup" sets it out: skiff, longship and warship side by side,
// bows the same way. Not exported as its own GLB (it would duplicate the three ships): the game places the three
// GLBs in this arrangement (flowAssets.ts FLEET), and this file renders that arrangement for scoring.
import { THREE } from '../lib.js';
import { build as skiff } from './raider_skiff.js';
import { build as longship } from './longship.js';
import { build as warship } from './warship.js';
export const EXPORT = false;
export const FLEET = [['raider_skiff', -17, 8], ['longship', -7, 4], ['warship', 7, 0]];
export const VIEWS = [{ yaw: 300, elev: 12 }, { yaw: 270, elev: 6 }, { yaw: 320, elev: 25 }];
export function build() {
  const g = new THREE.Group(); g.name = 'fleet_lineup';
  const B = { raider_skiff: skiff, longship, warship };
  for (const [id, x, z] of FLEET) { const s = B[id](); s.position.set(x, 0, z); g.add(s); }
  return g;
}
