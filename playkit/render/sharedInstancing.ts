// playkit/render/sharedInstancing.ts
//
// One compiled shader for every InstancedMesh that uses the same material and vertex layout (WebGPURenderer).
//
// three r184 adds the mesh's own uuid to the shader key of every InstancedMesh (RenderObject.getMaterialCacheKey), because InstanceNode ties the
// built shader to the first mesh's instance buffers. A streamed world has thousands of instanced chunks, so it runs thousands of identical TSL
// builds (5-100 ms of CPU each). Measured in Apex on 2026-12-21: 2,700 draws a frame were waiting for a shader, 3 builds started per frame, and most
// of the city was missing for minutes.
//
// Here the instance attributes are looked up per mesh when a render object collects its vertex buffers, as geometry attributes already are. The
// built shader no longer belongs to one mesh, and the uuid can leave the key.
//
// Only meshes whose instances stand still in the world take part: static-usage matrices, or `mesh.userData.staticInstances = true` for a mesh that only
// re-packs which of its fixed instances are visible. Their motion vectors come from the camera alone. (three's previous-matrix buffer pairs instances by
// slot, so a re-packed list gave it the wrong building's position.) Instances that really move keep three's own path.
//
// Needs the matrices as vertex attributes, i.e. backend.capabilities.getUniformBufferLimit() returning 0; otherwise installSharedInstancing returns null.
import * as THREE from 'three/webgpu';
import { positionPrevious } from 'three/tsl';

type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const ON = Symbol('playkit.sharedInstancing');
const SHARED_ID = 'playkit-shared-instances';

export interface SharedInstancing { enabled: boolean; stats(): { meshes: number } }

/** can this object share its shader with other instanced meshes of the same material and layout? */
export function sharesInstancing(o: AnyObj): boolean {
  const m = o.instanceMatrix;
  if (o.isInstancedMesh !== true || !m || m.isInstancedBufferAttribute !== true || m.isStorageInstancedBufferAttribute === true) return false;
  if (o.instanceColor?.isStorageInstancedBufferAttribute === true || o.skeleton || Array.isArray(o.morphTargetInfluences) || o.morphTexture) return false;
  return o.userData?.staticInstances === true || (o.userData?.staticInstances !== false && m.usage === THREE.StaticDrawUsage);
}

/** `target` uploads exactly when `source` changes, with the source's update ranges */
function follow<T extends object>(target: T, source: AnyObj): T {
  Object.defineProperties(target, {
    version: { get: () => source.version, set: () => {}, configurable: true },
    updateRanges: { get: () => source.updateRanges, set: () => {}, configurable: true },
    clearUpdateRanges: { value: () => {}, configurable: true },     // the ranges belong to the source: its owner clears them
  });
  return target;
}

interface Own { matrix: object; color: object | null; columns: THREE.InterleavedBufferAttribute[]; colorAttr: THREE.InstancedBufferAttribute | null }
const owns = new WeakMap<object, Own>();

/** the mesh's own instance attributes: four matrix columns, and the colour when it has one */
export function instanceAttributes(mesh: AnyObj): Own {
  let own = owns.get(mesh);
  const im = mesh.instanceMatrix as THREE.InstancedBufferAttribute, ic = (mesh.instanceColor ?? null) as THREE.InstancedBufferAttribute | null;
  if (own && own.matrix === im && own.color === ic) return own;
  const buf = follow(new THREE.InstancedInterleavedBuffer(im.array as Float32Array, 16, 1), im);
  const columns = [0, 4, 8, 12].map((offset) => {
    const a = new THREE.InterleavedBufferAttribute(buf, 4, offset);
    (a as unknown as AnyObj).isInstancedBufferAttribute = true;
    return a;
  });
  own = { matrix: im, color: ic, columns, colorAttr: ic ? follow(new THREE.InstancedBufferAttribute(ic.array as Float32Array, 3), ic) : null };
  owns.set(mesh, own);
  return own;
}

