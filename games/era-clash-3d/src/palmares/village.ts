// The village: rammed-earth and pole houses under deep palm thatch, a swept red yard with its great tree and council roof,
// the smith's shelter, cooking fires, the palisade and its one gate, and the ridge watch with the drum. Every house can be
// walked into. Surfaces are world-scaled scans; the thatch is laid in courses with real straw hanging off each edge.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, positionWorld, vec3, mix, smoothstep, sin, float, fract, floor, uv, abs, uniform, time, positionLocal, select } from 'three/tsl';
import { triplanarMaterial } from '../core/materials';
import { collide } from '../core/collision';
import { windAt } from '../core/wind';
import { FireFx } from '../camps';
import { buildSmoke } from './smoke';
import { rng } from './flora';
import { sunU } from './light';
import { GATE, VILLAGE, WATCH, fbm, noise2, type Land } from './land';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
type Mat = 'earth' | 'wood' | 'thatch' | 'rope' | 'clay' | 'stone' | 'cloth' | 'hide' | 'iron' | 'char';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Collects geometry per material in a building's own frame, then bakes one mesh per material (and one unseen collider). */
class Kit {
  parts = new Map<Mat, THREE.BufferGeometry[]>(); solid: THREE.BufferGeometry[] = [];
  base = new THREE.Matrix4();
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler();
  at(x: number, y: number, z: number, yaw = 0) { this.base.compose(V(x, y, z), this.q.setFromEuler(this.e.set(0, yaw, 0)), V(1, 1, 1)); return this; }
  geo(mat: Mat, g: THREE.BufferGeometry, p = V(), r: [number, number, number] = [0, 0, 0], tint = 1) {
    let q = g.index ? g.toNonIndexed() : g.clone();
    if (!q.attributes.uv) q.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(q.attributes.position.count * 2), 2));
    const t = new Float32Array(q.attributes.position.count); t.fill(tint); if (!q.attributes.tint) q.setAttribute('tint', new THREE.BufferAttribute(t, 1));
    for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv', 'tint'].includes(k)) q.deleteAttribute(k);
    this.m.compose(p, this.q.setFromEuler(this.e.set(...r)), V(1, 1, 1)); q = q.applyMatrix4(this.m).applyMatrix4(this.base);
    (this.parts.get(mat) ?? this.parts.set(mat, []).get(mat)!).push(q); return this;
  }
  /** A pole from a to b: slightly crooked and tapered, as cut. */
  pole(a: THREE.Vector3, b: THREE.Vector3, r = 0.07, mat: Mat = 'wood', sides = 7, tint = 1) {
    const d = b.clone().sub(a), L = d.length(), g = new THREE.CylinderGeometry(r * 0.86, r, L, sides, 3), p = g.attributes.position, s = a.x * 3.1 + b.z * 5.3 + L;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i) / L; p.setX(i, p.getX(i) + Math.sin(y * 4 + s) * r * 0.28); p.setZ(i, p.getZ(i) + Math.cos(y * 5 + s) * r * 0.28); }
    g.computeVertexNormals();
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
    return this.geo(mat, g, a.clone().add(b).multiplyScalar(0.5), [e.x, e.y, e.z], tint);
  }
  wall(w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0) {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(); this.m.compose(V(x, y, z), this.q.setFromEuler(this.e.set(0, yaw, 0)), V(1, 1, 1));
    for (const k of ['uv', 'normal']) g.deleteAttribute(k); this.solid.push(g.applyMatrix4(this.m).applyMatrix4(this.base)); return this;
  }
  /** An unseen pitched slab (a roof slope), so the camera stops at it. */
  slab(w: number, h: number, d: number, at: THREE.Vector3, pitch: number) { const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(); this.m.compose(at, this.q.setFromEuler(this.e.set(pitch, 0, 0)), V(1, 1, 1)); for (const k of ['uv', 'normal']) g.deleteAttribute(k); this.solid.push(g.applyMatrix4(this.m).applyMatrix4(this.base)); }
  build(name: string, mats: Record<Mat, THREE.Material>) {
    const group = new THREE.Group(); group.name = name;
    for (const [k, l] of this.parts) { const m = new THREE.Mesh(mergeGeometries(l, false)!, mats[k]); m.castShadow = m.receiveShadow = true; m.name = `${name}-${k}`; group.add(m); }
    if (this.solid.length) { const m = new THREE.Mesh(mergeGeometries(this.solid, false)!, new THREE.MeshBasicNodeMaterial()); m.visible = false; m.name = `${name}-solid`; group.add(collide(m)); }
    return group;
  }
}

/** Shared surfaces. `burn` chars the thatch and walls once the raid has been through. */
export const burnU = uniform(0);
function surfaces(): Record<Mat, THREE.Material> {
  const tint: N = attribute('tint', 'float'), own = (m: THREE.MeshStandardNodeMaterial) => { const c = m.clone() as THREE.MeshStandardNodeMaterial; c.colorNode = m.colorNode; c.normalNode = m.normalNode; c.roughnessNode = m.roughnessNode; c.aoNode = m.aoNode; return c; };
  const tri = (id: string, o: object) => own(triplanarMaterial(id, o));
  const charred = (c: N, k = 1) => mix(c, vec3(0.018, 0.015, 0.013), burnU.mul(k).mul(smoothstep(0.35, 0.75, sin(positionWorld.x.mul(0.9)).mul(sin(positionWorld.z.mul(1.1))).mul(0.5).add(0.62))));
  // rammed earth: the yard's own red, sun-bleached above, splashed darker at the foot, hand-smoothed in shallow bands; uv.y is
  // height on the wall and tint > 1.5 carries the family's painted band
  const earth = tri('clay_plaster', { metresPerTile: 2.4, bump: 2.4 }) ; {
    const base: N = earth.colorNode as N, h: N = uv().y, painted: N = floor(tint), lum: N = base.dot(vec3(0.3, 0.6, 0.1));
    const soil: N = mix(vec3(0.62, 0.31, 0.16), vec3(0.86, 0.6, 0.38), smoothstep(0.1, 1.7, h).mul(0.72).add(lum.mul(0.3)).clamp(0, 1)).mul(lum.mul(1.15).add(0.36)).mul(fract(tint).mul(0.5).add(0.75));
    const x: N = uv().x, tooth: N = abs(fract(x.mul(1.9)).sub(0.5)).mul(2), band: N = smoothstep(0.02, 0.0, abs(h.sub(1.02)).sub(0.17));
    const tri1: N = smoothstep(0.03, 0.0, h.sub(0.87).div(0.32).sub(tooth)), line: N = smoothstep(0.012, 0.0, abs(abs(h.sub(1.02)).sub(0.205)).sub(0.022));
    const lime = vec3(0.86, 0.79, 0.66), dark = vec3(0.16, 0.07, 0.045), indigo = vec3(0.1, 0.16, 0.3);
    const wear: N = smoothstep(0.0, 0.5, lum.mul(2.2).add(sin(positionWorld.x.mul(7.1).add(positionWorld.y.mul(5))).mul(0.12)).add(0.1)).mul(0.9);
    const pc: N = mix(lime, select(painted.greaterThan(2.5), indigo, dark), tri1);
    earth.colorNode = charred(mix(mix(soil, lime.mul(0.92), line.mul(wear).mul(select(painted.greaterThan(1.5), 1, 0))), pc, band.mul(wear).mul(select(painted.greaterThan(1.5), 1, 0))), 0.75); earth.roughnessNode = float(0.95); earth.aoNode = null;
  }
  const wood = tri('pine_bark', { metresPerTile: 1.1, tint: 0xd0bda4, bump: 1.6 }); wood.colorNode = charred((wood.colorNode as N).mul(tint).mul(vec3(1.05, 0.98, 0.88)), 0.8);
  // straw: long fibres down the slope (uv.x across in metres, uv.y down), bleached silver-gold on top, brown in the thickness
  const thatch = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.9, metalness: 0 }); {
    const u: N = uv(), h = (q: N): N => fract(sin(floor(q).mul(127.1)).mul(43758.5));
    const a: N = h(u.x.mul(62).add(sin(u.y.mul(5)).mul(0.7))), b: N = h(u.x.mul(23).add(floor(u.y.mul(3)).mul(17))), big: N = sin(positionWorld.x.mul(1.3)).mul(sin(positionWorld.z.mul(1.7).add(positionWorld.y))).mul(0.5).add(0.5);
    const straw: N = mix(mix(vec3(0.3, 0.21, 0.115), vec3(0.67, 0.52, 0.31), a.mul(0.6).add(b.mul(0.4))), vec3(0.55, 0.49, 0.39), big.mul(0.5));
    thatch.colorNode = charred(straw.mul(tint)); thatch.emissiveNode = charred(straw.mul(tint)).mul(sunU.col).mul(sunU.amt).mul(0.05);
  }
  const rope = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 }); rope.colorNode = mix(vec3(0.3, 0.22, 0.13), vec3(0.56, 0.44, 0.27), smoothstep(-0.4, 0.6, sin(positionWorld.y.mul(130).add(positionWorld.x.mul(60)).add(positionWorld.z.mul(60)))));
  const clay = tri('clay_plaster', { metresPerTile: 0.9, bump: 0.8 }); clay.colorNode = (clay.colorNode as N).dot(vec3(0.3, 0.6, 0.1)).mul(1.1).add(0.35).mul(vec3(0.5, 0.21, 0.11)).mul(tint); clay.roughnessNode = float(0.72);
  const stone = tri('mossy_rock', { metresPerTile: 1.1, tint: 0xb8ab98 });
  const cloth = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.92 }); { const u: N = uv(), k: N = floor(tint), stripe: N = smoothstep(0.42, 0.46, abs(fract(u.y.mul(5)).sub(0.5)).mul(2)), c: N = select(k.lessThan(1.5), vec3(0.76, 0.68, 0.52), select(k.lessThan(2.5), vec3(0.13, 0.2, 0.36), vec3(0.58, 0.15, 0.08))); cloth.colorNode = mix(vec3(0.83, 0.76, 0.6), c, stripe).mul(sin(u.x.mul(420)).mul(sin(u.y.mul(420))).mul(0.06).add(0.94));
    const k2: N = smoothstep(0, 1, float(1).sub(u.y)); cloth.positionNode = positionLocal.add(vec3(sin(time.mul(1.8).add(positionLocal.x.mul(3)).add(positionLocal.y.mul(2))), 0, sin(time.mul(2.2).add(positionLocal.x.mul(2.4)))).mul(windAt(positionWorld.xz)).mul(k2).mul(0.16)); }
  const hide = new THREE.MeshStandardNodeMaterial({ roughness: 0.7 }); hide.colorNode = mix(vec3(0.78, 0.66, 0.48), vec3(0.55, 0.38, 0.24), smoothstep(0.2, 0.5, uv().sub(0.5).length()));
  const iron = new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0.75, color: 0x4a4744 });
  const char = new THREE.MeshStandardNodeMaterial({ roughness: 1, color: 0x15110e });
  return { earth, wood, thatch, rope, clay, stone, cloth, hide, iron, char };
}

