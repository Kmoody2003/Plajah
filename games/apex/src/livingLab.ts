// games/apex/src/livingLab.ts  (living-lab.html)
//
// Step 2 of docs/PLAYKIT_LIVING_SURFACES.md: does remembering walls and road make a wet city block at night cheaper to draw than the Plajah renderer
// does today? The frame is plain WebGPU (no three.js renderer), into the four pictures the game's frame asks for, so every pass can be timed on the card.
import { PerspectiveCamera, Matrix4 } from 'three/webgpu';
import { buildPJWorld, pjWorldReady } from '../../../playkit/world/pjworld/format';
import { PJWorldRenderer, type PJLayer, type PJRenderView, type PJScene, type PJTarget } from '../../../playkit/world/pjworld/renderer';
import { NIGHT_BUFFER_FLOATS, packNight } from '../../../playkit/world/radiance/nightField';
import { loadArchTextureSet, releaseArchImages } from './pjWorldArch';
import { chartParts } from '../../../playkit/world/pjworld/charts';
import { LampLists } from '../../../playkit/world/pjworld/lampLists';
import { SurfaceMemory } from '../../../playkit/world/pjworld/surfaceMemory';
import { buildBlock, lightFixed, stepBlock } from './livingBlock';

const q = new URLSearchParams(location.search), hud = document.getElementById('hud')!, W = Number(q.get('w') ?? 1920), H = Number(q.get('h') ?? 1080);
const FORMATS: GPUTextureFormat[] = ['rgba16float', 'rgba16float', 'rgba16float', 'rgba16float'], LAYERS: PJLayer[] = ['color', 'normal', 'metalRough', 'velocity'], DEPTH: GPUTextureFormat = 'depth24plus-stencil8';

/** what is left out of the current renderer's shader, to see what each part costs */
const CUT: Record<string, [string, string][]> = {
  matter: [['if (CLASS == 0u) { s = opaqueSurface(c, m); }', 'if (CLASS == 0u) { s.color = vec3f(0.2); s.normal = c.n; s.roughness = 0.4; s.metalness = 0.0; s.emissive = vec3f(0.0); }']],
  bounce: [['lit += nightBounce(c.p, N) * diffuse * s.ao / PI;', '']],
  // the loop as it was before lamp lists, to prove the picture did not move
  oldloop: [['while (lampsHere != 0u) {\n      let i = firstTrailingBit(lampsHere); lampsHere &= lampsHere - 1u;', 'for (var i = 0u; i < u32(night.count); i++) {']],
  lamps: [['var lampsHere = (1u << u32(night.count)) - 1u;', 'var lampsHere = 0u;']],
};

