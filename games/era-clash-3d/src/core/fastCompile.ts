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
  _renderContexts: { get: (target: unknown, mrt: unknown, callDepth?: number) => unknown };
  __ecQueue?: Item[] | null;
  /** The render-call depth the compiled frame is really drawn at (CompileTarget.callDepth). */
  __ecDepth?: number;
};

const channel = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;
const waiting: (() => void)[] = [];
if (channel) channel.port1.onmessage = () => waiting.shift()?.();
/** Give the main thread back for a moment without timer throttling (hidden tabs throttle setTimeout / rAF). */
const yieldFast = () => new Promise<void>((r) => { if (!channel) { setTimeout(r, 0); return; } waiting.push(r); channel.port2.postMessage(0); });
const yieldFrame = () => new Promise<void>((r) => { if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => r()); else setTimeout(r, 16); });

/**
 * Dev (?shaderlog): every shader built OUTSIDE a warm-up, i.e. on the spot in a live frame (a stall), with the object,
 * its material and the milliseconds the build took. Read window.__shaderMisses (or eraclash3d.shaderMisses()).
 */
let warming = 0;
/**
 * A draw whose GPU pipeline is new (a shader the warm-up missed: a crewman's katana on his first close-up)
 * normally makes the GPU process compile it before the frame can go out: 10-15 s frozen on Chrome/D3D.
 * Here every pipeline is asked for with createRenderPipelineAsync, as compileAsync does: the GPU builds it on
 * its own thread, the frame goes out without that one object (three's isReady skips its draw), and it
 * appears a frame or two later. ?syncpipes turns it off.
 */
export function installAsyncPipelines(renderer: THREE.WebGPURenderer) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pipes = (renderer as any)._pipelines; if (!pipes?.getForRender || pipes.__async) return;
  pipes.__async = true;
  const sink: Promise<void>[] = [];
  pipes.updateForRender = (ro: unknown) => { pipes.getForRender(ro, sink); if (sink.length > 64) sink.length = 0; };
}
/**
 * The JS half of a missed shader (three's node build, 20-500 ms each) can't go to another thread, but it can wait:
 * once a frame has spent `budgetMs()` building, any further object that needs a fresh build skips its draw this
 * frame and builds on a later one. A ship's crew coming into view then costs a few frames of a few ms each
 * instead of one 3-5 s frame. Infinity while loading (the prerender wants everything built).
 */
export function installBuildBudget(renderer: THREE.WebGPURenderer, budgetMs: () => number, strict = false) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = renderer as any, nodes = r._nodes;
  if (!nodes?.needsRefresh || !r._renderObjectDirect || r.__budget) return;
  r.__budget = true;
  const SKIP = { skip: true };
  let spent = 0, deferred = 0;
  const tick = () => { spent = 0; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  const needs = nodes.needsRefresh.bind(nodes);
  nodes.needsRefresh = (ro: { _nodeBuilderState?: unknown }, ...rest: unknown[]) => {
    // three r184 starts RenderObject._nodeBuilderState as null, not undefined, so the original test below lets every build through
    // and the budget has never deferred anything (measured 12-22: 443 builds in 12 s in the village, 0 deferred). `strict`
    // (?realbudget) applies it for real; then unwarmed objects (~500 in the village) pop in one build a frame instead of
    // stalling the frame: docs/era-clash-3d-playkit-adoption.md.
    if (strict ? ro._nodeBuilderState : ro._nodeBuilderState !== undefined) return needs(ro, ...rest);
    const fresh = !nodes.nodeBuilderCache.has(nodes.getForRenderCacheKey(ro));
    if (fresh && spent >= budgetMs()) { deferred++; throw SKIP; }
    const t0 = performance.now();
    try { return needs(ro, ...rest); } finally { if (fresh) spent += performance.now() - t0; }
  };
  const direct = r._renderObjectDirect.bind(r);
  r._renderObjectDirect = (...a: unknown[]) => { try { return direct(...a); } catch (e) { if (e !== SKIP) throw e; } };
  (globalThis as unknown as { __buildDeferred: () => number }).__buildDeferred = () => deferred;
}
export function installShaderMissLog(renderer: THREE.WebGPURenderer) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const nodes = (renderer as any)._nodes; if (!nodes?.getForRender) return;
  const log: { t: number; ms: number; obj: string; uuid: string; mid: string; ctx: number; lk: number; mat: string; warm: boolean; shadow: boolean }[] = [];
  (globalThis as unknown as { __shaderMisses: typeof log }).__shaderMisses = log;
  const get = nodes.getForRender.bind(nodes);
  nodes.getForRender = (ro: { object: THREE.Object3D; material: THREE.Material; context?: unknown }, useAsync?: boolean) => {
    const n0 = nodes.nodeBuilderCache.size, t0 = performance.now();
    const r = get(ro, useAsync);
    if (nodes.nodeBuilderCache.size > n0) {
      const o = ro.object; let path = o.name || o.type; for (let a = o.parent, i = 0; a && i < 3; a = a.parent, i++) if (a.name) path = `${a.name}/${path}`;
      const ln = (ro as { lightsNode?: { getCacheKey?: () => number; _lights?: THREE.Light[] } }).lightsNode;
      const lkey = ln?.getCacheKey?.() ?? 0;
      const sets = ((globalThis as unknown as { __lightSets?: Record<string, string[]> }).__lightSets ??= {});
      if (!sets[lkey]) sets[lkey] = (ln?._lights ?? []).map((l) => `${l.id}:${l.type}:${l.name || l.parent?.name || '?'}${l.castShadow ? '*' : ''}`);
      log.push({ t: Math.round(t0), ms: Math.round(performance.now() - t0), obj: path, uuid: o.uuid, mid: ro.material.uuid, ctx: (ro as { context?: { id?: number } }).context?.id ?? -1, lk: (ro as { lightsNode?: { getCacheKey?: () => number } }).lightsNode?.getCacheKey?.() ?? 0, mat: `${ro.material.type}:${ro.material.name}`, warm: warming > 0, shadow: !!(ro.material as { isShadowMaterial?: boolean }).isShadowMaterial || /shadow|depth/i.test(ro.material.name ?? '') });
    }
    return r;
  };
}

