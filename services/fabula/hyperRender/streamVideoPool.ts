// ═══════════════════════════════════════════════════════════════════════════
// StreamingVideoDecoderPool — Zero-Seek WebCodecs Demux + Hardware Decode
// Pool for Fabula Offline HyperRender.
//
// Replaces per-frame `HTMLVideoElement.currentTime` seeking (15–80 ms/frame)
// with sequential compressed-packet streaming via `mediabunny` + WebCodecs
// `VideoDecoder` (`prefer-hardware` → NVDEC / Intel QSV / VideoToolbox).
//
// Key design properties:
//   • Opens each source URL once and caches track metadata (codec, size, fps).
//   • Maintains independent streaming cursors per `(url, role)` so transitions
//     or PiP referencing the same file at two timestamps never thrash seeks.
//   • Holds a bounded `FrameRingCache<VideoSample>` per cursor so 24fps→60fps
//     pulldown and held frames reuse the already-decoded GPU frame with zero
//     redundant decode.
//   • Falls back cleanly (returns null) on unsupported codecs/environments so
//     the caller transparently uses legacy `<video>` without failing exports.
// ═══════════════════════════════════════════════════════════════════════════

import { FrameRingCache } from '../../mediaEngine/frameRingCache';

export interface DecodedVideoHandle {
  frame: VideoFrame;
  width: number;
  height: number;
  sourceDuration: number;
  timestamp: number;
  close(): void;
}

export interface StreamSourceMetadata {
  url: string;
  codec: string | null;
  codecString: string | null;
  codedWidth: number;
  codedHeight: number;
  displayWidth: number;
  displayHeight: number;
  rotation: number;
  duration: number;
  firstTimestamp: number;
  canDecode: boolean;
}

export interface StreamPoolStats {
  openedSources: number;
  activeCursors: number;
  framesServed: number;
  ringHits: number;
  sequentialDecodes: number;
  restarts: number;
  fallbackSources: number;
}

interface OpenedMedia {
  input: any;
  track: any;
  meta: StreamSourceMetadata;
}

interface StreamCursor {
  key: string;
  media: OpenedMedia;
  sink: any;
  iterator: AsyncGenerator<any, void, unknown> | null;
  ring: FrameRingCache<any>;
  headTs: number;
  nominalFrameDur: number;
}

export function streamingWebCodecsAvailable(): boolean {
  return typeof VideoDecoder !== 'undefined' && typeof VideoFrame !== 'undefined';
}

export class StreamingVideoDecoderPool {
  private opened = new Map<string, Promise<OpenedMedia | null>>();
  private cursors = new Map<string, StreamCursor>();
  private unsupported = new Set<string>();
  private disposed = false;

  private framesServed = 0;
  private ringHits = 0;
  private sequentialDecodes = 0;
  private restarts = 0;

  constructor(private readonly ringCapacity = 10) {}

  /** Open a source once and inspect its primary video track metadata. */
  async probe(url: string, signal?: AbortSignal): Promise<StreamSourceMetadata | null> {
    if (this.disposed || !url || !streamingWebCodecsAvailable() || this.unsupported.has(url)) return null;
    const media = await this.openMedia(url, signal);
    return media?.meta ?? null;
  }

  /** Retrieve the exact hardware-decoded VideoFrame at `sourceTimeSec` for `(url, role)`. */
  async getFrame(
    url: string,
    role: string,
    sourceTimeSec: number,
    signal?: AbortSignal,
  ): Promise<DecodedVideoHandle | null> {
    if (this.disposed || !url || !streamingWebCodecsAvailable() || this.unsupported.has(url)) return null;
    if (signal?.aborted) return null;

    const media = await this.openMedia(url, signal);
    if (!media || this.disposed || signal?.aborted) return null;

    const cursorKey = `${role}::${url}`;
    let cursor = this.cursors.get(cursorKey);
    if (!cursor) {
      const mb = await import('mediabunny');
      const sink = new mb.VideoSampleSink(media.track, { hardwareAcceleration: 'prefer-hardware' });
      cursor = {
        key: cursorKey,
        media,
        sink,
        iterator: null,
        ring: new FrameRingCache<any>(this.ringCapacity),
        headTs: -Infinity,
        nominalFrameDur: 1 / 30,
      };
      this.cursors.set(cursorKey, cursor);
    }

    const dur = media.meta.duration;
    let relTime = Math.max(0, Number.isFinite(sourceTimeSec) ? sourceTimeSec : 0);
    if (dur > 0.01 && relTime >= dur) relTime = relTime % dur;
    const target = relTime + media.meta.firstTimestamp;

    // 1. Hot ring cache hit (24fps→60fps pulldown, held frames, small re-reads).
    const cached = cursor.ring.get(target, Math.max(0.08, cursor.nominalFrameDur * 2));
    if (cached) {
      this.ringHits++;
      this.framesServed++;
      return this.wrapSample(cached, media.meta);
    }

    // 2. Sequential forward streaming (zero seek!). Restart iterator only on discontinuity or loop wrap.
    const canAdvance =
      cursor.iterator !== null &&
      cursor.headTs > -Infinity &&
      target >= cursor.headTs - 1e-4 &&
      target - cursor.headTs <= 1.25;

    if (!canAdvance) {
      await this.resetCursor(cursor);
      this.restarts++;
      cursor.iterator = cursor.sink.samples(Math.max(media.meta.firstTimestamp, target - cursor.nominalFrameDur * 0.5));
    }

    let lastSample: any = null;
    let steps = 0;
    while (steps++ < 96) {
      if (signal?.aborted || this.disposed) return null;
      const next = await cursor.iterator!.next();
      if (next.done || !next.value) break;
      const sample = next.value;
      this.sequentialDecodes++;
      if (sample.duration && sample.duration > 0.004 && sample.duration < 0.25) {
        cursor.nominalFrameDur = sample.duration;
      }
      cursor.headTs = Math.max(cursor.headTs, sample.timestamp);
      cursor.ring.put(sample);
      lastSample = sample;
      if (sample.timestamp >= target - 1e-4) break;
    }

    const hit = cursor.ring.get(target, Math.max(0.15, cursor.nominalFrameDur * 3)) || lastSample;
    if (!hit) return null;
    this.framesServed++;
    return this.wrapSample(hit, media.meta);
  }

