// Geometry for the Parlor art. Units: one board square = 1.
import * as THREE from 'three';
import { toCreasedNormals, mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Turned (lathe) part from [radius, height, 's'|'c'] points: 'c' keeps a crisp edge, 's' runs a smooth curve. */
export function turned(pts, seg = 96) {
  const out = []; let run = [];
  const flush = () => { if (run.length > 2) out.push(...new THREE.CatmullRomCurve3(run.map(p => new THREE.Vector3(p[0], p[1], 0)), false, 'centripetal').getPoints(run.length * 7).map(v => new THREE.Vector2(Math.max(0, v.x), v.y))); else out.push(...run.map(p => new THREE.Vector2(p[0], p[1]))); };
  for (const p of pts) { run.push(p); if (p[2] === 'c') { flush(); run = [p]; } }
  if (run.length > 1) flush();
  const clean = out.filter((p, i) => !i || p.distanceTo(out[i - 1]) > 1e-4);
  return toCreasedNormals(new THREE.LatheGeometry(clean, seg), 0.7);
}

/** Smooth mesh of an implicit solid (f < 0 inside) by naive surface nets. */
export function solid(f, min, max, res) {
  const s = (max[0] - min[0]) / res, n = [0, 1, 2].map(k => Math.ceil((max[k] - min[k]) / s) + 1), [nx, ny, nz] = n;
  const V = new Float32Array(nx * ny * nz), id = (x, y, z) => x + nx * (y + ny * z);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) V[id(x, y, z)] = f(min[0] + x * s, min[1] + y * s, min[2] + z * s);
  const vi = new Int32Array(nx * ny * nz).fill(-1), P = [], I = [];
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    let c = 0, ax = 0, ay = 0, az = 0;
    const e = (x0, y0, z0, x1, y1, z1) => { const a = V[id(x + x0, y + y0, z + z0)], b = V[id(x + x1, y + y1, z + z1)]; if ((a < 0) !== (b < 0)) { const t = a / (a - b); ax += x0 + t * (x1 - x0); ay += y0 + t * (y1 - y0); az += z0 + t * (z1 - z0); c++; } };
    for (const [i, j] of [[0, 0], [0, 1], [1, 0], [1, 1]]) { e(0, i, j, 1, i, j); e(i, 0, j, i, 1, j); e(i, j, 0, i, j, 1); }
    if (c) { vi[id(x, y, z)] = P.length / 3; P.push(min[0] + (x + ax / c) * s, min[1] + (y + ay / c) * s, min[2] + (z + az / c) * s); }
  }
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const a = V[id(x, y, z)] < 0;
    const q = (b, v0, v1, v2, v3) => { if (a !== b) I.push(...(a ? [v0, v1, v2, v0, v2, v3] : [v0, v2, v1, v0, v3, v2])); };
    q(V[id(x + 1, y, z)] < 0, vi[id(x, y - 1, z - 1)], vi[id(x, y, z - 1)], vi[id(x, y, z)], vi[id(x, y - 1, z)]);
    q(V[id(x, y + 1, z)] < 0, vi[id(x - 1, y, z - 1)], vi[id(x - 1, y, z)], vi[id(x, y, z)], vi[id(x, y, z - 1)]);
    q(V[id(x, y, z + 1)] < 0, vi[id(x - 1, y - 1, z)], vi[id(x, y - 1, z)], vi[id(x, y, z)], vi[id(x - 1, y, z)]);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
}

const place = (g, x, y, z, ry = 0, rx = 0, rz = 0, sc = 1) => g.clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sc, sc, sc)));
const base = (r, h = 0) => [[0, 0, 'c'], [r * .97, 0, 'c'], [r, .03], [r, .085], [r * .97, .11, 'c'], [r * .9, .125, 'c'], [r * .93, .15], [r * .9, .2], [r * .74, .235, 'c'], [r * .76, .255, 'c']];
const collar = (r, y) => [[r * .72, y - .035, 'c'], [r, y - .02], [r * 1.02, y], [r * .95, y + .018, 'c'], [r * .72, y + .03, 'c'], [r * .78, y + .05], [r * .68, y + .07, 'c']];

