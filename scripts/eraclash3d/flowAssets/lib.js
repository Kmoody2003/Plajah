// Modelling kit for the Flow assets (run in headless Chrome by run.mjs): geometry helpers that all carry UVs in
// metres (a material's `tile` says how many metres one texture repeat covers), a Builder that merges parts per
// material into named nodes, textures cropped from Kenne's Flow material sheets (textures.py → /tex/<name>.jpg).
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export { THREE };
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const lerp = (a, b, t) => a + (b - a) * t;
export const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function rng(seed = 1) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// ── textures and materials ───────────────────────────────────────────────────────────────────────────────
const loader = new THREE.TextureLoader();
const texCache = new Map();
const pending = [];
export function tex(name) {
  if (!texCache.has(name)) {
    const t = loader.load(`/tex/${name}.jpg`);
    pending.push(new Promise((res) => { const i = setInterval(() => { if (t.image && t.image.complete !== false && t.image.width) { clearInterval(i); res(); } }, 20); }));
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    t.userData.mimeType = 'image/jpeg';
    texCache.set(name, t);
  }
  return texCache.get(name);
}
export const texturesReady = () => Promise.all(pending);

/** A material: { map, tile (metres per repeat, number or [u,v]), color, rough, metal, side, emissive, clamp } */
export function mat(name, o = {}) {
  const m = new THREE.MeshStandardMaterial({ name, color: o.color ?? 0xffffff, roughness: o.rough ?? 0.8, metalness: o.metal ?? 0 });
  if (o.map) {
    const base = tex(o.map);
    const t = base.clone(); t.userData = { ...base.userData };
    const tile = Array.isArray(o.tile) ? o.tile : [o.tile ?? 1, o.tile ?? 1];
    if (o.clamp) { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; } else t.repeat.set(1 / tile[0], 1 / tile[1]);
    if (o.offset) t.offset.set(o.offset[0], o.offset[1]);
    t.needsUpdate = true;
    m.map = t;
  }
  if (o.side === 'double') m.side = THREE.DoubleSide;
  if (o.emissive) { m.emissive = new THREE.Color(o.emissive); m.emissiveIntensity = o.emissiveIntensity ?? 1; }
  if (o.alphaTest) { m.alphaTest = o.alphaTest; m.transparent = false; }
  return m;
}

