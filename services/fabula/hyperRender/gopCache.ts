// ═══════════════════════════════════════════════════════════════════════════
// gopCache — Content-Addressed "Render-as-You-Edit" Speculative GOP Cache.
//
// Stores compiled encoded video chunks keyed by each GOP segment's exact
// content-addressed `recipeHash`. When the editor is idle, a low-priority
// background pre-renderer compiles clean GOPs into the cache (pausing the
// instant playback or scrubbing resumes). Clicking Export then only renders
// dirty/uncached GOPs and losslessly splices cached GOP bitstreams in ms.
// ═══════════════════════════════════════════════════════════════════════════

import { getBytes, putBytes } from '../mediaStore';
import type { GopSegment } from './gopPlanner';

export interface EncodedPacketRecord {
  /** Compressed Annex-B / AVCC / HVCC / OBU elementary packet bytes. */
  data: Uint8Array;
  /** 'key' or 'delta' frame packet. */
  type: 'key' | 'delta';
  /** Presentation timestamp relative to the START of this GOP (microseconds). */
  relTimestampUs: number;
  /** Packet duration (microseconds). */
  durationUs: number;
}

export interface CompiledGopArtifact {
  recipeHash: string;
  codec: string;
  width: number;
  height: number;
  frameCount: number;
  durationUs: number;
  /** Optional AVCDecoderConfigurationRecord / HEVCDecoderConfigurationRecord bytes. */
  description?: Uint8Array;
  packets: EncodedPacketRecord[];
  byteSize: number;
  createdAt: number;
}

export interface GopCacheStats {
  entries: number;
  totalBytes: number;
  maxBytes: number;
  hits: number;
  misses: number;
  evictions: number;
}

const CACHE_PREFIX = 'fabula:gopcache:v1:';

function computeArtifactBytes(packets: EncodedPacketRecord[], description?: Uint8Array): number {
  let bytes = description?.byteLength || 0;
  for (const p of packets) bytes += p.data.byteLength + 24;
  return bytes;
}

/** Compact binary serializer for persistent OPFS / IndexedDB storage of compiled GOPs. */
export function serializeGopArtifact(art: CompiledGopArtifact): Uint8Array {
  const enc = new TextEncoder();
  const hashBytes = enc.encode(art.recipeHash);
  const codecBytes = enc.encode(art.codec);
  const descLen = art.description?.byteLength || 0;

  let payloadSize = 4 + 2 + hashBytes.length + 2 + codecBytes.length + 4 * 5 + 4 + descLen + 4;
  for (const p of art.packets) payloadSize += 1 + 8 + 4 + 4 + p.data.byteLength;

  const out = new Uint8Array(payloadSize);
  const view = new DataView(out.buffer);
  let o = 0;
  // Magic 'FGOP'
  out[o++] = 0x46; out[o++] = 0x47; out[o++] = 0x4f; out[o++] = 0x50;
  view.setUint16(o, hashBytes.length, true); o += 2;
  out.set(hashBytes, o); o += hashBytes.length;
  view.setUint16(o, codecBytes.length, true); o += 2;
  out.set(codecBytes, o); o += codecBytes.length;
  view.setUint32(o, art.width, true); o += 4;
  view.setUint32(o, art.height, true); o += 4;
  view.setUint32(o, art.frameCount, true); o += 4;
  view.setUint32(o, Math.round(art.durationUs), true); o += 4;
  view.setUint32(o, Math.floor(art.createdAt / 1000), true); o += 4;
  view.setUint32(o, descLen, true); o += 4;
  if (art.description && descLen > 0) { out.set(art.description, o); o += descLen; }
  view.setUint32(o, art.packets.length, true); o += 4;
  for (const p of art.packets) {
    out[o++] = p.type === 'key' ? 1 : 0;
    view.setFloat64(o, p.relTimestampUs, true); o += 8;
    view.setUint32(o, Math.max(1, Math.round(p.durationUs)), true); o += 4;
    view.setUint32(o, p.data.byteLength, true); o += 4;
    out.set(p.data, o); o += p.data.byteLength;
  }
  return out;
}

