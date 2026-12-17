// ═══════════════════════════════════════════════════════════════════════════
// workerPool — Off-Main-Thread Parallel GPU GOP Render Worker Pool
// (Fabula HyperRender Wave 2).
//
// Manages N concurrent `gopRender.worker.ts` WebGPU+WebCodecs workers so
// dirty GOPs compile truly in parallel across multiple hardware encoder
// sessions without blocking the React/timeline UI thread.
//
// Automatically classifies each GOP segment:
//   • Clean multi-track video/image/color + grade/transform/homography/fades
//     → runs in parallel off-main-thread WebGPU workers (zero-copy!).
//   • Exotic DOM/WebGL-only layers (Pixels procedural generators, Milkdrop,
//     3D Three.js models, Forge FX, Canvas2D CG/lower-thirds, Cube LUTs,
//     two-input transitions) → seamlessly routed to main-thread `compileTimelineGop`.
// ═══════════════════════════════════════════════════════════════════════════

import type { CompiledGopArtifact } from './gopCache';
import type { GopSegment } from './gopPlanner';
import type { HyperVideoCodecId } from './codecSelect';
import type {
  WorkerClipSlice,
  WorkerGopCompileRequest,
  WorkerGopCompileResponse,
  WorkerGopErrorResponse,
} from './gopRender.worker';

export interface WorkerEligibilityCheck {
  eligible: boolean;
  reason?: string;
  slices: WorkerClipSlice[];
}

export interface WorkerPoolTelemetry {
  workerCount: number;
  gopsCompiled: number;
  webgpuZeroCopyGops: number;
  fallbackGops: number;
  skippedStaticFrames: number;
}

/** True when the current runtime can spawn off-main-thread OffscreenCanvas + WebCodecs workers. */
export function gopWorkerPoolAvailable(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    typeof VideoEncoder !== 'undefined' &&
    typeof VideoDecoder !== 'undefined'
  );
}

/**
 * Pure, unit-tested classifier determining whether a GOP segment can execute
 * in our fast off-main-thread WebGPU `gopRender.worker.ts` pool, and building
 * its compact serializable `WorkerClipSlice[]` payload.
 */