// ── thatch ───────────────────────────────────────────────────────────────────────────────────────────
/** One roof slope: courses laid from the eave up, each a thick mat with a ragged hem of hanging straw. The slope runs from the
 *  ridge line (y = top) down and out along +z·dir to the eave; `L` long in x. `trim` narrows it toward the ridge (hips). */
function slope(k: Kit, L: number, run: number, top: number, drop: number, dir: 1 | -1, R: () => number, courses = 5, trim = 0) {
  const len = Math.hypot(run, drop), dn = V(0, -drop / len, (dir * run) / len), up = V(0, run / len, (dir * drop) / len), pos: number[] = [], uvs: number[] = [], tint: number[] = [];
  const pt = (x: number, s: number, h: number) => V(x, top, 0).addScaledVector(dn, s).addScaledVector(up, h);
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, ua: number[], ub: number[], uc: number[], t: number, t2 = t) => { pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z); uvs.push(...ua, ...ub, ...uc); tint.push(t, t, t2); };
  const half = (s: number) => L / 2 - trim * (1 - s / len);
  for (let c = 0; c < courses; c++) {
    const s0 = Math.max(0, (c / courses) * len - 0.16), s1 = ((c + 1) / courses) * len + 0.14, n = Math.round(L * 5), shade = 0.88 + R() * 0.24, off = R() * 20;
    const thick = (x: number, s: number) => 0.045 + ((s - s0) / (s1 - s0)) * 0.12 + noise2(x * 1.9 + c * 7, s * 2.3) * 0.026;
    const hem = Array.from({ length: n + 1 }, (_, i) => s1 + (noise2(i * 0.9, c * 3.1) * 0.05 + (R() - 0.5) * 0.05));
    for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) {
      const q = (a: number, b: number) => { const f = b / 3, sEnd = hem[a], s = s0 + (sEnd - s0) * f, x = (a / n) * 2 * half(s) - half(s); return { p: pt(x, s, thick(x, s)), u: [x + off, s * 1.0] }; };
      const a = q(i, j), b = q(i + 1, j), d = q(i, j + 1), e = q(i + 1, j + 1); if (dir > 0) { tri(a.p, d.p, b.p, a.u, d.u, b.u, shade); tri(b.p, d.p, e.p, b.u, d.u, e.u, shade); } else { tri(a.p, b.p, d.p, a.u, b.u, d.u, shade); tri(b.p, e.p, d.p, b.u, e.u, d.u, shade); }
      if (j === 2) { const lo = (z: typeof d) => ({ p: z.p.clone().addScaledVector(up, -0.13), u: [z.u[0], z.u[1] + 0.13] }), dl = lo(d), el = lo(e); tri(d.p, dl.p, e.p, d.u, dl.u, e.u, shade * 0.5); tri(e.p, dl.p, el.p, e.u, dl.u, el.u, shade * 0.42); }
    }
    // the hem: loose straw, more and longer at the eave
    const last = c === courses - 1, m = Math.round(L * (last ? 74 : 34));
    for (let i = 0; i < m; i++) {
      const s = s1 - 0.05, x = (R() * 2 - 1) * half(s), h = thick(x, s) - R() * 0.12, l = (last ? 0.2 : 0.11) + R() * (last ? 0.26 : 0.12), w = 0.006 + R() * 0.008, p = pt(x, s, h), t = p.clone().addScaledVector(dn, l * (0.75 - R() * 0.2)).add(V((R() - 0.5) * 0.1, -l * 0.5, 0)), g = shade * (0.68 + R() * 0.7), u = R() * 9;
      tri(p.clone().add(V(-w, 0, 0)), p.clone().add(V(w, 0, 0)), t, [u, 0], [u + 0.01, 0], [u, 1], g, g * 1.12);
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setAttribute('tint', new THREE.Float32BufferAttribute(tint, 1)); g.computeVertexNormals();
  return g;
}
/** A whole gabled roof: both slopes, the bound ridge roll, crossed ridge sticks, rafters showing under the eaves. */
function roof(k: Kit, L: number, D: number, wallH: number, rise: number, over: number, R: () => number) {
  const run = D / 2 + over, slopeK = rise / (D / 2), drop = run * slopeK, top = wallH + rise + 0.1, len = L + over * 1.5;
  for (const d of [1, -1] as const) k.geo('thatch', slope(k, len, run, top, drop, d, R, Math.max(4, Math.round(run * 1.9))));
  for (const d of [1, -1]) k.slab(len, 0.16, Math.hypot(run, drop), V(0, top - drop / 2 + 0.04, (d * run) / 2), d * Math.atan2(drop, run));
  const ridge = new THREE.CylinderGeometry(0.17, 0.17, len + 0.1, 9, 14); { const p = ridge.attributes.position; for (let i = 0; i < p.count; i++) { const n = 1 + noise2(p.getY(i) * 3, p.getX(i) * 9) * 0.22; p.setX(i, p.getX(i) * n); p.setZ(i, p.getZ(i) * n * 1.25); } ridge.computeVertexNormals(); const u = ridge.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getY(i) * len, u.getX(i) * 1.1); }
  k.geo('thatch', ridge, V(0, top + 0.07, 0), [0, 0, Math.PI / 2], 0.9);
  for (let x = -len / 2 + 0.4; x < len / 2; x += 0.95) for (const s of [1, -1]) k.pole(V(x + 0.05 * s, top + 0.36, -0.2 * s), V(x - 0.05 * s, top - 0.42, 0.62 * s), 0.024, 'wood', 5, 0.8);
  for (let x = -len / 2 + 0.35; x <= len / 2 - 0.3; x += 0.8) for (const s of [1, -1]) k.pole(V(x, top - 0.12, 0), V(x, top - drop - 0.05, s * (run - 0.06)), 0.036, 'wood', 5, 0.75);
}

