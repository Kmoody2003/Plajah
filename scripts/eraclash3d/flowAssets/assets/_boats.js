// Shared boat parts: the game's own hull stations (games/era-clash-3d/src/ships.ts hullStation, so a GLB hull and
// the ship's walk collider agree), a double-ended Norse station, rails, thwarts, shields, rigging.
import { V, THREE, mat, box, cyl, sphere, tube, torus, curve, sweep, lerp, ss, hull, sheerLine, floor, widthAt } from '../lib.js';

/** ships.ts hullStation, verbatim (u 0 stern … 1 bow; y up from the waterline). */
export function gameStation(h) {
  return (u) => {
    const hw = u > 0.5 ? (h.beam / 2) * (1 - Math.pow((u - 0.5) / 0.5, 2.1)) : (h.beam / 2) * (h.transom + (1 - h.transom) * (1 - Math.pow((0.5 - u) / 0.5, 2.6)));
    const keel = -h.draft + h.rocker * Math.pow(ss(0.62, 1, u), 1.4) + 0.12 * h.draft * ss(0.18, 0, u);
    const sheer = h.depth - h.draft + h.sheerBow * Math.pow(ss(0.5, 1, u), 1.5) + h.sheerStern * Math.pow(ss(0.42, 0, u), 1.6);
    const z = -h.len / 2 + u * h.len;
    return { hw: Math.max(0.02, hw), keel, sheer, z, rake: ss(0.82, 1, u) * h.rake };
  };
}
/** ships.ts girth (the section's shape: flat floor, flaring sides). */
export const GAME_GIRTH = [[0, 0], [0.5, 0], [0.78, 0.05], [0.93, 0.22], [0.99, 0.55], [1.02, 1]];
/** A double-ended Norse hull: fine at both ends, the sheer sweeping up into the stems, a rockered keel. */
export function norseStation(o) {
  return (u) => {
    const e = Math.abs(2 * u - 1);
    const hw = (o.beam / 2) * Math.max(0.015, 1 - Math.pow(e, o.fine ?? 2.3));
    const keel = -o.draft + o.rocker * Math.pow(e, 3);
    const sheer = o.depth - o.draft + o.rise * Math.pow(e, o.sheerPow ?? 3.2);
    return { hw, keel, sheer, z: -o.len / 2 + u * o.len };
  };
}
export const NORSE_GIRTH = [[0, 0], [0.22, 0.0], [0.55, 0.12], [0.8, 0.33], [0.94, 0.6], [1.0, 1]];

/** Rub rails / gunwale strakes following the sheer (both sides), `drop` below it. */
export function rails(B, node, st, m, o = {}) {
  const { u0 = 0.03, u1 = 0.97, drop = 0, r = 0.04, inset = 1 } = o;
  for (const s of [-1, 1]) {
    const pts = sheerLine(st, s, u0, u1, 48, inset).map((p) => p.add(V(0, -drop, 0)));
    B.add(node, sweep(pts, () => [[-r, -r * 0.8], [r * 0.6, -r * 0.8], [r * 0.6, r * 0.8], [-r, r * 0.8]], { up: V(0, 1, 0) }), m);
  }
}
/** Strakes on the outside of the hull: lap lines (clinker) as thin rails at fractions of the girth height. */
export function strakes(B, node, st, m, G, fr, o = {}) {
  const { u0 = 0.02, u1 = 0.98, r = 0.02 } = o;
  for (const f of fr) for (const s of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= 48; i++) { const u = lerp(u0, u1, i / 48), S = st(u), y = lerp(S.keel, S.sheer, f); pts.push(V(s * (widthAt(S, y, G) + r * 0.3), y, S.z + (S.rake ?? 0) * f * f)); }
    B.add(node, tube(pts, r, 5), m);
  }
}
/** A round shield on the rail: a disc with the sheet's painted face, an iron boss. */
export function shield(B, node, mFace, mIron, p, side, r = 0.45, rot = 0) {
  const d = cyl(r, r, 0.03, 24); { const P = d.attributes.position, uv = d.attributes.uv; for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i), c = Math.cos(rot), s = Math.sin(rot); uv.setXY(i, 0.5 + (x * c - z * s) / (2.1 * r), 0.5 + (x * s + z * c) / (2.1 * r)); } }
  B.add(node, d.rotateZ(Math.PI / 2).translate(p.x + side * 0.02, p.y, p.z), mFace);
  B.add(node, sphere(r * 0.2, 10, 6).scale(0.5, 1, 1).translate(p.x + side * 0.05, p.y, p.z), mIron);
}
/** A straight line of rope (rigging), a thin tube. */
export function line(B, node, a, b, m, r = 0.012) { B.add(node, tube([a, a.clone().lerp(b, 0.5), b], r, 4, { caps: false }), m); }
export { hull, floor, sheerLine, widthAt };
