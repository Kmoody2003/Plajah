// ═══════════════════════════════════════════════════════════════════════════
// gopRender.worker.ts — Dedicated Off-Main-Thread Parallel WebGPU + WebCodecs
// GOP Compiler Worker (Fabula HyperRender Wave 2).
//
// Each worker owns its own:
//   1. OffscreenCanvas + WebGPU `createCompositor` (zero-copy `importExternalTexture`
//      on hardware-decoded VideoFrames) with automatic Canvas2D fallback.
//   2. `StreamingVideoDecoderPool` (mediabunny `VideoSampleSink`, `prefer-hardware`)
//      so source clips stream straight off NVDEC/QSV/VideoToolbox without seeking.
//   3. Dedicated hardware `VideoEncoder` (`selectHardwareVideoEncoder`) compiling
//      the assigned cut-aligned GOP range [startFrame..endFrame) into compressed
//      `EncodedPacketRecord[]`, returned via zero-copy Transferable ArrayBuffers.
//
// Multiple workers run concurrently — unlocking parallel multi-engine encoding
// across browser WebCodecs workers, Apple M-Max/Ultra Media Engines, and
// Windows WebView2 hardware encoder sessions with zero main-thread UI hitching.
// ═══════════════════════════════════════════════════════════════════════════

import { createCompositor, type CompositeLayer, type Compositor as GpuCompositor } from '../gpuComposite';
import { frameToMicroseconds, frameToSeconds } from './avClock';
import { selectHardwareVideoEncoder, type HyperVideoCodecId } from './codecSelect';
import { StreamingVideoDecoderPool } from './streamVideoPool';
import type { EncodedPacketRecord } from './gopCache';

export interface WorkerClipSlice {
  id: string;
  trackOrder: number;
  kind: 'video' | 'image' | 'color';
  url?: string;
  fillColor?: string;
  start: number;
  duration: number;
  srcIn: number;
  opacity: number;
  scale: number;
  tx: number;
  ty: number;
  rot: number;
  fadeIn: number;
  fadeOut: number;
  grade?: {
    brightness: number;
    contrast: number;
    saturation: number;
    warmth: number;
    hue: number;
  };
  homography?: number[] | null;
}

export interface WorkerGopCompileRequest {
  type: 'compile-gop';
  jobId: string;
  segmentIndex: number;
  recipeHash: string;
  startFrame: number;
  endFrame: number;
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  quality?: boolean;
  videoCodec: HyperVideoCodecId;
  clips: WorkerClipSlice[];
}

export interface WorkerGopCompileResponse {
  type: 'gop-result';
  jobId: string;
  segmentIndex: number;
  recipeHash: string;
  codec: string;
  width: number;
  height: number;
  frameCount: number;
  durationUs: number;
  description?: Uint8Array;
  packets: EncodedPacketRecord[];
  skippedStaticFrames: number;
  backend: 'webgpu-zero-copy' | 'canvas2d-worker';
  elapsedMs: number;
}

export interface WorkerGopErrorResponse {
  type: 'gop-error';
  jobId: string;
  segmentIndex: number;
  message: string;
  aborted?: boolean;
}

const workerScope: any = self;
const activeJobs = new Map<string, AbortController>();
const decoderPool = new StreamingVideoDecoderPool(10);
const imageCache = new Map<string, ImageBitmap>();
const colorCache = new Map<string, OffscreenCanvas>();

let sharedCanvas: OffscreenCanvas | null = null;
let sharedGpuComp: GpuCompositor | null = null;
let gpuProbeDone = false;

async function ensureSurface(w: number, h: number): Promise<{ canvas: OffscreenCanvas; gpu: GpuCompositor | null }> {
  if (!sharedCanvas) {
    sharedCanvas = new OffscreenCanvas(w, h);
  }
  if (!gpuProbeDone) {
    gpuProbeDone = true;
    try {
      sharedGpuComp = await createCompositor(sharedCanvas);
    } catch {
      sharedGpuComp = null;
    }
  }
  if (sharedGpuComp) {
    sharedGpuComp.resize(w, h);
  } else {
    if (sharedCanvas.width !== w) sharedCanvas.width = w;
    if (sharedCanvas.height !== h) sharedCanvas.height = h;
  }
  return { canvas: sharedCanvas, gpu: sharedGpuComp };
}

async function getImageBitmap(url: string, signal: AbortSignal): Promise<ImageBitmap | null> {
  const hit = imageCache.get(url);
  if (hit) return hit;
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    const blob = await res.blob();
    const bmp = await createImageBitmap(blob);
    // Keep image bitmap cache bounded
    if (imageCache.size >= 32) {
      const oldestKey = imageCache.keys().next().value;
      if (oldestKey) {
        try { imageCache.get(oldestKey)?.close(); } catch { /* ignore */ }
        imageCache.delete(oldestKey);
      }
    }
    imageCache.set(url, bmp);
    return bmp;
  } catch {
    return null;
  }
}

