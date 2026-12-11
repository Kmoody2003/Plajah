// Shader warm-up that actually matches the frame (port of Vesselbound's games/rift-realm/src/menu/fastCompile.ts).
//
// three r184's Renderer.compileAsync() handles objects one after another: it builds an object's shader nodes, then
// WAITS for that object's GPU pipeline before touching the next, yielding a scheduler turn in between, so every driver
// compile is serialised. installFastCompile() swaps that loop for: build every object's nodes in ~20 ms time slices,
// start ALL pipeline compiles at once (the browser compiles them in parallel off the main thread), wait for them
// together. The projection half of compileAsync is three's own code; we only collect the work items it queues.
//
// Two more things the old warm-up (main.ts: renderer.compileAsync(scene, camera)) missed, both fixed by
// compileEverything():
//   • it only compiled what was in view (three's projection frustum-culls), so the first sight of the forest floor,
//     the river or the castle still compiled mid-play — now frustum culling is lifted for the projection, and
//     empty instanced layers (perfKit.skipEmpty) are counted in;
//   • it compiled for the canvas, but the frame is drawn into the post chain's scene pass (MSAA ×4, half-float, its
//     own MRT): a pipeline is keyed on that target, so the real frame compiled them all again. `target` / `mrt` (from
//     post.ts warm()) compile against the scene pass instead.
// Anything unexpected (a three upgrade renaming the private members) falls back to three's own path.
import type * as THREE from 'three/webgpu';

type Item = {
  object: THREE.Object3D & { geometry: THREE.BufferGeometry }; material: THREE.Material; scene: THREE.Scene; camera: THREE.Camera;
  lightsNode: unknown; group: unknown; clippingContext: unknown; passId: unknown; renderContext: unknown;
};
// the private members of three's Renderer this relies on (r184)
type R = {
  compileAsync: (scene: THREE.Object3D, camera: THREE.Camera, targetScene?: THREE.Scene | null) => Promise<void>;
  _compilationPromises: unknown[] | null; _currentRenderContext: unknown;
  _createObjectPipeline: (...a: unknown[]) => void;
  _objects: { get: (...a: unknown[]) => { drawRange: unknown; group: unknown } };
  _geometries: { updateForRender: (ro: unknown) => void };
  _nodes: { getForRender: (ro: unknown) => unknown; updateBefore: (ro: unknown) => void; updateForRender: (ro: unknown) => void; updateAfter: (ro: unknown) => void };
  _bindings: { updateForRender: (ro: unknown) => void };
  _pipelines: { getForRender: (ro: unknown, promises: Promise<unknown>[] | null) => unknown };
  __ecQueue?: Item[] | null;
};

const channel = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;
const waiting: (() => void)[] = [];
if (channel) channel.port1.onmessage = () => waiting.shift()?.();
/** Give the main thread back for a moment without timer throttling (hidden tabs throttle setTimeout / rAF). */
const yieldFast = () => new Promise<void>((r) => { if (!channel) { setTimeout(r, 0); return; } waiting.push(r); channel.port2.postMessage(0); });
const yieldFrame = () => new Promise<void>((r) => { if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => r()); else setTimeout(r, 16); });

/** Totals across every compile since install. */
export const compileStats = { objects: 0, pipelines: 0, ms: 0, calls: 0 };
let sliceMs = 20, sliceYieldsFrame = false;