function knightHead() {
  // Side profile of the head and neck (x forward, y up), then given thickness that follows the muscle of a real carving.
  const prof = [[-.27, .22], [-.285, .36], [-.27, .52], [-.225, .70], [-.15, .87], [-.075, .985], [-.055, 1.085], [-.005, 1.02], [.045, .985], [.10, .93], [.165, .845], [.235, .745], [.295, .655], [.315, .595], [.29, .54], [.235, .52], [.195, .535], [.165, .575], [.115, .60], [.06, .605], [.035, .575], [.06, .50], [.13, .40], [.20, .30], [.225, .22]];
  const poly = new THREE.CatmullRomCurve3(prof.map(p => new THREE.Vector3(p[0], p[1], 0)), true, 'centripetal').getPoints(220);
  const sd = (x, y) => { let d = 1e9, inside = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j], ex = b.x - a.x, ey = b.y - a.y, wx = x - a.x, wy = y - a.y, t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1))); d = Math.min(d, (wx - ex * t) ** 2 + (wy - ey * t) ** 2); if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside; } return (inside ? 1 : -1) * Math.sqrt(d); };
  const G = 260, x0 = -.4, y0 = .15, st = .85 / G, H = Math.ceil(1.05 / st), T = new Float32Array((G + 1) * (H + 1));
  const bump = (x, y, cx, cy, r) => Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (r * r));
  for (let j = 0; j <= H; j++) for (let i = 0; i <= G; i++) {
    const x = x0 + i * st, y = y0 + j * st, d = sd(x, y); if (d < -.03) { T[i + j * (G + 1)] = -.05; continue; }
    const neck = .235 - .13 * THREE.MathUtils.smoothstep(y, .3, .95), muzzle = THREE.MathUtils.smoothstep(x, .05, .3);
    let max = neck * (1 - .42 * muzzle) + .045 * bump(x, y, .035, .72, .13); // cheek
    const R = .13, k = Math.min(1, Math.max(0, d) / R); let t = max * Math.sqrt(1 - (1 - k) ** 2) + (d < 0 ? d : 0);
    // Mane: deep combed grooves along the crest of the neck.
    const crest = Math.max(0, 1 - Math.abs(d - .055) / .06) * THREE.MathUtils.smoothstep(-x, .02 - (y - .6) * .25, .12 - (y - .6) * .25) * (y < 1 ? 1 : 0);
    t -= crest * .032 * (.5 + .5 * Math.sin((y * 1.0 + x * .75) * 62));
    t -= .022 * Math.exp(-(((d - .125) / .012) ** 2)) * (x < -.02 && y < .92 ? 1 : 0);         // edge of the mane
    t += .026 * bump(x, y, .075, .835, .042) - .034 * bump(x, y, .085, .832, .017);           // brow and eye
    t -= .034 * bump(x, y, .272, .632, .018);                                                  // nostril
    const my = .565 + (x - .19) * .16; if (x > .15 && x < .33) t -= .03 * Math.exp(-(((y - my) / .009) ** 2)); // mouth
    t -= .018 * Math.exp(-(((Math.hypot(x - .03, y - .70) - .135) / .014) ** 2)) * (x < .1 && y < .74 && x > -.09 ? 1 : 0); // jaw line
    t -= .03 * bump(x, y, -.045, 1.02, .018);                                                  // ear
    T[i + j * (G + 1)] = t;
  }
  const at = (x, y) => { const u = Math.min(G - 1e-3, Math.max(0, (x - x0) / st)), v = Math.min(H - 1e-3, Math.max(0, (y - y0) / st)), i = u | 0, j = v | 0, fu = u - i, fv = v - j, q = (a, b) => T[a + b * (G + 1)]; return (q(i, j) * (1 - fu) + q(i + 1, j) * fu) * (1 - fv) + (q(i, j + 1) * (1 - fu) + q(i + 1, j + 1) * fu) * fv; };
  return solid((x, y, z) => (y < .222 ? .222 - y : Math.abs(z) - at(x, y)), [-.36, .2, -.27], [.36, 1.13, .27], 190);
}

