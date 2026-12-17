// ═══════════════════════════════════════════════════════════════════════════
// smartPassthrough — Zero-Render Bitstream Packet Extraction, Lossless GOP
// Bitstream Splicer, & Adaptive Multi-Silicon Work-Stealing GOP Scheduler.
//
// Enables three high-leverage speedups in Fabula HyperRender:
//   1. Smart Pass-Through ("Zero-Render Cuts"): extracts compressed video
//      packets straight from unmodified source spans via `mediabunny`
//      `EncodedPacketSink` (keyframe-verified) without decoding or encoding.
//   2. Lossless GOP Bitstream Splicing: concatenates compressed packet arrays
//      from pass-through cuts, speculative GOP cache hits, and parallel
//      rendered GOPs with exact drift-free rational timestamp rebasing into a
//      single spec-compliant MP4 container (`mp4-muxer`).
//   3. Adaptive Multi-Silicon Work-Stealing Scheduler: dispatches dirty GOP
//      chunks across N concurrent pipelines (NVENC #1 + NVENC #2 + Intel QSV
//      on desktop, or N parallel WebCodecs workers on web/Apple Silicon) and
//      tracks real-time fps per silicon slot so faster engines steal work.
// ═══════════════════════════════════════════════════════════════════════════

import { Muxer, ArrayBufferTarget, StreamTarget } from 'mp4-muxer';
import { frameToMicroseconds } from './avClock';
import type { CompiledGopArtifact, EncodedPacketRecord } from './gopCache';
import type { GopSegment, SiliconEncoderSlot } from './gopPlanner';
import type { StreamingVideoDecoderPool } from './streamVideoPool';

/**
 * Extract compressed elementary video packets from a source clip for a
 * pass-through GOP segment. Verifies clean keyframe alignment at segment start
 * so the spliced output MP4 plays cleanly in every hardware/software player.
 *
 * Returns null (gracefully falling back to normal GPU render) if the source
 * cannot supply a clean IDR keyframe within half a frame of `sourceStartSec`.
 */
export async function extractPassthroughGop(
  pool: StreamingVideoDecoderPool,
  seg: GopSegment,
  fps: number,
  signal?: AbortSignal,
): Promise<CompiledGopArtifact | null> {
  if (!seg.passthrough || signal?.aborted) return null;
  const opened = await pool.getOpenedTrack(seg.passthrough.sourceUrl, signal);
  if (!opened) return null;

  try {
    const mb = await import('mediabunny');
    const pktSink = new mb.EncodedPacketSink(opened.track);
    const startTarget = opened.meta.firstTimestamp + seg.passthrough.sourceStartSec;
    const endTarget = startTarget + seg.passthrough.durationSec;

    // Smart pass-through requires a true IDR keyframe aligned with the segment start
    // (within ±0.5 frame). Otherwise the splice boundary needs a short re-encode.
    const keyPkt = await pktSink.getKeyPacket(startTarget, { verifyKeyPackets: true });
    if (!keyPkt) return null;
    const halfFrameSec = 0.5 / Math.max(1, fps);
    if (Math.abs(keyPkt.timestamp - startTarget) > halfFrameSec) return null;

    const decoderConfig = await opened.track.getDecoderConfig().catch(() => null);
    const packets: EncodedPacketRecord[] = [];
    const baseTsUs = Math.round(keyPkt.timestamp * 1_000_000);

    for await (const pkt of pktSink.packets(keyPkt)) {
      if (signal?.aborted) return null;
      if (pkt.timestamp >= endTarget - 1e-4) break;
      const relUs = Math.max(0, Math.round(pkt.timestamp * 1_000_000) - baseTsUs);
      const durUs = Math.max(1, Math.round((pkt.duration || 1 / fps) * 1_000_000));
      packets.push({
        data: pkt.data.slice(),
        type: pkt.type === 'key' ? 'key' : 'delta',
        relTimestampUs: relUs,
        durationUs: durUs,
      });
    }

    if (packets.length === 0) return null;

    let description: Uint8Array | undefined;
    if (decoderConfig?.description) {
      const d = decoderConfig.description;
      description = d instanceof Uint8Array
        ? d.slice()
        : ArrayBuffer.isView(d)
          ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice()
          : new Uint8Array(d as ArrayBuffer).slice();
    }

    const durUs = Math.round(seg.passthrough.durationSec * 1_000_000);
    return {
      recipeHash: seg.recipeHash,
      codec: opened.meta.codecString || opened.meta.codec || 'avc1.4D0033',
      width: opened.meta.displayWidth,
      height: opened.meta.displayHeight,
      frameCount: packets.length,
      durationUs: durUs,
      description,
      packets,
      byteSize: packets.reduce((n, p) => n + p.data.byteLength, description?.byteLength || 0),
      createdAt: Date.now(),
    };
  } catch {
    return null;
  }
}

