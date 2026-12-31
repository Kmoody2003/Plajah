// playkit/render/backgroundCompile.ts
// renderer.compileAsync that really stays in the background, for every Playkit game on WebGPU.
//
// three r184's compileAsync is meant to yield while it builds a shader, but for each object it first asks for the geometry's attributes, and those need
// the finished shader: the whole build runs there, in one go, and the yielding builder after it finds it done. A detailed material is 60-110 ms of
// that on a laptop (Apex, 2026-12-25), one after another, while the player is driving. Here the shader is built first, in stages, and the attributes
// come after. Each build also keeps the render target and outputs it was asked for: after the first yield three read whatever pass was running by then.
//
// `budgetMs` is how much of a frame all of it together may take: no limit while a loading screen is up, a few ms while the game runs.
import { installShaderShare } from './shaderShare';
import { installFastNodes } from './fastNodes';

type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface BackgroundCompile {
  enabled: boolean;
  /** milliseconds of background building per frame; Infinity (the default) only yields between stages. A slow frame allows a share of itself instead,
   *  so the work takes about as long on any machine */
  budgetMs: number;
  /** the same for what the picture is missing (`urgent`): a hole in the road is worse than a slower frame */
  urgentMs: number;
  /** false: the budgets are kept however slow the frames are. True (the default) lets it have a share of a slow frame, which finishes sooner and keeps the frames slow */
  stretch: boolean;
  /** shaders the graphics driver works on at once, on its own threads; 0 (the default): six with a budget of 10 ms or more, else one. A small budget need not mean a slow driver:
   *  one at a time is about three a second, however idle the page is */
  atOnce: number;
  /** asked before each stage: false, and it waits for the next frame (a page whose workers take turns, playkit's workPace); `spent` hears what each stage took */
  may: (() => boolean) | null;
  spent: ((ms: number) => void) | null;
  /** true: its timers go past a line the page keeps for short ones (workPace.ts): it has its own allowance, and what waits for a shader is missing from the picture */
  ownTimers: boolean;
  /** set while calling compileAsync: what is asked for goes before everything else in line (a room being made ready behind a curtain) */
  front: boolean | number;                                                     // (a number: how far to the front; 2 goes before 1, and 1 is `true`)
  /** build one shader in stages inside the budget (what builder.buildAsync() does, with a say in when it goes on). `urgent`: the picture is missing it, so it goes before warm-ups, the largest first (`size`, metres) */
  build(builder: object, urgent?: boolean, size?: number, level?: number, key?: unknown): Promise<unknown>;
  /** is the shader of this key being built already, for anyone? Asked with `urgent`, that build moves up the line: the same shader was often built twice, side by side */
  building(key: unknown, urgent?: boolean, size?: number): boolean;
  /** `first`: of the pending ones, those asked for with `front` of 1 or more; `ahead`: shaders being built that go before all of those (the ground under the picture) */
  stats(): { objects: number; built: number; pending: number; first: number; ahead: number; maxStageMs: number; waiting: number };
}

/** the longest it holds the thread at a time where the budget sets no limit; half a frame where frames are slower than that */
const SLICE = 30;
/** shaders the graphics driver is given at a time where the budget is 10 ms or more */
const AT_ONCE = 6;
const STAGES = ['setup', 'analyze', 'generate'], SHADERS = ['fragment', 'vertex', 'compute'];
const atOnce = globalThis.setTimeout.bind(globalThis); let ownTimers = false;                 // (taken before a page may put its timers in a line)
const soon = (go: () => void, ms: number): void => { if (ownTimers) atOnce(go, ms); else setTimeout(go, ms); };
const later = (): Promise<void> => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
/** the next frame, or a moment later in a hidden tab, where frames stop */
const frame = (): Promise<void> => new Promise((r) => {
  let done = false; const go = (): void => { if (!done) { done = true; r(); } };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => soon(go, 0)); soon(go, 250);
});
const made = new WeakMap<object, BackgroundCompile>();

