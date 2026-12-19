// Sengoku dock set dressing (Flow "Sengoku dock set dressing props", "Dock set props design views", the turntable
// and the harbour-dock material sheet): on a plank staging, straw rice bales (tawara, 0.48 × 0.75 m), sake / water
// barrels (taru), slatted crates, a two-wheeled handcart (daihachi) with its load, a net-drying rack with a net hung on
// it, two bamboo lantern poles with paper lanterns, coils of rope. Each kind is its own node (with `kind_<n>` children
// placed) so the game can scatter them on the quay; `staging` is the platform. Nodes: staging, bales, barrels,
// crates, cart, rack, lanterns, rope.
import { V, THREE, Builder, mat, box, cyl, sphere, tube, torus, curve, coil, lathe, extrude, rng, lerp } from '../lib.js';
export const VIEWS = [{ yaw: 0, elev: 12 }, { yaw: 90, elev: 12 }, { yaw: 35, elev: 18 }];
export function build() {
  const B = new Builder(), R = rng(11);
  const M = { straw: mat('straw', { map: 'dock_straw', tile: [0.4, 0.4], rough: 0.95 }), barrel: mat('barrel', { map: 'dock_barrel', tile: [0.6, 0.5], rough: 0.8 }),
    crate: mat('crate', { map: 'dock_crate', tile: 0.5, rough: 0.85 }), net: mat('net', { map: 'dock_net', tile: 0.5, rough: 1, side: 'double', alphaTest: 0 }),
    paper: mat('lantern', { map: 'dock_paper', tile: [0.35, 0.3], rough: 0.9, emissive: 0xffb060, emissiveIntensity: 0.25 }), wheel: mat('wheel', { map: 'dock_wheel', clamp: true, rough: 0.85 }),
    wood: mat('wood', { map: 'tn_weather', tile: [0.6, 0.6], rough: 0.85 }), dark: mat('dark_wood', { map: 'tn_dark', tile: 0.6, rough: 0.8 }),
    bamboo: mat('bamboo', { map: 'fb_bamboo', tile: [0.15, 0.5], rough: 0.6 }), rope: mat('rope', { map: 'tn_rope', tile: [0.05, 0.1], rough: 0.95 }), iron: mat('iron', { map: 'tn_iron', tile: 0.2, rough: 0.6, metal: 0.6 }) };
  // the staging: planks on bearers, 4.2 × 2.6 m
  for (let i = 0; i < 14; i++) B.add('staging', box(4.2, 0.05, 0.18).translate(0, 0.17 + (R() - 0.5) * 0.008, -1.25 + i * 0.19), M.wood);
  for (const x of [-1.9, -0.6, 0.6, 1.9]) B.add('staging', box(0.14, 0.14, 2.6).translate(x, 0.07, 0), M.dark);
  const Y = 0.195;
  // a straw bale: a barrel of straw with end caps (sandawara) and rope bands
  const bale = (x, y, z, ry) => {
    const g = lathe([[0, -0.37], [0.18, -0.37], [0.235, -0.3], [0.245, 0], [0.235, 0.3], [0.18, 0.37], [0, 0.37]], 16).rotateZ(Math.PI / 2).rotateY(ry).translate(x, y + 0.235, z);
    B.add('bales', g, M.straw);
    for (const o of [-0.22, 0, 0.22]) B.add('bales', torus(0.243, 0.012, 4, 18).rotateY(Math.PI / 2).translate(o, 0, 0).rotateY(ry).translate(x, y + 0.235, z), M.rope);
  };
  [[-1.55, Y, -0.6, 0.05], [-1.55, Y, -0.1, -0.03], [-1.55, Y + 0.45, -0.35, 0.02], [-1.0, Y, 0.55, 1.57], [-1.45, Y, 0.5, 1.5], [-1.2, Y + 0.45, 0.55, 1.6]].forEach((b) => bale(...b));
  // barrels: staves with hoops (bamboo hoops on taru), a lid
  const barrel = (x, y, z, s = 1) => {
    B.add('barrels', lathe([[0, 0], [0.25, 0], [0.27, 0.3], [0.25, 0.6], [0, 0.6]].map(([r, h]) => [r * s, h * s]), 18).translate(x, y, z), M.barrel);
    for (const h of [0.08, 0.2, 0.42, 0.53]) B.add('barrels', torus(0.268 * s - (h === 0.08 || h === 0.53 ? 0.012 : 0), 0.012, 4, 20).rotateX(Math.PI / 2).translate(x, y + h * s, z), M.rope);
  };
  barrel(-0.55, Y, -0.75); barrel(-0.05, Y, -0.85); barrel(-0.3, Y + 0.6, -0.8, 0.85); barrel(0.45, Y, -0.9, 0.9);
  // crates: slatted, iron corner straps
  const crate = (x, y, z, w, h, d, ry) => {
    const g = new THREE.Group();
    B.add('crates', box(w, h, d).rotateY(ry).translate(x, y + h / 2, z), M.crate);
    for (const s of [-1, 1]) B.add('crates', box(w + 0.02, 0.04, 0.02).translate(0, h / 2 - 0.15, s * d / 2).rotateY(ry).translate(x, y + h / 2, z), M.dark);
  };
  crate(0.95, Y, -0.85, 0.75, 0.55, 0.55, 0.05); crate(0.95, Y + 0.55, -0.85, 0.6, 0.45, 0.5, -0.1); crate(-0.05, Y + 0.6, -0.95, 0.5, 0.4, 0.4, 0.3); crate(1.65, Y, -0.5, 0.55, 0.5, 0.5, 0.4);
  // the handcart: a bed of planks on two big spoked wheels, shafts forward, a load of bales and a sack
  { const cx = 0.75, cz = 0.45;
    B.add('cart', box(1.5, 0.06, 0.75).translate(cx, Y + 0.48, cz), M.wood);
    for (const s of [-1, 1]) B.add('cart', box(2.6, 0.07, 0.07).translate(cx - 0.4, Y + 0.44, cz + s * 0.36), M.dark);
    for (const s of [-1, 1]) {
      const w = cyl(0.42, 0.42, 0.06, 28).rotateX(Math.PI / 2); { const p = w.attributes.position, uv = w.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + p.getX(i) / 0.86, 0.5 + p.getY(i) / 0.86); }
      B.add('cart', w.translate(cx + 0.15, Y + 0.42, cz + s * 0.45), M.wheel);
      B.add('cart', torus(0.42, 0.025, 6, 28).translate(cx + 0.15, Y + 0.42, cz + s * 0.45), M.iron);
    }
    B.add('cart', cyl(0.035, 0.035, 0.98, 8).rotateX(Math.PI / 2).translate(cx + 0.15, Y + 0.42, cz), M.dark);
    B.add('cart', box(0.08, 0.06, 0.8).translate(cx - 1.65, Y + 0.44, cz), M.dark);
    bale(cx - 0.2, Y + 0.51, cz, 0); bale(cx + 0.45, Y + 0.51, cz, 0);
  }
  // the net rack: two bamboo uprights, a cross pole, the net hanging in a sag, a second rail low
  { const rz = -1.05;
    for (const x of [-1.1, 0.4]) B.add('rack', cyl(0.035, 0.04, 2.0, 8).translate(x, Y + 1.0, rz), M.bamboo);
    for (const y of [1.85, 1.0]) B.add('rack', cyl(0.03, 0.03, 1.75, 8).rotateZ(Math.PI / 2).translate(-0.35, Y + y, rz), M.bamboo);
    const net = new THREE.PlaneGeometry(1.5, 0.95, 12, 8); const p = net.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setY(i, y - Math.cos((x / 1.5) * Math.PI) * 0.25 * (0.5 - y / 0.95)); p.setZ(i, Math.sin(x * 4 + y * 3) * 0.03); }
    net.computeVertexNormals();
    B.add('rack', net.translate(-0.35, Y + 1.38, rz + 0.02), M.net);
  }
  // the lantern poles: bamboo posts with a short arm and a hanging paper lantern
  for (const [x, z] of [[-1.95, -1.15], [1.95, -1.15]]) {
    B.add('lanterns', cyl(0.035, 0.045, 2.6, 8).translate(x, Y + 1.3, z), M.bamboo);
    B.add('lanterns', cyl(0.02, 0.02, 0.4, 6).rotateZ(Math.PI / 2).translate(x + Math.sign(-x) * 0.18, Y + 2.5, z), M.bamboo);
    const lx = x + Math.sign(-x) * 0.3;
    B.add('lanterns', lathe([[0.0, 0], [0.11, 0.02], [0.15, 0.17], [0.11, 0.33], [0, 0.35]], 14).translate(lx, Y + 2.05, z), M.paper);
    for (const h of [0.0, 0.35]) B.add('lanterns', cyl(0.08, 0.08, 0.025, 12).translate(lx, Y + 2.05 + h, z), M.dark);
    B.add('lanterns', cyl(0.005, 0.005, 0.12, 4).translate(lx, Y + 2.45, z), M.rope);
  }
  // rope coils on the planks
  for (const [x, z, r] of [[-0.2, 0.9, 0.22], [1.75, 0.85, 0.2], [-1.85, 1.0, 0.18]]) B.add('rope', coil(r * 0.4, r, 4, 0.02, Y).translate(x, 0, z), M.rope);
  return B.build('dock_props');
}
