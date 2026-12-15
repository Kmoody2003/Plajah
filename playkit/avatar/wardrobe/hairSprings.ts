/**
 * hairSprings.ts — put hanging hair (long strand cards, locs, braids) on spring chains, the way game hair is rigged:
 * the strands are grouped into clumps around the head, each clump gets a short chain of bones down its hanging length,
 * and every hair vertex is reskinned to its clump's chain by how far down it hangs (the roots stay on the head). The
 * chains run on playkit SpringBones with the head, neck and shoulder capsules, so hair swings with a walk, a turn, a
 * stop or a jump, and settles.
 */
import * as THREE from 'three';
import type { BodyMap } from './bodyMap';
import type { SpringChainSpec } from '../../character/springBones';

export interface HairRig { bones: THREE.Bone[]; springs: SpringChainSpec[] }

const CLUMPS = 14, SEGS = 4;

/**
 * Rig the given hair meshes (skinned to the body skeleton, rigid on the head) onto clump chains.
 * `stiffness` 0 (loose, long hair) … 1 (heavy locs).
 */
export function rigHangingHair(map: BodyMap, meshes: THREE.SkinnedMesh[], stiffness = 0.4): HairRig | null {
  if (!meshes.length) return null;
  // Pin the entire crown, forehead hairline, temples, and rear half-up gather rigidly to the head bone:
  // only hair cascading below ear-lobe / nape level (`eyeL.y - 0.048`) swings on spring chains.
  const H = map.head, attachY = H.eyeL.y - 0.048;
  const head = map.body.skeleton.bones.find((b) => b.name === 'head');
  if (!head) return null;
  // how far down each vertex hangs, and which clump (azimuth round the head) it belongs to
  const all: Array<{ m: THREE.SkinnedMesh; i: number; t: number; c: number }> = [];
  let L = 0;
  const p = new THREE.Vector3();
  for (const m of meshes) {
    const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) { p.fromBufferAttribute(pos, i); L = Math.max(L, attachY - p.y); }
  }
  if (L < 0.06) return null;                                                      // nothing really hangs
  for (const m of meshes) {
    const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      if (p.y >= attachY) continue;                                               // rigid crown/temple/gather stays 100% locked on `head`
      const az = Math.atan2(p.x - H.centre.x, p.z - H.centre.z);
      const c = ((Math.round((az / (Math.PI * 2)) * CLUMPS) % CLUMPS) + CLUMPS) % CLUMPS;
      all.push({ m, i, t: Math.max(0, Math.min(1, (attachY - p.y) / L)), c });
    }
  }
  if (!all.length) return null;
  // each clump's chain follows the mean of its hair at SEGS+1 heights (straight down where a clump is empty)
  const bones: THREE.Bone[] = [];
  const springs: SpringChainSpec[] = [];
  const chainOf: THREE.Bone[][] = [];
  head.updateMatrixWorld(true);
  for (let c = 0; c < CLUMPS; c++) {
    const pts: THREE.Vector3[] = [];
    for (let j = 0; j <= SEGS; j++) {
      const tj = j / SEGS, acc = new THREE.Vector3(); let n = 0;
      for (const v of all) {
        if (v.c !== c || Math.abs(v.t - tj) > 0.6 / SEGS) continue;
        const pa = (v.m.geometry.getAttribute('position') as THREE.BufferAttribute);
        acc.add(p.fromBufferAttribute(pa, v.i)); n++;
      }
      if (n) pts.push(acc.divideScalar(n));
      else {
        const az = (c / CLUMPS) * Math.PI * 2, r = H.radius + 0.02;
        const base = new THREE.Vector3(H.centre.x + Math.sin(az) * r, attachY, H.centre.z + Math.cos(az) * r);
        pts.push(j === 0 ? base : pts[j - 1].clone().add(new THREE.Vector3(0, -L / SEGS, 0)));
      }
    }
    // Keep lower spring chain segments clear of the neck/head without inflating the root off the nape
    const shell = H.radius + 0.012;
    for (let j = 1; j < pts.length; j++) {
      const q = pts[j];
      if (q.y < H.chinY - 0.02) continue;
      const d = q.clone().sub(H.centre); const flat = new THREE.Vector3(d.x, d.y * 0.85, d.z);
      if (flat.length() < shell) q.copy(H.centre).add(flat.setLength(shell).setY(d.y));
    }
    // bones: root at the attach line under the head, one per segment, plus a tip
    const chain: THREE.Bone[] = [];
    let parent: THREE.Object3D = head;
    for (let j = 0; j <= SEGS; j++) {
      const b = new THREE.Bone(); b.name = `hairClump${c}_${j}`;
      parent.add(b); parent.updateMatrixWorld(true);
      b.position.copy(parent.worldToLocal(map.body.localToWorld(pts[j].clone())));
      b.updateMatrixWorld(true);
      chain.push(b); bones.push(b); parent = b;
    }
    chainOf.push(chain);
    springs.push({ bones: chain.slice(0, SEGS + 1).map((b) => b.name), stiffness: 10 + 18 * stiffness, drag: 0.2 + 0.1 * stiffness, gravity: 9.8, radius: 0.01, maxAngle: 22 + 18 * (1 - stiffness) });
  }
  // reskin: head for the roots, blending into the clump chain down the hanging length
  const bodyBones = map.body.skeleton.bones;
  const allBones = [...bodyBones, ...bones];
  const index = new Map(allBones.map((b, i) => [b, i] as const));
  const headI = index.get(head)!;
  for (const m of meshes) {
    const n = m.geometry.getAttribute('position').count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { si[i * 4] = headI; sw[i * 4] = 1; }
    m.geometry.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    m.geometry.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  }
  for (const v of all) {
    const si = v.m.geometry.getAttribute('skinIndex') as THREE.BufferAttribute, sw = v.m.geometry.getAttribute('skinWeight') as THREE.BufferAttribute;
    const chain = chainOf[v.c];
    const x = v.t * SEGS, j = Math.min(SEGS - 1, Math.floor(x)), f = x - j;
    if (v.t < 0.08) {                                     // the roots: head into the first chain bone
      const w = v.t / 0.08;
      si.setXYZW(v.i, headI, index.get(chain[0])!, 0, 0); sw.setXYZW(v.i, 1 - w, w, 0, 0);
    } else {
      si.setXYZW(v.i, index.get(chain[j])!, index.get(chain[j + 1])!, 0, 0); sw.setXYZW(v.i, 1 - f, f, 0, 0);
    }
  }
  for (const m of meshes) {
    allBones.forEach((b) => b.updateMatrixWorld(true));
    m.bind(new THREE.Skeleton(allBones, allBones.map((b) => new THREE.Matrix4().copy(b.matrixWorld).invert())), map.body.bindMatrix);
  }
  return { bones, springs };
}
