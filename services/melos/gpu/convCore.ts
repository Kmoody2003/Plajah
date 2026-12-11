// Uniformly partitioned FFT convolution for the browser: the WebGPU host for the shared
// rust/plajah-gpu-dsp/src/shaders/conv.wgsl (the same WGSL the native crate runs) and a JS port of
// its CPU reference (ConvCpu), which the GPU result is checked against. Moved out of
// labs/gpu-dsp/gpuDspLab.ts so the live GPU convolver (gpuConv.worker.ts) and the lab share one copy.

import convWgsl from '../../../rust/plajah-gpu-dsp/src/shaders/conv.wgsl?raw';

/** Mirrors fft.rs / fft_in_place in conv.wgsl. Interleaved re/im. */
export class Fft {
  log2n: number; tw: Float32Array; rev: Uint32Array;
  constructor(public n: number) {
    this.log2n = Math.log2(n);
    this.tw = new Float32Array(n);
    for (let j = 0; j < n / 2; j++) { const a = (-2 * Math.PI * j) / n; this.tw[2 * j] = Math.cos(a); this.tw[2 * j + 1] = Math.sin(a); }
    this.rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < this.log2n; b++) r |= ((i >> b) & 1) << (this.log2n - 1 - b); this.rev[i] = r; }
  }
  inPlace(buf: Float32Array) {
    const { n, tw } = this;
    for (let s = 1; s <= this.log2n; s++) {
      const half = 1 << (s - 1), stride = n >> s;
      for (let b = 0; b < n / 2; b++) {
        const j = b & (half - 1), i0 = ((b >> (s - 1)) << s) + j, i1 = i0 + half;
        const wr = tw[2 * j * stride], wi = tw[2 * j * stride + 1];
        const xr = buf[2 * i1], xi = buf[2 * i1 + 1];
        const vr = xr * wr - xi * wi, vi = xr * wi + xi * wr;
        const ar = buf[2 * i0], ai = buf[2 * i0 + 1];
        buf[2 * i0] = ar + vr; buf[2 * i0 + 1] = ai + vi;
        buf[2 * i1] = ar - vr; buf[2 * i1 + 1] = ai - vi;
      }
    }
  }
  forwardReal(win: Float32Array, buf: Float32Array, bins: Float32Array, off: number) {
    for (let i = 0; i < this.n; i++) { buf[2 * i] = win[this.rev[i]]; buf[2 * i + 1] = 0; }
    this.inPlace(buf);
    bins.set(buf.subarray(0, this.n + 2), off);
  }
  inverseTail(bins: Float32Array, off: number, buf: Float32Array, out: Float32Array, outOff: number) {
    const n = this.n, nb = n / 2 + 1;
    for (let i = 0; i < n; i++) {
      const j = this.rev[i];
      if (j < nb) { buf[2 * i] = bins[off + 2 * j]; buf[2 * i + 1] = -bins[off + 2 * j + 1]; }
      else { buf[2 * i] = bins[off + 2 * (n - j)]; buf[2 * i + 1] = bins[off + 2 * (n - j) + 1]; }
    }
    this.inPlace(buf);
    const scale = 1 / n;
    for (let i = 0; i < n / 2; i++) out[outOff + i] = buf[2 * (n / 2 + i)] * scale;
  }
}

export function convShader(fftN: number): string {
  return `const FFT_N: u32 = ${fftN}u;\nconst LOG2_N: u32 = ${Math.log2(fftN)}u;\nconst WG: u32 = ${Math.min(256, fftN / 2)}u;\nconst BINS: u32 = ${fftN / 2 + 1}u;\n${convWgsl}`;
}