async function main(): Promise<void> {
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: q.has('intel') ? 'low-power' : 'high-performance' }); if (!adapter) throw new Error('no WebGPU');
  const want = ['timestamp-query', 'float32-filterable', 'texture-compression-bc', 'rg11b10ufloat-renderable'].filter((f) => adapter.features.has(f)) as GPUFeatureName[];
  const device = await adapter.requestDevice({ requiredFeatures: want, requiredLimits: { maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize, maxBufferSize: adapter.limits.maxBufferSize, maxColorAttachmentBytesPerSample: Math.min(adapter.limits.maxColorAttachmentBytesPerSample, 64) } });
  const errors: string[] = []; device.addEventListener('uncapturederror', (e) => { errors.push((e as GPUUncapturedErrorEvent).error.message); hud.textContent = errors[0]; });
  // ?heavy=n: the wall and road material worked out n times over, to stand in for a richer one (step 3's layers) in every mode alike
  const heavy = Number(q.get('heavy') ?? 1);
  if (heavy > 1) { const real = device.createShaderModule.bind(device), name = 'fn opaqueSurface(c: Common, m: Material) -> Surface {';
    device.createShaderModule = (d) => real({ ...d, code: d.code.replace(name, () => `fn opaqueSurface(c0: Common, m: Material) -> Surface { var c = c0; var s = opaqueOnce(c, m); ${Array.from({ length: heavy - 1 }, (_, i) => `c.p = c0.p + ${i + 1}e-3; c.uvAny = c0.uvAny + ${i + 1}e-3; c.metres = c0.metres + ${i + 1}e-3; { let o = opaqueOnce(c, m); s.color = mix(s.color, o.color, 1e-3); s.roughness = mix(s.roughness, o.roughness, 1e-3); s.normal = mix(s.normal, o.normal, 1e-3); s.emissive = mix(s.emissive, o.emissive, 1e-3); }`).join(' ')} return s; }\nfn opaqueOnce(c: Common, m: Material) -> Surface {`) }); }
  await pjWorldReady;
  const block = await buildBlock(), world = buildPJWorld('block', block.parts, block.materials), split = chartParts(block.parts, block.materials, Number(q.get('area') ?? 1.5)), charted = buildPJWorld('block-charted', split.parts, split.materials);
  const sets = new Map(await Promise.all([...new Set(world.materials.map((m) => m.textureSet))].map(async (s) => [s, await loadArchTextureSet(s, 1024)] as const)));
  const make = (cut: string[], w = world): PJWorldRenderer => {
    const real = device.createShaderModule.bind(device), r = new PJWorldRenderer(device, w, sets, { textureSize: 1024, anisotropy: 4 }); if (!cut.length) return r;
    const draw = r.draw.bind(r);
    r.draw = (...a) => { device.createShaderModule = (d) => { let code = d.code; if (d.label?.startsWith('pjworld-surface')) for (const c of cut) for (const [from, to] of CUT[c]) { if (!code.includes(from)) throw new Error(`cut ${c} no longer matches`); code = code.replace(from, to); } return real({ ...d, code }); }; try { return draw(...a); } finally { device.createShaderModule = real; } };
    return r;
  };
  const now = make([]), ours = make([], charted), cuts = new Map<string, PJWorldRenderer>(); for (const c of (q.get('cuts') ?? '').split('.').filter(Boolean)) cuts.set(c, make(c.split('_')));
  releaseArchImages();

  const camera = new PerspectiveCamera(62, W / H, 0.3, 3000), vp = new Matrix4(), prev = new Matrix4(), axes = new Float32Array(9), nightData = new Float32Array(NIGHT_BUFFER_FLOATS);
  const night = device.createBuffer({ size: nightData.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  const tex = (format: GPUTextureFormat, usage = 0): GPUTexture => device.createTexture({ size: [W, H], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | usage });
  const nightMove = device.createBuffer({ size: nightData.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }), nightFixed = device.createBuffer({ size: nightData.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  let lamps = block.lamps; const fixLight = (): void => { packNight(block.fixed, 1, 1.2, nightData); device.queue.writeBuffer(nightFixed, 0, nightData); }; fixLight();
  const targets = FORMATS.map((f) => tex(f)), views = targets.map((t) => t.createView()), depth = tex(DEPTH), depthView = depth.createView(), ids = tex('r32uint'), idView = ids.createView();
  const scene: PJScene = { sunDirection: [0.4, 0.8, 0.45], sunColor: [0.05, 0.06, 0.09], sky: [0.05, 0.065, 0.1], ground: [0.02, 0.02, 0.02], night: 1, wet: Number(q.get('wet') ?? 0.85), overcast: 0.4, nightLight: night };
  const T0 = camera.near * Math.tan(31 * Math.PI / 180), lens = new Matrix4().makePerspective(-T0 * W / H, T0 * W / H, T0, -T0, camera.near, camera.far, 2001 as never);
  let at = 0;
  const place = (s: number): PJRenderView => {
    at = s; stepBlock(s, block.field, lamps, camera, block.moving); packNight(block.field, 1, 1.2, nightData); device.queue.writeBuffer(night, 0, nightData);
    // the same lamps and cars, with the bounce of what moves only: the rest is remembered
    nightData.set([block.moving.originX, block.moving.originZ], 4); nightData.set(block.moving.grid, nightData.length - block.moving.grid.length); device.queue.writeBuffer(nightMove, 0, nightData);
    prev.copy(vp); vp.multiplyMatrices(lens, camera.matrixWorldInverse);
    const e = camera.matrixWorld.elements; for (let i = 0; i < 9; i++) axes[i] = e[Math.floor(i / 3) * 4 + i % 3];
    return { viewProj: vp.elements, camera: camera.position.toArray(), shadow: false, axes, pixelScale: H / 2 / Math.tan(31 * Math.PI / 180), maxErrorPx: 1, motion: { now: vp.elements, prev: prev.elements } } as PJRenderView;
  };

  // ---- timing: one span per mode, from the first pass of the frame to the last
  const Q = 16, qs = device.createQuerySet({ type: 'timestamp', count: Q }), qb = device.createBuffer({ size: Q * 8, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
  let mark = 0; const span = (first: boolean, last: boolean): GPURenderPassTimestampWrites | undefined => (first || last ? { querySet: qs, ...(first ? { beginningOfPassWriteIndex: mark++ } : {}), ...(last ? { endOfPassWriteIndex: mark++ } : {}) } : undefined);
  const readMarks = async (): Promise<number[]> => {
    const n = mark, out = device.createBuffer({ size: Q * 8, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), enc = device.createCommandEncoder();
    enc.resolveQuerySet(qs, 0, n, qb, 0); enc.copyBufferToBuffer(qb, 0, out, 0, Q * 8); device.queue.submit([enc.finish()]); await out.mapAsync(GPUMapMode.READ);
    const t = [...new BigUint64Array(out.getMappedRange().slice(0, n * 8))]; out.destroy(); return t.map((x) => Number(x - t[0]) / 1e6);
  };
  const colours = (load: GPULoadOp): GPURenderPassColorAttachment[] => views.map((view) => ({ view, loadOp: load, storeOp: 'store', clearValue: [0, 0, 0, 0] }));
  const target: PJTarget = { colorFormats: FORMATS, depthFormat: DEPTH, samples: 1, layers: LAYERS }, done: PJTarget = { ...target, depthDone: true };

  /** the renderer as it is; `first` lays depth down before shading */
  const drawNow = (r: PJWorldRenderer, v: PJRenderView, first: boolean, list = false, sc = scene): void => {
    r.setScene(list ? listed : sc); r.cull(r, v); const enc = device.createCommandEncoder();
    if (first) { const p = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: depthView, depthLoadOp: 'clear', depthClearValue: 1, depthStoreOp: 'store', stencilLoadOp: 'clear', stencilStoreOp: 'store' }, timestampWrites: span(true, true) }); r.drawDepth(p, r, DEPTH); p.end(); if (list) lists.run(enc, v, depth, night, lens.elements, span(true, true) as GPUComputePassTimestampWrites); }
    const p = enc.beginRenderPass({ colorAttachments: colours('clear'), depthStencilAttachment: { view: depthView, depthLoadOp: first ? 'load' : 'clear', depthClearValue: 1, depthStoreOp: 'store', stencilLoadOp: 'clear', stencilStoreOp: 'store' }, timestampWrites: span(true, true) });
    r.draw(p, r, first ? done : target, false); p.end(); device.queue.submit([enc.finish()]);
  };
  /** the same, for the pass that reads the memory back */
  const CUT_MEM: Record<string, [string, string][]> = { bounce: CUT.bounce, lamps: CUT.lamps,
    grad: [['textureSampleGrad(poolA, poolSamp, uv, gx, gy)', 'textureSampleLevel(poolA, poolSamp, uv, 0.0)'], ['textureSampleGrad(poolB, poolSamp, uv, gx, gy)', 'textureSampleLevel(poolB, poolSamp, uv, 0.0)']],
    tex: [['textureSampleGrad(poolA, poolSamp, uv, gx, gy)', 'vec4f(0.2, 0.2, 0.2, 0.0)'], ['textureSampleGrad(poolB, poolSamp, uv, gx, gy)', 'vec4f(0.5, 0.5, 0.4, 0.0)'], ['textureSampleLevel(poolC, poolSamp, uv, 0.0).rgb', 'vec3f(0.1)']],
    all: [['let l = lightSurface(c, s, 0.0, frag.xy);', 'let l = Lit(vec4f(s.color + s.emissive, 1.0), s.normal, vec2f(s.metalness, s.roughness));']],
    lookup: [['slot = slotOf(keyOf(id, level, at.m));', 'slot = i32(hashOf(keyOf(id, level, at.m)) % 1000u);']] };
  const patch = (code: string): string => { for (const c of (q.get('memcut') ?? '').split('_').filter(Boolean)) for (const [from, to] of CUT_MEM[c]) { if (!code.includes(from)) throw new Error(`cut ${c} no longer matches`); code = code.replace(from, to); } return code; };
  const memory = (budget = Number(q.get('budget') ?? 48)): SurfaceMemory => new SurfaceMemory(device, ours, split.charts, { patch, tiles: Number(q.get('tiles') ?? 2048), budget, maxLevel: Number(q.get('far') ?? 4), depthFormat: DEPTH, layers: LAYERS, formats: FORMATS });
  const mem = memory(), TAN = Math.tan(31 * Math.PI / 180), lists = new LampLists(device, W, H), listed: PJScene = { ...scene, lampLists: lists.texture }, ways = new LampLists(device, W, H, 'directions'), wayed: PJScene = { ...scene, lampLists: ways.texture }; let answered: Promise<void> = Promise.resolve();
  mem.latency = Number(q.get('latency') ?? 1);
  mem.detail = q.has('detail');
  /** visibility first, then the remembered surfaces in one full-screen pass, then what is not remembered */
  const drawMemory = (M: SurfaceMemory, v: PJRenderView, showLevels = false): void => {
    const r = ours; r.setScene(listed); r.cull(r, v); M.begin(v, W, H, Math.tan(31 * Math.PI / 180), lamps.length); const enc = device.createCommandEncoder();
    const d = enc.beginRenderPass({ colorAttachments: [{ view: idView, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }], depthStencilAttachment: { view: depthView, depthLoadOp: 'clear', depthClearValue: 1, depthStoreOp: 'store', stencilLoadOp: 'clear', stencilStoreOp: 'store' }, timestampWrites: span(true, true) }); r.drawDepth(d, r, DEPTH, 1, true); d.end();
    lists.run(enc, v, depth, night, lens.elements, span(true, true) as GPUComputePassTimestampWrites); M.request(enc, ids, span(true, true) as GPUComputePassTimestampWrites); M.fill(enc, r, nightFixed, () => span(true, true));
    const p = enc.beginRenderPass({ colorAttachments: colours('clear'), depthStencilAttachment: { view: depthView, depthLoadOp: 'load', depthStoreOp: 'store', stencilLoadOp: 'load', stencilStoreOp: 'store' }, timestampWrites: span(true, true) });
    M.resolve(p, r, ids, nightMove, showLevels);
    r.draw(p, r, { ...done, remembered: true }, false); p.end(); device.queue.submit([enc.finish()]); answered = M.read();
  };
  /** the 8-bit picture a mode left behind, as shown */
  const picture = async (): Promise<Uint8Array> => {
    const row = Math.ceil(W * 8 / 256) * 256, out = device.createBuffer({ size: row * H, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), enc = device.createCommandEncoder(); enc.copyTextureToBuffer({ texture: targets[0] }, { buffer: out, bytesPerRow: row }, [W, H]); device.queue.submit([enc.finish()]); await out.mapAsync(GPUMapMode.READ);
    const h = new Uint16Array(out.getMappedRange()), px = new Uint8Array(W * H * 3); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) px[(y * W + x) * 3 + c] = SHOWN[h[y * row / 2 + x * 4 + c]]; out.destroy(); return px;
  };
  const SHOWN = Uint8Array.from({ length: 65536 }, (_, h) => { const e = (h >> 10) & 31, v = h & 0x8000 ? 0 : (e ? 2 ** (e - 15) * (1 + (h & 1023) / 1024) : 2 ** -14 * (h & 1023) / 1024) * 1.3; return Math.round(255 * Math.max(0, Math.min(1, (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14))) ** (1 / 2.2)); });
  /** per pixel, the largest of the three colours' differences: mean, share over 12 and over 32 of 255 */
  const apart = (a: Uint8Array, b: Uint8Array): { mean: number; over12: number; over32: number } => { let s = 0, m = 0, l = 0; for (let i = 0; i < a.length; i += 3) { const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])); s += d; if (d > 12) m++; if (d > 32) l++; } const n = a.length / 3; return { mean: +(s / n).toFixed(3), over12: +(100 * m / n).toFixed(3), over32: +(100 * l / n).toFixed(3) }; };
  const MODES: Record<string, (v: PJRenderView) => void> = { now: (v) => drawNow(now, v, false), depthFirst: (v) => drawNow(now, v, true), lampLists: (v) => drawNow(now, v, true, true), directions: (v) => { const enc = device.createCommandEncoder(); ways.run(enc, v, null, night, lens.elements, span(true, true) as GPUComputePassTimestampWrites); device.queue.submit([enc.finish()]); drawNow(now, v, false, false, wayed); }, chartedAlone: (v) => drawNow(ours, v, true), memory: (v) => drawMemory(mem, v), levels: (v) => drawMemory(mem, v, true) };
  for (const [k, r] of cuts) { MODES[`-${k}`] = (v) => drawNow(r, v, false); MODES[`depthFirst-${k}`] = (v) => drawNow(r, v, true); MODES[`lampLists-${k}`] = (v) => drawNow(r, v, true, true); }

  // ---- to the screen
  const canvas = document.body.appendChild(document.createElement('canvas')); canvas.width = W; canvas.height = H; const ctx = canvas.getContext('webgpu')!, cf = navigator.gpu.getPreferredCanvasFormat(); ctx.configure({ device, format: cf, alphaMode: 'opaque' });
  const showM = device.createShaderModule({ code: `@group(0) @binding(0) var t: texture_2d<f32>; @vertex fn v(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0); }
    @fragment fn f(@builtin(position) p: vec4f) -> @location(0) vec4f { let c = textureLoad(t, vec2i(p.xy), 0).rgb * 1.3; let a = clamp(c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)); return vec4f(pow(a, vec3f(1.0 / 2.2)), 1.0); }` });
  const showP = device.createRenderPipeline({ layout: 'auto', vertex: { module: showM, entryPoint: 'v' }, fragment: { module: showM, entryPoint: 'f', targets: [{ format: cf }] } }), showG = device.createBindGroup({ layout: showP.getBindGroupLayout(0), entries: [{ binding: 0, resource: views[0] }] });
  const show = (): void => { const enc = device.createCommandEncoder(), p = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }] }); p.setPipeline(showP); p.setBindGroup(0, showG); p.draw(3); p.end(); device.queue.submit([enc.finish()]); };
  const med = (l: number[], k = 0.5): number => +[...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * k))].toFixed(3);

  const lab = {
    ready: true, errors, settle: 80, modes: Object.keys(MODES), info: { charts: split.charts.length, chartedShare: +(split.chartedArea / split.area).toFixed(3), pool: `${mem.capacity} tiles ${(mem.bytes / 1e6).toFixed(0)} MB`, gpu: ((i) => `${i?.vendor} ${i?.architecture}`)((adapter as unknown as { info?: { vendor: string; architecture: string } }).info), triangles: world.triangleCount, clusters: world.clusterCount, classes: Object.fromEntries(Object.entries(world.classRanges).filter(([, v]) => v[1]).map(([k, v]) => [k, v[1]])) },
    draw(mode: string, s: number) { if (errors.length) throw new Error(`graphics error, nothing measured after it counts: ${errors[0].slice(0, 700)}`); mark = 0; MODES[mode](place(s)); show(); },
    /** every mode draws every place, in turn, `step` metres of street a frame (0.5 = 30 m/s at 60 a second). gpu = the first pass's start to the last pass's end; passes = each pass's own time */
    async compare(modes: string[], frames = 120, step = Number(q.get('step') ?? 0.5)) {
      const rows = new Map(modes.map((m) => [m, { gpu: [] as number[], cpu: [] as number[], pass: [] as number[][] }]));
      for (const m of modes) for (let i = 0; i < 16; i++) { lab.draw(m, 5); await answered; await device.queue.onSubmittedWorkDone(); }
      for (let i = 0; i < frames; i++) for (let k = 0; k < modes.length; k++) {
        const m = modes[(i + k) % modes.length], r = rows.get(m)!, v = place(5 + i * step); mark = 0; const t = performance.now(); MODES[m](v); r.cpu.push(performance.now() - t);
        const x = await readMarks(); await answered; if (errors.length) throw new Error(errors[0].slice(0, 700)); r.gpu.push(x[x.length - 1]); r.pass.push(Array.from({ length: x.length / 2 }, (_, j) => x[j * 2 + 1] - x[j * 2]));
      }
      return modes.map((m) => { const r = rows.get(m)!, most = Math.max(...r.pass.map((p) => p.length)); return { mode: m, gpu: med(r.gpu), gpu95: med(r.gpu, 0.95), cpu: med(r.cpu), passes: Array.from({ length: most }, (_, j) => med(r.pass.filter((p) => p.length === most).map((p) => p[j])).toFixed(2)).join(' + ') }; });
    },
    /** how far apart are two modes' pictures at a place, once both have settled? */
    async diff(a: string, b: string, places: number[]) {
      const out: unknown[] = []; for (const s of places) { for (let i = 0; i < 60; i++) place(s); /* the bounced light needs its frames to settle */ const px: Uint8Array[] = []; for (const m of [a, b]) { for (let i = 0; i < (m === 'memory' ? 90 : 3); i++) { lab.draw(m, s); await answered; } px.push(await picture()); } out.push({ s, ...apart(px[0], px[1]) }); } return out;
    },
    /** drive at `speed` m/s, 60 frames a second, and hold the memory's picture against the exact one along the way; `off` = turn that lamp out half way */
    async drive(speed: number, frames = 120, off = -1) {
      const rows: unknown[] = []; Object.assign(mem.stats, { filled: 0, evicted: 0, refused: 0 }); let worst = 0;
      for (let i = 0; i < 60; i++) { lab.draw('memory', 5); await answered; }
      for (let i = 0; i <= frames; i++) {
        const s = 5 + i * speed / 60;
        if (off >= 0 && i === frames / 2) { lamps = lamps.map((l, k) => (k === off ? { ...l, r: 0, g: 0, b: 0 } : l)); lightFixed(block.fixed, lamps); fixLight(); mem.relight(); }
        const v = place(s); mark = 0; MODES.memory(v); await answered; worst = Math.max(worst, mem.pending); const since = off >= 0 ? i - frames / 2 : i;
        if (off >= 0 ? [-1, 0, 2, 5, 10, 20, 40].includes(since) : i % 20 === 0) { const a = await picture(); mark = 0; MODES.lampLists(v); rows.push({ frame: since, pending: mem.pending, ...apart(a, await picture()) }); }
      }
      return { speed, worst, filled: mem.stats.filled, evicted: mem.stats.evicted, refused: mem.stats.refused, rows };
    },
    at: () => at, memory: () => ({ ...mem.stats, pending: mem.pending }),
  };
  (window as unknown as { lab: typeof lab }).lab = lab; hud.style.display = q.has('manual') ? 'none' : '';
  if (q.has('manual')) return;
  const loop = (t: number): void => { lab.draw(q.get('mode') ?? 'now', t / 1000 * 20); hud.textContent = `${q.get('mode') ?? 'now'}  ${W}x${H}`; requestAnimationFrame(loop); }; requestAnimationFrame(loop);
}
main().catch((e) => { hud.textContent = String(e); (window as unknown as { labError: string }).labError = String(e?.stack ?? e); });