export function classifySegmentForWorker(
  seg: GopSegment,
  clips: any[],
  mediaPool: any[],
  opts?: { hasCubeLut?: boolean; stereoMode?: string },
): WorkerEligibilityCheck {
  if (opts?.hasCubeLut) return { eligible: false, reason: 'cube-lut', slices: [] };
  if (opts?.stereoMode && opts.stereoMode !== 'mono') return { eligible: false, reason: 'stereo-sbs', slices: [] };

  const poolById = new Map<string, any>();
  for (const m of mediaPool || []) if (m?.id) poolById.set(m.id, m);

  const overlapping = (clips || []).filter((c) => {
    if (!c || c.disabled) return false;
    const tid = String(c.trackId || '');
    const isVisual = /^v\d+$/i.test(tid) || c.kind === 'title' || c.kind === 'subtitle' || tid === 't1' || tid === 'sub';
    if (!isVisual) return false;
    const c0 = c.start || 0;
    const c1 = c0 + (c.duration || 0);
    return c0 < seg.endSec - 1e-5 && c1 > seg.startSec + 1e-5;
  });

  const slices: WorkerClipSlice[] = [];
  for (const c of overlapping) {
    // Reject DOM/WebGL-only features so they render with 100% visual parity on the full Pixels compositor.
    if (c.kind === 'title' || c.kind === 'subtitle' || c.text || c.tGraphic || c.bGraphic || c.cGraphic || c.mGraphic) {
      return { eligible: false, reason: 'title-or-cg', slices: [] };
    }
    if (c.blendMode && c.blendMode !== 'normal') return { eligible: false, reason: 'blend-mode', slices: [] };
    if (c.fx?.trans?.dur > 0.01 && seg.startSec < (c.start || 0) + c.fx.trans.dur) {
      return { eligible: false, reason: 'transition', slices: [] };
    }
    if (Array.isArray(c.forgeEffects) && c.forgeEffects.some((e: any) => e && e.enabled !== false)) {
      return { eligible: false, reason: 'forge-fx', slices: [] };
    }
    if (Array.isArray(c.effects) && c.effects.some((e: any) => e && e.enabled !== false)) {
      return { eligible: false, reason: 'fx-stack', slices: [] };
    }
    if (c.glGrade || (Array.isArray(c.glGrades) && c.glGrades.length > 0)) {
      return { eligible: false, reason: 'resolve-grade-wheels', slices: [] };
    }
    if (c.grade?.blur && Math.abs(c.grade.blur) > 1e-3) {
      return { eligible: false, reason: 'css-blur', slices: [] };
    }
    if (c.speed != null && Math.abs(c.speed - 1) > 1e-4) return { eligible: false, reason: 'retime', slices: [] };
    if (c.reverse) return { eligible: false, reason: 'reverse', slices: [] };
    if (c.keyframes && Object.keys(c.keyframes).length > 0) return { eligible: false, reason: 'keyframes', slices: [] };

    const trackMatch = /^v(\d+)$/i.exec(String(c.trackId || 'v1'));
    const trackOrder = trackMatch ? parseInt(trackMatch[1], 10) : 1;

    if (c.kind === 'color' && c.fillColor) {
      slices.push({
        id: String(c.id || `col_${slices.length}`),
        trackOrder,
        kind: 'color',
        fillColor: c.fillColor,
        start: c.start || 0,
        duration: c.duration || 0,
        srcIn: 0,
        opacity: c.opacity ?? 1,
        scale: c.transform?.scale ?? 1,
        tx: c.transform?.x ?? 0,
        ty: c.transform?.y ?? 0,
        rot: c.transform?.rot ?? 0,
        fadeIn: c.fx?.fadeIn || 0,
        fadeOut: c.fx?.fadeOut || 0,
      });
      continue;
    }

    const asset = c.assetId ? poolById.get(c.assetId) : null;
    if (!asset) return { eligible: false, reason: 'missing-asset', slices: [] };
    if (asset.pixels || asset.type === 'model' || asset.type === 'flux' || asset.type === 'show' || asset.type === 'multicam') {
      return { eligible: false, reason: `unsupported-type:${asset.type || 'pixels'}`, slices: [] };
    }
    if (!asset.url || (asset.type !== 'video' && asset.type !== 'image' && asset.type !== 'graphic')) {
      return { eligible: false, reason: `unsupported-asset:${asset.type}`, slices: [] };
    }

    const tf = c.transform || c.fx?.transform || {};
    const gr = c.grade;
    slices.push({
      id: String(c.id || `clip_${slices.length}`),
      trackOrder,
      kind: asset.type === 'video' ? 'video' : 'image',
      url: asset.url,
      start: c.start || 0,
      duration: c.duration || 0,
      srcIn: c.srcIn || 0,
      opacity: c.opacity ?? 1,
      scale: tf.scale ?? 1,
      tx: tf.x ?? 0,
      ty: tf.y ?? 0,
      rot: tf.rot ?? 0,
      fadeIn: c.fx?.fadeIn || 0,
      fadeOut: c.fx?.fadeOut || 0,
      grade: gr
        ? {
            brightness: gr.bri ?? 1,
            contrast: gr.con ?? 1,
            saturation: gr.sat ?? 1,
            warmth: gr.warm ?? 0,
            hue: ((gr.hue ?? 0) * Math.PI) / 180,
          }
        : undefined,
      homography: Array.isArray(c.homography) && c.homography.length === 9 ? c.homography : null,
    });
  }

  return { eligible: true, slices };
}

export interface WorkerLike {
  postMessage(msg: any, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((ev: { data: any }) => void) | null;
  onerror: ((ev: any) => void) | null;
}

interface WorkerSlotState {
  worker: WorkerLike;
  busy: boolean;
  activeJobId: string | null;
}

export class GopRenderWorkerPool {
  private workers: WorkerSlotState[] = [];
  private waiters: Array<(slot: WorkerSlotState) => void> = [];
  private pending = new Map<
    string,
    {
      resolve: (res: { artifact: CompiledGopArtifact; skippedStaticFrames: number; backend: string }) => void;
      reject: (err: Error) => void;
      slot: WorkerSlotState;
    }
  >();
  private disposed = false;
  private jobSeq = 0;

  private gopsCompiled = 0;
  private webgpuZeroCopyGops = 0;
  private fallbackGops = 0;
  private skippedStaticFrames = 0;

