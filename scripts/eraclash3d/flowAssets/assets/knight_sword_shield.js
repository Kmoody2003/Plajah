// Roland's arming sword in its scabbard and his kite shield (red, a gold lion rampant, iron rim), on the display
// stand of "Sword and shield views". Sword 0.98 m (blade 0.78), shield 1.02 m × 0.56 m, curved to the arm.
// Nodes: shield (markers grip), sword (drawn; markers grip, base, tip), scabbard, stand.
import { V, THREE, Builder, mat, box, cyl, sphere, tube, torus, curve, extrude, sweep, marker, lerp } from '../lib.js';
export const VIEWS = [{ yaw: 0, elev: 4 }, { yaw: 90, elev: 4 }, { yaw: 35, elev: 10 }];
export function build() {
  const B = new Builder();
  const M = { steel: mat('steel', { map: 'kn_steel', tile: [0.06, 0.3], rough: 0.25, metal: 1 }), iron: mat('iron', { map: 'kn_iron', tile: 0.1, rough: 0.55, metal: 0.8 }),
    leather: mat('leather', { map: 'kn_leather', tile: 0.12, rough: 0.7 }), grip: mat('grip', { map: 'kn_grip', tile: 0.06, rough: 0.7 }),
    brass: mat('brass', { map: 'kn_brass', tile: 0.06, rough: 0.35, metal: 1 }), red: mat('shield_back', { map: 'kn_red', tile: 0.3, rough: 0.7 }),
    face: mat('shield_face', { map: 'kn_lion', clamp: true, rough: 0.65 }), tan: mat('strap', { map: 'kn_tan', tile: 0.1, rough: 0.75 }),
    wood: mat('stand', { map: 'tn_weather', tile: 0.3, color: 0x9a8a78, rough: 0.8 }) };
  // ── the kite shield: outline, bent round a 0.75 m radius about y, 25 mm thick, the face gets the lion sheet
  const outline = []; const H = 1.02, W = 0.56;
  for (let i = 0; i <= 40; i++) { const t = i / 40, a = Math.PI * t; outline.push([Math.cos(a) * W / 2, H - 0.26 + Math.sin(a) * 0.26]); }
  outline.push([-W / 2, H - 0.26]);
  for (let i = 1; i <= 30; i++) { const t = i / 30; const y = lerp(H - 0.26, 0, t); outline.push([-W / 2 * Math.pow(1 - t, 0.78) * (1 - 0.15 * t * (1 - t)), y]); }
  for (let i = 29; i >= 1; i--) { const t = i / 30; const y = lerp(H - 0.26, 0, t); outline.push([W / 2 * Math.pow(1 - t, 0.78) * (1 - 0.15 * t * (1 - t)), y]); }
  outline.push([W / 2, H - 0.26]);
  const bend = (g, R = 0.75) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); const a = x / R; p.setXYZ(i, Math.sin(a) * (R + z), p.getY(i), Math.cos(a) * (R + z) - R); } g.computeVertexNormals(); return g; };
  const sh = extrude(outline, 0.022, { bevel: 0.003 });
  // face uv: the lion sheet over the shield's front
  { const p = sh.attributes.position, uv = sh.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + p.getX(i) / (W * 1.05), p.getY(i) / H); }
  B.add('shield', bend(sh), M.face);
  // the iron rim round the edge, and rivets
  const rim = outline.map(([x, y]) => V(x, y, 0.012));
  const rimG = tube([...rim, rim[0]], 0.007, 6, { caps: false }); B.add('shield', bend(rimG), M.iron);
  for (let i = 0; i < outline.length; i += 5) { const [x, y] = outline[i]; B.add('shield', bend(sphere(0.007, 6, 4).translate(x * 0.9, y * 0.96 + 0.02, 0.014)), M.iron); }
  // the back: enarmes (two leather straps) and the guige
  B.add('shield', bend(box(0.2, 0.04, 0.02).translate(0, 0.62, -0.02)), M.tan);
  B.add('shield', bend(box(0.04, 0.18, 0.02).translate(0, 0.45, -0.02)), M.tan);
  B.add('shield', bend(tube(curve([[-0.2, 0.75, -0.02], [-0.1, 0.62, -0.12], [0.1, 0.62, -0.12], [0.2, 0.75, -0.02]], 16), 0.008, 6)), M.tan);
  // ── the sword: a lenticular double-edged blade with a fuller, a straight cross, leather grip, wheel pommel
  const sx = 0.38, sz = 0.0, by = 0.07;   // the sword stands to the shield's right, point down in the scabbard
  const blade = sweep([V(0, 0.18, 0), V(0, 0.5, 0), V(0, 0.9, 0), V(0, 0.96, 0)], (i, t) => { const w = [0.024, 0.021, 0.017, 0.0005][i], th = [0.0035, 0.003, 0.0025, 0.0005][i]; return [[-w, 0], [-w * 0.3, th], [w * 0.3, th], [w, 0], [w * 0.3, -th], [-w * 0.3, -th]]; }, { up: V(0, 0, 1) });
  B.add('sword', blade.rotateZ(Math.PI).translate(0, 0.96 + 0.18, 0), M.steel);
  B.add('sword', box(0.2, 0.016, 0.02).translate(0, 0.98, 0), M.steel);
  for (const s of [-1, 1]) B.add('sword', sphere(0.011, 8, 6).translate(s * 0.1, 0.98, 0), M.steel);
  B.add('sword', cyl(0.014, 0.016, 0.1, 10).translate(0, 1.04, 0), M.grip);
  B.add('sword', cyl(0.033, 0.033, 0.018, 18).rotateX(Math.PI / 2).translate(0, 1.115, 0), M.steel);
  B.add('sword', cyl(0.018, 0.018, 0.024, 12).rotateX(Math.PI / 2).translate(0, 1.115, 0), M.brass);
  // the scabbard over the blade: leather, a brass chape and locket, the sword belt wound round it
  B.add('scabbard', sweep([V(0, 0.2, 0), V(0, 0.6, 0), V(0, 0.975, 0)], (i) => { const w = [0.022, 0.026, 0.03][i]; return [[-w, 0], [-w * 0.5, 0.011], [w * 0.5, 0.011], [w, 0], [w * 0.5, -0.011], [-w * 0.5, -0.011]]; }), M.leather);
  B.add('scabbard', cyl(0.012, 0.024, 0.06, 10).scale(1, 1, 0.5).translate(0, 0.205, 0), M.brass);
  B.add('scabbard', cyl(0.031, 0.031, 0.03, 10).scale(1, 1, 0.45).translate(0, 0.955, 0), M.brass);
  for (const [y, tw] of [[0.86, 0.3], [0.78, -0.25], [0.68, 0.2]]) B.add('scabbard', torus(0.034, 0.006, 4, 16).scale(1, 1, 0.5).rotateX(Math.PI / 2 + tw).translate(0, y, 0), M.tan);
  B.add('scabbard', tube(curve([[0.03, 0.86, 0], [0.06, 0.74, 0.01], [0.05, 0.62, 0.0], [0.04, 0.55, 0]], 14), 0.006, 6), M.tan);
  // ── the stand: a plank base and two iron rods holding them up
  B.add('stand', box(0.95, 0.05, 0.36).translate(0.12, 0.025, -0.02), M.wood);
  for (const x of [0.04, sx]) B.add('stand', cyl(0.006, 0.006, 0.9, 6).translate(x, 0.5, -0.08), M.iron);
  const root = B.build('knight_sword_shield');
  const S = root.getObjectByName('shield'); S.position.set(-0.08, 0.05, 0); S.rotation.set(-0.05, 0.08, 0);
  for (const n of ['sword', 'scabbard']) { const o = root.getObjectByName(n); o.position.set(sx, by - 0.12, 0.02); }
  const sw = root.getObjectByName('sword');
  marker(sw, 'grip', V(0, 1.04, 0)); marker(sw, 'base', V(0, 0.97, 0)); marker(sw, 'tip', V(0, 0.18, 0));
  marker(S, 'grip', V(0, 0.55, -0.05));
  return root;
}
