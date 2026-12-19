// Sayo's writing set and her letter (Flow "Sayo letter and writing tools", "Letter and writing supplies", the
// calligraphy material sheet): a black lacquer writing desk (bundai) with curled-up ends, the folded letter tied with
// red cord and sealed with red wax, the inkstone (suzuri) with its well, a sumi stick, a brush on a celadon brush
// rest. The desk is sized to Sayo's room in opening.ts (0.9 × 0.45, top 0.357 m). Nodes: desk, letter, suzuri,
// sumi, brush (marker tip), brush_rest.
import { V, Builder, mat, box, cyl, sphere, tube, torus, curve, extrude, lathe, marker } from '../lib.js';
export const VIEWS = [{ yaw: 0, elev: 25 }, { yaw: 0, elev: 8 }, { yaw: 35, elev: 30 }];
export function build() {
  const B = new Builder();
  const M = { lac: mat('lacquer', { map: 'cal_lacquer', tile: 0.4, color: 0x9a9090, rough: 0.35 }), red: mat('lacquer_red', { color: 0x6a1a14, rough: 0.4 }),
    paper: mat('washi', { map: 'cal_paper', tile: 0.2, rough: 0.95 }), wax: mat('wax', { map: 'cal_wax', tile: 0.04, rough: 0.45 }),
    cord: mat('cord', { map: 'seal_cord', tile: 0.03, color: 0xd07070, rough: 0.9 }), stone: mat('inkstone', { map: 'cal_stone', tile: 0.1, rough: 0.6 }),
    sumi: mat('sumi', { map: 'cal_sumi', tile: 0.06, rough: 0.5 }), ink: mat('ink', { color: 0x050505, rough: 0.05 }),
    bamboo: mat('bamboo', { map: 'cal_bamboo', tile: [0.05, 0.12], rough: 0.5 }), hair: mat('brush_hair', { color: 0x2a221c, rough: 0.8 }),
    cer: mat('celadon', { map: 'cal_ceramic', tile: 0.08, rough: 0.25 }) };
  const W = 0.9, D = 0.45, TY = 0.357;
  // the desk top with ends that curl up (fudezuka), the leg panels with their arched cut-outs, the floor rails
  const top = [[-W / 2, 0], [W / 2, 0], [W / 2, 0.022], [W / 2 + 0.01, 0.04], [W / 2 - 0.005, 0.042], [W / 2 - 0.02, 0.025], [-W / 2 + 0.02, 0.025], [-W / 2 + 0.005, 0.042], [-W / 2 - 0.01, 0.04], [-W / 2, 0.022]];
  B.add('desk', extrude(top, D, { bevel: 0.002 }).translate(0, TY - 0.025, 0), M.lac);
  B.add('desk', box(W - 0.02, 0.004, D - 0.004).translate(0, TY - 0.027, 0), M.red);
  for (const s of [-1, 1]) {
    const leg = [[-D / 2 + 0.02, 0], [-D / 2 + 0.08, 0], [-D / 2 + 0.1, 0.05], [D / 2 - 0.1, 0.05], [D / 2 - 0.08, 0], [D / 2 - 0.02, 0], [D / 2 - 0.02, TY - 0.03], [-D / 2 + 0.02, TY - 0.03]];
    B.add('desk', extrude(leg, 0.03).rotateY(Math.PI / 2).translate(s * (W / 2 - 0.08), 0, 0), M.lac);
    B.add('desk', box(0.06, 0.03, D).translate(s * (W / 2 - 0.08), 0.015, 0), M.lac);
  }
  B.add('desk', box(W - 0.2, 0.06, 0.02).translate(0, TY - 0.06, D / 2 - 0.03), M.lac);
  // the letter: a folded packet of washi, a red cord tied crossways, the wax seal at the crossing
  const lx = -0.12, lz = 0.03, lw = 0.24, ld = 0.18, lh = 0.022;
  B.add('letter', box(lw, lh, ld).translate(lx, TY + lh / 2, lz), M.paper);
  B.add('letter', box(lw - 0.01, 0.002, ld * 0.55).translate(lx, TY + lh + 0.001, lz - ld * 0.2), M.paper);
  B.add('letter', torus(1, 0.0025, 4, 24).scale(lw / 2 + 0.002, lh / 2 + 0.003, 1).translate(lx, TY + lh / 2, lz), M.cord);
  B.add('letter', torus(1, 0.0025, 4, 24).rotateY(Math.PI / 2).scale(1, lh / 2 + 0.003, ld / 2 + 0.002).translate(lx, TY + lh / 2, lz).rotateY(0), M.cord);
  B.add('letter', cyl(0.024, 0.026, 0.006, 20).translate(lx, TY + lh + 0.004, lz), M.wax);
  for (const s of [-1, 1]) B.add('letter', tube(curve([[lx, TY + lh, lz], [lx + s * 0.03, TY + lh, lz + 0.05], [lx + s * 0.05, TY + 0.003, lz + 0.11], [lx + s * 0.07, TY + 0.002, lz + 0.16]], 12), 0.0025, 5), M.cord);
  // the inkstone with its sloping well, a pool of ink; the sumi stick lying on it; the brush on its rest
  const sx = 0.3;
  B.add('suzuri', extrude([[-0.055, 0], [0.055, 0], [0.055, 0.022], [-0.055, 0.022]], 0.16, { bevel: 0.003 }).translate(sx, TY, -0.02), M.stone);
  B.add('suzuri', box(0.08, 0.004, 0.05).translate(sx, TY + 0.022, -0.075), M.ink);
  B.add('sumi', box(0.024, 0.012, 0.085).translate(sx + 0.085, TY + 0.006, -0.03), M.sumi);
  B.add('brush_rest', extrude([[-0.035, 0], [0.035, 0], [0.035, 0.008], [0.025, 0.02], [0.012, 0.01], [0, 0.022], [-0.012, 0.01], [-0.025, 0.02], [-0.035, 0.008]], 0.018, { bevel: 0.002 }).translate(sx + 0.12, TY, 0.1), M.cer);
  const brushG = cyl(0.0055, 0.0065, 0.2, 10).rotateX(Math.PI / 2).translate(0, 0, 0);
  B.add('brush', brushG, M.bamboo);
  B.add('brush', cyl(0.007, 0.0055, 0.01, 10).rotateX(Math.PI / 2).translate(0, 0, 0.105), M.bamboo);
  B.add('brush', lathe([[0.0065, 0], [0.008, 0.01], [0.006, 0.025], [0.0, 0.04]], 12).rotateX(Math.PI / 2).translate(0, 0, 0.11), M.hair);
  const root = B.build('writing_set');
  const br = root.getObjectByName('brush'); br.position.set(sx + 0.12, TY + 0.025, 0.1); br.rotation.y = Math.PI / 2;
  marker(br, 'tip', V(0, 0, 0.15));
  return root;
}
