// The tenma Haru, Chen and Roland set out in (Flow "Japanese tenma rowing boat views", the turntable, the tenma
// material sheet): weathered cedar planking with iron nail rows, a tall raked stem post, a square transom, three
// thwarts, floorboards, the ro (sculling oar) on its pin at the stern, a paper lantern box aft, a coil of rope.
// The hull is raft.ts's own TENMA spec lofted with ships.ts hullStation, so seats, floor and swim checks agree.
// Bow +z, waterline y 0. Nodes: hull, fittings, ro (pivot at its pin), lantern, rope.
import { V, Builder, mat, box, cyl, tube, torus, curve, coil, sweep, lathe, lerp } from '../lib.js';
import { gameStation, GAME_GIRTH, hull, floor, rails, strakes } from './_boats.js';
export const VIEWS = [{ yaw: 0, elev: 12 }, { yaw: 90, elev: 8 }, { yaw: 40, elev: 22 }];
export const SPEC = { len: 7.4, beam: 1.9, depth: 1.12, draft: 0.3, sheerBow: 0.5, sheerStern: 0.22, transom: 0.6, rake: 0.8, rocker: 0.25 };
export function build() {
  const B = new Builder(), st = gameStation(SPEC), L = SPEC.len;
  const M = { plank: mat('planks', { map: 'tn_planks', tile: [1.2, 0.5], color: 0x9a8474, rough: 0.85, side: 'double' }), weather: mat('weathered', { map: 'tn_weather', tile: [1.0, 0.6], rough: 0.9 }),
    oiled: mat('oiled', { map: 'tn_oiled', tile: [0.8, 0.5], rough: 0.7 }), dark: mat('dark', { map: 'tn_dark', tile: 0.6, rough: 0.75 }), iron: mat('iron', { map: 'tn_iron', tile: 0.3, rough: 0.6, metal: 0.5 }),
    rope: mat('rope', { map: 'tn_rope', tile: [0.05, 0.1], rough: 0.95 }), paper: mat('paper', { map: 'tn_paper', tile: 0.25, rough: 0.9, emissive: 0xffa040, emissiveIntensity: 0.35 }) };
  const uOf = (z) => (z + L / 2) / L;
  B.add('hull', hull(st, { girth: GAME_GIRTH, transom: true, stations: 40 }), M.plank);
  rails(B, 'hull', st, M.dark, { u0: 0.0, u1: 0.97, r: 0.05 });
  strakes(B, 'hull', st, M.dark, GAME_GIRTH, [0.42, 0.72], { r: 0.018 });
  // the stem post: from the forefoot up past the sheer, raked forward, squared off
  const sb = st(0.995), sp = curve([[0, sb.keel + 0.05, sb.z - 0.25], [0, sb.keel + 0.4, sb.z + 0.15], [0, sb.sheer - 0.1, sb.z + sb.rake + 0.05], [0, sb.sheer + 0.38, sb.z + sb.rake + 0.2]], 20);
  B.add('hull', sweep(sp, () => [[-0.06, -0.07], [0.06, -0.07], [0.06, 0.07], [-0.06, 0.07]], { up: V(1, 0, 0) }), M.dark);
  // the transom board and its cap
  const s0 = st(0.0);
  B.add('hull', box(s0.hw * 2.1, 0.08, 0.1).translate(0, s0.sheer + 0.02, s0.z - 0.02), M.dark);
  // floorboards and the three thwarts (raft.ts seats sit on these: thwarts at z -1.9, 0.2, 1.9)
  B.add('fittings', floor(st, (u) => st(u).sheer - 0.5, 0.06, 0.88, 0.95), M.weather);
  for (const z of [-1.9, 0.2, 1.9]) { const s = st(uOf(z)); B.add('fittings', box(s.hw * 1.85, 0.07, 0.28).translate(0, s.sheer - 0.22, z), M.oiled); }
  for (let i = 0; i < 6; i++) { const z = -2.8 + i * 1.1, s = st(uOf(z)); for (const sd of [-1, 1]) B.add('fittings', box(0.06, s.sheer - s.keel - 0.25, 0.08).translate(sd * s.hw * 0.86, (s.sheer + s.keel) / 2 + 0.05, z), M.dark); }
  // the ro: a long sculling oar on its pin at the stern quarter (raft.ts sways this group), its lashing
  const ro = st(0.06);
  B.add('ro', cyl(0.035, 0.045, 4.6, 8).rotateX(Math.PI / 2).translate(0, 0, -0.9), M.oiled);
  B.add('ro', box(0.05, 0.22, 1.5).translate(0, 0, -2.9), M.oiled);
  B.add('ro', cyl(0.012, 0.012, 0.7, 4).translate(0, -0.35, 0.9), M.rope);
  B.add('fittings', cyl(0.03, 0.03, 0.14, 8).translate(-0.35, ro.sheer + 0.02, ro.z + 0.3), M.iron);
  // the lantern box aft on the thwart, a coil of rope forward
  const ls = st(uOf(-2.5));
  B.add('lantern', box(0.26, 0.4, 0.26).translate(0, ls.sheer - 0.18, -2.55), M.paper);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.add('lantern', box(0.025, 0.46, 0.025).translate(sx * 0.13, ls.sheer - 0.18, -2.55 + sz * 0.13), M.dark);
  B.add('lantern', box(0.3, 0.025, 0.3).translate(0, ls.sheer + 0.06, -2.55), M.dark);
  B.add('lantern', box(0.03, 0.16, 0.03).translate(0, ls.sheer + 0.14, -2.55), M.dark);
  const rs = st(uOf(2.6));
  B.add('rope', coil(0.06, 0.2, 3.5, 0.016, rs.sheer - 0.5).translate(0.2, 0, 2.6), M.rope);
  const root = B.build('tenma');
  const r = root.getObjectByName('ro'); r.position.set(-0.35, ro.sheer + 0.05, ro.z + 0.3); r.rotation.x = -0.42;
  return root;
}