function getColorCanvas(hex: string): OffscreenCanvas {
  const key = hex || '#000000';
  let c = colorCache.get(key);
  if (!c) {
    c = new OffscreenCanvas(4, 4);
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = key;
      ctx.fillRect(0, 0, 4, 4);
    }
    colorCache.set(key, c);
  }
  return c;
}

function clipOpacityAt(c: WorkerClipSlice, t: number): number {
  let op = c.opacity;
  const localT = t - c.start;
  if (c.fadeIn > 0.005 && localT < c.fadeIn) {
    op *= Math.max(0, Math.min(1, localT / c.fadeIn));
  }
  const rem = c.duration - localT;
  if (c.fadeOut > 0.005 && rem < c.fadeOut) {
    op *= Math.max(0, Math.min(1, rem / c.fadeOut));
  }
  return Math.max(0, Math.min(1, op));
}

function renderCanvas2dFallback(canvas: OffscreenCanvas, layers: CompositeLayer[]): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  for (const L of layers) {
    ctx.save();
    ctx.globalAlpha = L.opacity ?? 1;
    const s = L.scale ?? 1;
    const tx = ((L.tx ?? 0) * w) / 2;
    const ty = (-(L.ty ?? 0) * h) / 2;
    ctx.translate(w / 2 + tx, h / 2 + ty);
    if (L.rot) ctx.rotate(-L.rot);
    ctx.scale(s, s);
    try {
      ctx.drawImage(L.source as any, -w / 2, -h / 2, w, h);
    } catch { /* skip unreadable frame */ }
    ctx.restore();
  }
}

async function drainEncoder(enc: VideoEncoder, maxQueue: number, signal: AbortSignal): Promise<void> {
  while (enc.encodeQueueSize > maxQueue) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    if ('ondequeue' in enc) {
      await new Promise<void>((resolve) => {
        let timer: any;
        const done = () => { clearTimeout(timer); resolve(); };
        enc.addEventListener('dequeue', done, { once: true });
        timer = setTimeout(() => { enc.removeEventListener('dequeue', done); resolve(); }, 40);
      });
    } else {
      await new Promise((r) => setTimeout(r, 2));
    }
  }
}