/** IR spectra [ch][P][bins] (interleaved), as ConvIr::new. */
export function irSpectra(B: number, irs: Float32Array[]) {
  const fft = new Fft(2 * B), bins = B + 1;
  const P = Math.max(1, ...irs.map((h) => Math.ceil(h.length / B)));
  const spec = new Float32Array(irs.length * P * bins * 2);
  const win = new Float32Array(2 * B), buf = new Float32Array(4 * B);
  irs.forEach((h, ch) => {
    for (let p = 0; p < P; p++) {
      win.fill(0);
      win.set(h.subarray(p * B, Math.min(h.length, (p + 1) * B)));
      fft.forwardReal(win, buf, spec, (ch * P + p) * bins * 2);
    }
  });
  return { P, spec, fft };
}

/** JS port of ConvCpu (block-by-block UPOLS). Planar in/out: [ch][M·B]. */
export class ConvCpu {
  fdl: Float32Array; head = 0; prev: Float32Array; buf: Float32Array; win: Float32Array; acc: Float32Array;
  constructor(public B: number, public chs: number, public P: number, public H: Float32Array, public fft: Fft) {
    const bins = B + 1;
    this.fdl = new Float32Array(chs * P * bins * 2);
    this.prev = new Float32Array(chs * B);
    this.buf = new Float32Array(4 * B); this.win = new Float32Array(2 * B); this.acc = new Float32Array(bins * 2);
  }
  process(x: Float32Array, M: number): Float32Array {
    const { B, P } = this, bins = B + 1, total = M * B, out = new Float32Array(this.chs * total);
    for (let m = 0; m < M; m++) {
      this.head = (this.head + 1) % P;
      for (let ch = 0; ch < this.chs; ch++) {
        this.win.set(this.prev.subarray(ch * B, ch * B + B), 0);
        const xs = x.subarray(ch * total + m * B, ch * total + m * B + B);
        this.win.set(xs, B);
        this.prev.set(xs, ch * B);
        this.fft.forwardReal(this.win, this.buf, this.fdl, (ch * P + this.head) * bins * 2);
        const acc = this.acc; acc.fill(0);
        for (let p = 0; p < P; p++) {
          const xo = (ch * P + ((this.head + P - p) % P)) * bins * 2, ho = (ch * P + p) * bins * 2;
          for (let k = 0; k < 2 * bins; k += 2) {
            const a = this.fdl[xo + k], b = this.fdl[xo + k + 1], c = this.H[ho + k], d = this.H[ho + k + 1];
            acc[k] += a * c - b * d; acc[k + 1] += a * d + b * c;
          }
        }
        this.fft.inverseTail(acc, 0, this.buf, out, ch * total + m * B);
      }
    }
    return out;
  }
}

const pipelineCache = new WeakMap<GPUDevice, Map<number, GPUComputePipeline[]>>();

/** fwd/mac/inv pipelines for one FFT size, compiled once per device and shared by every convolver. */
function convPipelines(device: GPUDevice, fftN: number): GPUComputePipeline[] {
  let byN = pipelineCache.get(device);
  if (!byN) { byN = new Map(); pipelineCache.set(device, byN); }
  let pipes = byN.get(fftN);
  if (!pipes) {
    const module = device.createShaderModule({ code: convShader(fftN) });
    pipes = ['fwd', 'mac', 'inv'].map((entryPoint) => device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint } }));
    byN.set(fftN, pipes);
  }
  return pipes;
}

