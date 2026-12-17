// ═══════════════════════════════════════════════════════════════════════════
// playbackEngine — Fabula's timeline PLAYBACK core.
//
// WHY THIS EXISTS. Playback used to be N independent <audio>/<video> elements,
// each free-running on its own clock, synced to a wall-clock transport only at
// cut boundaries. Every element was a race: a play() rejection after remount
// churn, a MediaElementSource on a suspended context, or a cold load at a cut
// meant silence or black — permanently, because nothing watched or retried.
//
// CURRENT MODEL:
//   1. ONE AudioContext is the master clock.
//   2. Bounded audio sources in a rolling look-ahead window are decoded into
//      cached AudioBuffers and scheduled using AudioBufferSourceNodes.
//      Fades and clip volume are gain ramps; each track has a full mixer strip
//      (EQ → comp → pan → fader → analyser → master) matching audioGraph's
//      element strips for meters/sends/limiter.
//   3. The transport playhead DERIVES from ctx.currentTime (see clock()).
//   4. <video> elements are slaved to that clock with playbackRate micro-nudges
//      and hard resync for large drift, clamped at source end (no wrap/loop).
//
// Anything the engine cannot decode (exotic codec, oversized file, no CORS)
// stays on progressive element audio. Pending decodes also retain that fallback
// until a source is scheduled. Unsupported browser codecs still need conversion.
// ═══════════════════════════════════════════════════════════════════════════

import {
  getAudioCtx, resumeAudioCtx, meterRegistry, EQ_BANDS,
  getMasterInput, getFxSends, needsCors, makeHeldMeter, getGroupInput, groupIndex, routeStrip, adoptStripDest,
} from './audioGraph';
import { resolveMediaSource } from './mediaSource';
import { putBytes } from './mediaStore';
import { FxChainHost } from './audioFx';
import {
  quantizeToSample,
  readAcousticAudioClock,
  secondsToFrame,
  type AvSyncSnapshot,
} from './hyperRender/avClock';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// ── pure schedule planning (unit-tested — tests/playbackPlan.test.ts) ────────

export interface PlanEntry {
  clipId: string;
  url: string;
  assetId?: string;  // resolved asset id — unlocks the IndexedDB-bytes decode rescue
  trackId: string;
  when: number;      // seconds from t0 until this clip starts (0 = already inside it)
  offset: number;    // seconds into the SOURCE to start from
  dur: number;       // seconds to play
  vol: number;       // clip gain (clip.audio.vol)
  fadeIn: number;    // remaining fade-in, in seconds from this entry's start (0 = none)
  fadeInFrom: number;// gain value at entry start when joining mid-fade (0..1)
  fadeOut: number;   // fade-out length at the clip's tail
  eq?: number[];
  comp?: any;
  clean?: any;
}

/** Everything audible from t0 onward. Pure — shared by the engine and its tests. */
export function planPlayback(clips: any[], mediaPool: any[], t0: number): PlanEntry[] {
  const out: PlanEntry[] = [];
  for (const c of clips || []) {
    if (!c?.assetId || c.disabled) continue;
    const isA = /^a\d+$/.test(c.trackId || '');
    const isV = /^v\d+$/.test(c.trackId || '');
    if (!isA && !isV) continue;
    let asset = (mediaPool || []).find((a) => a.id === c.assetId);
    let extra = 0;
    if (asset?.type === 'multicam') {
      const ang = asset.angles?.[c.angle || 0];
      extra = ang?.offset || 0;
      asset = ang ? (mediaPool || []).find((a) => a.id === ang.assetId) : null;
    }
    if (!asset?.url) continue;
    if (isA && asset.type !== 'audio' && asset.type !== 'video') continue;
    // v-track video with a LINKED audio clip (c.av) plays its sound via that a-clip.
    if (isV && (asset.type !== 'video' || c.av)) continue;
    const end = c.start + c.duration;
    if (end <= t0 + 0.005) continue;                    // already behind the playhead
    const skip = Math.max(0, t0 - c.start);             // joining mid-clip
    const fadeIn = c.fx?.fadeIn || 0;
    out.push({
      clipId: c.id, url: asset.url, assetId: asset.id, trackId: c.trackId,
      when: Math.max(0, c.start - t0),
      offset: (c.srcIn || 0) + extra + skip,
      dur: Math.max(0.01, c.duration - skip),
      vol: c.audio?.vol == null ? 1 : c.audio.vol,
      fadeIn: Math.max(0, fadeIn - skip),
      fadeInFrom: fadeIn > 0 ? clamp(skip / fadeIn, 0, 1) : 1,
      fadeOut: c.fx?.fadeOut || 0,
      eq: c.audio?.eq, comp: c.audio?.comp, clean: c.audio?.clean,
    });
  }
  return out.sort((a, b) => a.when - b.when);
}

