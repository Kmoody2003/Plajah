// playkit/render/plantField.ts
//
// The graphics card picks the plants. The game hands over squares of ground with a list of places where something grows (`put`), once each. Every frame a
// small program on the card goes through the squares in the picture and decides, for every place: is it in the picture, near enough, behind a building or a
// hill, how many plants stand there (one far off, up to `many` close by, each with its own spot, turn, size and tint) and in how much detail. It writes the
// list to draw and its length itself; the game thread only says which squares are in the picture.
//
// What to know:
//   - `mesh(kind)` draws a kind with one indirect draw for each step of detail. Its material reads `pickedPlant()`: place, turn, fade, size and tint.
//   - the list is made for one camera. Call update() when that camera has its place for the frame.
//   - plants that share a place stay on that place's own patch: `reach` (0 to 1) says how much of it is free, so none stands on a road.
//   - needs WebGPU. Without 'indirect-first-instance' a kind keeps only its first step of detail.
import * as THREE from 'three/webgpu';
import { attribute, float, floor, fract } from 'three/tsl';
import type { Skyline } from './hiddenBehind';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
/** numbers for each place: x y z turn | size r g b | rise of the ground along x, along z, reach, spare */
export const SEED = 12;
const TURNS = 1024, GROUP = 64, KIND = 256, LINE = 5, STEPS = 4;
/** what the card chose, for a material */
export function pickedPlant(): { pos: N; turn: N; fade: N; size: N; tint: N } {
  const a: N = attribute('aPlant', 'vec4'), b: N = attribute('aLook', 'vec4');
  return { pos: a.xyz, turn: floor(a.w).mul(float(Math.PI * 2 / TURNS)), fade: fract(a.w).mul(1 / 0.998).min(1), size: b.x, tint: b.yzw };
}

export interface PlantKind {
  name: string; material: THREE.Material;
  /** the shapes from close by to far off, and the distance up to which each is used */
  shapes: { geometry: THREE.BufferGeometry; upTo: number }[];
  /** most plants for one place, close by; one is left beyond `thin[1]` metres, the full number stands up to `thin[0]` */
  many: number; thin: [number, number];
  /** half the width of a place's patch, metres */
  patch: number;
  /** height and half width of a plant of size 1 */
  tall: number; wide: number;
  /** fade in from, to, fade out from, to (metres): may change at any time */
  fade: THREE.Vector4;
  /** most places in one square, and room for this many plants in the picture */
  places: number; room: number;
  receiveShadow?: boolean;
}
export interface PlantFieldOptions {
  /** width of a square, metres */
  square: number;
  /** the ground's height, for hills that hide; leave out: hills hide nothing */
  ground?: (x: number, z: number) => number;
}
interface Square { slot: number; count: number; x: number; z: number; low: number; high: number; far?: number }
interface Held { kind: PlantKind; at: number; seeds: GPUBuffer; slots: number; free: number[]; next: number; squares: Map<number, Square>; mesh: THREE.Mesh; a: THREE.BufferAttribute; b: THREE.BufferAttribute; table: THREE.IndirectStorageBufferAttribute; rooms: number[]; bind: GPUBindGroup | null; work: [number, number]; on: boolean }