/** Every chess piece as { body, trim } geometry lists. Trim is the inlaid brass ring. */
export function chessPiece(t) {
  const ring = r => turned([[r * .985, .118, 'c'], [r * 1.0, .128], [r * .985, .138, 'c']]);
  const R = { p: .3, r: .345, n: .355, b: .345, q: .37, k: .38 }[t], b = base(R), body = [], trim = [ring(R * .955)];
  if (t === 'p') { body.push(turned([...b, [.175, .29], [.125, .40], [.105, .52, 'c'], ...collar(.185, .555), [.10, .635, 'c']])); body.push(new THREE.SphereGeometry(.172, 64, 48).translate(0, .765, 0)); }
  if (t === 'r') {
    body.push(turned([...b, [.23, .30], [.185, .44], [.178, .62], [.195, .72, 'c'], ...collar(.255, .755).slice(0, 4), [.225, .79, 'c'], [.235, .82], [.265, .87, 'c'], [.27, .93, 'c'], [.19, .93, 'c'], [.185, .875, 'c'], [0, .87, 'c']]));
    for (let i = 0; i < 6; i++) { const a0 = i * Math.PI / 3 + .12, a1 = a0 + Math.PI / 3 - .24, s = new THREE.Shape(); s.absarc(0, 0, .262, a0, a1, false); s.absarc(0, 0, .198, a1, a0, true); s.closePath(); body.push(toCreasedNormals(new THREE.ExtrudeGeometry(s, { depth: .075, bevelEnabled: true, bevelSize: .008, bevelThickness: .01, bevelSegments: 3, curveSegments: 16 }).rotateX(-Math.PI / 2).translate(0, .925, 0), .6)); }
  }
  if (t === 'n') { body.push(turned([...b, [.27, .262, 'c'], [0, .262, 'c']])); body.push(knightHead().translate(-.01, .035, 0)); }
  if (t === 'b') {
    body.push(turned([...b, [.20, .30], [.135, .45], [.112, .66, 'c'], ...collar(.205, .70), [.13, .785, 'c'], [.10, .80, 'c']]));
    // Mitre with its slanted cut.
    const w = y => { const k = (y - .79) / .36; return k < 0 || k > 1 ? -Math.min(Math.abs(k), Math.abs(k - 1)) * .36 : .168 * Math.pow(Math.sin(Math.PI * Math.pow(k, .72)), .62) * (1 - .12 * k); };
    body.push(solid((x, y, z) => Math.max(Math.hypot(x, z) - w(y), .02 - Math.abs((x * .80 - (y - 1.0) * .60) - .055) - Math.max(0, .03 - x) * 5), [-.2, .77, -.2], [.2, 1.17, .2], 130));
    body.push(new THREE.SphereGeometry(.045, 32, 24).translate(0, 1.175, 0));
  }
  if (t === 'q') {
    body.push(turned([...b, [.225, .31], [.15, .50], [.12, .80, 'c'], ...collar(.225, .845), [.135, .925, 'c'], ...[[.15, .945], [.135, .975, 'c'], [.145, 1.02], [.18, 1.12], [.232, 1.215, 'c'], [.205, 1.222, 'c'], [.17, 1.185, 'c'], [.13, 1.215], [.07, 1.262], [0, 1.275]]]));
    for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; body.push(new THREE.SphereGeometry(.036, 24, 16).translate(Math.cos(a) * .212, 1.228, Math.sin(a) * .212)); }
    trim.push(new THREE.SphereGeometry(.05, 32, 24).translate(0, 1.312, 0));
  }
  if (t === 'k') {
    body.push(turned([...b, [.235, .31], [.16, .52], [.13, .86, 'c'], ...collar(.235, .905), [.145, .985, 'c'], [.16, 1.005], [.145, 1.035, 'c'], [.15, 1.08], [.185, 1.18], [.225, 1.27, 'c'], [.215, 1.285, 'c'], [.15, 1.32], [.06, 1.345], [0, 1.35]]));
    const s = new THREE.Shape(), q = [[.022, .025], [.062, .085], [-.062, .085], [-.022, .025]]; void q; // cross pattée
    const a = .024, o = .062, l = .088; s.moveTo(a, a); s.lineTo(l, o); s.lineTo(l, -o); s.lineTo(a, -a); s.lineTo(o, -l * 1.15); s.lineTo(-o, -l * 1.15); s.lineTo(-a, -a); s.lineTo(-l, -o); s.lineTo(-l, o); s.lineTo(-a, a); s.lineTo(-o, l); s.lineTo(o, l); s.closePath();
    trim.push(toCreasedNormals(new THREE.ExtrudeGeometry(s, { depth: .034, bevelEnabled: true, bevelSize: .009, bevelThickness: .01, bevelSegments: 3 }).translate(0, 1.445, -.017), .6));
  }
  return { body, trim };
}