/** Solo derives to mute: if ANY track is soloed, non-soloed tracks mute (pure, tested). */
export function effectiveTrack(trackId: string, settings: Record<string, any>): any {
  const ts = settings?.[trackId] || {};
  const anySolo = Object.values(settings || {}).some((t: any) => t && t.solo);
  return anySolo && !ts.solo ? { ...ts, mute: true } : ts;
}

// ── decoded-buffer cache ─────────────────────────────────────────────────────

const MAX_CACHE_BYTES = 512 * 1024 * 1024;   // 512MB: keep timeline audio and local camera audio warm in memory
const MAX_FETCH_BYTES = 128 * 1024 * 1024;    // 128MB: bigger sources use progressive element audio (a 256MB decodeAudioData stalls the main thread)

interface CacheEntry { buf: AudioBuffer; bytes: number; at: number; }
const bufCache = new Map<string, CacheEntry>();
const decoding = new Map<string, Promise<AudioBuffer | null>>();
const unplayable = new Set<string>();
const unplayableWhy = new Map<string, string>();
const ownedClips = new Set<string>();
let decodeWorkers = 0;
const decodeWaiters: Array<() => void> = [];
async function acquireDecode() {
  if (decodeWorkers >= 2) await new Promise<void>((resolve) => decodeWaiters.push(resolve));
  else decodeWorkers++;
}
function releaseDecode() {
  const next = decodeWaiters.shift();
  if (next) next(); else decodeWorkers--;
}

// ── ENGINE WATCHDOG ──────────────────────────────────────────────────────────
// On some machines (Windows + Bluetooth/USB audio, device switches, exclusive-
// mode apps) the AudioContext's clock STALLS mid-session — sometimes while still
// reporting state 'running'. A frozen clock is catastrophic: scheduled audio goes
// silent AND the video sync yanks every clip backwards in a few-frame loop (the
// element runs ahead of a frozen `expected`). The watchdog measures real clock
// progress against wall time; on a stall it tries resume(), and if the context
// stays dead it demotes the engine for this session: wall-clock
// transport + direct (un-routed) element audio — degraded but always audible.
let engineDead = false;
const watchdog = { lastWall: 0, lastCtx: 0, stallMs: 0 };
export function engineIsDead(): boolean { return engineDead; }
function declareEngineDead(reason: string) {
  if (engineDead) return;
  engineDead = true;
  console.warn('[playbackEngine] AudioContext unusable (' + reason + ') — demoting to direct element playback.');
  stopPlayback();
  notify(); // re-render: elements mount everywhere, video elements unmute
}

const listeners = new Set<() => void>();
/** Subscribe to engine-state changes (decode failures → element fallbacks re-render). */
export function subscribePlayback(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
const notify = () => { for (const cb of [...listeners]) { try { cb(); } catch { /* */ } } };

const timelineUrls = new Set<string>();
export function pinTimelineAudio(urls: string[]) {
  timelineUrls.clear();
  urls.forEach((u) => { if (u) timelineUrls.add(u); });
}

function cacheBytes(): number { let n = 0; for (const e of bufCache.values()) n += e.bytes; return n; }
function evictLRU(needed: number) {
  while (cacheBytes() + needed > MAX_CACHE_BYTES && bufCache.size) {
    let oldest: string | null = null; let at = Infinity;
    for (const [k, e] of bufCache) {
      // Never evict buffers currently being played by active audio sources or pinned on timeline
      const isPlaying = state.sources.some((s) => s.node?.buffer === e.buf);
      if (isPlaying || timelineUrls.has(k)) continue;
      if (e.at < at) { at = e.at; oldest = k; }
    }
    if (!oldest) break;
    bufCache.delete(oldest);
  }
}

async function readStream(res: Response): Promise<ArrayBuffer> {
  if (!res.ok) throw new Error('http ' + res.status);
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_FETCH_BYTES) throw new Error('Streaming audio: source exceeds in-memory budget');
  const reader = res.body?.getReader();
  if (!reader) throw new Error('no response body');
  const chunks: Uint8Array[] = []; let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_FETCH_BYTES) { await reader.cancel(); throw new Error('Streaming audio: source exceeds in-memory budget'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes.buffer;
}

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  // A hung fetch (cold cloud URL) must not leave a clip silently "pending" forever —
  // time out and hand the clip to the element fallback, which streams progressively.
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 20000);
  try {
    try {
      const res = await fetch(url, { ...(needsCors(url) ? { mode: 'cors' as RequestMode } : {}), signal: ac.signal });
      return await readStream(res);
    } catch (err) {
      // A cross-origin source whose bucket sends no CORS headers can't be read
      // directly (and would taint an <audio> element to silence too). Retry once
      // through our own same-origin proxy so it still decodes to a BUFFER and plays
      // THROUGH the mixer — metered/faded/muteable — instead of dropping out of the
      // mix. The proxy is same-origin, so this branch can never recurse on itself.
      if (!needsCors(url) || ac.signal.aborted) throw err;
      const res = await fetch(`/api/proxy?url=${encodeURIComponent(url)}`, { signal: ac.signal });
      return await readStream(res);
    }
  } finally { clearTimeout(timer); }
}

