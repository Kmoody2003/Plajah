// Plajah AI audio — main-thread host.
//
//   source node ──► [pj-ai-tap worklet] ──MessagePort──► notes worker  (Basic Pitch)
//                                       ──MessagePort──► lyrics worker (Whisper)
//                                       ──MessagePort──► clean worker  (GTCRN) ──MessagePort──► [pj-ai-out worklet] ──► output node
//
// Audio never crosses the main thread: the tap worklet posts 10 ms mono blocks straight to each
// worker, and the clean worker posts cleaned audio straight back to the output worklet. The main
// thread only receives results (notes, words, meters). Works on any AudioContext + AudioNode, so
// Chora's recording input can hand its input node here unchanged.

import type { AiDevice, AiDeviceProbe } from './device';
import type { NoteEvent, PitchPoint, SungNote } from './noteTracker';
import { alignLyrics, type LyricWord, type NoteLyric } from './lyricAlign';
import type { CleanOptions } from './cleanCore';

export type AiRole = 'notes' | 'lyrics' | 'clean';

const WORKLETS = `
class PjAiTap extends AudioWorkletProcessor {
  constructor(o) {
    super();
    this.ports = [];
    this.block = (o.processorOptions && o.processorOptions.block) || 480;
    this.buf = new Float32Array(this.block);
    this.n = 0;
    this.pos = 0;   // absolute index of the next block's first sample: every worker's shared clock
    this.origin = false;
    this.port.onmessage = (e) => { if (e.data && e.data.type === 'ports') this.ports = e.data.ports; };
  }
  process(inputs) {
    const ch = inputs[0];
    if (!ch || !ch.length || !this.ports.length) return true;
    const len = ch[0].length, k = ch.length;
    // Capture sample 0 is the first frame of this render quantum: tell the host its context time.
    if (!this.origin) { this.origin = true; this.port.postMessage({ type: 'origin', ctxTime: currentTime }); }
    for (let i = 0; i < len; i++) {
      let s = 0; for (let c = 0; c < k; c++) s += ch[c][i];
      this.buf[this.n++] = s / k;
      if (this.n === this.block) {
        const at = Date.now(), n0 = this.pos;
        for (const p of this.ports) p.postMessage({ type: 'audio', data: this.buf.slice(), at, n0 });
        this.pos += this.block;
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('pj-ai-tap', PjAiTap);

class PjAiOut extends AudioWorkletProcessor {
  constructor(o) {
    super();
    const sr = sampleRate;
    this.ring = new Float32Array(sr * 2);
    this.r = 0; this.w = 0; this.fill = 0;
    this.prefill = (o.processorOptions && o.processorOptions.prefill) || Math.round(sr * 0.024);
    this.high = (o.processorOptions && o.processorOptions.high) || Math.round(sr * 0.06);
    this.playing = false; this.underruns = 0; this.lastReport = 0;
    this.port.onmessage = (e) => {
      if (e.data && e.data.type === 'outPort') e.data.port.onmessage = (ev) => this.push(ev.data.data);
    };
  }
  push(x) {
    const ring = this.ring, n = ring.length;
    for (let i = 0; i < x.length; i++) { ring[this.w] = x[i]; this.w = (this.w + 1) % n; }
    this.fill = Math.min(n, this.fill + x.length);
    if (this.fill > n * 0.5) { const drop = this.fill - this.prefill; this.r = (this.r + drop) % n; this.fill -= drop; } // runaway: snap back
  }
  process(_in, outputs) {
    const out = outputs[0][0], n = this.ring.length;
    if (!this.playing && this.fill >= this.prefill) this.playing = true;
    // After a stall the buffer holds the backlog; skip back down so monitoring latency can't creep.
    if (this.fill > this.high) { const drop = this.fill - this.prefill; this.r = (this.r + drop) % n; this.fill -= drop; this.skips = (this.skips || 0) + 1; }
    if (this.playing) {
      for (let i = 0; i < out.length; i++) {
        if (this.fill > 0) { out[i] = this.ring[this.r]; this.r = (this.r + 1) % n; this.fill--; }
        else { out[i] = 0; }
      }
      if (this.fill === 0) { this.playing = false; this.underruns++; }
    }
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out);
    if (currentTime - this.lastReport > 0.25) { this.lastReport = currentTime; this.port.postMessage({ type: 'meter', bufferedMs: (this.fill / sampleRate) * 1000, underruns: this.underruns }); }
    return true;
  }
}
registerProcessor('pj-ai-out', PjAiOut);
`;

