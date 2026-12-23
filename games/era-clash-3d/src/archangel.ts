// The stone archangel of the glade and the spring at his feet, carved: a robe that hangs in folds from the belt and the
// shoulders, wings of separate feathers in three ranks, a weather-softened face, a bronze sword gone green. He stands
// facing +z, feet at 0, about 2.9 m to the crown.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bx, noise, sheet } from './sengokuKit';
import { pebble, turn } from './outworksKit';

type V3 = THREE.Vector3;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const mixT = (t: number[][], h: number) => {   // [h, a, b …], eased between rows
  let i = 1; while (i < t.length - 1 && h > t[i][0]) i++;
  const p = t[i - 1], q = t[i], k = THREE.MathUtils.smoothstep(h, p[0], q[0]) * 0.5 + THREE.MathUtils.clamp((h - p[0]) / (q[0] - p[0]), 0, 1) * 0.5; return p.map((v, j) => v + (q[j] - v) * k);
};
/** A closed skin round a line of points: `r(t, a)` its radius at t along and a round. */
function skin(pts: V3[], r: (t: number, a: number) => number, nt = 24, na = 20, squash = 1) {
  const c = new THREE.CatmullRomCurve3(pts), pos: number[] = [], uv: number[] = [], idx: number[] = [], F = c.computeFrenetFrames(nt), L = c.getLength();
  for (let i = 0; i <= nt; i++) { const p = c.getPointAt(i / nt); for (let j = 0; j <= na; j++) { const a = j / na * Math.PI * 2, q = r(i / nt, a), v = p.clone().addScaledVector(F.normals[i], Math.cos(a) * q).addScaledVector(F.binormals[i], Math.sin(a) * q * squash); pos.push(v.x, v.y, v.z); uv.push(j / na * 0.6, i / nt * L); } }
  for (let i = 0; i < nt; i++) for (let j = 0; j < na; j++) { const a = i * (na + 1) + j, b = a + na + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  return shell(pos, uv, idx);
}
function shell(pos: number[], uv: number[], idx: number[]) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g.toNonIndexed();
}
/** One feather lying in the xy plane, its quill at the origin, its tip along +y; barbs fall away either side of the shaft. */
function feather(l: number, w: number) {
  return sheet(4, 7, (i, j) => { const t = j / 7, u = i / 2 - 1, hw = w * 0.5 * Math.min(1, 0.35 + t * 2.2) * Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.72) / 0.28) ** 2)); return V(u * hw, t * l, 0.035 * (1 - Math.abs(u)) + 0.03 * Math.sin(Math.PI * t)); }, (i, j) => [i / 4 * w, j / 7 * l], V(0, 0, 1));
}
function wing(s: 1 | -1) {
  const out: THREE.BufferGeometry[] = [], bone = new THREE.CatmullRomCurve3([V(0.05, -0.1, 0), V(0.34, 0.42, -0.1), V(0.62, 0.98, -0.2), V(0.98, 1.36, -0.32)]);
  const place = (g: THREE.BufferGeometry, p: V3, turnZ: number, z: number, tilt: number) => out.push(g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tilt, 0, turnZ, 'ZXY')).setPosition(p.x, p.y, p.z + z)));
  for (const back of [0, 1]) {   // both faces of the wing
    const zf = back ? -0.05 : 0.02, face = (g: THREE.BufferGeometry) => back ? g.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI)) : g;
    for (let i = 0; i < 15; i++) { const t = i / 14, p = bone.getPointAt(0.05 + t * 0.94); place(face(feather(0.62 + 0.62 * Math.sin(Math.PI * (0.12 + t * 0.62)), 0.17)), p, Math.PI + 0.28 + t * 0.86, zf - 0.012 * i * (back ? -0.2 : 0.35), 0.05); }
    for (let i = 0; i < 13; i++) { const t = i / 12, p = bone.getPointAt(0.05 + t * 0.92); place(face(feather(0.42 + 0.14 * Math.sin(Math.PI * t), 0.15)), p, Math.PI + 0.3 + t * 1.05, zf + (back ? -0.035 : 0.035), 0.09); }
    for (let i = 0; i < 12; i++) { const t = i / 11, p = bone.getPointAt(0.04 + t * 0.94); place(face(feather(0.23, 0.13)), p, Math.PI + 0.25 + t * 1.15, zf + (back ? -0.06 : 0.065), 0.12); }
  }
  out.push(skin(bone.getPoints(8), (t) => 0.085 * (1 - t * 0.55) + 0.012 * Math.sin(t * 40), 20, 10));
  const g = mergeGeometries(out)!.applyMatrix4(new THREE.Matrix4().makeRotationY(0.42).setPosition(0.1, 1.86, -0.2));
  return s > 0 ? g : mirrorX(g);
}
/** Its mirror image across x, the faces still turned outward. */
function mirrorX(g: THREE.BufferGeometry) {
  const m = g.clone().applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
  for (const k of ['position', 'normal', 'uv']) { const a = m.attributes[k] as THREE.BufferAttribute, n = a.itemSize, v = a.array as Float32Array; for (let i = 0; i < a.count; i += 3) for (let c = 0; c < n; c++) { const p = (i + 1) * n + c, q = (i + 2) * n + c, t = v[p]; v[p] = v[q]; v[q] = t; } }
  return m;
}
function head() {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], NI = 72, NJ = 54, b = (x: number, y: number, cx: number, cy: number, sx: number, sy: number) => Math.exp(-(((x - cx) / sx) ** 2) - ((y - cy) / sy) ** 2);
  for (let j = 0; j <= NJ; j++) for (let i = 0; i <= NI; i++) {
    const th = j / NJ * Math.PI, a = i / NI * Math.PI * 2, d = V(Math.sin(a) * Math.sin(th), Math.cos(th), Math.cos(a) * Math.sin(th)), f = Math.max(0, d.z), x = Math.abs(d.x), y = d.y;   // the face is +z
    let r = 1; if (d.z > 0) r += f * (0.21 * b(x, y, 0, -0.10, 0.10, 0.20) + 0.10 * b(x, y, 0, 0.12, 0.09, 0.2) + 0.055 * b(x, y, 0.25, 0.25, 0.22, 0.07) - 0.115 * b(x, y, 0.29, 0.08, 0.14, 0.085) + 0.045 * b(x, y, 0.29, 0.07, 0.10, 0.05) + 0.05 * b(x, y, 0.46, -0.14, 0.2, 0.17)
      + 0.075 * b(x, y, 0, -0.44, 0.15, 0.04) + 0.075 * b(x, y, 0, -0.55, 0.13, 0.045) - 0.055 * b(x, y, 0, -0.495, 0.21, 0.018) + 0.11 * b(x, y, 0, -0.78, 0.2, 0.12) - 0.05 * b(x, y, 0, -0.65, 0.2, 0.05));
    r *= 1 - 0.13 * THREE.MathUtils.smoothstep(-y, 0.25, 0.95) * (0.4 + x);
    const hair = THREE.MathUtils.smoothstep(-d.z + 0.62 + Math.max(0, y - 0.35) * 1.15, 0.0, 0.22); r += hair * (0.13 + 0.045 * Math.sin(a * 17 + Math.sin(y * 9) * 1.6) * Math.sin(y * 13 + a * 3));
    pos.push(d.x * r * 0.148, d.y * r * 0.196, d.z * r * 0.172); uv.push(a * 0.17, th * 0.19);
  }
  for (let j = 0; j < NJ; j++) for (let i = 0; i < NI; i++) { const p = j * (NI + 1) + i, q = p + NI + 1; idx.push(p, q, p + 1, p + 1, q, q + 1); }
  return shell(pos, uv, idx).applyMatrix4(new THREE.Matrix4().makeRotationX(0.16).setPosition(0.02, 2.63, 0.03));   // he looks down at whoever drinks
}
/** A closed hand round a grip, or open (`open`): palm, four fingers, thumb; the wrist at 0, reaching up +y. */
function hand(open: boolean) {
  const g = [skin([V(0, -0.03, 0), V(0, 0.05, 0), V(0, 0.11, 0)], (t) => 0.05 * Math.sqrt(Math.max(0.05, 1 - Math.max(0, t - 0.7) * 2.4)), 8, 12, 0.6)];
  for (let i = 0; i < 4; i++) { const x = -0.036 + i * 0.024, y = 0.1; g.push(skin(open ? [V(x, y - 0.02, 0), V(x * 1.15, y + 0.05, 0.012), V(x * 1.25, y + 0.1, 0.035)] : [V(x, y - 0.02, 0.005), V(x, y + 0.02, 0.045), V(x, y - 0.01, 0.078), V(x, y - 0.05, 0.062)], () => 0.0135, 8, 8)); }
  g.push(skin(open ? [V(-0.045, 0.03, 0.01), V(-0.085, 0.07, 0.03), V(-0.09, 0.11, 0.045)] : [V(-0.045, 0.03, 0.01), V(-0.04, 0.06, 0.06), V(0, 0.05, 0.085)], () => 0.016, 8, 8));
  return mergeGeometries(g)!;
}
export function archangel(): { stone: THREE.BufferGeometry; bronze: THREE.BufferGeometry } {
  const st: THREE.BufferGeometry[] = [];
  // the robe and the body in it
  const T = [[0, 0.60, 0.50], [0.12, 0.57, 0.47], [0.7, 0.45, 0.36], [1.2, 0.35, 0.265], [1.42, 0.30, 0.215], [1.5, 0.315, 0.225], [1.8, 0.365, 0.265], [2.04, 0.41, 0.235], [2.18, 0.33, 0.185], [2.28, 0.145, 0.13], [2.36, 0.082, 0.09], [2.5, 0.078, 0.09]];
  const NI = 160, NJ = 84, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= NJ; j++) for (let i = 0; i <= NI; i++) {
    const h = 2.5 * j / NJ, a = i / NI * Math.PI * 2, [, rx, rz] = mixT(T, h), low = Math.max(0, 1 - h / 1.42), wander = 0.7 * Math.sin(h * 1.7 + a * 2) + 0.35 * Math.sin(h * 4.1 + a * 3);
    const fold = (Math.abs(Math.sin(a * 6.5 + wander)) ** 0.7 - 0.6) * 0.115 * low ** 0.75 + (Math.sin(a * 19 + h * 2.4 + wander) * 0.014) * Math.min(1, low * 3), pull = h > 1.45 && h < 2.2 ? 0.014 * Math.sin((h - 1.45) * 17 + Math.sin(a * 2) * 2.6 + a) : 0, blouse = 0.035 * Math.exp(-(((h - 1.53) / 0.05) ** 2)) * (1 + 0.35 * Math.sin(a * 15)), hem = h < 0.1 ? 0.02 * Math.sin(a * 13) : 0;
    const knee = 0.05 * Math.exp(-(((h - 0.78) / 0.24) ** 2)) * Math.max(0, Math.cos(a - 0.4)) ** 6, r = 1 + (fold + pull + blouse + hem + knee) / 0.35; pos.push(Math.sin(a) * rx * r + 0.03 * Math.sin(h * 1.6), h, Math.cos(a) * rz * r); uv.push(a * 0.42, h);
  }
  for (let j = 0; j < NJ; j++) for (let i = 0; i < NI; i++) { const p = j * (NI + 1) + i, q = p + NI + 1; idx.push(p, p + 1, q, q, p + 1, q + 1); }
  st.push(shell(pos, uv, idx));
  st.push(skin(Array.from({ length: 13 }, (_, i) => { const a = i / 12 * Math.PI * 2; return V(Math.sin(a) * 0.315 + 0.024, 1.44 + 0.012 * Math.sin(a * 2), Math.cos(a) * 0.235); }), () => 0.034, 60, 8), bx(0.1, 0.1, 0.05, 0.024, 1.44, 0.262));   // the belt and its clasp
  // the mantle: from the right shoulder across the breast to the left hip and down the back
  st.push(sheet(16, 30, (i, j) => { const u = i / 16 - 0.5, t = j / 30, a = -0.5 + t * 1.75, h = 2.16 - t * 0.78 - u * 0.24, [, rx, rz] = mixT(T, Math.max(0.2, h)), k = 0.03 + 0.016 * Math.sin(u * 26 + t * 5); return V(Math.sin(a) * (rx + k) + 0.03, h, Math.cos(a) * (rz + k)); }, (i, j) => [i / 16 * 0.3, j / 30 * 0.9], V(0, 0, 1)));
  // feet under the hem
  for (const x of [-0.17, 0.2]) st.push(skin([V(x, 0.05, 0.3), V(x * 1.05, 0.055, 0.5), V(x * 1.1, 0.03, 0.62)], (t) => 0.062 * Math.sqrt(Math.max(0.12, 1 - t * t * 0.85)), 10, 12, 1.05));
  // the right arm lifts the sword, its sleeve falling back; the left opens to the spring
  const sleeve = (pts: V3[], r0: number, r1: number, ph: number) => skin(pts, (t, a) => (r0 + (r1 - r0) * t ** 1.4) * (1 + 0.10 * Math.sin(a * 5 + t * 5 + ph) * (0.35 + t)), 26, 28), S = V(-0.36, 2.04, 0);
  const eR = V(-0.7, 2.2, 0.16), wR = V(-0.66, 2.66, 0.3), eL = V(0.58, 1.62, 0.12), wL = V(0.62, 1.42, 0.5);
  st.push(sleeve([V(-0.2, 2.02, -0.01), S, V(-0.56, 2.1, 0.09), eR.clone().add(V(0.02, -0.02, 0))], 0.125, 0.13, 0), skin([eR.clone().add(V(0.12, -0.07, -0.05)), eR, wR.clone().lerp(eR, 0.4), wR], (t) => 0.072 - t * 0.032, 20, 14));
  st.push(sleeve([V(0.22, 2.02, -0.01), V(0.4, 1.96, 0), V(0.52, 1.78, 0.04), eL, eL.clone().lerp(wL, 0.62)], 0.125, 0.155, 2), skin([eL, eL.clone().lerp(wL, 0.5), wL], (t) => 0.062 - t * 0.024, 14, 14));
  const M = (p: V3, up: V3, roll: number) => new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), up.clone().normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), roll)), V(1.25, 1.25, 1.25));
  st.push(hand(false).applyMatrix4(M(wR, V(0.03, 1, 0.22), 1.2)), hand(true).applyMatrix4(M(wL, V(0.12, -0.12, 1), Math.PI)));
  st.push(head(), wing(1), wing(-1));
  // the sword: cast bronze, a real one's proportions, held upright in the fist
  const sw = [turn(0.016, 0.016, 0.2, 0, -0.1, 0, 8), new THREE.IcosahedronGeometry(0.034, 1).translate(0, -0.12, 0), bx(0.3, 0.032, 0.04, 0, 0.11, 0)];
  sw.push(sheet(2, 8, (i, j) => { const t = j / 8, w = 0.032 * (1 - t * 0.35) * (t > 0.93 ? (1 - t) / 0.07 : 1); return V((i - 1) * w, 0.12 + t * 1.12, i === 1 ? 0.009 : 0); }, (i, j) => [i * 0.03, j * 0.14], V(0, 0, 1)), sheet(2, 8, (i, j) => { const t = j / 8, w = 0.032 * (1 - t * 0.35) * (t > 0.93 ? (1 - t) / 0.07 : 1); return V((i - 1) * w, 0.12 + t * 1.12, i === 1 ? -0.009 : 0); }, (i, j) => [i * 0.03, j * 0.14], V(0, 0, -1)));
  const grip = wR.clone().add(V(0.02, 0.1, 0.09)), bronze = mergeGeometries(sw.map((g) => (g.index ? g.toNonIndexed() : g)))!.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.18, 0.5, -0.12)).setPosition(grip.x, grip.y, grip.z));
  return { stone: mergeGeometries(st.map((g) => (g.index ? g.toNonIndexed() : g)))!, bronze };
}
/** What he stands on, and the altar, basin, runnel and spring before him (z forward): cut blocks with open joints, the
 *  basin hollowed from one stone, the pool rimmed with river boulders. */