const HILL = 128, HILL_STEP = 5, WAYS = 1024, RINGS = 64;
const WGSL = /* wgsl */`
struct Frame { eye: vec4f, sky: vec4f, amount: vec4f, planes: array<vec4f, 6> }
struct Kind { fade: vec4f, many: vec4f, size: vec4f, upTo: vec4f, start: vec4u, room: vec4u }
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<uniform> K: Kind;
@group(0) @binding(2) var<storage, read> seeds: array<vec4f>;
@group(0) @binding(3) var<storage, read> work: array<vec2u>;
@group(0) @binding(4) var<storage, read_write> outA: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> outB: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> table: array<atomic<u32>>;
@group(0) @binding(7) var<storage, read> rise: array<f32>;
@group(0) @binding(8) var<storage, read> hills: array<f32>;

fn mixed(v: u32) -> u32 { var h = v; h = (h ^ (h >> 16u)) * 0x7feb352du; h = (h ^ (h >> 15u)) * 0x846ca68bu; return h ^ (h >> 16u); }
fn rnd(h: ptr<function, u32>) -> f32 { *h = mixed(*h + 0x9e3779b9u); return f32(*h >> 8u) / 16777216.; }
fn way(v: vec2f) -> f32 { let s = max(abs(v.x) + abs(v.y), 1e-6); if (v.x < 0.) { return 2. - v.y / s; } if (v.y >= 0.) { return v.y / s; } return 4. + v.y / s; }
fn near2(d: f32) -> f32 { if (d > 2.) { return d - 4.; } if (d < -2.) { return d + 4.; } return d; }

/* behind the buildings of hiddenBehind.ts's ring? */
fn behind(p: vec3f, r: f32, top: f32) -> bool {
  let c = p.xz - F.sky.xz; let near = length(c) - r * 1.4143; if (near <= 6.) { return false; }
  let ring = min(${RINGS - 1}u, u32(log(near / 6.) * ${(1 / Math.log(1.09)).toFixed(6)})); let up = top - F.sky.y; var need = up / near; if (up <= 0.) { need = up / (length(c) + r * 1.4143); }
  let mid = way(c); var lo = 0.; var hi = 0.;
  for (var i = 0u; i < 4u; i++) { let d = near2(way(c + vec2f(select(-r, r, (i & 1u) == 1u), select(-r, r, i > 1u))) - mid); lo = min(lo, d); hi = max(hi, d); }
  let a = i32(floor((mid + lo) * ${WAYS / 4}.)); let e = i32(floor((mid + hi) * ${WAYS / 4}.));
  for (var k = a; k <= e; k++) { if (!(rise[u32(k & ${WAYS - 1}) * ${RINGS}u + ring] > need)) { return false; } }
  return true;
}
fn lowest(p: vec2f) -> f32 {
  let g = vec2i(floor(p / ${HILL_STEP}.)); var h = 1e9;
  for (var i = 0; i < 4; i++) { let q = (g + vec2i(i & 1, i >> 1u)) & vec2i(${HILL - 1}); h = min(h, hills[u32(q.y * ${HILL} + q.x)]); }
  return h;
}
/* does the ground rise above the line from the top of the plant to the eye? */
fn overHill(p: vec3f, top: f32, d: f32) -> bool {
  let tip = vec3f(p.x, top, p.z); let n = min(20., ceil(d / 6.)); if (d < 14. || d > ${HILL_STEP * HILL / 2 - 12}.) { return false; }
  for (var i = 1.; i < n; i += 1.) { let q = mix(tip, F.eye.xyz, i / n); if (lowest(q.xz) - 0.7 > q.y) { return true; } }
  return false;
}

@compute @workgroup_size(${GROUP}) fn pick(@builtin(workgroup_id) g: vec3u, @builtin(local_invocation_index) li: u32) {
  let job = work[g.x + u32(K.size.w)]; if (li >= job.y) { return; }
  let at = (job.x + li) * 3u; let s0 = seeds[at]; let s1 = seeds[at + 1u]; let s2 = seeds[at + 2u];
  let away = distance(s0.xz, F.eye.xz); let patchR = K.many.w * s2.z; let r = patchR + K.size.y * s1.x * 1.2; let tall = K.size.x * s1.x * 1.2 + patchR * max(abs(s2.x), abs(s2.y));
  if (away - r > K.fade.w || away + r < K.fade.x) { return; }
  let ball = vec4f(s0.x, s0.y + tall * .5, s0.z, 1.); let br = length(vec2f(r, tall));
  for (var i = 0u; i < 6u; i++) { if (dot(F.planes[i], ball) < -br) { return; } }
  let top = s0.y + tall; if (F.sky.w > 0. && behind(s0.xyz, r, top)) { return; } if (F.eye.w > 0. && overHill(s0.xyz, top, away)) { return; }
  let many = u32(K.many.x);
  for (var k = 0u; k < many; k++) {
    var h = mixed(bitcast<u32>(s0.x) ^ mixed(bitcast<u32>(s0.z) + k * 7919u)); let luck = rnd(&h);
    var p = s0.xyz; var turn = s0.w; var size = s1.x; var tint = s1.yzw;
    if (k > 0u) {
      let o = (vec2f(rnd(&h), rnd(&h)) * 2. - 1.) * patchR; p += vec3f(o.x, o.x * s2.x + o.y * s2.y, o.y);
      turn = rnd(&h) * 6.2831853; size *= .78 + .4 * rnd(&h); tint *= .88 + .22 * rnd(&h);
    }
    let d = distance(p.xz, F.eye.xz);
    /* how many stand here, seen from this far */
    let full = 1. + (K.many.x - 1.) * F.amount.x; let n = mix(full, 1., smoothstep(K.many.y, K.many.z, d)) * F.amount.y;
    var keep = clamp((n - f32(k) - luck) * 5., 0., 1.); if (k == 0u && n >= 1.) { keep = 1.; } else if (k > 0u && n <= f32(k)) { break; }
    let fade = keep * smoothstep(K.fade.x, K.fade.y, d) * (1. - smoothstep(K.fade.z, K.fade.w, d)); if (fade <= .004) { continue; }
    var l = 0u; let seen = d * (.88 + .24 * luck); while (l + 1u < K.start.w && seen > K.upTo[l]) { l++; }
    let i = atomicAdd(&table[${STEPS * LINE}u + l], 1u); if (i >= K.room[l]) { continue; }
    var first = 0u; if (l == 1u) { first = K.start.x; } else if (l == 2u) { first = K.start.y; } else if (l == 3u) { first = K.start.z; }
    outA[first + i] = vec4f(p, floor(turn * ${(TURNS / (Math.PI * 2)).toFixed(6)}) + fade * .998); outB[first + i] = vec4f(size, tint);
  }
}
@compute @workgroup_size(1) fn close() { for (var l = 0u; l < K.start.w; l++) { atomicStore(&table[l * ${LINE}u + 1u], min(atomicLoad(&table[${STEPS * LINE}u + l]), K.room[l])); } }
`;

