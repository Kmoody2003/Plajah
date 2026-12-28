// playkit/character/livingCast.ts
// Living skin, clear eyes and lit hair for a cast of exported figures.
//
// A figure exported for a game (rigRuntime.ts) keeps its shapes and its painted face, but not the skin's own data: where on the face each point is, how big the
// eyeball is, what colour light takes in the hair. Those are worked out here once from the figure itself, when its file is loaded and before anything is cloned
// from it. And a game has many figures at once, so all of them share ONE skin shader, one for eyes and one for hair: each figure's own numbers travel on its
// meshes (`userData.living`), which a clone copies. Without that every spawned figure would build its shaders anew, in the middle of play.
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { faceFade } from '../avatar/faceFade';
import { getAaaHairAtlas } from '../avatar/wardrobe/hairEngine';
import { domeOf } from './eyeOptics';
import { eyeShadePoint, livingEyeMaterial, livingHairMaterial, livingSkinMaterial, sharingShader, woundAgainst, type LivingPart } from './livingSkin';

type Phys = THREE.MeshPhysicalMaterial;
/** the drawn eye's ball, mm (eyeOptics.ts): a smaller ball keeps its iris' real size */
const kinds = new Map<string, THREE.MeshPhysicalNodeMaterial>();
const kind = (key: string, make: () => THREE.MeshPhysicalNodeMaterial): THREE.MeshPhysicalNodeMaterial => { let m = kinds.get(key); if (!m) kinds.set(key, m = make()); return m; };

/** `m`'s own points → the figure as it stands at rest, metres, through the bone called `bone` */
function toRest(m: THREE.SkinnedMesh, bone: string, into = new THREE.Matrix4()): THREE.Matrix4 | null {
  const i = m.skeleton.bones.findIndex((b) => b.name === bone); if (i < 0) return null;
  return into.copy(m.skeleton.bones[i].matrixWorld).multiply(m.skeleton.boneInverses[i]).multiply(m.bindMatrix);
}
export interface FaceFrame { midX: number; eyeY: number; half: number; tall: number; chinY: number; midZ: number }
/** the face's frame from its two eyeballs; `shape` is the face's half eye distance to eye-to-mouth height as the figure was made (its material's faceMm) */
export function faceFrameOf(left: THREE.Box3, right: THREE.Box3, shape: [number, number], headBack: number, headFront: number): FaceFrame {
  const a = left.getCenter(new THREE.Vector3()), b = right.getCenter(new THREE.Vector3()), half = Math.max(0.01, Math.abs(a.x - b.x) / 2), tall = half * (shape[1] / Math.max(1, shape[0])), eyeY = (a.y + b.y) / 2;
  return { midX: (a.x + b.x) / 2, eyeY, half, tall, chinY: eyeY - tall * 1.62, midZ: (headBack + headFront) / 2 };
}
/** where on the face each point is: x in half eye distances, y in eye-to-mouth heights, z how much it is face at all (skinMaterial.ts faceCoords) */
export function faceCoordsOf(P: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, M: THREE.Matrix4, f: FaceFrame | null): Float32Array {
  const out = new Float32Array(P.count * 3), v = new THREE.Vector3(); if (!f) return out;
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i).applyMatrix4(M); const x = v.x - f.midX;
    out[i * 3] = x / f.half; out[i * 3 + 1] = (v.y - f.eyeY) / f.tall; out[i * 3 + 2] = Math.abs(x) < f.half * 4 ? faceFade(v.y - f.chinY, v.z - f.midZ) : 0;
  }
  return out;
}
/** the parts of a mesh that share no point with each other: which part each point is in */
function partsOf(index: THREE.BufferAttribute, count: number): Int32Array {
  const up = new Int32Array(count).map((_, i) => i), top = (i: number): number => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let t = 0; t < index.count; t += 3) { const a = top(index.getX(t)); up[top(index.getX(t + 1))] = a; up[top(index.getX(t + 2))] = a; }
  for (let i = 0; i < count; i++) up[i] = top(i);
  return up;
}
/**
 * Behind each eye the head has a pocket, a patch of its own joined to the edge of the lids by one strip of long triangles. On a remodelled head that strip lay in
 * front of the ball: flesh where the white of the eye should be, and an iris cut off square (2026-12-27). The pocket goes to the back of the ball; the
 * lids' lining then dives behind the ball's front and the lids stay as they are. `eyes`: the balls' centres and radii at rest, metres. Returns how many points moved.
 */
