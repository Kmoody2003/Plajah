/**
 * headRefine.ts — put a denser Plajah head on a loaded contract body (three.js side of playkit/head/refineBody.ts).
 *
 * Call once on the body mesh right after it loads, before anything reads its vertices (the dresser, the body map,
 * the face tools). The head's triangles are replaced by the chosen detail level's; every attribute and every blend
 * shape is carried up; vertex ids the body already had are untouched. The plan stays on the geometry
 * (`headRefineOf`) for data that arrives later per cage vertex: a likeness, a face tint, a hair volume.
 */
import * as THREE from 'three';
import { planHeadRefine, upsampleOnBody, type HeadRefinePlan } from '../head/refineBody';
import { smoothNormals } from '../head/subdiv';
import { REGION } from './wardrobe/bodyMap';
import { addCorrective, decodeCorrective, type RigCorrectives } from '../head/rigCorrectives';
import rigCorrectives from '../head/rigCorrectives.json';

export function headRefineOf(g: THREE.BufferGeometry): HeadRefinePlan | null {
  return (g.userData.headRefine as HeadRefinePlan | undefined) ?? null;
}

function read(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, n: number, out: Float32Array | Uint16Array | Uint8Array): typeof out {
  const size = attr.itemSize;
  for (let i = 0; i < n; i++) for (let c = 0; c < size; c++) out[i * size + c] = attr.getComponent(i, c);
  return out;
}

/**
 * Widen the face channels by what the expression clips taught the rig (playkit/head/rigCorrectives.ts): each
 * channel's corrective is added to its blend shape. Once per geometry; refineHead does it before it reads the shapes.
 */
export function applyRigCorrectives(body: THREE.Mesh): void { const job = correctiveSteps(body); while (!job.next().done) { /* all at once */ } }
function* correctiveSteps(body: THREE.Mesh): Generator<void, void> {
  const g = body.geometry, dict = body.morphTargetDictionary, shapes = g.morphAttributes.position;
  if (g.userData.rigCorrectives || !dict || !shapes) return;
  const rc = rigCorrectives as RigCorrectives;
  for (const [name, c] of Object.entries(rc.channels)) {
    const attr = shapes[dict[name]] as THREE.BufferAttribute | undefined;
    if (!attr || attr.itemSize !== 3 || !(attr.array instanceof Float32Array)) continue;
    addCorrective(attr.array, decodeCorrective(c, rc.step));
    attr.needsUpdate = true; yield;
  }
  g.userData.rigCorrectives = true;
}

/** Refine the head of `body` to `level` (1 = game, 2 = high). Returns the plan, or null if the body has no head rig. */
export function refineHead(body: THREE.SkinnedMesh, level = 1): HeadRefinePlan | null {
  const job = refineHeadSteps(body, level); for (;;) { const s = job.next(); if (s.done) return s.value; }
}
/** The same in small steps, for a page that is on screen meanwhile (0.7 s in one go). Nothing may use the body until the last one. */
export function* refineHeadSteps(body: THREE.SkinnedMesh, level = 1): Generator<void, HeadRefinePlan | null> {
  const g = body.geometry;
  if (g.userData.headRefine) return g.userData.headRefine as HeadRefinePlan;
  yield* correctiveSteps(body);
  const pos = g.getAttribute('position'), n = pos.count, idx = g.getIndex();
  const regionAttr = g.getAttribute('_region') ?? g.getAttribute('_REGION');
  const si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), uv = g.getAttribute('uv');
  if (!idx || !regionAttr || !si || !sw || !uv || !body.skeleton) return null;
  const src = {
    position: read(pos, n, new Float32Array(n * 3)) as Float32Array, index: Uint32Array.from(idx.array as ArrayLike<number>),
    uv: read(uv, n, new Float32Array(n * 2)) as Float32Array, region: Uint8Array.from({ length: n }, (_, i) => Math.round(regionAttr.getX(i))),
    skinIndex: read(si, n, new Uint16Array(n * 4)) as Uint16Array, skinWeight: read(sw, n, new Float32Array(n * 4)) as Float32Array,
    boneNames: body.skeleton.bones.map((b) => b.name),
  };
  let plan: HeadRefinePlan;
  try { plan = planHeadRefine(src, { level, hold: [REGION.teeth, REGION.tongue] }); } catch (e) { console.warn('[head] not refined:', e); return null; }
  yield;
  const N = plan.count, H = plan.head, nHead = plan.bodyId.length, nCage = plan.cage.bodyVertex.length;

  for (const name of Object.keys(g.attributes)) {
    const a = g.getAttribute(name) as THREE.BufferAttribute, size = a.itemSize;
    const ints = name === 'skinIndex';
    const arr = ints ? new Uint16Array(N * size) : new Float32Array(N * size);
    read(a, n, arr);
    if (name === 'position') for (let i = 0; i < nHead; i++) arr.set(H.position.subarray(i * 3, i * 3 + 3), plan.bodyId[i] * 3);
    else if (name === 'uv') for (let i = nCage; i < nHead; i++) arr.set(H.uv.subarray(i * 2, i * 2 + 2), plan.bodyId[i] * 2);
    else if (name === 'skinIndex') for (let i = nCage; i < nHead; i++) arr.set(H.skinIndex.subarray(i * 4, i * 4 + 4), plan.bodyId[i] * 4);
    else if (name === 'skinWeight') for (let i = nCage; i < nHead; i++) arr.set(H.skinWeight.subarray(i * 4, i * 4 + 4), plan.bodyId[i] * 4);
    else if (name === '_region' || name === '_REGION') for (let i = nCage; i < nHead; i++) arr[plan.bodyId[i]] = H.region[i];
    else for (let k = 0; k < N - n; k++) {             // anything else (normals for now, colours, a second UV): its parents' mean
      const p = plan.parents[k * 2] * size, q = plan.parents[k * 2 + 1] * size, o = (n + k) * size;
      for (let c = 0; c < size; c++) arr[o + c] = (arr[p + c] + arr[q + c]) / 2;
    }
    g.setAttribute(name, new THREE.BufferAttribute(arr, size)); yield;
  }
  // normals of the refined head from its own surface; the cut keeps the body's, so the shading runs on across it
  const hn = smoothNormals(H.position, H.index), na = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (na) for (let i = 0; i < nHead; i++) if (!H.pinned[i]) na.setXYZ(plan.bodyId[i], hn[i * 3], hn[i * 3 + 1], hn[i * 3 + 2]);

  // blend shapes: deltas are smooth like the surface
  const morphs = g.morphAttributes as Record<string, Array<THREE.BufferAttribute | THREE.InterleavedBufferAttribute>>;
  for (const key of Object.keys(morphs)) {
    const made: THREE.BufferAttribute[] = [];
    for (const m of morphs[key]) {
      const size = m.itemSize, arr = new Float32Array(N * size);
      read(m as THREE.BufferAttribute, n, arr);
      if (key === 'position') upsampleOnBody(plan, arr, size);
      else for (let k = 0; k < N - n; k++) { const p = plan.parents[k * 2] * size, q = plan.parents[k * 2 + 1] * size, o = (n + k) * size; for (let c = 0; c < size; c++) arr[o + c] = (arr[p + c] + arr[q + c]) / 2; }
      const out = new THREE.BufferAttribute(arr, size); out.name = m.name;
      made.push(out); yield;
    }
    morphs[key] = made;
  }
  g.setIndex(new THREE.BufferAttribute(plan.index, 1));
  g.userData.headRefine = plan;
  g.boundingSphere = null; g.boundingBox = null;
  return plan;
}
