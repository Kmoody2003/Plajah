// The Norse raiders' warship ("Norse wakō warship": the three-view, multi-view, architectural sheets, the 360
// turntable, the longship material sheets) — the ship Haru grapples aboard. Its hull is lofted from the game's own
// wako HullSpec (ships.ts HULLS.wako, which this asset sets: a Norse double-ender 29.5 × 8.2 m) so the walk collider,
// crew spots, hatch, mast and grapple rails all sit where the GLB draws them. Mast at z 2.6, sail 9.6 × 9.4 m centred
// 10 m above the deck, the hold hatch at z -3.8, the aft cabin over ships.ts's yagura (z -10.35, 4.6 m deep).
// Bow +z, waterline y 0. Nodes: hull, deck, shields, mast, sail, rigging, oars, aft, hatch, lantern, cargo.
import { V, Builder, box, cyl, extrude } from '../lib.js';
import { gameStation } from './_boats.js';
import { norse, norseMats } from './_norse.js';
export const VIEWS = [{ yaw: 0, elev: 5 }, { yaw: 90, elev: 4 }, { yaw: 40, elev: 14 }];
export const SPEC = { len: 29.5, beam: 8.2, depth: 3.35, draft: 1.15, sheerBow: 1.9, sheerStern: 1.6, transom: 0.08, rake: 2.6, rocker: 0.95 };
export function build() {
  const B = new Builder(), st = gameStation(SPEC), M = norseMats();
  const { deckY, uOf } = norse(B, st, M, { len: SPEC.len, deckBelow: 0.42, head: 2.6, neck: 5.2, neckOut: 2.0, stemW: 0.36, curl: 1.8, brace: 0.5, strake: 0.05,
    shields: [0.24, 0.8, 1.0, 0.56], mast: 16, mastR: 0.32, mastZ: 2.6, sail: [9.6, 9.4], sailY: 10.0, steer: 1.6, lantern: 1.6,
    clutter: [[3.1, -1.2, 0], [3.0, 0.1, 0], [-3.0, -0.8, 1], [-3.0, 0.4, 0], [2.7, 5.2, 1], [-2.6, 4.8, 2], [2.6, -5.6, 2], [-2.6, -5.4, 0], [1.2, 9.0, 2]] });
  // the hold hatch: coaming round the opening (ships.ts draws the lantern-lit hold below), a grating leant aside
  const hz = -3.8, hy = deckY(hz), hw = 1.9, hd = 2.1;
  for (const s of [-1, 1]) { B.add('hatch', box(hw + 0.24, 0.26, 0.14).translate(0, hy + 0.13, hz + s * hd / 2), M.wood); B.add('hatch', box(0.14, 0.26, hd).translate(s * (hw / 2 + 0.05), hy + 0.13, hz), M.wood); }
  for (let i = 0; i < 6; i++) B.add('hatch', box(0.06, 0.05, hd).translate(-0.9 + i * 0.36 + 2.2, hy + 0.3, hz).rotateZ(0), M.planks);
  // the aft cabin where ships.ts has its yagura: plank walls, a doorway forward, a railed platform on top
  const yz = -SPEC.len / 2 + 4.4, yy = deckY(yz), yw = st(uOf(yz)).hw * 1.12, yd = 4.6;
  B.add('aft', box(yw, 2.3, 0.12).translate(0, yy + 1.15, yz + yd / 2 - 4.6), M.planks);
  for (const s of [-1, 1]) { B.add('aft', box(0.12, 2.3, yd).translate(s * yw / 2, yy + 1.15, yz), M.planks); B.add('aft', box(yw / 2 - 0.75, 2.3, 0.12).translate(s * (yw / 4 + 0.38), yy + 1.15, yz + yd / 2 - 4.6 + yd), M.planks); }
  B.add('aft', box(yw + 0.4, 0.14, yd + 0.4).translate(0, yy + 2.37, yz), M.deck);
  for (let i = 0; i <= 8; i++) for (const s of [-1, 1]) B.add('aft', box(0.08, 0.8, 0.08).translate(s * (yw / 2 + 0.1), yy + 2.8, yz - yd / 2 + i * yd / 8), M.carve);
  for (const s of [-1, 1]) B.add('aft', box(0.1, 0.1, yd + 0.2).translate(s * (yw / 2 + 0.1), yy + 3.22, yz), M.carve);
  B.add('aft', box(yw + 0.3, 0.1, 0.1).translate(0, yy + 3.22, yz + yd / 2), M.carve);
  const root = B.build('warship');
  return root;
}
