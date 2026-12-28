// playkit/render/shaderShare.ts
// One shader build for materials that differ only in numbers the shader reads at run time.
//
// three r184 looks a shader up by every number of its material, as "zero" or "not zero": a chrome trim (metalness 1) and a rubber seal (metalness 0) are
// two keys, though both make the same shader text and read the number from their own material. In an Apex race 145 of 327 builds came out letter for letter
// the same as an earlier one (2026-12-26), at about 35 ms each. Here those numbers, and the fixed-function settings the pipeline is keyed by separately, are
// left out of the lookup. Only for three's ordinary materials: a node material's own set-up code may read anything.
//
// And one build for a picture drawn at another depth of nesting. three keys a shader by its render context, and a context by its target's format, its outputs AND how
// deep inside other passes it is drawn. A warm-up asked for from the page and the draw inside the post chain differ in nothing but that last number, so about 125 of 757
// shaders were built once to warm them and once more to draw them. The depth never reaches the shader.
type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const LEFT_OUT = ['roughness', 'metalness', 'emissiveIntensity', 'envMapIntensity', 'aoMapIntensity', 'lightMapIntensity', 'bumpScale', 'displacementScale', 'displacementBias',
  'reflectivity', 'refractionRatio', 'clearcoatRoughness', 'specularIntensity', 'shininess', 'depthFunc', 'polygonOffset', 'polygonOffsetFactor', 'polygonOffsetUnits', 'shadowSide',
  'forceSinglePass', 'stencilWriteMask', 'stencilFunc', 'stencilRef', 'stencilFuncMask', 'stencilFail', 'stencilZFail', 'stencilZPass', 'stencilWrite', 'colorWrite', 'wireframeLinewidth'];
const getters = new Map<object, string[]>();

export interface ShaderShare { on: boolean; /** the shared key of a render object */ key(ro: object): unknown }

/** the key `ro`'s shader is looked up by: three's own, less what does not reach the shader. Undefined: three's own key, as it is */
export function sharedShaderKey(roIn: object, contextId?: number): unknown {
  const ro = roIn as AnyObj, m = ro.material as AnyObj | undefined;
  if (!m || typeof ro.getCacheKey !== 'function') return undefined;
  const view = Object.create(ro) as AnyObj;
  if (contextId !== undefined) Object.defineProperty(view, 'context', { value: Object.create(ro.context, { id: { value: contextId } }) });
  if (m.isNodeMaterial === true) {
    // a shadow pass's one material is changed for every caster: only the key taken as it was drawn is right
    return contextId === undefined || contextId === ro.context.id || m.isShadowPassMaterial === true || /^ShadowMaterial$/.test(m.name ?? '') ? undefined : view.getCacheKey();
  }
  const proto = Object.getPrototypeOf(m) as object, plain = Object.create(proto) as AnyObj;
  let own = getters.get(proto);
  if (!own) { own = LEFT_OUT.filter((k) => { for (let p: object | null = proto; p; p = Object.getPrototypeOf(p)) if (Object.getOwnPropertyDescriptor(p, k)?.get) return false; return true; }); getters.set(proto, own); }
  for (const k of Object.keys(m)) Object.defineProperty(plain, k, { value: m[k], enumerable: true, writable: true });
  for (const k of own) if (k in plain && Object.prototype.hasOwnProperty.call(plain, k)) plain[k] = 1;
  Object.defineProperty(view, 'material', { value: plain });
  return view.getCacheKey();
}

/** `renderer`: a WebGPURenderer after init(). A second call gives the first one's switch */
export function installShaderShare(renderer: object): ShaderShare | null {
  const nodes = (renderer as AnyObj)._nodes as AnyObj | undefined;
  if (!nodes || typeof nodes.getForRenderCacheKey !== 'function') return null;
  if (nodes.shaderShare) return nodes.shaderShare as ShaderShare;
  const own = nodes.getForRenderCacheKey as (ro: AnyObj) => unknown, kept = new WeakMap<object, unknown>();
  // the first context of a kind stands for the deeper ones; the screen itself is left as it is
  const first = new Map<string, number>(), standsFor = new WeakMap<object, number>(), contexts = (renderer as AnyObj)._renderContexts as AnyObj | undefined, get = contexts?.get;
  if (contexts && typeof get === 'function') contexts.get = function (this: AnyObj, rt: AnyObj | null = null, mrt: AnyObj | null = null, ...rest: unknown[]) {
    const c = get.call(this, rt, mrt, ...rest) as AnyObj;
    if (rt?.texture && !standsFor.has(c)) {
      const k = [rt.textures?.length, rt.textures?.map((t: AnyObj) => `${t.format}/${t.type}/${t.colorSpace}/${t.name}`), rt.samples, rt.depthBuffer, rt.stencilBuffer, !!rt.multiview, !!rt.isCubeRenderTarget, mrt?.id ?? '-'].join(':');
      if (!first.has(k)) first.set(k, c.id);
      standsFor.set(c, first.get(k)!);
    }
    return c;
  };
  // remembered per render object: three asks again when it lets go of one, and by then the material may have changed
  const api: ShaderShare = { on: true, key: (ro) => { let k = kept.get(ro); if (k === undefined) kept.set(ro, k = sharedShaderKey(ro, (ro as AnyObj).context && standsFor.get((ro as AnyObj).context)) ?? own.call(nodes, ro as AnyObj)); return k; } };
  const taken = new WeakMap<object, unknown>();
  nodes.getForRenderCacheKey = function (ro: AnyObj) {
    let k = taken.get(ro);
    if (k === undefined) taken.set(ro, k = api.on ? api.key(ro) : own.call(this, ro));
    return k;
  };
  nodes.shaderShare = api;
  return api;
}
