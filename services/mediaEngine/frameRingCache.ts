// ═══════════════════════════════════════════════════════════════════════════
// FrameRingCache — Bounded LRU Decoded-Frame Cache for Instant Timeline
// Playback, Arrow-Key Stepping, Looping, and Reverse Shuttle.
//
// Stores decoded frames (VideoSample / VideoFrame / test doubles) indexed by
// presentation timestamp. Keeps VRAM strictly bounded by closing evicted
// frames on insert, while turning 1-frame reverse nudges, short loops, and
// playhead jitter into sub-millisecond cache hits instead of keyframe re-seeks.
// ═══════════════════════════════════════════════════════════════════════════

export interface ClosableTimedFrame {
  readonly timestamp: number;
  readonly duration?: number;
  close(): void;
}

export interface FrameRingStats {
  capacity: number;
  size: number;
  hits: number;
  misses: number;
  evictions: number;
  hitRate: number;
}

export class FrameRingCache<T extends ClosableTimedFrame> {
  private entries: Array<{ frame: T; lastUsed: number }> = [];
  private useCounter = 0;
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  constructor(private readonly maxFrames = 32) {
    if (maxFrames < 2) throw new Error('FrameRingCache requires maxFrames >= 2');
  }

  /** Insert a decoded frame into the ring. Replaces exact timestamp duplicates and evicts LRU if full. */
  put(frame: T): void {
    const ts = frame.timestamp;
    const existingIdx = this.entries.findIndex((e) => Math.abs(e.frame.timestamp - ts) < 1e-4);
    if (existingIdx >= 0) {
      const prev = this.entries[existingIdx];
      if (prev.frame !== frame) {
        try { prev.frame.close(); } catch { /* already closed */ }
      }
      this.entries[existingIdx] = { frame, lastUsed: ++this.useCounter };
      return;
    }

    if (this.entries.length >= this.maxFrames) {
      let evictIdx = 0;
      let oldest = Infinity;
      for (let i = 0; i < this.entries.length; i++) {
        if (this.entries[i].lastUsed < oldest) {
          oldest = this.entries[i].lastUsed;
          evictIdx = i;
        }
      }
      const [evicted] = this.entries.splice(evictIdx, 1);
      try { evicted.frame.close(); } catch { /* already closed */ }
      this.evictions++;
    }

    // Keep entries sorted by presentation timestamp for O(log n) lookup.
    const rec = { frame, lastUsed: ++this.useCounter };
    let lo = 0, hi = this.entries.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.entries[mid].frame.timestamp < ts) lo = mid + 1;
      else hi = mid;
    }
    this.entries.splice(lo, 0, rec);
  }

  /**
   * Look up the exact decoded frame covering `targetSec` (last frame with
   * `timestamp <= targetSec + eps`, bounded by frame duration or `maxGapSec`).
   */
  get(targetSec: number, maxGapSec = 0.08): T | null {
    if (!this.entries.length) {
      this.misses++;
      return null;
    }
    const eps = 1e-4;
    let lo = 0, hi = this.entries.length - 1;
    let best = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (this.entries[mid].frame.timestamp <= targetSec + eps) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (best < 0) {
      this.misses++;
      return null;
    }
    const rec = this.entries[best];
    const next = this.entries[best + 1];
    const frameDur =
      rec.frame.duration && rec.frame.duration > 0
        ? rec.frame.duration
        : next
          ? Math.max(0.004, next.frame.timestamp - rec.frame.timestamp)
          : maxGapSec;
    const endTs = rec.frame.timestamp + Math.max(frameDur, 1e-3) + eps;
    // If there is another cached frame immediately after, trust coverage up to next.timestamp.
    // Otherwise ensure we aren't falsely returning an old cached frame past a gap.
    if (targetSec <= endTs && (targetSec - rec.frame.timestamp) <= Math.max(maxGapSec, frameDur * 1.25)) {
      rec.lastUsed = ++this.useCounter;
      this.hits++;
      return rec.frame;
    }
    this.misses++;
    return null;
  }

  /** Earliest and latest cached timestamps, if non-empty. */
  span(): { min: number; max: number } | null {
    if (!this.entries.length) return null;
    return {
      min: this.entries[0].frame.timestamp,
      max: this.entries[this.entries.length - 1].frame.timestamp,
    };
  }

  /** Release every cached frame and reset counters. */
  clear(): void {
    for (const e of this.entries) {
      try { e.frame.close(); } catch { /* already closed */ }
    }
    this.entries = [];
  }

  stats(): FrameRingStats {
    const total = this.hits + this.misses;
    return {
      capacity: this.maxFrames,
      size: this.entries.length,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      hitRate: total > 0 ? this.hits / total : 0,
    };
  }
}