/** A turned stone checker with a brass inlay; kings are two stacked with a raised crown. */
export function checker(king) {
  const one = y => ({ body: turned([[0, y, 'c'], [.375, y, 'c'], [.40, y + .02], [.40, y + .115], [.375, y + .14, 'c'], [.335, y + .14, 'c'], [.325, y + .122, 'c'], [.30, y + .122, 'c'], [.29, y + .138, 'c'], [.235, y + .138, 'c'], [.225, y + .12, 'c'], [.0, y + .115, 'c']]), ring: turned([[.30, y + .121, 'c'], [.306, y + .131], [.319, y + .131], [.325, y + .121, 'c']]) });
  const a = one(0), body = [a.body], trim = [a.ring];
  if (king) {
    const c = one(.145); body.push(c.body); trim.push(c.ring);
    const s = new THREE.Shape(); [[-.15, -.10], [.15, -.10], [.185, .085], [.085, .005], [0, .135], [-.085, .005], [-.185, .085]].forEach((p, i) => (i ? s.lineTo(...p) : s.moveTo(...p))); s.closePath();
    trim.push(toCreasedNormals(new THREE.ExtrudeGeometry(s, { depth: .02, bevelEnabled: true, bevelSize: .012, bevelThickness: .014, bevelSegments: 4 }).rotateX(-Math.PI / 2).translate(0, .262, .01), .5));
    for (const [x, z] of [[-.185, -.105], [0, -.155], [.185, -.105]]) trim.push(new THREE.SphereGeometry(.026, 20, 14).translate(x, .29, z + .01));
  }
  return { body, trim };
}

const roundRect = (w, h, r) => { const s = new THREE.Shape(), x = -w / 2, y = -h / 2; s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0); s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2); s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5); return s; };
export const slab = (w, h, d, r, bevel) => toCreasedNormals(new THREE.ExtrudeGeometry(roundRect(w - bevel * 2, h - bevel * 2, Math.max(.001, r - bevel)), { depth: d - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 6, curveSegments: 14 }).translate(0, 0, bevel).rotateX(-Math.PI / 2), .5);

const PIPS = { 0: [], 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
/** A full 1×2 tile (long side on z) with drilled pips: bowls sunk into the face, brass spinner, centre groove. */
export function domino(a, b) {
  const D = .24, bowls = [], pr = .105;
  const holes = [[a, -.5], [b, .5]].flatMap(([n, cz]) => PIPS[n].map(([x, y]) => [x * .265, cz + y * .265]));
  const s = roundRect(.97 - .05, 1.97 - .05, .08); for (const [x, z] of holes) { const h = new THREE.Path(); h.absarc(x, -z, pr, 0, Math.PI * 2, true); s.holes.push(h); }
  const face = toCreasedNormals(new THREE.ExtrudeGeometry(s, { depth: .001, bevelEnabled: false, curveSegments: 40 }).rotateX(-Math.PI / 2).translate(0, D, 0), .5);
  const body = toCreasedNormals((() => { const g = new THREE.ExtrudeGeometry(roundRect(.97 - .05, 1.97 - .05, .08), { depth: D - .03, bevelEnabled: true, bevelSize: .025, bevelThickness: .028, bevelSegments: 8, curveSegments: 16 }).rotateX(-Math.PI / 2); return g; })(), .9);
  for (const [x, z] of holes) bowls.push(turned([[0, D + .0015 - .001], [pr * .55, D + .002], [pr, D + .006, 'c']]).translate(x, 0, z));
  return { body: [body, face], bowls, bar: new THREE.BoxGeometry(.78, .006, .018).translate(0, D + .003, 0), spinner: turned([[0, D + .035], [.035, D + .03], [.05, D + .008, 'c'], [.055, D, 'c']]) };
}
export { place, mergeGeometries, roundRect };
