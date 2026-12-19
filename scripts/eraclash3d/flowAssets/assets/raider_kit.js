// The Norse raider weapon kit of the Flow turntable and its material sheet: a bearded axe (0.78 m haft), a round
// limewood shield (0.84 m, painted red and cream, an iron boss and rim), a seax (0.46 m) in its sheath, and a
// spectacle helm with a mail aventail, set out on a round dark display base. Nodes: axe, shield, seax, sheath, helm, base.
import { V, Builder, mat, box, cyl, sphere, tube, torus, curve, extrude, sweep, lathe, marker, lerp } from '../lib.js';
export const VIEWS = [{ yaw: 0, elev: 12 }, { yaw: 90, elev: 12 }, { yaw: 35, elev: 18 }];
export function build() {
  const B = new Builder();
  const M = { iron: mat('iron', { map: 'nr_iron', tile: 0.12, rough: 0.5, metal: 0.8 }), wood: mat('haft', { map: 'nr_wood', tile: [0.08, 0.3], color: 0x8a6a50, rough: 0.6 }),
    paint: mat('shield_face', { map: 'nr_shield', clamp: true, rough: 0.7 }), back: mat('shield_back', { map: 'nr_planks', tile: 0.4, rough: 0.75 }),
    boss: mat('boss', { map: 'nr_boss', tile: 0.2, rough: 0.45, metal: 0.8 }), mail: mat('mail', { map: 'nr_mail', tile: 0.08, rough: 0.45, metal: 0.8 }),
    leather: mat('leather', { map: 'kn_grip', tile: 0.08, color: 0x8a6a52, rough: 0.7 }), bone: mat('bone', { color: 0xd8c8a0, rough: 0.6 }), base: mat('base', { color: 0x1e1c1c, rough: 0.5 }) };
  B.add('base', cyl(0.62, 0.62, 0.08, 48).translate(0, 0.04, 0), M.base);
  const top = 0.08;
  // ── the shield, standing on its rim, leaning back
  const R = 0.42;
  const face = cyl(R, R, 0.012, 48); { const p = face.attributes.position, uv = face.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + p.getX(i) / (2 * R), 0.5 + p.getZ(i) / (2 * R)); }
  B.add('shield', face.rotateX(Math.PI / 2), M.paint);
  B.add('shield', torus(R, 0.008, 6, 48), M.iron);
  B.add('shield', lathe([[0.075, 0], [0.075, 0.01], [0.07, 0.03], [0.05, 0.06], [0.0, 0.075]], 20).rotateX(Math.PI / 2).translate(0, 0, 0.006), M.boss);
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.3; B.add('shield', box(0.03, 0.12, 0.004).rotateZ(a).translate(Math.cos(a + Math.PI / 2) * (R - 0.06), Math.sin(a + Math.PI / 2) * (R - 0.06), 0.008), M.iron); }
  B.add('shield', box(0.52, 0.03, 0.02).translate(0, 0, -0.016), M.back);
  // ── the axe: a straight haft, the head with its hooked beard
  const head = [[0, 0.03], [0.04, 0.035], [0.11, 0.08], [0.15, 0.09], [0.16, 0.02], [0.15, -0.1], [0.12, -0.13], [0.1, -0.08], [0.05, -0.03], [0, -0.03], [-0.03, -0.02], [-0.03, 0.025]];
  B.add('axe', cyl(0.016, 0.018, 0.78, 10).translate(0, 0.39, 0), M.wood);
  B.add('axe', extrude(head, 0.018, { bevel: 0.002 }).translate(0.005, 0.73, 0), M.iron);
  for (const y of [0.18, 0.24]) B.add('axe', torus(0.019, 0.004, 4, 12).rotateX(Math.PI / 2).translate(0, y, 0), M.leather);
  // ── the seax and its sheath (a single edge, a long antler grip with brass ferrules)
  B.add('seax', extrude([[0, 0.012], [0.3, 0.014], [0.32, 0.0], [0.28, -0.02], [0, -0.02]], 0.005).translate(0.0, 0, 0), M.iron);
  B.add('seax', cyl(0.014, 0.016, 0.13, 10).rotateZ(Math.PI / 2).translate(-0.07, -0.004, 0), M.bone);
  B.add('sheath', extrude([[0.02, 0.022], [0.31, 0.022], [0.345, 0.0], [0.3, -0.03], [0.02, -0.03]], 0.016, { bevel: 0.003 }).translate(0.0, 0, 0), M.leather);
  for (const x of [0.06, 0.18]) B.add('sheath', box(0.012, 0.058, 0.024).translate(x, -0.004, 0), M.iron);
  // ── the helm: a rounded cap of plates, a nasal and spectacle guard, the mail curtain to the shoulders
  B.add('helm', sphere(0.115, 24, 14).scale(1, 1.12, 1.05).translate(0, 0.0, 0), M.iron);
  B.add('helm', torus(0.117, 0.008, 6, 32).rotateX(Math.PI / 2).translate(0, -0.005, 0), M.iron);
  B.add('helm', box(0.02, 0.24, 0.012).translate(0, 0.04, 0.12).rotateX(0), M.iron);
  for (const s of [-1, 1]) B.add('helm', torus(0.03, 0.007, 6, 14, Math.PI * 1.2).rotateZ(Math.PI * 0.9).translate(s * 0.045, -0.04, 0.112), M.iron);
  B.add('helm', lathe([[0.118, 0], [0.13, -0.08], [0.16, -0.18], [0.2, -0.26]], 32).translate(0, -0.005, 0), M.mail);
  B.add('base', cyl(0.03, 0.05, 0.3, 12).translate(-0.3, top + 0.15, -0.2), M.base);
  const root = B.build('raider_kit');
  const g = (n) => root.getObjectByName(n);
  g('shield').position.set(0.18, top + R, -0.08); g('shield').rotation.set(-0.18, -0.35, 0);
  g('helm').position.set(-0.3, top + 0.42, -0.2); g('helm').rotation.y = 0.5;
  // a stand under the helm, the axe leaning, the seax and sheath lying in front
  g('axe').position.set(-0.1, top + 0.02, 0.18); g('axe').rotation.set(0, 0.4, 1.32);
  g('seax').position.set(-0.02, top + 0.02, 0.32); g('seax').rotation.set(-Math.PI / 2, 0.3, 0);
  g('sheath').position.set(-0.05, top + 0.03, 0.26); g('sheath').rotation.set(-Math.PI / 2, 0.25, 0);
  const ax = g('axe'); marker(ax, 'grip', V(0, 0.2, 0)); marker(ax, 'head', V(0.1, 0.73, 0));
  marker(g('shield'), 'grip', V(0, 0, -0.03));
  return root;
}