// ── houses ───────────────────────────────────────────────────────────────────────────────────────────
interface House { x: number; z: number; yaw: number; w: number; d: number; paint: number; name?: string }
/** `yaw`: the way its door faces. */
const HOUSES: House[] = [
  { x: 27, z: 449, yaw: Math.PI + 0.75, w: 6.6, d: 4.6, paint: 3, name: 'home' },
  { x: 15, z: 420, yaw: -0.45, w: 6.2, d: 4.3, paint: 2 }, { x: -14, z: 421, yaw: 0.45, w: 5.6, d: 4.2, paint: 1 },
  { x: 26, z: 433, yaw: -1.15, w: 5.8, d: 4.2, paint: 1 }, { x: -27, z: 430, yaw: 1.15, w: 6.4, d: 4.4, paint: 2 },
  { x: -28, z: 446, yaw: 1.6, w: 5.6, d: 4.1, paint: 1 }, { x: 16, z: 466, yaw: Math.PI + 0.3, w: 6.0, d: 4.3, paint: 2 },
  { x: 34, z: 466, yaw: Math.PI + 0.9, w: 5.4, d: 4.0, paint: 1 }, { x: -24, z: 464, yaw: Math.PI - 0.7, w: 6.2, d: 4.4, paint: 2 },
  { x: -41, z: 458, yaw: 1.9, w: 5.2, d: 3.9, paint: 1 }, { x: 42, z: 447, yaw: -1.6, w: 5.4, d: 4.0, paint: 2 },
  { x: 33, z: 417, yaw: -0.8, w: 5.2, d: 3.9, paint: 1 }, { x: -33, z: 416, yaw: 0.9, w: 5.4, d: 4.0, paint: 1 },
  { x: -39, z: 474, yaw: Math.PI - 1.1, w: 5.4, d: 4.0, paint: 2 }, { x: 27, z: 479, yaw: Math.PI + 0.3, w: 5.4, d: 4.0, paint: 1 },
];
function house(k: Kit, h: House, seed: number) {
  const R = rng(seed + 40), W = h.w, D = h.d, H = 2.42, T = 0.2, doorW = 1.15, doorH = 1.86, paint = h.paint + 0.35 + R() * 0.3, rise = D * 0.52;
  const panel = (w: number, hh: number, x: number, y: number, z: number, yaw: number, p = paint) => { // an earth panel whose uv is metres along it and height above the floor
    const g = new THREE.BoxGeometry(w, hh, T, Math.max(1, Math.round(w * 2.5)), Math.max(1, Math.round(hh * 2.5)), 1), q = g.attributes.position, u = g.attributes.uv;
    for (let i = 0; i < q.count; i++) { const lx = q.getX(i), ly = q.getY(i); u.setXY(i, lx + x * 0.7 + z, ly + y); if (Math.abs(lx) < w / 2 - 0.01) q.setZ(i, q.getZ(i) + noise2(lx * 1.7 + seed, (ly + y) * 1.9) * 0.035); }
    g.computeVertexNormals(); k.geo('earth', g, V(x, y, z), [0, yaw, 0], p); if (y < 2) k.wall(w, hh, T, x, y, z, yaw);
  };
  const zf = D / 2 - T / 2, side = (W - doorW) / 2;
  panel(side, H, -(doorW + side) / 2, H / 2, zf, 0); panel(side, H, (doorW + side) / 2, H / 2, zf, 0); panel(doorW, H - doorH, 0, (H + doorH) / 2, zf, 0);
  panel(W, H, 0, H / 2, -zf, 0);
  for (const s of [-1, 1]) { // the ends: a small high window in one
    if (s > 0) { panel(D, 1.2, s * (W / 2 - T / 2), 0.6, 0, Math.PI / 2); panel(D / 2 - 0.35, 0.55, s * (W / 2 - T / 2), 1.475, D / 4 + 0.175, Math.PI / 2, 1.4); panel(D / 2 - 0.35, 0.55, s * (W / 2 - T / 2), 1.475, -D / 4 - 0.175, Math.PI / 2, 1.4); panel(D, 0.67, s * (W / 2 - T / 2), 2.085, 0, Math.PI / 2, 1.4); for (let i = 0; i < 4; i++) k.pole(V(W / 2 - 0.1, 1.15, -0.26 + i * 0.17), V(W / 2 - 0.1, 1.8, -0.26 + i * 0.17), 0.022, 'wood', 5); }
    else panel(D, H, s * (W / 2 - T / 2), H / 2, 0, Math.PI / 2);
    for (let z = -D / 2 + 0.14; z < D / 2; z += 0.15) { const y = H + rise * (1 - Math.abs(z) / (D / 2)); if (y > H + 0.12) k.pole(V(s * (W / 2 - 0.12), H - 0.05, z), V(s * (W / 2 - 0.12), y, z), 0.05 + R() * 0.012, 'wood', 5, 0.8 + R() * 0.35); }
  }
  // the frame: corner posts, wall plates, door posts and their lintel
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.pole(V(x * W / 2, -0.3, z * D / 2), V(x * W / 2, H + 0.16, z * D / 2), 0.1);
  for (const z of [-1, 1]) k.pole(V(-W / 2 - 0.35, H + 0.05, z * D / 2), V(W / 2 + 0.35, H + 0.05, z * D / 2), 0.075);
  for (const x of [-1, 1]) { k.pole(V(x * (doorW / 2 + 0.03), -0.2, zf + 0.06), V(x * (doorW / 2 + 0.03), H, zf + 0.06), 0.075); }
  k.pole(V(-doorW / 2 - 0.25, doorH + 0.03, zf + 0.1), V(doorW / 2 + 0.25, doorH + 0.03, zf + 0.1), 0.065);
  // the door, of split palm, standing open against the inner wall
  for (let i = 0; i < 8; i++) k.pole(V(doorW / 2 + 0.05 + i * 0.125, 0.06, zf - 0.22), V(doorW / 2 + 0.05 + i * 0.125, doorH - 0.08, zf - 0.22), 0.058, 'wood', 5, 0.75 + R() * 0.3);
  k.pole(V(doorW / 2, 0.45, zf - 0.29), V(doorW / 2 + 1, 0.45, zf - 0.29), 0.03); k.pole(V(doorW / 2, 1.4, zf - 0.29), V(doorW / 2 + 1, 1.4, zf - 0.29), 0.03);
  k.geo('earth', new THREE.BoxGeometry(W + 0.5, 0.5, D + 0.5), V(0, -0.2, 0), [0, 0, 0], 1.1); k.wall(W + 0.5, 0.5, D + 0.5, 0, -0.2, 0);
  k.geo('stone', new THREE.BoxGeometry(1.5, 0.14, 0.6), V(0, -0.03, D / 2 + 0.42)); k.wall(1.5, 0.14, 0.6, 0, -0.03, D / 2 + 0.42);
  roof(k, W, D, H, rise, 0.55, R);
  // inside: bed platform with a woven mat, hammock, hearth, jars on a shelf
  const bx = -W / 2 + 1.0; for (const z of [-1, 1]) for (const x of [-0.7, 0.7]) k.pole(V(bx + x, 0, -0.5 + z * 0.85), V(bx + x, 0.5, -0.5 + z * 0.85), 0.045); for (let i = 0; i < 13; i++) k.pole(V(bx - 0.78, 0.5, -1.38 + i * 0.146), V(bx + 0.78, 0.5, -1.38 + i * 0.146), 0.034, 'wood', 5);
  k.geo('cloth', new THREE.BoxGeometry(1.42, 0.04, 1.7), V(bx, 0.56, -0.5), [0, 0, 0], h.paint + 0.01); k.wall(1.6, 0.6, 1.9, bx, 0.3, -0.5);
  { const g = new THREE.PlaneGeometry(2.3, 0.9, 12, 5), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i) / 1.15, y = p.getY(i); p.setXYZ(i, x * 1.15, 0.72 + x * x * 0.72 + Math.abs(y) * 0.5, y * (1 - x * x * 0.8)); } g.computeVertexNormals(); const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getY(i), 1); k.geo('cloth', g, V(W * 0.18, 0, -D * 0.27), [0, 0.12, 0], 3.01); }
  hearth(k, W * 0.2, 0.05, D * 0.12, 0.32, R);
  for (let i = 0; i < 4; i++) pot(k, W / 2 - 0.45, 0.05, -D / 2 + 0.55 + i * 0.42, 0.13 + R() * 0.08, R);
}
function pot(k: Kit, x: number, y: number, z: number, r: number, R: () => number) {
  const n = 9, H = r * (1.7 + R() * 0.7), neck = 0.5 + R() * 0.2, pts = Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return new THREE.Vector2(t < 0.8 ? r * Math.sin((t / 0.8) * 1.9 + 0.55) ** 0.8 * 1 : r * (neck + (t - 0.8) * 1.6), t * H); }); pts.unshift(new THREE.Vector2(0.001, 0));
  k.geo('clay', new THREE.LatheGeometry(pts, 14), V(x, y, z), [0, R() * 6, 0], 0.72 + R() * 0.5);
}
function hearth(k: Kit, x: number, y: number, z: number, r: number, R: () => number) {
  for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283, g = new THREE.IcosahedronGeometry(0.1 + R() * 0.045, 1); g.scale(1.1, 0.75, 1); k.geo('stone', g, V(x + Math.cos(a) * r, y + 0.05, z + Math.sin(a) * r), [R(), R() * 6, R()]); }
  k.geo('char', new THREE.CylinderGeometry(r * 0.85, r * 0.95, 0.05, 12), V(x, y + 0.01, z)); for (let i = 0; i < 5; i++) { const a = i * 1.26 + 0.3; k.pole(V(x + Math.cos(a) * r * 1.35, y + 0.06, z + Math.sin(a) * r * 1.35), V(x + Math.cos(a) * 0.05, y + 0.12, z + Math.sin(a) * 0.05), 0.032, 'wood', 5, 0.6); }
}
function basket(k: Kit, x: number, y: number, z: number, r: number, R: () => number) { const g = new THREE.LatheGeometry([new THREE.Vector2(0.001, 0), new THREE.Vector2(r * 0.72, 0), new THREE.Vector2(r * 0.95, r * 0.5), new THREE.Vector2(r, r), new THREE.Vector2(r * 1.05, r * 1.02), new THREE.Vector2(r * 0.9, r * 0.95), new THREE.Vector2(r * 0.7, r * 0.3)], 16), u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 0.5, u.getY(i) * 6); k.geo('thatch', g, V(x, y, z), [0, R() * 6, 0], 0.95 + R() * 0.3); }