async function decodeUrl(url: string, assetId?: string, asset?: any): Promise<AudioBuffer | null> {
  const hit = bufCache.get(url);
  if (hit) { hit.at = Date.now(); return hit.buf; }
  if (unplayable.has(url)) return null;
  const pending = decoding.get(url);
  if (pending) return pending;
  const p = (async () => {
    await acquireDecode();
    try {
    const ctx = getAudioCtx();
    if (!ctx) return null;
    let firstErr: any = null;
    let source: Awaited<ReturnType<typeof resolveMediaSource>> | null = null;
    try {
      source = await resolveMediaSource(asset || {id:assetId,url});
      if (source.blob && source.blob.size > MAX_FETCH_BYTES) throw new Error('Streaming audio: source exceeds in-memory budget');
      const bytes = source.blob ? await source.blob.arrayBuffer() : await fetchBytes(source.url);
      // Local-first: the first time a cloud asset is streamed, persist its bytes on
      // device (studio:blob:<id>) so every later play/seek resolves LOCAL (instant,
      // no re-stream) — the fix for WAV stutter on a lossy network. Blob copies the
      // data synchronously, so it survives decodeAudioData detaching the ArrayBuffer.
      if (!source.blob && assetId && bytes.byteLength <= MAX_FETCH_BYTES) {
        try { void putBytes('studio:blob:' + assetId, new Blob([bytes])).catch(() => {}); } catch { /* storage full */ }
      }
      const buf = await ctx.decodeAudioData(bytes);
      const pcm = buf.length * buf.numberOfChannels * 4;
      if (pcm > MAX_CACHE_BYTES) throw new Error('Streaming audio: decoded size exceeds in-memory budget');
      evictLRU(pcm);
      bufCache.set(url, {buf,bytes:pcm,at:Date.now()});
      return buf;
    } catch (error) { firstErr = error; }
    finally { source?.release(); }
    const why = (firstErr && (firstErr.message || String(firstErr))) || 'unknown';
    console.warn('[playbackEngine] cannot decode — element fallback for', url, '·', why);
    unplayable.add(url);
    unplayableWhy.set(url, why);
    notify();                                   // let React mount the element fallback
    return null;
    } finally { releaseDecode(); }
  })().finally(() => { decoding.delete(url); });
  decoding.set(url, p);
  return p;
}

/** A fallback stands down only after this clip has actually been scheduled. */
export function enginePlayable(url: string | null | undefined, clipId?: string): boolean {
  if (!url || engineDead) return false;
  return state.running && (clipId ? ownedClips.has(clipId) : bufCache.has(url));
}

/** Warm the sources Play will need first — the ones under / just after the playhead — so
 *  pressing Space schedules decoded buffers immediately instead of waiting on a decode.
 *  Bounded (decode workers are capped at 2) and best-effort. */
export function warmAudio(clips: any[], mediaPool: any[], t0 = 0, max = 3) {
  try {
    const seen = new Set<string>();
    for (const e of planPlayback(clips, mediaPool, Math.max(0, t0))) {
      if (e.when > 30) break;                 // only what plays in the next ~30 s
      if (seen.has(e.url)) continue;
      seen.add(e.url);
      void decodeUrl(e.url, e.assetId, mediaPool.find(a => a.id === e.assetId));
      if (seen.size >= max) break;
    }
  } catch { /* warm is best-effort */ }
}

// ── track strips (mixer parity with audioGraph's element strips) ─────────────

interface TrackBus {
  input: GainNode; eq: BiquadFilterNode[]; comp: DynamicsCompressorNode; mk: GainNode;
  insertHost: FxChainHost;  // Melos-shared FX insert chain (empty = passthrough)
  pan: StereoPannerNode | null; gain: GainNode; analyser: AnalyserNode;
  sendR: GainNode; sendD: GainNode; meterBuf: Float32Array;
  dest: AudioNode;          // current output (master sum point, or a group bus)
}
const trackBuses = new Map<string, TrackBus>();