const loadedCtx = new WeakSet<BaseAudioContext>();
async function ensureWorklets(ctx: BaseAudioContext): Promise<void> {
  if (loadedCtx.has(ctx)) return;
  const url = URL.createObjectURL(new Blob([WORKLETS], { type: 'application/javascript' }));
  try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
  loadedCtx.add(ctx);
}

export interface RoleStatus {
  role: AiRole;
  state: 'off' | 'loading' | 'ready' | 'error';
  device?: AiDevice;
  model?: string;
  loadMs?: number;
  warmMs?: number;
  tried?: { device: AiDevice; error: string }[];
  error?: string;
  progress?: number;
  busyPct?: number;       // % of one core this worker spent in inference over the last second
  avgMs?: number;         // mean inference time per run
  maxMs?: number;
  runs?: number;          // runs in the last second
  backlogMs?: number;     // how far behind live audio the worker is
}

export interface CleanMeter { reductionDb: number; latencyMs: number; fullband: boolean; bufferedMs: number; underruns: number }
export interface LyricLine { text: string; words: LyricWord[]; t0: number; t1: number; ms: number }

export interface AiAudioEvents {
  status: (s: Record<AiRole, RoleStatus>) => void;
  probe: (p: AiDeviceProbe) => void;
  note: (e: NoteEvent) => void;
  pitch: (p: PitchPoint[]) => void;
  partial: (text: string, ms: number) => void;
  line: (l: LyricLine) => void;
  lyrics: (aligned: NoteLyric[]) => void;
  clean: (m: CleanMeter) => void;
  /** Captured audio (cleaned when cleanup runs), `n0` = its first sample on the capture clock. */
  audio: (data: Float32Array, n0: number, cleaned: boolean) => void;
}

export interface AiAudioOptions {
  roles: Partial<Record<AiRole, boolean>>;
  device?: Partial<Record<AiRole, AiDevice | 'auto'>>;
  clean?: Partial<CleanOptions>;
  notes?: Record<string, unknown>;
  lyrics?: Record<string, unknown>;
  /** Notes + lyrics listen to the cleaned signal when cleanup is on (default true). */
  analyzeCleaned?: boolean;
  /** Also hand the captured audio to the page ('audio' events), e.g. to record a take. */
  tapAudio?: boolean;
}

export interface AiAudioSession {
  /** The cleaned signal (silent until the clean model is ready). Connect it to a recorder or monitor. */
  output: GainNode;
  /** Audio-context time of capture sample 0 (NaN until the first block): capture second s = originCtxTime + s. */
  originCtxTime: number;
  status: Record<AiRole, RoleStatus>;
  notes: SungNote[];
  words: LyricWord[];
  aligned: NoteLyric[];
  on<K extends keyof AiAudioEvents>(k: K, fn: AiAudioEvents[K]): () => void;
  setOptions(role: AiRole, o: Record<string, unknown>): void;
  /** Stop capture, wait for the workers to finish what they have, then shut them down. */
  stop(flushTimeoutMs?: number): Promise<void>;
}

