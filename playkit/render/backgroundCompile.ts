// playkit/render/backgroundCompile.ts
// renderer.compileAsync that really stays in the background, for every Playkit game on WebGPU.
//
// three r184's compileAsync is meant to yield while it builds a shader, but for each object it first asks for the geometry's attributes, and those need
// the finished shader: the whole build runs there, in one go, and the yielding builder after it finds it done. A detailed material is 60-110 ms of
// that on a laptop (Apex, 2026-12-25), one after another, while the player is driving. Here the shader is built first, in stages, and the attributes
// come after. Each build also keeps the render target and outputs it was asked for: after the first yield three read whatever pass was running by then.
//
// `budgetMs` is how much of a frame all of it together may take: no limit while a loading screen is up, a few ms while the game runs.
type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface BackgroundCompile {
  enabled: boolean;
  /** milliseconds of background building per frame; Infinity (the default) only yields between stages. A slow frame allows a share of itself instead,
   *  so the work takes about as long on any machine */
  budgetMs: number;
  /** the same for what the picture is missing (`urgent`): a hole in the road is worse than a slower frame */
  urgentMs: number;
  /** set while calling compileAsync: what is asked for goes before everything else in line (a room being made ready behind a curtain) */
  front: boolean;
  /** build one shader in stages inside the budget (what builder.buildAsync() does, with a say in when it goes on). `urgent`: the picture is missing it, so it goes before warm-ups, the largest first (`size`, metres) */
  build(builder: object, urgent?: boolean, size?: number): Promise<unknown>;
  stats(): { objects: number; built: number; pending: number; maxStageMs: number; waiting: number };
}

/** the longest it holds the thread at a time where the budget sets no limit; half a frame where frames are slower than that */
const SLICE = 30;
/** shaders the graphics driver is given at a time where the budget is 10 ms or more */
const AT_ONCE = 6;
const STAGES = ['setup', 'analyze', 'generate'], SHADERS = ['fragment', 'vertex', 'compute'];
const later = (): Promise<void> => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
/** the next frame, or a moment later in a hidden tab, where frames stop */
const frame = (): Promise<void> => new Promise((r) => {
  let done = false; const go = (): void => { if (!done) { done = true; r(); } };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(go, 0)); setTimeout(go, 250);
});
const made = new WeakMap<object, BackgroundCompile>();

