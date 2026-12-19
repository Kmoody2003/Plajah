// The Norse ships of Kenne's Flow sheets (warship, longship, skiff): clinker hull, stems ending in a carved dragon
// head (bow) and a spiral curl (stern), the red sheer strake, shields along the rail, mast, yard, striped sail,
// rigging, oars, the steering oar on the starboard quarter, the iron cage lantern.
import { V, THREE, Builder, mat, box, cyl, sphere, tube, torus, curve, coil, sweep, lathe, extrude, lerp, rng } from '../lib.js';
import { hull, floor, rails, strakes, shield, line, widthAt } from './_boats.js';

export const ROUND_GIRTH = [[0, 0], [0.3, 0], [0.62, 0.1], [0.85, 0.3], [0.97, 0.6], [1.02, 1]];
export function norseMats() {
  return { hull: mat('hull', { map: 'ls_hull', tile: [1.6, 1.0], rough: 0.8, side: 'double' }), carve: mat('carving', { map: 'ls_carve', tile: 0.8, rough: 0.75 }),
    deck: mat('deck', { map: 'ls_deck', tile: 1.2, rough: 0.85 }), planks: mat('planks', { map: 'ls_planks', tile: 1.2, rough: 0.85 }), wood: mat('wood', { map: 'ls_wood', tile: [0.6, 1.2], rough: 0.8 }),
    red: mat('red_strake', { map: 'ls_planks', tile: 1.2, color: 0xb04030, rough: 0.8 }), iron: mat('iron', { map: 'ls_iron', tile: 0.4, rough: 0.55, metal: 0.7 }),
    rope: mat('rope', { map: 'ls_rope', tile: [0.06, 0.12], rough: 0.95 }), sail: mat('sail', { map: 'ls_sail', tile: [3.6, 9], rough: 0.95, side: 'double' }),
    shield: mat('shield', { map: 'ls_shield', clamp: true, rough: 0.7 }), lamp: mat('lantern_glow', { color: 0xffc070, emissive: 0xff9040, emissiveIntensity: 2.5 }) };
}
/** Points of the stem: from the keel at the end, up the hull's end to the sheer, then the post rising above it. */
function stemPath(st, bow, up, out, n = 28) {
  const u0 = bow ? 0.965 : 0.035, uE = bow ? 1 : 0, sg = bow ? 1 : -1;
  const a = st(u0), e = st(uE), z0 = e.z + sg * (e.rake ?? 0);
  return curve([[0, a.keel + 0.1, a.z], [0, lerp(a.keel, e.sheer, 0.45), e.z + sg * 0.15], [0, e.sheer, z0 + sg * 0.25], [0, e.sheer + up * 0.55, z0 + sg * (0.3 + out * 0.6)], [0, e.sheer + up, z0 + sg * out]], n);
}
/** The carved dragon head at `p`, facing +z (sg 1) or -z, `s` its scale (1 ≈ a 1.5 m head). */
function dragon(B, node, M, p, sg, s) {
  const H = (g, x, y, z) => B.add(node, g.scale(s, s, s).rotateY(sg > 0 ? 0 : Math.PI).translate(p.x + x * s, p.y + y * s, p.z + sg * z * s), M.carve);
  H(sweep([V(0, 0, -0.2), V(0, 0.05, 0.2), V(0, 0.02, 0.55), V(0, -0.02, 0.85)], (i) => { const w = [0.22, 0.24, 0.17, 0.1][i], h = [0.3, 0.26, 0.17, 0.11][i]; return [[-w, -h], [w, -h], [w, h * 0.8], [0, h * 1.1], [-w, h * 0.8]]; }), 0, 0, 0);   // skull and snout
  H(box(0.16, 0.07, 0.6).rotateX(0.35), 0, -0.24, 0.45);                                                         // the lower jaw, gaping
  for (const x of [-1, 1]) { H(sphere(0.06, 8, 6), x * 0.17, 0.12, 0.25); H(lathe([[0.07, 0], [0.0, 0.35]], 6).rotateX(-0.9), x * 0.12, 0.22, 0.05);   // eyes, ears
    for (let k = 0; k < 4; k++) H(lathe([[0.025, 0], [0, 0.08]], 5).rotateX(Math.PI), x * 0.07, -0.13, 0.35 + k * 0.12); }               // teeth
  for (let k = 0; k < 6; k++) H(lathe([[0.06, 0], [0, 0.28]], 5).rotateX(-1.2 - k * 0.1), 0, 0.2 - k * 0.12, -0.1 - k * 0.12);           // the mane's spines
}
/** The whole ship on the station function `st`. o: { len, mast (height), sail [w,h], sailY (centre above deck), deckBelow, shields [u0,u1,spacing,r], oars n, head scale, lantern, aft (deckhouse), hatch, steer } */
export function norse(B, st, M, o) {
  const L = o.len, uOf = (z) => (z + L / 2) / L, deckY = (z) => st(uOf(z)).sheer - o.deckBelow, R = rng(3);
  B.add('hull', hull(st, { girth: ROUND_GIRTH, stations: 60, transom: !!o.transom }), M.hull);
  strakes(B, 'hull', st, M.wood, ROUND_GIRTH, [0.14, 0.28, 0.42, 0.56, 0.7, 0.82], { r: o.strake ?? 0.03, u0: 0.03, u1: 0.97 });
  strakes(B, 'hull', st, M.red, ROUND_GIRTH, [0.93], { r: (o.strake ?? 0.03) * 2.2, u0: 0.05, u1: 0.95 });
  rails(B, 'hull', st, M.wood, { u0: 0.02, u1: 0.98, r: (o.strake ?? 0.03) * 1.8 });
  B.add('deck', floor(st, (u) => st(u).sheer - o.deckBelow, 0.05, 0.95, 0.97), M.deck);
  // the stems: the bow rising into the dragon's neck and head, the stern curling over in a spiral
  const sec = (w) => () => [[-w * 0.6, -w], [w * 0.6, -w], [w * 0.6, w], [-w * 0.6, w]];
  const bp = stemPath(st, true, o.neck ?? 3, o.neckOut ?? 1.0);
  B.add('hull', sweep(bp, (i, t) => sec(lerp(o.stemW ?? 0.18, (o.stemW ?? 0.18) * 0.75, t))(), { up: V(1, 0, 0) }), M.carve);
  if (o.head) dragon(B, 'hull', M, bp[bp.length - 1].clone().add(V(0, 0.15 * o.head, 0.2 * o.head)), 1, o.head);
  const sp = stemPath(st, false, (o.neck ?? 3) * 0.75, (o.neckOut ?? 1) * 0.6);
  const top = sp[sp.length - 1], curl = [];
  for (let i = 1; i <= 36; i++) { const t = i / 36, a = t * Math.PI * 1.8, r = (o.curl ?? 0.6) * (1 - t * 0.7); curl.push(V(0, top.y + Math.sin(a) * r, top.z - (Math.cos(a) - 1) * r * -1 + 0)); }
  B.add('hull', sweep([...sp, ...curl.map((p) => p.clone().add(V(0, 0, 0)))], (i, t) => sec(lerp(o.stemW ?? 0.18, (o.stemW ?? 0.18) * 0.45, Math.max(0, (i - sp.length) / 36)))(), { up: V(1, 0, 0) }), M.carve);
  // shields along both rails
  if (o.shields) { const [u0, u1, sp2, r] = o.shields; const n = Math.floor((u1 - u0) * L / sp2);
    for (let i = 0; i <= n; i++) { const u = u0 + (u1 - u0) * (i / n), s = st(u); for (const sd of [-1, 1]) shield(B, 'shields', M.shield, M.iron, V(sd * (s.hw * 1.03 + 0.12), s.sheer - r * 0.3, s.z), sd, r, (i % 2) * Math.PI / 2 + R() * 0.3); } }
  // the mast, yard, sail (bellying a little), rigging
  if (o.mast) {
    const mz = o.mastZ ?? 0, my = deckY(mz), mh = o.mast;
    B.add('mast', cyl(o.mastR * 0.7, o.mastR, mh, 12).translate(0, my + mh / 2, mz), M.wood);
    const [sw, sh] = o.sail, sy = my + o.sailY;
    const br = o.brace ?? 0, about = (g, dz) => g.translate(0, 0, dz).rotateY(br).translate(0, 0, mz);
    B.add('mast', about(cyl(o.mastR * 0.5, o.mastR * 0.5, sw + 1.0, 8).rotateZ(Math.PI / 2).translate(0, sy + sh / 2 + 0.2, 0), o.mastR + 0.12), M.wood);
    const sg = new THREE.PlaneGeometry(sw, sh, 16, 14); { const p = sg.attributes.position, uv = sg.attributes.uv;
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), u = x / sw + 0.5, v = y / sh + 0.5; p.setZ(i, Math.sin(u * Math.PI) * Math.sin(v * Math.PI * 0.9 + 0.2) * sw * 0.08); uv.setXY(i, x, y); } sg.computeVertexNormals(); }
    B.add('sail', about(sg.translate(0, sy, 0), o.mastR + 0.22), M.sail);
    if (o.furled) B.add('sail', about(cyl(0.25, 0.25, sw, 10).rotateZ(Math.PI / 2).translate(0, sy + sh / 2 - 0.1, 0), o.mastR + 0.3), M.sail);
    const head = V(0, my + mh - 0.3, mz), b0 = st(0.99), s0 = st(0.01);
    line(B, 'rigging', head, V(0, b0.sheer + 0.3, b0.z + (b0.rake ?? 0) - 0.4), M.rope, 0.03);
    line(B, 'rigging', head, V(0, s0.sheer + 0.3, s0.z + 0.6), M.rope, 0.03);
    for (const sd of [-1, 1]) for (const dz of [-2.2, -1.1, 0.2]) { const s = st(uOf(mz + dz * (L / 30))); line(B, 'rigging', head.clone().add(V(0, -0.6, 0)), V(sd * s.hw, s.sheer, s.z), M.rope, 0.02); }
    for (const sd of [-1, 1]) line(B, 'rigging', V(sd * (sw / 2 + 0.3), sy + sh / 2 + 0.2, mz + 0.4), V(sd * st(uOf(mz - L * 0.2)).hw * 0.9, deckY(mz - L * 0.2) + 1, mz - L * 0.2), M.rope, 0.02);
  }
  // oars out through the strake, a few cocked up
  if (o.oars) { const [n, len, u0, u1] = o.oars; for (let i = 0; i < n; i++) { const u = lerp(u0, u1, i / (n - 1)), s = st(u); for (const sd of [-1, 1]) {
    const a = V(sd * s.hw * 0.7, s.sheer - 0.25, s.z), b = a.clone().add(V(sd * len * 0.8, -len * 0.45, -len * 0.25));
    B.add('oars', tube([a.clone().lerp(b, -0.3), a, b], 0.04 * (len / 5), 6), M.wood);
    B.add('oars', sweep([b.clone().lerp(a, 0.12), b, b.clone().lerp(a, -0.08)], () => [[-0.015, -0.1], [0.015, -0.1], [0.015, 0.1], [-0.015, 0.1]].map(([x, y]) => [x * len / 5, y * len / 5]), { up: V(0, 1, 0) }), M.wood); } } }
  // the steering oar on the starboard (right-hand, -x) quarter
  if (o.steer) { const s = st(0.1), a = V(-s.hw - 0.15, s.sheer + 0.4, s.z), b = V(-s.hw - 0.35, s.keel - 0.4, s.z - 0.5 * o.steer);
    B.add('hull', tube([a, a.clone().lerp(b, 0.5), b], 0.08 * o.steer, 8), M.wood);
    B.add('hull', box(0.08, 1.6 * o.steer, 0.5 * o.steer).translate(b.x, b.y + 0.5 * o.steer, b.z), M.wood); }
  // the iron cage lantern hanging from a bracket on the stern post
  if (o.lantern) { const p = sp[Math.floor(sp.length * 0.75)].clone(), k = o.lantern;
    B.add('lantern', box(0.08 * k, 0.08 * k, 0.9 * k).translate(p.x, p.y + 0.2, p.z - 0.4 * k), M.wood);
    const c = V(p.x, p.y - 0.4 * k, p.z - 0.8 * k);
    B.add('lantern', cyl(0.06 * k, 0.06 * k, 0.4 * k, 8).translate(c.x, c.y, c.z), M.lamp);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; B.add('lantern', cyl(0.01 * k, 0.01 * k, 0.5 * k, 4).translate(c.x + Math.cos(a) * 0.14 * k, c.y, c.z + Math.sin(a) * 0.14 * k), M.iron); }
    for (const dy of [-0.25, 0.25]) B.add('lantern', torus(0.15 * k, 0.015 * k, 4, 12).rotateX(Math.PI / 2).translate(c.x, c.y + dy * k, c.z), M.iron);
    B.add('lantern', lathe([[0.17 * k, 0], [0, 0.12 * k]], 10).translate(c.x, c.y + 0.25 * k, c.z), M.iron); }
  // deck clutter: barrels, chests, rope coils along the sides
  for (const [x, z, k] of o.clutter ?? []) { const y = deckY(z);
    if (k === 0) B.add('cargo', lathe([[0, 0], [0.3, 0], [0.34, 0.35], [0.3, 0.7], [0, 0.7]], 12).translate(x, y, z), M.planks);
    else if (k === 1) B.add('cargo', box(0.9, 0.5, 0.55).translate(x, y + 0.25, z), M.planks);
    else B.add('cargo', coil(0.1, 0.35, 3, 0.03, y).translate(x, 0, z), M.rope); }
  return { deckY, uOf };
}