export function springStones() {
  const cut: THREE.BufferGeometry[] = [], moss: THREE.BufferGeometry[] = [];
  let y = -0.5;
  for (const [w, h, n] of [[2.7, 0.82, 4], [2.1, 0.46, 3], [1.62, 0.62, 2], [1.78, 0.2, 2]] as const) {
    const b = w / n; for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) if (i % (n - 1) === 0 || k % (n - 1) === 0 || h < 0.3 || n < 3) { const q = noise(i * 7 + k * 13 + w), t = 0.012; cut.push(bx(b - t, h - 0.006, b - t, (i + 0.5) * b - w / 2 + (q - 0.5) * 0.012, y + h / 2, (k + 0.5) * b - w / 2 + (noise(q * 90) - 0.5) * 0.012)); }
    if (n > 2) cut.push(bx(w - 0.3, h - 0.02, w - 0.3, 0, y + h / 2 - 0.004, 0));
    y += h;
  }
  // the altar: a slab on two uprights and a panel, the basin on it
  cut.push(bx(0.3, 1.15, 0.62, -0.42, 0.13, 2.3), bx(0.3, 1.15, 0.62, 0.42, 0.13, 2.3), bx(0.56, 1.1, 0.46, 0, 0.12, 2.26), bx(1.36, 0.16, 0.86, 0, 0.785, 2.3));
  cut.push(new THREE.LatheGeometry([[0.28, 0.865], [0.36, 0.9], [0.45, 0.99], [0.47, 1.07], [0.45, 1.09], [0.39, 1.085], [0.36, 1.0], [0.2, 0.945], [0, 0.94]].map(([r, h]) => new THREE.Vector2(r, h)), 36).translate(0, 0, 2.3).toNonIndexed());
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) cut.push(bx(0.13, 0.4, 0.42, s * 0.19, -0.075, 2.92 + i * 0.44, 0, (noise(i + s) - 0.5) * 0.06));
  cut.push(bx(0.27, 0.3, 0.92, 0, -0.13, 3.13));
  for (let i = 0; i < 19; i++) { const a = i / 19 * Math.PI * 2 + (noise(i) - 0.5) * 0.16, big = 0.2 + noise(i * 3.3) * 0.19; if (Math.abs(a - Math.PI) < 0.16) continue; const rr = 1.68 + big * 0.75, g = pebble(big, i * 1.7, 0.74).translate(Math.sin(a) * rr, 0.03 + big * 0.12, 3.9 + Math.cos(a) * rr); (i % 3 === 0 ? moss : cut).push(g); }
  for (let i = 0; i < 46; i++) { const a = noise(i * 1.3) * Math.PI * 2, r = 1.42 + noise(i * 2.9) * 1.0, b = 0.05 + noise(i * 5.7) * 0.07; moss.push(pebble(b, i, 0.65).translate(Math.sin(a) * r, 0.02, 3.9 + Math.cos(a) * r)); }
  // flags from the trail to the water's edge, let into the turf
  for (let i = 0; i < 6; i++) { const w = 0.62 + noise(i * 4.1) * 0.3; cut.push(turn(w * 0.5, w * 0.54, 0.3, (noise(i * 2.2) - 0.5) * 0.34, -0.255, 6.5 + i * 0.86, 7)); }
  return { cut: mergeGeometries(cut.map((g) => (g.index ? g.toNonIndexed() : g)))!, moss: mergeGeometries(moss)! };
}
/** `grime` for the weathering rules: 1 at the ground … 0 a metre and a half up. */
export function foot(g: THREE.BufferGeometry, y0 = 0, reach = 1.4) {
  const p = g.attributes.position, a = new Float32Array(p.count); for (let i = 0; i < p.count; i++) a[i] = THREE.MathUtils.clamp(1 - (p.getY(i) - y0) / reach, 0, 1) ** 1.5;
  g.setAttribute('grime', new THREE.BufferAttribute(a, 1)); return g;
}