export function tuckSockets(g: THREE.BufferGeometry, M: THREE.Matrix4, eyes: { at: THREE.Vector3; r: number }[]): number {
  const P = g.getAttribute('position'), n = P.count; if (!g.index) return 0;
  const at = new Float32Array(n * 3), v = new THREE.Vector3(); for (let i = 0; i < n; i++) v.fromBufferAttribute(P, i).applyMatrix4(M).toArray(at, i * 3);
  const part = partsOf(g.index, n), boxes = new Map<number, THREE.Box3>(); for (let i = 0; i < n; i++) { let b = boxes.get(part[i]); if (!b) boxes.set(part[i], b = new THREE.Box3()); b.expandByPoint(v.fromArray(at, i * 3)); }
  const key = (i: number): string => `${Math.round(at[i * 3] * 5e4)},${Math.round(at[i * 3 + 1] * 5e4)},${Math.round(at[i * 3 + 2] * 5e4)}`;
  const to = new Map<string, THREE.Vector3>();
  for (const e of eyes) {
    // one patch of its own, all of it about the ball. A head cut up otherwise (lids in many pieces) is left as it is
    const mine = [...boxes].filter(([, b]) => b.distanceToPoint(e.at) < e.r && b.getSize(v).length() < e.r * 5).map(([k]) => k); if (mine.length !== 1) continue;
    const pocket = new Set<string>(), ring = new Map<string, THREE.Vector3>(); for (let i = 0; i < n; i++) if (part[i] === mine[0]) pocket.add(key(i));
    // the lids' lining ends in the one row of points next to the pocket
    for (let t = 0; t < g.index.count; t += 3) { const q = [0, 1, 2].map((k) => g.index!.getX(t + k)); if (q.some((i) => pocket.has(key(i)))) for (const i of q) if (!pocket.has(key(i))) ring.set(key(i), new THREE.Vector3().fromArray(at, i * 3).sub(e.at)); }
    if (!ring.size) continue; const mid = [...ring.values()].reduce((o, p) => o.add(p), new THREE.Vector3()).divideScalar(ring.size);
    const deep = (p: THREE.Vector3, r: number): THREE.Vector3 => { const x = p.x - mid.x, y = p.y - mid.y, k = r / (Math.hypot(x, y) || 1e-6); return new THREE.Vector3(x * k, y * k, -0.6 * e.r).add(e.at); };
    // and at the outer corner in a few points of the row after it: those that lie far deeper than the lid beside them
    const about = e.r * 2.2, near = (i: number): boolean => Math.abs(at[i * 3] - e.at.x) < about && Math.abs(at[i * 3 + 1] - e.at.y) < about && at[i * 3 + 2] > e.at.z, sunk = new Map<string, THREE.Vector3>(), beside = new Set<string>();
    for (let t = 0; t < g.index.count; t += 3) { const k = [0, 1, 2].map((j) => key(g.index!.getX(t + j))); if (k.some((x) => ring.has(x))) for (const x of k) beside.add(x); }
    for (let t = 0; t < g.index.count; t += 3) {
      const q = [g.index.getX(t), g.index.getX(t + 1), g.index.getX(t + 2)]; if (!q.every(near)) continue; const k = q.map(key), p = q.map((i) => new THREE.Vector3().fromArray(at, i * 3).sub(e.at)), far = Math.max(...p.map((x) => x.length()));
      for (let j = 0; j < 3; j++) if (!pocket.has(k[j]) && !ring.has(k[j]) && beside.has(k[j]) && p[j].length() < 0.88 * far) sunk.set(k[j], p[j]);
    }
    for (const [k, p] of [...ring, ...sunk]) to.set(k, deep(p, e.r * 0.74));
    for (let i = 0; i < n; i++) if (pocket.has(key(i))) { v.fromArray(at, i * 3).sub(e.at); to.set(key(i), deep(v, e.r * 0.7 * Math.min(1, Math.hypot(v.x - mid.x, v.y - mid.y) / e.r))); }
  }
  if (!to.size) return 0;
  const out = new Float32Array(n * 3), back = M.clone().invert(); let moved = 0;
  for (let i = 0; i < n; i++) { const t = to.get(key(i)); if (t) { v.copy(t).applyMatrix4(back); moved++; } else v.fromBufferAttribute(P, i); v.toArray(out, i * 3); }
  g.setAttribute('position', new THREE.BufferAttribute(out, 3)); return moved;
}
const hex = (v: unknown, or: number): number => (typeof v === 'number' ? v : (v as THREE.Color | undefined)?.isColor ? (v as THREE.Color).getHex() : or);

/**
 * Bring a loaded figure's skin, eyes and hair to life, in place. For a figure of the avatar rig (`Body_head`, `EyeLeft_head`, …), at rest as loaded, before it
 * is cloned. Returns what it found.
 */