export interface RebasedVideoPacket {
  data: Uint8Array;
  type: 'key' | 'delta';
  timestampUs: number;
  durationUs: number;
  description?: Uint8Array;
  codec: string;
}

/**
 * Rebase an ordered sequence of compiled GOP artifacts (mix of pass-through,
 * cached, and newly-rendered GOPs) onto one strictly monotonic rational
 * timeline clock ready for lossless MP4/MOV muxing.
 */
export function rebaseGopArtifacts(
  orderedSegments: GopSegment[],
  artifactsByIndex: Map<number, CompiledGopArtifact>,
  fps: number,
): RebasedVideoPacket[] {
  const out: RebasedVideoPacket[] = [];
  let lastTimestampUs = -1;
  let lastDescriptionKey = '';

  for (const seg of orderedSegments) {
    const art = artifactsByIndex.get(seg.index);
    if (!art || !art.packets.length) continue;

    const segStartUs = frameToMicroseconds(seg.startFrame, fps).timestamp;
    const descKey = art.description ? `${art.codec}:${art.description.byteLength}:${art.description[0] ?? 0}` : art.codec;
    const includeDesc = !!art.description && descKey !== lastDescriptionKey;
    if (includeDesc) lastDescriptionKey = descKey;

    for (let i = 0; i < art.packets.length; i++) {
      const p = art.packets[i];
      let ts = segStartUs + Math.round(p.relTimestampUs);
      // Enforce strict monotonicity across splice seams for MP4 edit-list safety.
      if (ts <= lastTimestampUs) ts = lastTimestampUs + 1;
      lastTimestampUs = ts;
      out.push({
        data: p.data,
        type: i === 0 ? 'key' : p.type,
        timestampUs: ts,
        durationUs: Math.max(1, Math.round(p.durationUs)),
        description: i === 0 && includeDesc ? art.description : undefined,
        codec: art.codec,
      });
    }
  }
  return out;
}

/**
 * Splice ordered GOP artifacts + optional encoded audio chunks into an MP4
 * Blob (or streaming sink) with zero video re-encoding.
 */
export async function spliceGopArtifactsToMp4(opts: {
  orderedSegments: GopSegment[];
  artifactsByIndex: Map<number, CompiledGopArtifact>;
  width: number;
  height: number;
  fps: number;
  muxerCodec: 'avc' | 'hevc' | 'av1' | 'vp9';
  audioChunks?: Array<{ data: Uint8Array; type: 'key' | 'delta'; timestampUs: number; durationUs: number; meta?: any }>;
  audioConfig?: { sampleRate: number; numberOfChannels: number };
  sink?: (bytes: Uint8Array) => void | Promise<void>;
}): Promise<Blob | null> {
  const packets = rebaseGopArtifacts(opts.orderedSegments, opts.artifactsByIndex, opts.fps);
  if (!packets.length) return null;

  let pending: Promise<void> = Promise.resolve();
  let written = 0;
  let sinkErr: any = null;
  const target = opts.sink
    ? new StreamTarget({
        chunked: true,
        chunkSize: 16 * 1024 * 1024,
        onData: (data, position) => {
          if (position !== written) {
            sinkErr = sinkErr || new Error(`HyperRender splice wrote out of order (${position} != ${written})`);
            return;
          }
          const copy = data.slice();
          written += copy.length;
          pending = pending.then(() => opts.sink!(copy)).catch((e) => { sinkErr = sinkErr || e; });
        },
      })
    : new ArrayBufferTarget();

  const muxer = new Muxer({
    target,
    video: {
      codec: opts.muxerCodec,
      width: opts.width,
      height: opts.height,
      ...(Number.isInteger(opts.fps) ? { frameRate: opts.fps } : {}),
    },
    ...(opts.audioConfig && opts.audioChunks?.length
      ? {
          audio: {
            codec: 'aac' as const,
            numberOfChannels: Math.min(2, opts.audioConfig.numberOfChannels),
            sampleRate: opts.audioConfig.sampleRate,
          },
        }
      : {}),
    fastStart: opts.sink ? 'fragmented' : 'in-memory',
  });

  for (const pkt of packets) {
    const meta = pkt.description
      ? { decoderConfig: { codec: pkt.codec, codedWidth: opts.width, codedHeight: opts.height, description: pkt.description } }
      : undefined;
    muxer.addVideoChunkRaw(pkt.data, pkt.type, pkt.timestampUs, pkt.durationUs, meta as any);
  }

  if (opts.audioChunks?.length) {
    for (const ac of opts.audioChunks) {
      muxer.addAudioChunkRaw(ac.data, ac.type, ac.timestampUs, ac.durationUs, ac.meta);
    }
  }

  muxer.finalize();
  if (opts.sink) {
    await pending;
    if (sinkErr) throw sinkErr;
    return written > 256 ? new Blob([], { type: 'video/mp4' }) : null;
  }
  const buf = (target as ArrayBufferTarget).buffer;
  return buf && buf.byteLength > 256 ? new Blob([buf], { type: 'video/mp4' }) : null;
}

