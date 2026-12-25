// Many copies of one small library piece, drawn as instances: the piece's meshes merged by material, one InstancedMesh per material and 400 m square
// (so the culler can drop the squares out of view).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** x, y, z, turn about y, scale */
export type Place = [number, number, number, number, number?];

/** a piece's geometry by material, in its own frame */
export function pieceParts(piece: THREE.Object3D): { geo: THREE.BufferGeometry; mat: THREE.Material; shadow: boolean }[] {
  piece.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(piece.matrixWorld).invert(), by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  piece.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh || Array.isArray(m.material)) return;
    let g = m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    if (g.index) g = g.toNonIndexed();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
    (by.get(m.material) ?? by.set(m.material, []).get(m.material)!).push(g);
  });
  return [...by].map(([mat, gs]) => ({ geo: mergeGeometries(gs, false)!, mat, shadow: true })).filter((p) => p.geo);
}

export function propField(name: string, piece: THREE.Object3D, places: Place[], opts: { cell?: number; shadow?: boolean } = {}): THREE.Group {
  const group = new THREE.Group(); group.name = name;
  if (!places.length) return group;
  const cell = opts.cell ?? 400, cells = new Map<string, Place[]>();
  for (const p of places) { const k = `${Math.floor(p[0] / cell)},${Math.floor(p[2] / cell)}`; (cells.get(k) ?? cells.set(k, []).get(k)!).push(p); }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3();
  for (const part of pieceParts(piece)) for (const [k, list] of cells) {
    const im = new THREE.InstancedMesh(part.geo, part.mat, list.length); im.name = `${name} ${k}`;
    list.forEach((p, i) => im.setMatrixAt(i, m4.compose(v.set(p[0], p[1], p[2]), q.setFromAxisAngle(up, p[3]), s.setScalar(p[4] ?? 1))));
    im.castShadow = opts.shadow ?? true; im.receiveShadow = true; im.computeBoundingSphere(); group.add(im);
  }
  return group;
}

/** a ribbon mesh through stations of points across it (each station the same number of points), with metre UVs */
export function ribbon(stations: [number, number, number][][], mat: THREE.Material, tile = 4): THREE.Mesh | null {
  if (stations.length < 2) return null;
  const w = stations[0].length, pos: number[] = [], uv: number[] = [], idx: number[] = []; let d = 0;
  stations.forEach((st, i) => {
    if (i) d += Math.hypot(st[0][0] - stations[i - 1][0][0], st[0][2] - stations[i - 1][0][2]);
    let u = 0; st.forEach((p, j) => { if (j) u += Math.hypot(p[0] - st[j - 1][0], p[2] - st[j - 1][2]); pos.push(...p); uv.push(u / tile, d / tile); });
  });
  for (let i = 0; i + 1 < stations.length; i++) for (let j = 0; j + 1 < w; j++) { const a = i * w + j, b = a + w; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  // drawn from above whichever way round its stations run
  const n = g.getAttribute('normal'); let up = 0; for (let i = 0; i < n.count; i++) up += n.getY(i);
  if (up < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.setIndex(idx); g.computeVertexNormals(); }
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; return m;
}