async function compileGop(req: WorkerGopCompileRequest, signal: AbortSignal): Promise<WorkerGopCompileResponse> {
  const startedAt = performance.now();
  const width = Math.max(2, Math.round(req.width / 2) * 2);
  const height = Math.max(2, Math.round(req.height / 2) * 2);
  const total = Math.max(1, req.endFrame - req.startFrame);

  const picked =
    (await selectHardwareVideoEncoder({
      codecId: req.videoCodec,
      width,
      height,
      bitrate: req.bitrate,
      fps: req.fps,
      quality: req.quality,
    })) ||
    (req.videoCodec !== 'h264'
      ? await selectHardwareVideoEncoder({ codecId: 'h264', width, height, bitrate: req.bitrate, fps: req.fps, quality: req.quality })
      : null);

  if (!picked) throw new Error('WebCodecs VideoEncoder unavailable in worker');

  const { canvas, gpu } = await ensureSurface(width, height);
  const packets: EncodedPacketRecord[] = [];
  let description: Uint8Array | undefined;
  let encErr: any = null;

  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      if (!description && meta?.decoderConfig?.description) {
        const d = meta.decoderConfig.description;
        description = d instanceof Uint8Array
          ? d.slice()
          : ArrayBuffer.isView(d)
            ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice()
            : new Uint8Array(d as ArrayBuffer).slice();
      }
      packets.push({
        data,
        type: chunk.type === 'key' ? 'key' : 'delta',
        relTimestampUs: chunk.timestamp,
        durationUs: Math.max(1, chunk.duration || Math.round(1_000_000 / req.fps)),
      });
    },
    error: (e) => { encErr = e; },
  });

  encoder.configure({
    codec: picked.codecString,
    width,
    height,
    bitrate: req.bitrate,
    framerate: req.fps,
    hardwareAcceleration: picked.hardwareAcceleration,
    latencyMode: picked.latencyMode,
  });

  const sortedClips = [...req.clips].sort((a, b) => a.trackOrder - b.trackOrder || a.start - b.start);
  let lastStaticSig: string | null = null;
  let skippedStaticFrames = 0;

  try {
    for (let localIdx = 0; localIdx < total; localIdx++) {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      if (encErr) throw encErr;

      const globalFrame = req.startFrame + localIdx;
      const t = frameToSeconds(globalFrame, req.fps);
      const active = sortedClips.filter((c) => t >= c.start - 1e-5 && t < c.start + c.duration - 1e-5);

      // Static-frame skip: if all active layers are non-video with constant opacity, skip GPU re-draw!
      const isStatic = active.every((c) => c.kind !== 'video' && c.fadeIn <= 0.005 && c.fadeOut <= 0.005);
      const staticSig = isStatic ? active.map((c) => `${c.id}:${c.opacity}`).join('|') || 'black' : null;

      if (staticSig && staticSig === lastStaticSig && localIdx > 0) {
        skippedStaticFrames++;
      } else {
        const layers: CompositeLayer[] = [];
        const handles: Array<{ close(): void }> = [];
        try {
          for (const c of active) {
            const op = clipOpacityAt(c, t);
            if (op <= 0.001) continue;
            if (c.kind === 'video' && c.url) {
              const srcTime = c.srcIn + Math.max(0, t - c.start);
              const handle = await decoderPool.getFrame(c.url, c.id, srcTime, signal);
              if (!handle) {
                // Signal main thread to fall back cleanly if this source needs legacy HTMLVideoElement decode.
                throw new Error(`WORKER_UNSUPPORTED_VIDEO:${c.url}`);
              }
              handles.push(handle);
              layers.push({
                source: handle.frame,
                opacity: op,
                scale: c.scale,
                tx: c.tx,
                ty: c.ty,
                rot: c.rot,
                grade: c.grade,
                homography: c.homography,
              });
            } else if (c.kind === 'image' && c.url) {
              const bmp = await getImageBitmap(c.url, signal);
              if (bmp) {
                layers.push({
                  source: bmp,
                  opacity: op,
                  scale: c.scale,
                  tx: c.tx,
                  ty: c.ty,
                  rot: c.rot,
                  grade: c.grade,
                  homography: c.homography,
                  cacheKey: `img:${c.url}`,
                });
              }
            } else if (c.kind === 'color') {
              layers.push({
                source: getColorCanvas(c.fillColor || '#000000'),
                opacity: op,
                scale: c.scale,
                tx: c.tx,
                ty: c.ty,
                rot: c.rot,
                cacheKey: `col:${c.fillColor || '#000000'}`,
              });
            }
          }

          if (!layers.length) {
            layers.push({ source: getColorCanvas('#000000'), opacity: 1, cacheKey: 'col:#000000' });
          }

          if (gpu) {
            gpu.composite(layers);
          } else {
            renderCanvas2dFallback(canvas, layers);
          }
        } finally {
          for (const h of handles) h.close();
        }
        lastStaticSig = staticSig;
      }

      const timing = frameToMicroseconds(localIdx, req.fps);
      const vf = new VideoFrame(canvas, timing);
      encoder.encode(vf, { keyFrame: localIdx === 0 });
      vf.close();

      await drainEncoder(encoder, 16, signal);
    }

    await encoder.flush();
    if (encErr) throw encErr;
    if (!packets.length) throw new Error('Worker encoder emitted zero packets');

    return {
      type: 'gop-result',
      jobId: req.jobId,
      segmentIndex: req.segmentIndex,
      recipeHash: req.recipeHash,
      codec: picked.codecString,
      width,
      height,
      frameCount: packets.length,
      durationUs: Math.round((total / Math.max(1, req.fps)) * 1_000_000),
      description,
      packets,
      skippedStaticFrames,
      backend: gpu ? 'webgpu-zero-copy' : 'canvas2d-worker',
      elapsedMs: Math.max(0.1, performance.now() - startedAt),
    };
  } finally {
    try { if (encoder.state !== 'closed') encoder.close(); } catch { /* ignore */ }
  }
}

workerScope.onmessage = async (ev: MessageEvent) => {
  const msg = ev.data;
  if (!msg) return;

  if (msg.type === 'abort') {
    const ctrl = activeJobs.get(msg.jobId);
    if (ctrl) {
      ctrl.abort();
      activeJobs.delete(msg.jobId);
    }
    return;
  }

  if (msg.type === 'dispose') {
    for (const c of activeJobs.values()) c.abort();
    activeJobs.clear();
    await decoderPool.dispose();
    for (const bmp of imageCache.values()) { try { bmp.close(); } catch { /* ignore */ } }
    imageCache.clear();
    sharedGpuComp?.destroy();
    sharedGpuComp = null;
    sharedCanvas = null;
    return;
  }

  if (msg.type === 'compile-gop') {
    const req = msg as WorkerGopCompileRequest;
    const ac = new AbortController();
    activeJobs.set(req.jobId, ac);
    try {
      const result = await compileGop(req, ac.signal);
      // Zero-copy transfer of every encoded packet ArrayBuffer back to main thread!
      const transfer: Transferable[] = [];
      if (result.description) transfer.push(result.description.buffer);
      for (const p of result.packets) transfer.push(p.data.buffer);
      workerScope.postMessage(result, transfer);
    } catch (err: any) {
      const aborted = ac.signal.aborted || err?.name === 'AbortError';
      const errMsg: WorkerGopErrorResponse = {
        type: 'gop-error',
        jobId: req.jobId,
        segmentIndex: req.segmentIndex,
        message: err?.message || String(err),
        aborted,
      };
      workerScope.postMessage(errMsg);
    } finally {
      activeJobs.delete(req.jobId);
    }
  }
};
