// Haru's short grappling harpoon: a hardwood shaft with iron bands, a hemp-bound grip, a four-tined forged hook
// head with barbs, an iron ring at the butt and its rope coiled on the ground ("Grappling harpoon weapon views",
// material sheet). Overall 0.78 m. Shaft along y, butt ring at the bottom. Nodes: harpoon (markers tip, grip,
// ring), rope.
import { V, Builder, mat, cyl, sphere, tube, torus, curve, coil, marker, sweep, lerp } from '../lib.js';
export const VIEWS = [{ yaw: 0, elev: 3 }, { yaw: 90, elev: 3 }, { yaw: 45, elev: 12 }];
export function build() {
  const B = new Builder();
  const M = { wood: mat('wood', { map: 'harp_wood', tile: [0.12, 0.3], rough: 0.6 }), iron: mat('iron', { map: 'harp_iron', tile: 0.1, rough: 0.55, metal: 0.75 }),
    rope: mat('rope', { map: 'harp_rope', tile: [0.03, 0.06], rough: 0.95 }) };
  const y0 = 0.13, y1 = 0.62, R = 0.021;
  B.add('harpoon', cyl(R, R * 0.95, y1 - y0, 14).translate(0, (y0 + y1) / 2, 0), M.wood);
  // iron bands at the butt, below the grip, at the head's socket
  for (const [y, h] of [[y0 + 0.02, 0.04], [0.28, 0.018], [0.47, 0.016], [y1 - 0.035, 0.07]]) B.add('harpoon', cyl(R + 0.003, R + 0.003, h, 14).translate(0, y, 0), M.iron);
  for (const y of [y0 + 0.02, y1 - 0.03]) for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; B.add('harpoon', sphere(0.004, 6, 4).translate(Math.cos(a) * (R + 0.004), y, Math.sin(a) * (R + 0.004)), M.iron); }
  // the hemp-bound grip
  const gp = []; for (let i = 0; i <= 18 * 12; i++) { const t = i / (18 * 12), a = t * 18 * Math.PI * 2; gp.push(V(Math.cos(a) * (R + 0.003), lerp(0.30, 0.455, t), Math.sin(a) * (R + 0.003))); }
  B.add('harpoon', tube(gp, 0.0035, 5), M.rope);
  // the head: a socket, a short spike, four tines curving out, down-turned tips and barbs
  B.add('harpoon', cyl(0.012, R + 0.002, 0.07, 12).translate(0, y1 + 0.035, 0), M.iron);
  const tines = 4;
  for (let k = 0; k < tines; k++) {
    const a = (k / tines) * Math.PI * 2 + Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
    const P = (r, y) => V(c * r, y, s * r);
    const pts = curve([P(0, y1 + 0.06), P(0.03, y1 + 0.1), P(0.08, y1 + 0.15), P(0.13, y1 + 0.16), P(0.16, y1 + 0.13), P(0.165, y1 + 0.09)], 24);
    B.add('harpoon', sweep(pts, (i, t) => { const w = lerp(0.011, 0.0015, Math.pow(t, 1.4)); return [[-w, -w * 0.8], [w, -w * 0.8], [w, w * 0.8], [-w, w * 0.8]]; }, { up: V(0, 1, 0) }), M.iron);
    // the barb on the tine's tip
    const b0 = pts[pts.length - 4], bt = P(0.145, y1 + 0.125);
    B.add('harpoon', sweep([b0, b0.clone().lerp(bt, 0.5), bt], (i) => { const w = [0.005, 0.003, 0.0008][i]; return [[-w, -w], [w, -w], [w, w], [-w, w]]; }), M.iron);
  }
  B.add('harpoon', sweep([V(0, y1 + 0.06, 0), V(0, y1 + 0.13, 0), V(0, y1 + 0.17, 0)], (i) => { const w = [0.008, 0.005, 0.0005][i]; return [[-w, -w], [w, -w], [w, w], [-w, w]]; }), M.iron);
  // the butt: a shank and the iron ring the rope is bent to
  B.add('harpoon', cyl(0.006, 0.006, 0.05, 8).translate(0, y0 - 0.02, 0), M.iron);
  B.add('harpoon', torus(0.045, 0.0075, 8, 24).translate(0, y0 - 0.085, 0), M.iron);
  // the rope: from the ring down, coiled on the ground beside it, its knot and tail
  B.add('rope', tube(curve([[0, y0 - 0.13, 0.0], [0.03, 0.05, 0.03], [0.08, 0.012, 0.05], [0.12, 0.012, 0.0]], 16), 0.008, 7), M.rope);
  B.add('rope', coil(0.15, 0.16, 2.2, 0.008, 0, 7).translate(0.0, 0, 0), M.rope);
  B.add('rope', torus(0.012, 0.008, 6, 10).translate(0.13, 0.02, 0.06), M.rope);
  B.add('rope', tube(curve([[0.13, 0.015, 0.07], [0.17, 0.01, 0.1], [0.21, 0.008, 0.11]], 8), 0.007, 6), M.rope);
  const root = B.build('grapple_harpoon');
  const h = root.getObjectByName('harpoon');
  marker(h, 'tip', V(0, y1 + 0.17, 0)); marker(h, 'grip', V(0, 0.38, 0)); marker(h, 'ring', V(0, y0 - 0.085, 0));
  return root;
}
