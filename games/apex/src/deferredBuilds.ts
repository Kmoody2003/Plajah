/**
 * Non-blocking shader builds for streamed instanced chunks (WebGPU renderer).
 *
 * three r184 keys an instanced mesh's node build on the mesh's own uuid (RenderObject.getMaterialCacheKey: "isInstancedMesh || count > 1"), so every
 * instanced chunk the world streams in (city facades, forest, street furniture, junction poles…) builds its TSL shaders afresh, 5–100 ms of CPU each,
 * synchronously inside the frame that first draws it. A camera sweeping the city builds 20–30 of them a second and the game hitches for seconds at a time
 * (profiled 2026-12-20: ~6,000 in-frame builds, 170 s of main thread in 5 minutes of the title-screen fly-through).
 *
 * This wraps Renderer._renderObjectDirect: the first time an instanced mesh is drawn without a built shader, its build starts with three's async builder
 * (which yields to the browser between shader stages) and the mesh sits out until the build lands, usually a few frames. Everything else draws as before.
 *
 * Why not three's own NodeManager.getForRenderDeferred: it queues the build for later, and NodeMaterial.setup / MRTNode.setup read the renderer's *live*
 * render target and MRT, which by then belong to some other pass (a scene-pass shader built against the canvas loses its MRT outputs). Here the build
 * starts inside the draw and the builder gets a renderer view pinned to the draw's target and MRT for its whole life.
 */
import type * as THREE from 'three';

type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface DeferredBuilds {
  enabled: boolean;
  /** new builds started per frame (each start runs the material's setup synchronously, a few ms); a capture that waits for builds can raise it */
  startsPerFrame: number;
  /**
   * Also defer ordinary (non-instanced) meshes this predicate accepts. Their builds are shared through three's cache key (material + geometry layout),
   * so one deferred build serves every mesh that uses it. Off (null) by default: a mesh that sits out pops in a few frames later, so the game turns it
   * on only where that beats a freeze — the race's countdown and the race (2026-12-21: 4.1 s of synchronous builds in the countdown's first frames).
   * Never accept full-screen post quads or anything outside the world scene: a pass that sits out leaves its target black.
   */
  deferMesh: ((object: THREE.Object3D, scene: unknown) => boolean) | null;
  /** milliseconds of build starts allowed per frame (each start runs the material's setup synchronously); both this and startsPerFrame apply */
  startBudgetMs: number;
  /** ordinary meshes the frame had no budget for start between frames, in slices of this many milliseconds */
  sliceMs: number;
  /** one such slice a frame and no more, so the picture keeps moving while a long line of builds is worked off; otherwise slices follow each other until the line is empty */
  oncePerFrame: boolean;
  /** how a started build runs its stages; playkit's backgroundCompile keeps them inside a frame budget. Default: three's own buildAsync */
  build: ((builder: object, size: number, key: unknown) => Promise<unknown>) | null;
  /** is someone else building the shader of this key (a warm-up)? The mesh waits for that one; `size` in metres, so it can be moved up the line */
  elsewhere: ((key: unknown, size: number) => boolean) | null;
  /** asked before a mesh's first draw, once its shader exists: true keeps it out for now (playkit's texturePace: its pictures are not on the card yet) */
  holdDraw: ((renderObject: object, frameId: number) => boolean) | null;
  /** what the picture is about (the cars of a race show): its shaders go before all others in line */
  first: ((object: THREE.Object3D) => boolean) | null;
  /** builds started / finished / failed (failed ones fall back to the normal synchronous build), draws skipped while waiting, and builds queued to start
   *  between frames (non-zero means a backlog) */
  stats(): { started: number; done: number; failed: number; skipped: number; pending: number; buildMs: number; queued: number; startMs: number; maxStartMs: number; frames: number };
}


