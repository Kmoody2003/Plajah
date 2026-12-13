// Audio-thread end of the GPU convolver (GpuConvolver.ts). DEPENDENCY-FREE PLAIN JS, loaded via
// `?url` + addModule(). The tap only copies its input into chunks of `chunk` frames, stamped with
// the context frame they start at, and posts them straight to the GPU worker over a MessagePort.
// The convolved tail comes back through renderPool.worklet.js's frame-addressed ring.

class GpuTap extends AudioWorkletProcessor {
  constructor(options) {
    const o = (options && options.processorOptions) || {};
    super();
    this.channels = o.channels || 2;
    this.chunk = o.chunk || 1024;
    this.buf = new Float32Array(this.channels * this.chunk);
    this.fill = 0;
    this.start = -1;
    this.out = null;
    this.alive = true;
    this.port.onmessage = (e) => {
      const d = e.data || {};
      if (d.type === 'wire') this.out = d.port;
      else if (d.type === 'dispose') this.alive = false;
    };
  }

  process(inputs) {
    const input = inputs[0] || [];
    const n = 128;
    if (this.start < 0) this.start = currentFrame;
    const C = this.channels, K = this.chunk;
    for (let c = 0; c < C; c++) {
      const src = input[c];
      if (src) this.buf.set(src, c * K + this.fill);
    }
    this.fill += n;
    if (this.fill >= K) {
      if (this.out) this.out.postMessage({ frame: this.start, frames: K, data: this.buf }, [this.buf.buffer]);
      this.buf = new Float32Array(C * K);
      this.fill = 0;
      this.start = currentFrame + n;
    }
    return this.alive;
  }
}

registerProcessor('plajah-gpu-tap', GpuTap);