export async function startAiAudio(ctx: AudioContext, source: AudioNode, opts: AiAudioOptions): Promise<AiAudioSession> {
  await ensureWorklets(ctx);
  const tap = new AudioWorkletNode(ctx, 'pj-ai-tap', { numberOfInputs: 1, numberOfOutputs: 0, processorOptions: { block: Math.round(ctx.sampleRate / 100) } });
  const outNode = new AudioWorkletNode(ctx, 'pj-ai-out', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { prefill: Math.round(ctx.sampleRate * 0.024), high: Math.round(ctx.sampleRate * 0.06) } });
  const output = ctx.createGain();
  outNode.connect(output);

  const subs: { [K in keyof AiAudioEvents]?: Set<AiAudioEvents[K]> } = {};
  const emit = <K extends keyof AiAudioEvents>(k: K, ...a: Parameters<AiAudioEvents[K]>) => { subs[k]?.forEach((f) => (f as any)(...a)); };
  const roles: AiRole[] = (['clean', 'notes', 'lyrics'] as AiRole[]).filter((r) => opts.roles[r]);
  const status = Object.fromEntries((['notes', 'lyrics', 'clean'] as AiRole[]).map((r) => [r, { role: r, state: roles.includes(r) ? 'loading' : 'off' } as RoleStatus])) as Record<AiRole, RoleStatus>;
  const setStatus = (r: AiRole, p: Partial<RoleStatus>) => { status[r] = { ...status[r], ...p }; emit('status', { ...status }); };

  const notes: SungNote[] = [];
  const words: LyricWord[] = [];
  let aligned: NoteLyric[] = [];
  const realign = () => { aligned = alignLyrics(notes, words); session.aligned = aligned; emit('lyrics', aligned); };

  let cleanMeter: CleanMeter = { reductionDb: 0, latencyMs: 0, fullband: true, bufferedMs: 0, underruns: 0 };
  outNode.port.onmessage = (e) => {
    if (e.data?.type === 'meter') { cleanMeter = { ...cleanMeter, bufferedMs: Math.round(e.data.bufferedMs * 10) / 10, underruns: e.data.underruns }; emit('clean', cleanMeter); }
  };

  const workers = new Map<AiRole, Worker>();
  const tapPorts: MessagePort[] = [];
  // With cleanup on, the tap feeds only the clean worker and it forwards cleaned audio to the
  // analysers: steady noise never reaches the pitch tracker or Whisper.
  const viaClean = roles.includes('clean') && opts.analyzeCleaned !== false;
  const forwardPorts: MessagePort[] = [];
  const audioPortFor = new Map<AiRole, MessagePort>();
  for (const role of roles) {
    const ch = new MessageChannel();
    audioPortFor.set(role, ch.port2);
    if (viaClean && role !== 'clean') forwardPorts.push(ch.port1); else tapPorts.push(ch.port1);
  }
  // The page's own copy of the audio: the cleaned stream when cleanup runs, else the raw tap.
  const cleanedTap = roles.includes('clean');
  if (opts.tapAudio) {
    const ch = new MessageChannel();
    (cleanedTap ? forwardPorts : tapPorts).push(ch.port1);
    ch.port2.onmessage = (e) => { const d = e.data; if (d?.type === 'audio') emit('audio', d.data, d.n0, cleanedTap); };
  }
  tap.port.onmessage = (e) => { if (e.data?.type === 'origin') session.originCtxTime = e.data.ctxTime; };
  for (const role of roles) {
    const w = new Worker(new URL('./aiAudio.worker.ts', import.meta.url), { type: 'module', name: `pj-ai-${role}` });
    workers.set(role, w);
    const audioPort = audioPortFor.get(role)!;
    const transfer: Transferable[] = [audioPort];
    const init: any = { type: 'init', role, sampleRate: ctx.sampleRate, device: opts.device?.[role] || 'auto', audioPort, options: opts[role] || {} };
    if (role === 'clean') {
      const oc = new MessageChannel();
      outNode.port.postMessage({ type: 'outPort', port: oc.port1 }, [oc.port1]);
      init.outPort = oc.port2; transfer.push(oc.port2);
      init.forwardPorts = forwardPorts; transfer.push(...forwardPorts);
    }
    w.onmessage = (e) => {
      const m = e.data || {};
      switch (m.type) {
        case 'ready': setStatus(role, { state: 'ready', device: m.device, model: m.model, loadMs: m.loadMs, warmMs: m.warmMs, tried: m.tried, progress: 1 }); emit('probe', m.probe); break;
        case 'error': setStatus(role, { state: 'error', error: m.message }); break;
        case 'progress': if (typeof m.progress === 'number') setStatus(role, { progress: m.progress / 100 }); break;
        case 'stats': setStatus(role, { busyPct: m.busyPct, avgMs: m.avgMs, maxMs: m.maxMs, runs: m.runs, backlogMs: m.backlogMs }); break;
        case 'notes':
          for (const ev of m.events as NoteEvent[]) {
            if (ev.type === 'off') { const i = notes.findIndex((n) => n.id === ev.note.id); if (i >= 0) notes[i] = ev.note; else notes.push(ev.note); }
            else if (!notes.some((n) => n.id === ev.note.id)) notes.push(ev.note);
            emit('note', ev);
          }
          if (m.pitch?.length) emit('pitch', m.pitch);
          if ((m.events as NoteEvent[]).some((e) => e.type === 'off') && words.length) realign();
          break;
        case 'lyrics':
          if (m.final) { words.push(...m.words); emit('line', { text: m.text, words: m.words, t0: m.t0, t1: m.t1, ms: m.ms }); realign(); }
          else emit('partial', m.text, m.ms);
          break;
        case 'clean': cleanMeter = { ...cleanMeter, reductionDb: m.reductionDb, latencyMs: m.latencyMs, fullband: m.fullband }; emit('clean', cleanMeter); break;
      }
    };
    w.onerror = (e) => setStatus(role, { state: 'error', error: e.message || 'worker crashed' });
    w.postMessage(init, transfer);
  }
  tap.port.postMessage({ type: 'ports', ports: tapPorts }, tapPorts);
  source.connect(tap);

  const session: AiAudioSession = {
    output, originCtxTime: NaN, status, notes, words, aligned,
    on(k, fn) { const s = (subs[k] ||= new Set() as any) as Set<any>; s.add(fn); return () => s.delete(fn); },
    setOptions(role, o) { workers.get(role)?.postMessage({ type: 'options', options: o }); },
    async stop(flushTimeoutMs = 20000) {
      try { source.disconnect(tap); } catch { /* */ }
      // Let the last note and phrase land: each worker answers 'flushed' once its queue is empty
      // (a CPU Whisper pass can take seconds). Give up after `flushTimeoutMs`.
      await Promise.all([...workers.entries()].map(([role, w]) => status[role].state !== 'ready' ? null : new Promise<void>((res) => {
        const t = setTimeout(res, flushTimeoutMs);
        w.addEventListener('message', (e) => { if (e.data?.type === 'flushed') { clearTimeout(t); res(); } });
        w.postMessage({ type: 'options', options: { flush: true } });
      })));
      for (const [, w] of workers) { w.postMessage({ type: 'stop' }); w.terminate(); }
      tap.port.onmessage = null;
      try { outNode.disconnect(); } catch { /* */ }
    },
  };
  return session;
}