const P = new THREE.Matrix4(), FR = new THREE.Frustum(), BOX = new THREE.Box3(), EYE = new THREE.Vector3();
/** several shapes end to end in one geometry; what one lacks is filled with zeros */
function endToEnd(shapes: THREE.BufferGeometry[]): { geometry: THREE.InstancedBufferGeometry; parts: { first: number; count: number }[] } {
  const g = new THREE.InstancedBufferGeometry(), points = shapes.reduce((n, s) => n + s.attributes.position.count, 0), idx: number[] = [], parts: { first: number; count: number }[] = [];
  for (const k of new Set([...shapes.flatMap((s) => Object.keys(s.attributes)), 'uv'])) {
    const size = shapes.find((s) => s.attributes[k])?.attributes[k].itemSize ?? 2, to = new Float32Array(points * size); let v = 0;
    for (const s of shapes) { const a = s.attributes[k]; if (a) for (let i = 0; i < a.count; i++) for (let c = 0; c < size; c++) to[(v + i) * size + c] = a.getComponent(i, c); v += s.attributes.position.count; }
    g.setAttribute(k, new THREE.BufferAttribute(to, size));
  }
  let v = 0; for (const s of shapes) { const n = s.attributes.position.count, count = s.index?.count ?? n; parts.push({ first: idx.length, count }); for (let i = 0; i < count; i++) idx.push(v + (s.index ? s.index.getX(i) : i)); v += n; }
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1)); return { geometry: g, parts };
}