export function installBackgroundCompile(rendererIn: object): BackgroundCompile | null {
  const renderer = rendererIn as AnyObj, nodes = renderer._nodes as AnyObj | undefined;
  const had = made.get(rendererIn); if (had) return had;
  if (!nodes || !renderer.backend?.isWebGPUBackend || typeof renderer.compileAsync !== 'function' || typeof renderer._createObjectPipeline !== 'function'
    || typeof nodes._createNodeBuilder !== 'function' || typeof nodes._createNodeBuilderState !== 'function' || typeof nodes.getForRenderCacheKey !== 'function') return null;
  const st = { objects: 0, built: 0, pending: 0, maxStageMs: 0 };
  let spent = 0, turn: Promise<void> | null = null, serial = 0, moving = false, frameMs = 16, frameAt = 0;
  const nextFrame = (): Promise<void> => (turn ??= frame().then(() => { const now = performance.now(); frameMs = frameMs * 0.6 + Math.min(1000, now - frameAt) * 0.4; frameAt = now; spent = 0; turn = null; }));
  const slow = (share: number): number => (frameMs > 25 ? frameMs * share : 0);
  const allowed = (rank: number): number => (rank < 1e9 ? Math.max(api.urgentMs, slow(0.2)) : Math.max(api.budgetMs, slow(0.08)));   // (small shares: this work is part of the frame it is measured by)
  const used = (t0: number): void => { const ms = performance.now() - t0; spent += ms; if (ms > st.maxStageMs) st.maxStageMs = ms; void nextFrame(); };
  // Whoever wants to go on stands in line and is let on one at a time, once the frame has room; what was begun first is finished first.
  // As much runs in one go as the frame allows: one stage per trip through the browser's task queue got one stage between two slow frames (96 of 477
  // shaders in 40 s, and no road, 2026-12-25).
  const line: { rank: number; go: () => void }[] = [];
  const move = async (): Promise<void> => {
    moving = true;
    await later();
    let since = performance.now();
    while (line.length) {
      let k = 0; for (let i = 1; i < line.length; i++) if (line[i].rank < line[k].rank) k = i;
      if (spent >= allowed(line[k].rank)) { await nextFrame(); since = performance.now(); continue; }
      line.splice(k, 1)[0].go();
      for (let i = 0; i < 6; i++) await null;                                  // the stage runs, and the build it belongs to stands in line again
      if (performance.now() - since > Math.max(SLICE, slow(0.5))) { await later(); since = performance.now(); }
    }
    moving = false;
  };
  const room = (rank: number): Promise<void> => new Promise((go) => { line.push({ rank, go }); if (!moving) void move(); });
  const api: BackgroundCompile = {
    enabled: true, front: false, budgetMs: Infinity, urgentMs: Infinity, stats: () => ({ ...st, waiting: line.length }),
    async build(b0, urgent = false, size = 0) {
      const b = b0 as AnyObj, rank = ++serial * 1e-6 + (urgent ? -Math.min(5000, size) : 1e9);
      if (typeof b.flowNode !== 'function' || typeof b.buildCode !== 'function') return b.buildAsync();
      let t = performance.now(); b.prebuild(); used(t);
      for (const stage of STAGES) for (const shader of SHADERS) {
        await room(rank);
        t = performance.now();
        b.setBuildStage(stage);
        if (shader === SHADERS[0] && b.context.position?.isNode) b.flowNodeFromShaderStage('vertex', b.context.position);
        b.setShaderStage(shader);
        for (const node of b.flowNodes[shader]) { if (stage === 'generate') b.flowNode(node); else node.build(b); }
        used(t);
      }
      await room(rank); t = performance.now();
      b.setBuildStage(null); b.setShaderStage(null); b.buildCode(); b.buildUpdateNodes(); used(t);
      return b;
    },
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
  /** one build per shader, however many objects or callers wait for it */
  const building = new Map<unknown, Promise<void>>();
  const shaderFor = async (ro: AnyObj, view: AnyObj, front: boolean): Promise<void> => {
    const key = nodes.getForRenderCacheKey(ro), data = nodes.get(ro) as AnyObj;
    if (data.nodeBuilderState !== undefined || nodes.nodeBuilderCache.get(key) !== undefined) return;
    let job = building.get(key);
    if (!job) {
      job = (async () => {
        const builder = nodes._createNodeBuilder(ro, ro.material) as AnyObj; builder.renderer = view;
        await api.build(builder, front, front ? 5000 : 0);
        builder.renderer = renderer;
        if (nodes.nodeBuilderCache.get(key) === undefined) nodes.nodeBuilderCache.set(key, nodes._createNodeBuilderState(builder));
        st.built++;
      })().catch(() => { /* built the ordinary way below, which reports what is wrong with it */ }).finally(() => building.delete(key));
      building.set(key, job);
    }
    await job;
  };
  renderer.compileAsync = function (this: AnyObj, ...args: unknown[]): Promise<void> {
    if (!api.enabled || this._initialized === false) return compile.apply(this, args);
    const items: Item[] = [], outer = taking, front = api.front;
    taking = items;
    let gathered: Promise<void>;
    try { gathered = compile.apply(this, args); } finally { taking = outer; }          // (three gathers its list before its first await)
    return gathered.then(async () => {
      const rank = ++serial * 1e-6 + (front ? -5000 : 1e9), mine: Promise<unknown>[] = [];
      for (const it of items) {
        st.pending++;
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
            while (flying.size >= (api.budgetMs >= 10 ? AT_ONCE : 1)) await Promise.race(flying).catch(() => undefined);
          }
          st.objects++;
        } finally { st.pending--; }
      }
      await Promise.all(mine);
    });
  };
  made.set(rendererIn, api);
  return api;
}
