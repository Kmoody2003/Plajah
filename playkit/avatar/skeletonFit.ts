/**
 * skeletonFit.ts — move the skeleton with the body shape. The kit body's sliders are blend shapes; on their own they
 * leave the joints where the neutral body has them, so a tall body would bend its knees too low. kit.json carries how
 * each body_* shape moves every bone head; this puts each bone where the shaped body's joint is and re-binds, so the
 * rest pose is unchanged and every joint pivots in the right place.
 */
import * as THREE from 'three';
import { bodyShapeWeights } from './bodyKit';

export type BoneDeltas = Record<string, Record<string, [number, number, number]>>;

interface NeutralRest { pos: Map<string, THREE.Vector3>; head: Map<string, THREE.Vector3> }

export function fitSkeleton(scene: THREE.Object3D, sliders: Record<string, number>, deltas: BoneDeltas | null | undefined): void {
  if (!deltas) return;
  const weights = bodyShapeWeights(sliders);
  const bones: THREE.Bone[] = [];
  scene.traverse((o) => { if ((o as THREE.Bone).isBone) bones.push(o as THREE.Bone); });   // parents come before children
  // bones added later (hair spring chains) are not part of the body: they ride their parents and are rebuilt with the hair
  const known = (b: THREE.Bone) => !scene.userData.neutralRest || (scene.userData.neutralRest as NeutralRest).pos.has(b.name);
  scene.updateMatrixWorld(true);
  let rest = scene.userData.neutralRest as NeutralRest | undefined;
  if (!rest || !(rest.pos instanceof Map)) {
    rest = { pos: new Map(), head: new Map() };
    for (const b of bones) {
      rest.pos.set(b.name, b.position.clone());
      rest.head.set(b.name, scene.worldToLocal(b.getWorldPosition(new THREE.Vector3())));
    }
    scene.userData.neutralRest = rest;
  }
  const body = bones.filter(known);
  for (const b of body) b.position.copy(rest.pos.get(b.name)!);
  scene.updateMatrixWorld(true);
  const want = new THREE.Vector3();
  for (const b of body) {
    want.copy(rest.head.get(b.name)!);
    for (const [shape, w] of Object.entries(weights)) {
      const d = deltas[shape]?.[b.name];
      if (d && w) want.add(new THREE.Vector3(d[0] * w, d[1] * w, d[2] * w));
    }
    if (b.parent) {
      const local = b.parent.worldToLocal(scene.localToWorld(want.clone()));
      b.position.copy(local);
    }
    b.updateMatrixWorld(true);
  }
  // re-bind every skinned mesh at this rest pose (fresh matrices: clones must not share them)
  scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    m.skeleton.boneInverses = m.skeleton.bones.map((bone) => new THREE.Matrix4().copy(bone.matrixWorld).invert());
    m.skeleton.update();
  });
}
