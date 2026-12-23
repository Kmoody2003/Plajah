// Frame-cost tools ported from Vesselbound (games/rift-realm/src/gfx.ts) and Plajah Motorsport Apex
// (games/apex/src/instanceVisibility.ts). None of them changes what is drawn: they only stop paying for what isn't.
//
//   skipEmpty / EmptyInstanceSkip — three r184 runs the whole per-object path (node uniforms, bindings, render-object
//     lookup) for an InstancedMesh whose count is 0 and only drops the draw at the very end. The grass, tuft and
//     undergrowth tiles leave dozens empty in town and in the forest every frame. An empty layer mask makes three
//     cull them before any of that work (and the shadow pass skips them too).
//   GpuDynamicResolution — holds the frame budget by GPU time (timestamp queries), not by the wall-clock frame time:
//     a CPU-bound frame (hundreds of draws) no longer drops the internal resolution, which only blurred the picture
//     without making it any faster.
import * as THREE from 'three/webgpu';
import { MeshoptSimplifier } from 'meshoptimizer';

/** Cull an InstancedMesh with nothing in it before three does any per-object work; restore it once it fills.
 *  Call after every change of `mesh.count`. The original mask is kept in userData.emptySkip (fastCompile.ts reads it
 *  to warm the shaders of empty layers too). */
export function skipEmpty(mesh: THREE.InstancedMesh) {
  const ud = mesh.userData;
  if (mesh.count === 0) { if (ud.emptySkip === undefined) { ud.emptySkip = mesh.layers.mask; mesh.layers.mask = 0; } }
  else if (ud.emptySkip !== undefined) { if (mesh.layers.mask === 0) mesh.layers.mask = ud.emptySkip; delete ud.emptySkip; }
}

/**
 * The same for every InstancedMesh under `root` whose owner doesn't call skipEmpty itself (prop batches, fire and
 * smoke billboards, embers, petals). tick() once per frame before rendering; the scene is rescanned every second.
 */
export class EmptyInstanceSkip {
  private list: THREE.InstancedMesh[] = [];
  private scanT = 1e9;
  constructor(private root: THREE.Object3D) {}
  tick(dt: number) {
    if ((this.scanT += dt) > 1) {
      this.scanT = 0; this.list.length = 0;
      this.root.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) this.list.push(o as THREE.InstancedMesh); });
    }
    for (let i = 0; i < this.list.length; i++) skipEmpty(this.list[i]);
  }
}

/**
 * Distance detail for every animated figure in the world (raiders, allies, villagers, townsfolk, quest NPCs): measured
 * 12-10 in Chrome on the Xe-LPG, figures were ~720k of the village start's 3.2M triangles, drawn twice (shadow pass)
 * and skinned every pass, at full detail out to 500 m. Per figure, by distance from the camera:
 *   near  — as built;  mid — 40 % of the triangles;  far — 15 %;  past `shadow` — no shadow;  past `hide` — not drawn.
 * The reduced copies rebuild only the index buffer (meshoptimizer), so every vertex, UV and skin weight is kept and they
 * deform on the same skeleton; they're built in idle time, one at a time, and shared by every figure on that mesh.
 * Hiding uses an empty layer mask (as skipEmpty), so owners that toggle `visible` themselves are never overridden.
 */