export interface Village { group: THREE.Group; blazes: THREE.Vector3[]; update(dt: number, cam: THREE.PerspectiveCamera): void; setRaid(on: boolean): THREE.Mesh | null; fires: { at: THREE.Vector3; size: number }[]; clear: { x: number; z: number; r: number }[]; tree: { x: number; z: number } }
export function buildVillage(land: Land): Village {
  const group = new THREE.Group(); group.name = 'palmares-village';
  const mats = surfaces(), R = rng(77), H = land.heightAt, fires: { at: THREE.Vector3; size: number }[] = [], clear: { x: number; z: number; r: number }[] = [], smokes: THREE.Vector3[] = [];
  const town = new Kit();
  HOUSES.forEach((h, i) => { const k = town.at(h.x, H(h.x, h.z) + 0.08, h.z, h.yaw); house(k, h, i); clear.push({ x: h.x, z: h.z, r: 4.6 }); if (i % 2 === 0) smokes.push(V(h.x, H(h.x, h.z) + 4.8, h.z)); });

  const yard = town.at(0, 0, 0), g0 = (x: number, z: number) => H(x, z);
  // ── the council roof: open on every side, a ring of carved stools beneath ──
  { const cx = -13, cz = 441, k = town.at(cx, g0(cx, cz) + 0.04, cz, 0.25), L = 9, D = 6, hh = 2.5; for (const x of [-1, -0.33, 0.33, 1]) for (const z of [-1, 1]) { k.pole(V(x * L / 2, -0.3, z * D / 2), V(x * L / 2, hh, z * D / 2), 0.13); k.wall(0.26, 2.4, 0.26, x * L / 2, 1.2, z * D / 2); } for (const z of [-1, 1]) k.pole(V(-L / 2 - 0.4, hh, z * D / 2), V(L / 2 + 0.4, hh, z * D / 2), 0.09); for (const x of [-1, 0, 1]) { k.pole(V(x * L / 2, hh, -D / 2), V(x * L / 2, hh, D / 2), 0.075); k.pole(V(x * L / 2, hh, 0), V(x * L / 2, hh + D * 0.5, 0), 0.075); } roof(k, L, D, hh, D * 0.5, 0.8, rng(5)); hearth(k, 0, 0, 0, 0.55, R);
    for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.28, g = new THREE.CylinderGeometry(0.21, 0.15, 0.4, 10, 4), p = g.attributes.position; for (let v = 0; v < p.count; v++) { const n = 1 - 0.35 * (1 - (p.getY(v) / 0.2) ** 2); p.setX(v, p.getX(v) * n); p.setZ(v, p.getZ(v) * n); } g.computeVertexNormals(); k.geo('wood', g, V(Math.cos(a) * 1.9, 0.2, Math.sin(a) * 1.75), [0, a, 0], 1.15); } clear.push({ x: cx, z: cz, r: 6 }); fires.push({ at: V(cx, g0(cx, cz) + 0.12, cz), size: 0.5 }); }
  // ── the smith's shelter: Palmares made its own iron ──
  { const k = town, x0 = -45, z0 = 437; k.at(x0, g0(x0, z0) + 0.04, z0, 1.5); for (const x of [-1, 1]) for (const z of [-1, 1]) { k.pole(V(x * 1.9, -0.3, z * 1.5), V(x * 1.9, 2.3, z * 1.5), 0.1); k.wall(0.2, 2.2, 0.2, x * 1.9, 1.1, z * 1.5); } for (const z of [-1, 1]) k.pole(V(-2.2, 2.3, z * 1.5), V(2.2, 2.3, z * 1.5), 0.07); roof(k, 3.8, 3, 2.3, 1.5, 0.6, rng(6)); k.geo('clay', new THREE.CylinderGeometry(0.4, 0.62, 0.95, 12, 3), V(-0.9, 0.47, -0.5), [0, 0, 0], 0.8); k.wall(1, 1, 1, -0.9, 0.5, -0.5); k.geo('char', new THREE.CylinderGeometry(0.33, 0.33, 0.03, 12), V(-0.9, 0.95, -0.5)); k.geo('stone', new THREE.BoxGeometry(0.62, 0.6, 0.46), V(0.7, 0.3, 0.2)); k.geo('iron', new THREE.BoxGeometry(0.5, 0.13, 0.22), V(0.7, 0.66, 0.2)); k.wall(0.7, 0.8, 0.5, 0.7, 0.4, 0.2); for (let i = 0; i < 6; i++) k.pole(V(1.7, 0.02, -1.2 + i * 0.16), V(1.86, 1.95, -1.15 + i * 0.13), 0.02, 'wood', 5, 1.1); for (let i = 0; i < 6; i++) k.geo('iron', new THREE.ConeGeometry(0.04, 0.27, 4), V(1.875, 2.07, -1.15 + i * 0.13), [0, 0, -0.08]); clear.push({ x: x0, z: z0, r: 3.6 }); fires.push({ at: V(x0 - 0.5, g0(x0, z0) + 0.95, z0 + 0.95), size: 0.3 }); }
  town.at(0, 0, 0);
  // ── fires, jars, mortars, racks, washing and firewood about the yard ──
  for (const [x, z] of [[11, 434], [-17, 455], [17, 456], [5, 471]] as const) { const y = g0(x, z); hearth(yard, x, y, z, 0.45, R); fires.push({ at: V(x, y + 0.1, z), size: 0.42 }); clear.push({ x, z, r: 1.6 }); for (const s of [-1, 1]) yard.pole(V(x + s * 0.75, y - 0.1, z), V(x + s * 0.66, y + 1.1, z), 0.035); yard.pole(V(x - 0.85, y + 1.06, z), V(x + 0.85, y + 1.06, z), 0.028); pot(yard, x, y + 0.42, z, 0.2, R); for (const s of [-1, 1]) yard.pole(V(x + s * 0.17, y + 0.78, z), V(x, y + 1.06, z), 0.006, 'rope', 4); const a0 = R() * 6; yard.pole(V(x + Math.cos(a0) * 1.7, y + 0.17, z + Math.sin(a0) * 1.7), V(x + Math.cos(a0 + 0.9) * 1.7, y + 0.17, z + Math.sin(a0 + 0.9) * 1.7), 0.17, 'wood', 9); }
  HOUSES.forEach((h) => { const f = V(Math.sin(h.yaw), 0, Math.cos(h.yaw)), r = V(f.z, 0, -f.x), P = (u: number, v: number) => { const p = V(h.x, 0, h.z).addScaledVector(r, u).addScaledVector(f, h.d / 2 + v); p.y = g0(p.x, p.z); return p; };
    for (let i = 0; i < 3; i++) { const p = P(-h.w / 2 + 0.5 + i * 0.5, 0.65 + R() * 0.25); pot(yard, p.x, p.y, p.z, 0.17 + R() * 0.12, R); }
    const b = P(h.w / 2 - 0.6, 0.7); basket(yard, b.x, b.y, b.z, 0.3, R); const b2 = P(h.w / 2 - 1.35, 0.6); if (R() < 0.6) basket(yard, b2.x, b2.y, b2.z, 0.22, R);
    if (R() < 0.55) { const a = P(-h.w / 2 - 1.9, -h.d / 2 - 0.4), n = 5; for (let j = 0; j < 4; j++) for (let i = 0; i < n - j; i++) { const o = a.clone().addScaledVector(f, (i - (n - j) / 2) * 0.21); o.y = a.y + 0.1 + j * 0.18; yard.pole(o.clone().addScaledVector(r, -0.55), o.clone().addScaledVector(r, 0.5 + R() * 0.12), 0.095, 'wood', 6, 0.85 + R() * 0.4); } } });
  for (const [x, z] of [[-5, 429], [13, 447], [-19, 433]] as const) { const y = g0(x, z), g = new THREE.LatheGeometry([[0.001, 0], [0.26, 0], [0.24, 0.12], [0.15, 0.24], [0.17, 0.36], [0.3, 0.52], [0.31, 0.78], [0.25, 0.78], [0.2, 0.56], [0.001, 0.46]].map(([a, b]) => new THREE.Vector2(a, b)), 14); yard.geo('wood', g, V(x, y, z), [0, R() * 6, 0], 1.25); yard.pole(V(x + 0.05, y + 0.5, z), V(x + 0.34, y + 1.75, z + 0.1), 0.035, 'wood', 7, 1.3); yard.wall(0.55, 0.8, 0.55, x, y + 0.4, z); clear.push({ x, z, r: 1 }); }   // mortars and pestles
  for (const [x, z, a] of [[17, 441, 1.1], [-8, 461, -0.4], [34, 440, 1.2]] as const) { const y = g0(x, z), u = V(Math.cos(a), 0, Math.sin(a)); for (const s of [-1, 1]) yard.pole(V(x + u.x * s * 2, y - 0.2, z + u.z * s * 2), V(x + u.x * s * 2, y + 1.85, z + u.z * s * 2), 0.05); yard.pole(V(x - u.x * 2, y + 1.75, z - u.z * 2), V(x + u.x * 2, y + 1.75, z + u.z * 2), 0.014, 'rope', 5); for (let i = 0; i < 3; i++) { const g = new THREE.PlaneGeometry(0.95, 1.15, 6, 8); yard.geo('cloth', g, V(x + u.x * (i - 1) * 1.18, y + 1.17, z + u.z * (i - 1) * 1.18), [0, -a, 0], 1.01 + ((i + Math.abs(Math.round(x))) % 3)); } clear.push({ x, z, r: 2 }); }
  { const x = -2, z = 466, y = g0(x, z); for (const s of [-1, 1]) for (const e of [-1, 1]) yard.pole(V(x + s * 1.4, y - 0.1, z + e * 0.6), V(x + s * 1.4, y + 1.0, z + e * 0.6), 0.045); for (let i = 0; i < 9; i++) yard.pole(V(x - 1.55, y + 1.0, z - 0.62 + i * 0.155), V(x + 1.55, y + 1.0, z - 0.62 + i * 0.155), 0.025, 'wood', 5); for (let i = 0; i < 11; i++) yard.geo('hide', new THREE.BoxGeometry(0.2, 0.02, 0.62), V(x - 1.25 + i * 0.25, y + 1.05, z + (R() - 0.5) * 0.2), [0, (R() - 0.5) * 0.3, 0]); yard.wall(3, 1, 1.4, x, y + 0.5, z); clear.push({ x, z, r: 2.2 }); }   // the drying rack
  // ── the work of the place: the flour oven, mats of maize and peppers drying, benches in the tree's shade, looms and nets ──
  { const [x, z] = [22, 440], y = g0(x, z), dome = new THREE.SphereGeometry(1.05, 20, 10, 0, 6.283, 0, 1.45); { const p = dome.attributes.position, u = dome.attributes.uv; for (let i = 0; i < p.count; i++) { p.setY(i, p.getY(i) * 0.82); u.setXY(i, u.getX(i) * 6, 1.6 + p.getY(i)); } dome.computeVertexNormals(); } yard.geo('earth', dome, V(x, y + 0.42, z), [0, 0, 0], 1.5); yard.geo('stone', new THREE.CylinderGeometry(1.2, 1.32, 0.62, 16, 1), V(x, y + 0.2, z)); yard.geo('char', new THREE.CircleGeometry(0.36, 14), V(x - 0.98, y + 0.72, z), [0, -Math.PI / 2, 0]); yard.wall(2.3, 1.6, 2.3, x, y + 0.6, z); clear.push({ x, z, r: 1.8 }); }
  for (const [x, z, a, kind] of [[4, 430, 0.2, 0], [7.2, 430.6, 0.25, 1], [-9, 431, -0.4, 0], [-5, 452, 0.6, 1], [10.5, 459, -0.2, 0], [20.5, 446.5, 0.8, 1], [-21, 451, 0.1, 0]] as const) { const y = Math.max(g0(x - 1, z), g0(x + 1, z)) + 0.035, m = new THREE.BoxGeometry(2.3, 0.03, 1.5), u = m.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 0.6, u.getY(i) * 2.2); yard.geo('thatch', m, V(x, y, z), [0, a, 0], 1.15); const ca = Math.cos(a), sa = Math.sin(a);
    for (let i = 0; i < 110; i++) { const u1 = (R() - 0.5) * 1.95, w1 = (R() - 0.5) * 1.15, px = x + u1 * ca + w1 * sa, pz = z - u1 * sa + w1 * ca; if (kind) { const g = new THREE.ConeGeometry(0.02, 0.13, 5); yard.geo('cloth', g, V(px, y + 0.035, pz), [Math.PI / 2, R() * 6, R() * 6], 3.01); } else if (i < 46) { const g = new THREE.CapsuleGeometry(0.032, 0.13, 2, 7); yard.geo('thatch', g, V(px, y + 0.045, pz), [Math.PI / 2, 0, R() * 6], 1.9 + R() * 0.5); } } clear.push({ x, z, r: 1.5 }); }
  for (const [x, z, a] of [[-1.8, 446.4, 0.5], [4.8, 446.6, -0.6], [1.6, 453, 0.05], [-2, 451.6, 0.9]] as const) { const y = g0(x, z), u = V(Math.cos(a), 0, -Math.sin(a)); yard.pole(V(x, y + 0.42, z).addScaledVector(u, -1.1), V(x, y + 0.42, z).addScaledVector(u, 1.1), 0.17, 'wood', 10, 1.2); for (const s of [-0.75, 0.75]) yard.pole(V(x, y - 0.1, z).addScaledVector(u, s), V(x, y + 0.34, z).addScaledVector(u, s), 0.13, 'wood', 8); yard.wall(2.2, 0.6, 0.36, x, y + 0.3, z, a); }
  for (const [x, z, a] of [[7.5, 440.5, 0.9], [-24, 441, 1.4]] as const) { const y = g0(x, z), u = V(Math.cos(a), 0, -Math.sin(a)), P = (s: number, h: number) => V(x, y + h, z).addScaledVector(u, s); for (const s of [-0.8, 0.8]) yard.pole(P(s, -0.2), P(s, 1.9), 0.045); for (const h of [0.35, 1.78]) yard.pole(P(-0.95, h), P(0.95, h), 0.04); yard.geo('cloth', new THREE.PlaneGeometry(1.25, 0.72), P(0, 0.76), [0, a, 0], 2.01); for (let i = 0; i < 26; i++) yard.pole(P(-0.6 + i * 0.048, 0.38), P(-0.6 + i * 0.048, 1.76), 0.004, 'rope', 3); yard.wall(1.8, 1.8, 0.15, x, y + 0.9, z, a); clear.push({ x, z, r: 1.4 }); }   // upright looms
  for (let i = 0; i < 16; i++) { const a = R() * 6.28, d = 7 + R() * 12, x = 1 + Math.cos(a) * d, z = 443 + Math.sin(a) * d * 0.8; if (clear.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 0.4) || Math.abs(x) < 2.4) continue; const y = g0(x, z), q = R(); if (q < 0.4) basket(yard, x, y, z, 0.24 + R() * 0.12, R); else if (q < 0.75) { pot(yard, x, y, z, 0.2 + R() * 0.12, R); pot(yard, x + 0.5, y, z + 0.2, 0.15 + R() * 0.05, R); } else { const g = new THREE.CylinderGeometry(0.19, 0.15, 0.36, 10); yard.geo('wood', g, V(x, y + 0.18, z), [0, 0, 0], 1.25); } }

  // ── the palisade: sharpened trunks in the ground round all but the cliff, an earth bank at its foot ──
  const ring: { x: number; z: number; a: number }[] = []; {
    const rad = (a: number) => 1 + fbm(Math.cos(a) * 1.7 + 4, Math.sin(a) * 1.7, 2) * 0.09, pt = (a: number) => ({ x: VILLAGE.x + Math.sin(a) * VILLAGE.rx * rad(a), z: VILLAGE.z - Math.cos(a) * (VILLAGE.rz - 1) * rad(a), a });
    let p = pt(-2.28), acc = 0; ring.push(p); for (let a = -2.28; a < 2.28; a += 0.001) { const q = pt(a); acc = Math.hypot(q.x - p.x, q.z - p.z); if (acc >= 0.29) { ring.push(q); p = q; } }
  }
  const zg = ring.reduce((b, p) => (Math.abs(p.x) < Math.abs(b.x) && p.z < 430 ? p : b), ring[0]).z, inGate = (x: number, z: number) => Math.abs(x - GATE.x) < GATE.w / 2 + 0.25 && z < 420;
  { const cyl = new THREE.CylinderGeometry(0.135, 0.155, 3.5, 7, 4), tip = new THREE.ConeGeometry(0.135, 0.52, 7); { const p = cyl.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) + Math.sin(y * 1.9) * 0.025); p.setZ(i, p.getZ(i) + Math.cos(y * 2.3) * 0.025); } cyl.computeVertexNormals(); } tip.translate(0, 2.01, 0); const g = mergeGeometries([cyl.toNonIndexed(), tip.toNonIndexed()], false)!; g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(1), 1));
    const logs = ring.filter((p) => !inGate(p.x, p.z)), sect = 6; const d = new THREE.Object3D();
    for (let s = 0; s < sect; s++) { const part = logs.slice(Math.floor((s / sect) * logs.length), Math.floor(((s + 1) / sect) * logs.length)), im = new THREE.InstancedMesh(g, mats.wood, part.length); part.forEach((p, i) => { d.position.set(p.x + (R() - 0.5) * 0.07, H(p.x, p.z) + 1.1 + R() * 0.5, p.z + (R() - 0.5) * 0.07); d.rotation.set((R() - 0.5) * 0.07, R() * 6.28, (R() - 0.5) * 0.07); const w = 0.86 + R() * 0.32; d.scale.set(w, 1, w); d.updateMatrix(); im.setMatrixAt(i, d.matrix); }); im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); im.name = 'palisade'; group.add(im); }
    const k = town.at(0, 0, 0); for (let i = 0; i + 8 < ring.length; i += 8) { const a = ring[i], b = ring[i + 8]; if (inGate(a.x, a.z) || inGate(b.x, b.z)) continue; const yaw = Math.atan2(-(b.z - a.z), b.x - a.x), L = Math.hypot(b.x - a.x, b.z - a.z), inn = V(VILLAGE.x - a.x, 0, VILLAGE.z - a.z).normalize().multiplyScalar(0.2); k.wall(L + 0.25, 5, 0.45, (a.x + b.x) / 2, H(a.x, a.z) + 1.6, (a.z + b.z) / 2, yaw); for (const y of [0.95, 2.15]) k.pole(V(a.x + inn.x, H(a.x, a.z) + y, a.z + inn.z), V(b.x + inn.x, H(b.x, b.z) + y, b.z + inn.z), 0.06, 'wood', 6, 0.9); if (i % 16 === 0) for (const y of [0.95, 2.15]) k.geo('rope', new THREE.TorusGeometry(0.2, 0.026, 5, 10), V(a.x + inn.x * 0.5, H(a.x, a.z) + y, a.z + inn.z * 0.5), [0.3, yaw, 0]); } }

  // ── the gate ──
  const leaves: THREE.Group[] = []; const gk = town, gy = H(GATE.x, zg), hw = GATE.w / 2; {
    for (const s of [-1, 1]) { for (const dz of [0, 2.3]) { gk.pole(V(s * (hw + 0.28), gy - 0.6, zg + dz), V(s * (hw + 0.28), gy + 5.3, zg + dz), 0.24, 'wood', 10); gk.wall(0.5, 6, 0.5, s * (hw + 0.28), gy + 2, zg + dz); } gk.pole(V(s * (hw + 0.28), gy + 3.7, zg - 0.45), V(s * (hw + 0.28), gy + 3.7, zg + 2.75), 0.11); gk.pole(V(s * (hw + 0.28), gy + 1.5, zg), V(s * (hw + 0.28), gy + 3.4, zg + 2.3), 0.075); }
    for (const dz of [-0.1, 2.4]) gk.pole(V(-hw - 0.9, gy + 3.62, zg + dz), V(hw + 0.9, gy + 3.62, zg + dz), 0.16, 'wood', 9);
    for (let i = 0; i < 17; i++) gk.pole(V(-hw - 0.45 + (i / 16) * (GATE.w + 0.9), gy + 3.86, zg - 0.3), V(-hw - 0.45 + (i / 16) * (GATE.w + 0.9), gy + 3.86, zg + 2.65), 0.13, 'wood', 6, 0.85 + R() * 0.25);
    for (let i = 0; i < 15; i++) { const x = -hw - 0.2 + (i / 14) * (GATE.w + 0.4); gk.pole(V(x, gy + 3.9, zg - 0.22), V(x, gy + 4.7 + R() * 0.15, zg - 0.22), 0.07, 'wood', 6); }
    roof(town.at(GATE.x, gy + 5.15, zg + 1.1, 0), GATE.w + 1.2, 2.5, 0, 1.25, 0.6, rng(12)); town.at(0, 0, 0);
    // cattle horns, a gourd and strips of cloth tied over the way in
    for (const s of [-1, 1]) { const c = new THREE.CatmullRomCurve3([V(s * 0.1, 0, 0), V(s * 0.45, 0.06, -0.05), V(s * 0.62, 0.36, -0.08)]), g = new THREE.TubeGeometry(c, 8, 0.045, 7); gk.geo('hide', g, V(0, gy + 3.68, zg - 0.36)); } for (let i = 0; i < 5; i++) gk.geo('cloth', new THREE.PlaneGeometry(0.13, 0.75, 1, 6), V(-1.6 + i * 0.8, gy + 3.12, zg - 0.3), [0, 0, 0], 1.01 + (i % 3));
    // stakes set outward in the bank on either side of the road
    for (const s of [-1, 1]) for (let i = 0; i < 13; i++) { const x = s * (3.6 + i * 0.62), z = zg - 1.5 - noise2(i, s) * 0.3 + i * i * 0.012, y = H(x, z); gk.pole(V(x, y - 0.2, z + 0.4), V(x + (R() - 0.5) * 0.15, y + 1.15, z - 0.85), 0.065, 'wood', 6, 1.05); }
    for (const s of [-1, 1]) { const x = s * 3.1, z = zg - 0.75, y = H(x, z); gk.pole(V(x, y - 0.2, z), V(x, y + 1.95, z), 0.05); gk.geo('clay', new THREE.CylinderGeometry(0.14, 0.07, 0.16, 9), V(x, y + 2.02, z)); fires.push({ at: V(x, y + 2.08, z), size: 0.24 }); }
    for (const s of [-1, 1]) { const k = new Kit(), w = hw - 0.05; for (let i = 0; i < 9; i++) k.pole(V(-s * (0.12 + i * (w - 0.2) / 8), 0.05, 0), V(-s * (0.12 + i * (w - 0.2) / 8), 3.25 + R() * 0.12, 0), 0.115, 'wood', 7, 0.85 + R() * 0.25); for (const y of [0.6, 1.75, 2.85]) k.pole(V(0, y, 0.15), V(-s * w, y, 0.15), 0.065, 'wood', 6); k.pole(V(0, 0.6, 0.2), V(-s * w, 2.85, 0.2), 0.055, 'wood', 6); k.wall(w, 3.2, 0.3, -s * w / 2, 1.6, 0); const l = k.build('gate-leaf', mats); l.position.set(s * hw, gy, zg + 0.05); l.rotation.y = s * 1.9; group.add(l); leaves.push(l); }
  }

  // ── the ridge watch: a low log platform, thatch over it, the drum he should have been beside ──
  { const x = WATCH.x, z = WATCH.z, y = H(x, z), k = town.at(x, y, z, Math.PI - 0.45), top = 1.3, W = 4.4, D = 3.6;
    for (const a of [-1, 0, 1]) for (const b of [-1, 1]) { k.pole(V(a * W / 2, -0.8, b * D / 2), V(a * W / 2, a ? 3.7 : top, b * D / 2), 0.13); if (a) k.wall(0.26, 4, 0.26, a * W / 2, 2, b * D / 2); }
    for (let i = 0; i < 19; i++) k.pole(V(-W / 2 - 0.15, top, -D / 2 + (i / 18) * D), V(W / 2 + 0.15, top, -D / 2 + (i / 18) * D), 0.11, 'wood', 6, 0.85 + R() * 0.3); k.wall(W + 0.3, 1.5, D + 0.2, 0, top - 0.66, 0);
    { // steps cut from logs, down to wherever the slope is; an unseen ramp carries the feet
      const yw = Math.PI - 0.45, run = 3.4, z0 = -D / 2 - 0.12, hi = top + 0.1, w = (lx: number, lz: number) => H(x + lx * Math.cos(yw) + lz * Math.sin(yw), z - lx * Math.sin(yw) + lz * Math.cos(yw)) - y, lo = Math.min(w(0.3, z0 - run), w(0.9, z0 - run), w(1.5, z0 - run)) - 0.05, n = Math.max(5, Math.round((hi - lo) / 0.24)), len = Math.hypot(run, hi - lo), pitch = -Math.atan2(hi - lo, run);
      for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; k.geo('wood', new THREE.CylinderGeometry(0.17, 0.17, 1.6, 9), V(0.9, lo + (hi - lo) * t - 0.1, z0 - run * (1 - t)), [0, 0, Math.PI / 2], 0.9 + R() * 0.25); }
      k.slab(1.6, 0.3, len, V(0.9, (hi + lo) / 2 - 0.15, z0 - run / 2), pitch);
    }
    for (const b of [1]) { k.pole(V(-W / 2, top + 0.95, b * D / 2), V(W / 2, top + 0.95, b * D / 2), 0.055); k.wall(W, 1, 0.14, 0, top + 0.5, b * D / 2); } for (const a of [-1, 1]) { k.pole(V(a * W / 2, top + 0.95, -D / 2), V(a * W / 2, top + 0.95, D / 2), 0.055); k.wall(0.14, 1, D, a * W / 2, top + 0.5, 0); }
    for (const b of [-1, 1]) k.pole(V(-W / 2 - 0.3, 3.72, b * D / 2), V(W / 2 + 0.3, 3.72, b * D / 2), 0.08); roof(k, W, D, 3.7, 1.7, 0.7, rng(15));
    // the drum: a hollowed trunk, hide laced over it, standing on its own feet
    const dr = new THREE.LatheGeometry([[0.3, 0], [0.29, 0.2], [0.32, 0.55], [0.39, 0.95], [0.42, 1.2], [0.41, 1.26]].map(([a, b]) => new THREE.Vector2(a, b)), 18); k.geo('wood', dr, V(-0.85, top + 0.12, 0.6), [0, 0, 0], 1.3); k.geo('hide', new THREE.CylinderGeometry(0.42, 0.425, 0.03, 20), V(-0.85, top + 1.39, 0.6)); k.wall(0.8, 1.4, 0.8, -0.85, top + 0.7, 0.6);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.28, b = a + 0.26; for (const e of [a, b]) k.pole(V(-0.85 + Math.cos(e) * 0.43, top + 1.36, 0.6 + Math.sin(e) * 0.43), V(-0.85 + Math.cos(a + 0.13) * 0.36, top + 0.72, 0.6 + Math.sin(a + 0.13) * 0.36), 0.009, 'rope', 4); } k.geo('rope', new THREE.TorusGeometry(0.425, 0.022, 6, 22), V(-0.85, top + 1.32, 0.6), [Math.PI / 2, 0, 0]); for (const s of [0, 0.12]) k.pole(V(-1.05 + s, top + 1.43, 0.35 + s), V(-0.72 + s, top + 1.44, 0.78), 0.016, 'wood', 6, 1.4);
    clear.push({ x, z, r: 5 }); }
  group.add(town.build('town', mats));

  // ── hens about the yard: they walk, stop, peck, and run from whoever comes near ──
  const hens = (() => { const n = 14, g: THREE.BufferGeometry[] = [], add = (b: THREE.BufferGeometry, c: number, part = 0) => { const q = b.index ? b.toNonIndexed() : b; q.deleteAttribute('uv'); const k = new THREE.Color(c), a = new Float32Array(q.attributes.position.count * 3), f = new Float32Array(q.attributes.position.count).fill(part); for (let i = 0; i < a.length; i += 3) a.set([k.r, k.g, k.b], i); q.setAttribute('color', new THREE.BufferAttribute(a, 3)); q.setAttribute('part', new THREE.BufferAttribute(f, 1)); g.push(q); };
    const bodyG = new THREE.SphereGeometry(0.12, 12, 8); bodyG.scale(0.82, 0.9, 1.25); bodyG.rotateX(-0.25); bodyG.translate(0, 0.2, 0); add(bodyG, 0x8a4a22); const tail = new THREE.ConeGeometry(0.08, 0.2, 7); tail.scale(0.45, 1, 1); tail.rotateX(-0.75); tail.translate(0, 0.32, -0.16); add(tail, 0x2a1c16); const neck = new THREE.CylinderGeometry(0.03, 0.06, 0.15, 8); neck.rotateX(0.35); neck.translate(0, 0.31, 0.13); add(neck, 0xa8642c, 1); const head = new THREE.SphereGeometry(0.036, 8, 6); head.translate(0, 0.39, 0.165); add(head, 0xa8642c, 1); const beak = new THREE.ConeGeometry(0.013, 0.045, 5); beak.rotateX(Math.PI / 2); beak.translate(0, 0.385, 0.215); add(beak, 0xd8a040, 1); const comb = new THREE.BoxGeometry(0.01, 0.035, 0.05); comb.translate(0, 0.43, 0.165); add(comb, 0xb01c10, 1); for (const s of [-1, 1]) { const leg = new THREE.CylinderGeometry(0.008, 0.008, 0.12, 4); leg.translate(s * 0.04, 0.06, 0); add(leg, 0xc89038, 2 * s); const w = new THREE.SphereGeometry(0.09, 8, 6); w.scale(0.3, 0.7, 1.15); w.translate(s * 0.09, 0.21, -0.02); add(w, 0x6e3618); }
    const geo = mergeGeometries(g, false)!; geo.computeVertexNormals(); const st = new THREE.InstancedBufferAttribute(new Float32Array(1100 * 2), 2); st.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('st', st); const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85 }), part: N = attribute('part', 'float'), S: N = attribute('st', 'vec2'), isH: N = select(abs(part.sub(1)).lessThan(0.1), 1, 0), isL: N = select(abs(part).greaterThan(1.5), 1, 0);
    m.positionNode = positionLocal.add(vec3(0, S.x.mul(isH).mul(-0.27), S.x.mul(isH).mul(0.11))).add(vec3(0, 0, (sin as N)(S.y.add((select as N)(part.greaterThan(0), 0, 3.14))).mul(isL).mul(float(0.12).sub(positionLocal.y)).mul(0.6)));
    const im = new THREE.InstancedMesh(geo, m, 1100); im.count = n; im.frustumCulled = false; im.castShadow = true; im.name = 'hens'; group.add(im); const o = new THREE.Object3D(), hs = Array.from({ length: n }, (_, i) => ({ x: (i < 8 ? 7 : -8) + (R() - 0.5) * 9, z: (i < 8 ? 436 : 457) + (R() - 0.5) * 8, a: R() * 6, t: R() * 3, mode: 0, ph: R() * 6, s: 0.85 + R() * 0.35 }));
    return (dt: number, cam: THREE.Vector3) => { hs.forEach((h, i) => { h.t -= dt; const d = Math.hypot(cam.x - h.x, cam.z - h.z), near = d < 3.4 && Math.abs(cam.y - H(h.x, h.z)) < 6; if (near) { h.mode = 2; h.a = Math.atan2(h.x - cam.x, h.z - cam.z) + Math.sin(h.ph) * 0.4; h.t = 0.8; } else if (h.t < 0) { h.mode = Math.random() < 0.55 ? 0 : 1; h.t = 0.8 + Math.random() * 2.4; if (h.mode) h.a += (Math.random() - 0.5) * 2.4; } const v = h.mode === 2 ? 2.4 : h.mode ? 0.35 : 0; if (v) { const nx = h.x + Math.sin(h.a) * v * dt, nz = h.z + Math.cos(h.a) * v * dt; if (clear.some((c) => Math.hypot(c.x - nx, c.z - nz) < c.r * 0.86) || Math.hypot(nx / 26, (nz - 444) / 22) > 1) h.a += 1.4; else { h.x = nx; h.z = nz; } h.ph += v * dt * 22; } st.setXY(i, h.mode === 0 ? Math.max(0, Math.sin(h.t * 7 + i)) ** 2 * 0.95 : 0, h.ph); o.position.set(h.x, H(h.x, h.z) - 0.01, h.z); o.rotation.y = h.a; o.scale.setScalar(h.s * 1.15); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }); st.needsUpdate = im.instanceMatrix.needsUpdate = true; }; })();

  // ── fire, embers and the smoke that seeps through the thatch ──
  const fx = new FireFx(3); group.add(fx.group);
  type Bl = Parameters<FireFx['update']>[2]; let raid = false;
  const calm = fires.map((f, i) => ({ at: f.at, size: f.size, heat: 0.95, seed: i * 1.7 + 1, spread: 0.5, smoke: 0.14, acc: 0 })) as Bl;
  const burning = HOUSES.filter((_, i) => i !== 0 && i % 3 !== 2).flatMap((h, i) => [-1, 0.2, 1.1].map((s, j) => { const x = h.x + Math.cos(h.yaw) * s * 1.7, z = h.z - Math.sin(h.yaw) * s * 1.7; return { at: V(x, H(x, z) + 2.7 + (j === 1 ? 1 : 0), z), size: 1.9 + (j === 1 ? 0.8 : 0), heat: 1.1, seed: i * 3.1 + j, spread: 1, smoke: 0.5, acc: 0 }; })) as Bl;
  burning.push(...([-1.4, 1.5].map((x, i) => ({ at: V(x, gy + 3.9, zg + 1), size: 1.5, heat: 1, seed: 60 + i, spread: 1, smoke: 0.5, acc: 0 })) as Bl));
  const threads = buildSmoke([...smokes.map((at) => ({ at: at.clone().add(V(0, -0.6, 0)), w: 3.4, h: 34 })), ...fires.filter((f) => f.size > 0.35).map((f) => ({ at: f.at.clone().add(V(0, 0.45, 0)), w: 2.2, h: 22 }))], { black: false, density: 0.5, rise: 1.15, lean: 0.24 });
  const towers = buildSmoke(burning.filter((_, i) => i % 3 === 1 || i >= burning.length - 1).map((b, i) => ({ at: b.at.clone().add(V(0, 0.6, 0)), w: 13 + (i % 3) * 4, h: 88 + (i % 4) * 16 })), { black: true, density: 0.9, rise: 3.4, lean: 0.34 }); towers.visible = false; group.add(threads, towers);
  return {
    group, blazes: calm.map((b) => b.at), fires, clear, tree: { x: 1.5, z: 449 },
    setRaid(on) { raid = on; towers.visible = on; threads.visible = !on; const hm = group.getObjectByName('hens'); if (hm) hm.visible = !on; burnU.value = on ? 1 : 0; const l = leaves[0]; if (on) { l.rotation.set(-1.44, 1.2, 0); l.position.set(-hw + 1.1, gy + 0.18, zg + 2.6); leaves[1].rotation.set(0.05, 2.35, -0.16); } else { l.rotation.set(0, -1.9, 0); l.position.set(-hw, gy, zg + 0.05); leaves[1].rotation.set(0, 1.9, 0); } return null; },
    update(dt, cam) {
      if (!raid) hens(dt, cam.position);
      fx.update(dt, cam, raid ? [...burning, ...calm.slice(0, 2)] : calm);
    },
  };
}
