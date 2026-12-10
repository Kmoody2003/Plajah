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
import type * as THREE from 'three/webgpu';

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
 * Dynamic resolution on GPU time. Every few frames the renderer's timestamp queries are resolved (three returns the
 * most recent frame's GPU time); without the 'timestamp-query' feature it falls back to queue.onSubmittedWorkDone(),
 * which also counts the wait for the swap chain and reads high. The internal height moves in steps with hysteresis
 * (and a hold after each change) so the render targets aren't resized every frame. GPU time scales with the pixel
 * count, so it aims straight at the budget: height × sqrt(budget / ms).
 */
export class GpuDynamicResolution {
  height: number;
  gpuMs = 0;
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
    this.frames++;
    if (!this.busy && this.frames >= 4) {
      this.busy = true; this.frames = 0;
      const t0 = performance.now();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const q = (this.renderer.backend as any)?.device?.queue as GPUQueue | undefined;
      const read: Promise<number | undefined> = this.timestamps ? this.renderer.resolveTimestampsAsync('render' as never).then((ms) => (ms as number | undefined) ?? 0)
        : q ? q.onSubmittedWorkDone().then(() => performance.now() - t0) : Promise.resolve(undefined);
      read.then((ms) => { if (ms !== undefined && ms > 0) { this.acc += ms; this.n++; } }).catch(() => {}).finally(() => { this.busy = false; });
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
    h = Math.round(Math.min(this.o.max, Math.max(this.o.min, h)) / 8) * 8;
    if (Math.abs(h - this.height) >= 8) { this.height = h; this.o.apply(h); this.hold = 0.5; }
    else this.hold = 0.25;
  }
}
