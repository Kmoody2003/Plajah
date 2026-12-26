// playkit/world/pjworld/surfaceMemory.ts
//
// Remembers what the `charted` surfaces of a world look like (step 2 of docs/PLAYKIT_LIVING_SURFACES.md). AN EXPERIMENT, not used by any game: on a wet
// night block it was slower than shading only what is in front with lampLists.ts, and could not keep up at driving speed (docs/PLAJAH_RENDERER.md, last section).
//
// A chart (charts.ts) is cut into tiles of 64 x 64 texels at several sizes. The card fills a tile once, with the same surface shader that otherwise
// runs for every pixel of every frame, and keeps it in a fixed pool: colour + metalness, relief + roughness, and at half that resolution the light
// that does not change (fixed lamps, their bounce, uplights). A frame then reads the tiles back and adds what depends on the eye or moves:
// highlights, the sun, headlamps and the shadows cars throw in lamplight.
//
//   request()  after the depth + chart picture exists: which tiles does this view want? (compute, one pixel in 64; read back a few frames later)
//   fill()     draws the most wanted missing tiles, at most `budget` a frame
//   resolve()  a full-screen triangle that shades every charted pixel whose tile is held, and marks it in the stencil; the renderer's own shader then
//              draws the rest (PJTarget.remembered), so nothing is ever blank, and far away nothing is remembered at all
//
// Which tile sits where is decided on the CPU: a list of a few thousand keys a frame.
import { WGSL_NIGHT } from '../radiance/nightField';
import type { PJChart } from './charts';
import { chartedId } from './charts';
import { pixelRays } from './lampLists';
import type { PJLayer, PJRenderView, PJWorldRenderer } from './renderer';
import { LAYER_WGSL, NO_AIR, SURFACE_BODY } from './shaders';

export const TILE = 64, BORDER = 4, PAD = TILE + BORDER * 2, LEVELS = 12;
/** metres a texel of the finest level covers */
export const FINEST = 0.004;
export const TILE_BYTES = PAD * PAD * 8 + (PAD / 2) ** 2 * 8;
const HASH = 16384, WINDOW = 8, MAX_KEYS = 8192, FILTER = 32768, MEM_BYTES = 128;

/** key of a tile in two 32-bit words: chart (17 bits) + level (4), and its place on the chart (16 + 16, wrapping) */
export const tileHash = (a: number, b: number): number => { let h = (Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b)) >>> 0; h = (h ^ (h >>> 15)) >>> 0; h = Math.imul(h, 0xc2b2ae35) >>> 0; return (h ^ (h >>> 13)) >>> 0; };