// ── Adaptive Multi-Silicon Work-Stealing GOP Scheduler ───────────────────────

export interface SlotExecutionStats {
  slotId: string;
  label: string;
  segmentsCompleted: number;
  framesCompleted: number;
  elapsedMs: number;
  avgFps: number;
}

export interface SwarmScheduleResult<T> {
  results: Map<number, T>;
  slotStats: SlotExecutionStats[];
  totalElapsedMs: number;
}

/**
 * Dynamic work-stealing scheduler for parallel GOP rendering across multiple
 * hardware silicon slots (e.g. NVIDIA NVENC + Intel QuickSync simultaneously)
 * or N parallel WebCodecs workers.
 *
 * Faster silicon engines automatically pull more GOPs from the shared queue,
 * and failed GOPs can retry once on a healthy alternate slot before surfacing
 * an error.
 */
export async function scheduleParallelGops<T>(opts: {
  segments: GopSegment[];
  slots: SiliconEncoderSlot[];
  execute: (segment: GopSegment, slot: SiliconEncoderSlot) => Promise<T>;
  signal?: AbortSignal;
  onSegmentDone?: (segment: GopSegment, completed: number, total: number, slot: SiliconEncoderSlot) => void;
}): Promise<SwarmScheduleResult<T>> {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const activeSlots = opts.slots.length > 0
    ? opts.slots
    : [{ id: 'default-0', vendor: 'webcodecs' as const, backend: 'webcodecs-worker' as const, label: 'Default Pipeline', weight: 1 }];

  // Longest-processing-time-first ordering (bigger GOPs start early so the tail stays balanced).
  const queue = [...opts.segments].sort((a, b) => b.frameCount - a.frameCount || a.index - b.index);
  const results = new Map<number, T>();
  const retried = new Set<number>();
  const statsBySlot = new Map<string, SlotExecutionStats>();
  for (const s of activeSlots) {
    statsBySlot.set(s.id, {
      slotId: s.id,
      label: s.label,
      segmentsCompleted: 0,
      framesCompleted: 0,
      elapsedMs: 0,
      avgFps: 0,
    });
  }

  let completed = 0;
  let fatalError: unknown = null;

  const workerLoop = async (slot: SiliconEncoderSlot) => {
    const st = statsBySlot.get(slot.id)!;
    while (!fatalError && !opts.signal?.aborted) {
      const seg = queue.shift();
      if (!seg) break;
      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      try {
        const res = await opts.execute(seg, slot);
        const dt = Math.max(0.1, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
        results.set(seg.index, res);
        st.segmentsCompleted++;
        st.framesCompleted += seg.frameCount;
        st.elapsedMs += dt;
        st.avgFps = Math.round((st.framesCompleted / (st.elapsedMs / 1000)) * 10) / 10;
        completed++;
        opts.onSegmentDone?.(seg, completed, opts.segments.length, slot);
      } catch (err) {
        if (opts.signal?.aborted) return;
        // Work-steal recovery: if we have multiple slots and haven't retried this GOP yet, re-queue once.
        if (activeSlots.length > 1 && !retried.has(seg.index)) {
          retried.add(seg.index);
          queue.push(seg);
          continue;
        }
        fatalError = err;
        return;
      }
    }
  };

  await Promise.all(activeSlots.map((slot) => workerLoop(slot)));
  if (opts.signal?.aborted) throw new Error('aborted');
  if (fatalError) throw fatalError;

  const totalElapsedMs = Math.max(0.1, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt);
  return {
    results,
    slotStats: [...statsBySlot.values()],
    totalElapsedMs,
  };
}