function applyBand(eq: BiquadFilterNode[], vals?: number[]) {
  eq.forEach((f, i) => { f.gain.value = clamp((vals && vals[i]) || 0, -24, 24); });
}
function applyComp(c: DynamicsCompressorNode, mk: GainNode, s?: any) {
  const on = !!s?.on;
  c.threshold.value = on ? clamp(s.threshold ?? -24, -100, 0) : 0;
  c.ratio.value = on ? clamp(s.ratio ?? 3, 1, 20) : 1;
  c.attack.value = clamp(s?.attack ?? 0.003, 0, 1);
  c.release.value = clamp(s?.release ?? 0.25, 0, 1);
  c.knee.value = on ? clamp(s?.knee ?? 30, 0, 40) : 0;
  mk.gain.value = on ? Math.pow(10, (s?.makeup || 0) / 20) : 1;
}

function getTrackBus(trackId: string): TrackBus | null {
  const hit = trackBuses.get(trackId);
  if (hit) return hit;
  const ctx = getAudioCtx();
  const master = getMasterInput();
  if (!ctx || !master) return null;
  const input = ctx.createGain();
  const eq = EQ_BANDS.map((b) => { const f = ctx.createBiquadFilter(); f.type = b.type; f.frequency.value = b.f; f.Q.value = b.q || 1; return f; });
  const comp = ctx.createDynamicsCompressor(); const mk = ctx.createGain();
  const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  const gain = ctx.createGain();
  const analyser = ctx.createAnalyser(); analyser.fftSize = 256; analyser.smoothingTimeConstant = 0.2;
  // Per-track FX insert chain (Melos's shared devices). Sits post-EQ/comp, pre-fader.
  // Empty by default → internal passthrough, so this is a no-op until inserts are set.
  const insertHost = new FxChainHost(ctx);
  const head: AudioNode[] = [input, ...eq, comp, mk, insertHost.input];
  const tail: AudioNode[] = [insertHost.output, ...(pan ? [pan] : []), gain, analyser, master];
  for (let i = 0; i < head.length - 1; i++) head[i].connect(head[i + 1]);
  for (let i = 0; i < tail.length - 1; i++) tail[i].connect(tail[i + 1]);
  const fx = getFxSends();
  const sendR = ctx.createGain(); sendR.gain.value = 0;
  const sendD = ctx.createGain(); sendD.gain.value = 0;
  if (fx) { gain.connect(sendR); sendR.connect(fx.reverbSend); gain.connect(sendD); sendD.connect(fx.delaySend); }
  const bus: TrackBus = { input, eq, comp, mk, insertHost, pan, gain, analyser, sendR, sendD, meterBuf: new Float32Array(analyser.fftSize), dest: master };
  trackBuses.set(trackId, bus);
  adoptStripDest(bus, analyser, pan, master, () => getMasterInput());
  // this bus owns the track's meter from now on (created lazily — register here, not at start)
  meterRegistry.set(trackId, makeHeldMeter(() => {
    try { bus.analyser.getFloatTimeDomainData(bus.meterBuf); let p = 0; for (let i = 0; i < bus.meterBuf.length; i++) { const a = Math.abs(bus.meterBuf[i]); if (a > p) p = a; } return p; } catch { return 0; }
  }));
  return bus;
}

function applyTrack(bus: TrackBus, ts: any) {
  applyBand(bus.eq, ts?.eq);
  applyComp(bus.comp, bus.mk, ts?.comp);
  bus.insertHost.setChain(Array.isArray(ts?.inserts) ? ts.inserts : []);
  // Route to a group submix bus (A–D), the 3D field (immersive on) or the master; pan with it.
  const gi = groupIndex(ts?.group);
  routeStrip(bus, bus.analyser, bus.pan, ts, () => (gi >= 0 ? getGroupInput(gi) : null) || getMasterInput());
  const muted = !!ts?.mute;
  bus.gain.gain.value = muted ? 0 : Math.max(0, ts?.vol == null ? 1 : ts.vol);
  bus.sendR.gain.value = muted ? 0 : clamp(ts?.sendReverb || 0, 0, 1);
  bus.sendD.gain.value = muted ? 0 : clamp(ts?.sendDelay || 0, 0, 1);
}

// ── the transport engine ─────────────────────────────────────────────────────

interface LiveSource { node: AudioBufferSourceNode; gain: GainNode; nodes: AudioNode[]; }
let scheduleTimer: ReturnType<typeof setInterval> | null = null;

const state = {
  running: false,
  session: 0,          // bumps on every start/stop — async decodes check they still apply
  t0: 0,               // timeline seconds at ctxStart
  ctxStart: 0,         // ctx.currentTime anchor
  sources: [] as LiveSource[],
  trackSettings: {} as Record<string, any>,
  lastStartTry: 0,
  planned: 0, scheduled: 0, pending: 0,   // last-start diagnostics
};

