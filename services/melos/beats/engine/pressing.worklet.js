// The Pressing — worklet host for rust/plajah-fx (docs/chora/pressing-rust-port.md).
//
// DEPENDENCY-FREE PLAIN JS, loaded via addModule() (same rules as airwindows.worklet.js). The main
// thread compiles plajah_fx.wasm once and passes the Module in processorOptions. ONE instance is
// shared by every Pressing processor of this AudioContext (a module-scope singleton): each
// processor owns a device handle in it. Processors run one after another on the audio thread and
// each copies in → fx_process → copies out, so the shared I/O buffers never interleave. (An
// instance per device ran Chrome out of wasm memory once Pulse had a few hundred inserts alive.)

let shared = null; // { x, abi }

function sharedInstance(module, abi) {
  if (shared && shared.abi === abi) return shared.x;
  const instance = new WebAssembly.Instance(module, {});
  shared = { x: instance.exports, abi };
  return shared.x;
}

class PressingProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.ready = false;
    this.blocks = 0;
    try {
      this.x = sharedInstance(opts.module, opts.abi | 0);
      if (this.x.fx_abi_version() !== (opts.abi | 0)) {
        this.port.postMessage({ type: 'error', message: 'Pressing ABI mismatch — run npm run fx:build' });
        return;
      }
      this.h = this.x.fx_create(opts.kind | 0, sampleRate);
      if (!this.h) { this.port.postMessage({ type: 'error', message: `Pressing: unknown kind ${opts.kind}` }); return; }
      const values = opts.params || [];
      for (let i = 0; i < values.length; i++) this.x.fx_set_param(this.h, i, values[i]);
      this.meterCount = Math.max(0, opts.meters | 0);
      this.refreshViews();
      this.ready = true;
      this.port.postMessage({ type: 'ready', latency: this.x.fx_latency(this.h) });
    } catch (err) {
      this.port.postMessage({ type: 'error', message: String((err && err.message) || err) });
      return;
    }
    this.port.onmessage = (e) => {
      const d = e.data;
      if (!this.ready || !d) return;
      if (d.type === 'params') {
        for (let i = 0; i < d.values.length; i++) this.x.fx_set_param(this.h, i, d.values[i]);
      } else if (d.type === 'param') {
        // One parameter by index (Chora Modular's module parameters live past the descriptor's).
        this.x.fx_set_param(this.h, d.index | 0, d.value);
      } else if (d.type === 'tempo') {
        this.x.fx_set_tempo(this.h, d.bpm);
      } else if (d.type === 'ir') {
        // Library impulse response → the device, a block at a time through the shared buffer.
        const chans = (d.channels || []).slice(0, 2);
        const frames = chans.length ? chans[0].length : 0;
        this.x.fx_ir_begin(this.h, frames, chans.length);
        const max = this.x.fx_max_block();
        for (let c = 0; c < chans.length; c++) {
          for (let off = 0; off < frames; off += max) {
            const n = Math.min(max, frames - off);
            if (this.x.memory.buffer.byteLength !== this.memBytes) this.refreshViews();
            this.l.set(chans[c].subarray(off, off + n));
            this.x.fx_ir_write(this.h, c, off, n);
          }
        }
        this.x.fx_ir_end(this.h);
        if (this.x.memory.buffer.byteLength !== this.memBytes) this.refreshViews();
      } else if (d.type === 'destroy') {
        this.x.fx_destroy(this.h);
        this.ready = false;
        this.dead = true;
      } else if (d.type === 'ping') {
        this.port.postMessage({ type: 'pong', id: d.id });
      }
    };
  }

  refreshViews() {
    const buf = this.x.memory.buffer;
    this.memBytes = buf.byteLength;
    const n = this.x.fx_max_block();
    this.l = new Float32Array(buf, this.x.fx_buf(0), n);
    this.r = new Float32Array(buf, this.x.fx_buf(1), n);
  }

  process(inputs, outputs) {
    if (this.dead) return false;
    const out = outputs[0];
    if (!out || !out.length) return true;
    const oL = out[0], oR = out[1] || out[0];
    const frames = oL.length;
    const input = inputs[0];
    const iL = input && input[0];
    const iR = input && (input[1] || input[0]);
    if (!this.ready) {
      if (iL) { oL.set(iL); if (oR !== oL) oR.set(iR); } else { oL.fill(0); if (oR !== oL) oR.fill(0); }
      return true;
    }
    if (this.x.memory.buffer.byteLength !== this.memBytes) this.refreshViews();
    // No input still runs the device on silence, so tails (tape delay, lookahead) flush out.
    if (iL) { this.l.set(iL); this.r.set(iR); } else { this.l.fill(0, 0, frames); this.r.fill(0, 0, frames); }
    this.x.fx_process(this.h, frames);
    // Reverbs allocate while they build an IR: memory may have grown inside fx_process.
    if (this.x.memory.buffer.byteLength !== this.memBytes) this.refreshViews();
    oL.set(this.l.subarray(0, frames));
    if (oR !== oL) oR.set(this.r.subarray(0, frames));
    // Gain-reduction meter ≈ 30 Hz.
    if (++this.blocks >= 12) {
      this.blocks = 0;
      const db = this.x.fx_gr(this.h);
      if (Math.abs(db - (this.lastGr || 0)) > 0.05) { this.lastGr = db; this.port.postMessage({ type: 'gr', db }); }
      if (this.meterCount > 0) {
        const values = new Float32Array(this.meterCount);
        for (let i = 0; i < this.meterCount; i++) values[i] = this.x.fx_meter(this.h, i);
        this.port.postMessage({ type: 'meters', values }, [values.buffer]);
      }
    }
    return true;
  }
}

registerProcessor('plajah-pressing', PressingProcessor);
