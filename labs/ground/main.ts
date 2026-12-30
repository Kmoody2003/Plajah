// Playkit ground: the test scene. Our own renderer on WebGPU, no three.js. ?tier=high|mid|phone|low ?ground=snow|mud|dirt|gravel|sand|turf|litter|ash ?view=... ?manual (the tools drive it)
import { GROUND_TIERS, GROUNDS, MUD, SNOW, type GroundTier } from '../../playkit/world/ground/recipes';
import { FRAME_BYTES, PlayGround, type GroundLand } from '../../playkit/world/ground/renderer';
import { LIGHT_WGSL, SKY_WGSL } from '../../playkit/world/ground/shaders';
import { Parts, shapes, Truck, Walker } from './figures';

type V3 = [number, number, number]; type M4 = Float32Array<ArrayBuffer>;
const q = new URLSearchParams(location.search), W = Number(q.get('w') ?? 1920), H = Number(q.get('h') ?? 1080), hud = document.getElementById('hud')!, bar = document.getElementById('bar')!;
const mul = (a: M4, b: M4): M4 => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const look = (e: V3, to: V3): { m: M4; inv: M4 } => { const z = unit([e[0] - to[0], e[1] - to[1], e[2] - to[2]]), x = unit(cross([0, 1, 0], z)), y = cross(z, x); return { m: new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]), inv: new Float32Array([...x, 0, ...y, 0, ...z, 0, ...e, 1]) }; };
const NEAR = 0.08, FAR = 900;

function makeLand(): GroundLand {
  const size = 512, step = 2, x = -512, z = -512, height = new Float32Array(size * size), second = new Float32Array(size * size);
  const s = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let j = 0, i = 0; j < size; j++) for (let k = 0; k < size; k++, i++) {
    const X = x + (k + 0.5) * step, Z = z + (j + 0.5) * step, far = s(30, 220, Math.hypot(X, Z)), road = Math.abs(Z - 1 - 9 * Math.sin(X * 0.021) * s(38, 90, Math.abs(X)));
    height[i] = 0.35 * Math.sin(X * 0.06) * Math.cos(Z * 0.05 + 0.4) + far * (7 * Math.sin(X * 0.017 + 1) * Math.cos(Z * 0.014) + 9 + 5 * Math.sin(X * 0.008 - Z * 0.011)) * s(4, 70, road);
    second[i] = Math.max(1 - s(4.2, 8.5, road + 0.9 * Math.sin(X * 0.4) + 0.7 * Math.sin(X * 0.93 + 2)), 0.75 * s(0.45, 1, Math.sin(X * 0.053 + 1.3 + 1.6 * Math.sin(Z * 0.041)) * Math.sin(Z * 0.067 + 0.4 + 1.4 * Math.sin(X * 0.037)) + 0.22 * Math.sin(X * 0.31 + 2 * Math.sin(Z * 0.23))));
  }
  return { x, z, step, size, height, second };
}