/** Diagnostics for the current/last playback session — what got scheduled vs stuck. */
export function engineStats() {
  const soloed = Object.entries(state.trackSettings || {}).filter(([, t]: any) => t && t.solo).map(([k]) => k);
  const timelineTime = state.running ? engineClock() : state.t0;
  return {
    running: state.running, dead: engineDead, timelineTime, planned: state.planned, scheduled: state.scheduled,
    pending: state.pending, unplayable: [...unplayable], soloed,
    reasons: [...unplayableWhy.entries()].map(([u, why]) => `${why} ← ${u.slice(0, 120)}`),
    decodedCacheBytes: cacheBytes(), activeAudioSources: state.sources.length,
    decodingSources: decoding.size,
    video: [...liveVideos].map(([clipId, v]) => {
      const el = v.el;
      const quality = el.getVideoPlaybackQuality?.();
      return { clipId, source: el.currentSrc?.startsWith('blob:') ? 'local' : 'remote',
        readyState: el.readyState, networkState: el.networkState, seeking: el.seeking,
        paused: el.paused, sourceTime: el.currentTime, sourceDuration: el.duration,
        driftSeconds: el.currentTime - Math.max(0, timelineTime - v.clipStart + v.offset),
        droppedFrames: quality?.droppedVideoFrames, totalFrames: quality?.totalVideoFrames,
        buffered: Array.from({length: el.buffered.length}, (_, i) => [el.buffered.start(i), el.buffered.end(i)]),
        error: el.error?.code ?? null };
    }),
  };
}

export function engineRunning(): boolean { return state.running; }

/** The master playback clock: timeline seconds, derived from the audio hardware clock.
 *  If the context clock stalls (see watchdog), the clock GLIDES on wall time instead of
 *  freezing — the transport and video sync never see the stall (audio may rejoin late;
 *  a sustained stall demotes the engine entirely). Monotone by construction. */
const clockGlide = { wall: 0, val: 0, raw: -1, changed: 0 };
const presGlide = { val: 0, latencySec: 0, hwCorrelated: false };
let avLatencyTrimSec = 0;

/** Optional manual A/V sync offset (milliseconds, clamped ±250ms) for Bluetooth / HDMI monitors. */
export function setAvLatencyTrimMs(ms: number): void {
  avLatencyTrimSec = Number.isFinite(ms) ? clamp(ms / 1000, -0.25, 0.25) : 0;
}
export function getAvLatencyTrimMs(): number { return Math.round(avLatencyTrimSec * 1000); }

export function engineClock(): number {
  const ctx = getAudioCtx();
  if (!ctx || !state.running) return state.t0;
  const raw = state.t0 + Math.max(0, ctx.currentTime - state.ctxStart);
  const now = performance.now();
  if (raw !== clockGlide.raw) { clockGlide.raw = raw; clockGlide.changed = now; }
  // Audio clocks advance in render quanta. Repeated reads within a quantum (or
  // scheduling headroom) are not a stalled device and must not select wall time.
  if (clockGlide.wall > 0 && now - clockGlide.changed > 250) {
    clockGlide.val += Math.min(0.25, (now - clockGlide.wall) / 1000);
    clockGlide.wall = now;
    return clockGlide.val;
  }
  clockGlide.wall = now; clockGlide.val = Math.max(clockGlide.val, raw);
  return clockGlide.val;
}

/** Acoustic-latency-compensated presentation clock (seconds on timeline).
 *  Subtracts DAC/WASAPI/CoreAudio output latency so displayed video frames lock
 *  to the sound wave leaving the speakers within sub-frame accuracy. Monotone. */
export function enginePresentationClock(): number {
  const ctx = getAudioCtx();
  if (!ctx || !state.running) return state.t0;
  const sched = engineClock();
  const reading = readAcousticAudioClock(ctx);
  presGlide.latencySec = reading.outputLatencySec;
  presGlide.hwCorrelated = reading.hardwareCorrelated;
  const acoustic = Math.max(state.t0, sched - reading.outputLatencySec + avLatencyTrimSec);
  presGlide.val = Math.max(presGlide.val, acoustic);
  return presGlide.val;
}

/** Exact rational video frame index locked to the acoustic presentation clock. */
export function engineFrameIndex(fps: number): number {
  return secondsToFrame(enginePresentationClock(), fps);
}

