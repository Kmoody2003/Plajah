// One render-pool thread (renderPool.ts). Hosts several tracks' instrument engines and keeps each
// one rendered a little ahead of the AudioContext's clock, sending the audio straight to that
// track's ring worklet. It runs the real instrument worklet file (instrumentProcessor.worklet.js)
// with the same Rust/WASM core, so a track sounds the same here as it did on the audio thread.

import workletUrl from './instrumentProcessor.worklet.js?url';

const QUANTUM = 128;
const g = globalThis as any;
let Processor: any = null;

g.AudioWorkletProcessor = class {
  port = {
    postMessage(m: any) {
      // Engine telemetry the main thread cares about: crash recovery and fatal errors.
      if (m && (m.type === 'healed' || m.type === 'error')) (self as unknown as Worker).postMessage({ type: 'engine', id: currentId, msg: m });
    },
    onmessage: null as unknown,
  };
};
g.registerProcessor = (_name: string, cls: unknown) => { Processor = cls; };
g.sampleRate = 48000;
g.currentFrame = 0;
g.currentTime = 0;
const loaded = import(/* @vite-ignore */ workletUrl);

interface Track {
  id: number;
  proc: any;
  ring: MessagePort;
  /** First frame not rendered yet, or -1 to start from the clock. */
  rendered: number;
  epoch: number;
  /** Warmed up on its patch (see warm) yet. */
  warm: boolean;
}

let module: WebAssembly.Module | null = null;
let abi = 1;
let chunk = 512;
let lead = 2048;
let clockFrame = -1;
/**
 * Clock ticks queue up behind a busy worker, so the frame in the latest one handled can be stale.
 * Estimate the real frame from this thread's own clock instead: (receipt time x rate - frame) is
 * smallest for ticks that arrived promptly, so the minimum over recent ticks is the offset.
 */
const offsets: number[] = [];
let offset = Infinity;
function noteTick(frame: number): void {
  const o = (performance.now() * g.sampleRate) / 1000 - frame;
  offsets.push(o);
  if (offsets.length > 256) offsets.shift();
  offset = Math.min(...offsets);
}
function nowFrame(): number {
  if (!Number.isFinite(offset)) return clockFrame;
  return Math.max(clockFrame, Math.round((performance.now() * g.sampleRate) / 1000 - offset));
}

/** FULGUR_BASE + FG_LIVE_ONE (rust/plajah-audio/src/params.rs). */
const FG_LIVE_ONE_ID = 3142;
let short = false;
let calm = 0;
let winBusy = 0;
let winStart = 0;
/**
 * This thread's governor: past 75% busy a double-tracked FULGUR guitar drops to one take (about
 * half the cost); it gets the second back after three calm seconds.
 */
function govern(dt: number): void {
  const now = performance.now();
  winBusy += dt;
  if (!winStart) winStart = now;
  if (now - winStart < 500) return;
  const load = winBusy / (now - winStart);
  winBusy = 0;
  winStart = now;
  if (!short && load > 0.75) { short = true; calm = 0; }
  else if (short) { calm = load < 0.45 ? calm + 1 : 0; if (calm >= 6) short = false; else return; }
  else return;
  for (const t of tracks.values()) t.proc.onMessage({ type: 'param', id: FG_LIVE_ONE_ID, value: short ? 1 : 0 });
}
let currentId = -1;
const tracks = new Map<number, Track>();
const outs = [new Float32Array(QUANTUM), new Float32Array(QUANTUM)];

/**
 * A fresh engine runs slowly for its first second or so while the browser compiles its hot code
 * paths, which showed up as dropouts right after playback started. Play a few notes into the void
 * first, then reset, so that happens before any audio is needed.
 */
function warm(proc: any): void {
  const save = [g.currentFrame, g.currentTime];
  g.currentFrame = 0;
  g.currentTime = 0;
  for (let i = 0; i < 6; i++) proc.onMessage({ type: 'noteOn', note: 40 + i * 5, velocity: 0.8, voiceId: 1_000_000 + i, frameOffset: i * 64 });
  for (let f = 0; f < g.sampleRate * 0.4; f += QUANTUM) {
    g.currentFrame = f;
    outs[0].fill(0);
    outs[1].fill(0);
    proc.process([], [outs]);
  }
  proc.onMessage({ type: 'allNotesOff', hard: true });
  [g.currentFrame, g.currentTime] = save;
}