/** which built buffers stand for "this mesh's matrices" / "this mesh's colours" */
const roles = new WeakMap<object, 'matrix' | 'color'>();

let nodePatched = false;
function patchInstanceNode(): void {
  if (nodePatched) return;
  nodePatched = true;
  const proto = THREE.InstanceNode.prototype as unknown as AnyObj;
  const setup = proto.setup, previous = proto.getPreviousInstancedPosition;
  const shared = (node: AnyObj, builder: AnyObj): boolean => builder.renderer?.[ON]?.enabled === true && !!node.instancedMesh && sharesInstancing(node.instancedMesh);
  proto.setup = function (this: AnyObj, builder: AnyObj) {
    const out = setup.call(this, builder);
    if (shared(this, builder)) {
      if (this.buffer) roles.set(this.buffer, 'matrix');
      if (this.bufferColor) roles.set(this.bufferColor, 'color');
      this.buffer = this.bufferColor = null;                       // nothing to update per frame: every mesh's own buffers follow its attributes
    }
    return out;
  };
  proto.getPreviousInstancedPosition = function (this: AnyObj, builder: AnyObj) {
    if (!shared(this, builder)) return previous.call(this, builder);
    return this.instanceMatrixNode.mul(positionPrevious).xyz;      // the instances stand still
  };
}

function patchRenderObject(proto: AnyObj): void {
  if (proto.__playkitShared) return;
  proto.__playkitShared = true;
  const key = proto.getMaterialCacheKey, attrs = proto.getAttributes;
  const on = (ro: AnyObj): boolean => ro.renderer?.[ON]?.enabled === true && sharesInstancing(ro.object);
  proto.getMaterialCacheKey = function (this: AnyObj) {
    if (!on(this)) return key.call(this);
    const o = this.object, uuid = o.uuid;
    o.uuid = SHARED_ID + (o.instanceColor ? '+color' : '');
    try { return key.call(this); } finally { o.uuid = uuid; }
  };
  proto.getAttributes = function (this: AnyObj) {
    if (this.attributes !== null || this.object.isInstancedMesh !== true) return attrs.call(this);
    const list = attrs.call(this) as AnyObj[];
    let own: Own | null = null;
    for (let i = 0; i < list.length; i++) {
      const a = list[i], role = roles.get(a.isInterleavedBufferAttribute ? a.data : a);
      if (!role) continue;
      own ??= instanceAttributes(this.object);
      list[i] = (role === 'matrix' ? own.columns[a.offset / 4] : own.colorAttr!) as unknown as AnyObj;
    }
    if (own) this.vertexBuffers = [...new Set(list.map((a) => (a.isInterleavedBufferAttribute ? a.data : a)))];
    return list;
  };
}

/** Call once, after renderer.init() and before the first world render. `enabled` must not change after that: built shaders carry the choice. */
export function installSharedInstancing(rendererIn: object): SharedInstancing | null {
  const renderer = rendererIn as AnyObj, objects = renderer._objects as AnyObj | undefined;
  if (renderer.backend?.isWebGPUBackend !== true || renderer.backend.capabilities?.getUniformBufferLimit?.() !== 0) return null;
  if (typeof objects?.createRenderObject !== 'function' || typeof THREE.InstanceNode?.prototype?.setup !== 'function') return null;
  let meshes = 0;
  const api: SharedInstancing = { enabled: true, stats: () => ({ meshes }) };
  (renderer as Record<symbol, unknown>)[ON] = api;
  patchInstanceNode();
  // three does not export RenderObject: take its prototype from the first one made
  const create = objects.createRenderObject;
  objects.createRenderObject = function (this: AnyObj, ...a: unknown[]) {
    const ro = create.apply(this, a) as AnyObj, proto = Object.getPrototypeOf(ro) as AnyObj;
    if (!proto.__playkitShared) { patchRenderObject(proto); ro.initialCacheKey = ro.getCacheKey(); }
    if (api.enabled && sharesInstancing(ro.object)) meshes++;
    return ro;
  };
  return api;
}
