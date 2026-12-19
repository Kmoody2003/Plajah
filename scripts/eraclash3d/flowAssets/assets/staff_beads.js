// Warrior-monk's fighting staff (rokushakubō, 6 shaku ≈ 1.82 m) with iron ferrules, a red cord grip, and a juzu
// (108-bead rosary) wound round the upper staff with a tassel, from "Fighting staff with prayer beads" + materials.
// Stands along y, foot at 0. Nodes: staff (markers grip, grip2, top), beads.
import { V, Builder, mat, cyl, sphere, tube, torus, curve, marker, lerp } from '../lib.js';
export const VIEWS = [{ yaw: 0, elev: 3 }, { yaw: 90, elev: 3 }, { yaw: 40, elev: 12 }];
export function build() {
  const B = new Builder(), L = 1.82, R = 0.0165;
  const M = { wood: mat('wood', { map: 'staff_wood', tile: [0.1, 0.4], color: 0x9a7466, rough: 0.5 }), iron: mat('iron', { map: 'staff_iron', tile: 0.08, rough: 0.5, metal: 0.8 }),
    cord: mat('cord', { map: 'staff_cord', tile: 0.04, color: 0xc06060, rough: 0.9 }), bead: mat('bead', { map: 'staff_beads', tile: 0.02, rough: 0.35 }),
    cloth: mat('tassel', { map: 'staff_cloth', tile: 0.05, color: 0xc04040, rough: 0.95 }) };
  B.add('staff', cyl(R, R, L - 0.16, 16).translate(0, L / 2, 0), M.wood);
  // ferrules: iron sleeves with a raised ring, the top one domed
  for (const [y0, h, top] of [[0, 0.085, false], [L - 0.095, 0.095, true]]) {
    B.add('staff', cyl(R + 0.002, R + 0.002, h, 16).translate(0, y0 + h / 2, 0), M.iron);
    B.add('staff', torus(R + 0.002, 0.0025, 6, 18).rotateX(Math.PI / 2).translate(0, top ? y0 + 0.006 : y0 + h - 0.006, 0), M.iron);
    B.add('staff', sphere(R + 0.002, 14, 6).scale(1, top ? 0.35 : 0.2, 1).translate(0, top ? L : 0.0, 0), M.iron);
  }
  // the grip: red cord wound tight over 26 cm a third of the way up
  const gp = []; for (let i = 0; i <= 26 * 12; i++) { const t = i / (26 * 12), a = t * 26 * Math.PI * 2; gp.push(V(Math.cos(a) * (R + 0.0022), lerp(0.56, 0.82, t), Math.sin(a) * (R + 0.0022))); }
  B.add('staff', tube(gp, 0.0024, 5), M.cord);
  for (const y of [0.56, 0.82]) B.add('staff', torus(R + 0.003, 0.003, 6, 16).rotateX(Math.PI / 2).translate(0, y, 0), M.cord);
  // the juzu: two turns round the staff under the top ferrule, a loop hanging forward, the tassel below
  const by = 1.47, beads = [];
  for (let k = 0; k < 2; k++) for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; beads.push(V(Math.cos(a) * (R + 0.006), by + k * 0.018 + i * 0.001, Math.sin(a) * (R + 0.006))); }
  const loop = curve([[R + 0.006, by, 0], [0.04, by - 0.08, 0.035], [0.03, by - 0.2, 0.04], [-0.005, by - 0.24, 0.03], [-0.03, by - 0.16, 0.02], [-R - 0.006, by + 0.01, 0]], 40);
  for (let i = 0; i < loop.length; i += 1) beads.push(loop[i]);
  for (const p of beads) B.add('beads', sphere(0.0058, 8, 6).translate(p.x, p.y, p.z), M.bead);
  // the parent bead, the tassel
  const tp = loop[20];
  B.add('beads', sphere(0.009, 10, 8).translate(tp.x, tp.y - 0.012, tp.z), M.bead);
  B.add('beads', cyl(0.004, 0.011, 0.07, 10).translate(tp.x, tp.y - 0.055, tp.z), M.cloth);
  const root = B.build('staff_beads');
  const s = root.getObjectByName('staff');
  marker(s, 'grip', V(0, 0.69, 0)); marker(s, 'grip2', V(0, 1.15, 0)); marker(s, 'top', V(0, L, 0));
  return root;
}