/** The WebGPU side: one IR set, `chs` independent channels, up to `maxM` blocks per call. */
export class ConvGpu {
  params: GPUBuffer; input: GPUBuffer; out: GPUBuffer; staging: GPUBuffer;
  pipes: GPUComputePipeline[]; binds: GPUBindGroup[]; ring: number; next = 0; prev: Float32Array; primed = false;
  private bufs: GPUBuffer[] = [];
  constructor(private device: GPUDevice, public B: number, public chs: number, public P: number, H: Float32Array, fft: Fft, public maxM: number) {
    const bins = B + 1;
    const storage = (bytes: number, extra = 0) => this.track(device.createBuffer({ size: Math.max(16, bytes), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | extra }));
    this.ring = P - 1 + maxM;
    this.params = this.track(device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }));
    const tw = storage(fft.tw.byteLength);
    device.queue.writeBuffer(tw, 0, fft.tw);
    this.input = storage(chs * (P + maxM) * B * 4);
    const spectra = storage(chs * this.ring * bins * 8), ir = storage(H.byteLength), yspec = storage(chs * maxM * bins * 8);
    this.out = storage(chs * maxM * B * 4, GPUBufferUsage.COPY_SRC);
    this.staging = this.track(device.createBuffer({ size: chs * maxM * B * 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }));
    device.queue.writeBuffer(ir, 0, H);
    this.pipes = convPipelines(device, 2 * B);
    const all: [number, GPUBuffer][] = [[0, this.params], [1, tw], [2, this.input], [3, spectra], [4, ir], [5, yspec], [6, this.out]];
    const bind = (p: GPUComputePipeline, used: number[]) => device.createBindGroup({
      layout: p.getBindGroupLayout(0),
      entries: all.filter(([b]) => used.includes(b)).map(([binding, buffer]) => ({ binding, resource: { buffer } })),
    });
    this.binds = [bind(this.pipes[0], [0, 1, 2, 3]), bind(this.pipes[1], [0, 3, 4, 5]), bind(this.pipes[2], [0, 1, 5, 6])];
    this.prev = new Float32Array(chs * B);
  }
  private track(b: GPUBuffer): GPUBuffer { this.bufs.push(b); return b; }
  /** Records one call's work into `enc` (with its readback copy); submit, then `read`. */
  encode(enc: GPUCommandEncoder, x: Float32Array, M: number): number {
    const { B, P, chs, device } = this, total = M * B;
    // First call: the ring is empty, so transform P - 1 segments of (silent) history too.
    const lead = this.primed ? B : P * B, segs = M + (this.primed ? 0 : P - 1);
    const slot0 = (this.next + this.ring - (segs - M)) % this.ring;
    const staged = new Float32Array(chs * (lead + total));
    for (let ch = 0; ch < chs; ch++) {
      staged.set(this.prev.subarray(ch * B, ch * B + B), ch * (lead + total) + lead - B);
      staged.set(x.subarray(ch * total, ch * total + total), ch * (lead + total) + lead);
      this.prev.set(x.subarray(ch * total + total - B, ch * total + total), ch * B);
    }
    device.queue.writeBuffer(this.params, 0, new Uint32Array([B, P, this.ring, segs, slot0, M, this.next, chs]));
    device.queue.writeBuffer(this.input, 0, staged);
    const pass = enc.beginComputePass();
    pass.setPipeline(this.pipes[0]); pass.setBindGroup(0, this.binds[0]); pass.dispatchWorkgroups(segs, chs);
    pass.setPipeline(this.pipes[1]); pass.setBindGroup(0, this.binds[1]); pass.dispatchWorkgroups(Math.ceil((B + 1) / 64), M, chs);
    pass.setPipeline(this.pipes[2]); pass.setBindGroup(0, this.binds[2]); pass.dispatchWorkgroups(M, chs);
    pass.end();
    this.next = (this.next + M) % this.ring;
    this.primed = true;
    const bytes = chs * total * 4;
    enc.copyBufferToBuffer(this.out, 0, this.staging, 0, bytes);
    return bytes;
  }
  /** The result of the last submitted `encode`. */
  async read(bytes: number): Promise<Float32Array> {
    await this.staging.mapAsync(GPUMapMode.READ, 0, bytes);
    const out = new Float32Array(this.staging.getMappedRange(0, bytes).slice(0));
    this.staging.unmap();
    return out;
  }
  /** One call on its own: encode, submit, read. Several convolvers share a submit via encode/read. */
  async process(x: Float32Array, M: number): Promise<Float32Array> {
    const enc = this.device.createCommandEncoder();
    const bytes = this.encode(enc, x, M);
    this.device.queue.submit([enc.finish()]);
    return this.read(bytes);
  }
  /** Forget all history (the next call primes from silence), e.g. after a pause. */
  reset() { this.prev.fill(0); this.primed = false; this.next = 0; }
  destroy() { for (const b of this.bufs) b.destroy(); this.bufs = []; }
}
