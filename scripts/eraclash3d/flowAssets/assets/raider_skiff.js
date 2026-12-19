// The raiders' wooden skiff (the small boat of Flow's "Norse raider ship fleet lineup"): a 9 m double-ender with
// plain curled stems, no shields, a short mast with its cream sail furled on the yard, four oars a side.
// Beached on the landing or towed behind the fleet. Bow +z, waterline y 0.
import { Builder, mat } from '../lib.js';
import { norseStation } from './_boats.js';
import { norse, norseMats } from './_norse.js';
export const VIEWS = [{ yaw: 0, elev: 6 }, { yaw: 90, elev: 5 }, { yaw: 40, elev: 16 }];
export function build() {
  const B = new Builder(), M = norseMats();
  M.sail = mat('sail_cream', { map: 'ls_sail', tile: [3.6, 9], color: 0xf0e6d0, offset: [0.12, 0], rough: 0.95, side: 'double' });
  const st = norseStation({ len: 9, beam: 2.3, depth: 1.0, draft: 0.4, rise: 0.75, rocker: 0.3, fine: 2.1, sheerPow: 3.0 });
  norse(B, st, M, { len: 9, deckBelow: 0.5, head: 0, neck: 0.9, neckOut: 0.45, stemW: 0.11, curl: 0.3, strake: 0.022,
    mast: 6.2, mastR: 0.11, mastZ: 0.3, sail: [3.4, 0.4], sailY: 5.2, furled: true, oars: [4, 3.4, 0.3, 0.7], steer: 0.6, clutter: [[0.4, -2, 2], [-0.5, 1.5, 0]] });
  return B.build('raider_skiff');
}