// ── geometry ─────────────────────────────────────────────────────────────────────────────────────────────
const clean = (g) => {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
};
/** Move/turn/scale a geometry: { p:[x,y,z], r:[rx,ry,rz] (XYZ), s: number|[x,y,z] }. */
export function T(g, o = {}) {
  const s = o.s === undefined ? [1, 1, 1] : typeof o.s === 'number' ? [o.s, o.s, o.s] : o.s;
  const m = new THREE.Matrix4().compose(V(...(o.p ?? [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.r ?? [0, 0, 0]), o.order ?? 'XYZ')), V(...s));
  return g.applyMatrix4(m);
}
/** Triplanar UVs in metres, chosen per triangle by its normal (box-like and organic hard surfaces). */
export function uvBox(g) {
  g = clean(g);
  const p = g.attributes.position, uv = g.attributes.uv, a = V(), b = V(), c = V(), n = V();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    n.subVectors(c, b).cross(a.clone().sub(b)); const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let k = 0; k < 3; k++) {
      const q = V().fromBufferAttribute(p, i + k);
      if (ax >= ay && ax >= az) uv.setXY(i + k, q.z, q.y); else if (ay >= az) uv.setXY(i + k, q.x, q.z); else uv.setXY(i + k, q.x, q.y);
    }
  }
  return g;
}
export const box = (w, h, d) => uvBox(new THREE.BoxGeometry(w, h, d));
/** A cylinder along y with uv in metres (u round the circumference, v up). */
export function cyl(r0, r1, h, seg = 12, open = false) {
  const g = clean(new THREE.CylinderGeometry(r1, r0, h, seg, 1, open));
  const uv = g.attributes.uv, circ = Math.PI * (r0 + r1);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * circ, uv.getY(i) * h);
  return g;
}
export function sphere(r, ws = 14, hs = 10) { const g = clean(new THREE.SphereGeometry(r, ws, hs)); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI * 2 * r, uv.getY(i) * Math.PI * r); return g; }
export function torus(R, r, rs = 8, ts = 24, arc = Math.PI * 2) { const g = clean(new THREE.TorusGeometry(R, r, rs, ts, arc)); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * arc * R, uv.getY(i) * Math.PI * 2 * r); return g; }
/** A lathe round y from a profile [[r, y], …] (bottom to top), uv: u round, v along the profile in metres. */
export function lathe(profile, seg = 24) {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-4), y));
  const g = clean(new THREE.LatheGeometry(pts, seg));
  // v along the profile's length, u around at the profile's largest radius
  const L = [0]; for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const R = Math.max(...profile.map((p) => p[0]));
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) { const v = uv.getY(i) * (pts.length - 1), k = Math.min(pts.length - 2, Math.floor(v)); uv.setXY(i, uv.getX(i) * Math.PI * 2 * R, lerp(L[k], L[k + 1], v - k)); }
  return g;
}
/** Extrude a 2D outline [[x,y]…] (in the xy plane) by depth along z, centred on z (bevel optional). */
export function extrude(outline, depth, o = {}) {
  const s = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const hole of o.holes ?? []) s.holes.push(new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y))));
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: !!o.bevel, bevelSize: o.bevel ?? 0, bevelThickness: o.bevel ?? 0, bevelSegments: 2, curveSegments: o.curve ?? 12 });
  g.translate(0, 0, -depth / 2);
  return uvBox(g);
}
/** Parallel-transport frames along a path (tangent, normal, binormal), the first normal from `up`. */
export function frames(path, up = V(0, 1, 0)) {
  const n = path.length, T = [], N = [], B = [];
  for (let i = 0; i < n; i++) T.push(path[Math.min(n - 1, i + 1)].clone().sub(path[Math.max(0, i - 1)]).normalize());
  let nn = up.clone().sub(T[0].clone().multiplyScalar(up.dot(T[0])));
  if (nn.lengthSq() < 1e-6) nn = V(1, 0, 0).sub(T[0].clone().multiplyScalar(T[0].x));
  nn.normalize();
  for (let i = 0; i < n; i++) {
    if (i) { const q = new THREE.Quaternion().setFromUnitVectors(T[i - 1], T[i]); nn = nn.clone().applyQuaternion(q).normalize(); }
    N.push(nn.clone()); B.push(T[i].clone().cross(nn).normalize());
  }
  return { T, N, B };
}
/**
 * Sweep a closed section along a path: section(i, t) → [[x, y]…] (x along the binormal, y along the normal), the
 * same point count at every step. uv: u round the section (metres), v along the path (metres). Ends capped (fan).
 */
