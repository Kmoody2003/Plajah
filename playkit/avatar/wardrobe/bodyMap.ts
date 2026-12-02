/**
 * bodyMap.ts — what the wardrobe needs to know about a body on the Plajah body contract, per vertex.
 *
 * From the kit body's `_region` attribute (scripts/avatar/mh_export.py add_regions) and its skeleton:
 *   region  — skin, scalp, torso, pelvis, upper arm, forearm, hand, thigh, shin, foot, lips, nails, teeth, tongue, neck
 *   torsoH  — height through the trunk: 0 at the crotch, 1 at the base of the neck (waist ≈ 0.38, chest ≈ 0.7)
 *   armT    — along the arm: 0 at the shoulder joint, 1 at the wrist
 *   legT    — along the leg: 0 at the hip joint, 1 at the ankle
 *   front   — signed distance in front of the body's centre plane (metres, +Z)
 * Positions are the body's CURRENT shape (blend shapes applied) in its rest pose, so everything built from the map —
 * garments, hair, accessories — fits this exact body.
 */
import * as THREE from 'three';

export const REGION = {
  skin: 0, scalp: 1, torso: 2, pelvis: 3, upperArm: 4, forearm: 5, hand: 6, thigh: 7, shin: 8, foot: 9,
  lips: 10, nails: 11, teeth: 12, tongue: 13, neck: 14,
} as const;

export interface BodyMap {
  body: THREE.SkinnedMesh;
  count: number;
  /** current-shape rest positions (mesh space), flattened */
  pos: Float32Array;
  normal: Float32Array;
  region: Uint8Array;
  torsoH: Float32Array;
  armT: Float32Array;
  legT: Float32Array;
  index: ArrayLike<number>;
  /** rest-pose joint positions (mesh space) of the bones the wardrobe uses */
  joints: Record<string, THREE.Vector3>;
  /** a few head landmarks for hair, brows, beards, glasses and hats */
  head: { centre: THREE.Vector3; crown: number; eyeL: THREE.Vector3; eyeR: THREE.Vector3; noseZ: number; mouthY: number; chinY: number; earX: number; radius: number };
  boneIndex: (name: string) => number;
}

/** Current-shape rest position of vertex i (blend shapes applied, no skinning). */
export function shapedPositions(mesh: THREE.Mesh): Float32Array {
  const g = mesh.geometry;
  const base = g.getAttribute('position') as THREE.BufferAttribute;
  const out = new Float32Array(base.count * 3);
  for (let i = 0; i < base.count; i++) { out[i * 3] = base.getX(i); out[i * 3 + 1] = base.getY(i); out[i * 3 + 2] = base.getZ(i); }
  const morphs = g.morphAttributes.position ?? [];
  const inf = mesh.morphTargetInfluences ?? [];
  for (let k = 0; k < morphs.length; k++) {
    const w = inf[k];
    if (!w) continue;
    const m = morphs[k] as THREE.BufferAttribute;
    for (let i = 0; i < base.count; i++) { out[i * 3] += m.getX(i) * w; out[i * 3 + 1] += m.getY(i) * w; out[i * 3 + 2] += m.getZ(i) * w; }
  }
  return out;
}

export function buildBodyMap(body: THREE.SkinnedMesh): BodyMap {
  const g = body.geometry;
  const count = g.getAttribute('position').count;
  const pos = shapedPositions(body);
  const nAttr = g.getAttribute('normal') as THREE.BufferAttribute;
  const normal = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) { normal[i * 3] = nAttr.getX(i); normal[i * 3 + 1] = nAttr.getY(i); normal[i * 3 + 2] = nAttr.getZ(i); }
  const rAttr = (g.getAttribute('_region') ?? g.getAttribute('_REGION')) as THREE.BufferAttribute | undefined;
  const region = new Uint8Array(count);
  if (rAttr) for (let i = 0; i < count; i++) region[i] = Math.round(rAttr.getX(i));

  // joints: bone heads in mesh space (bind pose)
  const skel = body.skeleton;
  const inv = new THREE.Matrix4().copy(body.bindMatrix).invert();
  const joints: Record<string, THREE.Vector3> = {};
  skel.bones.forEach((b, i) => {
    const m = new THREE.Matrix4().copy(skel.boneInverses[i]).invert();           // bone's bind world matrix
    joints[b.name] = new THREE.Vector3().setFromMatrixPosition(m).applyMatrix4(inv);
  });
  const J = (n: string) => joints[n] ?? new THREE.Vector3();

  // trunk height: crotch (lowest pelvis vertex near the centre line) → neck base
  let crotchY = Infinity;
  for (let i = 0; i < count; i++) if (region[i] === REGION.pelvis && Math.abs(pos[i * 3]) < 0.03) crotchY = Math.min(crotchY, pos[i * 3 + 1]);
  if (!Number.isFinite(crotchY)) crotchY = J('hips').y - 0.12;
  const neckY = J('neck').y;
  const torsoH = new Float32Array(count), armT = new Float32Array(count), legT = new Float32Array(count);
  const along = (p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) => { const ab = b.clone().sub(a); return p.clone().sub(a).dot(ab) / ab.lengthSq(); };
  const p = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    p.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    torsoH[i] = (p.y - crotchY) / (neckY - crotchY);
    const side = p.x >= 0 ? 'left' : 'right';
    armT[i] = along(p, J(`${side}UpperArm`), J(`${side}Hand`));
    legT[i] = along(p, J(`${side}UpperLeg`), J(`${side}Foot`));
  }

  // head landmarks from the scalp, lips and eyes
  let crown = -Infinity, earX = 0, noseZ = -Infinity, lipsY = 0, lipsN = 0;
  const hc = new THREE.Vector3(); let hn = 0;
  for (let i = 0; i < count; i++) {
    const r = region[i], x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (r === REGION.scalp) { crown = Math.max(crown, y); hc.add(p.set(x, y, z)); hn++; }
    if (r === REGION.lips) { lipsY += y; lipsN++; }
    if ((r === REGION.skin || r === REGION.scalp) && y > neckY + 0.05) { earX = Math.max(earX, Math.abs(x)); noseZ = Math.max(noseZ, z); }
  }
  const eyeL = J('leftEye').clone(), eyeR = J('rightEye').clone();
  const mouthY = lipsN ? lipsY / lipsN : eyeL.y - 0.07;
  const centre = hn ? hc.divideScalar(hn) : J('head').clone().add(new THREE.Vector3(0, 0.08, 0));
  centre.y = (crown + eyeL.y) / 2 - 0.01;
  centre.z = eyeL.z - 0.06;
  const names = skel.bones.map((b) => b.name);
  return {
    body, count, pos, normal, region, torsoH, armT, legT, index: g.getIndex()!.array, joints,
    head: { centre, crown, eyeL, eyeR, noseZ, mouthY, chinY: mouthY - 0.05, earX, radius: Math.max(0.08, crown - centre.y) },
    boneIndex: (n) => names.indexOf(n),
  };
}
