// Multi-core instrument rendering for live playback.
//
// Every AudioWorkletNode of a context runs on ONE real-time thread with a 2.67 ms budget per
// 128 frames. A song with several instruments overran it and dropped out while the other cores
// sat idle. Here each instrument track gets a mirror engine on a worker thread (a pool, one per
// spare core) that renders its SEQUENCED notes ~40 ms ahead of the clock and streams them into a
// ring worklet. Notes played live stay on the audio thread so they answer at once; that engine is
// lazy (instrumentProcessor.worklet.js) and costs nothing until a live note arrives.
//
//   main thread --msgs--> pool worker --chunks--> plajah-pool-ring --> track output
//   plajah-pool-clock --frame--> pool worker            (no main-thread hop for audio or clock)
//
// Off with localStorage 'chora.renderPool' = 'off'. Offline bounces never come through here.

import workletUrl from './renderPool.worklet.js?url';

/** Frames per chunk a worker renders and sends. */
const CHUNK = 512;
/**
 * How far ahead of the clock each track stays rendered (~75 ms at 48 kHz). The scheduler posts
 * notes 130–150 ms ahead and playback starts 100 ms out, so sequenced notes still land on time;
 * the margin absorbs a worker's GC pauses and dense-chord spikes (30+ ms measured).
 */
const LEAD = 3584;
/**
 * A note closer than this can't be on time from a worker (lead + one chunk + slack), so the
 * worklet plays it: live keys (sent with ctxTime = now), arps, auditions. Sequenced notes arrive
 * 100–150 ms ahead and stay on the worker.
 */
const MIN_AHEAD_FRAMES = LEAD + CHUNK + 512;

export interface PoolStats { missed: number; late: number; chunks: number; minLead: number }

let nextTrackId = 1;

export interface PoolWorkerStat { busy: number; pumpMax: number; behind: number; tracks: Array<{ id: number; lead: number }> }

class PoolWorker {
  readonly tracks = new Set<WorkerTrack>();
  stat: PoolWorkerStat | null = null;
  constructor(readonly worker: Worker) {}
}

class RenderPool {
  private readonly workers: PoolWorker[] = [];
  private readonly byId = new Map<number, WorkerTrack>();
  private dead = false;

  constructor(
    readonly ctx: AudioContext,
    private readonly module: WebAssembly.Module,
    private readonly abi: number,
    private readonly clock: AudioWorkletNode,
    private readonly size: number,
  ) {}

  private spawn(): PoolWorker {
    const worker = new Worker(new URL('./renderPool.worker.ts', import.meta.url), { type: 'module' });
    const wire = new MessageChannel();
    this.clock.port.postMessage({ type: 'wire', port: wire.port1 }, [wire.port1]);
    worker.postMessage({ type: 'init', module: this.module, abi: this.abi, sampleRate: this.ctx.sampleRate, chunk: CHUNK, lead: LEAD, clock: wire.port2 }, [wire.port2]);
    const pw = new PoolWorker(worker);
    worker.addEventListener('message', (e) => {
      const d = e.data;
      if (d?.type === 'stat') { pw.stat = d; return; }
      if (d?.type !== 'engine') return;
      const t = this.byId.get(d.id);
      if (d.msg?.type === 'error') {
        console.warn('[beats] render pool engine failed; track goes back to the audio thread', d.msg.message);
        t?.lost();
      } else if (d.msg?.type === 'healed') {
        console.warn('[beats] render pool engine recovered', d.msg.reason, d.msg.message ?? '');
      }
    });
    worker.addEventListener('error', (e) => {
      console.warn('[beats] render pool worker died', e.message);
      for (const t of [...pw.tracks]) t.lost();
      const i = this.workers.indexOf(pw);
      if (i >= 0) this.workers.splice(i, 1);
    });
    this.workers.push(pw);
    return pw;
  }

  /** The least busy worker, spawning another while the pool has room. */
  private pick(): PoolWorker {
    let best: PoolWorker | null = null;
    for (const w of this.workers) if (!best || w.tracks.size < best.tracks.size) best = w;
    if (!best || (best.tracks.size > 0 && this.workers.length < this.size)) return this.spawn();
    return best;
  }