const MEM = /* wgsl */`
struct Mem {
  eye: vec4f,                        // w: lamps that stand still (the first ones of night.source)
  right: vec4f, down: vec4f, ahead: vec4f,   // the ray through pixel (x, y) is ahead + right * x + down * y
  size: vec4u,                       // picture width, height, tiles across the pool, frame
  pool: vec4f,                       // 1 / pool texels, xy
};
struct Chart { plane: vec4f, material: u32, a: u32, b: u32, c: u32 };
struct Entry { a: u32, b: u32, slot: u32, spare: u32 };
@group(2) @binding(0) var<uniform> mem: Mem;
@group(2) @binding(1) var<storage, read> charts: array<Chart>;
const TILE = ${TILE}.0; const PAD = ${PAD}.0; const BORDER = ${BORDER}.0; const FINEST = ${FINEST};
/** which axis a plane is seen along: 0 x, 1 y, 2 z. The same choice as common_ in shaders.ts. */
fn axisOf(n: vec3f) -> u32 { if (abs(n.y) > 0.62) { return 1u; } return select(2u, 0u, abs(n.x) > abs(n.z)); }
fn onChart(p: vec3f, axis: u32) -> vec2f { if (axis == 1u) { return p.xz; } return select(p.xy, p.zy, axis == 0u); }
fn offChart(m: vec2f, k: vec4f, axis: u32) -> vec3f {
  if (axis == 1u) { return vec3f(m.x, (k.w - k.x * m.x - k.z * m.y) / k.y, m.y); }
  if (axis == 0u) { return vec3f((k.w - k.y * m.y - k.z * m.x) / k.x, m.y, m.x); }
  return vec3f(m.x, m.y, (k.w - k.x * m.x - k.y * m.y) / k.z);
}
struct Spot { p: vec3f, m: vec2f, dx: vec2f, dy: vec2f, level: u32 };
/** where the ray through a pixel meets a chart, how far the next pixels are on it, and the tile level that suits */
fn spotOn(px: vec2f, k: vec4f) -> Spot {
  var s: Spot; let axis = axisOf(k.xyz); let h = k.w - dot(k.xyz, mem.eye.xyz);
  let r = mem.ahead.xyz + mem.right.xyz * px.x + mem.down.xyz * px.y; let q = dot(k.xyz, r); let t = h / q; s.p = mem.eye.xyz + r * t; s.m = onChart(s.p, axis);
  // derivative of the meeting point, exact (no neighbour pixel is needed, so nothing leaks across edges)
  s.dx = onChart((mem.right.xyz - r * (dot(k.xyz, mem.right.xyz) / q)) * t, axis); s.dy = onChart((mem.down.xyz - r * (dot(k.xyz, mem.down.xyz) / q)) * t, axis);
  // lengths of the footprint's long and short side
  let a = dot(s.dx, s.dx); let b = dot(s.dy, s.dy); let c = dot(s.dx, s.dy); let e = sqrt(max((a - b) * (a - b) * 0.25 + c * c, 0.0)); let long = sqrt((a + b) * 0.5 + e); let short = sqrt(max((a + b) * 0.5 - e, 1e-12));
  s.level = u32(clamp(floor(log2(max(short, long * 0.25) / FINEST) + 0.5), 0.0, ${LEVELS - 1}.0)); return s;
}
fn keyOf(chart: u32, level: u32, m: vec2f) -> vec2u { let c = vec2i(floor(m / (FINEST * TILE * exp2(f32(level))))); return vec2u(chart | (level << 17u), (u32(c.x) & 0xffffu) | (u32(c.y) << 16u)); }
fn hashOf(k: vec2u) -> u32 { var h = (k.x * 0x9e3779b1u) ^ (k.y * 0x85ebca6bu); h = h ^ (h >> 15u); h = h * 0xc2b2ae35u; return h ^ (h >> 13u); }
`;

const REQUEST = /* wgsl */`${MEM}
struct Keys { count: atomic<u32>, a: u32, b: u32, c: u32, key: array<vec2u, ${MAX_KEYS}> };
@group(2) @binding(2) var ids: texture_2d<u32>;
@group(2) @binding(3) var<storage, read_write> keys: Keys;
@group(2) @binding(4) var<storage, read_write> filterBits: array<atomic<u32>, ${FILTER}>;   // which keys were already listed this frame (a clash only lists one twice)
fn ask(k: vec2u) {
  let h = hashOf(k); let mark = ((h ^ (k.x << 7u) ^ k.y) & 0xfffff000u) | (mem.size.w & 0xfffu);
  if (atomicExchange(&filterBits[h % ${FILTER}u], mark) == mark) { return; }
  let i = atomicAdd(&keys.count, 1u); if (i < ${MAX_KEYS}u) { keys.key[i] = k; }
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  let j = vec2u((mem.size.w * 5u + g.y * 3u) & 7u, (mem.size.w * 3u + (mem.size.w >> 3u) + g.x * 5u) & 7u); let at = g.xy * 8u + j; if (any(at >= mem.size.xy)) { return; }
  let id = textureLoad(ids, at, 0).r; if (id == 0u) { return; }
  let s = spotOn(vec2f(at) + 0.5, charts[id].plane);
  if (f32(s.level) > mem.pool.w) { return; }
  if (s.level + 3u < ${LEVELS}u) { ask(keyOf(id, s.level + 3u, s.m)); }        // a coarse one behind it, so there is always something to show
  ask(keyOf(id, s.level, s.m));
}`;

