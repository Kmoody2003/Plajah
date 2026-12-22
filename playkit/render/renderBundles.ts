// playkit/render/renderBundles.ts
//
// WebGPU render bundles for static world geometry (three r184 BundleGroup), made safe for a streamed, culled world.
//
// Why: Apex measured 2026-12-22 on an RTX 4070 laptop: ~50 µs of CPU per draw (three's per-object material key, node update, bindings, then the
// encoder calls), 2,500 draws a frame, 140 ms of CPU, 6 fps, while the GPU waited. A BundleGroup records its children's draws once into a
// GPURenderBundle and replays them each frame: only the uniforms that change are refreshed.
//
// Two gaps in three's replay are closed here:
//  - a replayed bundle refreshes node uniforms but not geometry buffers, so instance matrices or an indirect argument buffer written after the
//    recording would never upload. installRenderBundles() uploads them (Geometries.updateForRender, version-checked, cheap) for every replayed object.
//  - three's shadow pass draws every caster through one shared shadow material it adjusts per object (renderObjectFunction): a recorded bundle would
//    freeze those per-object choices. In a pass with a renderObjectFunction (shadows) a BundleGroup is drawn as a plain group.
//
// What may live in a bundle: objects whose draw never changes shape. Membership, visibility, material and castShadow are frozen at recording
// (set bundle.needsUpdate = true after changing them). Matrices of moving objects and instance counts must come from buffers, e.g. an InstancedMesh
// drawn indirectly (see makeIndirect) whose live instance count is written into its indirect arguments.
import * as THREE from 'three/webgpu';

type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const ON = '__playkitRenderBundles';

export interface RenderBundles { enabled: boolean }

/** patch the renderer once; returns null where bundles do nothing (WebGL backend, or a three without the hooks) */
export function installRenderBundles(rendererIn: object): RenderBundles | null {
  const renderer = rendererIn as AnyObj;
  if (renderer[ON]) return renderer[ON];
  const backend = renderer.backend as AnyObj | undefined;
  const origBundle = renderer._renderBundle as ((...a: unknown[]) => void) | undefined;
  const origProject = renderer._projectObject as ((...a: unknown[]) => void) | undefined;
  if (!backend?.isWebGPUBackend || typeof backend.beginBundle !== 'function' || typeof origBundle !== 'function' || typeof origProject !== 'function'
    || !renderer._bundles || !renderer._geometries) return null;
  const api: RenderBundles = { enabled: true };

  renderer._renderBundle = function (this: AnyObj, bundle: AnyObj, sceneRef: unknown, lightsNode: unknown) {
    origBundle.call(this, bundle, sceneRef, lightsNode);
    const data = this.backend.get(this._bundles.get(bundle.bundleGroup, bundle.camera, this._currentRenderContext)) as AnyObj;
    const ros = data.renderObjects as AnyObj[] | undefined;
    if (ros) for (let i = 0; i < ros.length; i++) this._geometries.updateForRender(ros[i]);   // instance matrices, indirect args (no-op when unchanged)
  };

  renderer._projectObject = function (this: AnyObj, object: AnyObj, camera: unknown, groupOrder: unknown, renderList: unknown, clippingContext: unknown) {
    if (object.isBundleGroup === true && (!api.enabled || this._renderObjectFunction !== null)) {
      object.isBundleGroup = false;                                   // drawn as a plain group in this pass (shadows), children walked as usual
      try { origProject.call(this, object, camera, groupOrder, renderList, clippingContext); } finally { object.isBundleGroup = true; }
      return;
    }
    origProject.call(this, object, camera, groupOrder, renderList, clippingContext);
  };

  renderer[ON] = api;
  return api;
}

/**
 * Give an InstancedMesh an indirect draw: its own geometry (sharing the source's buffers) with a 5-word argument buffer, so the instance count lives
 * on the GPU and a recorded bundle stays valid while culling changes it. Call setIndirectCount() instead of setting mesh.count; mesh.count stays at
 * the buffer's capacity. Single-material meshes without draw groups only; returns false (and changes nothing) otherwise.
 */
export function makeIndirect(mesh: THREE.InstancedMesh): boolean {
  const src = mesh.geometry;
  if (Array.isArray(mesh.material) || src.groups.length > 0 || (src as AnyObj).indirect) return false;
  const g = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src.attributes)) g.setAttribute(name, attr);
  if (src.index) g.setIndex(src.index);
  g.boundingSphere = src.boundingSphere; g.boundingBox = src.boundingBox;
  g.name = src.name;
  const args = new THREE.IndirectStorageBufferAttribute(new Uint32Array(5), 5);
  const indexed = !!src.index, n = indexed ? src.index!.count : src.attributes.position.count;
  const a = args.array as Uint32Array;
  a[0] = n;                                                            // indexCount | vertexCount
  a[1] = 0;                                                            // instanceCount: written by setIndirectCount
  (g as AnyObj).setIndirect(args);
  mesh.geometry = g;
  (mesh.userData as AnyObj).indirectArgs = args;
  return true;
}

/** the live instance count of a makeIndirect() mesh: uploads only when it changes */
export function setIndirectCount(mesh: THREE.InstancedMesh, count: number): void {
  const args = (mesh.userData as AnyObj).indirectArgs as THREE.BufferAttribute | undefined;
  if (!args) { mesh.count = count; return; }
  const a = args.array as Uint32Array;
  if (a[1] !== count) { a[1] = count; args.needsUpdate = true; }
}