/** Exact integer audio sample position at the acoustic presentation plane. */
export function engineSamplePosition(): { sample: number; sampleRate: number } {
  const sr = getAudioCtx()?.sampleRate || 48000;
  const t = enginePresentationClock();
  return { sample: Math.max(0, Math.round(t * sr)), sampleRate: sr };
}

/** Full A/V sync diagnostics snapshot for monitor overlays and telemetry. */
export function engineAvSyncSnapshot(fps = 30): AvSyncSnapshot {
  const scheduleTimeSec = engineClock();
  const presentationTimeSec = enginePresentationClock();
  const sr = getAudioCtx()?.sampleRate || 48000;
  return {
    scheduleTimeSec,
    presentationTimeSec,
    frameIndex: secondsToFrame(presentationTimeSec, fps),
    sampleIndex: Math.max(0, Math.round(presentationTimeSec * sr)),
    compensatedLatencyMs: Math.round(presGlide.latencySec * 10000) / 10,
    hardwareCorrelated: presGlide.hwCorrelated,
  };
}

function scheduleEntry(e: PlanEntry, buf: AudioBuffer, lateBy = 0) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const bus = getTrackBus(e.trackId);
  if (!bus) return;
  applyTrack(bus, effectiveTrack(e.trackId, state.trackSettings));
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const cg = ctx.createGain();
  const nodes: AudioNode[] = [src, cg];
  // clip stage: gain (vol + fades) → clip EQ → clip comp → track bus
  let head: AudioNode = cg;
  if (e.clean) {
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = clamp(e.clean.hpf || 10, 10, 2000); hp.Q.value = 0.707;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = clamp(e.clean.lpf || 22000, 1000, 22000); lp.Q.value = 0.707;
    const hum = ctx.createBiquadFilter(); hum.type = 'notch'; hum.frequency.value = e.clean.hum || 0; hum.Q.value = 8;
    const trim = ctx.createGain(); trim.gain.value = Math.pow(10, clamp(e.clean.trim || 0, -24, 24) / 20);
    for (const n of [hp, hum, lp, trim]) { head.connect(n); head = n; nodes.push(n); }
  }
  if (e.eq && e.eq.some((v) => v)) {
    const eq = EQ_BANDS.map((b) => { const f = ctx.createBiquadFilter(); f.type = b.type; f.frequency.value = b.f; f.Q.value = b.q || 1; return f; });
    applyBand(eq, e.eq);
    nodes.push(...eq);
    let prev: AudioNode = head;
    for (const f of eq) { prev.connect(f); prev = f; }
    head = prev;
  }
  if (e.comp?.on) {
    const c = ctx.createDynamicsCompressor(); const mk = ctx.createGain();
    applyComp(c, mk, e.comp);
    nodes.push(c, mk);
    head.connect(c); c.connect(mk); head = mk;
  }
  src.connect(cg); head.connect(bus.input);
  // fades as sample-accurate ramps (matches the export's mixAudio envelope)
  const sr = ctx.sampleRate || 48000;
  const at = quantizeToSample(state.ctxStart + e.when + lateBy, sr); // sample-locked anchor
  const vol = Math.max(0, e.vol);
  const g = cg.gain;
  if (e.fadeIn > 0 || e.fadeInFrom < 1) {
    g.setValueAtTime(vol * e.fadeInFrom, at);
    if (e.fadeIn > 0) g.linearRampToValueAtTime(vol, quantizeToSample(at + e.fadeIn, sr));
  } else g.setValueAtTime(vol, at);
  if (e.fadeOut > 0 && e.dur > e.fadeOut) {
    g.setValueAtTime(vol, quantizeToSample(at + e.dur - e.fadeOut, sr));
    g.linearRampToValueAtTime(0, quantizeToSample(at + e.dur, sr));
  }
  const offset = quantizeToSample(Math.max(0, e.offset), sr);
  const dur = Math.min(e.dur, buf.duration - offset);
  if (dur <= 0) { nodes.forEach((n) => n.disconnect()); return; }
  try {
    src.start(Math.max(at, ctx.currentTime), offset, dur);
    const live = { node: src, gain: cg, nodes };
    state.sources.push(live);
    ownedClips.add(e.clipId);
    src.onended = () => {
      nodes.forEach((n) => { try { n.disconnect(); } catch { /* */ } });
      state.sources = state.sources.filter((s) => s !== live);
      // Keep ownership until transport stop: don't replay an exhausted source's tail.
    };
  } catch { nodes.forEach((n) => n.disconnect()); }
}