export function sweep(path, section, o = {}) {
  const { N, B } = o.frames ?? frames(path, o.up);
  const pos = [], uvs = [], idx = [];
  const n = path.length; let along = 0, m = 0;
  for (let i = 0; i < n; i++) {
    if (i) along += path[i].distanceTo(path[i - 1]);
    const sec = section(i, i / (n - 1)); m = sec.length;
    let round = 0;
    for (let k = 0; k <= m; k++) {
      const [x, y] = sec[k % m];
      if (k) { const [px, py] = sec[k - 1]; round += Math.hypot(x - px, y - py); }
      const p = path[i].clone().addScaledVector(B[i], x).addScaledVector(N[i], y);
      pos.push(p.x, p.y, p.z); uvs.push(round, along);
    }
  }
  const row = m + 1;
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < m; k++) { const a = i * row + k, b = a + row; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  if (o.caps !== false) for (const i of [0, n - 1]) {
    // fan from the section's centroid
    const base = pos.length / 3; let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < m; k++) { cx += pos[(i * row + k) * 3]; cy += pos[(i * row + k) * 3 + 1]; cz += pos[(i * row + k) * 3 + 2]; }
    pos.push(cx / m, cy / m, cz / m); uvs.push(0, 0);
    for (let k = 0; k < m; k++) { const a = i * row + k, b = i * row + ((k + 1) % m); if (i === 0) idx.push(base, b, a); else idx.push(base, a, b); }
  }
  // keep the faces outward whichever way the path runs (a path toward -x flips the frame's handedness)
  {
    const P = (j) => V(pos[j * 3], pos[j * 3 + 1], pos[j * 3 + 2]);
    let c = V(); for (let k = 0; k < m; k++) c.add(P(k)); c.divideScalar(m);
    const r = Math.floor(n / 2) * row; let cm = V(); for (let k = 0; k < m; k++) cm.add(P(r + k)); cm.divideScalar(m);
    let vote = 0;
    for (let k = 0; k < m; k++) { const a = P(r + k), b = P(r + k + 1), d = P(r + k + row < pos.length / 3 ? r + k + row : r + k - row);
      const nrm = b.clone().sub(a).cross(d.clone().sub(a)); vote += nrm.dot(a.clone().sub(cm)) * (r + k + row < pos.length / 3 ? 1 : -1); }
    if (vote < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx);
  g.computeVertexNormals();
  return clean(g);
}
export const circle = (r, seg = 10, sx = 1, sy = 1) => Array.from({ length: seg }, (_, k) => { const a = (k / seg) * Math.PI * 2; return [Math.cos(a) * r * sx, Math.sin(a) * r * sy]; });
/** A tube along a path, radius a number or r(t). */
export function tube(path, r, seg = 10, o = {}) { return sweep(path, (i, t) => circle(typeof r === 'function' ? r(t) : r, seg), o); }
/** Points along a Catmull-Rom curve through control points. */
export function curve(pts, n = 32, closed = false) { return new THREE.CatmullRomCurve3(pts.map((p) => Array.isArray(p) ? V(...p) : p), closed, 'centripetal').getPoints(n); }
/** A rope coil lying flat: `turns` loops spiralling from r0 to r1 on the ground plane. */
export function coil(r0, r1, turns, thick, y = 0, seg = 8) {
  const pts = []; const N = Math.round(turns * 28);
  for (let i = 0; i <= N; i++) { const t = i / N, a = t * turns * Math.PI * 2, r = lerp(r0, r1, t); pts.push(V(Math.cos(a) * r, y + thick + Math.sin(t * Math.PI * turns) * thick * 0.4, Math.sin(a) * r)); }
  return tube(pts, thick, seg);
}