function renderChunk(t: Track): void {
  const n = chunk;
  const buf = new Float32Array(n * 2);
  let loud = false;
  for (let q = 0; q < n; q += QUANTUM) {
    g.currentFrame = t.rendered + q;
    g.currentTime = g.currentFrame / g.sampleRate;
    outs[0].fill(0);
    outs[1].fill(0);
    t.proc.process([], [outs]);
    buf.set(outs[0], q);
    buf.set(outs[1], n + q);
  }
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] !== 0) { loud = true; break; }
  }
  if (loud) t.ring.postMessage({ frame: t.rendered, frames: n, epoch: t.epoch, samples: buf }, [buf.buffer]);
  else t.ring.postMessage({ frame: t.rendered, frames: n, epoch: t.epoch });
  t.rendered += n;
}

let pumpMax = 0;
let pumpBusy = 0;
let statAt = 0;
let behind = 0;
let msgBusy = 0;
let msgMax = 0;
let msgSlowType = '';

function pump(): void {
  if (clockFrame < 0) return;
  const t0 = performance.now();
  const at = nowFrame();
  for (const t of tracks.values()) {
    currentId = t.id;
    // Starting, or fallen behind (a stall, a hidden tab): pick up just ahead of the clock. The
    // engine's own frame counter is set to match, so scheduled notes land on context frames.
    if (t.rendered < 0 || t.rendered < at) {
      if (t.rendered >= 0) behind += 1;
      t.rendered = at + QUANTUM * 2;
      g.currentFrame = t.rendered;
      t.proc.onMessage({ type: 'resetTransport', frame: t.rendered });
    }
    while (t.rendered < at + lead) renderChunk(t);
  }
  currentId = -1;
  const dt = performance.now() - t0;
  pumpBusy += dt;
  govern(dt);
  if (dt > pumpMax) pumpMax = dt;
  // Once a second: how hard this thread works, for the pool's balancing and the lab.
  const now = performance.now();
  if (now - statAt >= 1000) {
    (self as unknown as Worker).postMessage({ type: 'stat', busy: (pumpBusy + msgBusy) / (now - statAt || 1), pumpMax, msgMax, msgSlowType, behind, short, tracks: [...tracks.values()].map((t) => ({ id: t.id, lead: t.rendered - nowFrame() })) });
    statAt = now;
    pumpBusy = 0;
    pumpMax = 0;
    behind = 0;
    msgBusy = 0;
    msgMax = 0;
  }
}

self.onmessage = async (e: MessageEvent) => {
  const d = e.data;
  if (!d) return;
  switch (d.type) {
    case 'init':
      module = d.module;
      abi = d.abi;
      g.sampleRate = d.sampleRate;
      chunk = d.chunk ?? chunk;
      lead = d.lead ?? lead;
      (d.clock as MessagePort).onmessage = (m) => { clockFrame = m.data as number; noteTick(clockFrame); pump(); };
      break;
    case 'add': {
      await loaded;
      if (!Processor || !module) return;
      currentId = d.id;
      const proc = new Processor({ processorOptions: { module, abi } });
      currentId = -1;
      if (!proc.ready) { (self as unknown as Worker).postMessage({ type: 'engine', id: d.id, msg: { type: 'error', message: 'engine did not start' } }); return; }
      tracks.set(d.id, { id: d.id, proc, ring: d.ring, rendered: -1, epoch: 0, warm: false });
      break;
    }
    case 'm': {
      await loaded;
      const t = tracks.get(d.id);
      if (!t) return;
      currentId = t.id;
      g.currentFrame = Math.max(0, t.rendered);
      const m0 = performance.now();
      t.proc.onMessage(d.m);
      const md = performance.now() - m0;
      msgBusy += md;
      if (md > msgMax) { msgMax = md; msgSlowType = d.m?.type ?? ''; }
      // The patch arrives as one 'params' message right after the track opens: warm on it, so the
      // hot paths compiled are the ones this instrument will actually run.
      if (!t.warm && d.m?.type === 'params') {
        t.warm = true;
        warm(t.proc);
        t.rendered = -1;
      }
      currentId = -1;
      break;
    }
    case 'flush': {
      const t = tracks.get(d.id);
      if (!t) return;
      t.epoch += 1;
      t.proc.onMessage({ type: 'allNotesOff', hard: true });
      t.rendered = -1;
      break;
    }
    case 'remove': {
      const t = tracks.get(d.id);
      if (!t) return;
      tracks.delete(d.id);
      t.proc.onMessage({ type: 'dispose' });
      t.ring.close();
      break;
    }
    default:
      break;
  }
};
