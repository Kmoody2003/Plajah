// Opus 8.4 — Distributed Home Audio Compute & Pre-Bounced Stream Relay (`distributedAudioRelay.ts`).
//
// Solves real-time orchestral playback on low-power Smart TVs, set-top boxes, and older tablets
// without compromising Rust/WASM ABI v23 audio quality:
//   1. **Plajah LAN Audio Offload (`lan-offload`)**: Discovers a viewer's PC, laptop, or phone
//      running Plajah Home / Opus Compute Host (`/api/opus/compute/status` + `/api/opus/compute/render-chunk`)
//      on the local network! The companion device runs the full Rust/WASM orchestral DSP at 10×
//      real-time and streams lossless 16-bit stereo PCM WAV chunks (~176 KB/s) straight back to
//      the TV for near-zero TV CPU playback!
//   2. **Pre-Bounced Audio Stream Cache (`bounced-stream`)**: Stores & streams pre-bounced stereo
//      WAV renders in IndexedDB (`plajah-opus-bounced-v1`) or CDN `/audio/opus/<id>.wav` so
//      standalone low-power TVs can play smoothly without real-time synthesis!
//   3. **Studio Master WAV Bounce (`encodeStereoPcm16Wav` / `decodeStereoPcm16Wav`)**: Pure TS
//      lossless 16-bit PCM WAV codec shared by LAN offload, IndexedDB cache, and 1-click `.wav` export.

import type { SerializedOpusScore } from './opusRendererCore';
import type { AcousticVenueId, OpusRigId, OpusScore, OpusTelemetry } from './types';

export type AudioComputeMode = 'auto' | 'local-wasm' | 'lan-offload' | 'bounced-stream';

export interface DeviceAudioCapability {
  cores: number;
  memoryGb: number;
  isSmartTv: boolean;
  recommendedMode: Exclude<AudioComputeMode, 'auto'>;
  reason: string;
}

export interface LanComputeHostInfo {
  available: boolean;
  hostUrl: string;
  hostName: string;
  cpuCores: number;
  abiVersion: number;
  engine: string;
}

/** Detect whether the current playback device (e.g. Smart TV / Android TV) should offload WASM DSP. */
export function assessLocalAudioCapability(opts?: {
  cores?: number;
  memoryGb?: number;
  userAgent?: string;
}): DeviceAudioCapability {
  const cores = opts?.cores ?? (typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency ?? 4) : 4);
  const memoryGb = opts?.memoryGb ?? (typeof navigator !== 'undefined'
    ? ((navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 4)
    : 4);
  const ua = opts?.userAgent ?? (typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '');
  const isSmartTv = /SmartTV|SMART-TV|Tizen|Web0S|WebOS|BRAVIA|Android TV|AFT[A-Z0-9]|AppleTV|Roku|CrKey|FireTV|GoogleTV|Viera|NetCast/i.test(ua);

  if (isSmartTv || cores <= 2 || memoryGb <= 2) {
    return {
      cores,
      memoryGb,
      isSmartTv,
      recommendedMode: 'lan-offload',
      reason: isSmartTv
        ? 'Smart TV detected — preferring Plajah Home PC/Phone LAN audio offload or pre-bounced stream'
        : `Low local headroom (${cores} cores / ${memoryGb} GB RAM) — preferring LAN offload or bounced cache`,
    };
  }
  return {
    cores,
    memoryGb,
    isSmartTv: false,
    recommendedMode: 'local-wasm',
    reason: `Strong local DSP headroom (${cores} cores / ${memoryGb} GB RAM) — real-time local WASM ready`,
  };
}

// ── Lossless 16-bit Stereo PCM WAV Codec (Zero Dependencies) ─────────────────

/** Encode stereo Float32 `[-1..+1]` audio into a standard 44-byte-header 16-bit PCM WAV buffer. */
export function encodeStereoPcm16Wav(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
): Uint8Array {
  const frames = Math.min(left.length, right.length);
  const dataBytes = frames * 4; // 2 channels × 2 bytes
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);

  const writeAscii = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) bytes[off + i] = s.charCodeAt(i);
  };
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 2, true); // stereo
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  let p = 44;
  for (let i = 0; i < frames; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    view.setInt16(p, l < 0 ? Math.round(l * 32768) : Math.round(l * 32767), true);
    view.setInt16(p + 2, r < 0 ? Math.round(r * 32768) : Math.round(r * 32767), true);
    p += 4;
  }
  return bytes;
}

