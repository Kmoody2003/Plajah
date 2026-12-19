// A Sengoku-era Japanese rowing boat (Flow "Sengoku-era Japanese rowing boat", its material sheet): smaller than the
// tenma (6.0 × 1.5 m), dark oiled cedar with iron nail plates, a raked stem, a transom, two thwarts, a lantern post
// aft, a pair of oars on tholes. The harbour's moored small boats (otsu.ts). Bow +z, waterline y 0. Nodes: hull,
// fittings, oars, lantern.
import { V, Builder, mat, box, cyl, tube, curve, coil, sweep } from '../lib.js';
import { gameStation, GAME_GIRTH, hull, floor, rails, strakes } from './_boats.js';
export const VIEWS = [{ yaw: 0, elev: 12 }, { yaw: 90, elev: 8 }, { yaw: 40, elev: 22 }];
export const SPEC = { len: 6.0, beam: 1.5, depth: 0.82, draft: 0.22, sheerBow: 0.4, sheerStern: 0.18, transom: 0.55, rake: 0.65, rocker: 0.2 };
export function build() {
  const B = new Builder(), st = gameStation(SPEC), L = SPEC.len;
  const M = { plank: mat('planks', { map: 'sg_planks', tile: [1.2, 0.5], color: 0x9a8474, rough: 0.8, side: 'double' }), oiled: mat('oiled', { map: 'sg_oiled', tile: [0.8, 0.5], rough: 0.65 }),
    dark: mat('dark', { map: 'sg_dark', tile: 0.6, rough: 0.75 }), iron: mat('iron', { map: 'sg_iron', tile: 0.25, rough: 0.6, metal: 0.5 }), weather: mat('weathered', { map: 'sg_weather', tile: 0.8, rough: 0.9 }),
    rope: mat('rope', { map: 'sg_rope', tile: [0.05, 0.1], rough: 0.95 }), paper: mat('paper', { map: 'tn_paper', tile: 0.25, rough: 0.9, emissive: 0xffa040, emissiveIntensity: 0.3 }) };
  const uOf = (z) => (z + L / 2) / L;
  B.add('hull', hull(st, { girth: GAME_GIRTH, transom: true, stations: 36 }), M.plank);
  rails(B, 'hull', st, M.dark, { u0: 0.0, u1: 0.97, r: 0.04 });
  strakes(B, 'hull', st, M.iron, GAME_GIRTH, [0.6], { r: 0.012 });
  const sb = st(0.995), sp = curve([[0, sb.keel + 0.04, sb.z - 0.2], [0, sb.keel + 0.3, sb.z + 0.12], [0, sb.sheer - 0.08, sb.z + sb.rake + 0.04], [0, sb.sheer + 0.3, sb.z + sb.rake + 0.15]], 16);
  B.add('hull', sweep(sp, () => [[-0.05, -0.06], [0.05, -0.06], [0.05, 0.06], [-0.05, 0.06]], { up: V(1, 0, 0) }), M.dark);
  const s0 = st(0); B.add('hull', box(s0.hw * 2.1, 0.07, 0.09).translate(0, s0.sheer + 0.02, s0.z - 0.02), M.dark);
  B.add('fittings', floor(st, (u) => st(u).sheer - 0.42, 0.07, 0.86, 0.95), M.weather);
  for (const z of [-1.2, 0.9]) { const s = st(uOf(z)); B.add('fittings', box(s.hw * 1.85, 0.06, 0.24).translate(0, s.sheer - 0.18, z), M.oiled); }
  for (const z of [-0.3]) for (const sd of [-1, 1]) { const s = st(uOf(z)); B.add('fittings', cyl(0.02, 0.02, 0.16, 6).translate(sd * s.hw, s.sheer + 0.08, z), M.dark); }
  // two oars, one shipped along each side, one out over the quarter
  for (const [sd, out] of [[1, true], [-1, false]]) {
    const s = st(uOf(-0.3)), a = V(sd * (s.hw - 0.1), s.sheer + 0.1, -0.3);
    const b = out ? a.clone().add(V(sd * 1.6, -0.55, -1.0)) : a.clone().add(V(0, 0, 2.2));
    B.add('oars', tube([a.clone().add(b.clone().sub(a).multiplyScalar(-0.35)), a, b], 0.03, 6), M.oiled);
    const d = b.clone().sub(a).normalize();
    B.add('oars', sweep([b.clone().addScaledVector(d, -0.35), b, b.clone().addScaledVector(d, 0.25)], () => [[-0.012, -0.08], [0.012, -0.08], [0.012, 0.08], [-0.012, 0.08]], { up: V(0, 1, 0) }), M.oiled);
  }
  // a lantern on a post aft
  const ls = st(uOf(-2.2));
  B.add('lantern', cyl(0.02, 0.02, 0.6, 6).translate(0.3, ls.sheer + 0.2, -2.2), M.dark);
  B.add('lantern', box(0.18, 0.26, 0.18).translate(0.3, ls.sheer + 0.6, -2.2), M.paper);
  B.add('lantern', box(0.22, 0.02, 0.22).translate(0.3, ls.sheer + 0.74, -2.2), M.dark);
  B.add('fittings', coil(0.05, 0.16, 3, 0.014, st(uOf(1.8)).sheer - 0.42).translate(0, 0, 1.8), M.rope);
  return B.build('sengoku_rowboat');
}
