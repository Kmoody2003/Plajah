/**
 * forgeHeadMap.ts — the avatar rig's hair (and lashes) on a Character Forge model.
 *
 * The rig's groom (`argillaHair.ts` → `hairEngine.ts` curved cards, Marschner material, `hairSprings.ts` chains) is
 * built on a BodyMap: one skinned mesh with per-vertex regions and a few head landmarks. A Forge model has no such
 * body, but its head carries everything the groom reads: the face and the scalp as their own primitives
 * (`face_painted` / `scalp_painted`, one node), eye bones, and the portrait's 468 face landmarks in its extras.
 * `forgeHeadMap` merges those into a head-only BodyMap; `groomForgeModel` builds a catalog style on it, hides the
 * Forge's own strand cards, and returns the springs to step.
 */
import * as THREE from 'three';
import { REGION, type BodyMap } from './bodyMap';
import { HAIR_STYLES } from './hair';
import { buildArgillaHair } from './argillaHair';
import { defaultProfileForStyle, type HairSheetProfile } from './hairEngine';
import { rigHangingHair } from './hairSprings';
import type { SpringChainSpec } from '../../character/springBones';

const isFace = (m: THREE.Material | THREE.Material[]) => /^face(_painted)?$/.test((Array.isArray(m) ? m[0] : m)?.name ?? '');
const isScalp = (m: THREE.Material | THREE.Material[]) => /^scalp(_painted)?$/.test((Array.isArray(m) ? m[0] : m)?.name ?? '');

/** The Forge head's face and scalp meshes and its landmarks, or null when the model is not a Forge figure. */
function forgeHead(model: THREE.Object3D) {
  const skinned: THREE.SkinnedMesh[] = [];
  model.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned.push(o as THREE.SkinnedMesh); });
  const face = skinned.find((m) => isFace(m.material));
  const scalp = skinned.find((m) => isScalp(m.material)) ?? null;
  if (!face) return null;
  let n: THREE.Object3D | null = face; while (n && !n.userData.face?.landmarks) n = n.parent;
  const marks = n?.userData.face?.landmarks as number[] | undefined;
  return { face, scalp, marks };
}

/** A head-only BodyMap of a Forge model (face first, so the face's own vertex indices hold), or null. */
export function forgeHeadMap(model: THREE.Object3D): BodyMap | null {
  const h = forgeHead(model);
  if (!h) return null;
  const parts = [h.face, ...(h.scalp ? [h.scalp] : [])];
  let count = 0; for (const m of parts) count += m.geometry.getAttribute('position').count;
  const pos = new Float32Array(count * 3), normal = new Float32Array(count * 3), region = new Uint8Array(count);
  const index: number[] = [];
  let off = 0;
  for (const m of parts) {
    const g = m.geometry, P = g.getAttribute('position'), N = g.getAttribute('normal'), n = P.count;
    for (let i = 0; i < n; i++) {
      pos[(off + i) * 3] = P.getX(i); pos[(off + i) * 3 + 1] = P.getY(i); pos[(off + i) * 3 + 2] = P.getZ(i);
      if (N) { normal[(off + i) * 3] = N.getX(i); normal[(off + i) * 3 + 1] = N.getY(i); normal[(off + i) * 3 + 2] = N.getZ(i); }
      region[off + i] = m === h.scalp ? REGION.scalp : REGION.skin;
    }
    const I = g.getIndex();
    if (I) for (let k = 0; k < I.count; k++) index.push(I.getX(k) + off);
    else for (let k = 0; k < n; k++) index.push(k + off);
    off += n;
  }
  const body = h.face;
  const skel = body.skeleton;
  const inv = new THREE.Matrix4().copy(body.bindMatrix).invert();
  const joints: Record<string, THREE.Vector3> = {};
  skel.bones.forEach((b, i) => { joints[b.name] = new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().copy(skel.boneInverses[i]).invert()).applyMatrix4(inv); });

  // landmarks: MediaPipe's 468 (152 chin, 13/14 the lips' middle, 1 the nose tip, eye corners 33/133 and 362/263)
  const L = (k: number) => (h.marks ? new THREE.Vector3(h.marks[k * 3], h.marks[k * 3 + 1], h.marks[k * 3 + 2]) : null);
  let crown = -Infinity, earX = 0, sx = 0, sn = 0;
  for (let i = 0; i < count; i++) {
    if (region[i] === REGION.scalp) { crown = Math.max(crown, pos[i * 3 + 1]); sx += pos[i * 3]; sn++; }
    earX = Math.max(earX, Math.abs(pos[i * 3]));
  }
  if (!sn) { for (let i = 0; i < count; i++) crown = Math.max(crown, pos[i * 3 + 1]); }
  // the eyeballs' centres: the eye bones when the Forge made them, else 12 mm behind the lid corners' middle
  const lid = (a: number, b: number) => { const p = L(a), q = L(b); return p && q ? p.add(q).multiplyScalar(0.5).add(new THREE.Vector3(0, 0, -0.012)) : null; };
  const eyeL = joints.LeftEye?.clone() ?? lid(362, 263) ?? new THREE.Vector3(0.032, crown - 0.11, 0.07);
  const eyeR = joints.RightEye?.clone() ?? lid(33, 133) ?? new THREE.Vector3(-0.032, crown - 0.11, 0.07);
  const mouthY = L(13) && L(14) ? (L(13)!.y + L(14)!.y) / 2 : eyeL.y - 0.07;
  const chinY = L(152)?.y ?? mouthY - 0.05;
  const noseZ = L(1)?.z ?? eyeL.z + 0.03;
  const centre = new THREE.Vector3(sn ? sx / sn : 0, (crown + eyeL.y) / 2 - 0.01, eyeL.z - 0.06);
  const names = skel.bones.map((b) => b.name);
  const zero = new Float32Array(count);
  return {
    body, count, pos, normal, region, torsoH: zero, armT: zero, legT: zero, index, joints,
    head: { centre, crown, eyeL, eyeR, noseZ, mouthY, chinY, earX, radius: Math.max(0.08, crown - centre.y) },
    boneIndex: (n) => names.indexOf(n),
  };
}