/** Decode a standard 16-bit stereo PCM WAV buffer back into Float32 stereo channels. */
export function decodeStereoPcm16Wav(wavBytes: Uint8Array): {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
} {
  if (wavBytes.byteLength < 44) throw new Error('WAV buffer too small');
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  const sampleRate = view.getUint32(24, true);
  const channels = view.getUint16(22, true);
  // Locate 'data' chunk robustly
  let offset = 12;
  let dataOffset = 44;
  let dataSize = wavBytes.byteLength - 44;
  while (offset + 8 <= wavBytes.byteLength) {
    const id = String.fromCharCode(
      wavBytes[offset], wavBytes[offset + 1], wavBytes[offset + 2], wavBytes[offset + 3],
    );
    const sz = view.getUint32(offset + 4, true);
    if (id === 'data') {
      dataOffset = offset + 8;
      dataSize = Math.min(sz, wavBytes.byteLength - dataOffset);
      break;
    }
    offset += 8 + sz;
  }

  const frameBytes = Math.max(2, channels * 2);
  const frames = Math.floor(dataSize / frameBytes);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  let p = dataOffset;
  for (let i = 0; i < frames; i++) {
    const l = view.getInt16(p, true) / 32768;
    const r = channels >= 2 ? view.getInt16(p + 2, true) / 32768 : l;
    left[i] = l;
    right[i] = r;
    p += frameBytes;
  }
  return { left, right, sampleRate };
}

// ── IndexedDB Pre-Bounced Stream Cache (`plajah-opus-bounced-v1`) ────────────

const BOUNCE_DB = 'plajah-opus-bounced-v1';
const BOUNCE_STORE = 'bounces';

function openBounceDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(BOUNCE_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(BOUNCE_STORE)) {
          db.createObjectStore(BOUNCE_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getCachedBounceWav(cacheKey: string): Promise<Uint8Array | null> {
  const db = await openBounceDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(BOUNCE_STORE, 'readonly');
      const req = tx.objectStore(BOUNCE_STORE).get(cacheKey);
      req.onsuccess = () => {
        const val = req.result;
        resolve(val instanceof Uint8Array ? val : val instanceof ArrayBuffer ? new Uint8Array(val) : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function putCachedBounceWav(cacheKey: string, wav: Uint8Array): Promise<void> {
  const db = await openBounceDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(BOUNCE_STORE, 'readwrite');
      tx.objectStore(BOUNCE_STORE).put(wav, cacheKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

// ── Plajah LAN PC / Phone Audio Compute Host Discovery ───────────────────────

async function discoverCandidateHostUrls(): Promise<string[]> {
  const urls: string[] = [];
  try {
    const hub = await import('../home/plajahHubClient');
    const saved = hub.getSavedHubUrl();
    if (saved) urls.push(saved);
  } catch { /* standalone lab mode */ }
  if (typeof location !== 'undefined' && location.origin.startsWith('http')) {
    urls.push(location.origin);
  }
  return [...new Set(urls)];
}

/** Probe the viewer's local network / Plajah Home PC for an active Rust/WASM Opus Compute Host! */
export async function probeLanAudioComputeHost(): Promise<LanComputeHostInfo> {
  const candidates = await discoverCandidateHostUrls();
  for (const base of candidates) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2200);
      const res = await fetch(`${base}/api/opus/compute/status`, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) continue;
      const data = await res.json();
      if (data && data.ready) {
        return {
          available: true,
          hostUrl: base,
          hostName: String(data.hostName || 'Plajah Compute Host'),
          cpuCores: Number(data.cpuCores || 4),
          abiVersion: Number(data.abiVersion || 23),
          engine: String(data.engine || 'plajah_audio.wasm'),
        };
      }
    } catch {
      // Try next candidate cleanly
    }
  }
  return {
    available: false,
    hostUrl: '',
    hostName: '',
    cpuCores: 0,
    abiVersion: 0,
    engine: '',
  };
}

function serializeScoreForLan(score: OpusScore): SerializedOpusScore {
  return {
    id: score.id,
    seed: score.seed,
    venue: score.venue,
    durationSec: score.durationSec,
    movements: score.movements,
    events: score.events,
    groove: score.groove,
    hornFeel: score.hornFeel,
  };
}

interface LanChunkResult {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  startSec: number;
  durationSec: number;
  finished: boolean;
  rtf: number;
  dynamicEnergy: number;
  chairLevels: Partial<Record<OpusRigId, number>>;
  activeRigs: OpusRigId[];
}

/** Request a rendered 16-bit Stereo PCM WAV chunk from the viewer's PC/Phone LAN Compute Host! */
export async function fetchLanRenderedChunk(
  hostUrl: string,
  score: OpusScore,
  opts: {
    startSec: number;
    durationSec: number;
    sampleRate: number;
    venue: AcousticVenueId;
  },
): Promise<LanChunkResult> {
  const res = await fetch(`${hostUrl}/api/opus/compute/render-chunk`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      score: serializeScoreForLan(score),
      startSec: opts.startSec,
      durationSec: opts.durationSec,
      sampleRate: opts.sampleRate,
      venue: opts.venue,
    }),
  });
  if (!res.ok) {
    throw new Error(`LAN compute host returned HTTP ${res.status}`);
  }
  const metaHeader = res.headers.get('X-Opus-Telemetry');
  const meta = metaHeader ? JSON.parse(metaHeader) : {};
  const wav = new Uint8Array(await res.arrayBuffer());
  const decoded = decodeStereoPcm16Wav(wav);
  return {
    left: decoded.left,
    right: decoded.right,
    sampleRate: decoded.sampleRate,
    startSec: Number(meta.startSec ?? opts.startSec),
    durationSec: decoded.left.length / Math.max(1, decoded.sampleRate),
    finished: Boolean(meta.finished),
    rtf: Number(meta.rtf ?? 4.0),
    dynamicEnergy: Number(meta.dynamicEnergy ?? 0.3),
    chairLevels: meta.chairLevels ?? {},
    activeRigs: Array.isArray(meta.activeRigs) ? meta.activeRigs : [],
  };
}

/**
 * Distributed LAN & Pre-Bounced Stream Audio Player for Low-Power TVs / Companion Offload!
 * Presents the exact same playback interface as `OpusStreamEngine` while executing 0% WASM DSP
 * on the TV itself — pulling lossless stereo PCM chunks from the viewer's PC/Phone over LAN
 * (or from the IndexedDB pre-bounced WAV cache)!
 */
export class OpusDistributedAudioPlayer {
  readonly ctx: AudioContext;
  readonly master: GainNode;
  private hostUrl: string;
  private mode: 'lan-offload' | 'bounced-stream';
  private score: OpusScore | null = null;
  private venue: AcousticVenueId = 'orchestra-hall-detroit';
  private sampleRate = 44100;
  private running = false;
  private disposed = false;
  private finished = false;
  private inFlight = false;
  private nextStartTime = 0;
  private renderedUntilSec = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private lastVis: { chairLevels: Partial<Record<OpusRigId, number>>; dynamicEnergy: number; activeRigs: OpusRigId[] } = {
    chairLevels: {},
    dynamicEnergy: 0.2,
    activeRigs: [],
  };
  private chunksFetched = 0;
  private lastRtf = 4.0;
  private underruns = 0;

  onWorkEnded?: (score: OpusScore) => void;

  constructor(ctx: AudioContext, opts: { hostUrl: string; mode: 'lan-offload' | 'bounced-stream'; sampleRate?: number }) {
    this.ctx = ctx;
    this.hostUrl = opts.hostUrl;
    this.mode = opts.mode;
    this.sampleRate = opts.sampleRate ?? 44100;
    this.master = ctx.createGain();
    this.master.gain.value = 1.0;
    this.master.connect(ctx.destination);
  }

  get currentScore(): OpusScore | null {
    return this.score;
  }

  get liveVisualState() {
    return this.lastVis;
  }

  get telemetry(): OpusTelemetry {
    const ahead = this.nextStartTime > 0 ? Math.max(0, this.nextStartTime - this.ctx.currentTime) : 0;
    return {
      sampleRate: this.sampleRate,
      bufferAheadSec: ahead,
      lastRtf: this.lastRtf,
      chunksRendered: this.chunksFetched,
      activeRigs: this.lastVis.activeRigs,
      underrunCount: this.underruns,
      qualityTier: this.sampleRate >= 48000 ? 'concert-48k' : 'chamber-44k',
      venue: this.venue,
      dynamicEnergy: this.lastVis.dynamicEnergy,
    };
  }

  setVenue(venue: AcousticVenueId | null): void {
    if (venue) this.venue = venue;
  }

  async transitionToScore(
    score: OpusScore,
    opts: { offsetSec?: number; crossfadeSec?: number; venue?: AcousticVenueId } = {},
  ): Promise<void> {
    this.stop(0.25);
    this.score = score;
    this.venue = opts.venue ?? score.venue;
    this.renderedUntilSec = Math.max(0, opts.offsetSec ?? 0);
    this.finished = false;
    this.running = true;
    this.nextStartTime = 0;
    this.chunksFetched = 0;

    // In `bounced-stream` mode, try playing the full pre-bounced stereo WAV straight from IndexedDB first!
    if (this.mode === 'bounced-stream') {
      const cacheKey = `${score.id}:${this.venue}:${this.sampleRate}`;
      const cached = await getCachedBounceWav(cacheKey);
      if (cached) {
        const decoded = decodeStereoPcm16Wav(cached);
        this.schedulePcm(decoded.left, decoded.right, decoded.sampleRate, true);
        this.finished = true;
        return;
      }
    }

    // Stream opening 4.0 s stereo PCM chunk from the viewer's PC/Phone LAN Compute Host!
    await this.pullNextChunk(4.0);
    this.timer = setInterval(() => {
      if (!this.running || this.disposed || this.finished || this.inFlight) return;
      const ahead = this.nextStartTime > 0 ? this.nextStartTime - this.ctx.currentTime : 0;
      if (ahead < 18.0) {
        void this.pullNextChunk(6.0);
      }
    }, 800);
  }

  private async pullNextChunk(durSec: number): Promise<void> {
    if (!this.score || !this.hostUrl || this.inFlight || this.finished || this.disposed) return;
    this.inFlight = true;
    const scoreRef = this.score;
    try {
      const chunk = await fetchLanRenderedChunk(this.hostUrl, scoreRef, {
        startSec: this.renderedUntilSec,
        durationSec: durSec,
        sampleRate: this.sampleRate,
        venue: this.venue,
      });
      if (!this.running || this.disposed || this.score?.id !== scoreRef.id) return;
      this.chunksFetched++;
      this.lastRtf = chunk.rtf;
      this.renderedUntilSec += chunk.durationSec;
      this.lastVis = {
        chairLevels: chunk.chairLevels,
        dynamicEnergy: chunk.dynamicEnergy,
        activeRigs: chunk.activeRigs,
      };
      if (chunk.finished || this.renderedUntilSec >= scoreRef.durationSec + 2.5) {
        this.finished = true;
      }
      this.schedulePcm(chunk.left, chunk.right, chunk.sampleRate, this.finished);
    } finally {
      this.inFlight = false;
    }
  }

  private schedulePcm(left: Float32Array, right: Float32Array, sr: number, isFinal: boolean): void {
    if (this.disposed || left.length === 0) return;
    const buf = this.ctx.createBuffer(2, left.length, sr);
    buf.copyToChannel(left as Float32Array<ArrayBuffer>, 0);
    buf.copyToChannel(right as Float32Array<ArrayBuffer>, 1);

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.master);

    const now = this.ctx.currentTime;
    let startAt = this.nextStartTime;
    if (startAt <= 0) startAt = now + 0.05;
    else if (startAt < now + 0.015) {
      this.underruns++;
      startAt = now + 0.04;
    }
    src.start(startAt);
    this.nextStartTime = startAt + left.length / sr;

    this.activeSources.add(src);
    const endedScore = this.score;
    src.onended = () => {
      this.activeSources.delete(src);
      try { src.disconnect(); } catch { /* */ }
      if (isFinal && this.activeSources.size === 0 && !this.disposed && endedScore && this.score?.id === endedScore.id) {
        this.onWorkEnded?.(endedScore);
      }
    };
  }

  stop(fadeOutSec = 0.25): void {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    const sources = [...this.activeSources];
    this.activeSources.clear();
    if (fadeOutSec <= 0.02) {
      for (const s of sources) { try { s.stop(); s.disconnect(); } catch { /* */ } }
    } else {
      setTimeout(() => {
        for (const s of sources) { try { s.stop(); s.disconnect(); } catch { /* */ } }
      }, fadeOutSec * 1000);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stop(0);
    try { this.master.disconnect(); } catch { /* */ }
  }
}