  constructor(
    private readonly poolSize = 2,
    private readonly createWorker: () => WorkerLike = () =>
      new Worker(new URL('./gopRender.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike,
  ) {
    const count = Math.max(1, Math.min(6, Math.floor(poolSize)));
    for (let i = 0; i < count; i++) {
      this.spawnSlot();
    }
  }

  async compileGop(opts: {
    segment: GopSegment;
    slices: WorkerClipSlice[];
    width: number;
    height: number;
    fps: number;
    bitrate: number;
    quality?: boolean;
    videoCodec: HyperVideoCodecId;
    signal?: AbortSignal;
  }): Promise<{ artifact: CompiledGopArtifact; skippedStaticFrames: number; backend: string }> {
    if (this.disposed) throw new Error('GopRenderWorkerPool disposed');
    if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    const slot = await this.acquireSlot(opts.signal);
    const jobId = `gop_${++this.jobSeq}_${opts.segment.index}`;
    slot.activeJobId = jobId;

    return await new Promise((resolve, reject) => {
      const onAbort = () => {
        try { slot.worker.postMessage({ type: 'abort', jobId }); } catch { /* ignore */ }
      };
      if (opts.signal) {
        if (opts.signal.aborted) {
          this.releaseSlot(slot);
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        opts.signal.addEventListener('abort', onAbort, { once: true });
      }

      this.pending.set(jobId, {
        slot,
        resolve: (res) => {
          opts.signal?.removeEventListener('abort', onAbort);
          resolve(res);
        },
        reject: (err) => {
          opts.signal?.removeEventListener('abort', onAbort);
          reject(err);
        },
      });

      const req: WorkerGopCompileRequest = {
        type: 'compile-gop',
        jobId,
        segmentIndex: opts.segment.index,
        recipeHash: opts.segment.recipeHash,
        startFrame: opts.segment.startFrame,
        endFrame: opts.segment.endFrame,
        width: opts.width,
        height: opts.height,
        fps: opts.fps,
        bitrate: opts.bitrate,
        quality: opts.quality,
        videoCodec: opts.videoCodec,
        clips: opts.slices,
      };
      try {
        slot.worker.postMessage(req);
      } catch (err: any) {
        this.pending.delete(jobId);
        opts.signal?.removeEventListener('abort', onAbort);
        this.releaseSlot(slot);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  telemetry(): WorkerPoolTelemetry {
    return {
      workerCount: this.workers.length,
      gopsCompiled: this.gopsCompiled,
      webgpuZeroCopyGops: this.webgpuZeroCopyGops,
      fallbackGops: this.fallbackGops,
      skippedStaticFrames: this.skippedStaticFrames,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const [, p] of this.pending) {
      p.reject(new Error('GopRenderWorkerPool disposed'));
    }
    this.pending.clear();
    for (const s of this.workers) {
      try { s.worker.postMessage({ type: 'dispose' }); } catch { /* ignore */ }
      try { s.worker.terminate(); } catch { /* ignore */ }
    }
    this.workers = [];
    this.waiters = [];
  }

  private spawnSlot(): void {
    const worker = this.createWorker();
    const slot: WorkerSlotState = { worker, busy: false, activeJobId: null };

    worker.onmessage = (ev) => {
      const msg = ev.data as WorkerGopCompileResponse | WorkerGopErrorResponse;
      if (!msg?.jobId) return;
      const entry = this.pending.get(msg.jobId);
      if (!entry) return;
      this.pending.delete(msg.jobId);
      this.releaseSlot(slot);

      if (msg.type === 'gop-result') {
        this.gopsCompiled++;
        if (msg.backend === 'webgpu-zero-copy') this.webgpuZeroCopyGops++;
        else this.fallbackGops++;
        this.skippedStaticFrames += msg.skippedStaticFrames || 0;
        const artifact: CompiledGopArtifact = {
          recipeHash: msg.recipeHash,
          codec: msg.codec,
          width: msg.width,
          height: msg.height,
          frameCount: msg.frameCount,
          durationUs: msg.durationUs,
          description: msg.description,
          packets: msg.packets,
          byteSize: msg.packets.reduce((n, p) => n + p.data.byteLength, msg.description?.byteLength || 0),
          createdAt: Date.now(),
        };
        entry.resolve({ artifact, skippedStaticFrames: msg.skippedStaticFrames, backend: msg.backend });
      } else {
        const err = msg.aborted ? new DOMException('Aborted', 'AbortError') : new Error(msg.message || 'Worker GOP error');
        entry.reject(err);
      }
    };

    worker.onerror = (ev) => {
      const jobId = slot.activeJobId;
      if (jobId) {
        const entry = this.pending.get(jobId);
        if (entry) {
          this.pending.delete(jobId);
          this.releaseSlot(slot);
          entry.reject(new Error(ev?.message || 'GOP worker crashed'));
        }
      }
    };

    this.workers.push(slot);
  }

  private acquireSlot(signal?: AbortSignal): Promise<WorkerSlotState> {
    const free = this.workers.find((s) => !s.busy);
    if (free) {
      free.busy = true;
      return Promise.resolve(free);
    }
    return new Promise((resolve, reject) => {
      const onWaiter = (s: WorkerSlotState) => {
        signal?.removeEventListener('abort', onAbort);
        resolve(s);
      };
      const onAbort = () => {
        this.waiters = this.waiters.filter((w) => w !== onWaiter);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      if (signal) {
        if (signal.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
        signal.addEventListener('abort', onAbort, { once: true });
      }
      this.waiters.push(onWaiter);
    });
  }

  private releaseSlot(slot: WorkerSlotState): void {
    slot.activeJobId = null;
    const next = this.waiters.shift();
    if (next && !this.disposed) {
      slot.busy = true;
      next(slot);
    } else {
      slot.busy = false;
    }
  }
}
