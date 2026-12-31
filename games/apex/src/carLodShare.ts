// Car LOD helpers (scancar.ts):
// - screen-size LOD selection: THREE.LOD picks a level by camera distance only, so a replay's long trackside lens (FOV 12-34)
//   showed the 45 m level of a car that filled half the frame. The distance is scaled by the lens so a level is chosen by how big
//   the car is on screen; at the reference FOV it is the plain distance.
// - one glass / lamp classification shared by every level: each LOD file has its own triangles and UVs, so sorting each level on
//   its own texels made the far levels lose windows (glass painted as trim, with the generator's baked reflections in it).
//   The best level is sorted once; the others take the class of the nearest sorted triangle.
import * as THREE from 'three';

/** the FOV (deg) at which LOD distances are taken as they are: the chase camera's */
export const LOD_REF_FOV = 60;
const REF_HALF_TAN = Math.tan((LOD_REF_FOV * Math.PI) / 360);

/** camera distance scaled to the distance that would give the same on-screen size at the reference FOV */
export function screenSizeDistance(dist: number, fovDeg: number, zoom = 1): number {
  const f = Math.max(1, Math.min(170, fovDeg));
  return (dist / Math.max(1e-3, zoom)) * (Math.tan((f * Math.PI) / 360) / REF_HALF_TAN);
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
/** makes `lod` pick its level by screen size (FOV-aware) instead of raw distance; same hysteresis as THREE.LOD */
export function installScreenSizeLod(lod: THREE.LOD): THREE.LOD {
  lod.update = function update(this: THREE.LOD, camera: THREE.Camera): void {
    const levels = this.levels;
    if (levels.length <= 1) return;
    // a replay pins the hero level whatever the lens: userData.forceLevel (the index into levels, usually 0)
    const force = this.userData.forceLevel as number | undefined;
    if (force !== undefined && force >= 0) {
      const k = Math.min(levels.length - 1, force);
      for (let j = 0; j < levels.length; j++) {
        const show = j === k;
        const was = levels[j].object.visible;
        levels[j].object.visible = show;
        if (show && !was) levels[j].object.updateMatrixWorld(true);
      }
      (this as unknown as { _currentLevel: number })._currentLevel = k;
      return;
    }
    _v1.setFromMatrixPosition(camera.matrixWorld);
    _v2.setFromMatrixPosition(this.matrixWorld);
    const cam = camera as THREE.PerspectiveCamera;
    const distance = cam.isPerspectiveCamera ? screenSizeDistance(_v1.distanceTo(_v2), cam.fov, cam.zoom) : _v1.distanceTo(_v2) / ((camera as unknown as { zoom?: number }).zoom ?? 1);
    const was0 = levels[0].object.visible;
    levels[0].object.visible = true;
    let i = 1;
    for (; i < levels.length; i++) {
      let d = levels[i].distance;
      if (levels[i].object.visible) d -= d * levels[i].hysteresis;
      if (distance >= d) {
        const wasI = levels[i].object.visible;
        levels[i - 1].object.visible = false;
        levels[i].object.visible = true;
        if (!wasI) levels[i].object.updateMatrixWorld(true);
      } else break;
    }
    if (i === 1 && !was0) levels[0].object.updateMatrixWorld(true);
    (this as unknown as { _currentLevel: number })._currentLevel = i - 1;
    for (; i < levels.length; i++) levels[i].object.visible = false;
  };
  return lod;
}

/** triangle centroids of `geo` with their class (only classes > 0 are kept), bucketed on a grid for nearest lookups */
export interface TriClassIndex {
  cell: number;
  grid: Map<string, number[]>;   // cell -> flat [x, y, z, cls, ...]
  hasAny: boolean;
}

function triCount(geo: THREE.BufferGeometry): number {
  const pos = geo.getAttribute('position');
  return (geo.index ? geo.index.count : pos.count) / 3;
}

function centroid(geo: THREE.BufferGeometry, t: number, out: THREE.Vector3): THREE.Vector3 {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const idx = geo.index ? geo.index.array : null;
  out.set(0, 0, 0);
  for (let k = 0; k < 3; k++) {
    const i = idx ? idx[t * 3 + k] : t * 3 + k;
    out.x += pos.getX(i); out.y += pos.getY(i); out.z += pos.getZ(i);
  }
  return out.multiplyScalar(1 / 3);
}

export function buildTriClassIndex(geo: THREE.BufferGeometry, cls: Uint8Array, cell = 0.06): TriClassIndex {
  const grid = new Map<string, number[]>();
  const c = new THREE.Vector3();
  let hasAny = false;
  // every triangle goes in (class 0 too), so a far-level triangle takes "trim" when its nearest neighbour is trim
  for (let t = 0; t < cls.length; t++) {
    centroid(geo, t, c);
    const k = `${Math.floor(c.x / cell)},${Math.floor(c.y / cell)},${Math.floor(c.z / cell)}`;
    let l = grid.get(k);
    if (!l) grid.set(k, (l = []));
    l.push(c.x, c.y, c.z, cls[t]);
    if (cls[t] > 0) hasAny = true;
  }
  return { cell, grid, hasAny };
}

/**
 * the class of each triangle of `geo`, taken from the nearest triangle of the reference index (searched out to `maxR` m).
 * A triangle with no reference within reach falls back to `fallback` (its own texel classification) or 0.
 */
export function transferTriClass(geo: THREE.BufferGeometry, ref: TriClassIndex, maxR = 0.12, fallback?: Uint8Array | null): Uint8Array {
  const n = triCount(geo);
  const out = new Uint8Array(n);
  if (!ref.hasAny) { if (fallback) out.set(fallback.subarray(0, n)); return out; }
  const c = new THREE.Vector3();
  const reach = Math.max(1, Math.ceil(maxR / ref.cell));
  for (let t = 0; t < n; t++) {
    centroid(geo, t, c);
    const gx = Math.floor(c.x / ref.cell), gy = Math.floor(c.y / ref.cell), gz = Math.floor(c.z / ref.cell);
    let best = maxR * maxR, cls = -1;
    for (let r = 0; r <= reach && cls < 0; r++) {
      // search shells outward; stop at the first shell that holds a hit within maxR
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== r) continue;
        const l = ref.grid.get(`${gx + dx},${gy + dy},${gz + dz}`);
        if (!l) continue;
        for (let j = 0; j < l.length; j += 4) {
          const d2 = (l[j] - c.x) ** 2 + (l[j + 1] - c.y) ** 2 + (l[j + 2] - c.z) ** 2;
          if (d2 < best) { best = d2; cls = l[j + 3]; }
        }
      }
    }
    out[t] = cls >= 0 ? cls : (fallback?.[t] ?? 0);
  }
  return out;
}

/** pins every screen-size LOD under `root` to its best level (`on`), or hands them back to the screen-size pick */
export function forceHeroLod(root: THREE.Object3D, on: boolean): void {
  root.traverse((o) => {
    if (!(o as THREE.LOD).isLOD) return;
    if (on) o.userData.forceLevel = 0; else delete o.userData.forceLevel;
  });
}