const FILL = /* wgsl */`${SURFACE_BODY}${NO_AIR}${MEM}
struct Job { key: vec2u, slot: u32, spare: u32 };
@group(2) @binding(2) var<storage, read> jobs: array<Job>;
struct T { @builtin(position) clip: vec4f, @location(0) m: vec2f, @location(1) @interpolate(flat) chart: u32, @location(2) @interpolate(flat) texel: f32 };
@vertex fn tile(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> T {
  let j = jobs[ii]; let q = vec2f(f32(vi & 1u), f32((vi >> 1u) & 1u)); let level = (j.key.x >> 17u) & 15u; var o: T;
  let at = (vec2f(f32(j.slot % mem.size.z), f32(j.slot / mem.size.z)) + q) * PAD * mem.pool.xy; o.clip = vec4f(at.x * 2.0 - 1.0, 1.0 - at.y * 2.0, 0.0, 1.0);
  o.texel = FINEST * exp2(f32(level)); let c = vec2f(vec2i(i32(j.key.y << 16u) >> 16u, i32(j.key.y) >> 16u));
  o.m = (c * TILE - BORDER + q * PAD) * o.texel; o.chart = j.key.x & 0x1ffffu; return o;
}
fn seen(t: T) -> V2F { var v: V2F; let k = charts[t.chart].plane; v.world = offChart(t.m, k, axisOf(k.xyz)); v.normal = k.xyz; v.material = charts[t.chart].material; v.color = vec3f(1.0); return v; }
fn matter(t: T, scale: f32) -> Surface { let v = seen(t); let m = materials[v.material]; var c = common_(v, m); c.dist = t.texel * scale; return opaqueSurface(c, m); }
struct Matter { @location(0) color: vec4f, @location(1) relief: vec4f };
@fragment fn matterFs(t: T) -> Matter {
  let s = matter(t, mem.pool.z); let v = seen(t); let axis = axisOf(v.normal); let T1 = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), axis == 0u); let B1 = select(vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, 1.0), axis == 1u);
  return Matter(vec4f(s.color, s.metalness), vec4f(vec2f(dot(s.normal, T1), dot(s.normal, B1)) * 0.5 + 0.5, s.roughness, 1.0));
}
@fragment fn lightFs(t: T) -> @location(0) vec4f {
  let s = matter(t, mem.pool.z); let v = seen(t); let p = v.world; var e = nightBounce(p, s.normal);
  for (var i = 0u; i < u32(night.count); i++) { let l = nightAt(i, p, s.normal); e += l.light * sat(dot(s.normal, l.dir)); }
  return vec4f(e * (1.0 - s.metalness) / PI + s.emissive / max(s.color, vec3f(0.004)), 1.0);
}`;

/** nightAt with the shadows of cars kept apart from the light: a remembered lamp has to be taken away where a car stands in it */
const NIGHT_LIVE = ((): string => {
  const a = WGSL_NIGHT.indexOf('fn nightAt('), b = WGSL_NIGHT.indexOf('fn nightBounce('); let f = WGSL_NIGHT.slice(a, b);
  for (const [from, to] of [['fn nightAt(', 'fn nightLive('], ['-> NightLight', '-> LiveLight'], ['var o: NightLight;', 'var o: LiveLight; o.open = 1.0;'], ['light *= mix(', 'o.open *= mix(']]) { if (!f.includes(from)) throw new Error(`surfaceMemory: nightAt changed (${from})`); f = f.replace(from, to); }
  return `struct LiveLight { dir: vec3f, light: vec3f, open: f32 };\n${f}`;
})();
const swap = (code: string, pairs: [string, string][]): string => { for (const [from, to] of pairs) { if (code.split(from).length !== 2) throw new Error(`surfaceMemory: the surface shader changed (${from.slice(0, 50)})`); code = code.replace(from, () => to); } return code; };