export class PlantField {
  /** false: nothing is picked and nothing drawn */
  enabled = true;
  /** 0 to 1: how much of the closeness near the camera, and (below 1) how much of the plain one-for-each-place */
  amount = 1; plain = 1;
  /** compare: false draws what buildings, or hills, hide */
  buildings = true; hills = true;
  /** `plants`: in the picture, by kind; `wanted`: more than `plants` where a kind ran out of room. A few frames old */
  readonly stats = { squares: 0, inPicture: 0, groups: 0, sent: 0, plants: {} as Record<string, number>, wanted: {} as Record<string, number>, ms: 0 };
  private readonly device: GPUDevice; private readonly held = new Map<string, Held>(); private readonly steps: boolean;
  private pick!: GPUComputePipeline; private close!: GPUComputePipeline; private layout!: GPUBindGroupLayout; private ready = false; private dead = false;
  private readonly frame: GPUBuffer; private readonly kinds: GPUBuffer; private work: GPUBuffer; private jobs = new Uint32Array(2048); private readonly rise: GPUBuffer; private readonly hill: GPUBuffer;
  private readonly heights = new Float32Array(HILL * HILL).fill(-1e6); private hx = NaN; private hz = NaN; private looks = -1; private back: GPUBuffer | null = null; private reading = false; private n = 0;
  private readonly seen: Square[] = []; private readonly f = new Float32Array(36); private readonly kf = new ArrayBuffer(KIND * 16);
  constructor(private readonly renderer: N, private readonly o: PlantFieldOptions) {
    const d = this.device = renderer.backend.device as GPUDevice, U = GPUBufferUsage; this.steps = d.features.has('indirect-first-instance');
    const make = (label: string, size: number, usage: number): GPUBuffer => d.createBuffer({ label: 'plants-' + label, size, usage: usage | U.COPY_DST });
    this.frame = make('frame', 144, U.UNIFORM); this.kinds = make('kinds', KIND * 16, U.UNIFORM); this.work = make('work', this.jobs.byteLength, U.STORAGE); this.rise = make('rise', WAYS * RINGS * 4, U.STORAGE); this.hill = make('hills', HILL * HILL * 4, U.STORAGE);
    const C = GPUShaderStage.COMPUTE, st = (binding: number, type: GPUBufferBindingType, dyn = false): GPUBindGroupLayoutEntry => ({ binding, visibility: C, buffer: { type, hasDynamicOffset: dyn } });
    this.layout = d.createBindGroupLayout({ entries: [st(0, 'uniform'), st(1, 'uniform', true), st(2, 'read-only-storage'), st(3, 'read-only-storage'), st(4, 'storage'), st(5, 'storage'), st(6, 'storage'), st(7, 'read-only-storage'), st(8, 'read-only-storage')] });
    const module = d.createShaderModule({ label: 'plant-field', code: WGSL }), layout = d.createPipelineLayout({ bindGroupLayouts: [this.layout] });
    void Promise.all(['pick', 'close'].map((entryPoint) => d.createComputePipelineAsync({ label: 'plants-' + entryPoint, layout, compute: { module, entryPoint } }))).then(([a, b]) => { this.pick = a; this.close = b; this.ready = true; }, (e) => { this.dead = true; console.warn('plant field: the card did not take the program', e); });
  }
  /** can this renderer's card do it? */
  static can(renderer: N): boolean { const l = renderer?.backend?.device?.limits; return !!l && l.maxStorageBuffersPerShaderStage >= 7; }
  /** the card refused the program: draw plants another way */
  get failed(): boolean { return this.dead; }
  /** the program is built and lists are being made */
  get live(): boolean { return this.ready; }

