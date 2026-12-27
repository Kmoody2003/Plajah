// gpuTimer — how long the GPU itself spent on a stretch of drawing, read back a few frames later without waiting.
// Without the timer extension (Safari, Firefox) it times nothing and `supported` is false.
import type { GL } from './glUtil';

interface Slot { q: WebGLQuery; done: (ms: number) => void }

export class GpuTimer {
  private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private wait: Slot[] = [];
  private free: WebGLQuery[] = [];
  private open: Slot | null = null;
  constructor(private gl: GL) { this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); }
  get supported() { return !!this.ext; }

  /** Start timing. False when it cannot (no extension, one already running, too many unread). */
  begin(done: (ms: number) => void): boolean {
    this.poll();
    if (!this.ext || this.open || this.wait.length > 12) return false;
    const q = this.free.pop() ?? this.gl.createQuery(); if (!q) return false;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q); this.open = { q, done };
    return true;
  }
  end() { if (this.open && this.ext) { this.gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.wait.push(this.open); this.open = null; } }

  private poll() {
    const gl = this.gl; if (!this.ext || !this.wait.length) return;
    // A clock change or a GPU reset makes every reading in flight meaningless.
    const bad = gl.getParameter(this.ext.GPU_DISJOINT_EXT);
    while (this.wait.length && (bad || gl.getQueryParameter(this.wait[0].q, gl.QUERY_RESULT_AVAILABLE))) {
      const s = this.wait.shift()!;
      if (!bad) s.done(gl.getQueryParameter(s.q, gl.QUERY_RESULT) / 1e6);
      this.free.push(s.q);
    }
  }
  dispose() { for (const s of this.wait) this.gl.deleteQuery(s.q); for (const q of this.free) this.gl.deleteQuery(q); this.wait = []; this.free = []; }
}

const timers = new WeakMap<GL, GpuTimer>();
/** One timer per context: only one timing may run at a time on it. */
export function gpuTimerFor(gl: GL): GpuTimer { let t = timers.get(gl); if (!t) { t = new GpuTimer(gl); timers.set(gl, t); } return t; }
