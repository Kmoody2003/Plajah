/**
 * The people at the tables near you. From a booth the audience is an arm's length away, so the guests nearest the booths and the walker's way are the same characters as
 * the band (services/opus/orchestraAvatarCast.ts): each is dressed, seated and then taken as still geometry, and that one sitting is repeated at several tables. The rest
 * of a full house keeps the simple figure. No skeletons, no face or cloth work a frame.
 */
import * as THREE from 'three';
import { createPlaykitMusicianAvatar, pickOrchestraLook } from '../../../../services/opus/orchestraAvatarCast';
import { createSharedInstrumentGeos } from '../../../../services/opus/instrumentModels3D';
import { createClubMats } from '../../../../services/jazz/club/clubInstruments';

export interface Spot { x: number; z: number; ry: number; scale: number }
interface Sitting { parts: { geo: THREE.BufferGeometry; mat: THREE.Material | THREE.Material[] }[] }

/** who comes in, and how they sit: hands and feet in the chair's frame (+z ahead, +x to their left) */
const WHO: { slot: number; handL: [number, number, number]; handR: [number, number, number]; lean: number; turn: number; /** in their own clothes, not evening black */ own?: boolean }[] = [
  { slot: 12, handL: [0.13, 0.64, 0.24], handR: [-0.13, 0.64, 0.26], lean: 0.1, turn: 0.1 },
  { slot: 17, handL: [0.05, 0.66, 0.24], handR: [-0.04, 0.68, 0.26], lean: 0.04, turn: -0.14, own: true },
  { slot: 21, handL: [0.16, 0.63, 0.3], handR: [-0.02, 0.66, 0.24], lean: 0.14, turn: 0.06 },
  { slot: 26, handL: [0.03, 0.67, 0.25], handR: [-0.15, 0.63, 0.3], lean: 0.08, turn: -0.08 },
];

/** a mesh as it stands this moment, in `root`'s frame: skin and shape keys worked into the points */
function still(m: THREE.Mesh, root: THREE.Object3D): THREE.BufferGeometry {
  const src = m.geometry, n = src.getAttribute('position').count, g = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), sn = src.getAttribute('normal');
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(m.matrixWorld), v = new THREE.Vector3(), a = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(toRoot);
  const sk = (m as THREE.SkinnedMesh).isSkinnedMesh ? (m as THREE.SkinnedMesh) : null, si = src.getAttribute('skinIndex'), sw = src.getAttribute('skinWeight'), B = new THREE.Matrix4(), W = new THREE.Matrix4();
  sk?.skeleton.update();
  for (let i = 0; i < n; i++) {
    m.getVertexPosition(i, v); v.applyMatrix4(toRoot); pos.set([v.x, v.y, v.z], i * 3);
    if (!sn) continue; a.fromBufferAttribute(sn, i);
    if (sk) {
      const e = W.elements; e.fill(0);
      for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (!w) continue; B.fromArray(sk.skeleton.boneMatrices as Float32Array, si.getComponent(i, k) * 16); for (let j = 0; j < 16; j++) e[j] += B.elements[j] * w; }
      a.transformDirection(sk.bindMatrix).transformDirection(W).transformDirection(sk.bindMatrixInverse);
    }
    a.applyMatrix3(nm).normalize(); nor.set([a.x, a.y, a.z], i * 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  for (const k of Object.keys(src.attributes)) if (!/^(position|normal|tangent|skinIndex|skinWeight)$/.test(k) && !/^morph/.test(k)) g.setAttribute(k, src.getAttribute(k));
  if (src.index) g.setIndex(src.index); for (const q of src.groups) g.addGroup(q.start, q.count, q.materialIndex); g.setDrawRange(src.drawRange.start, src.drawRange.count);
  g.computeBoundingSphere(); return g;
}

const sat = new Map<number, Promise<Sitting | null>>();
let kit: { mats: ReturnType<typeof createClubMats>; geos: ReturnType<typeof createSharedInstrumentGeos> } | null = null;
function sitting(k: number): Promise<Sitting | null> {
  let p = sat.get(k); if (p) return p;
  p = (async () => {
    const w = WHO[k]; kit ??= { mats: createClubMats(undefined), geos: createSharedInstrumentGeos() };
    const av = await createPlaykitMusicianAvatar({ rigId: 'jzPiano', role: 'piano', seated: true, slotIndex: w.slot, isHero: false, mats: kit.mats, instrGeos: kit.geos, excludeHeadId: 'city-woman', outfit: w.own ? pickOrchestraLook(w.slot, 'city-woman').outfit : undefined });
    if (!av) return null;
    const root = new THREE.Vector3(), V = (q: [number, number, number]): THREE.Vector3 => new THREE.Vector3(...q), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
    av.container.updateMatrixWorld(true);
    av.poser.sit({ pelvis: new THREE.Vector3(0, 0.575, -0.03), handL: V(w.handL), handR: V(w.handR), footL: new THREE.Vector3(0.12, 0.08, 0.36), footR: new THREE.Vector3(-0.12, 0.08, 0.34), recline: w.lean }, root);
    av.poser.turn('neck', Y, w.turn * 0.5); av.poser.turn('head', Y, w.turn); av.poser.turn('head', X, -0.05);
    av.avatarScene.position.copy(root); av.face.expression = { mouthSmileLeft: 0.28, mouthSmileRight: 0.28 }; for (let i = 0; i < 6; i++) av.face.update(0.1);
    av.container.updateMatrixWorld(true);
    const parts: Sitting['parts'] = [];
    av.container.traverseVisible((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.geometry.getAttribute('position')?.count) parts.push({ geo: still(m, av.container), mat: m.material }); });
    return { parts };
  })().catch((e) => { console.warn('[apex] a guest did not arrive', e); return null; });
  sat.set(k, p); return p;
}

/** the guests for these seats, as one instanced figure a person; `breathe` is waited on between people. Null if none could be made. */
export async function seatGuests(spots: Spot[], breathe: () => Promise<void> = () => new Promise((r) => setTimeout(r, 40))): Promise<THREE.Group | null> {
  const g = new THREE.Group(); g.name = 'club-guests'; const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4();
  for (let k = 0; k < WHO.length; k++) {
    const mine = spots.filter((_, i) => i % WHO.length === k); if (!mine.length) continue;
    const s = await sitting(k); if (!s) return null;                                                          // all or none: a half-real house looks worse than a plain one
    for (const part of s.parts) {
      const im = new THREE.InstancedMesh(part.geo, part.mat as THREE.Material, mine.length); im.frustumCulled = false; im.castShadow = im.receiveShadow = false;
      mine.forEach((p, i) => im.setMatrixAt(i, M.compose(new THREE.Vector3(p.x, 0, p.z), q.setFromAxisAngle(up, p.ry), new THREE.Vector3(p.scale, p.scale, p.scale)))); g.add(im);
    }
    await breathe();
  }
  return g.children.length ? g : null;
}