async function main(): Promise<void> {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: q.has('intel') ? 'low-power' : 'high-performance' }); if (!adapter) throw new Error('This browser has no WebGPU, which this scene needs.');
  const timed = adapter.features.has('timestamp-query'), device = await adapter.requestDevice({ requiredFeatures: timed ? ['timestamp-query'] : [] }), errors: string[] = [];
  device.addEventListener('uncapturederror', (e) => { errors.push((e as GPUUncapturedErrorEvent).error.message); hud.textContent = errors[0]; });
  const canvas = document.body.appendChild(document.createElement('canvas')); canvas.width = W; canvas.height = H; const ctx = canvas.getContext('webgpu')!, format = navigator.gpu.getPreferredCanvasFormat(); ctx.configure({ device, format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  const samples = 4, depthFormat: GPUTextureFormat = 'depth32float', RA = GPUTextureUsage.RENDER_ATTACHMENT, colour = device.createTexture({ size: [W, H], format, sampleCount: samples, usage: RA }).createView(), depth = device.createTexture({ size: [W, H], format: depthFormat, sampleCount: samples, usage: RA | GPUTextureUsage.TEXTURE_BINDING }).createView();
  const shadow = device.createTexture({ size: [2048, 2048], format: depthFormat, usage: RA | GPUTextureUsage.TEXTURE_BINDING }).createView(), VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
  const frame = new Float32Array(FRAME_BYTES / 4), fb = device.createBuffer({ size: FRAME_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const frameLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: VF, buffer: {} }, { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } }, { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } }] });
  const group = device.createBindGroup({ layout: frameLayout, entries: [{ binding: 0, resource: { buffer: fb } }, { binding: 1, resource: shadow }, { binding: 2, resource: device.createSampler({ compare: 'less-equal', magFilter: 'linear', minFilter: 'linear' }) }] });

  // ---- one ground a tier, made when first asked for; each has its own walker and truck, on the same clock
  const land = makeLand(), bare: GroundLand = { ...land, second: new Float32Array(land.second.length) }, whole: GroundLand = { ...land, second: new Float32Array(land.second.length).fill(1) }, LIFE = Number(q.get('life') ?? Infinity);
  interface Stage { ground: PlayGround; walker: Walker; truck: Truck; now: number; made: number }
  const stages = new Map<string, Stage>(), stageOf = (key: string): Stage => {
    let s = stages.get(key); if (s) return s; const t0 = performance.now(), [named, change] = key.split('@'), [name, only] = named.split('~'), one = GROUNDS.find((g) => g.key === only), tier: GroundTier = { ...GROUND_TIERS[name as GroundTier['key']], ...Object.fromEntries((change ?? '').split('&').filter(Boolean).map((c) => { const [k, v] = c.split('='); return [k, k === 'shape' || k === 'late' ? v === '1' : Number(v)]; })) };
    s = { ground: new PlayGround(device, tier, one ? [one, one] : [SNOW, MUD], one ? (one === SNOW ? bare : whole) : land, { frameLayout, color: format, depth: depthFormat, samples, life: LIFE }), walker: new Walker(), truck: new Truck(), now: 0, made: 0 }; s.made = performance.now() - t0; stages.set(key, s); return s;
  };
  const advance = (s: Stage, to: number): void => { s.walker.step(s.ground, to); s.truck.step(s.ground, to); s.now = to; };

  // ---- what stands on it
  const kit = shapes(), kitBuf = device.createBuffer({ size: kit.data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }); device.queue.writeBuffer(kitBuf, 0, kit.data as Float32Array<ArrayBuffer>);
  const partBuf = device.createBuffer({ size: 96 * 256, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }), parts = new Parts();
  const THING = /* wgsl */`
struct I { @location(0) n: vec3f, @location(1) c: vec3f, @location(2) x: vec4f, @location(3) y: vec4f, @location(4) z: vec4f, @location(5) p: vec4f, @location(6) color: vec4f, @location(7) more: vec4f }
struct V { @builtin(position) pos: vec4f, @location(0) at: vec3f, @location(1) n: vec3f, @location(2) color: vec4f }
fn place(i: I) -> vec3f { let r = mix(i.p.w, i.more.x, step(0.0, i.c.y)); let q = i.c * vec3f(i.x.w, i.y.w, i.z.w) + i.n * r; return i.x.xyz * q.x + i.y.xyz * q.y + i.z.xyz * q.z + i.p.xyz; }`;
  const things = device.createShaderModule({ label: 'things', code: LIGHT_WGSL + THING + /* wgsl */`
@vertex fn vs(i: I) -> V { var o: V; o.at = place(i); o.n = i.x.xyz * i.n.x + i.y.xyz * i.n.y + i.z.xyz * i.n.z; o.color = i.color; o.pos = F.viewProj * vec4f(o.at, 1.0); return o; }
@fragment fn fs(in: V) -> @location(0) vec4f {
  let n = normalize(in.n); let v = normalize(F.camera.xyz - in.at); let lit = sunAt(in.at, n); let r = in.color.w;
  var c = in.color.rgb * (F.sunColor.rgb * max(dot(n, F.sun.xyz), 0.0) * lit / 3.1416 + skyLight(n)) + F.sunColor.rgb * glint(n, v, max(r, 0.08), 0.04) * lit;
  let f = 0.04 + 0.96 * pow(1.0 - max(dot(n, v), 0.0), 5.0); let m = reflect(-v, n); let under = smoothstep(-0.25, 0.05, m.y);
  c += mix(vec3f(0.12, 0.11, 0.11), sky(normalize(vec3f(m.x, abs(m.y), m.z)), r), under) * f * (1.0 - r) * (1.0 - r); return shown(airy(c, in.at));
}` }), cast = device.createShaderModule({ label: 'cast', code: THING + /* wgsl */`@group(0) @binding(0) var<uniform> P: mat4x4f; @vertex fn vs(i: I) -> @builtin(position) vec4f { return P * vec4f(place(i), 1.0); }` });
  const buffers: GPUVertexBufferLayout[] = [{ arrayStride: 24, attributes: [0, 1].map((i) => ({ shaderLocation: i, offset: i * 12, format: 'float32x3' as const })) }, { arrayStride: 96, stepMode: 'instance', attributes: [0, 1, 2, 3, 4, 5].map((i) => ({ shaderLocation: i + 2, offset: i * 16, format: 'float32x4' as const })) }];
  const thingPipe = device.createRenderPipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [frameLayout] }), vertex: { module: things, entryPoint: 'vs', buffers }, fragment: { module: things, entryPoint: 'fs', targets: [{ format }] }, depthStencil: { format: depthFormat, depthWriteEnabled: true, depthCompare: 'less' }, multisample: { count: samples } });
  const castPipe = device.createRenderPipeline({ layout: 'auto', vertex: { module: cast, entryPoint: 'vs', buffers }, depthStencil: { format: depthFormat, depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 1.5 } });
  const sb = device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }), castGroup = device.createBindGroup({ layout: castPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: sb } }] });
  const skyM = device.createShaderModule({ label: 'sky', code: SKY_WGSL }), skyPipe = device.createRenderPipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [frameLayout] }), vertex: { module: skyM, entryPoint: 'vs' }, fragment: { module: skyM, entryPoint: 'fs', targets: [{ format }] }, depthStencil: { format: depthFormat, depthWriteEnabled: false, depthCompare: 'less-equal' }, multisample: { count: samples } });
  const drawParts = (p: GPURenderPassEncoder): void => { p.setVertexBuffer(0, kitBuf); p.setVertexBuffer(1, partBuf); let at = 0; for (const k of ['box', 'limb', 'wheel'] as const) { const n = parts[k].length / 24; p.draw(kit.spans[k][1], n, kit.spans[k][0], at); at += n; } };

  // ---- cameras
  const climbDeg = Number(q.get('sun') ?? 17), sunA = 0.75, el = climbDeg * Math.PI / 180, sun: V3 = [Math.cos(sunA) * Math.cos(el), Math.sin(el), -Math.sin(sunA) * Math.cos(el)];
  const turn = { a: 0, up: 0, far: 1 };
  const VIEWS: Record<string, (s: Stage) => { eye: V3; to: V3 }> = {
    walk: ({ walker: w }) => ({ eye: [w.pos[0] - w.dir[0] * 3.1 - w.dir[2] * 1.2, w.pos[1] + 1.75, w.pos[2] - w.dir[2] * 3.1 + w.dir[0] * 1.2], to: [w.pos[0] + w.dir[0] * 0.8, w.pos[1] + 0.75, w.pos[2] + w.dir[2] * 0.8] }),
    prints: ({ walker: w }) => ({ eye: [w.pos[0] - w.dir[0] * 2.6 - w.dir[2] * 0.75, w.pos[1] + 0.72, w.pos[2] - w.dir[2] * 2.6 + w.dir[0] * 0.75], to: [w.pos[0] - w.dir[0] * 1.1, w.pos[1], w.pos[2] - w.dir[2] * 1.1] }),
    truck: ({ truck: t }) => ({ eye: [t.pos[0] - t.dir[0] * 6.2 - t.dir[2] * 2.4, t.pos[1] + 2.0, t.pos[2] - t.dir[2] * 6.2 + t.dir[0] * 2.4], to: [t.pos[0] + t.dir[0] * 1.2, t.pos[1] + 0.7, t.pos[2] + t.dir[2] * 1.2] }),
    wide: () => ({ eye: [-17, 7.5, -24], to: [4, 0, -3] }),
    edge: () => ({ eye: [-8.5, 1.5, -9.5], to: [-5, 0.1, -4.5] }),
    ruts: () => ({ eye: [-3, 0.85, -7.8], to: [1.2, 0, -4.9] }),
  };
  const query = timed ? device.createQuerySet({ type: 'timestamp', count: 6 }) : null, qb = timed ? device.createBuffer({ size: 48, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }) : null;
  const span = (i: number): GPURenderPassTimestampWrites | undefined => (query ? { querySet: query, beginningOfPassWriteIndex: i * 2, endOfPassWriteIndex: i * 2 + 1 } : undefined);
  let last = { cpu: 0, marks: false };

  function draw(key: string, view: string, now: number, o: { wet?: number; show?: number; time?: boolean; budget?: number } = {}): GPUBuffer | null {
    const s = stageOf(key), g = s.ground, c0 = performance.now(); if (now > s.now) advance(s, now); let cpu = performance.now() - c0;
    parts.clear(); s.walker.pose(g, s.now, parts); s.truck.pose(g, s.now, parts); const all = new Float32Array([...parts.box, ...parts.limb, ...parts.wheel]); device.queue.writeBuffer(partBuf, 0, all);
    const v = (VIEWS[view] ?? VIEWS.walk)(s); let { eye } = v;
    if (turn.a || turn.up || turn.far !== 1) { const d: V3 = [eye[0] - v.to[0], eye[1] - v.to[1], eye[2] - v.to[2]], c = Math.cos(turn.a), n = Math.sin(turn.a), r = Math.hypot(d[0], d[2]) * turn.far; const u = unit([d[0] * c - d[2] * n, 0, d[0] * n + d[2] * c]); eye = [v.to[0] + u[0] * r, v.to[1] + d[1] * turn.far + turn.up * r, v.to[2] + u[2] * r]; }
    eye = [eye[0], Math.max(eye[1], g.rest(eye[0], eye[2], 0) + 0.25), eye[2]];
    const L = look(eye, v.to), t = Math.tan(25 * Math.PI / 180), A = W / H, k = FAR / (NEAR - FAR), P: M4 = new Float32Array([1 / (t * A), 0, 0, 0, 0, 1 / t, 0, 0, 0, 0, k, -1, 0, 0, NEAR * k, 0]), PI: M4 = new Float32Array([t * A, 0, 0, 0, 0, t, 0, 0, 0, 0, 0, 1 / (NEAR * k), 0, 0, -1, 1 / NEAR]);
    // the rings sit round the place looked at, no further than a couple of metres ahead: that is where the finest cells are worth most
    const ahead = unit([v.to[0] - eye[0], 0, v.to[2] - eye[2]]), reach = Math.min(Math.hypot(v.to[0] - eye[0], v.to[2] - eye[2]), g.tier.cell * g.tier.cells * 0.5 + (eye[1] - v.to[1])), focus: [number, number] = [eye[0] + ahead[0] * reach, eye[2] + ahead[2] * reach];
    const mid: V3 = view === 'truck' ? s.truck.pos : s.walker.pos, R = view === 'truck' ? 5 : 3, lm = look([mid[0] + sun[0] * 30, mid[1] + sun[1] * 30, mid[2] + sun[2] * 30], mid).m, SP = mul(new Float32Array([1 / R, 0, 0, 0, 0, 1 / R, 0, 0, 0, 0, -1 / 60, 0, 0, 0, 0, 1]), lm);
    frame.set(mul(P, L.m), 0); frame.set(SP, 16); frame.set(mul(L.inv, PI), 32); frame.set([...eye, s.now, ...sun, Math.tan(el), 4.6, 3.75, 2.75, 2 * R / 2048], 48);
    const c1 = performance.now(); g.frame({ viewProj: frame, focus, wet: o.wet ?? wetness, view: o.show ?? 0 }, frame, 60); device.queue.writeBuffer(fb, 0, frame); device.queue.writeBuffer(sb, 0, SP);
    const enc = device.createCommandEncoder(), marked = g.drawMarks(enc, focus, s.now, o.budget, o.time ? span(0) : undefined);
    const sp = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: shadow, depthLoadOp: 'clear', depthClearValue: 1, depthStoreOp: 'store' } }); sp.setPipeline(castPipe); sp.setBindGroup(0, castGroup); drawParts(sp); sp.end();
    const late = g.tier.late, paint: GPURenderPassColorAttachment = { view: colour, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }, stamps = o.time && query ? query : null;
    const a = enc.beginRenderPass({ label: 'ground', colorAttachments: late ? [] : [paint], depthStencilAttachment: { view: depth, depthLoadOp: 'clear', depthClearValue: 1, depthStoreOp: 'store' }, timestampWrites: stamps ? { querySet: stamps, beginningOfPassWriteIndex: 2, ...(late ? {} : { endOfPassWriteIndex: 3 }) } : undefined }); a.setBindGroup(0, group); g.draw(a); a.end();
    if (late) { const l = enc.beginRenderPass({ label: 'ground-late', colorAttachments: [paint], timestampWrites: stamps ? { querySet: stamps, endOfPassWriteIndex: 3 } : undefined }); l.setBindGroup(0, group); g.shade(l, depth); l.end(); }
    cpu += performance.now() - c1;
    const b = enc.beginRenderPass({ colorAttachments: [{ view: colour, resolveTarget: ctx.getCurrentTexture().createView(), loadOp: 'load', storeOp: 'discard' }], depthStencilAttachment: { view: depth, depthLoadOp: 'load', depthStoreOp: 'discard' } }); b.setBindGroup(0, group); b.setPipeline(thingPipe); drawParts(b); b.setPipeline(skyPipe); b.draw(3); b.end();
    let out: GPUBuffer | null = null; if (o.time && query && qb) { out = device.createBuffer({ size: 48, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }); enc.resolveQuerySet(query, 0, 6, qb, 0); enc.copyBufferToBuffer(qb, 0, out, 0, 48); }
    device.queue.submit([enc.finish()]); last = { cpu, marks: marked }; return out;
  }

  let wetness = Number(q.get('wet') ?? 0.85);
  const mid = (a: number[], p = 0.5): number => a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : 0;
  /** milliseconds on the card for the marks and the ground, tiers taking turns frame by frame so they share the same clock speed */
  async function bench(tiers: string[], views: string[], frames = 120, from = 45): Promise<object[]> {
    const got = new Map<string, { marks: number[]; ground: number[]; cpu: number[] }>();
    for (const k of tiers) draw(k, views[0], from, { budget: 999 });
    for (let i = 0; i < frames; i++) for (const view of views) for (const k of tiers) {
      const s = stageOf(k), b = draw(k, view, s.now + 1 / 60, { time: true })!; await b.mapAsync(GPUMapMode.READ); const t = new BigUint64Array(b.getMappedRange().slice(0)); b.destroy(); if (i < 10) continue;
      const id = `${k}/${view}`, e = got.get(id) ?? { marks: [], ground: [], cpu: [] }; got.set(id, e); const mk = Number(t[1] - t[0]) / 1e6; if (last.marks && mk >= 0 && mk < 100) e.marks.push(mk); e.ground.push(Number(t[3] - t[2]) / 1e6); e.cpu.push(last.cpu);
    }
    return [...got].map(([id, e]) => ({ id, ground: mid(e.ground), ground95: mid(e.ground, 0.95), marks: mid(e.marks), marks95: mid(e.marks, 0.95), marksOften: e.marks.length / e.ground.length, cpu: mid(e.cpu), cpu95: mid(e.cpu, 0.95), triangles: stageOf(id.split('/')[0]).ground.stats.triangles, megabytes: stageOf(id.split('/')[0]).ground.stats.bytes / 1e6, made: stageOf(id.split('/')[0]).made }));
  }
  /** what the card drew against what the game is told, at texel centres in and round the walker's and truck's marks, metres */
  async function agree(key: string, now: number): Promise<object> {
    for (let i = 1; i <= 40; i++) draw(key, 'walk', now * i / 40, { budget: 999 }); for (let i = 1; i <= 120; i++) draw(key, 'walk', now + i / 60, { budget: 999 });
    const s = stageOf(key), g = s.ground, step = 4 / g.tier.markTexels, points: [number, number][] = []; for (let i = 0; i < 40000; i++) { const x = (i * 0.754877) % 1 * 60 - 28, z = (i * 0.569840) % 1 * 26 - 18; points.push([(Math.floor(x / step) + 0.5) * step, (Math.floor(z / step) + 0.5) * step]); }
    const drawn = await g.drawnAt(points), off: number[] = []; let deep = 0, missing = 0;
    points.forEach(([x, z], i) => { const told = g.marks.at(x, z, s.now).press, d = drawn[i]; if (told > 0.02) { deep++; if (d === null) missing++; } if (d !== null && (told > 0.005 || d > 0.005)) off.push(Math.abs(told - d)); });
    return { points: off.length, pressed: deep, missing, middle: mid(off), p95: mid(off, 0.95), worst: mid(off, 1) };
  }
  const info = adapter.info; Object.assign(window, { lab: { ready: true, errors, draw: (...a: Parameters<typeof draw>) => { draw(...a); }, bench, agree, stageOf, views: Object.keys(VIEWS), done: () => device.queue.onSubmittedWorkDone(), turn, info: { card: `${info.vendor} ${info.architecture} ${info.description}` } } });
  if (q.has('manual')) { hud.hidden = true; return; }

  // ---- to look at by hand
  let tier = q.get('tier') ?? 'high', kind = q.get('ground') ?? 'thaw', view = q.get('view') ?? 'walk', t0 = performance.now() - 30000, n = 0, since = performance.now(), fps = 0;
  const key = (): string => (kind === 'thaw' ? tier : `${tier}~${kind}`), WET: Record<string, number> = { thaw: 0.85, mud: 0.85 };
  const kinds: Record<string, string> = { thaw: 'Snow and mud', snow: 'Snow', mud: 'Mud', dirt: 'Dirt', gravel: 'Gravel', sand: 'Sand', turf: 'Torn grass', litter: 'Leaf litter', ash: 'Ash' };
  const names: Record<string, string> = { walk: 'Follow walker', prints: 'Footprints', truck: 'Follow truck', ruts: 'Ruts', edge: 'Thaw edge', wide: 'Wide' };
  const lab = document.createElement('label'), r = document.createElement('input'), gap = (): void => { bar.appendChild(document.createElement('i')); };
  /** each ground keeps its own clock, so coming back to one carries on where it stood */
  const restart = (): void => { t0 = performance.now() - Math.max(30, stageOf(key()).now) * 1000; };
  const row = (keys: string[], label: (k: string) => string, get: () => string, set: (k: string) => void): void => keys.forEach((k) => { const b = bar.appendChild(document.createElement('button')); b.textContent = label(k); const paint = (): void => { b.setAttribute('aria-pressed', String(get() === k)); if (k === 'edge') b.hidden = kind !== 'thaw'; }; b.onclick = () => { set(k); turn.a = turn.up = 0; turn.far = 1; bar.dispatchEvent(new Event('change')); }; bar.addEventListener('change', paint); paint(); });
  row(Object.keys(kinds), (k) => kinds[k], () => kind, (k) => { kind = k; if (k !== 'thaw' && view === 'edge') view = 'walk'; wetness = WET[k] ?? 0; r.value = String(wetness); restart(); }); gap();
  row(Object.keys(names), (k) => names[k], () => view, (k) => { view = k; }); gap(); row(['high', 'mid', 'phone', 'low'], (k) => ({ high: 'Strong desktop', mid: 'Laptop', phone: 'Phone', low: 'Low-end' })[k]!, () => tier, (k) => { tier = k; restart(); });
  bar.appendChild(lab); lab.textContent = 'Wet'; lab.appendChild(r); Object.assign(r, { type: 'range', min: '0', max: '1', step: '0.01', value: String(wetness) }); r.oninput = () => { wetness = Number(r.value); }; bar.hidden = false; if (!q.has('wet')) { wetness = WET[kind] ?? 0; r.value = String(wetness); }
  let held: [number, number] | null = null; canvas.onpointerdown = (e) => { held = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); }; canvas.onpointerup = () => { held = null; }; canvas.onpointermove = (e) => { if (!held) return; turn.a += (e.clientX - held[0]) * 0.006; turn.up = Math.min(2, Math.max(-0.3, turn.up + (e.clientY - held[1]) * 0.004)); held = [e.clientX, e.clientY]; };
  canvas.onwheel = (e) => { turn.far = Math.min(6, Math.max(0.4, turn.far * Math.exp(e.deltaY * 0.001))); };
  const loop = (): void => {
    const t = (performance.now() - t0) / 1000; draw(key(), view, t); n++; const p = performance.now();
    if (p - since > 500) { fps = n * 1000 / (p - since); n = 0; since = p; const g = stageOf(key()).ground; hud.textContent = errors[0] ?? `${fps.toFixed(0)} pictures a second\n${(g.stats.triangles / 1000).toFixed(0)}k triangles, ${g.stats.squares} squares of marks\n${(g.stats.bytes / 1e6).toFixed(0)} MB, game thread ${last.cpu.toFixed(2)} ms`; }
    requestAnimationFrame(loop);
  }; loop();
}
main().catch((e) => { hud.textContent = String(e?.message ?? e); (window as unknown as { labError: string }).labError = String(e?.stack ?? e); });