const resolveWgsl = (layers: readonly PJLayer[], air: string): string => /* wgsl */`${swap(SURFACE_BODY, [
  ['let l = nightAt(i, c.p, N); if (l.light.x', 'let l = nightLive(i, c.p, N); let kept = f32(i) < mem.eye.w; if (l.light.x'],
  ['lit += l.light * n1 * (diffuse / PI + min(', 'lit += l.light * n1 * (diffuse / PI * select(l.open, l.open - 1.0, kept) + l.open * min('],
])}${MEM}${NIGHT_LIVE}
@group(2) @binding(2) var ids: texture_2d<u32>;
@group(2) @binding(3) var<storage, read> table: array<Entry>;
@group(2) @binding(4) var poolA: texture_2d<f32>;
@group(2) @binding(5) var poolB: texture_2d<f32>;
@group(2) @binding(6) var poolC: texture_2d<f32>;
@group(2) @binding(7) var poolSamp: sampler;
fn slotOf(k: vec2u) -> i32 { let h = hashOf(k); for (var i = 0u; i < ${WINDOW}u; i++) { let e = table[(h + i) & ${HASH - 1}u]; if (e.a == k.x && e.b == k.y) { return i32(e.slot); } } return -1; }
${air}
struct Out { ${layers.map((_, i) => `@location(${i}) o${i}: vec4f`).join(', ')} };
@vertex fn full(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0); }
override SHOW: u32 = 0u;
@fragment fn resolve(@builtin(position) frag: vec4f) -> Out { let id = textureLoad(ids, vec2u(frag.xy), 0).r; if (id == 0u) { discard; }
  let k = charts[id]; let at = spotOn(frag.xy, k.plane); if (f32(at.level) > mem.pool.w) { discard; }
  let m = materials[k.material];
  var v: V2F; v.world = at.p; v.normal = k.plane.xyz; v.material = k.material; v.color = vec3f(1.0); let c = common_(v, m); var s: Surface;
  var slot = -1; var level = at.level; for (; level < min(at.level + 4u, ${LEVELS}u); level++) { slot = slotOf(keyOf(id, level, at.m)); if (slot >= 0) { break; } }
  if (slot < 0) { discard; }
  {
    let texel = FINEST * exp2(f32(level)); let q = at.m / (texel * TILE); let inTile = (q - floor(q)) * TILE + BORDER;
    let uv = (vec2f(f32(u32(slot) % mem.size.z), f32(u32(slot) / mem.size.z)) * PAD + inTile) * mem.pool.xy; let gx = at.dx / texel * mem.pool.xy; let gy = at.dy / texel * mem.pool.xy;
    let a = textureSampleGrad(poolA, poolSamp, uv, gx, gy); let b = textureSampleGrad(poolB, poolSamp, uv, gx, gy); let e = textureSampleLevel(poolC, poolSamp, uv, 0.0).rgb;
    let t = b.xy * 2.0 - 1.0; let T1 = c.anyT; let B1 = c.anyB; let N3 = cross(T1, B1);
    // the third part of the normal, on the side the chart faces
    let z = sqrt(max(0.0, 1.0 - dot(t, t))); s.normal = normalize(T1 * t.x + B1 * t.y + N3 * (z * sign(dot(N3, c.n)))); s.color = a.rgb; s.metalness = a.a; s.roughness = b.z; s.emissive = e * a.rgb;
  }
  s.ao = 1.0;
  let l = lightSurface(c, s, 0.0, frag.xy); let now = view.motionNow * vec4f(at.p, 1.0); let prev = view.motionPrev * vec4f(at.p, 1.0);
  var o = Out(${layers.map((k) => LAYER_WGSL[k]).join(', ')});
  if (SHOW == 1u) { o.o0 = vec4f(mix(vec3f(0.0, 0.35, 0.05), vec3f(0.9, 0.8, 0.0), f32(level - at.level) / 3.0), 1.0); }   // green: the right size; yellow: a coarser one stands in
  return o;
}`;

export interface SurfaceMemoryOptions { tiles: number; /** tiles filled a frame */ budget: number; /** the coarsest level remembered (4: texels of 6 cm, some 60 m away at 1080p); anything farther is drawn directly */ maxLevel?: number; depthFormat: GPUTextureFormat; layers: readonly PJLayer[]; formats: readonly GPUTextureFormat[]; anisotropy?: number; air?: string; /** for measuring: changes the resolve shader before it is built */ patch?: (code: string) => string }

export class SurfaceMemory {
  /** counts since the last reset; wanted = tiles the view asked for in the last answer */
  readonly stats = { wanted: 0, missing: 0, filled: 0, relit: 0, evicted: 0, refused: 0, used: 0, overflow: 0, cpuMs: 0, levels: [] as number[], charts: 0 };
  private across: number; private down: number;
  private poolA: GPUTexture; private poolB: GPUTexture; private poolC: GPUTexture;
  private memBuf: GPUBuffer; private chartBuf: GPUBuffer; private tableBuf: GPUBuffer; private keyBuf: GPUBuffer; private filterBuf: GPUBuffer; private jobBuf: GPUBuffer; private relightBuf: GPUBuffer;
  private at = new Map<number, number>();
  private keyA: Uint32Array; private keyB: Uint32Array; private entry: Int32Array; private seen: Int32Array; private stale: Uint8Array;
  private table = new Uint32Array(HASH * 4);
  private frame = 1; private inFlight = 0; private answers: { due: number; keys: Uint32Array }[] = []; private free: GPUBuffer[] = [];
  private jobs: number[] = [];
  private memData = new ArrayBuffer(MEM_BYTES);
  private L: { view: GPUBindGroupLayout; fillScene: GPUBindGroupLayout; scene: GPUBindGroupLayout; ask: GPUBindGroupLayout; fill: GPUBindGroupLayout; resolve: GPUBindGroupLayout; none: GPUBindGroupLayout };
  private P: { ask: GPUComputePipeline; matter: GPURenderPipeline; light: GPURenderPipeline; resolve: GPURenderPipeline; show: GPURenderPipeline };
  private groups = new Map<string, { of: unknown[]; group: GPUBindGroup }>();
  /** frames between asking and knowing, to test a real frame queue in a lab that waits for the card */
  latency = 0;
  /** also count the wanted tiles by level, and the charts they are on */
  detail = false;