/** Start scheduled playback of the whole timeline from t0 (idempotent while running). */
let stateHookInstalled = false;
export function startPlayback(opts: { clips: any[]; mediaPool: any[]; trackSettings?: Record<string, any>; t0: number }): boolean {
  if (engineDead) {
    const testCtx = getAudioCtx();
    if (testCtx && testCtx.state === 'running') {
      engineDead = false;
    } else {
      return false;
    }
  }
  const now = Date.now();
  if (state.running) return true;
  if (now - state.lastStartTry < 16) return false;    // frame-level dedup guard
  state.lastStartTry = now;
  const ctx = getAudioCtx();
  if (!ctx) return false;
  if (!stateHookInstalled) {
    stateHookInstalled = true;
    try { ctx.addEventListener('statechange', () => { if (ctx.state === 'suspended' && state.running) ctx.resume().catch(() => {}); }); } catch { /* */ }
  }
  resumeAudioCtx();
  if (ctx.state !== 'running') {
    void ctx.resume().catch(() => {});
    return false;           // no gesture yet — tick will retry next frame
  }
  watchdog.lastWall = 0; watchdog.stallMs = 0;
  clockGlide.wall = 0; clockGlide.val = 0; clockGlide.raw = -1; clockGlide.changed = performance.now();
  presGlide.val = Math.max(0, opts.t0); presGlide.latencySec = 0; presGlide.hwCorrelated = false;
  const session = ++state.session;
  state.running = true;
  state.t0 = Math.max(0, opts.t0);
  state.ctxStart = quantizeToSample(ctx.currentTime + 0.03, ctx.sampleRate || 48000); // sample-locked anchor
  state.trackSettings = opts.trackSettings || {};
  state.sources = [];
  lastSync = 0;                                        // force immediate video sync on frame 0
  for (const [, v] of liveVideos) {
    if (v.el && v.el.paused && v.el.readyState >= 2) {
      v.el.play().catch(() => {});
    }
  }
  const plan = planPlayback(opts.clips, opts.mediaPool, state.t0);
  pinTimelineAudio(plan.map((e) => e.url));
  state.planned = plan.length; state.scheduled = 0; state.pending = 0;
  const requested = new Set<string>();
  const pump = () => {
    if (!state.running || state.session !== session) return;
    const elapsed = Math.max(0, engineClock() - state.t0);
    let didSchedule = false;
    for (const e of plan) {
      if (requested.has(e.clipId) || e.when > elapsed + 12) continue;
      requested.add(e.clipId);
      if (e.when + e.dur <= elapsed) continue;
      const cached = bufCache.get(e.url);
      if (cached) {
        cached.at = Date.now();
        if (e.when >= elapsed) {
          scheduleEntry(e, cached.buf);
          state.scheduled++;
        } else {
          const missed = Math.max(0, elapsed - e.when);
          if (missed < e.dur - 0.05) {
            scheduleEntry({
              ...e,
              when: elapsed,
              offset: e.offset + missed,
              dur: e.dur - missed,
              fadeIn: Math.max(0, e.fadeIn - missed),
              fadeInFrom: e.fadeIn > 0 ? e.fadeInFrom + (1 - e.fadeInFrom) * clamp(missed / e.fadeIn, 0, 1) : 1,
            }, cached.buf);
            state.scheduled++;
          }
        }
        didSchedule = true;
        continue;
      }
      state.pending++;
      // late-join: decode now, then splice in at the correct source offset for the CURRENT clock
      void decodeUrl(e.url, e.assetId, opts.mediaPool.find(a => a.id === e.assetId)).then((buf) => {
        if (state.session === session) state.pending = Math.max(0, state.pending - 1);
        if (!buf || !state.running || state.session !== session) return;
        if (state.session === session) state.scheduled++;
        const nowTl = engineClock();
        const startTl = state.t0 + e.when;
        if (nowTl < startTl - 0.05) { scheduleEntry(e, buf); notify(); return; }         // still ahead — schedule as planned
        const missed = Math.max(0, nowTl - startTl);
        if (missed >= e.dur - 0.05) return;                                     // clip already over
        scheduleEntry({ ...e, when: Math.max(e.when, nowTl - state.t0), offset: e.offset + missed, dur: e.dur - missed, fadeIn: Math.max(0, e.fadeIn - missed), fadeInFrom: e.fadeIn > 0 ? e.fadeInFrom + (1 - e.fadeInFrom) * clamp(missed / e.fadeIn, 0, 1) : 1 }, buf);
        notify();
      });
    }
    if (didSchedule) notify();
  };
  pump();
  scheduleTimer = setInterval(pump, 1000);
  return true;
}

export function stopPlayback() {
  if (scheduleTimer) { clearInterval(scheduleTimer); scheduleTimer = null; }
  ownedClips.clear();
  lastSync = 0;
  if (!state.running) return;
  state.t0 = engineClock();                            // freeze the clock where we stopped
  state.running = false;
  state.session++;
  for (const s of state.sources) { try { s.node.stop(); } catch { /* */ } for (const n of s.nodes) { try { n.disconnect(); } catch { /* */ } } }
  state.sources = [];
  notify();
}