export function installBackgroundCompile(rendererIn: object): BackgroundCompile | null {
  const renderer = rendererIn as AnyObj, nodes = renderer._nodes as AnyObj | undefined;
  const had = made.get(rendererIn); if (had) return had;
  if (!nodes || !renderer.backend?.isWebGPUBackend || typeof renderer.compileAsync !== 'function' || typeof renderer._createObjectPipeline !== 'function'
    || typeof nodes._createNodeBuilder !== 'function' || typeof nodes._createNodeBuilderState !== 'function' || typeof nodes.getForRenderCacheKey !== 'function') return null;
  installShaderShare(rendererIn); installFastNodes();
  const st = { objects: 0, built: 0, pending: 0, first: 0, maxStageMs: 0 };
  let spent = 0, turn: Promise<void> | null = null, serial = 0, moving = false, frameMs = 16, frameAt = 0;
  const nextFrame = (): Promise<void> => (turn ??= frame().then(() => { const now = performance.now(); frameMs = frameMs * 0.6 + Math.min(1000, now - frameAt) * 0.4; frameAt = now; spent = 0; turn = null; }));
  const slow = (share: number): number => (api.stretch && frameMs > 25 ? frameMs * share : 0);
  const allowed = (rank: number): number => (rank < 1e9 ? Math.max(api.urgentMs, slow(0.2)) : Math.max(api.budgetMs, slow(0.08)));   // (small shares: this work is part of the frame it is measured by)
  const used = (t0: number): void => { const ms = performance.now() - t0; spent += ms; api.spent?.(ms); if (ms > st.maxStageMs) st.maxStageMs = ms; void nextFrame(); };
  // Whoever wants to go on stands in line and is let on one at a time, once the frame has room; what was begun first is finished first.
  // As much runs in one go as the frame allows: one stage per trip through the browser's task queue got one stage between two slow frames (96 of 477
  // shaders in 40 s, and no road, 2026-12-25).
  interface Rank { v: number }                                               // (an object: a build already in line can be moved up)
  const line: { rank: Rank; go: () => void }[] = [];
  const move = async (): Promise<void> => {
    moving = true;
    await later();
    let since = performance.now();
    while (line.length) {
      let k = 0; for (let i = 1; i < line.length; i++) if (line[i].rank.v < line[k].rank.v) k = i;
      if (spent >= allowed(line[k].rank.v) || (api.may && !api.may())) { await nextFrame(); since = performance.now(); continue; }
      line.splice(k, 1)[0].go();
      for (let i = 0; i < 6; i++) await null;                                  // the stage runs, and the build it belongs to stands in line again
      if (performance.now() - since > Math.max(SLICE, slow(0.5))) { await later(); since = performance.now(); }
    }
    moving = false;
  };
  /** one build per shader, however many objects or callers wait for it */
  const building = new Map<unknown, Promise<unknown>>(), ranks = new Map<unknown, Rank>();
  const rankOf = (urgent: boolean, size: number, level: number): number => ++serial * 1e-6 + (urgent ? -Math.min(5000, size) - 1000 * (level - 1) : 1e9);
  const room = (rank: Rank): Promise<void> => new Promise((go) => { line.push({ rank, go }); if (!moving) void move(); });
  const api: BackgroundCompile = {
    enabled: true, front: false, stretch: true, atOnce: 0, may: null, spent: null, get ownTimers() { return ownTimers; }, set ownTimers(v: boolean) { ownTimers = v; }, budgetMs: Infinity, urgentMs: Infinity, stats: () => { let ahead = 0; for (const r of ranks.values()) if (r.v < -5000.5) ahead++; return { ...st, ahead, waiting: line.length }; },
    building(key, urgent = false, size = 0) {
      if (!building.has(key)) return false;
      const r = ranks.get(key); if (r && urgent) r.v = Math.min(r.v, rankOf(true, size, 1));
      return true;
    },
    build(b0, urgent = false, size = 0, level = 1, key) {
      const rank: Rank = { v: rankOf(urgent, size, level) }, job = stages(b0 as AnyObj, rank);
      if (key !== undefined && !building.has(key)) {
        building.set(key, job); ranks.set(key, rank);
        const over = (): void => { building.delete(key); ranks.delete(key); }; job.then(over, over);
      }
      return job;
    },
  };
  const stages = async (b: AnyObj, rank: Rank): Promise<unknown> => {
    {
      if (typeof b.flowNode !== 'function' || typeof b.buildCode !== 'function') return b.buildAsync();
      let t = performance.now(); b.prebuild(); used(t);
      for (const stage of STAGES) for (const shader of SHADERS) {
        await room(rank);
        t = performance.now();
        b.setBuildStage(stage);
        if (shader === SHADERS[0] && b.context.position?.isNode) b.flowNodeFromShaderStage('vertex', b.context.position);
        b.setShaderStage(shader);
        const list = b.flowNodes[shader];
        const cap = allowed(rank.v);
        const sliceCap = cap < 25 ? Math.max(2.5, Math.min(6, cap)) : Infinity;
        for (let ni = 0; ni < list.length; ni++) {
          const node = list[ni];
          if (stage === 'generate') b.flowNode(node); else node.build(b);
          if ((ni & 7) === 7 && sliceCap < Infinity && performance.now() - t >= sliceCap) {
            used(t);
            await room(rank);
            t = performance.now();
            b.setBuildStage(stage);
            b.setShaderStage(shader);
          }
        }
        used(t);
      }
      await room(rank); t = performance.now();
      b.setBuildStage(null); b.setShaderStage(null); b.buildCode(); b.buildUpdateNodes(); used(t);
      return b;
    }
  };

  type Item = AnyObj & { view: AnyObj };
  const flying = new Set<Promise<unknown>>();                                  // with the graphics driver now
  let taking: Item[] | null = null;
  const compile = renderer.compileAsync as (...a: unknown[]) => Promise<void>, queueUp = renderer._createObjectPipeline as (...a: unknown[]) => void;
  renderer._createObjectPipeline = function (this: AnyObj, object: unknown, material: unknown, scene: unknown, camera: unknown, lightsNode: unknown, group: unknown, clippingContext: unknown, passId: unknown) {
    if (!taking || this._compilationPromises === null) return queueUp.call(this, object, material, scene, camera, lightsNode, group, clippingContext, passId);
    const rt = renderer.getRenderTarget(), mrt = renderer.getMRT(), face = renderer.getActiveCubeFace?.(), mip = renderer.getActiveMipmapLevel?.(), out = renderer.getOutputRenderTarget?.() ?? null;
    const view = Object.create(renderer, { getRenderTarget: { value: () => rt }, getMRT: { value: () => mrt }, getActiveCubeFace: { value: () => face }, getActiveMipmapLevel: { value: () => mip }, getOutputRenderTarget: { value: () => out } });
    taking.push({ object, material, scene, camera, lightsNode, group, clippingContext, passId, renderContext: this._currentRenderContext, view });
  };
  const shaderFor = async (ro: AnyObj, view: AnyObj, front: boolean | number): Promise<void> => {
    const key = nodes.getForRenderCacheKey(ro), data = nodes.get(ro) as AnyObj;
    if (data.nodeBuilderState !== undefined || nodes.nodeBuilderCache.get(key) !== undefined) return;
    let job = building.get(key);
    if (job) { const r = ranks.get(key); if (r && front) r.v = Math.min(r.v, rankOf(true, 5000, Number(front) || 1)); }
    if (!job) {
      const rank: Rank = { v: rankOf(!!front, front ? 5000 : 0, Number(front) || 1) }; ranks.set(key, rank);
      job = (async () => {
        const builder = nodes._createNodeBuilder(ro, ro.material) as AnyObj; builder.renderer = view;
        await stages(builder, rank);
        builder.renderer = renderer;
        if (nodes.nodeBuilderCache.get(key) === undefined) nodes.nodeBuilderCache.set(key, nodes._createNodeBuilderState(builder));
        st.built++;
      })().catch(() => { /* built the ordinary way below, which reports what is wrong with it */ }).finally(() => { building.delete(key); ranks.delete(key); });
      building.set(key, job);
    }
    try { await job; } catch { /* the same */ }
  };
  renderer.compileAsync = function (this: AnyObj, ...args: unknown[]): Promise<void> {
    if (!api.enabled || this._initialized === false) return compile.apply(this, args);
    const items: Item[] = [], outer = taking, front = api.front;
    taking = items;
    let gathered: Promise<void>;
    try { gathered = compile.apply(this, args); } finally { taking = outer; }          // (three gathers its list before its first await)
    return gathered.then(async () => {
      const rank: Rank = { v: ++serial * 1e-6 + (front ? -4000 - 1000 * Number(front) : 1e9) }, mine: Promise<unknown>[] = [];
      for (const it of items) {
        st.pending++; if (Number(front) >= 1) st.first++;
        try {
          await room(rank);
          const ro = renderer._objects.get(it.object, it.material, it.scene, it.camera, it.lightsNode, it.renderContext, it.clippingContext, it.passId) as AnyObj;
          ro.drawRange = it.object.geometry.drawRange; ro.group = it.group;
          await shaderFor(ro, it.view, front);
          await room(rank);
          const t = performance.now(), waits: Promise<unknown>[] = [];
          nodes.getForRender(ro);
          renderer._geometries.updateForRender(ro);
          nodes.updateBefore(ro); nodes.updateForRender(ro); renderer._bindings.updateForRender(ro);
          renderer._pipelines.getForRender(ro, waits);
          used(t);
          nodes.updateAfter(ro);
          // The graphics driver takes up to a second over a big shader, off this thread, and works on several at once. Where there is room for it they are handed over
          // together; while the game is held to a few ms a frame they still go one by one. (One by one, twelve musicians took a minute to walk on, 2026-12-25.)
          if (waits.length) {
            const one = Promise.all(waits).finally(() => flying.delete(one)); flying.add(one); mine.push(one); one.catch(() => undefined);
            while (flying.size >= (api.atOnce || (api.budgetMs >= 10 ? AT_ONCE : 1))) await Promise.race(flying).catch(() => undefined);
          }
          st.objects++;
        } finally { st.pending--; if (Number(front) >= 1) st.first--; }
      }
      await Promise.all(mine);
    });
  };
  made.set(rendererIn, api);
  return api;
}