/** Install once on the renderer (idempotent). Later compileAsync calls compile their pipelines in parallel. */
export function installFastCompile(renderer: THREE.WebGPURenderer) {
  const r = renderer as unknown as R;
  const proto = Object.getPrototypeOf(r) as R;
  const ok = typeof proto._createObjectPipeline === 'function' && typeof proto.compileAsync === 'function' && !!r._objects && !!r._nodes && !!r._pipelines;
  if (!ok || (r as { __ecFast?: boolean }).__ecFast) return ok;
  (r as { __ecFast?: boolean }).__ecFast = true;
  const original = proto.compileAsync;
  r._createObjectPipeline = function (this: R, object, material, scene, camera, lightsNode, group, clippingContext, passId) {
    if (this.__ecQueue && this._compilationPromises !== null) {
      this.__ecQueue.push({ object, material, scene, camera, lightsNode, group, clippingContext, passId, renderContext: this._currentRenderContext } as Item);
      return;
    }
    return proto._createObjectPipeline.call(this, object, material, scene, camera, lightsNode, group, clippingContext, passId);
  } as R['_createObjectPipeline'];
  r.compileAsync = async function (this: R, scene: THREE.Object3D, camera: THREE.Camera, targetScene: THREE.Scene | null = null) {
    const t0 = performance.now();
    const queue: Item[] = [];
    const prev = this.__ecQueue; this.__ecQueue = queue;
    let projected: Promise<void>;
    try { projected = original.call(this, scene, camera, targetScene); } finally { this.__ecQueue = prev ?? null; }
    await projected;
    compileStats.calls++; compileStats.objects += queue.length;
    const pending: Promise<unknown>[] = [];
    let slice = performance.now();
    for (const it of queue) {
      try {
        const ro = this._objects.get(it.object, it.material, it.scene, it.camera, it.lightsNode, it.renderContext, it.clippingContext, it.passId);
        ro.drawRange = it.object.geometry.drawRange;
        ro.group = it.group;
        this._geometries.updateForRender(ro);
        this._nodes.getForRender(ro);
        this._nodes.updateBefore(ro);
        this._nodes.updateForRender(ro);
        this._bindings.updateForRender(ro);
        this._pipelines.getForRender(ro, pending);   // starts the GPU compile, doesn't wait for it
        this._nodes.updateAfter(ro);
      } catch (e) { console.warn('[eraclash3d] precompile skipped an object', e); }
      if (performance.now() - slice > sliceMs) { await (sliceYieldsFrame ? yieldFrame() : yieldFast()); slice = performance.now(); }
    }
    compileStats.pipelines += pending.length;
    await Promise.all(pending.map((p) => p.catch(() => undefined)));
    compileStats.ms += performance.now() - t0;
  } as typeof proto.compileAsync;
  return true;
}

export interface CompileTarget {
  /** The render target the frame is really drawn into (post.ts: the scene pass's), and its MRT. */
  target?: THREE.RenderTarget | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mrt?: any;
  /** Background mode: 4 ms slices, one per animation frame, so the game keeps running while it compiles. */
  background?: boolean;
}

/**
 * Compile the pipelines of everything in `scene` — in view or not, empty instanced layers included — for the target
 * the frame is drawn into. Safe to call at any time; restores every flag it lifts before the first await returns.
 */
export async function compileEverything(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera, o: CompileTarget = {}) {
  installFastCompile(renderer);
  const lifted: THREE.Object3D[] = [], masks: [THREE.Object3D, number][] = [];
  scene.traverse((x) => {
    if (x.frustumCulled) { x.frustumCulled = false; lifted.push(x); }
    if (x.userData.emptySkip !== undefined && x.layers.mask === 0) { masks.push([x, x.layers.mask]); x.layers.mask = x.userData.emptySkip; }
  });
  // put everything back on the next microtask: three's projection (synchronous, inside compileAsync) has collected its
  // work items by then, so no live frame ever renders the whole valley unculled
  let restored = false;
  const restore = () => { if (restored) return; restored = true; for (const x of lifted) x.frustumCulled = true; for (const [x, m] of masks) x.layers.mask = m; };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rr = renderer as any;
  const prevTarget = renderer.getRenderTarget(), prevMrt = rr.getMRT?.() ?? null;
  const prevSlice = sliceMs, prevYield = sliceYieldsFrame;
  if (o.background) { sliceMs = 4; sliceYieldsFrame = true; }
  if (o.target !== undefined) renderer.setRenderTarget(o.target);
  if (o.mrt !== undefined) rr.setMRT?.(o.mrt);
  let p: Promise<void>;
  try { p = renderer.compileAsync(scene, camera); }
  finally {
    // compileAsync reads the target and MRT synchronously (its render context): restore them at once
    if (o.target !== undefined) renderer.setRenderTarget(prevTarget);
    if (o.mrt !== undefined) rr.setMRT?.(prevMrt);
    queueMicrotask(restore);
  }
  try { await p; } finally { restore(); sliceMs = prevSlice; sliceYieldsFrame = prevYield; }
}
