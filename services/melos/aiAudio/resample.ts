// Streaming windowed-sinc resampler for the AI audio workers.
//
// Output sample j sits exactly at input time j·(inRate/outRate), with a symmetric kernel, so a
// 48 kHz → 16 kHz stream keeps sample-exact alignment with the 48 kHz source (the clean path
// relies on that to apply a 16 kHz model's mask to the full-band signal). The cost is latency:
// an output sample is emitted once `halfTaps` future input samples have arrived.

export class StreamResampler {
  readonly ratio: number;          // input samples per output sample
  private readonly cutoff: number; // normalised to the input Nyquist
  private readonly half: number;   // kernel half-width in input samples
  private buf: Float32Array;
  private len = 0;                 // valid samples in buf
  private base = 0;                // absolute input index of buf[0]
  private next = 0;                // next output index

  constructor(readonly inRate: number, readonly outRate: number, halfTaps = 16) {
    this.ratio = inRate / outRate;
    this.cutoff = Math.min(1, outRate / inRate) * 0.92;
    // Widen the kernel when decimating so the transition band stays the same in output terms.
    this.half = Math.ceil(halfTaps * Math.max(1, this.ratio));
    this.buf = new Float32Array(8192);
  }

  /** Input samples of latency the kernel adds. */
  get latencyIn(): number { return this.half; }

  /** Push input, return every output sample that is now computable. */
  push(x: Float32Array): Float32Array {
    if (this.inRate === this.outRate) return x.slice();
    if (this.len + x.length > this.buf.length) {
      const nb = new Float32Array(Math.max(this.buf.length * 2, this.len + x.length));
      nb.set(this.buf.subarray(0, this.len));
      this.buf = nb;
    }
    this.buf.set(x, this.len);
    this.len += x.length;
    const end = this.base + this.len;          // absolute index one past the newest input
    const out: number[] = [];
    const h = this.half, fc = this.cutoff;
    for (;;) {
      const t = this.next * this.ratio;        // exact input-time of this output sample
      const c = Math.floor(t);
      if (c + h + 1 >= end) break;
      let acc = 0, wsum = 0;
      for (let k = c - h + 1; k <= c + h; k++) {
        const i = k - this.base;
        if (i < 0) continue;
        const d = k - t;
        const s = d === 0 ? 1 : Math.sin(Math.PI * fc * d) / (Math.PI * fc * d);
        const w = 0.5 + 0.5 * Math.cos((Math.PI * d) / (h + 1)); // Hann window
        const g = s * w;
        acc += this.buf[i] * g; wsum += g;
      }
      out.push(wsum !== 0 ? acc / wsum : 0);
      this.next++;
    }
    // Drop input no longer needed by any future output.
    const keepFrom = Math.max(0, Math.floor(this.next * this.ratio) - h - 1);
    const drop = keepFrom - this.base;
    if (drop > 0) {
      this.buf.copyWithin(0, drop, this.len);
      this.len -= drop;
      this.base = keepFrom;
    }
    return Float32Array.from(out);
  }
}
