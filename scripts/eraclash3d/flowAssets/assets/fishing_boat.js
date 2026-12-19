// The Otsu-no-ura fishing boat (Flow "Japanese fishing boat views", the 360 turntable, its material sheet): cedar
// planking with nail rows and a red-ochre sheer strake, a raked stem, a transom with its rudder, a single mast with
// a woven straw-mat sail half rolled on bamboo battens, stays to bow and stern, nets heaped amidships, wooden floats,
// baskets, the night-fishing brazier (isaribi) at the bow. Lofted on ships.ts's own kobune spec (the walk collider).
// Bow +z, waterline y 0. Nodes: hull, fittings, mast, sail, rigging, gear.
import { V, THREE, Builder, mat, box, cyl, sphere, tube, torus, curve, coil, sweep, lathe, lerp, rng } from '../lib.js';
import { gameStation, GAME_GIRTH, hull, floor, rails, strakes, line } from './_boats.js';
export const VIEWS = [{ yaw: 0, elev: 8 }, { yaw: 90, elev: 5 }, { yaw: 45, elev: 15 }];
export const SPEC = { len: 8.6, beam: 2.1, depth: 1.25, draft: 0.38, sheerBow: 0.55, sheerStern: 0.25, transom: 0.55, rake: 0.9, rocker: 0.3 };
export function build() {
  const B = new Builder(), st = gameStation(SPEC), L = SPEC.len, R = rng(5);
  const M = { plank: mat('planks', { map: 'fb_planks', tile: [1.2, 0.6], color: 0x9a8474, rough: 0.85, side: 'double' }), ochre: mat('ochre_strake', { map: 'fb_planks', tile: [1, 0.5], color: 0xb06048, rough: 0.8 }),
    dark: mat('dark', { map: 'tn_dark', tile: 0.6, rough: 0.75 }), weather: mat('deck', { map: 'tn_weather', tile: 0.8, rough: 0.9 }), matS: mat('mat_sail', { map: 'fb_mat', tile: [0.8, 0.8], rough: 0.95, side: 'double' }),
    bamboo: mat('bamboo', { map: 'fb_bamboo', tile: [0.2, 0.6], rough: 0.6 }), net: mat('net', { map: 'fb_net', tile: 0.6, rough: 1 }), floatM: mat('floats', { map: 'fb_floats', tile: 0.3, rough: 0.8 }),
    brazier: mat('brazier', { map: 'fb_brazier', tile: 0.3, rough: 0.9 }), rope: mat('rope', { map: 'tn_rope', tile: [0.05, 0.1], rough: 0.95 }), straw: mat('basket', { map: 'dock_straw', tile: 0.3, rough: 0.95 }) };
  const uOf = (z) => (z + L / 2) / L, deckY = (z) => st(uOf(z)).sheer - 0.32;
  B.add('hull', hull(st, { girth: GAME_GIRTH, transom: true, stations: 44 }), M.plank);
  rails(B, 'hull', st, M.dark, { u0: 0.0, u1: 0.97, r: 0.05 });
  strakes(B, 'hull', st, M.ochre, GAME_GIRTH, [0.86], { r: 0.04 });
  strakes(B, 'hull', st, M.dark, GAME_GIRTH, [0.5], { r: 0.02 });
  const sb = st(0.995), sp = curve([[0, sb.keel + 0.05, sb.z - 0.3], [0, sb.keel + 0.45, sb.z + 0.2], [0, sb.sheer - 0.1, sb.z + sb.rake + 0.05], [0, sb.sheer + 0.32, sb.z + sb.rake + 0.18]], 20);
  B.add('hull', sweep(sp, () => [[-0.07, -0.08], [0.07, -0.08], [0.07, 0.08], [-0.07, 0.08]], { up: V(1, 0, 0) }), M.dark);
  const s0 = st(0);
  // the rudder hung on the transom, its tiller
  B.add('hull', box(0.08, 1.4, 0.55).translate(0, s0.keel + 0.55, s0.z - 0.35).rotateX(0), M.dark);
  B.add('hull', cyl(0.035, 0.035, 1.4, 6).rotateX(Math.PI / 2 - 0.2).translate(0, s0.sheer + 0.25, s0.z + 0.45), M.dark);
  B.add('fittings', floor(st, (u) => st(u).sheer - 0.32, 0.06, 0.86, 0.95), M.weather);
  for (const z of [-1.8, 0.4, 2.2]) { const s = st(uOf(z)); B.add('fittings', box(s.hw * 1.8, 0.08, 0.3).translate(0, deckY(z) + 0.34, z), M.dark); }
  // the mast (5.6 m) stepped at z 0.8, the yard, the mat sail hanging from it, rolled up at its foot on a batten
  const mz = 0.8, my = deckY(mz);
  B.add('mast', cyl(0.07, 0.1, 5.8, 10).translate(0, my + 2.9, mz), M.dark);
  B.add('mast', cyl(0.05, 0.05, 2.6, 8).rotateZ(Math.PI / 2).translate(0, my + 5.4, mz + 0.12), M.bamboo);
  const sail = new THREE.PlaneGeometry(2.4, 1.6, 8, 6); { const p = sail.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin((p.getX(i) / 2.4 + 0.5) * Math.PI) * 0.12 + Math.sin(p.getY(i) * 3) * 0.02); sail.computeVertexNormals(); }
  B.add('sail', sail.rotateY(Math.PI / 2).translate(0, my + 4.55, mz + 0.18), M.matS);
  for (let k = 0; k < 4; k++) B.add('sail', cyl(0.02, 0.02, 2.5, 5).rotateZ(Math.PI / 2).translate(0, my + 5.25 - k * 0.42, mz + 0.22), M.bamboo);
  B.add('sail', cyl(0.17, 0.17, 2.45, 12).rotateZ(Math.PI / 2).translate(0, my + 3.62, mz + 0.24), M.matS);
  for (const sx of [-0.8, 0.8]) B.add('sail', torus(0.18, 0.015, 4, 12).rotateY(Math.PI / 2).translate(sx, my + 3.62, mz + 0.24), M.rope);
  // stays and halyards
  const top = V(0, my + 5.75, mz);
  line(B, 'rigging', top, V(0, sb.sheer + 0.3, sb.z + sb.rake + 0.15), M.rope, 0.01);
  line(B, 'rigging', top, V(0, s0.sheer + 0.1, s0.z + 0.1), M.rope, 0.01);
  for (const sd of [-1, 1]) { const s = st(uOf(mz - 0.6)); line(B, 'rigging', V(0, my + 5.5, mz), V(sd * s.hw, s.sheer, mz - 0.6), M.rope, 0.009); }
  line(B, 'rigging', V(1.2, my + 5.4, mz + 0.12), V(0.5, deckY(-2.6) + 0.4, -2.6), M.rope, 0.008);
  // the catch gear: a heap of net, floats strung on it, baskets, coils, the brazier on its post at the bow
  B.add('gear', sphere(0.6, 12, 8).scale(1.2, 0.42, 1.0).translate(0.15, deckY(1.9) + 0.18, 1.9), M.net);
  for (let i = 0; i < 9; i++) B.add('gear', sphere(1, 8, 6).scale(0.09, 0.07, 0.12).rotateY(R() * 3).translate(0.15 + (R() - 0.5) * 1.1, deckY(1.9) + 0.32 + R() * 0.05, 1.9 + (R() - 0.5) * 0.9), M.floatM);
  for (const [x, z] of [[-0.5, -0.6], [0.55, -1.1], [-0.4, -2.2]]) B.add('gear', lathe([[0, 0], [0.18, 0], [0.25, 0.3], [0.24, 0.36], [0, 0.36]], 12).translate(x, deckY(z), z), M.straw);
  B.add('gear', coil(0.05, 0.22, 3, 0.018, deckY(-1.5)).translate(-0.4, 0, -1.5), M.rope);
  const bz = L / 2 - 1.6, by = deckY(bz);
  B.add('gear', cyl(0.03, 0.03, 1.4, 5).translate(0, by + 0.7, bz), M.dark);
  B.add('gear', lathe([[0.12, 0], [0.24, 0.02], [0.27, 0.28], [0.22, 0.3], [0.1, 0.3]], 12).translate(0, by + 1.38, bz), M.brazier);
  return B.build('fishing_boat');
}