type Lvl = 0 | 1 | 2 | 3;   // near, mid, far, hidden
interface LodUd { charLod?: Lvl; charLodFull?: THREE.BufferGeometry; charLodShadow?: boolean; charLodMask?: number }
const reduced = new Map<THREE.BufferGeometry, (THREE.BufferGeometry | null)[]>();
const KEEP = [1, 0.4, 0.15];
export class CharacterLod {
  private readonly frustum = new THREE.Frustum();
  private readonly vp = new THREE.Matrix4();
  private readonly bounds = new THREE.Sphere(new THREE.Vector3(), 5);
  private list: THREE.SkinnedMesh[] = [];
  private scanT = 1e9;
  private queue: [THREE.BufferGeometry, number][] = [];
  private building = false;
  constructor(private root: THREE.Object3D, private camera: THREE.Camera,
    private o: { mid: number; far: number; shadow: number; hide: number; exempt?: THREE.Object3D }) {
    void MeshoptSimplifier.ready.catch(() => {});
  }
  private lod(g: THREE.BufferGeometry, lvl: number): THREE.BufferGeometry | null {
    if (lvl === 0) return g;
    let r = reduced.get(g);
    if (!r) { r = [g, undefined as never, undefined as never]; reduced.set(g, r); }
    if (r[lvl] === undefined) { r[lvl] = null; this.queue.push([g, lvl]); this.pump(); }
    return r[lvl] ?? null;
  }
  private pump() {
    if (this.building || !this.queue.length || !MeshoptSimplifier.supported) return;
    this.building = true;
    const run = () => {
      const [g, lvl] = this.queue.shift()!;
      const r = reduced.get(g)!;
      // one-material indexed meshes only (every figure in the game); anything else keeps its own detail
      if (!g.index || g.groups.length > 1) r[lvl] = g;
      else try {
        const pa = g.attributes.position as THREE.BufferAttribute, n = pa.count;
        const pos = new Float32Array(n * 3); for (let i = 0; i < n; i++) { pos[i * 3] = pa.getX(i); pos[i * 3 + 1] = pa.getY(i); pos[i * 3 + 2] = pa.getZ(i); }
        const idx = new Uint32Array(g.index!.array);
        const target = Math.floor((idx.length * KEEP[lvl]) / 3) * 3;
        const [out] = MeshoptSimplifier.simplify(idx, pos, 3, target, lvl === 1 ? 0.01 : 0.04, ['LockBorder']);
        if (out.length >= 3 && out.length < idx.length * 0.9) {
          const c = g.clone();
          const Attr = g.index!.constructor as unknown as new (a: ArrayLike<number>, s: number) => THREE.BufferAttribute;
          c.setIndex(new Attr(n < 65536 ? Uint16Array.from(out) : out, 1));
          c.clearGroups();
          r[lvl] = c;
        } else r[lvl] = g;
      } catch (e) { console.warn('[eraclash3d] character LOD', e); r[lvl] = g; }
      this.building = false;
      this.pump();
    };
    const ric = (globalThis as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (ric) ric(run, { timeout: 2000 }); else setTimeout(run, 50);
  }
  tick(dt: number) {
    if ((this.scanT += dt) > 1) {
      this.scanT = 0; this.list.length = 0;
      this.root.traverse((o) => {
        if (!(o as THREE.SkinnedMesh).isSkinnedMesh) return;
        if (this.o.exempt) { let p: THREE.Object3D | null = o; while (p && p !== this.o.exempt) p = p.parent; if (p) return; }
        this.list.push(o as THREE.SkinnedMesh);
      });
    }
    this.vp.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.vp, this.camera.coordinateSystem, this.camera.reversedDepth);
    const c = this.camera.matrixWorld.elements, cx = c[12], cy = c[13], cz = c[14];
    const { mid, far, shadow, hide } = this.o;
    for (let i = 0; i < this.list.length; i++) {
      const m = this.list[i], ud = m.userData as LodUd, e = m.matrixWorld.elements;
      const d = Math.hypot(e[12] - cx, e[13] - cy, e[14] - cz);
      const cur = ud.charLod ?? 0;
      // hysteresis: a figure must come 2 m inside a threshold to step back up
      const pad = (t: number, lvlAbove: number) => (cur > lvlAbove ? t - 2 : t);
      // Animated meshes disable Three's bind-pose culling. Retain potential
      // close shadow casters, with space for animation and weapon reach.
      this.bounds.center.set(e[12], e[13] + 1, e[14]);
      const outside = d > shadow + 5 && !this.frustum.intersectsSphere(this.bounds);
      const want: Lvl = outside || d > pad(hide, 2) ? 3 : d > pad(far, 1) ? 2 : d > pad(mid, 0) ? 1 : 0;
      if (ud.charLodShadow === undefined) ud.charLodShadow = m.castShadow && !m.userData.rigNoShadow;
      const sh = ud.charLodShadow && d < shadow;
      if (m.castShadow !== sh) m.castShadow = sh;
      if (want === cur) continue;
      if (want === 3) { if (ud.charLodMask === undefined) { ud.charLodMask = m.layers.mask; m.layers.mask = 0; } ud.charLod = 3; continue; }
      if (ud.charLodMask !== undefined) { if (m.layers.mask === 0) m.layers.mask = ud.charLodMask; delete ud.charLodMask; }
      if (ud.charLodFull === undefined) ud.charLodFull = m.geometry;
      if (m.geometry !== ud.charLodFull && m.geometry !== reduced.get(ud.charLodFull)?.[1] && m.geometry !== reduced.get(ud.charLodFull)?.[2]) {
        ud.charLodFull = m.geometry;   // the owner swapped the mesh itself: start over from theirs
      }
      const g = this.lod(ud.charLodFull, want);
      if (!g) { if (cur === 3) { ud.charLod = 0; m.geometry = ud.charLodFull; } continue; }   // not built yet: keep what's drawn
      m.geometry = g; ud.charLod = want;
    }
  }
}

