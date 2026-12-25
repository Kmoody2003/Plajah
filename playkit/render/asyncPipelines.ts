// playkit/render/asyncPipelines.ts
// GPU pipelines compiled on the browser's worker threads instead of in the frame that first draws them.
//
// three r184 has two ways to make a pipeline: device.createRenderPipeline, which the graphics process compiles one after another while the frame waits,
// and createRenderPipelineAsync, which the browser spreads over several CPU threads. Ordinary drawing always takes the first; only compileAsync() takes
// the second. A race start that meets 400 new shaders (Apex, 2026-12-22) then stops for seconds with the page's own thread idle.
//
// This sends first-time pipelines of the world scene down the second path. Until its pipeline is ready an object is skipped by three's own
// isReady() check, so nothing draws half-built. Always compiled in the frame, as before:
//   - anything outside `scene` (full-screen post passes, thumbnails), shadow maps and cube probes: a pass that sat out would leave its target empty,
//     and some of those are drawn only once;
//   - an object already on screen whose state changed: it must not blink out. three throws the render object away when a material changes version
//     (weather, a quality step), so what has drawn is remembered per object and pass, not read off the render object;
//   - whatever `accept` refuses.
import { installBackgroundCompile, type BackgroundCompile } from './backgroundCompile';

type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface AsyncPipelines {
  enabled: boolean;
  /** shader building in the background (compileAsync), and how much of a frame it may take */
  compile: BackgroundCompile | null;
  stats(): { started: number; done: number; failed: number; pending: number; sync: number; waitMs: number };
}

export function installAsyncPipelines(rendererIn: object, scene: object, accept: (object: object) => boolean = () => true): AsyncPipelines | null {
  const renderer = rendererIn as AnyObj;
  const pipes = renderer._pipelines as AnyObj | undefined, backend = renderer.backend as AnyObj | undefined;
  if (!pipes || !backend?.isWebGPUBackend || typeof pipes._getRenderPipeline !== 'function' || typeof pipes.isReady !== 'function') return null;
  const st = { started: 0, done: 0, failed: 0, pending: 0, sync: 0, waitMs: 0 };
  const api: AsyncPipelines = { enabled: true, compile: installBackgroundCompile(rendererIn), stats: () => ({ ...st }) };
  const orig = pipes._getRenderPipeline as (...a: unknown[]) => AnyObj;
  const drawn = new WeakMap<object, Set<unknown>>();                  // object -> render contexts it already has a pipeline in
  const seen = (ro: AnyObj): boolean => drawn.get(ro.object)?.has(ro.context?.id) === true;
  const mark = (ro: AnyObj): void => { if (!ro.object) return; let s = drawn.get(ro.object); if (!s) drawn.set(ro.object, s = new Set()); s.add(ro.context?.id); };

  pipes._getRenderPipeline = function (this: AnyObj, ro: AnyObj, vertex: unknown, fragment: unknown, cacheKey: unknown, promises: unknown[] | null) {
    const fresh = promises === null || promises === undefined;
    const ok = fresh && api.enabled && ro.scene === scene && this.get(ro).pipeline === undefined && !seen(ro)
      && !ro.camera?.isShadowCamera && ro.material?.isShadowNodeMaterial !== true && !/^ShadowMaterial$/.test(ro.material?.name ?? '')
      && !ro.object?.isQuadMesh && ro.camera?.isPerspectiveCamera === true
      && !renderer.getRenderTarget?.()?.isCubeRenderTarget && accept(ro.object);
    if (!ok) { if (fresh) { st.sync++; mark(ro); } return orig.call(this, ro, vertex, fragment, cacheKey, promises); }
    const mine: Promise<unknown>[] = [];
    const pipeline = orig.call(this, ro, vertex, fragment, cacheKey, mine);
    if (!mine.length) { if (backend.get(pipeline).pipeline) mark(ro); return pipeline; }   // shared with an object that is still compiling: not drawn yet
    st.started++; st.pending++;
    const t0 = performance.now();
    void Promise.all(mine).catch(() => undefined).then(() => {
      st.pending--; st.waitMs += performance.now() - t0;
      mark(ro);
      if (backend.get(pipeline).pipeline) { st.done++; return; }
      st.failed++;                                                    // once more the ordinary way, which reports what is wrong with it
      if (pipeline.usedTimes > 0) try { backend.createRenderPipeline(ro, null); } catch (e) { console.warn('[playkit] pipeline failed', e); }
    });
    return pipeline;
  };
  return api;
}
