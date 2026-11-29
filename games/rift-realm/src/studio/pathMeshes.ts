// Paths in Vesselbound: trails, roads, rivers and tracks drawn in the Game Studio, built as a strip laid on the
// ground. Shared by the World view (studioMain.ts) and Play (projectHook.ts) so a path looks the same in both.
// The strip is a surface only: it isn't added to collision, so it never changes where the player can walk.

import * as THREE from 'three/webgpu';
import { curve, ribbonEdges, PATH_DEFAULTS } from '../../../../services/gamestudio/paths';
import type { LevelPath, Vec3 } from '../../../../services/gamestudio/schema';

/** Height of the ground under (x, z), searching down from `fromY`; null if there is nothing. */
export type GroundAt = (x: number, z: number, fromY: number) => number | null;

const LIFT: Record<LevelPath['kind'], number> = { trail: 0.04, road: 0.05, river: 0.12, track: 0.06 };

function material(kind: LevelPath['kind']): THREE.Material {
  const color = PATH_DEFAULTS[kind].color;
  if (kind === 'river') return new THREE.MeshStandardMaterial({ color, roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.82, depthWrite: false, side: THREE.DoubleSide });
  return new THREE.MeshStandardMaterial({ color, roughness: kind === 'trail' ? 0.95 : 0.8, metalness: 0, side: THREE.DoubleSide });
}

/** The strip for one path, laid onto the ground edge by edge (so it follows slopes sideways too). */
export function buildPathMesh(path: Pick<LevelPath, 'id' | 'kind' | 'points' | 'closed' | 'width'>, groundAt?: GroundAt): THREE.Mesh {
  const samples = curve(path, 1);
  const { left, right } = ribbonEdges(samples, path.width, path.closed);
  const lift = LIFT[path.kind];
  const drop = (p: Vec3): Vec3 => {
    const y = groundAt?.(p[0], p[2], p[1] + 6);
    return [p[0], (y ?? p[1]) + lift, p[2]];
  };
  const n = samples.length;
  const pos = new Float32Array(n * 2 * 3);
  const uv = new Float32Array(n * 2 * 2);
  let along = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) along += Math.hypot(samples[i][0] - samples[i - 1][0], samples[i][2] - samples[i - 1][2]);
    const l = drop(left[i]), r = drop(right[i]);
    pos.set(l, i * 6); pos.set(r, i * 6 + 3);
    uv.set([0, along / path.width, 1, along / path.width], i * 4);
  }
  const idx: number[] = [];
  const segs = path.closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = i * 2, b = ((i + 1) % n) * 2;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material(path.kind));
  mesh.name = `path:${path.id}`;
  mesh.userData.pathId = path.id;
  mesh.userData.noCollide = true; // a surface to look at, not something to walk on or bump into
  mesh.receiveShadow = true;
  mesh.renderOrder = path.kind === 'river' ? 2 : 1;
  return mesh;
}