  constructor(private device: GPUDevice, private world: PJWorldRenderer, charts: PJChart[], private o: SurfaceMemoryOptions) {
    const d = device, S = GPUBufferUsage.STORAGE, C = GPUBufferUsage.COPY_DST; this.across = Math.ceil(Math.sqrt(o.tiles) / 2) * 2; this.down = Math.ceil(o.tiles / this.across);
    if (this.across * PAD > d.limits.maxTextureDimension2D) throw new Error(`surfaceMemory: ${o.tiles} tiles do not fit one picture on this card`); const n = this.across * this.down;
    this.keyA = new Uint32Array(n); this.keyB = new Uint32Array(n); this.entry = new Int32Array(n).fill(-1); this.seen = new Int32Array(n).fill(-1e6); this.stale = new Uint8Array(n);
    const pool = (format: GPUTextureFormat, k: number): GPUTexture => d.createTexture({ label: 'pjmemory-pool', size: [this.across * PAD / k, this.down * PAD / k], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    this.poolA = pool('rgba8unorm-srgb', 1); this.poolB = pool('rgba8unorm', 1); this.poolC = pool('rgba16float', 2);
    const buf = (size: number, usage: number): GPUBuffer => d.createBuffer({ label: 'pjmemory', size, usage });
    this.memBuf = buf(MEM_BYTES, GPUBufferUsage.UNIFORM | C); this.chartBuf = buf((charts.length + 1) * 32, S | C); this.tableBuf = buf(HASH * 16, S | C); this.keyBuf = buf(16 + MAX_KEYS * 8, S | C | GPUBufferUsage.COPY_SRC);
    this.filterBuf = buf(FILTER * 4, S | C); this.jobBuf = buf(Math.max(o.budget, 16) * 16, S | C); this.relightBuf = buf(Math.max(o.budget, 16) * 4 * 16, S | C);
    const cb = new ArrayBuffer(this.chartBuf.size), cf = new Float32Array(cb), cu = new Uint32Array(cb);
    charts.forEach((c, i) => { cf.set(c.plane, (i + 1) * 8); cu[(i + 1) * 8 + 4] = Math.max(0, world.materialNumber(chartedId(c.material))); }); d.queue.writeBuffer(this.chartBuf, 0, cb);
    const V = GPUShaderStage.VERTEX, F = GPUShaderStage.FRAGMENT, K = GPUShaderStage.COMPUTE;
    const b = (binding: number, visibility: number, type: GPUBufferBindingType): GPUBindGroupLayoutEntry => ({ binding, visibility, buffer: { type } }), t = (binding: number, visibility: number, texture: GPUTextureBindingLayout = {}): GPUBindGroupLayoutEntry => ({ binding, visibility, texture });
    const lay = (entries: GPUBindGroupLayoutEntry[]): GPUBindGroupLayout => d.createBindGroupLayout({ entries }), arr: GPUTextureBindingLayout = { viewDimension: '2d-array' };
    const pics = [b(0, F, 'uniform'), b(1, F, 'read-only-storage'), { binding: 2, visibility: F, sampler: {} }, t(3, F, arr), t(4, F, arr), t(5, F, arr), b(18, F, 'read-only-storage')] as GPUBindGroupLayoutEntry[];
    this.L = { none: lay([]), view: lay([b(0, F, 'uniform')]), fillScene: lay(pics),
      scene: lay([...pics, { binding: 6, visibility: F, sampler: { type: 'comparison' } }, t(7, F, { sampleType: 'depth' }), { binding: 8, visibility: F, sampler: {} }, t(9, F), t(13, F, { sampleType: 'depth' }), t(19, F, { sampleType: 'uint' })]),
      ask: lay([b(0, K, 'uniform'), b(1, K, 'read-only-storage'), t(2, K, { sampleType: 'uint' }), b(3, K, 'storage'), b(4, K, 'storage')]),
      fill: lay([b(0, V | F, 'uniform'), b(1, F, 'read-only-storage'), b(2, V, 'read-only-storage')]),
      resolve: lay([b(0, F, 'uniform'), b(1, F, 'read-only-storage'), t(2, F, { sampleType: 'uint' }), b(3, F, 'read-only-storage'), t(4, F), t(5, F), t(6, F), { binding: 7, visibility: F, sampler: {} }]) };
    const mod = (label: string, code: string): GPUShaderModule => d.createShaderModule({ label: `pjmemory-${label}`, code }), fill = mod('fill', FILL), res = mod('resolve', (o.patch ?? ((x: string) => x))(resolveWgsl(o.layers, o.air ?? NO_AIR)));
    const line = (l: GPUBindGroupLayout[]): GPUPipelineLayout => d.createPipelineLayout({ bindGroupLayouts: l });
    const quad = (label: string, entryPoint: string, targets: GPUColorTargetState[]): GPURenderPipeline => d.createRenderPipeline({ label: `pjmemory-${label}`, layout: line([this.L.view, this.L.fillScene, this.L.fill]), vertex: { module: fill, entryPoint: 'tile' }, fragment: { module: fill, entryPoint, targets }, primitive: { topology: 'triangle-strip' } });
    const full = (SHOW: number): GPURenderPipeline => d.createRenderPipeline({ label: 'pjmemory-resolve', layout: line([this.L.view, this.L.scene, this.L.resolve]), vertex: { module: res, entryPoint: 'full' }, fragment: { module: res, entryPoint: 'resolve', constants: { SHOW }, targets: o.formats.map((format) => ({ format })) }, depthStencil: { format: o.depthFormat, depthWriteEnabled: false, depthCompare: 'always', stencilFront: { passOp: 'replace' }, stencilBack: { passOp: 'replace' } } });
    this.P = { ask: d.createComputePipeline({ label: 'pjmemory-ask', layout: line([this.L.none, this.L.none, this.L.ask]), compute: { module: mod('ask', REQUEST), entryPoint: 'main' } }),
      matter: quad('matter', 'matterFs', [{ format: 'rgba8unorm-srgb' }, { format: 'rgba8unorm' }]), light: quad('light', 'lightFs', [{ format: 'rgba16float' }]), resolve: full(0), show: full(1) };
    this.samp = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: o.anisotropy ?? 4 });
  }
  private samp: GPUSampler;
  get bytes(): number { return this.across * this.down * TILE_BYTES; }
  get capacity(): number { return this.across * this.down; }
  /** visible tiles still waiting to be filled or lit again, as of the last answer */
  pending = 0;