/** A boat's hull, lofted from stations: st(u) → { hw, keel, sheer, z, rake? } (u 0 stern … 1 bow), outside shell. */
export function hull(st, o = {}) {
  const S = o.stations ?? 48;
  const G = o.girth ?? [[0, 0], [0.45, 0.0], [0.75, 0.06], [0.92, 0.24], [0.99, 0.55], [1.02, 1]];
  const pos = [], uvs = [], idx = [];
  const rowN = G.length * 2;
  for (let i = 0; i <= S; i++) {
    const u = i / S, s = st(u), row = [];
    for (let k = G.length - 1; k >= 0; k--) { const [gx, gy] = G[k]; row.push([gx * s.hw, s.keel + gy * (s.sheer - s.keel), s.z + (s.rake ?? 0) * gy * gy]); }
    for (let k = 0; k < G.length; k++) { const [gx, gy] = G[k]; row.push([-gx * s.hw, s.keel + gy * (s.sheer - s.keel), s.z + (s.rake ?? 0) * gy * gy]); }
    let v = 0;
    row.forEach((p, k) => { if (k) v += Math.hypot(p[0] - row[k - 1][0], p[1] - row[k - 1][1]); pos.push(...p); uvs.push(p[2], v); });
  }
  for (let i = 0; i < S; i++) for (let k = 0; k < rowN - 1; k++) { const a = i * rowN + k, b = a + rowN; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  if (o.transom) {
    const base = pos.length / 3, s0 = st(0);
    pos.push(0, (s0.keel + s0.sheer) / 2, s0.z); uvs.push(0, 0);
    for (let k = 0; k < rowN; k++) { pos.push(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]); uvs.push(pos[k * 3], pos[k * 3 + 1]); }
    for (let k = 0; k < rowN - 1; k++) idx.push(base, base + 1 + k + 1, base + 1 + k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx);
  g.computeVertexNormals();
  return clean(g);
}
/** Points along the sheer (gunwale) on one side: [{x,y,z}] from u0 to u1. */
export function sheerLine(st, side, u0 = 0, u1 = 1, n = 40, inset = 1) {
  return Array.from({ length: n + 1 }, (_, i) => { const u = lerp(u0, u1, i / n), s = st(u); return V(side * s.hw * 1.02 * inset, s.sheer, s.z + (s.rake ?? 0)); });
}
/** A flat floor inside the hull at height y (from u0 to u1), inset from the sides. */
export function floor(st, yAt, u0, u1, inset = 0.92, n = 30) {
  const pos = [], uvs = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const u = lerp(u0, u1, i / n), s = st(u), y = yAt(u);
    const gy = (y - s.keel) / Math.max(0.01, s.sheer - s.keel);
    const w = s.hw * Math.min(1, 0.8 + 0.22 * gy) * inset;
    pos.push(w, y, s.z, -w, y, s.z); uvs.push(w, s.z, -w, s.z);
  }
  for (let i = 0; i < n; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx);
  g.computeVertexNormals();
  return clean(g);
}
/** Half-width of the hull at height y in station s (the girth interpolated). */
export function widthAt(s, y, G = [[0, 0], [0.45, 0.0], [0.75, 0.06], [0.92, 0.24], [0.99, 0.55], [1.02, 1]]) {
  const gy = (y - s.keel) / Math.max(0.01, s.sheer - s.keel);
  for (let k = 1; k < G.length; k++) if (gy <= G[k][1]) { const t = (gy - G[k - 1][1]) / Math.max(1e-6, G[k][1] - G[k - 1][1]); return s.hw * lerp(G[k - 1][0], G[k][0], Math.max(0, t)); }
  return s.hw;
}

// ── the builder: parts merged per material, per named node ──────────────────────────────────────────────
export class Builder {
  constructor() { this.nodes = new Map(); }
  /** Add geometry to node `node` with material `m` (a THREE.Material). */
  add(node, g, m, o) { if (o) T(g, o); const n = this.nodes.get(node) ?? this.nodes.set(node, new Map()).get(node); (n.get(m) ?? n.set(m, []).get(m)).push(clean(g)); return g; }
  /** One THREE.Group; each node a child Group (meshes per material inside). */
  build(name) {
    const root = new THREE.Group(); root.name = name;
    for (const [node, byMat] of this.nodes) {
      const grp = new THREE.Group(); grp.name = node;
      let i = 0;
      for (const [m, list] of byMat) {
        const g = mergeGeometries(list, false); if (!g) continue;
        const mesh = new THREE.Mesh(mergeVertices(g, 1e-5), m); mesh.name = `${node}_${m.name || i}`; i++;
        mesh.castShadow = mesh.receiveShadow = true; grp.add(mesh);
      }
      root.add(grp);
    }
    return root;
  }
}
/** Recentre a node group so its own origin is at `at` (world), keeping the world placement (for pickable parts). */
export function pivot(group, at) {
  const off = at.clone();
  group.children.forEach((c) => c.position.sub(off)); group.position.add(off);
  return group;
}
/** A named empty marker (grip, tip …) parented to `parent` at local `p`. */
export function marker(parent, name, p) { const o = new THREE.Object3D(); o.name = name; o.position.copy(p); parent.add(o); return o; }
