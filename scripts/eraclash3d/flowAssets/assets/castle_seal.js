// Magistrate Kuroda's stone castle seal: a square seal block (7.5 cm) crowned with a carved komainu, on a red silk
// cushion in a black lacquer box with its lid stood open behind, from "Carved stone castle seal", "Stone castle seal
// in box" and the seal material sheet. Nodes: seal, box, lid, cushion.
import { V, Builder, mat, box, cyl, sphere, tube, torus, curve, extrude, sweep, lerp, rng } from '../lib.js';
export const VIEWS = [{ yaw: 0, elev: 12 }, { yaw: 40, elev: 14 }, { yaw: 20, elev: 30 }];
export function build() {
  const B = new Builder(), R = rng(7);
  const M = { stone: mat('stone', { map: 'seal_stone', tile: 0.06, rough: 0.9 }), lac: mat('lacquer', { map: 'seal_lacquer', tile: 0.2, color: 0x8a8a8a, rough: 0.3 }),
    cloth: mat('silk', { map: 'seal_cloth', tile: 0.06, rough: 0.85 }), brass: mat('brass', { map: 'seal_brass', tile: 0.06, rough: 0.4, metal: 1 }) };
  const W = 0.17, D = 0.17, H = 0.06, t = 0.008;
  // the box: a tray with walls, the cushion inside
  B.add('box', box(W, 0.008, D).translate(0, 0.004, 0), M.lac);
  for (const s of [-1, 1]) { B.add('box', box(W, H, t).translate(0, H / 2, s * (D / 2 - t / 2)), M.lac); B.add('box', box(t, H, D).translate(s * (W / 2 - t / 2), H / 2, 0), M.lac); }
  B.add('cushion', sphere(1, 20, 10).scale(W / 2 - t, 0.022, D / 2 - t).translate(0, H - 0.024, 0), M.cloth);
  // the lid, stood open behind on its hinges, lined in red
  const lid = box(W + 0.006, D + 0.006, 0.012); B.add('lid', lid.translate(0, D / 2 + 0.004, 0), M.lac);
  for (const s of [-1, 1]) B.add('lid', box(0.006, D, 0.03).translate(s * (W / 2), D / 2 + 0.004, 0.015), M.lac);
  B.add('lid', box(W - 0.01, D - 0.01, 0.003).translate(0, D / 2 + 0.004, 0.0075), M.cloth);
  for (const s of [-1, 1]) B.add('box', box(0.02, 0.012, 0.004).translate(s * 0.05, H, -D / 2 - 0.002), M.brass);
  // the seal block (its face carved on the underside), bevelled; the komainu on top
  const sb = 0.072, sh = 0.06, y0 = H - 0.012;
  B.add('seal', extrude([[-sb / 2, 0], [sb / 2, 0], [sb / 2, sh], [-sb / 2, sh]], sb, { bevel: 0.003 }).translate(0, y0, 0), M.stone);
  const lion = (g, o) => B.add('seal', g.translate(o[0], y0 + sh + o[1], o[2]), M.stone);
  lion(sphere(1, 14, 10).scale(0.026, 0.02, 0.032), [0, 0.022, -0.005]);                 // haunch and body
  lion(sphere(1, 14, 10).scale(0.024, 0.026, 0.022), [0, 0.035, 0.016]);                 // chest
  lion(sphere(0.022, 16, 12), [0, 0.06, 0.022]);                                           // head
  lion(sphere(1, 10, 8).scale(0.016, 0.012, 0.012), [0, 0.054, 0.04]);                    // muzzle
  for (let i = 0; i < 26; i++) { const a = R() * Math.PI * 2, b = R() * 1.2 - 0.3; lion(sphere(0.007 + R() * 0.004, 6, 5), [Math.sin(a) * 0.022 * Math.cos(b), 0.062 + Math.sin(b) * 0.02, 0.018 + Math.cos(a) * 0.02 * Math.cos(b) - 0.004]); }   // the mane's curls
  for (const s of [-1, 1]) { lion(cyl(0.007, 0.009, 0.035, 8), [s * 0.016, 0.017, 0.03]); lion(cyl(0.008, 0.009, 0.02, 8), [s * 0.02, 0.01, -0.02]); lion(sphere(0.006, 6, 5), [s * 0.012, 0.072, 0.035]); }
  lion(tube(curve([[0, 0.03, -0.03], [0, 0.055, -0.04], [0, 0.07, -0.03], [0, 0.065, -0.018]], 12), (u) => 0.008 * (1 - u * 0.5), 8), [0, 0, 0]);   // the tail's curl
  const root = B.build('castle_seal');
  const L = root.getObjectByName('lid'); L.position.set(0, 0.0, -D / 2 - 0.006); L.rotation.x = -0.12;
  return root;
}