  add(kind: PlantKind): THREE.Mesh {
    if (this.held.size >= 16) throw new Error('plant field: 16 kinds at most');
    const shapes = kind.shapes.slice(0, this.steps ? STEPS : 1), { geometry: g, parts } = endToEnd(shapes.map((s) => s.geometry)), b = this.renderer.backend;
    const rooms = shapes.map((_, i) => Math.ceil(kind.room / shapes.length * (shapes.length === 1 ? 1 : i ? 1.1 : 0.8))), room = rooms.reduce((x, y) => x + y, 0), t = new Uint32Array(STEPS * LINE + STEPS); let first = 0;
    parts.forEach((p, i) => { t.set([p.count, 0, p.first, 0, first], i * LINE); first += rooms[i]; });
    const table = new THREE.IndirectStorageBufferAttribute(t, LINE), A = new THREE.StorageInstancedBufferAttribute(new Float32Array(room * 4), 4), B = new THREE.StorageInstancedBufferAttribute(new Float32Array(room * 4), 4);
    b.createIndirectStorageAttribute(table); b.createStorageAttribute(A); b.createStorageAttribute(B);
    g.setAttribute('aPlant', A); g.setAttribute('aLook', B); g.instanceCount = 1; (g as N).setIndirect(table, parts.map((_, i) => i * LINE * 4));
    const mesh = new THREE.Mesh(g, kind.material); mesh.name = 'plants-' + kind.name; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = !!kind.receiveShadow; mesh.visible = false; mesh.raycast = () => { /* no one meets a ray here */ };
    this.held.set(kind.name, { kind, at: this.held.size, seeds: this.seedBuffer(kind, 32), slots: 32, free: [], next: 0, squares: new Map(), mesh, a: A, b: B, table, rooms, bind: null, work: [0, 0], on: true });
    return mesh;
  }
  private seedBuffer(k: PlantKind, slots: number): GPUBuffer { return this.device.createBuffer({ label: 'plants-seeds-' + k.name, size: slots * k.places * SEED * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC }); }
  has(name: string, key: number): boolean { return !!this.held.get(name)?.squares.has(key); }
  /** a kind that is off keeps its squares and draws nothing */
  show(name: string, on: boolean): void { const h = this.held.get(name); if (h) h.on = on; }
  /** a square of ground (its lowest corner x, z) and the places in it, SEED numbers each */
  put(name: string, key: number, x: number, z: number, seeds: Float32Array): void {
    const h = this.held.get(name)!; this.drop(name, key); const count = Math.min(h.kind.places, seeds.length / SEED); if (!count) { h.squares.set(key, { slot: -1, count: 0, x, z, low: 0, high: 0 }); return; }
    if (!h.free.length && h.next === h.slots) {
      const more = this.seedBuffer(h.kind, h.slots * 2), e = this.device.createCommandEncoder(); e.copyBufferToBuffer(h.seeds, 0, more, 0, h.seeds.size); this.device.queue.submit([e.finish()]); h.seeds.destroy(); h.seeds = more; h.slots *= 2; h.bind = null;
    }
    const slot = h.free.pop() ?? h.next++; let low = Infinity, high = -Infinity; for (let i = 0; i < count; i++) { const y = seeds[i * SEED + 1], t = y + seeds[i * SEED + 4] * h.kind.tall * 1.2 + h.kind.patch; if (y - h.kind.patch < low) low = y - h.kind.patch; if (t > high) high = t; }
    this.device.queue.writeBuffer(h.seeds, slot * h.kind.places * SEED * 4, seeds as N, 0, count * SEED); this.stats.sent++; h.squares.set(key, { slot, count, x, z, low, high });
  }
  drop(name: string, key: number): void { const h = this.held.get(name)!, s = h.squares.get(key); if (!s) return; h.squares.delete(key); if (s.slot >= 0) h.free.push(s.slot); }
  clear(name?: string): void { for (const [n, h] of this.held) if (!name || n === name) { h.squares.clear(); h.free = []; h.next = 0; } }