export function deserializeGopArtifact(bytes: Uint8Array): CompiledGopArtifact | null {
  try {
    if (bytes.byteLength < 32) return null;
    if (bytes[0] !== 0x46 || bytes[1] !== 0x47 || bytes[2] !== 0x4f || bytes[3] !== 0x50) return null;
    const dec = new TextDecoder();
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let o = 4;
    const hashLen = view.getUint16(o, true); o += 2;
    const recipeHash = dec.decode(bytes.subarray(o, o + hashLen)); o += hashLen;
    const codecLen = view.getUint16(o, true); o += 2;
    const codec = dec.decode(bytes.subarray(o, o + codecLen)); o += codecLen;
    const width = view.getUint32(o, true); o += 4;
    const height = view.getUint32(o, true); o += 4;
    const frameCount = view.getUint32(o, true); o += 4;
    const durationUs = view.getUint32(o, true); o += 4;
    const createdAt = view.getUint32(o, true) * 1000; o += 4;
    const descLen = view.getUint32(o, true); o += 4;
    const description = descLen > 0 ? bytes.slice(o, o + descLen) : undefined; o += descLen;
    const pktCount = view.getUint32(o, true); o += 4;
    const packets: EncodedPacketRecord[] = [];
    for (let i = 0; i < pktCount; i++) {
      const type = bytes[o++] === 1 ? 'key' : 'delta';
      const relTimestampUs = view.getFloat64(o, true); o += 8;
      const durationUsPkt = view.getUint32(o, true); o += 4;
      const len = view.getUint32(o, true); o += 4;
      const data = bytes.slice(o, o + len); o += len;
      packets.push({ data, type, relTimestampUs, durationUs: durationUsPkt });
    }
    return {
      recipeHash,
      codec,
      width,
      height,
      frameCount,
      durationUs,
      description,
      packets,
      byteSize: computeArtifactBytes(packets, description),
      createdAt,
    };
  } catch {
    return null;
  }
}

export class GopRenderCache {
  private map = new Map<string, { artifact: CompiledGopArtifact; lastUsed: number }>();
  private totalBytes = 0;
  private tick = 0;
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  constructor(
    private readonly maxBytes = 256 * 1024 * 1024, // 256 MB hot RAM budget
    private readonly persistToDisk = false,
  ) {}

  has(recipeHash: string): boolean {
    return this.map.has(recipeHash);
  }

  getSync(recipeHash: string): CompiledGopArtifact | null {
    const entry = this.map.get(recipeHash);
    if (!entry) {
      this.misses++;
      return null;
    }
    entry.lastUsed = ++this.tick;
    this.hits++;
    return entry.artifact;
  }

  async get(recipeHash: string): Promise<CompiledGopArtifact | null> {
    const mem = this.map.get(recipeHash);
    if (mem) {
      mem.lastUsed = ++this.tick;
      this.hits++;
      return mem.artifact;
    }
    if (this.persistToDisk) {
      try {
        const blob = await getBytes(CACHE_PREFIX + recipeHash);
        if (blob) {
          const buf = new Uint8Array(await blob.arrayBuffer());
          const art = deserializeGopArtifact(buf);
          if (art) {
            this.putSync(art);
            this.hits++;
            return art;
          }
        }
      } catch {
        /* disk miss */
      }
    }
    this.misses++;
    return null;
  }

  putSync(artifact: CompiledGopArtifact): void {
    const existing = this.map.get(artifact.recipeHash);
    if (existing) {
      this.totalBytes -= existing.artifact.byteSize;
      this.map.delete(artifact.recipeHash);
    }
    const size = artifact.byteSize || computeArtifactBytes(artifact.packets, artifact.description);
    const normalized: CompiledGopArtifact = { ...artifact, byteSize: size };

    // Evict LRU entries until we fit within maxBytes.
    while (this.totalBytes + size > this.maxBytes && this.map.size > 0) {
      let oldestKey: string | null = null;
      let oldestTick = Infinity;
      for (const [k, v] of this.map) {
        if (v.lastUsed < oldestTick) {
          oldestTick = v.lastUsed;
          oldestKey = k;
        }
      }
      if (!oldestKey) break;
      const victim = this.map.get(oldestKey)!;
      this.totalBytes -= victim.artifact.byteSize;
      this.map.delete(oldestKey);
      this.evictions++;
    }

    this.map.set(normalized.recipeHash, { artifact: normalized, lastUsed: ++this.tick });
    this.totalBytes += normalized.byteSize;
  }