/**
 * Dynamic resolution on GPU time. Every few frames the renderer's timestamp queries are resolved (three returns the
 * most recent frame's GPU time); without the 'timestamp-query' feature it falls back to queue.onSubmittedWorkDone(),
 * which also counts the wait for the swap chain and reads high. The internal height moves in steps with hysteresis
 * (and a hold after each change) so the render targets aren't resized every frame. GPU time scales with the pixel
 * count, so it aims straight at the budget: height × sqrt(budget / ms).
 */
export class GpuDynamicResolution {
  height: number;
  gpuMs = 0;
  private staleSeconds = 0;
  get stale() { return this.staleSeconds > 1.5; }
  setBounds(min: number, max: number, height: number) {
    this.o.min = min;
    this.o.max = max;
    this.height = height;
  }
  /** The frame budget it aims the GPU time at (ms): 16.7 for 60 fps, 33.3 for a steady 30. */
  setTarget(ms: number) { this.o.targetMs = ms; this.hold = 0; }
  readonly timestamps: boolean;
  private busy = false; private frames = 0;
  private acc = 0; private n = 0; private hold = 0;
  constructor(private renderer: THREE.WebGPURenderer, private o: { start: number; min: number; max: number; targetMs: number; apply: (height: number) => void }) {
    this.height = o.start;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const be = renderer.backend as any;
    this.timestamps = !!be?.hasFeature?.('timestamp-query');
    if (this.timestamps) be.trackTimestamp = true;   // can be switched on after init (the device has every adapter feature)
  }
  /** Call right after the frame's render (its commands are submitted); dt in seconds. */
  afterRender(dt: number) {
    this.staleSeconds += Math.min(dt, .1);
    this.frames++;
    if (!this.busy && this.frames >= 4) {
      this.busy = true; this.frames = 0;
      const t0 = performance.now();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const q = (this.renderer.backend as any)?.device?.queue as GPUQueue | undefined;
      const read: Promise<number | undefined> = this.timestamps ? this.renderer.resolveTimestampsAsync('render' as never).then((ms) => (ms as number | undefined) ?? 0)
        : q ? q.onSubmittedWorkDone().then(() => performance.now() - t0) : Promise.resolve(undefined);
      read.then((ms) => {
        if (ms !== undefined && Number.isFinite(ms) && ms > 0) {
          this.staleSeconds = 0;
          this.acc += ms; this.n++;
        }
      }).catch(() => {}).finally(() => { this.busy = false; });
    }
    this.hold -= dt;
    if (this.n < 3 || this.hold > 0) return;
    const ms = this.acc / this.n; this.acc = 0; this.n = 0;
    this.gpuMs = ms;
    const budget = this.o.targetMs * 0.85;   // room for the compositor and frame-to-frame jitter
    let h = this.height;
    const want = h * Math.sqrt(budget / Math.max(0.5, ms));
    if (ms > budget * 1.05) h -= Math.min(h * 0.15, Math.max(h * 0.05, h - want));
    else if (ms < budget * 0.75) h += Math.min(h * 0.1, Math.max(h * 0.05, want - h));
    h = Math.min(this.o.max, Math.max(this.o.min, Math.round(h / 8) * 8));
    if (Math.abs(h - this.height) >= 8) { this.height = h; this.o.apply(h); this.hold = 0.5; }
    else this.hold = 0.25;
  }
}