  /** a bind group kept until one of its parts changes */
  private group(name: string, layout: GPUBindGroupLayout, entries: [number, GPUBindingResource][]): GPUBindGroup {
    const of = entries.map(([, r]) => ((r as GPUBufferBinding).buffer ?? r)), old = this.groups.get(name); if (old && old.of.every((x, i) => x === of[i])) return old.group;
    const group = this.device.createBindGroup({ layout, entries: entries.map(([binding, resource]) => ({ binding, resource })) }); this.groups.set(name, { of, group }); return group;
  }
  private views = new Map<GPUTexture, GPUTextureView>();
  private view(t: GPUTexture): GPUTextureView { let v = this.views.get(t); if (!v) this.views.set(t, v = t.createView()); return v; }

  /** once a frame, first. fixedLamps: how many of the night light's sources stand still (they come first); tan: tangent of half the view's height */
  begin(v: PJRenderView, width: number, height: number, tan: number, fixedLamps: number): void {
    const t0 = performance.now(); this.frame++;
    const f = new Float32Array(this.memData), u = new Uint32Array(this.memData), rays = pixelRays(v, width, height, tan, fixedLamps);
    f.set(rays, 0);
    u.set([width, height, this.across, this.frame], 16); f.set([1 / (this.across * PAD), 1 / (this.down * PAD), height / 2 / tan, this.o.maxLevel ?? 4], 20); this.device.queue.writeBuffer(this.memBuf, 0, this.memData);
    this.jobs.length = 0;
    while (this.answers.length && this.answers[0].due <= this.frame) this.take(this.answers.shift()!.keys);
    this.stats.cpuMs += performance.now() - t0;
  }

