// playkit/render/sharedMorphs.ts
//
// One compiled shader for every clone of a mesh with blend shapes (WebGPURenderer).
//
// three r184 adds the mesh's own uuid to the shader key of every mesh with morph targets (RenderObject.getMaterialCacheKey), so each clone of a
// character builds its face, arms and tear lines again: 60-110 ms of CPU apiece. Era Clash 3D built the same skin 31 times in the first minute of
// the harbour (2026-12-23).
//
// The uuid is only needed when the built shader really belongs to one mesh. For relative shapes (all glTF files) it doesn't: MorphNode reads the
// influences from the object being drawn, as SkinningNode reads its bones, and its base influence is always 1. The shape data is a texture made from
// the morph attributes, and their ids are already in the key, so only clones that share those attributes share the shader. An instanced mesh, a
// morph texture, or absolute shapes (whose base influence is one mesh's own sum) keep three's key.
//
// One thing did belong to the first mesh drawn: three copies the influences into the uniform's own array once per render, so every clone wore the
// first one's expression. ReferenceNode runs per object, so the copy is made there.
import * as THREE from 'three/webgpu';

type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const SHARED_ID = 'playkit-shared-morphs';
const ON = Symbol('playkit.sharedMorphs');

export interface SharedMorphs { enabled: boolean }

export function sharesMorphs(o: AnyObj): boolean {
  return Array.isArray(o.morphTargetInfluences) && o.geometry?.morphTargetsRelative === true
    && !o.isInstancedMesh && !o.isBatchedMesh && !(o.count > 1) && !o.morphTexture;
}

function patch(proto: AnyObj): void {
  if (proto.__playkitSharedMorphs) return;
  proto.__playkitSharedMorphs = true;
  const key = proto.getMaterialCacheKey;
  proto.getMaterialCacheKey = function (this: AnyObj) {
    const o = this.object;
    if (this.renderer?.[ON]?.enabled !== true || !sharesMorphs(o)) return key.call(this);
    const uuid = o.uuid;
    o.uuid = SHARED_ID;
    try { return key.call(this); } finally { o.uuid = uuid; }
  };
}

let refPatched = false;
function patchReference(): void {
  if (refPatched) return;
  refPatched = true;
  const proto = THREE.ReferenceNode.prototype as unknown as AnyObj, set = proto.updateValue;
  proto.updateValue = function (this: AnyObj) {
    set.call(this);
    // `value` is null until the array node's own setup, which fills it
    if (this.property === 'morphTargetInfluences' && this.node?.isArrayBufferNode && this.node.value) this.node.update();
  };
}

/** Call once, after renderer.init() and before the first render. `enabled` must not change after that: built shaders carry the choice. */
export function installSharedMorphs(rendererIn: object): SharedMorphs | null {
  const renderer = rendererIn as AnyObj, objects = renderer._objects as AnyObj | undefined;
  if (typeof objects?.createRenderObject !== 'function' || typeof THREE.ReferenceNode?.prototype?.updateValue !== 'function') return null;
  const api: SharedMorphs = { enabled: true };
  (renderer as Record<symbol, unknown>)[ON] = api;
  patchReference();
  // three does not export RenderObject: take its prototype from the first one made
  const create = objects.createRenderObject;
  objects.createRenderObject = function (this: AnyObj, ...a: unknown[]) {
    const ro = create.apply(this, a) as AnyObj, proto = Object.getPrototypeOf(ro) as AnyObj;
    if (!proto.__playkitSharedMorphs) { patch(proto); ro.initialCacheKey = ro.getCacheKey(); }
    return ro;
  };
  return api;
}
