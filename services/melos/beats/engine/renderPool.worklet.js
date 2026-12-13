// The audio-thread end of the render pool (renderPool.ts). DEPENDENCY-FREE PLAIN JS, loaded via
// `?url` + addModule() like the other worklets.
//
// Every instrument used to render on this one real-time thread. Now sequenced notes render a
// little ahead on worker threads (one per core). The worklets here do almost nothing:
//   plajah-pool-clock  tells each worker the context's frame, straight over a MessagePort
//   plajah-pool-ring   plays each track's chunks at exactly the frames they were rendered for

const RING = 1 << 15;
const MASK = RING - 1;

class PoolClock extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ports = [];
    this.next = 0;
    this.every = 256;
    this.port.onmessage = (e) => {
      const d = e.data || {};
      if (d.type === 'wire' && d.port) this.ports.push(d.port);
    };
  }

  process() {
    if (currentFrame >= this.next && this.ports.length) {
      this.next = currentFrame + this.every;
      for (let i = 0; i < this.ports.length; i++) this.ports[i].postMessage(currentFrame);
    }
    return true;
  }
}

class PoolRing extends AudioWorkletProcessor {
  constructor() {
    super();
    this.left = new Float32Array(RING);
    this.right = new Float32Array(RING);
    this.written = -1;
    this.epoch = 0;
    this.missed = 0;
    this.late = 0;
    this.chunks = 0;
    this.minLead = Infinity;
    this.nextReport = 0;
    this.alive = true;
    this.port.onmessage = (e) => {
      const d = e.data || {};
      if (d.type === 'wire') d.port.onmessage = (m) => this.chunk(m.data);
      else if (d.type === 'flush') {
        // Whatever the worker rendered before a hard stop is still on its way; its epoch is old.
        this.epoch += 1;
        this.left.fill(0);
        this.right.fill(0);
        this.written = -1;
      } else if (d.type === 'dispose') this.alive = false;
    };
  }

  chunk(d) {
    if (!d || d.epoch < this.epoch) return;
    const n = d.frames;
    if (d.frame + n <= currentFrame) {
      this.late += n;
      return;
    }
    this.chunks += 1;
    const L = d.samples;
    if (L) {
      for (let i = 0; i < n; i++) {
        const at = (d.frame + i) & MASK;
        this.left[at] = L[i];
        this.right[at] = L[n + i];
      }
    }
    this.written = Math.max(this.written, d.frame + n);
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    const left = out[0];
    const right = out[1];
    const n = left.length;
    for (let i = 0; i < n; i++) {
      const at = (currentFrame + i) & MASK;
      left[i] = this.left[at];
      this.left[at] = 0;
      if (right) right[i] = this.right[at];
      this.right[at] = 0;
    }
    if (this.written >= 0) {
      this.missed += Math.max(0, Math.min(n, currentFrame + n - this.written));
      this.minLead = Math.min(this.minLead, this.written - currentFrame);
    }
    if (currentFrame >= this.nextReport) {
      this.nextReport = currentFrame + sampleRate / 2;
      this.port.postMessage({ missed: this.missed, late: this.late, chunks: this.chunks, minLead: this.minLead });
      this.minLead = Infinity;
    }
    return this.alive;
  }
}

registerProcessor('plajah-pool-clock', PoolClock);
registerProcessor('plajah-pool-ring', PoolRing);