  /** the tiles a view asked for: mark those held as seen, choose places for the missing ones */
  private take(k: Uint32Array): void {
    const n = Math.min(k[0], MAX_KEYS), miss: number[] = []; if (k[0] > MAX_KEYS) this.stats.overflow++;
    const had = new Set<number>(); let wanted = 0;
    for (let i = 0; i < n; i++) {
      const a = k[4 + i * 2], b = k[5 + i * 2], key = a * 4294967296 + b; if (had.has(key)) continue; had.add(key); wanted++;
      const s = this.at.get(key); if (s === undefined) miss.push(i); else this.seen[s] = this.frame;
    }
    if (this.detail) { const l = Array(LEVELS).fill(0), c = new Set<number>(); for (const key of had) { const a = Math.floor(key / 4294967296); l[a >>> 17]++; c.add(a & 0x1ffff); } this.stats.levels = l; this.stats.charts = c.size; }
    this.stats.wanted = wanted; this.stats.missing = miss.length;
    // the coarse tiles first: each covers the most screen that would otherwise have nothing
    miss.sort((p, q) => (k[4 + q * 2] >>> 17) - (k[4 + p * 2] >>> 17));
    const todo = Math.min(miss.length, this.o.budget - this.jobs.length), places = this.places(todo);
    for (let i = 0; i < places.length; i++) {
      const s = places[i], a = k[4 + miss[i] * 2], b = k[5 + miss[i] * 2]; if (this.entry[s] >= 0) this.drop(s);
      const h = tileHash(a, b); let e = -1; for (let w = 0; w < WINDOW && e < 0; w++) if (!this.table[((h + w) & (HASH - 1)) * 4]) e = (h + w) & (HASH - 1);
      if (e < 0) { this.stats.refused++; continue; }
      this.table.set([a, b, s, 0], e * 4); this.device.queue.writeBuffer(this.tableBuf, e * 16, this.table, e * 4, 4);
      this.keyA[s] = a; this.keyB[s] = b; this.entry[s] = e; this.seen[s] = this.frame; this.stale[s] = 0; this.at.set(a * 4294967296 + b, s); this.jobs.push(s);
    }
    this.stats.refused += todo - places.length; this.stats.used = this.at.size;
    let dim = 0; if (this.anyStale) { for (let s = 0; s < this.stale.length; s++) if (this.stale[s] && this.frame - this.seen[s] < 4) dim++; }
    this.pending = miss.length - places.length + dim;
  }
  private anyStale = false;
  private drop(s: number): void { const e = this.entry[s]; this.at.delete(this.keyA[s] * 4294967296 + this.keyB[s]); this.table.fill(0, e * 4, e * 4 + 4); this.device.queue.writeBuffer(this.tableBuf, e * 16, this.table, e * 4, 4); this.entry[s] = -1; this.stats.evicted++; }
  /** n places for new tiles: empty ones, then those not seen for longest. Never one seen in the last few frames. */
  private places(n: number): number[] {
    if (!n) return []; const old: number[] = []; for (let s = 0; s < this.seen.length; s++) if (this.frame - this.seen[s] > 12) old.push(s);
    return old.length > n ? old.sort((a, b) => this.seen[a] - this.seen[b]).slice(0, n) : old;
  }

  /** the fixed light changed: everything held is lit again, what is on screen first */
  relight(): void { this.stale.fill(1); this.anyStale = true; }

  /** which tiles does this view want? ids: the chart picture (PJWorldRenderer.drawDepth). Records into enc; call read() after submitting it. */
  request(enc: GPUCommandEncoder, ids: GPUTexture, timestampWrites?: GPUComputePassTimestampWrites): void {
    enc.clearBuffer(this.keyBuf, 0, 16);
    const p = enc.beginComputePass({ timestampWrites }), none = this.group('none', this.L.none, []); p.setPipeline(this.P.ask); p.setBindGroup(0, none); p.setBindGroup(1, none);
    p.setBindGroup(2, this.group('ask', this.L.ask, [[0, { buffer: this.memBuf }], [1, { buffer: this.chartBuf }], [2, this.view(ids)], [3, { buffer: this.keyBuf }], [4, { buffer: this.filterBuf }]]));
    p.dispatchWorkgroups(Math.ceil(ids.width / 64), Math.ceil(ids.height / 64)); p.end();
    if (this.inFlight < 4) { const out = this.free.pop() ?? this.device.createBuffer({ label: 'pjmemory-read', size: this.keyBuf.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }); enc.copyBufferToBuffer(this.keyBuf, 0, out, 0, out.size); this.reading = out; this.inFlight++; }
  }
  private reading: GPUBuffer | null = null;
  /** resolves when the answer is in (a game does not wait for it) */
  read(): Promise<void> {
    const out = this.reading, due = this.frame + 1 + this.latency; this.reading = null; if (!out) return Promise.resolve();
    return out.mapAsync(GPUMapMode.READ).then(() => { const all = new Uint32Array(out.getMappedRange()), keys = all.slice(0, 4 + Math.min(all[0], MAX_KEYS) * 2); out.unmap(); this.free.push(out); this.inFlight--; this.answers.push({ due, keys }); });
  }

