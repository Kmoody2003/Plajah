// A Norse longship (Flow "Longship rotating in studio", the fleet lineups, the longship material sheets): 21 × 4.6 m,
// a dragon-headed stem, a curled stern, shields along the rail, the striped sail half brailed up, eight oars a side
// out and pulling, the steering oar, the cage lantern on its stern bracket. Scenery (the raiders' fleet in the fog).
// Bow +z, waterline y 0. Nodes as the warship.
import { Builder } from '../lib.js';
import { norseStation, NORSE_GIRTH } from './_boats.js';
import { norse, norseMats } from './_norse.js';
export const VIEWS = [{ yaw: 0, elev: 5 }, { yaw: 90, elev: 4 }, { yaw: 40, elev: 14 }];
export function build() {
  const B = new Builder(), M = norseMats();
  const st = norseStation({ len: 21, beam: 4.6, depth: 1.75, draft: 0.75, rise: 1.6, rocker: 0.55, fine: 2.0, sheerPow: 3.0 });
  norse(B, st, M, { len: 21, deckBelow: 0.55, head: 1.5, neck: 3.2, neckOut: 1.3, stemW: 0.24, curl: 1.0, brace: 0.35, strake: 0.035,
    shields: [0.2, 0.8, 0.82, 0.4], mast: 11.5, mastR: 0.22, mastZ: 0.6, sail: [6.4, 4.6], sailY: 7.6, furled: true,
    oars: [8, 5.2, 0.25, 0.75], steer: 1.1, lantern: 1.1, clutter: [[1.2, -4, 0], [-1.2, 3, 2], [1.0, 5.5, 1]] });
  return B.build('longship');
}
