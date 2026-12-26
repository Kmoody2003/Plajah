// townBatch.ts: the town's buildings drawn as one mesh a surface, not one a surface, builder and 120 m of town.
//
// Why: the harbour looking inland drew ~1,000 things a frame, a third of them these batches, and every draw costs the main
// thread the same however small it is. The builders keep making their own batches (collision and the light bake read those);
// here the ones that share a material and shadow flags are laid end to end, in order along the valley.
//
// What is off screen is still skipped: before each draw (the view's and each shadow cascade's) the draw range is set to run
// from the first batch that camera can see to the last. Batches between them that it cannot see cost the GPU a few vertices.
//
// Only still, opaque, world-space batches directly under a builder's group are taken; water, props, ramps, boats and the
// close-up relief stay as they are. A solid batch stays in the scene unseen, for the collision world, sharing the joined positions.
// Switches: ?notownbatch (off), ?nospeed (off), ?townab (keep both, eraclash3d.speed.town.set(false) shows the old ones).
import * as THREE from 'three/webgpu';

const params = new URLSearchParams(location.search);
const noop = THREE.Object3D.prototype.onBeforeRender;
const IDENTITY = new THREE.Matrix4();
type Span = { sphere: THREE.Sphere; start: number; end: number };

export const town = { before: 0, after: 0, set: (_on: boolean) => {} };

/** Frustum of the camera about to draw, worked out once a camera and frame position, not once a mesh. */
const frustum = new THREE.Frustum(), viewProj = new THREE.Matrix4(), lastViewProj = new THREE.Matrix4().makeScale(0, 0, 0);
function seenBy(cam: THREE.Camera) {
  viewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  if (!viewProj.equals(lastViewProj)) { lastViewProj.copy(viewProj); frustum.setFromProjectionMatrix(viewProj, cam.coordinateSystem, (cam as THREE.PerspectiveCamera).reversedDepth); }
  return frustum;
}

/** After the light bake and before the world is drawn: join the batches of `groups` and hang the result in `into`. */
export function joinTown(groups: THREE.Object3D[], into: THREE.Object3D) {
  if (params.has('nospeed') || params.has('notownbatch')) return;
  const ab = params.has('townab');
  into.updateMatrixWorld(true);
  const sets = new Map<string, THREE.Mesh[]>();
  for (const group of groups) for (const o of group.children) {
    const m = o as THREE.Mesh, g = m.geometry, mat = m.material as THREE.Material;
    if (!m.isMesh || !m.visible || m.children.length || (m as unknown as THREE.InstancedMesh).isInstancedMesh || Array.isArray(m.material)) continue;
    if (mat.transparent || m.onBeforeRender !== noop || !m.frustumCulled || !m.matrixWorld.equals(IDENTITY)) continue;
    if (g.index || g.groups.length || g.morphAttributes.position || g.drawRange.count !== Infinity) continue;
    const sig = Object.keys(g.attributes).sort().map((k) => { const a = g.attributes[k] as THREE.BufferAttribute; return `${k}:${a.array?.constructor.name}${a.itemSize}${a.normalized}`; }).join();
    if (/undefined/.test(sig) || Object.values(g.attributes).some((a) => (a as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute)) continue;
    const key = [mat.uuid, m.castShadow, m.receiveShadow, m.renderOrder, m.layers.mask, sig].join('|');
    (sets.get(key) ?? sets.set(key, []).get(key)!).push(m);
  }
  const out = new THREE.Group(); out.name = 'townBatch';
  const olds: THREE.Mesh[] = [];
  for (const list of sets.values()) {
    if (list.length < 2) continue;
    for (const m of list) if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    list.sort((a, b) => a.geometry.boundingSphere!.center.z - b.geometry.boundingSphere!.center.z);
    const g = new THREE.BufferGeometry(), total = list.reduce((n, m) => n + m.geometry.attributes.position.count, 0);
    for (const k of Object.keys(list[0].geometry.attributes)) {
      const a = list[0].geometry.attributes[k] as THREE.BufferAttribute;
      const array = new (a.array.constructor as new (n: number) => THREE.TypedArray)(total * a.itemSize);
      let at = 0;
      for (const m of list) { const s = m.geometry.attributes[k] as THREE.BufferAttribute; array.set(s.array.subarray(0, s.count * s.itemSize), at); at += s.count * s.itemSize; }
      g.setAttribute(k, new THREE.BufferAttribute(array, a.itemSize, a.normalized));
    }
    const spans: Span[] = [];
    let v = 0;
    const box = new THREE.Box3();
    for (const m of list) {
      const n = m.geometry.attributes.position.count;
      spans.push({ sphere: m.geometry.boundingSphere!.clone(), start: v, end: v + n });
      box.union(m.geometry.boundingBox ?? (m.geometry.computeBoundingBox(), m.geometry.boundingBox!));
      v += n;
    }
    g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const first = list[0], mesh = new THREE.Mesh(g, first.material);
    mesh.name = `town:${(first.material as THREE.Material).name || 'surface'}`;
    mesh.castShadow = first.castShadow; mesh.receiveShadow = first.receiveShadow; mesh.renderOrder = first.renderOrder; mesh.layers.mask = first.layers.mask;
    mesh.matrixAutoUpdate = false;
    mesh.userData.drawRangeCulls = true;   // the range set below only leaves out what is off screen (playkit/render/plajahScenery.ts)
    mesh.onBeforeRender = (_r, _s, cam) => {
      const f = seenBy(cam);
      let a = 0, b = spans.length - 1;
      while (a <= b && !f.intersectsSphere(spans[a].sphere)) a++;
      while (b > a && !f.intersectsSphere(spans[b].sphere)) b--;
      if (a > b) g.setDrawRange(0, 0); else g.setDrawRange(spans[a].start, spans[b].end - spans[a].start);
    };
    out.add(mesh);
    const pos = g.attributes.position.array as Float32Array;
    list.forEach((m, i) => {
      town.before++;
      if (ab) { olds.push(m); m.visible = false; return; }
      if (!m.userData.collide) { m.removeFromParent(); m.geometry.dispose(); return; }
      const only = new THREE.BufferGeometry();
      only.setAttribute('position', new THREE.BufferAttribute(pos.subarray(spans[i].start * 3, spans[i].end * 3), 3));
      only.boundingBox = m.geometry.boundingBox; only.boundingSphere = m.geometry.boundingSphere;
      m.geometry.dispose(); m.geometry = only; m.visible = false; m.castShadow = false;
    });
    town.after++;
  }
  into.add(out);
  town.set = (on) => { if (!ab) return; out.visible = on; for (const m of olds) m.visible = !on; };
}