  /** draw the chosen tiles, then light those (and some of the ones whose light is out of date). fixedNight: a night light buffer with only the fixed lamps. */
  fill(enc: GPUCommandEncoder, key: unknown, fixedNight: GPUBuffer, stamp?: () => GPURenderPassTimestampWrites | undefined): void {
    const t0 = performance.now(), n = this.jobs.length, light = [...this.jobs];
    if (this.anyStale) {
      const room = this.o.budget * 2, list: number[] = []; let left = 0; for (let s = 0; s < this.stale.length; s++) if (this.stale[s]) { if (this.entry[s] < 0) this.stale[s] = 0; else { list.push(s); left++; } }
      list.sort((a, b) => this.seen[b] - this.seen[a]); for (const s of list.slice(0, room)) { this.stale[s] = 0; light.push(s); this.stats.relit++; left--; }
      if (!left) this.anyStale = false;
    }
    const write = (buf: GPUBuffer, l: number[]): void => { const u = new Uint32Array(l.length * 4); l.forEach((s, i) => u.set([this.keyA[s], this.keyB[s], s, 0], i * 4)); this.device.queue.writeBuffer(buf, 0, u); };
    this.stats.filled += n; this.stats.cpuMs += performance.now() - t0; if (!light.length) return;
    const R = this.world.sceneResources, view = this.group('view', this.L.view, [[0, { buffer: this.world.viewUniform(key)! }]]), pics = this.group('fillScene', this.L.fillScene, [0, 1, 2, 3, 4, 5].map((i): [number, GPUBindingResource] => [i, R[i]]).concat([[18, { buffer: fixedNight }]]));
    const run = (pipe: GPURenderPipeline, to: GPUTexture[], buf: GPUBuffer, l: number[]): void => {
      write(buf, l); const p = enc.beginRenderPass({ colorAttachments: to.map((t) => ({ view: this.view(t), loadOp: 'load', storeOp: 'store' })), timestampWrites: stamp?.() });
      p.setPipeline(pipe); p.setBindGroup(0, view); p.setBindGroup(1, pics); p.setBindGroup(2, this.group(buf === this.jobBuf ? 'fillA' : 'fillB', this.L.fill, [[0, { buffer: this.memBuf }], [1, { buffer: this.chartBuf }], [2, { buffer: buf }]])); p.draw(4, l.length); p.end();
    };
    if (n) run(this.P.matter, [this.poolA, this.poolB], this.jobBuf, this.jobs);
    run(this.P.light, [this.poolC], this.relightBuf, light);
  }

  /** shade every charted pixel, in a pass whose depth picture is complete and whose stencil starts at 0. moving: the night light with the fixed lamps first in its list, and only the moving ones' bounce. */
  resolve(pass: GPURenderPassEncoder, key: unknown, ids: GPUTexture, moving: GPUBuffer, show = false): void {
    const R = this.world.sceneResources; pass.setStencilReference(1); pass.setPipeline(show ? this.P.show : this.P.resolve);
    pass.setBindGroup(0, this.group('view', this.L.view, [[0, { buffer: this.world.viewUniform(key)! }]]));
    pass.setBindGroup(1, this.group('scene', this.L.scene, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 13, 18, 19].map((i) => [i, i === 18 ? { buffer: moving } : R[i]])));
    pass.setBindGroup(2, this.group('resolve', this.L.resolve, [[0, { buffer: this.memBuf }], [1, { buffer: this.chartBuf }], [2, this.view(ids)], [3, { buffer: this.tableBuf }], [4, this.view(this.poolA)], [5, this.view(this.poolB)], [6, this.view(this.poolC)], [7, this.samp]]));
    pass.draw(3);
  }

  dispose(): void { for (const x of [this.poolA, this.poolB, this.poolC, this.memBuf, this.chartBuf, this.tableBuf, this.keyBuf, this.filterBuf, this.jobBuf, this.relightBuf, ...this.free]) x.destroy(); }
}
