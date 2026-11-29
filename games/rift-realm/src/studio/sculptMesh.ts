// Sculpted ground in Vesselbound: the hills raised in the Game Studio's World view, built as a height-grid mesh on
// top of the level's own ground. Shared by the World view (studioMain.ts) and Play (projectHook.ts) so a hill
// looks the same in both. In Play it is solid ground (collide), so the player walks up and over it.
//
// The edge of a hill sinks a few centimetres under the level's ground, so it grows out of the floor instead of
// floating on it. The material is the level ground's own, picked from what lies under the hill.

import * as THREE from 'three/webgpu';
import { key, parseKey } from '../../../../services/gamestudio/sculpt';
import type { LevelTerrain } from '../../../../services/gamestudio/schema';
import { CollisionWorld } from '../collision';

/** The level's own ground under grid point (i, j), searching down from `fromY`. */
export type BaseAt = (i: number, j: number, fromY: number) => number | null;

const SINK = 0.06;
let fallbackMat: THREE.Material | null = null;
const fallback = () => (fallbackMat ??= new THREE.MeshStandardMaterial({ color: 0x5d5446, roughness: 0.95, metalness: 0 }));

/** Names of what the Studio adds to a level; the "level's own ground" leaves them out. */
const STUDIO_BITS = /^(instance:|studio-)/;

/**
 * A collision world over just the level's own ground: no placed pieces, paths or sculpt. Hills are raised on this,
 * so a hill next to a boulder doesn't climb on top of it.
 */
export function levelGround(group: THREE.Object3D, near?: THREE.Box3): CollisionWorld {
  const root = new THREE.Object3D();
  const box = new THREE.Box3();
  const walk = (o: THREE.Object3D, cb: (o: THREE.Object3D) => void) => {
    if (o !== group && STUDIO_BITS.test(o.name)) return;
    // only what lies over the sculpted area (Play knows it up front; building the whole level takes seconds)
    const m = o as THREE.Mesh;
    if (near && m.isMesh && !(m as unknown as THREE.InstancedMesh).isInstancedMesh && m.geometry) {
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      if (!box.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld).intersectsBox(near)) { for (const c of o.children) walk(c, cb); return; }
    }
    cb(o);
    for (const c of o.children) walk(c, cb);
  };
  root.traverse = (cb) => walk(group, cb);
  root.updateMatrixWorld = (force?: boolean) => group.updateMatrixWorld(force);
  root.userData = group.userData; // a level's height field (open worlds) rides along
  const cw = new CollisionWorld(root);
  cw.rebuild();
  return cw;
}

/** The material of the level's ground under (x, z): a hill wears the same floor. */
export function groundMaterialAt(group: THREE.Object3D, x: number, z: number, fromY: number): THREE.Material {
  const rc = new THREE.Raycaster(new THREE.Vector3(x, fromY, z), new THREE.Vector3(0, -1, 0), 0, 200);
  // plain meshes only (sprites need a camera to be hit), and none of the Studio's own
  const meshes: THREE.Object3D[] = [];
  const walk = (o: THREE.Object3D) => {
    if (o !== group && STUDIO_BITS.test(o.name)) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && m.visible && !(m as unknown as THREE.InstancedMesh).isInstancedMesh) {
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material;
      if (mat && !mat.transparent && !(mat as any).isMeshBasicMaterial) meshes.push(m);
    }
    for (const c of o.children) walk(c);
  };
  walk(group);
  const hits = rc.intersectObjects(meshes, false);
  const m = hits[0]?.object as THREE.Mesh | undefined;
  const mat = m && ((Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material);
  return mat ?? fallback();
}

/**
 * The mesh for the sculpted points: every grid cell touching a raised point, the raised points at their height and
 * the ring around them just under the ground. Returns null if nothing is sculpted.
 */
export function buildSculptMesh(heights: Map<string, number> | Record<string, number>, cell: number, baseAt: BaseAt, material: THREE.Material | null): THREE.Mesh | null {
  const H = heights instanceof Map ? heights : new Map(Object.entries(heights));
  if (!H.size) return null;
  // vertices: raised points plus their neighbours (the rim, sunk just under the ground)
  const vert = new Map<string, number>();
  const pos: number[] = [], uv: number[] = [];
  const addVert = (i: number, j: number, fromY: number) => {
    const k = key(i, j);
    if (vert.has(k)) return;
    const h = H.get(k);
    let y: number | null;
    if (h !== undefined) y = h;
    else { const g = baseAt(i, j, fromY); y = g === null ? null : g - SINK; }
    if (y === null) { vert.set(k, -1); return; }
    vert.set(k, pos.length / 3);
    pos.push(i * cell, y, j * cell);
    uv.push(i * cell * 0.25, j * cell * 0.25);
  };
  for (const [k, h] of H) {
    const [i, j] = parseKey(k);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) addVert(i + di, j + dj, h);
  }
  // cells: any with a raised corner (each raised point's four cells)
  const idx: number[] = [];
  const done = new Set<string>();
  for (const k of H.keys()) {
    const [i, j] = parseKey(k);
    for (const [ci, cj] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) {
      const ck = key(ci, cj);
      if (done.has(ck)) continue;
      done.add(ck);
      const a = vert.get(key(ci, cj)), b = vert.get(key(ci + 1, cj)), c = vert.get(key(ci, cj + 1)), d = vert.get(key(ci + 1, cj + 1));
      if (a === undefined || b === undefined || c === undefined || d === undefined || a < 0 || b < 0 || c < 0 || d < 0) continue;
      idx.push(a, c, b, b, c, d);
    }
  }
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, material ?? fallback());
  mesh.name = 'studio-sculpt';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Play: build the level's sculpted ground into its group as solid ground. Call before collision is built. */
export function addStudioTerrain(group: THREE.Object3D, terrain: LevelTerrain | undefined): THREE.Mesh | null {
  const entries = Object.entries(terrain?.heights ?? {});
  if (!terrain || !entries.length) return null;
  const cell = terrain.cell;
  const near = new THREE.Box3();
  for (const [k, h] of entries) { const [i, j] = parseKey(k); near.expandByPoint(new THREE.Vector3(i * cell, h, j * cell)); }
  near.expandByScalar(cell * 2);
  near.min.y = -Infinity; near.max.y = Infinity;
  group.updateMatrixWorld(true);
  const ground = levelGround(group, near);
  const baseAt: BaseAt = (i, j, fromY) => ground.groundAt(i * cell, j * cell, fromY + 0.5, 80);
  const [k0, h0] = entries[0];
  const [i0, j0] = parseKey(k0);
  const mesh = buildSculptMesh(terrain.heights, cell, baseAt, groundMaterialAt(group, i0 * cell, j0 * cell, h0 + 0.5));
  if (!mesh) return null;
  mesh.userData.collide = true;
  group.add(mesh);
  return mesh;
}