  /** Access the underlying mediabunny Input/Track (reused by Smart Bitstream Pass-Through). */
  async getOpenedTrack(url: string, signal?: AbortSignal): Promise<{ input: any; track: any; meta: StreamSourceMetadata } | null> {
    if (this.disposed || !url || this.unsupported.has(url)) return null;
    return await this.openMedia(url, signal);
  }

  stats(): StreamPoolStats {
    return {
      openedSources: this.opened.size - this.unsupported.size,
      activeCursors: this.cursors.size,
      framesServed: this.framesServed,
      ringHits: this.ringHits,
      sequentialDecodes: this.sequentialDecodes,
      restarts: this.restarts,
      fallbackSources: this.unsupported.size,
    };
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    for (const c of this.cursors.values()) {
      await this.resetCursor(c);
    }
    this.cursors.clear();
    const pending = [...this.opened.values()];
    this.opened.clear();
    for (const p of pending) {
      try {
        const m = await p;
        m?.input?.dispose?.();
      } catch { /* ignore */ }
    }
  }

  private wrapSample(sample: any, meta: StreamSourceMetadata): DecodedVideoHandle {
    const frame: VideoFrame = sample.toVideoFrame();
    let closed = false;
    return {
      frame,
      width: frame.displayWidth || frame.codedWidth || meta.displayWidth,
      height: frame.displayHeight || frame.codedHeight || meta.displayHeight,
      sourceDuration: meta.duration,
      timestamp: sample.timestamp - meta.firstTimestamp,
      close: () => {
        if (closed) return;
        closed = true;
        try { frame.close(); } catch { /* ignore */ }
      },
    };
  }

  private async resetCursor(cursor: StreamCursor): Promise<void> {
    cursor.ring.clear();
    if (cursor.iterator) {
      try { await cursor.iterator.return(); } catch { /* ignore */ }
      cursor.iterator = null;
    }
    cursor.headTs = -Infinity;
  }

  private openMedia(url: string, signal?: AbortSignal): Promise<OpenedMedia | null> {
    const existing = this.opened.get(url);
    if (existing) return existing;

    const task = (async (): Promise<OpenedMedia | null> => {
      try {
        const mb = await import('mediabunny');
        let source: any;
        if (url.startsWith('blob:') || url.startsWith('data:')) {
          const res = await fetch(url, { signal });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const blob = await res.blob();
          source = new mb.BlobSource(blob, { maxCacheSize: 16 * 1024 * 1024 });
        } else {
          source = new mb.UrlSource(url, {
            maxCacheSize: 16 * 1024 * 1024,
            parallelism: 2,
            getRetryDelay: (n: number) => (n < 2 ? 0.4 : null),
          });
        }
        const input = new mb.Input({ formats: mb.ALL_FORMATS, source });
        const track = await input.getPrimaryVideoTrack();
        if (!track) {
          input.dispose();
          this.unsupported.add(url);
          return null;
        }
        const canDecode = await track.canDecode();
        const rotation = await track.getRotation();
        // Rotated sources or undecodable formats stay on compatibility fallback until rotated GPU sampling is wired.
        if (!canDecode || rotation !== 0) {
          input.dispose();
          this.unsupported.add(url);
          return null;
        }
        const [duration, firstTimestamp, codecString] = await Promise.all([
          track.computeDuration().catch(() => 0),
          track.getFirstTimestamp().catch(() => 0),
          track.getCodecParameterString().catch(() => null),
        ]);
        const meta: StreamSourceMetadata = {
          url,
          codec: track.codec ?? null,
          codecString,
          codedWidth: track.codedWidth || 0,
          codedHeight: track.codedHeight || 0,
          displayWidth: track.displayWidth || track.codedWidth || 0,
          displayHeight: track.displayHeight || track.codedHeight || 0,
          rotation,
          duration: Number.isFinite(duration) ? duration : 0,
          firstTimestamp: Number.isFinite(firstTimestamp) ? firstTimestamp : 0,
          canDecode,
        };
        return { input, track, meta };
      } catch {
        this.unsupported.add(url);
        return null;
      }
    })();

    this.opened.set(url, task);
    return task;
  }
}