export function livingFigure(root: THREE.Object3D): { skin: number; eyes: number; hair: number } {
  const n = { skin: 0, eyes: 0, hair: 0 }, all: THREE.SkinnedMesh[] = [], M = new THREE.Matrix4(), v = new THREE.Vector3();
  root.updateWorldMatrix(true, true);
  root.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh && !Array.isArray(m.material) && !(m.material as { isNodeMaterial?: boolean }).isNodeMaterial) all.push(m); });
  const head = all.find((m) => m.name === 'Body_head'), balls = all.filter((m) => /^Eye(Left|Right)/.test(m.name) && (m.material as Phys).map);
  if (!head || balls.length !== 2) return n;
  const boxOf = (m: THREE.SkinnedMesh): THREE.Box3 | null => { if (!toRest(m, 'Head', M)) return null; const b = new THREE.Box3(), P = m.geometry.getAttribute('position'); for (let i = 0; i < P.count; i++) b.expandByPoint(v.fromBufferAttribute(P, i).applyMatrix4(M)); return b; };
  const boxes = balls.map(boxOf), whole = boxOf(head); if (!boxes[0] || !boxes[1] || !whole) return n;
  const was = ((head.material as Phys).userData.faceMm as { value?: { x: number; y: number } } | undefined)?.value, f = faceFrameOf(boxes[0], boxes[1], was ? [was.x, was.y] : [32, 65], whole.min.z, whole.max.z);
  const unit = (m: THREE.SkinnedMesh): number => (toRest(m, 'Head', M) ? v.setFromMatrixScale(M).x : 1);

  toRest(head, 'Head', M); tuckSockets(head.geometry, M, boxes.map((b) => ({ at: b!.getCenter(new THREE.Vector3()), r: (b!.max.y - b!.min.y) / 2 })));

  // skin: the head, and whatever else of the body was skin when it was exported (cloth keeps no wet film and no down)
  for (const m of all) {
    const src = m.material as Phys; if (!/^Body/.test(m.name) || !(src.clearcoat > 0 && src.sheen > 0) || !toRest(m, 'Head', M)) continue;
    m.geometry.setAttribute('faceCoord', new THREE.BufferAttribute(faceCoordsOf(m.geometry.getAttribute('position'), M, m === head ? f : null), 3));
    m.userData.living = { metre: unit(m), mm: [f.half * 1000, f.tall * 1000], wrinkle: [0, 0, 0, 0, 0, 0], blood: 0 } satisfies LivingPart;
    m.material = sharingShader(kind(`skin ${src.vertexColors}`, () => livingSkinMaterial(src, [32, 65], { perObject: true })), src); n.skin++;
  }
  balls.forEach((m, i) => {
    const src = m.material as Phys, size = boxes[i]!.getSize(v), mm = Math.max(size.x, size.y) * 500, e = domeOf(mm);
    m.userData.living = { metre: unit(m), gaze: [0, 0, 0, 1], ball: [mm, e.centre, e.plane] } satisfies LivingPart;
    m.material = sharingShader(kind('eye', () => {
      const eye = livingEyeMaterial(src, m, true), at = new THREE.Vector3();
      (eye as unknown as { receivedShadowPositionNode: unknown }).receivedShadowPositionNode = (uniform(at) as unknown as { onObjectUpdate(f: (x: { object: THREE.Mesh }) => THREE.Vector3): unknown }).onObjectUpdate(({ object }) => eyeShadePoint(object, at, 0.045 / ((object.userData.living as LivingPart | undefined)?.metre ?? 1)));
      return eye;
    }), src);
    Object.assign(m.material, { roughness: 0.08, clearcoat: 0.55, clearcoatRoughness: 0.025, specularIntensity: 0.12, envMapIntensity: 0.5 }); n.eyes++;
  });
  for (const m of all) {
    const src = m.material as Phys, ud = src.userData as { isAaaHair?: boolean; hairTrtColor?: { value?: unknown }; hairTtColor?: { value?: unknown } }; if (!ud.isAaaHair) continue;
    const against = woundAgainst(m.geometry); m.userData.living = { twice: hex(ud.hairTrtColor?.value, 0x523424), once: hex(ud.hairTtColor?.value, 0x6e4830) } satisfies LivingPart;
    m.material = sharingShader(kind(`hair ${against} ${src.vertexColors}`, () => {
      const plain = src.clone(); plain.userData = { isAaaHair: true, hairPropMap: { value: getAaaHairAtlas().propMap }, hairTrtColor: { value: new THREE.Color() }, hairTtColor: { value: new THREE.Color() } };
      return livingHairMaterial(plain, against, true);
    }), src);
    Object.assign(m.material, { sheen: 0, envMapIntensity: 0.8, specularIntensity: 0.45 }); n.hair++;
  }
  return n;
}
