/** Presentation timing, including CPU and GPU waits. Never infer GPU time from this. */
export class FrameBudget {
  private samples = new Float32Array(600);
  private cursor = 0;
  private count = 0;
  private last = 0;
  private sum = 0;
  private streak = 0;
  pressure = 0;

  tick(now: number) {
    const ms = now - this.last;
    this.last = now;
    if (!(ms > 0 && ms < 500)) return;
    this.samples[this.cursor] = ms;
    this.cursor = (this.cursor + 1) % this.samples.length;
    this.count = Math.min(this.samples.length, this.count + 1);
    this.sum += ms;
    if (this.cursor % 30) return;
    const avg = this.sum / 30;
    this.sum = 0;
    const direction = avg > 19 ? 1 : avg < 17.4 ? -1 : 0;
    this.streak = direction * this.streak > 0 ? this.streak + direction : direction;
    if (this.streak >= 2 || this.streak <= -5) {
      this.pressure = Math.min(2, Math.max(0, this.pressure + direction));
      this.streak = 0;
    }
  }

  get uploads() { return this.pressure ? 1 : 2; }
  /**
   * Milliseconds of main-thread background work (lighting maps, streaming bookkeeping) a frame may spend under the current pressure.
   * A time allowance, not an item count, so faster silicon simply gets more done per frame.
   */
  get workMs() { return this.pressure === 0 ? 2 : this.pressure === 1 ? 0.8 : 0.3; }
  get probeStride() { return 3 + this.pressure * 2; }
  report() {
    const a = this.samples.slice(0, this.count).sort();
    const p = (q: number) => a[Math.ceil(a.length * q) - 1] ?? 0;
    return { frames: a.length, p50: p(.50), p95: p(.95), p99: p(.99),
      fps: a.length ? 1000 * a.length / a.reduce((s,x) => s+x,0) : 0,
      pressure: this.pressure, uploads: this.uploads, probeStride: this.probeStride, workMs: this.workMs };
  }
}

/** Preserve coarse coverage until all children can replace their parent. */
export interface Cluster {
  id: number; error: number; radius: number; x: number; y: number; z: number;
  children?: Cluster[];
}
export function selectDetail(root: Cluster, camera: {x:number;y:number;z:number}, focalPixels: number,
  resident: ReadonlySet<number>, refined: Set<number>, request: Set<number>, draw: number[], threshold = 2) {
  if (!resident.has(root.id)) { request.add(root.id); return; }
  const distance = Math.max(0.01, Math.hypot(root.x-camera.x,root.y-camera.y,root.z-camera.z)-root.radius);
  const pixels = root.error * focalPixels / distance;
  if (root.children?.length && pixels > threshold * (refined.has(root.id) ? .8 : 1.2)) {
    let ready = true;
    for (const c of root.children) if (!resident.has(c.id)) { request.add(c.id); ready = false; }
    if (ready) {
      refined.add(root.id);
      for (const c of root.children) selectDetail(c,camera,focalPixels,resident,refined,request,draw,threshold);
      return;
    }
  }
  refined.delete(root.id);
  draw.push(root.id);
}

/** Physical texture page slots. Slot zero is the permanently resident coarse mip.
 * Call finish only after the upload completes. Stale completions cannot replace a newer page.
 */
export class TexturePages {
  private pages = new Map<string,{slot:number; ready:boolean; epoch:number}>();
  private epoch = 0;
  private free: number[] = [];
  private next = 1;
  constructor(private slots: number) {
    if (!Number.isInteger(slots) || slots < 2) throw Error('need a fallback and a detail slot');
  }
  reserve(key: string, visible: ReadonlySet<string>) {
    if (this.pages.has(key)) return;
    let slot = this.free.pop() ?? this.next++;
    if (slot >= this.slots) {
      this.next = this.slots;
      const victim = [...this.pages].find(([k,v]) => v.ready && !visible.has(k));
      if (!victim) return;
      slot = victim[1].slot;
      this.pages.delete(victim[0]);
    }
    const entry = {slot,ready:false,epoch:++this.epoch};
    this.pages.set(key,entry);
    return {slot,epoch:entry.epoch};
  }
  finish(key:string, epoch:number, success:boolean) {
    const page = this.pages.get(key);
    if (page?.epoch !== epoch) return;
    if (success) page.ready = true;
    else { this.pages.delete(key); this.free.push(page.slot); }
  }
  lookup(key:string) {
    const page = this.pages.get(key);
    if (!page?.ready) return 0;
    this.pages.delete(key); this.pages.set(key,page);
    return page.slot;
  }
}

/** Continuous regional variation shared by bark and foliage. */
export function groveTint(x:number,z:number) {
  const patch = Math.sin(x*.059+z*.037) * Math.cos(z*.083-x*.025);
  return [1+.06*patch,1+.025*patch,1-.07*patch] as const;
}