/** Totals across every compile since install. */
export const compileStats = { objects: 0, pipelines: 0, ms: 0, calls: 0 };
let sliceMs = 20, sliceYieldsFrame = false;
/** A background compile takes 4 ms of a frame so play goes on; while a loading screen or film covers the game nothing else needs the
 *  frame, and it takes 30 (campaign.ts says when). */
export const background = { covered: () => false };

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
    // the target and MRT the caller compiles for (compileEverything sets them only for this synchronous call)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rq = this as any, cTarget = rq.getRenderTarget?.() ?? null, cMrt = rq.getMRT?.() ?? null;
    const queue: Item[] = [];
    const prev = this.__ecQueue; this.__ecQueue = queue;
    // three keys a render context by the depth of the render() call as well as its target and MRT, and compileAsync
    // always asks for depth 0. A scene pass is drawn nested inside the post chain's own render (depth 1 or more), so
    // compiling at 0 built every object's node graphs into a context the real frame never uses: the boat cutaways
    // rebuilt the whole valley (~800 objects, 10+ s) on the first look at the shore. Ask at the real depth.
    const rc = this._renderContexts, depth = this.__ecDepth ?? 0, ownGet = Object.prototype.hasOwnProperty.call(rc, 'get'), get = rc.get;
    if (depth > 0) rc.get = (t, m, d = 0) => get.call(rc, t, m, d || depth);
    let projected: Promise<void>;
    try { projected = original.call(this, scene, camera, targetScene); }
    finally {
      this.__ecQueue = prev ?? null;
      if (depth > 0) { if (ownGet) rc.get = get; else delete (rc as { get?: unknown }).get; }
    }
    await projected;
    compileStats.calls++; compileStats.objects += queue.length;
    const pending: Promise<unknown>[] = [];
    let slice = performance.now();
    // the node graphs are built here, after compileAsync's caller has put the renderer's target and MRT back: a material
    // reads both as it builds, so without them it wrote only colour, and its pipeline (keyed on the context's 3 SSR
    // targets) failed validation; the background's took the whole ?ssr scene pass black
    const liveTarget = rq.getRenderTarget?.() ?? null, liveMrt = rq.getMRT?.() ?? null;
    for (const it of queue) {
      try {
        rq.setRenderTarget?.(cTarget); rq.setMRT?.(cMrt);
        const ro = this._objects.get(it.object, it.material, it.scene, it.camera, it.lightsNode, it.renderContext, it.clippingContext, it.passId);
        ro.drawRange = it.object.geometry.drawRange;
        ro.group = it.group;
        this._geometries.updateForRender(ro);
        warming++; try { this._nodes.getForRender(ro); } finally { warming--; }
        this._nodes.updateBefore(ro);
        this._nodes.updateForRender(ro);
        this._bindings.updateForRender(ro);
        this._pipelines.getForRender(ro, pending);   // starts the GPU compile, doesn't wait for it
        this._nodes.updateAfter(ro);
      } catch (e) { console.warn('[eraclash3d] precompile skipped an object', e); }
      finally { rq.setRenderTarget?.(liveTarget); rq.setMRT?.(liveMrt); }   // a live frame may run in the yield below
      if (performance.now() - slice > (sliceYieldsFrame && background.covered() ? 30 : sliceMs)) { await (sliceYieldsFrame ? yieldFrame() : yieldFast()); slice = performance.now(); }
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
  visibleOnly?: boolean;
  /** The depth of the render() call that really draws the frame (post.ts: its scene pass, nested in the chain's). */
  callDepth?: number;
}

