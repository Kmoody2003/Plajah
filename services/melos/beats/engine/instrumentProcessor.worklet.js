// Melos instruments — the worklet host for the Rust DSP core.
//
// DEPENDENCY-FREE PLAIN JS, loaded via `?url` + addModule(). (vite.config.ts keeps *.worklet.js
// out of the asset inliner precisely so this stays a real file in production; a data: URL here
// behaves differently from a served one, and that only shows up in the built app.)
//
// The main thread compiles the WebAssembly.Module once and passes it through processorOptions —
// a Module is structured-cloneable, and `new WebAssembly.Instance(module)` is SYNCHRONOUS, which
// is what makes this possible at all: a processor constructor cannot await.

/** FULGUR_BASE + FG_LIVE_ONE (rust/plajah-audio/src/params.rs). */
const FG_LIVE_ONE_ID = 3142;

/** Messages that start a note: they wake a lazy engine. */
const NOTE_ON_TYPES = new Set(['noteOn', 'noteOnDeep', 'noteOnSampled', 'scheduleOn', 'scheduleOnDeep', 'scheduleOnSampled']);

/**
 * Every processor of one AudioContext shares this scope and its single real-time thread, so the
 * load that matters is all of them together, not each one alone: a guitar using 20% of the
 * thread is not "fine" when six other instruments use the other 90%.
 */
const thread = globalThis.__plajahThread || (globalThis.__plajahThread = { frame: -1, busy: 0, frames: 0, load: 0, window: 0 });

class InstrumentProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.ready = false;
    this.eng = 0;
    this.paramQ = [];
    this.exprQ = [];
    this.noteOffQ = [];
    this.channels = 2;
    this.watchVoltaProbes = false;
    this.outPtrs = [];
    this.views = [];
    this.memBytes = 0;
    // Live load watch (real-time contexts only — an offline bounce runs flat out by design and
    // must always render the full patch). See checkLoad: the whole thread's load decides when a
    // double-tracked FULGUR guitar drops to one take (FG_LIVE_ONE).
    this.live = !!opts.live;
    this.now = (globalThis.performance && typeof globalThis.performance.now === 'function')
      ? () => globalThis.performance.now()
      : () => Date.now();
    this.seenWindow = -1;
    this.short = false;
    this.calmWins = 0;

    // Everything needed to rebuild this engine from scratch: the latest value of every parameter
    // and every setup message (tables, samples, routes, layout...). It lets a lazy engine start
    // late and a crashed one come back by itself instead of going silent until Panic.
    this.module = opts.module;
    this.abi = opts.abi || 1;
    this.paramState = new Map();
    this.setupState = new Map();
    this.sampleBytes = 0;
    this.replaying = false;
    this.crashTimes = [];
    this.badBlocks = 0;
    // Lazy: tracks whose sequenced notes render on a worker (renderPool.ts) only need this
    // engine for notes played live. Creating one takes tens of ms on the audio thread, which
    // stalls every instrument, so it waits for the first note (or a 'wake').
    this.asleep = !!opts.lazy;

    if (!this.instantiate(opts.reusableExports)) return;
    if (!this.asleep && !this.startEngine()) return;
    this.port.postMessage({ type: 'ready', channels: this.channels, lazy: this.asleep });
    this.port.onmessage = (e) => this.onMessage(e.data);
  }

  instantiate(reusableExports) {
    try {
      this.x = reusableExports || new WebAssembly.Instance(this.module, {}).exports;
      if (typeof this.x.pa_abi_version === 'function' && this.x.pa_abi_version() !== this.abi) {
        // A committed .wasm that drifted from the host contract — fail loudly, not subtly.
        this.port.postMessage({ type: 'error', message: 'DSP ABI mismatch — run npm run audio:build' });
        return false;
      }
      return true;
    } catch (err) {
      this.port.postMessage({ type: 'error', message: String((err && err.message) || err) });
      return false;
    }
  }

  startEngine() {
    try {
      this.eng = this.x.pa_create(sampleRate);
      this.channels = this.x.pa_channels(this.eng);
      this.refreshViews();
      this.ready = true;
      this.asleep = false;
      return true;
    } catch (err) {
      this.port.postMessage({ type: 'error', message: String((err && err.message) || err) });
      return false;
    }
  }

  /** Re-apply the recorded patch to a fresh engine. */
  replay() {
    this.replaying = true;
    try {
      const layout = this.setupState.get('layout');
      if (layout) this.apply(layout);
      for (const [k, m] of this.setupState) if (k !== 'layout') this.apply(m);
      for (const [id, v] of this.paramState) this.x.pa_set_param(this.eng, id, v);
    } finally {
      this.replaying = false;
    }
  }

  wake() {
    if (!this.asleep) return;
    if (this.startEngine()) {
      this.replay();
      this.port.postMessage({ type: 'awake' });
    }
  }

  /**
   * The engine trapped (a Rust panic aborts the wasm instance) or rendered garbage. Rebuild it
   * from the recorded patch; give up only if it keeps happening, so one bad note can't take the
   * whole track down.
   */
  recover(reason, err) {
    const now = currentTime;
    this.crashTimes = this.crashTimes.filter((t) => now - t < 10);
    this.crashTimes.push(now);
    this.ready = false;
    this.eng = 0;
    this.noteOffQ.length = 0;
    this.paramQ.length = 0;
    this.exprQ.length = 0;
    this.exprRetry = null;
    const message = String((err && err.message) || err || reason);
    if (this.crashTimes.length > 3) {
      this.port.postMessage({ type: 'error', message: `engine keeps failing (${message}); stopped` });
      return;
    }
    if (this.instantiate() && this.startEngine()) {
      this.replay();
      this.port.postMessage({ type: 'healed', reason, message });
    }
  }

  record(msg) {
    switch (msg.type) {
      case 'param': this.paramState.set(msg.id, msg.value); break;
      case 'params': for (let i = 0; i < msg.ids.length; i++) this.paramState.set(msg.ids[i], msg.values[i]); break;
      case 'macro': this.setupState.set('macro:' + msg.index, msg); break;
      case 'route': this.setupState.set('route:' + msg.index, msg); break;
      case 'lfoCustom': this.setupState.set('lfo:' + msg.index, msg); break;
      case 'wavetable': this.setupState.set('wt:' + msg.slot, msg); break;
      case 'loadSample': {
        // Samples can be big; past a budget a crash recovery simply comes back without them.
        const bytes = (msg.data && msg.data.byteLength) || 0;
        if (this.sampleBytes + bytes <= 96 * 1024 * 1024) {
          this.sampleBytes += bytes;
          this.setupState.set('smp:' + msg.slot, msg);
        }
        break;
      }
      case 'modWheel': case 'pitchBend': case 'position': case 'layout': case 'iamfRole': case 'tempo':
        this.setupState.set(msg.type, msg);
        break;
      default: break;
    }
  }

  // Growing wasm memory detaches its ArrayBuffer and silently invalidates every view we hold.
  // Memory is pre-sized in .cargo/config.toml so this should never fire, but a stale view is a
  // hard-to-diagnose silence, so the check is cheap insurance.
  refreshViews() {
    const buf = this.x.memory.buffer;
    this.memBytes = buf.byteLength;
    this.outPtrs = [];
    this.views = [];
    for (let c = 0; c < this.channels; c++) {
      const ptr = this.x.pa_out_ptr(this.eng, c);
      this.outPtrs.push(ptr);
      this.views.push(new Float32Array(buf, ptr, 512));
    }
  }

  onMessage(msg) {
    if (!msg || !this.x) return;
    if (!this.replaying) this.record(msg);
    if (msg.type === 'ping') { this.port.postMessage({ type: 'pong', id: msg.id }); return; }
    if (msg.type === 'dispose') { this.dispose(); return; }
    if (this.asleep) {
      if (msg.type === 'wake' || NOTE_ON_TYPES.has(msg.type)) {
        try { this.wake(); } catch (err) { this.recover('crash', err); }
      }
      if (this.asleep || msg.type === 'wake') return;
    }
    if (!this.ready) return;
    try {
      this.apply(msg);
    } catch (err) {
      this.recover('crash', err);
    }
  }

  apply(msg) {
    const x = this.x;
    switch (msg.type) {
      case 'noteOn': {
        const off = typeof msg.ctxTime === 'number' && msg.ctxTime > 0
          ? Math.max(0, Math.round((msg.ctxTime - currentTime) * sampleRate))
          : (msg.frameOffset | 0);
        x.pa_note_on(this.eng, msg.note, msg.velocity, msg.voiceId, off);
        break;
      }
      // SOMA deep skin (ABI 16): the strike plus its GPU-rendered upper membrane from a slot.
      case 'noteOnDeep': {
        const off = typeof msg.ctxTime === 'number' && msg.ctxTime > 0
          ? Math.max(0, Math.round((msg.ctxTime - currentTime) * sampleRate))
          : (msg.frameOffset | 0);
        x.pa_note_on_deep(this.eng, msg.note, msg.velocity, msg.voiceId, off, msg.slot, msg.gain, msg.top);
        break;
      }
      case 'scheduleOnDeep':
        x.pa_schedule_note_on_deep(this.eng, msg.note, msg.velocity, msg.voiceId, msg.frame, msg.slot, msg.gain, msg.top);
        break;
      case 'noteOff':
        x.pa_note_off(this.eng, msg.voiceId);
        break;
      case 'noteOffAt':
        this.noteOffQ.push({ frame: Math.round((msg.ctxTime || 0) * sampleRate), voiceId: msg.voiceId });
        break;
      case 'allNotesOff':
        this.noteOffQ.length = 0;
        x.pa_all_notes_off(this.eng, msg.hard ? 1 : 0);
        break;
      // Absolute-frame scheduling — the offline render path.
      case 'scheduleOn':
        x.pa_schedule_note_on(this.eng, msg.note, msg.velocity, msg.voiceId, msg.frame);
        break;
      case 'scheduleOnSampled':
        x.pa_schedule_note_on_sampled(this.eng, msg.note, msg.velocity, msg.voiceId, msg.frame, msg.slot, msg.detune || 0, msg.startFrame || 0);
        break;
      case 'scheduleOff':
        x.pa_schedule_note_off(this.eng, msg.voiceId, msg.frame);
        break;
      case 'clearSchedule':
        x.pa_clear_schedule(this.eng);
        break;
      case 'resetTransport':
        x.pa_reset_transport(this.eng, msg.frame || 0);
        break;
      case 'param':
        x.pa_set_param(this.eng, msg.id, msg.value);
        break;
      case 'params':
        for (let i = 0; i < msg.ids.length; i++) x.pa_set_param(this.eng, msg.ids[i], msg.values[i]);
        break;
      // Parameters for one note (e.g. where a SOMA hand-map key lands on the head), applied at the
      // start of the render block that contains `frame` — so a note scheduled ahead, or every note
      // of an offline bounce, strikes with its own settings.
      case 'paramsAt':
        this.paramQ.push(msg);
        break;
      case 'macro':
        x.pa_set_macro(this.eng, msg.index, msg.value);
        break;
      case 'route':
        x.pa_set_route(this.eng, msg.index, msg.source, msg.dest, msg.depth, msg.via || 0);
        break;
      case 'expression':
        x.pa_set_expression(this.eng, msg.voiceId, msg.bend || 0, msg.pressure || 0, msg.timbre || 0);
        break;
      // Frame-stamped expression (render-ahead clips replaying the live path's MPE ticks).
      case 'expressionAt':
        this.exprQ.push(msg);
        break;
      case 'modWheel':
        x.pa_set_mod_wheel(this.eng, msg.value);
        break;
      case 'pitchBend':
        x.pa_set_pitch_bend(this.eng, msg.value);
        break;
      case 'position':
        x.pa_set_position(this.eng, msg.x, msg.y, msg.z);
        break;
      case 'layout':
        x.pa_set_layout(this.eng, msg.layout);
        this.channels = x.pa_channels(this.eng);
        this.refreshViews();
        this.port.postMessage({ type: 'channels', channels: this.channels });
        break;
      case 'iamfRole':
        x.pa_set_iamf_role(this.eng, msg.role);
        break;
      // KERA sample playback (ABI v4) — CHUNKED, so a real multi-second WAV loads through the
      // small staging buffer instead of being silently dropped for exceeding it (the v3 bug).
      case 'loadSample': {
        const data = msg.data; // channel-major Float32, length = frames*channels
        const cap = x.pa_upload_capacity(this.eng);
        if (data && data.length && cap > 0 && typeof x.pa_sample_begin === 'function') {
          // begin allocates (may grow wasm memory → re-fetch buffer inside the loop below).
          x.pa_sample_begin(this.eng, msg.slot, msg.frames, msg.channels, msg.sampleRate, msg.rootNote, msg.loopStart, msg.loopEnd, msg.loopMode);
          const ptr = x.pa_upload_ptr(this.eng);
          for (let off = 0; off < data.length; off += cap) {
            const n = Math.min(cap, data.length - off);
            new Float32Array(x.memory.buffer, ptr, n).set(data.subarray(off, off + n));
            x.pa_sample_chunk(this.eng, msg.slot, off, n);
          }
          x.pa_sample_end(this.eng, msg.slot);
        }
        break;
      }
      case 'noteOnSampled': {
        // One or more zones (velocity layers), each its own voice.
        const off = typeof msg.ctxTime === 'number' && msg.ctxTime > 0
          ? Math.max(0, Math.round((msg.ctxTime - currentTime) * sampleRate))
          : (msg.frameOffset | 0);
        for (let i = 0; i < msg.voices.length; i++) {
          const z = msg.voices[i];
          x.pa_note_on_sampled(this.eng, msg.note, msg.velocity, z.voiceId, off, z.slot, z.detune || 0, z.startFrame || 0);
        }
        break;
      }
      case 'tempo':
        x.pa_set_tempo(this.eng, msg.beatsPerSec);
        break;
      case 'wavetable': {
        // Stage the frames into wasm memory, then build the mip pyramid (expensive — never in
        // the render path, always at patch-load time).
        const ptr = x.pa_upload_ptr(this.eng);
        const cap = x.pa_upload_capacity(this.eng);
        const data = msg.data;
        if (ptr && data && data.length <= cap) {
          new Float32Array(x.memory.buffer, ptr, data.length).set(data);
          x.pa_commit_table(this.eng, msg.slot, msg.frames, msg.frameSize);
        }
        break;
      }
      // A round-trip flush: because messages are processed in order, a 'pong' proves every
      // message queued before this ping — crucially the wavetable/sample uploads and their
      // (synchronous) mip-pyramid build — has been fully applied. The offline render awaits this
      // before startRendering(), so a bounce never reads a table that isn't committed yet.
      case 'lfoCustom': {
        const ptr = x.pa_upload_ptr(this.eng);
        const cap = x.pa_upload_capacity(this.eng);
        const pts = msg.points;
        if (ptr && pts && pts.length >= 2 && pts.length <= cap && typeof x.pa_set_lfo_custom === 'function') {
          const n = Math.min(pts.length, 65);
          new Float32Array(x.memory.buffer, ptr, n).set(pts.subarray ? pts.subarray(0, n) : pts.slice(0, n));
          x.pa_set_lfo_custom(this.eng, msg.index, n, msg.stepped ? 1 : 0);
        }
        break;
      }
      // Chora Modular (ABI 28): an ensemble blob replaces the instrument; a bad one keeps the old.
      case 'modularLoad': {
        const data = msg.data;
        const cap = x.pa_upload_capacity(this.eng);
        let ok = false;
        if (typeof x.pa_modular_load === 'function' && data && data.length <= cap) {
          if (data.length) new Float32Array(x.memory.buffer, x.pa_upload_ptr(this.eng), data.length).set(data);
          ok = x.pa_modular_load(this.eng, data.length) === 1;
          if (x.memory.buffer.byteLength !== this.memBytes) this.refreshViews();
        }
        this.port.postMessage({ type: 'modularLoaded', ok });
        break;
      }
      case 'modularParam':
        if (typeof x.pa_modular_param === 'function') x.pa_modular_param(this.eng, msg.module, msg.index, msg.value);
        break;
      case 'ping':
        this.port.postMessage({ type: 'pong', id: msg.id });
        break;
      case 'watchProbes':
        this.watchVoltaProbes = !!msg.enabled;
        break;
      default:
        break;
    }
  }

  dispose() {
    if (this.eng) {
      try { this.x.pa_destroy(this.eng); } catch { /* already gone */ }
      this.eng = 0;
    }
    this.ready = false;
  }

  /**
   * Called when the shared thread window closes (every half second): the share of real time ALL
   * of this context's instruments took. Above 70% a double-tracked FULGUR guitar drops to one
   * take; it gets the second back after three calm seconds.
   */
  checkLoad(load) {
    if (!this.short && load > 0.7) {
      this.short = true;
      this.calmWins = 0;
    } else if (this.short) {
      this.calmWins = load < 0.45 ? this.calmWins + 1 : 0;
      if (this.calmWins >= 6) this.short = false;
    } else {
      return;
    }
    // re-sent every window while short, so a patch reload can't leave it stale
    this.x.pa_set_param(this.eng, FG_LIVE_ONE_ID, this.short ? 1 : 0);
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    if (!this.ready) return true;
    const frames = out[0].length;
    try {
      this.renderInto(out, frames);
    } catch (err) {
      for (let c = 0; c < out.length; c++) out[c].fill(0);
      this.recover('crash', err);
    }
    return true;
  }

  renderInto(out, frames) {
    if (this.paramQ.length) {
      const end = currentFrame + frames;
      this.paramQ.sort((a, b) => a.frame - b.frame);
      let n = 0;
      while (n < this.paramQ.length && this.paramQ[n].frame < end) {
        const m = this.paramQ[n++];
        for (let i = 0; i < m.ids.length; i++) this.x.pa_set_param(this.eng, m.ids[i], m.values[i]);
      }
      if (n) this.paramQ.splice(0, n);
    }

    // Frame-stamped expression: applied at the start of the block holding `frame`, and again at
    // the next block's start — a voice scheduled mid-block doesn't exist until that block renders.
    if (this.exprRetry) {
      for (const m of this.exprRetry) this.x.pa_set_expression(this.eng, m.voiceId, m.bend || 0, m.pressure || 0, m.timbre || 0);
      this.exprRetry = null;
    }
    if (this.exprQ.length) {
      const end = currentFrame + frames;
      this.exprQ.sort((a, b) => a.frame - b.frame);
      let n = 0;
      while (n < this.exprQ.length && this.exprQ[n].frame < end) {
        const m = this.exprQ[n++];
        this.x.pa_set_expression(this.eng, m.voiceId, m.bend || 0, m.pressure || 0, m.timbre || 0);
      }
      if (n) this.exprRetry = this.exprQ.splice(0, n);
    }

    if (this.noteOffQ.length) {
      const end = currentFrame + frames;
      this.noteOffQ.sort((a, b) => a.frame - b.frame);
      let n = 0;
      while (n < this.noteOffQ.length && this.noteOffQ[n].frame < end) {
        const m = this.noteOffQ[n++];
        // ABI 28: land the release on its frame inside the block (a modular ensemble renders
        // the same at any block size; the voice engine still releases at the block start).
        if (this.x.pa_note_off_offset) this.x.pa_note_off_offset(this.eng, m.voiceId, Math.max(0, m.frame - currentFrame));
        else this.x.pa_note_off(this.eng, m.voiceId);
      }
      if (n) this.noteOffQ.splice(0, n);
    }

    if (this.live) {
      const t0 = this.now();
      this.x.pa_render(this.eng, frames);
      thread.busy += this.now() - t0;
      if (thread.frame !== currentFrame) {
        thread.frame = currentFrame;
        thread.frames += frames;
        if (thread.frames >= sampleRate * 0.5) {
          thread.load = thread.busy / ((thread.frames / sampleRate) * 1000);
          thread.busy = 0;
          thread.frames = 0;
          thread.window += 1;
        }
      }
      if (this.seenWindow !== thread.window) {
        this.seenWindow = thread.window;
        this.checkLoad(thread.load);
      }
    } else {
      this.x.pa_render(this.eng, frames);
    }

    if (this.x.memory.buffer.byteLength !== this.memBytes) this.refreshViews();

    // A NaN or runaway sample must never leave this node: downstream biquads, compressors and
    // reverbs latch it and the whole bus goes silent until Panic flushes them. Drop the block,
    // hard-stop the voices and racks (that clears the bad state) and carry on.
    const n = Math.min(out.length, this.channels);
    let bad = false;
    for (let c = 0; c < n && !bad; c++) {
      const v = this.views[c];
      for (let i = 0; i < frames; i++) {
        if (!(Math.abs(v[i]) < 64)) { bad = true; break; }
      }
    }
    if (bad) {
      for (let c = 0; c < out.length; c++) out[c].fill(0);
      this.x.pa_all_notes_off(this.eng, 1);
      this.badBlocks += 1;
      if (this.badBlocks === 1 || this.badBlocks % 64 === 0) {
        this.port.postMessage({ type: 'healed', reason: 'nan', count: this.badBlocks });
      }
      return;
    }
    for (let c = 0; c < n; c++) {
      out[c].set(this.views[c].subarray(0, frames));
    }
    // More output channels than the engine renders (e.g. a stereo engine into a 5.1 node):
    // duplicate the last rendered channel rather than leaving silence.
    for (let c = n; c < out.length; c++) {
      out[c].set(this.views[n - 1].subarray(0, frames));
    }

    // Voice count is UI telemetry, never audio-critical. Posting every four render quanta created
    // hundreds of cross-thread messages per second once a channel had several instruments; that
    // traffic competes with the real-time thread it is supposed to diagnose. Roughly 3 Hz is ample.
    this.tick = (this.tick || 0) + 1;
    if (this.tick % 128 === 0) {
      this.port.postMessage({ type: 'voices', count: this.x.pa_active_voices(this.eng), load: thread.load });
    }
    if (this.watchVoltaProbes && this.tick % 16 === 0 && typeof this.x.pa_volta_probe === 'function') {
      const probes = [
        this.x.pa_volta_probe(this.eng, 0),
        this.x.pa_volta_probe(this.eng, 1),
        this.x.pa_volta_probe(this.eng, 2),
        this.x.pa_volta_probe(this.eng, 3),
        this.x.pa_volta_probe(this.eng, 4),
        this.x.pa_volta_probe(this.eng, 5),
        this.x.pa_volta_probe(this.eng, 6),
      ];
      this.port.postMessage({ type: 'voltaProbes', probes });
    }
  }
}

registerProcessor('plajah-instrument', InstrumentProcessor);
