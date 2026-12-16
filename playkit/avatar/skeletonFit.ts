/**
 * skeletonFit.ts — move the skeleton with the body shape AND anatomical body sculpts.
 *
 * The kit body's sliders and sculpts are blend shapes; on their own they leave the joints where the neutral body
 * has them, so a tall, petite, broad-shouldered, curvy, or heavyweight body would bend outside its real joints.
 * `kit.json` carries how each `body_*` shape moves every bone head, and this module additionally propagates
 * anatomical body sculpt offsets (`shoulders`, `hips`, `neckLength`, `chest`, `belly`, `upperArms`, `thighs`)
 * into joint pivots before re-binding every skinned mesh.
 */
import * as THREE from 'three';
import { bodyShapeWeights } from './bodyKit';

export type BoneDeltas = Record<string, Record<string, [number, number, number]>>;

interface NeutralRest { pos: Map<string, THREE.Vector3>; head: Map<string, THREE.Vector3> }

const ARM_L = new Set(['leftUpperArm', 'leftLowerArm', 'leftHand', 'leftThumbMetacarpal', 'leftThumbProximal', 'leftThumbDistal', 'leftIndexProximal', 'leftIndexIntermediate', 'leftIndexDistal', 'leftMiddleProximal', 'leftMiddleIntermediate', 'leftMiddleDistal', 'leftRingProximal', 'leftRingIntermediate', 'leftRingDistal', 'leftLittleProximal', 'leftLittleIntermediate', 'leftLittleDistal']);
const ARM_R = new Set(['rightUpperArm', 'rightLowerArm', 'rightHand', 'rightThumbMetacarpal', 'rightThumbProximal', 'rightThumbDistal', 'rightIndexProximal', 'rightIndexIntermediate', 'rightIndexDistal', 'rightMiddleProximal', 'rightMiddleIntermediate', 'rightMiddleDistal', 'rightRingProximal', 'rightRingIntermediate', 'rightRingDistal', 'rightLittleProximal', 'rightLittleIntermediate', 'rightLittleDistal']);
const LEG_L = new Set(['leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes']);
const LEG_R = new Set(['rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes']);
const HEAD_GROUP = new Set(['head', 'jaw', 'leftEye', 'rightEye']);

/** Compute additional bone-head offset (metres, body root space) driven by body sculpt channels (`sculpt.ts`). */
export function sculptBoneDelta(boneName: string, sculpt?: Record<string, number> | null): [number, number, number] {
  if (!sculpt) return [0, 0, 0];
  let dx = 0, dy = 0, dz = 0;
  const sh = sculpt.shoulders ?? 0;
  const hp = sculpt.hips ?? 0;
  const nk = sculpt.neckLength ?? 0;
  const ua = sculpt.upperArms ?? 0;
  const th = sculpt.thighs ?? 0;
  const ch = sculpt.chest ?? 0;
  const bl = sculpt.belly ?? 0;

  if (boneName === 'leftShoulder') dx += sh * 0.010;
  else if (boneName === 'rightShoulder') dx -= sh * 0.010;
  else if (ARM_L.has(boneName)) {
    dx += sh * 0.028 + ua * 0.006;
    dz += ch * 0.004;
  } else if (ARM_R.has(boneName)) {
    dx -= sh * 0.028 + ua * 0.006;
    dz += ch * 0.004;
  } else if (LEG_L.has(boneName)) {
    const legScale = boneName === 'leftUpperLeg' ? 1.0 : boneName === 'leftLowerLeg' ? 0.55 : 0.25;
    dx += (hp * 0.020 + th * 0.006) * legScale;
  } else if (LEG_R.has(boneName)) {
    const legScale = boneName === 'rightUpperLeg' ? 1.0 : boneName === 'rightLowerLeg' ? 0.55 : 0.25;
    dx -= (hp * 0.020 + th * 0.006) * legScale;
  } else if (HEAD_GROUP.has(boneName)) {
    dy += nk * 0.016;
  } else if (boneName === 'spine') {
    dz += bl * 0.006;
  } else if (boneName === 'chest' || boneName === 'upperChest') {
    dz += ch * 0.005 + bl * 0.003;
  }
  return [dx, dy, dz];
}

export function fitSkeleton(
  scene: THREE.Object3D,
  sliders: Record<string, number>,
  deltas: BoneDeltas | null | undefined,
  sculpt?: Record<string, number> | null,
): void {
  if (!deltas && !sculpt) return;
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
    if (deltas) {
      for (const [shape, w] of Object.entries(weights)) {
        const d = deltas[shape]?.[b.name];
        if (d && w) want.add(new THREE.Vector3(d[0] * w, d[1] * w, d[2] * w));
      }
    }
    if (sculpt) {
      const [sx, sy, sz] = sculptBoneDelta(b.name, sculpt);
      if (sx || sy || sz) want.add(new THREE.Vector3(sx, sy, sz));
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