  async put(artifact: CompiledGopArtifact): Promise<void> {
    this.putSync(artifact);
    if (this.persistToDisk) {
      try {
        const bin = serializeGopArtifact(artifact);
        await putBytes(CACHE_PREFIX + artifact.recipeHash, new Blob([bin.buffer as ArrayBuffer]));
      } catch {
        /* best-effort persistence */
      }
    }
  }

  clear(): void {
    this.map.clear();
    this.totalBytes = 0;
  }

  stats(): GopCacheStats {
    return {
      entries: this.map.size,
      totalBytes: this.totalBytes,
      maxBytes: this.maxBytes,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
    };
  }
}

/** Shared singleton GOP cache used across Fabula edits & exports. */
export const sharedGopCache = new GopRenderCache(256 * 1024 * 1024, true);

/**
 * Speculative Background "Render-as-You-Edit" Pre-Renderer Controller.
 *
 * Accepts the latest planned GOP segments and compiles uncached dirty GOPs
 * whenever the timeline is idle (not playing / not scrubbing). Cancels and
 * yields instantaneously when `setSuspended(true)` is called so live monitor
 * playback always gets 100% of the GPU.
 */
export class SpeculativeGopPreRenderer {
  private suspended = false;
  private running = false;
  private queue: GopSegment[] = [];
  private abortCtrl: AbortController | null = null;
  private listeners = new Set<(status: { cached: number; total: number; active: boolean }) => void>();
  private totalTracked = 0;

  constructor(
    private readonly cache: GopRenderCache,
    private readonly compileGop: (seg: GopSegment, signal: AbortSignal) => Promise<CompiledGopArtifact | null>,
  ) {}

  updatePlan(segments: GopSegment[]): void {
    this.totalTracked = segments.length;
    this.queue = segments.filter((s) => s.mode === 'render' && !this.cache.has(s.recipeHash));
    this.emit();
    if (!this.suspended) void this.pump();
  }

  setSuspended(on: boolean): void {
    this.suspended = !!on;
    if (this.suspended) {
      try { this.abortCtrl?.abort(); } catch { /* ignore */ }
    } else {
      void this.pump();
    }
    this.emit();
  }

  subscribe(cb: (status: { cached: number; total: number; active: boolean }) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  status(): { cached: number; total: number; active: boolean } {
    const remaining = this.queue.filter((s) => !this.cache.has(s.recipeHash)).length;
    return {
      cached: Math.max(0, this.totalTracked - remaining),
      total: this.totalTracked,
      active: this.running && !this.suspended,
    };
  }

  dispose(): void {
    this.suspended = true;
    this.queue = [];
    try { this.abortCtrl?.abort(); } catch { /* ignore */ }
    this.listeners.clear();
  }

  private emit(): void {
    const st = this.status();
    for (const l of this.listeners) {
      try { l(st); } catch { /* ignore */ }
    }
  }

  private async pump(): Promise<void> {
    if (this.running || this.suspended) return;
    this.running = true;
    this.emit();
    try {
      while (this.queue.length > 0 && !this.suspended) {
        const seg = this.queue.shift()!;
        if (this.cache.has(seg.recipeHash)) continue;
        this.abortCtrl = new AbortController();
        try {
          const art = await this.compileGop(seg, this.abortCtrl.signal);
          if (art && !this.abortCtrl.signal.aborted) {
            await this.cache.put(art);
          }
        } catch {
          // Put back if aborted due to playback suspend; otherwise drop bad segment.
          if (this.suspended) this.queue.unshift(seg);
        } finally {
          this.abortCtrl = null;
          this.emit();
        }
      }
    } finally {
      this.running = false;
      this.emit();
    }
  }
}
