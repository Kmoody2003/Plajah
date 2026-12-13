// The Pressing — worklet host for rust/plajah-fx (docs/chora/pressing-rust-port.md).
//
// DEPENDENCY-FREE PLAIN JS, loaded via addModule() (same rules as airwindows.worklet.js). The main
// thread compiles plajah_fx.wasm once and passes the Module in processorOptions. ONE instance is
// shared by every Pressing processor of this AudioContext (a module-scope singleton): each
// processor owns a device handle in it. Processors run one after another on the audio thread and
// each copies in → fx_process → copies out, so the shared I/O buffers never interleave. (An
// instance per device ran Chrome out of wasm memory once Pulse had a few hundred inserts alive.)

let shared = null; // { x, abi }

// ── External reverb tail on the GPU (reverb, spaces, cosmos; rust/plajah-fx/src/conv.rs) ────────
// Per convolver version the device writes its convolver input to a tap buffer and adds a tail
// buffer we fill. Here: tap → chunks of GPU_CHUNK frames stamped with their context frame →
// the GPU worker (services/melos/gpu/gpuConv.worker.ts); its tail chunks come back 4096 frames
// ahead into a frame-addressed ring (as renderPool.worklet.js's plajah-pool-ring), which feeds the
// tail buffer before each fx_process. A version is announced to the main thread (with its tail
// IR) only after it has been current for GPU_SETTLE frames, so a knob drag doesn't flood the GPU.
const GPU_CHUNK = 1024;
const GPU_RING = 16384; // power of two, > 4096 + a few chunks
const GPU_MASK = GPU_RING - 1;
const GPU_SETTLE = 0.3; // seconds

function gpuSlot(version, tap, ring) {
  const slot = {
    version, parity: version & 1, tap, buf: new Float32Array(2 * GPU_CHUNK), fill: 0, start: -1,
    left: new Float32Array(GPU_RING), right: new Float32Array(GPU_RING),
    written: -1, epoch: 0, missed: 0, late: 0, nextReport: 0,
  };
  ring.onmessage = (m) => {
    const d = m.data;
    if (!d || d.epoch < slot.epoch) return;
    const n = d.frames;
    if (d.frame + n <= currentFrame) { slot.late += n; return; }
    const L = d.samples;
    // Never write behind the read position: those cells are re-read only after the ring wraps.
    const from = Math.max(0, currentFrame - d.frame);
    for (let i = from; i < n; i++) {
      const at = (d.frame + i) & GPU_MASK;
      slot.left[at] = L ? L[i] : 0;
      slot.right[at] = L ? L[n + i] : 0;
    }
    slot.written = Math.max(slot.written, d.frame + n);
  };
  slot.ring = ring;
  return slot;
}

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
      } else if (d.type === 'gpuOn') {
        this.gpu = { slots: new Map(), seen: new Map(), announced: new Set(), tick: 0 };
      } else if (d.type === 'gpuWire' && this.gpu) {
        const old = this.gpu.slots.get(d.version);
        if (old) { old.tap.close(); old.ring.close(); }
        this.gpu.slots.set(d.version, gpuSlot(d.version, d.tap, d.ring));
      } else if (d.type === 'gpuExt') {
        this.x.fx_conv_ext(this.h, d.version, d.on ? 1 : 0);
      } else if (d.type === 'gpuFlush' && this.gpu) {
        const slot = this.gpu.slots.get(d.version);
        if (slot) { slot.epoch += 1; slot.left.fill(0); slot.right.fill(0); slot.written = -1; }
      } else if (d.type === 'gpuDrop' && this.gpu) {
        const slot = this.gpu.slots.get(d.version);
        if (slot) { this.gpu.slots.delete(d.version); slot.tap.close(); slot.ring.close(); }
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
    const io = this.x.fx_conv_io ? this.x.fx_conv_io(this.h) : 0;
    this.io = io ? new Float32Array(buf, io, 8 * n) : null;
    this.ioBlock = n;
  }

  /** Before fx_process: each GPU tail's frames for this block into the device's tail buffer. */
  gpuBefore(frames) {
    const n = this.ioBlock, io = this.io;
    for (const slot of this.gpu.slots.values()) {
      const oL = (4 + 2 * slot.parity) * n, oR = (5 + 2 * slot.parity) * n;
      for (let i = 0; i < frames; i++) {
        const at = (currentFrame + i) & GPU_MASK;
        io[oL + i] = slot.left[at]; slot.left[at] = 0;
        io[oR + i] = slot.right[at]; slot.right[at] = 0;
      }
      if (slot.written >= 0) slot.missed += Math.max(0, Math.min(frames, currentFrame + frames - slot.written));
      if (currentFrame >= slot.nextReport) {
        slot.nextReport = currentFrame + sampleRate / 4;
        this.port.postMessage({ type: 'gpuRing', version: slot.version, missed: slot.missed, late: slot.late });
      }
    }
  }

  /** After fx_process: stream each version's convolver input to its GPU convolution, and tell
   *  the main thread about versions that settled (with their tail IR) or went away. */
  gpuAfter(frames) {
    const g = this.gpu, n = this.ioBlock, io = this.io;
    for (const slot of g.slots.values()) {
      if (slot.start < 0) slot.start = currentFrame;
      const tL = (2 * slot.parity) * n, tR = (2 * slot.parity + 1) * n;
      slot.buf.set(io.subarray(tL, tL + frames), slot.fill);
      slot.buf.set(io.subarray(tR, tR + frames), GPU_CHUNK + slot.fill);
      slot.fill += frames;
      if (slot.fill >= GPU_CHUNK) {
        slot.tap.postMessage({ frame: slot.start, frames: GPU_CHUNK, data: slot.buf }, [slot.buf.buffer]);
        slot.buf = new Float32Array(2 * GPU_CHUNK);
        slot.fill = 0;
        slot.start = currentFrame + frames;
      }
    }
    if (++g.tick < 8) return; // the version check ≈ every 21 ms is plenty
    g.tick = 0;
    const cur = this.x.fx_conv_version(this.h, 0), old = this.x.fx_conv_version(this.h, 1);
    if (cur && !g.seen.has(cur)) g.seen.set(cur, currentFrame);
    for (const [v] of g.seen) {
      if (v === cur || v === old) continue;
      g.seen.delete(v);
      if (g.announced.delete(v)) this.port.postMessage({ type: 'gpuGone', version: v });
      const slot = g.slots.get(v);
      if (slot) { g.slots.delete(v); slot.tap.close(); slot.ring.close(); }
    }
    if (cur && !g.announced.has(cur) && currentFrame - g.seen.get(cur) >= GPU_SETTLE * sampleRate) {
      g.announced.add(cur);
      const len = this.x.fx_conv_tail_len(this.h, cur);
      if (len > 0) {
        const ptr = this.x.fx_conv_tail_ir(this.h, cur);
        const all = new Float32Array(this.x.memory.buffer, ptr, 2 * len);
        const l = all.slice(0, len), r = all.slice(len);
        this.port.postMessage({ type: 'gpuIr', version: cur, l, r }, [l.buffer, r.buffer]);
      }
    }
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
    const gpu = this.gpu && this.io;
    if (gpu) this.gpuBefore(frames);
    this.x.fx_process(this.h, frames);
    // Reverbs allocate while they build an IR: memory may have grown inside fx_process.
    if (this.x.memory.buffer.byteLength !== this.memBytes) this.refreshViews();
    if (gpu) {
      this.gpuAfter(frames);
      // The tail IR copy is made on first request: memory may have grown again.
      if (this.x.memory.buffer.byteLength !== this.memBytes) this.refreshViews();
    }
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