/** Live mixer changes while playing (fader/pan/mute/solo/eq/comp/sends). */
export function setEngineTracks(trackSettings: Record<string, any>) {
  state.trackSettings = trackSettings || {};
  for (const [tid, bus] of trackBuses) applyTrack(bus, effectiveTrack(tid, state.trackSettings));
}

// ── video slaving: drift-correct the live <video> elements to the clock ──────

interface LiveVideo { el: HTMLVideoElement; clipStart: number; offset: number; srcDur?: number; lastHard?: number; }
const liveVideos = new Map<string, LiveVideo>();
let lastSync = 0;

export function registerLiveVideo(clipId: string, v: LiveVideo) { liveVideos.set(clipId, v); }
export function unregisterLiveVideo(clipId: string) { liveVideos.delete(clipId); }

/** Called from the transport rAF. Cheap (throttled to ~6Hz). playbackRate nudges, not seeks,
 *  so corrections are invisible; hard resync only past 0.4s. Clamps at the source's end so a
 *  clip longer than its file FREEZES on the last frame instead of wrapping/looping. */
export function syncLiveVideos(clock: number, rate: number) {
  const now = performance.now();
  // Watchdog: is the audio clock actually advancing? (runs every call, pre-throttle)
  if (state.running && !engineDead) {
    const ctx = getAudioCtx();
    if (ctx) {
      if (watchdog.lastWall > 0) {
        const wallDt = now - watchdog.lastWall;
        const ctxDt = (ctx.currentTime - watchdog.lastCtx) * 1000;
        if (wallDt > 0 && wallDt < 500 && ctxDt < wallDt * 0.5) {
          watchdog.stallMs += wallDt;
          if (watchdog.stallMs > 700) resumeAudioCtx();
          if (watchdog.stallMs > 8000) declareEngineDead('clock stalled ' + Math.round(watchdog.stallMs) + 'ms; state=' + ctx.state);
        } else if (ctxDt >= wallDt * 0.5) watchdog.stallMs = 0;
      }
      watchdog.lastWall = now; watchdog.lastCtx = ctx.currentTime;
    }
  }
  if (now - lastSync < 48) return;
  lastSync = now;
  for (const [, v] of liveVideos) {
    const el = v.el;
    if (!el || el.readyState < 2 || el.seeking) continue;
    // The element's own duration is the ONLY truth. mediaPool durations are frequently
    // placeholders (imports default to 5s) — clamping on those pause/seek-looped real
    // clips at the fake end: the "few frames repeating like a jump cut" glitch.
    const srcDur = (Number.isFinite(el.duration) && el.duration > 0.2) ? el.duration : 0;
    let expected = Math.max(0, clock - v.clipStart + v.offset);
    if (srcDur > 0 && expected >= srcDur - 0.05) {     // past the source's end → freeze, never loop
      if (!el.paused) { try { el.pause(); } catch { /* */ } }
      if (Math.abs(el.currentTime - (srcDur - 0.05)) > 0.1) { try { el.currentTime = Math.max(0, srcDur - 0.05); } catch { /* */ } }
      continue;
    }
    if (rate <= 0) {                                    // reverse shuttle: step-seek backward
      try { el.pause(); if (Math.abs(el.currentTime - expected) > 0.05) el.currentTime = Math.max(0, expected); } catch { /* */ }
      continue;
    }
    if (el.paused) { el.play().catch(() => { /* retried next pass */ }); }
    const drift = el.currentTime - expected;            // + = video ahead of timeline
    try {
      const ad = Math.abs(drift);
      if (ad > 0.35 && now - (v.lastHard || 0) > 900) {
        // Real divergence (post-buffer stall, clip entry, tab throttle): one hard re-anchor, rate-limited
        // so a slow-to-seek source can never thrash the decoder with back-to-back seeks.
        v.lastHard = now;
        el.currentTime = expected + 0.02;
        el.playbackRate = rate;
      } else if (ad < 0.014) {
        if (el.playbackRate !== rate) el.playbackRate = rate;   // sub-frame sync — deadband, no jitter
      } else {
        // Proportional rate slaving: invisible, never flushes the decoder's GOP pipeline.
        const targetRate = clamp(rate * (1 - drift * 0.75), rate * 0.85, rate * 1.15);
        if (Math.abs(el.playbackRate - targetRate) > 0.005) el.playbackRate = targetRate;
      }
    } catch { /* rate/seek unsupported mid-load — next pass */ }
  }
}