/**
 * Compile the pipelines of everything in `scene` — in view or not, empty instanced layers included — for the target
 * the frame is drawn into. Safe to call at any time; restores every flag it lifts before the first await returns.
 */
export async function compileEverything(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera, o: CompileTarget = {}) {
  installFastCompile(renderer);
  const lifted: THREE.Object3D[] = [], masks: [THREE.Object3D, number][] = [], shown: [THREE.Object3D, boolean, number | undefined][] = [];
  if (!o.visibleOnly) scene.traverse((x) => {
    if (x.frustumCulled) { x.frustumCulled = false; lifted.push(x); }
    // culled per camera by their owner (core/forest.ts cull(): visible only while some instance is in view): shown, with
    // at least two instances, for the projection, or a view the warm-up camera can't see (a dialogue cutaway looking
    // back at the shore) builds them on first sight
    if (x.userData.warmShow) {
      const n = (x as THREE.Object3D & { count?: number }).count;
      if (!x.visible || (n !== undefined && n < 2)) { shown.push([x, x.visible, n]); x.visible = true; if (n !== undefined && n < 2) (x as unknown as { count: number }).count = 2; }
    }
    if (x.userData.emptySkip !== undefined && x.layers.mask === 0) { masks.push([x, x.layers.mask]); x.layers.mask = x.userData.emptySkip; }
    // a figure past CharacterLod's hide distance (perfKit.ts) has its layers zeroed: warmed anyway, or the boat's crew,
    // off camera through the opening, built their heads, katanas and armour on the first close-up (13-15 s frozen)
    else if (x.userData.charLodMask !== undefined && x.layers.mask === 0) { masks.push([x, 0]); x.layers.mask = x.userData.charLodMask; }
  });
  // put everything back on the next microtask: three's projection (synchronous, inside compileAsync) has collected its
  // work items by then, so no live frame ever renders the whole valley unculled
  let restored = false;
  const restore = () => {
    if (restored) return; restored = true;
    for (const x of lifted) x.frustumCulled = true;
    for (const [x, m] of masks) x.layers.mask = m;
    for (const [x, v, n] of shown) { x.visible = v; if (n !== undefined) (x as unknown as { count: number }).count = n; }
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rr = renderer as any;
  const prevTarget = renderer.getRenderTarget(), prevMrt = rr.getMRT?.() ?? null;
  const prevSlice = sliceMs, prevYield = sliceYieldsFrame;
  if (o.background) { sliceMs = 4; sliceYieldsFrame = true; }
  if (o.target !== undefined) renderer.setRenderTarget(o.target);
  rr.__ecDepth = o.callDepth ?? 0;
  if (o.mrt !== undefined) rr.setMRT?.(o.mrt);
  let p: Promise<void>;
  try { p = renderer.compileAsync(scene, camera); }
  finally {
    // compileAsync reads the target and MRT synchronously (its render context): restore them at once
    if (o.target !== undefined) renderer.setRenderTarget(prevTarget);
    if (o.mrt !== undefined) rr.setMRT?.(prevMrt);
    rr.__ecDepth = 0;
    queueMicrotask(restore);
  }
  try { await p; } finally { restore(); sliceMs = prevSlice; sliceYieldsFrame = prevYield; }
}
