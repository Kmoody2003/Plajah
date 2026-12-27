// pacedLayer — what a live renderer wraps around each look: pick the size, time the GPU, bring the picture back up.
// Used by ShaderRenderer, GeneratorRenderer and flux, so every host that draws through them is paced the same way.
// Exports and other exact renders do not use it.
import type { GL, RenderTarget } from './glUtil';
import { gpuTimerFor, type GpuTimer } from './gpuTimer';
import { vizPace } from './vizPace';
import { VizUpscale } from './vizUpscale';

let instances = 0;

export class PacedLayer {
  private n = ++instances;
  private timer: GpuTimer;
  private up?: VizUpscale;
  private ticks = new Map<string, number>();
  /** @param canBand  the renderer draws with slicedLook when bands() says so */
  constructor(private gl: GL, private quad?: WebGLVertexArrayObject, private canBand = false) { this.timer = gpuTimerFor(gl); }

  /** Whether this GPU can be timed, so sizes are really being chosen here. */
  get active() { return this.timer.supported; }

  private key(id: string) { return this.n + ':' + id; }

  /** The size to draw this look at now. Always w × h when the GPU cannot be timed. */
  size(id: string, cost: string, w: number, h: number): { w: number; h: number } {
    if (!this.timer.supported) return { w, h };
    const s = vizPace.scale(this.key(id), cost, w, h, performance.now(), this.canBand);
    return s === 1 ? { w, h } : { w: Math.max(2, Math.round(w * s)), h: Math.max(2, Math.round(h * s)) };
  }

  /** Frames to spread the picture over; 1 = whole. */
  bands(id: string) { return this.timer.supported ? vizPace.bands(this.key(id)) : 1; }

  /** Time the drawing until end(). A reading every few frames is plenty. */
  begin(id: string, cost: string, px: number, bands = 1) {
    const k = this.key(id), n = (this.ticks.get(id) ?? 0) + 1; this.ticks.set(id, n);
    if (n % 3 && !vizPace.eager(k)) return;
    this.timer.begin(ms => vizPace.timed(k, cost, ms, px, bands));
  }
  end() { this.timer.end(); }

  /** The drawn picture at w × h. */
  finish(id: string, t: RenderTarget, w: number, h: number): WebGLTexture {
    if (!this.quad) return t.tex;
    if (t.width >= w && t.height >= h) { this.up?.release(id); return t.tex; }
    return (this.up ??= new VizUpscale(this.gl, this.quad)).run(id, t, w, h);
  }

  release(id: string) { vizPace.forget(this.key(id)); this.ticks.delete(id); this.up?.release(id); }
  dispose() { this.up?.dispose(); this.up = undefined; }
}