  open(): WorkerTrack | null {
    if (this.dead) return null;
    const pw = this.pick();
    const t = new WorkerTrack(this, pw, nextTrackId++);
    this.byId.set(t.id, t);
    return t;
  }

  stats(): PoolWorkerStat[] {
    return this.workers.map((w) => w.stat).filter((x): x is PoolWorkerStat => !!x);
  }

  forget(t: WorkerTrack): void {
    this.byId.delete(t.id);
  }
}

/** One instrument's mirror on a pool worker. Same contract as NativeTrack (nativeStream.ts). */
export class WorkerTrack {
  /** Takes samples, wavetables and deep strikes too: nothing has to fall back to the worklet. */
  readonly full = true;
  private readonly voices = new Set<number>();
  private readonly ring: AudioWorkletNode;
  private onLost: () => void = () => {};
  private gone = false;
  stats: PoolStats = { missed: 0, late: 0, chunks: 0, minLead: 0 };
  sentNotes = 0;

  constructor(private readonly pool: RenderPool, private readonly pw: PoolWorker, readonly id: number) {
    pw.tracks.add(this);
    this.ring = new AudioWorkletNode(pool.ctx, 'plajah-pool-ring', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
    this.ring.port.onmessage = (e) => { this.stats = e.data; };
    const ch = new MessageChannel();
    this.ring.port.postMessage({ type: 'wire', port: ch.port1 }, [ch.port1]);
    pw.worker.postMessage({ type: 'add', id, ring: ch.port2 }, [ch.port2]);
  }

  connect(output: AudioNode, analyser: AudioNode | null, onLost: () => void): void {
    this.ring.connect(output);
    if (analyser) this.ring.connect(analyser);
    this.onLost = onLost;
  }

  owns(voiceId: number): boolean {
    return this.voices.has(voiceId);
  }

  private send(m: Record<string, unknown>, transfer?: Transferable[]): void {
    if (this.gone) return;
    this.pw.worker.postMessage({ type: 'm', id: this.id, m }, transfer ?? []);
  }

  private frameAt(ctxTime: number): number {
    return Math.round(ctxTime * this.pool.ctx.sampleRate);
  }

  offAt(voiceId: number, ctxTime: number): void {
    this.voices.delete(voiceId);
    this.send({ type: 'scheduleOff', voiceId, frame: this.frameAt(ctxTime) });
  }

  /** A copy of an upload (sample, wavetable) the worklet is also getting. */
  upload(msg: Record<string, unknown>, data: Float32Array): void {
    const copy = data.slice();
    this.send({ ...msg, data: copy }, [copy.buffer]);
  }

  /**
   * Mirrors one worklet message. True when the note went to the worker only and the worklet must
   * not play it. A note far enough ahead (sequenced) goes to the worker; one that is due now or
   * soon (played live, or a late straggler) goes to the worklet so it is never late.
   */
  mirror(m: Record<string, any>): boolean {
    const now = this.frameAt(this.pool.ctx.currentTime);
    switch (m.type) {
      case 'noteOn':
        if (!(m.ctxTime > 0) || this.frameAt(m.ctxTime) - now < MIN_AHEAD_FRAMES) return false;
        return this.on({ type: 'scheduleOn', note: m.note, velocity: m.velocity, voiceId: m.voiceId, frame: this.frameAt(m.ctxTime) });
      case 'noteOnDeep':
        if (!(m.ctxTime > 0) || this.frameAt(m.ctxTime) - now < MIN_AHEAD_FRAMES) return false;
        return this.on({ type: 'scheduleOnDeep', note: m.note, velocity: m.velocity, voiceId: m.voiceId, frame: this.frameAt(m.ctxTime), slot: m.slot, gain: m.gain, top: m.top });
      case 'scheduleOn':
      case 'scheduleOnDeep':
        if (m.frame - now < MIN_AHEAD_FRAMES) return false;
        return this.on(m);
      case 'noteOnSampled':
      case 'scheduleOnSampled':
        return false; // KERA plays from the worklet (its timing is set there)
      case 'noteOff':
      case 'scheduleOff':
        if (!this.voices.has(m.voiceId)) return false;
        this.voices.delete(m.voiceId);
        this.send({ type: 'scheduleOff', voiceId: m.voiceId, frame: m.frame ?? now });
        return true;
      case 'noteOffAt':
        if (!this.voices.has(m.voiceId)) return false;
        this.voices.delete(m.voiceId);
        this.send({ type: 'scheduleOff', voiceId: m.voiceId, frame: this.frameAt(m.ctxTime || 0) });
        return true;
      case 'expression':
        if (!this.voices.has(m.voiceId)) return false;
        this.send(m);
        return true;
      case 'clearSchedule':
      case 'allNotesOff':
        this.voices.clear();
        if (m.hard) {
          this.pw.worker.postMessage({ type: 'flush', id: this.id });
          this.ring.port.postMessage({ type: 'flush' });
        } else {
          this.send(m);
        }
        return false;
      case 'resetTransport':
      case 'watchProbes':
      case 'ping':
      case 'dispose':
      case 'wake':
        return false;
      default:
        // params, macros, routes, tempo, layout, expressionAt, paramsAt ...: both engines follow
        this.send(m);
        return false;
    }
  }

  private on(m: Record<string, any>): boolean {
    this.voices.add(m.voiceId);
    this.sentNotes += 1;
    this.send(m);
    return true;
  }

  lost(): void {
    if (this.gone) return;
    this.onLost();
    this.teardown();
  }

  dispose(): void {
    if (this.gone) return;
    this.pw.worker.postMessage({ type: 'remove', id: this.id });
    this.teardown();
  }

  private teardown(): void {
    if (this.gone) return;
    this.gone = true;
    this.pw.tracks.delete(this);
    this.pool.forget(this);
    try { this.ring.disconnect(); } catch { /* already detached */ }
    this.ring.port.postMessage({ type: 'dispose' });
  }
}

const pools = new Map<BaseAudioContext, Promise<RenderPool | null>>();

export function renderPoolEnabled(): boolean {
  if (typeof Worker === 'undefined' || typeof MessageChannel === 'undefined') return false;
  try { return localStorage.getItem('chora.renderPool') !== 'off'; } catch { return true; }
}

async function openPool(ctx: AudioContext, module: WebAssembly.Module, abi: number): Promise<RenderPool | null> {
  await ctx.audioWorklet.addModule(workletUrl);
  const clock = new AudioWorkletNode(ctx, 'plajah-pool-clock', { numberOfInputs: 0, numberOfOutputs: 1 });
  const mute = ctx.createGain();
  mute.gain.value = 0;
  clock.connect(mute).connect(ctx.destination); // connected, so it is pulled even when nothing else plays
  const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
  // Leave the main thread, the audio thread and the GPU process a core each.
  // One track per worker while cores last: a dense part on a heavy engine (SOMA, TONOS) can use
  // most of a core by itself, and two of them on one worker fall behind real time.
  const size = Math.max(2, Math.min(16, cores - 3));
  return new RenderPool(ctx, module, abi, clock, size);
}

/** Per-worker load figures for diagnostics (the audio engine lab). */
export async function renderPoolStats(ctx: BaseAudioContext): Promise<PoolWorkerStat[]> {
  const p = await pools.get(ctx as AudioContext);
  return p ? p.stats() : [];
}

/** Whether instruments on this context should render their sequenced notes on the pool. */
export function poolFor(ctx: BaseAudioContext): boolean {
  return renderPoolEnabled() && typeof AudioContext !== 'undefined' && ctx instanceof AudioContext;
}

/** A new worker track on this context, or null when the worklet should do it all. */
export async function openWorkerTrack(ctx: BaseAudioContext, module: WebAssembly.Module, abi: number): Promise<WorkerTrack | null> {
  if (!poolFor(ctx)) return null;
  const ac = ctx as AudioContext;
  let pool = pools.get(ac);
  if (!pool) {
    pool = openPool(ac, module, abi).catch((e) => {
      console.warn('[beats] render pool failed to open; instruments stay on the audio thread', e);
      return null;
    });
    pools.set(ac, pool);
  }
  const p = await pool;
  return p ? p.open() : null;
}