export function installDeferredBuilds(rendererIn: THREE.WebGLRenderer | object): DeferredBuilds | null {
  const renderer = rendererIn as AnyObj;
  const nodes = renderer._nodes as AnyObj | undefined;
  const objects = renderer._objects as AnyObj | undefined;
  const orig = renderer._renderObjectDirect as ((...a: unknown[]) => void) | undefined;
  if (!nodes || !objects || typeof orig !== 'function' || typeof nodes._createNodeBuilder !== 'function' || typeof nodes._createNodeBuilderState !== 'function') return null;

  const st = { started: 0, done: 0, failed: 0, skipped: 0, pending: 0, buildMs: 0, queued: 0, startMs: 0, maxStartMs: 0, frames: 0 };
  let startsThisFrame = 0, frameId = -1, startMsThisFrame = 0;
  // what has drawn, per picture it was drawn into: the menu's map and the race's picture need different shaders for the same mesh, and one that had been on the map was taken
  // for ready in the race and built in the frame (60 of them, 2.5 s of the first frame of a race, 2026-12-26)
  type Seen = WeakMap<object, unknown>; type Seens = WeakMap<object, Seen>;
  const plainBuilt: Seens = new WeakMap(), instReady: Seens = new WeakMap(), nowhere = {};
  const seenIn = (of: Seens, context: object | null): Seen => { let s = of.get(context ?? nowhere); if (!s) of.set(context ?? nowhere, s = new WeakMap()); return s; };
  /** shader keys being built: meshes that share a shader (playkit sharedInstancing, ordinary meshes) wait for the one build instead of starting their own */
  const building = new Set<unknown>(), reach = (o: AnyObj): number => o.boundingSphere?.radius ?? o.geometry?.boundingSphere?.radius ?? 0;
  // Builds the frame had no budget for wait here, each with the renderer view pinned at its draw, and start in short slices between frames: on a
  // slow countdown (frames ~1 s apart, 300+ first-time shaders) a per-frame allowance alone drained 2–3 a second and left whole cars undrawn.
  const queue: { ro: AnyObj; data: AnyObj; view: AnyObj; key: unknown }[] = [];
  /** shader keys already in the queue: one entry per shader, however many meshes wait for it (2,100 entries stood for ~150 shaders, 2026-12-22) */
  const queuedKeys = new Map<unknown, number>();
  /** how much of the picture waits for a shader: the summed size of the meshes that sat out for it, so the road and the towers go before a sign */
  const wants = (key: unknown, object: AnyObj): void => {
    const r = object.geometry?.boundingSphere?.radius;
    queuedKeys.set(key, (queuedKeys.get(key) ?? 0) + (api.first?.(object as THREE.Object3D) ? 1e6 : 0) + Math.min(500, r > 0 ? r : 1) * Math.min(64, Math.max(1, object.count ?? 1)));
  };
  const takeNext = (): (typeof queue)[number] => {
    let bi = 0, bw = -1;
    for (let i = 0; i < queue.length; i++) { const w = queuedKeys.get(queue[i].key) ?? 0; if (w > bw) { bw = w; bi = i; } }
    const q = queue[bi]; queue[bi] = queue[queue.length - 1]; queue.pop();
    return q;
  };
  let pumping = false;
  const tick = new MessageChannel();
  const pump = (): void => {
    const until = performance.now() + api.sliceMs;
    while (queue.length && performance.now() < until) {
      const q = takeNext();
      q.data.__dbQueued = false;
      if (q.data.nodeBuilderState !== undefined || q.data.__dbPending || q.data.__dbFailed) { queuedKeys.delete(q.key); continue; }
      const key = nodes.getForRenderCacheKey(q.ro);
      queuedKeys.delete(q.key);
      if (building.has(key) || api.elsewhere?.(key, 0) || nodes.nodeBuilderCache.get(key) !== undefined) continue;   // another build made it meanwhile: the draw takes it
      const t0 = performance.now();
      try { start(q.ro, q.data, q.view); } catch { q.data.__dbFailed = true; }
      const dt = performance.now() - t0; st.startMs += dt; st.maxStartMs = Math.max(st.maxStartMs, dt);
    }
    if (!queue.length) pumping = false;
    else if (api.oncePerFrame && typeof requestAnimationFrame === 'function') { let gone = false; const go = (): void => { if (!gone) { gone = true; tick.port2.postMessage(0); } }; requestAnimationFrame(go); setTimeout(go, 250); }   // (a hidden tab has no frames)
    else tick.port2.postMessage(0);
  };
  tick.port1.onmessage = pump;
  for (const p of [tick.port1, tick.port2]) (p as unknown as { unref?(): void }).unref?.();       // (under node: a test ends when it is done)
  const enqueue = (ro: AnyObj, data: AnyObj, key: unknown): void => {
    if (data.__dbQueued || queuedKeys.has(key)) return;
    data.__dbQueued = true; wants(key, ro.object);
    queue.push({ ro, data, view: pinned(), key });
    if (!pumping) { pumping = true; tick.port2.postMessage(0); }
  };
  const api: DeferredBuilds = { enabled: true, startsPerFrame: 3, startBudgetMs: Infinity, sliceMs: 6, oncePerFrame: false, build: null, elsewhere: null, holdDraw: null, first: null, deferMesh: null,
    stats: () => ({ ...st, queued: queue.length }) };

  /** the renderer as the draw saw it: target, MRT and cube face fixed, everything else read live */
  const pinned = (): AnyObj => {
    const rt = renderer.getRenderTarget(), mrt = renderer.getMRT(), face = renderer.getActiveCubeFace?.(), mip = renderer.getActiveMipmapLevel?.();
    const out = renderer.getOutputRenderTarget?.() ?? null;
    return Object.create(renderer, {
      getRenderTarget: { value: () => rt },
      getMRT: { value: () => mrt },
      getActiveCubeFace: { value: () => face },
      getActiveMipmapLevel: { value: () => mip },
      getOutputRenderTarget: { value: () => out },
    });
  };

  const start = (ro: AnyObj, data: AnyObj, view: AnyObj = pinned()): void => {
    const key = nodes.getForRenderCacheKey(ro);
    const builder = nodes._createNodeBuilder(ro, ro.material) as AnyObj;
    builder.renderer = view;
    data.__dbPending = true;
    building.add(key);
    st.started++; st.pending++;
    const t0 = performance.now();
    let p: Promise<unknown>;
    try { p = api.build ? api.build(builder, api.first?.(ro.object) ? 5000 : reach(ro.object), key) : builder.buildAsync(); } catch (e) { p = Promise.reject(e); }
    p.then(() => {
      builder.renderer = renderer;
      // another draw may have built it synchronously meanwhile (deferral switched off, a compileAsync warm): keep that one
      if (data.nodeBuilderState === undefined) {
        let state = nodes.nodeBuilderCache.get(key);
        if (state === undefined) { state = nodes._createNodeBuilderState(builder); nodes.nodeBuilderCache.set(key, state); }
        state.usedTimes++;
        data.nodeBuilderState = state;
      }
      st.done++;
    }, (e: unknown) => {
      data.__dbFailed = true;                                   // the next draw takes three's synchronous path, which reports the error and falls back as usual
      st.failed++;
      console.warn('[apex] deferred shader build failed, building in-frame instead:', e);
    }).finally(() => { data.__dbPending = false; building.delete(key); st.pending--; st.buildMs += performance.now() - t0; });
  };

  renderer._renderObjectDirect = function (this: AnyObj, object: AnyObj, material: AnyObj, scene: unknown, camera: unknown, lightsNode: unknown, group: unknown, clippingContext: unknown, passId: unknown) {
    const inst = object.isInstancedMesh === true || object.count > 1;
    // ordinary meshes: only while the game asks (deferMesh), and once a mesh has drawn with its shader it is remembered, so the steady state adds one
    // WeakMap lookup per draw rather than a render-object lookup
    const plain = !inst && api.deferMesh !== null && object.isMesh === true && seenIn(plainBuilt, this._currentRenderContext).get(object) !== material && api.deferMesh(object as THREE.Object3D, scene);
    if (api.enabled && this._currentRenderBundle === null && (inst || plain)) {
      const ro = objects!.get(object, material, scene, camera, lightsNode, this._currentRenderContext, clippingContext, passId) as AnyObj;
      const built = ro._nodeBuilderState || nodes.get(ro).nodeBuilderState !== undefined;
      if (built && api.holdDraw !== null && api.deferMesh !== null && (plain || seenIn(instReady, this._currentRenderContext).get(object) !== material)) {
        if (api.holdDraw(ro, nodes.nodeFrame?.frameId ?? 0)) { st.skipped++; return; }
        if (inst) seenIn(instReady, this._currentRenderContext).set(object, material);
      }
      if (plain && built) seenIn(plainBuilt, this._currentRenderContext).set(object, material);
      else if (!ro._nodeBuilderState) {                               // null until three builds it
        const data = nodes.get(ro) as AnyObj;
        if (data.nodeBuilderState === undefined && !data.__dbFailed) {
          const key = nodes.getForRenderCacheKey(ro), cached = nodes.nodeBuilderCache.get(key);
          if (cached === undefined) {
            if (!data.__dbPending && !data.__dbQueued && !building.has(key) && !api.elsewhere?.(key, reach(object))) {
              const fid = nodes.nodeFrame?.frameId ?? 0;
              if (fid !== frameId) { frameId = fid; st.frames++; startsThisFrame = 0; startMsThisFrame = 0; }
              // a time budget, not only a count: the countdown's frames can be a second long while hundreds of meshes wait, and a fixed 3 starts per
              // frame left the grandstand, fences, lights and AI car bodies undrawn for over a minute (2026-12-21)
              if (startsThisFrame < api.startsPerFrame && startMsThisFrame < api.startBudgetMs) {
                const t0 = performance.now();
                startsThisFrame++; start(ro, data);
                const dt = performance.now() - t0; startMsThisFrame += dt; st.startMs += dt; st.maxStartMs = Math.max(st.maxStartMs, dt);
              } else if (queuedKeys.has(key)) wants(key, object);
              else if (api.deferMesh !== null) enqueue(ro, data, key);   // a drive: everything queues for the between-frames pump (city chunks too: at 2 s a frame they got 1-2 starts); on the menu instanced chunks keep their old pace
            }
            st.skipped++;
            return;                                             // sits out until its shader is built
          }
        }
      }
    }
    return orig.call(this, object, material, scene, camera, lightsNode, group, clippingContext, passId);
  };

  // A mesh dropped while it still waits for its shader (a light came or went, its material changed) has no bindings yet, but three's clean-up asks for them, and asking
  // builds the whole shader inside the frame only to delete it: 17 s of one 22 s frame on entering a club (2026-12-25). Nothing was made, so there is nothing to delete.
  const bindings = renderer._bindings as AnyObj | undefined, dropBindings = bindings?.deleteForRender as ((ro: AnyObj) => void) | undefined;
  if (bindings && dropBindings) bindings.deleteForRender = function (this: AnyObj, ro: AnyObj) { if (ro._bindings !== null) dropBindings.call(this, ro); };
  return api;
}