  /** picks for this camera. `sky`: the ring of buildings round it; `whole`: nothing is cut at the picture's edge (two eyes) */
  update(camera: THREE.Camera, sky?: { ring: Skyline; looks: number } | null, whole = false): void {
    if (!this.ready || !this.enabled) { for (const h of this.held.values()) h.mesh.visible = false; return; }
    const t0 = performance.now(), q = this.device.queue, eye = EYE.setFromMatrixPosition((camera.updateMatrixWorld(), camera.matrixWorld)), f = this.f, side = this.o.square;
    FR.setFromProjectionMatrix(P.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse.copy(camera.matrixWorld).invert()), camera.coordinateSystem, (camera as N).reversedDepth);
    let jobs = 0; this.stats.squares = this.stats.inPicture = 0; const kf = new Float32Array(this.kf), ku = new Uint32Array(this.kf);
    for (const h of this.held.values()) {
      const k = h.kind, from = jobs, end = k.fade.w, pad = k.patch + k.wide * 2;
      const seen: Square[] = this.seen; seen.length = 0;
      if (h.on) for (const s of h.squares.values()) {
        this.stats.squares++; if (!s.count) continue; const dx = Math.max(s.x - eye.x, 0, eye.x - s.x - side), dz = Math.max(s.z - eye.z, 0, eye.z - s.z - side); if (dx * dx + dz * dz > end * end) continue;
        if (!whole) { BOX.min.set(s.x - pad, s.low, s.z - pad); BOX.max.set(s.x + side + pad, s.high, s.z + side + pad); if (!FR.intersectsBox(BOX)) continue; }
        s.far = dx * dx + dz * dz; seen.push(s);
      }
      // nearest first: what stands in front is drawn first and hides the rest before it is coloured
      seen.sort((a, b) => a.far! - b.far!);
      for (const s of seen) {
        this.stats.inPicture++; for (let i = 0; i < s.count; i += GROUP) { if (jobs * 2 + 2 > this.jobs.length) { const more = new Uint32Array(this.jobs.length * 2); more.set(this.jobs); this.jobs = more; } this.jobs[jobs * 2] = s.slot * k.places + i; this.jobs[jobs * 2 + 1] = Math.min(GROUP, s.count - i); jobs++; }
      }
      h.work = [from, jobs - from]; const o = h.at * KIND / 4, n = h.rooms.length, start = [0, 0, 0]; let sum = 0; for (let i = 0; i < n - 1; i++) start[i] = sum += h.rooms[i];
      kf.set([k.fade.x, k.fade.y, k.fade.z, k.fade.w, k.many, k.thin[0], k.thin[1], k.patch, k.tall, k.wide, 0, from], o); for (let i = 0; i < 4; i++) kf[o + 12 + i] = k.shapes[i]?.upTo ?? 1e9; ku.set([...start, n], o + 16); for (let i = 0; i < 4; i++) ku[o + 20 + i] = h.rooms[i] ?? 0;
      h.mesh.visible = h.work[1] > 0;
    }
    this.stats.groups = jobs; if (this.work.size < this.jobs.byteLength) { this.work.destroy(); this.work = this.device.createBuffer({ label: 'plants-work', size: this.jobs.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }); for (const h of this.held.values()) h.bind = null; }
    if (jobs) q.writeBuffer(this.work, 0, this.jobs as N, 0, jobs * 2);
    const ring = this.buildings && sky ? sky.ring : null; if (ring && sky!.looks !== this.looks) { q.writeBuffer(this.rise, 0, ring.values as N); this.looks = sky!.looks; }
    const over = this.hills && !!this.o.ground && this.o.ground(eye.x, eye.z) < eye.y - 0.2; if (over) this.lay(eye.x, eye.z);                     // (under the ground, in a tunnel, the hills hide nothing)
    f.set([eye.x, eye.y, eye.z, over ? 1 : 0, ring?.x ?? 0, ring?.y ?? 0, ring?.z ?? 0, ring ? 1 : 0, this.amount, this.plain, 0, 0]); FR.planes.forEach((p, i) => f.set(whole ? [0, 0, 0, 1e9] : [p.normal.x, p.normal.y, p.normal.z, p.constant], 12 + i * 4));
    q.writeBuffer(this.frame, 0, f as N); q.writeBuffer(this.kinds, 0, this.kf, 0, this.held.size * KIND);
    const e = this.device.createCommandEncoder({ label: 'plants' }), all = [...this.held.values()], buf = (a: object): GPUBuffer => this.renderer.backend.get(a).buffer;
    for (const h of all) e.clearBuffer(buf(h.table), STEPS * LINE * 4, STEPS * 4);
    const pass = e.beginComputePass({ label: 'plants' });
    for (const program of [this.pick, this.close]) { pass.setPipeline(program); for (const h of all) { if (program === this.pick && !h.work[1]) continue; pass.setBindGroup(0, h.bind ??= this.bindOf(h), [h.at * KIND]); pass.dispatchWorkgroups(program === this.pick ? h.work[1] : 1); } }
    pass.end(); const read = this.n++ % 20 === 0 && !this.reading ? this.copyCounts(e, all, buf) : null; q.submit([e.finish()]); read?.(); this.stats.ms += (performance.now() - t0 - this.stats.ms) * 0.1;
  }
  private bindOf(h: Held): GPUBindGroup {
    const own = (a: object): GPUBuffer => this.renderer.backend.get(a).buffer;
    return this.device.createBindGroup({ layout: this.layout, entries: [this.frame, { buffer: this.kinds, size: 96 }, h.seeds, this.work, own(h.a), own(h.b), own(h.table), this.rise, this.hill].map((b, binding) => ({ binding, resource: 'buffer' in b ? b : { buffer: b } })) });
  }
  private copyCounts(e: GPUCommandEncoder, all: Held[], buf: (a: object) => GPUBuffer): () => void {
    const size = 16 * all.length; if (!this.back || this.back.size < size) { this.back?.destroy(); this.back = this.device.createBuffer({ label: 'plants-counts', size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }); }
    const to = this.back; all.forEach((h, i) => e.copyBufferToBuffer(buf(h.table), STEPS * LINE * 4, to, i * 16, 16)); this.reading = true;
    return () => { void to.mapAsync(GPUMapMode.READ).then(() => { const c = new Uint32Array(to.getMappedRange()); all.forEach((h, i) => { let n = 0, w = 0; h.rooms.forEach((r, l) => { w += c[i * 4 + l]; n += Math.min(r, c[i * 4 + l]); }); this.stats.plants[h.kind.name] = n; this.stats.wanted[h.kind.name] = w; }); to.unmap(); this.reading = false; }, () => { this.reading = false; }); };
  }
  /** the heights round the eye: only the lines it has newly come near are asked for */
  private lay(x: number, z: number): void {
    const cx = Math.floor(x / HILL_STEP) - HILL / 2, cz = Math.floor(z / HILL_STEP) - HILL / 2; if (cx === this.hx && cz === this.hz) return;
    const g = this.o.ground!, h = this.heights, all = !(Math.abs(cx - this.hx) < HILL && Math.abs(cz - this.hz) < HILL), m = HILL - 1; let row0 = HILL, row1 = -1;
    for (let j = cz; j < cz + HILL; j++) { const old = !all && j >= this.hz && j < this.hz + HILL; for (let i = cx; i < cx + HILL; i++) { if (old && i >= this.hx && i < this.hx + HILL) { i = this.hx + HILL - 1; continue; } h[(j & m) * HILL + (i & m)] = g(i * HILL_STEP, j * HILL_STEP); const r = j & m; if (r < row0) row0 = r; if (r > row1) row1 = r; } }
    this.hx = cx; this.hz = cz; if (row1 >= row0) this.device.queue.writeBuffer(this.hill, row0 * HILL * 4, h as N, row0 * HILL, (row1 - row0 + 1) * HILL);
  }
  /** the ground changed */
  newGround(): void { this.hx = this.hz = NaN; }
  /** tests: what was picked last, by kind: eight numbers for each plant (aPlant, aLook) and the step of detail */
  async read(name: string): Promise<{ plants: Float32Array; steps: number[] }> {
    const h = this.held.get(name)!, d = this.device, own = (a: object): GPUBuffer => this.renderer.backend.get(a).buffer, grab = async (b: GPUBuffer): Promise<ArrayBuffer> => { const t = d.createBuffer({ size: b.size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }), e = d.createCommandEncoder(); e.copyBufferToBuffer(b, 0, t, 0, b.size); d.queue.submit([e.finish()]); await t.mapAsync(GPUMapMode.READ); const r = t.getMappedRange().slice(0); t.destroy(); return r; };
    const [t, a, b] = [new Uint32Array(await grab(own(h.table))), new Float32Array(await grab(own(h.a))), new Float32Array(await grab(own(h.b)))], out: number[] = [], steps: number[] = []; let first = 0;
    h.rooms.forEach((r, l) => { const n = t[l * LINE + 1]; steps.push(n); for (let i = first; i < first + n; i++) out.push(...a.subarray(i * 4, i * 4 + 4), ...b.subarray(i * 4, i * 4 + 4)); first += r; }); return { plants: Float32Array.from(out), steps };
  }
  dispose(): void { for (const h of this.held.values()) { h.mesh.removeFromParent(); h.mesh.geometry.dispose(); h.seeds.destroy(); } this.held.clear(); for (const b of [this.frame, this.kinds, this.work, this.rise, this.hill]) b.destroy(); this.enabled = false; this.ready = false; this.dead = true; }
}