export interface ForgeGroom {
  /** the rig's hair meshes, added beside the Forge head */
  meshes: THREE.Object3D[];
  /** spring chains for the hanging hair (bones already in the skeleton): step them with SpringBones */
  springs: SpringChainSpec[];
  map: BodyMap;
}

/**
 * Grow a catalog hairstyle (`HAIR_STYLES` id) on a Forge model with the avatar rig's groom, in place of the Forge's
 * own strand cards (hidden, kept for a fallback). The scalp keeps the art's painted hair under the full groom.
 */
export function groomForgeModel(model: THREE.Object3D, styleId: string, color: string, profile?: Partial<HairSheetProfile>): ForgeGroom | null {
  const style = HAIR_STYLES.find((s) => s.id === styleId);
  const map = style ? forgeHeadMap(model) : null;
  if (!style || !map) return null;
  const prof: HairSheetProfile = { ...defaultProfileForStyle(style, color), ...(profile ?? {}) };
  // not 'painted': that flag means the hair is already in a photographed head's picture and skips the swept scalp
  // cards. A Forge scalp is painted only as a base under the strands, so the whole groom is grown over it.
  const hair = buildArgillaHair(map, style, color, prof, false);
  if (!hair || !hair.meshes.length) return null;
  const body = map.body, parent = body.parent ?? model;
  for (const m of hair.meshes) {
    m.position.copy(body.position); m.quaternion.copy(body.quaternion); m.scale.copy(body.scale);
    parent.add(m);
  }
  // the Forge's own strand cards and cord give way to the groom
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || hair.meshes.includes(m)) return;
    const name = (Array.isArray(m.material) ? m.material[0] : m.material)?.name ?? '';
    if (name === 'hairCards') m.visible = false;
    // ...and the cord wrapped at its tie (silk or gold, up at the head; the waraji's silk thongs stay)
    if (/^(silk|gold)(_painted)?$/.test(name)) {
      m.geometry.computeBoundingBox();
      if ((m.geometry.boundingBox?.min.y ?? 0) > map.head.chinY - 0.05) m.visible = false;
    }
  });
  const springs: SpringChainSpec[] = [...hair.springs];
  const hanging = hair.meshes.filter((m) => m.name !== 'hair:tie' && m.name !== 'hair:scalp_tint' && (m as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh[];
  const rig = rigHangingHair(map, hanging, style.ponytail ? 0.24 : 0.28, style.ponytail
    ? { attachY: style.ponytail.at === 'crown' ? map.head.crown - 0.015 : map.head.eyeL.y - 0.025, ponytailZ: map.head.centre.z - map.head.radius * 0.55 }
    : {});
  if (rig) springs.push(...rig.springs);
  return { meshes: hair.meshes, springs, map };
}
