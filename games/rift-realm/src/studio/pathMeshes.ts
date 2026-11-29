// Paths in Vesselbound: trails, roads, rivers and tracks drawn in the Game Studio, built as a strip laid on the
// ground. Shared by the World view (studioMain.ts) and Play (projectHook.ts) so a path looks the same in both.
// The strip is a surface only: it isn't added to collision, so it never changes where the player can walk.

import * as THREE from 'three/webgpu';
import { curve, ribbonEdges, PATH_DEFAULTS } from '../../../../services/gamestudio/paths';
import type { LevelPath, Vec3 } from '../../../../services/gamestudio/schema';

/** Height of the ground under (x, z), searching down from `fromY`; null if there is nothing. */
export type GroundAt = (x: number, z: number, fromY: number) => number | null;

const LIFT: Record<LevelPath['kind'], number> = { trail: 0.06, road: 0.08, river: 0.15, track: 0.09 };

function material(kind: LevelPath['kind']): THREE.Material {
  const color = PATH_DEFAULTS[kind].color;
  if (kind === 'river') return new THREE.MeshStandardMaterial({ color, roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.82, depthWrite: false, side: THREE.DoubleSide });
  return new THREE.MeshStandardMaterial({ color, roughness: kind === 'trail' ? 0.95 : 0.8, metalness: 0, side: THREE.DoubleSide });
}

/**
 * Paths clear the grass they run over: the level's vegetation ground (if it has one) gets zero cover under each
 * path, a little wider than the path. The level's own cover is kept, so calling this again after paths change
 * (an edit, an undo) puts grass back where a path no longer runs. Returns how many grass texels were cleared.
 */
export function clearGrassAlong(root: THREE.Object3D, paths: LevelPath[]): number {
  const ground = root.getObjectByName('vegetation')?.userData.vegetation?.ground as
    | { bounds: { x0: number; z0: number; size: number; res: number }; cover: THREE.DataTexture } | null | undefined;
  if (!ground) return 0;
  const { x0, z0, size, res } = ground.bounds;
  const data = ground.cover.image.data as Uint8Array;
  const orig: Uint8Array = ground.cover.userData.coverOrig ?? (ground.cover.userData.coverOrig = data.slice());
  data.set(orig);
  const texel = size / res;
  let cleared = 0;
  for (const t of paths) {
    const half = t.width / 2 + 0.6, reach = Math.ceil(half / texel);
    for (const p of curve(t, Math.min(1, texel))) {
      const ci = Math.floor((p[0] - x0) / texel), cj = Math.floor((p[2] - z0) / texel);
      for (let j = cj - reach; j <= cj + reach; j++) for (let i = ci - reach; i <= ci + reach; i++) {
        if (i < 0 || j < 0 || i >= res || j >= res) continue;
        const x = x0 + (i + 0.5) * texel, z = z0 + (j + 0.5) * texel;
        if (Math.hypot(x - p[0], z - p[2]) > half) continue;
        const k = (i + j * res) * 4;
        if (data[k] | data[k + 1] | data[k + 2] | data[k + 3]) { data[k] = data[k + 1] = data[k + 2] = data[k + 3] = 0; cleared++; }
      }
    }
  }
  ground.cover.needsUpdate = true;
  return cleared;
}

/** The strip for one path, laid onto the ground edge by edge (so it follows slopes sideways too). */
export function buildPathMesh(path: Pick<LevelPath, 'id' | 'kind' | 'points' | 'closed' | 'width'>, groundAt?: GroundAt): THREE.Mesh {
  const samples = curve(path, 1);
  const { left, right } = ribbonEdges(samples, path.width, path.closed);
  const lift = LIFT[path.kind];
  // each slice across the path: the ground at its centre first, then every column near that height, so an edge
  // that runs past a rock, a mushroom or a wall stays on the ground instead of climbing on top of it
  const centreY = (p: Vec3) => groundAt?.(p[0], p[2], p[1] + 3) ?? p[1];
  const drop = (p: Vec3, cy: number): Vec3 => {
    const y = groundAt?.(p[0], p[2], cy + 1.5);
    const yy = y === null || y === undefined || y > cy + 1 || y < cy - 3 ? cy : y;
    return [p[0], yy + lift, p[2]];
  };
  const n = samples.length;
  // a few columns across, each laid on the ground, so a wide path follows a bumpy floor instead of cutting into it
  const cols = Math.min(10, Math.max(1, Math.ceil(path.width / 2.5)));
  const row = cols + 1;
  const pos = new Float32Array(n * row * 3);
  const uv = new Float32Array(n * row * 2);
  let along = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) along += Math.hypot(samples[i][0] - samples[i - 1][0], samples[i][2] - samples[i - 1][2]);
    const l = left[i], r = right[i];
    const cy = centreY(samples[i]);
    for (let j = 0; j <= cols; j++) {
      const u = j / cols;
      pos.set(drop([l[0] + (r[0] - l[0]) * u, l[1] + (r[1] - l[1]) * u, l[2] + (r[2] - l[2]) * u], cy), (i * row + j) * 3);
      uv.set([u, along / path.width], (i * row + j) * 2);
    }
  }
  const idx: number[] = [];
  const segs = path.closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = i * row, b = ((i + 1) % n) * row;
    for (let j = 0; j < cols; j++) idx.push(a + j, b + j, a + j + 1, a + j + 1, b + j, b + j + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material(path.kind));
  mesh.name = `path:${path.id}`;
  mesh.userData.pathId = path.id;
  mesh.userData.closed = path.closed;
  mesh.userData.row = row;
  mesh.userData.noCollide = true; // a surface to look at, not something to walk on or bump into
  mesh.receiveShadow = true;
  mesh.renderOrder = path.kind === 'river' ? 2 : 1;
  return mesh;
}