// ── landing on a track ───────────────────────────────────────────────────────

export interface ClipNote { pitch: number; startBeat: number; lengthBeats: number; velocity: number; lyric?: string }

/** Sung notes (+ aligned lyrics) as a clip in beats at `bpm`, starting at `t0` seconds. */
export function sungNotesToClip(notes: SungNote[], aligned: NoteLyric[], bpm: number, t0 = 0): ClipNote[] {
  const lyric = new Map(aligned.map((a) => [a.noteId, a.text]));
  const spb = 60 / bpm;
  return notes
    .filter((n) => n.end > n.start)
    .map((n) => ({ pitch: n.midi, startBeat: (n.start - t0) / spb, lengthBeats: (n.end - n.start) / spb, velocity: n.velocity, lyric: lyric.get(n.id) }));
}

/** A type-0 Standard MIDI File with lyric meta events (FF 05) on each note. */
export function clipToMidi(clip: ClipNote[], bpm: number): Uint8Array {
  const PPQ = 480;
  const ev: { tick: number; order: number; bytes: number[] }[] = [];
  const text = (s: string) => Array.from(new TextEncoder().encode(s));
  for (const n of clip) {
    const on = Math.max(0, Math.round(n.startBeat * PPQ)), off = Math.max(on + 1, Math.round((n.startBeat + n.lengthBeats) * PPQ));
    if (n.lyric) { const t = text(n.lyric === '_' ? '' : n.lyric + ' '); if (t.length) ev.push({ tick: on, order: 1, bytes: [0xff, 0x05, ...vlq(t.length), ...t] }); }
    ev.push({ tick: on, order: 2, bytes: [0x90, n.pitch & 127, Math.max(1, n.velocity & 127)] });
    ev.push({ tick: off, order: 0, bytes: [0x80, n.pitch & 127, 0] });
  }
  ev.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const usPerBeat = Math.round(60_000_000 / bpm);
  const track: number[] = [0, 0xff, 0x51, 3, (usPerBeat >> 16) & 255, (usPerBeat >> 8) & 255, usPerBeat & 255];
  const name = text('Sung (Plajah AI audio)');
  track.push(0, 0xff, 0x03, ...vlq(name.length), ...name);
  let last = 0;
  for (const e of ev) { track.push(...vlq(e.tick - last), ...e.bytes); last = e.tick; }
  track.push(0, 0xff, 0x2f, 0);
  const u32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  return new Uint8Array([
    0x4d, 0x54, 0x68, 0x64, ...u32(6), 0, 0, 0, 1, (PPQ >> 8) & 255, PPQ & 255,
    0x4d, 0x54, 0x72, 0x6b, ...u32(track.length), ...track,
  ]);
}

function vlq(v: number): number[] {
  const out = [v & 0x7f];
  while ((v >>= 7) > 0) out.unshift((v & 0x7f) | 0x80);
  return out;
}
