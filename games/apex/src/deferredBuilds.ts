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
  /** builds started / finished / failed (failed ones fall back to the normal synchronous build) and draws skipped while waiting */
  stats(): { started: number; done: number; failed: number; skipped: number; pending: number; buildMs: number };
}


export function installDeferredBuilds(rendererIn: THREE.WebGLRenderer | object): DeferredBuilds | null {
  const renderer = rendererIn as AnyObj;
  const nodes = renderer._nodes as AnyObj | undefined;
  const objects = renderer._objects as AnyObj | undefined;
  const orig = renderer._renderObjectDirect as ((...a: unknown[]) => void) | undefined;
  if (!nodes || !objects || typeof orig !== 'function' || typeof nodes._createNodeBuilder !== 'function' || typeof nodes._createNodeBuilderState !== 'function') return null;

  const st = { started: 0, done: 0, failed: 0, skipped: 0, pending: 0, buildMs: 0 };
  let startsThisFrame = 0, frameId = -1;
  const api: DeferredBuilds = { enabled: true, startsPerFrame: 3, stats: () => ({ ...st }) };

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

  const start = (ro: AnyObj, data: AnyObj): void => {
    const key = nodes.getForRenderCacheKey(ro);
    const builder = nodes._createNodeBuilder(ro, ro.material) as AnyObj;
    builder.renderer = pinned();
    data.__dbPending = true;
    st.started++; st.pending++;
    const t0 = performance.now();
    let p: Promise<unknown>;
    try { p = builder.buildAsync(); } catch (e) { p = Promise.reject(e); }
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
    }).finally(() => { data.__dbPending = false; st.pending--; st.buildMs += performance.now() - t0; });
  };

  renderer._renderObjectDirect = function (this: AnyObj, object: AnyObj, material: AnyObj, scene: unknown, camera: unknown, lightsNode: unknown, group: unknown, clippingContext: unknown, passId: unknown) {
    if (api.enabled && (object.isInstancedMesh === true || object.count > 1) && this._currentRenderBundle === null) {
      const ro = objects!.get(object, material, scene, camera, lightsNode, this._currentRenderContext, clippingContext, passId) as AnyObj;
      if (!ro._nodeBuilderState) {                                    // null until three builds it
        const data = nodes.get(ro) as AnyObj;
        if (data.nodeBuilderState === undefined && !data.__dbFailed) {
          const cached = nodes.nodeBuilderCache.get(nodes.getForRenderCacheKey(ro));
          if (cached === undefined) {
            if (!data.__dbPending) {
              const fid = nodes.nodeFrame?.frameId ?? 0;
              if (fid !== frameId) { frameId = fid; startsThisFrame = 0; }
              if (startsThisFrame < api.startsPerFrame) { startsThisFrame++; start(ro, data); }
            }
            st.skipped++;
            return;                                             // sits out until its shader is built
          }
        }
      }
    }
    return orig.call(this, object, material, scene, camera, lightsNode, group, clippingContext, passId);
  };
  return api;
}
