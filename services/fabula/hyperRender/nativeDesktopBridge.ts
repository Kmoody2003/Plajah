// ═══════════════════════════════════════════════════════════════════════════
// nativeDesktopBridge — WebView2 ↔ Plajah.WinUI FabulaHyperRenderService
// Bridge & Dual-Silicon Native Swarm Manifest Builder (Wave 3).
//
// Translates eligible Fabula timelines with local disk media into a native
// `FabulaHyperRenderService.NativeSwarmManifest` so Plajah Desktop runs
// single-pass zero-readback NVENC + Intel QSV Dual-Silicon Swarm exports
// (including HEVC 10-bit, AV1, ProRes, DNxHR, FFV1) with ZERO two-generation
// H.264 intermediate.
// ═══════════════════════════════════════════════════════════════════════════

import { planTimelineGops, type GopPlanProfile, type GopSegment } from './gopPlanner';
import { secondsToFrame } from './avClock';

export interface NativeSiliconSlotDto {
  id: string;
  vendor: string;
  backend: string;
  label: string;
  weight: number;
  supportsHevc10Bit: boolean;
  supportsAv1: boolean;
  zeroReadback: boolean;
}

export interface NativeHyperRenderCapabilitiesDto {
  available: boolean;
  ffmpegPath?: string | null;
  nativePipelineExe?: string | null;
  dualSiliconSwarmReady: boolean;
  summary: string;
  slots: NativeSiliconSlotDto[];
  supportsDirectHevc10Bit: boolean;
  supportsDirectAv1: boolean;
  supportsDirectProRes: boolean;
  supportsDirectDnxhr: boolean;
}

export interface NativeGopSegmentDto {
  index: number;
  mode: 'passthrough' | 'render';
  sourcePath: string;
  sourceStartSec: number;
  durationSec: number;
  videoFilterGraph?: string | null;
  recipeHash?: string | null;
}

export interface NativeSwarmManifestDto {
  jobId: string;
  outputPath: string;
  container: string;
  videoCodec: string;
  audioPath?: string | null;
  audioCodec: string;
  audioBitrate?: string | null;
  width: number;
  height: number;
  fps: number;
  bitrateBps: number;
  tenBit: boolean;
  proResProfile?: string | null;
  dnxProfile?: string | null;
  segments: NativeGopSegmentDto[];
}

export interface NativeSwarmResultDto {
  ok: boolean;
  outputPath?: string | null;
  sizeBytes: number;
  totalSegments: number;
  passthroughSegments: number;
  renderedSegments: number;
  elapsedMs: number;
  summary: string;
  slotTelemetry: Array<{ slotId: string; label: string; segmentsCompleted: number; elapsedMs: number }>;
  error?: string | null;
}

/** Extract a local disk path from a Fabula mediaPool asset when running on Desktop. */
export function resolveLocalDiskPath(asset: any): string | null {
  if (!asset) return null;
  const candidate = asset.localPath || asset.diskPath || asset.filePath || asset.nativePath || '';
  if (typeof candidate === 'string' && candidate.trim().length > 0) return candidate.trim();
  const url = String(asset.url || '');
  if (/^file:\/\//i.test(url)) {
    return decodeURIComponent(url.replace(/^file:\/\/\/?/i, ''));
  }
  if (/^[A-Za-z]:[\\/]/.test(url) || url.startsWith('/')) return url;
  return null;
}

/** Convert simple Fabula primary grade params to an FFmpeg eq/hue video filtergraph. */
export function buildSimpleGradeFilterGraph(grade: any): string | null {
  if (!grade) return null;
  const parts: string[] = [];
  const bri = grade.bri ?? 1;
  const con = grade.con ?? 1;
  const sat = grade.sat ?? 1;
  const hue = grade.hue ?? 0;
  if (Math.abs(bri - 1) > 1e-3 || Math.abs(con - 1) > 1e-3 || Math.abs(sat - 1) > 1e-3) {
    // FFmpeg eq brightness is additive [-1..1]; Fabula bri is multiplicative around 1.0
    const b = Math.max(-1, Math.min(1, bri - 1));
    parts.push(`eq=brightness=${b.toFixed(4)}:contrast=${con.toFixed(4)}:saturation=${sat.toFixed(4)}`);
  }
  if (Math.abs(hue) > 1e-2) {
    parts.push(`hue=h=${hue.toFixed(2)}`);
  }
  return parts.length > 0 ? parts.join(',') : null;
}

/**
 * Pure planner: builds a native Dual-Silicon Swarm manifest when every visual
 * segment is backed by a local filesystem video clip without browser-only
 * overlays (Pixels generators, Milkdrop, Canvas2D CG/lower-thirds, Cube LUTs).
 *
 * Returns `{ eligible: false, reason }` whenever the timeline requires the
 * browser/WebGPU compositor so callers fall back seamlessly to Wave 1+2.
 */
export function buildNativeSwarmManifest(opts: {
  jobId: string;
  outputPath: string;
  clips: any[];
  mediaPool: any[];
  container: string;
  videoCodec: string;
  audioPath?: string | null;
  audioCodec: string;
  audioBitrate?: string | null;
  width: number;
  height: number;
  fps: number;
  bitrateBps: number;
  tenBit?: boolean;
  proResProfile?: string | null;
  dnxProfile?: string | null;
  hasCubeLut?: boolean;
  sourceMetadata?: GopPlanProfile['sourceMetadata'];
}): { eligible: boolean; reason?: string; manifest?: NativeSwarmManifestDto } {
  if (opts.hasCubeLut) return { eligible: false, reason: 'cube-lut-requires-gpu-compositor' };
  const supportedCodecs = new Set(['h264', 'h265', 'hevc', 'av1', 'prores', 'dnxhr', 'ffv1']);
  const vc = (opts.videoCodec || 'h264').toLowerCase();
  if (!supportedCodecs.has(vc)) return { eligible: false, reason: `unsupported-native-codec:${vc}` };

  const visualClips = (opts.clips || []).filter((c) => {
    if (!c || c.disabled) return false;
    const tid = String(c.trackId || '');
    return /^v\d+$/i.test(tid) || c.kind === 'title' || c.kind === 'subtitle' || tid === 't1' || tid === 'sub';
  });
  if (!visualClips.length) return { eligible: false, reason: 'no-visual-clips' };

  const poolById = new Map<string, any>();
  for (const m of opts.mediaPool || []) if (m?.id) poolById.set(m.id, m);

  const gopCodec: GopPlanProfile['videoCodec'] =
    vc === 'h265' || vc === 'hevc' ? 'h265' : vc === 'av1' ? 'av1' : 'h264';

  const plan = planTimelineGops(opts.clips, opts.mediaPool, {
    width: opts.width,
    height: opts.height,
    fps: opts.fps,
    videoCodec: gopCodec,
    bitrate: opts.bitrateBps,
    sourceMetadata: opts.sourceMetadata,
  });

  const segments: NativeGopSegmentDto[] = [];
  for (const seg of plan.segments) {
    // Compare in the exact same integer rational frame space used by planTimelineGops
    // so non-integer NTSC rates (23.976 / 29.97 / 59.94) never bleed across cut seams!
    const overlapping = visualClips.filter((c) => {
      const f0 = secondsToFrame(c.start || 0, opts.fps);
      const f1 = secondsToFrame((c.start || 0) + (c.duration || 0), opts.fps);
      return f0 < seg.endFrame && f1 > seg.startFrame;
    });
    // Native cut-based direct pipeline handles single-layer local video cuts cleanly.
    // Multi-layer composites, titles/CG, transitions, or Forge FX stay on the WebGPU/Pixels compositor.
    if (overlapping.length !== 1) {
      return { eligible: false, reason: overlapping.length === 0 ? 'timeline-gap' : 'multi-layer-composite' };
    }
    const c = overlapping[0];
    if (c.kind === 'title' || c.kind === 'subtitle' || c.text || c.tGraphic || c.bGraphic || c.cGraphic || c.mGraphic) {
      return { eligible: false, reason: 'title-or-cg-layer' };
    }
    if (c.fx?.trans?.dur > 0.01 && seg.startSec < (c.start || 0) + c.fx.trans.dur) {
      return { eligible: false, reason: 'transition-span' };
    }
    if ((Array.isArray(c.forgeEffects) && c.forgeEffects.some((e: any) => e && e.enabled !== false)) ||
        (Array.isArray(c.effects) && c.effects.some((e: any) => e && e.enabled !== false)) ||
        c.glGrade || (Array.isArray(c.glGrades) && c.glGrades.length > 0) || c.homography || c.reverse || (c.speed && Math.abs(c.speed - 1) > 1e-4)) {
      return { eligible: false, reason: 'complex-gpu-fx' };
    }

    const asset = c.assetId ? poolById.get(c.assetId) : null;
    if (!asset || asset.type !== 'video' || asset.pixels) {
      return { eligible: false, reason: 'non-video-or-pixels-layer' };
    }
    const diskPath = resolveLocalDiskPath(asset);
    if (!diskPath) return { eligible: false, reason: 'remote-or-blob-asset' };

    const srcStart = (c.srcIn || 0) + Math.max(0, seg.startSec - (c.start || 0));
    const filter = buildSimpleGradeFilterGraph(c.grade);
    // Mastering codecs (ProRes / DNxHR / FFV1) always re-encode; H.264/HEVC/AV1 allow pass-through copy.
    const canCopy = seg.mode === 'passthrough' && !filter && !opts.tenBit && (vc === 'h264' || vc === 'h265' || vc === 'hevc' || vc === 'av1');

    segments.push({
      index: seg.index,
      mode: canCopy ? 'passthrough' : 'render',
      sourcePath: diskPath,
      sourceStartSec: Number(srcStart.toFixed(6)),
      durationSec: Number((seg.endSec - seg.startSec).toFixed(6)),
      videoFilterGraph: filter,
      recipeHash: seg.recipeHash,
    });
  }

  return {
    eligible: true,
    manifest: {
      jobId: opts.jobId,
      outputPath: opts.outputPath,
      container: (opts.container || 'mp4').toLowerCase(),
      videoCodec: vc === 'hevc' ? 'h265' : vc,
      audioPath: opts.audioPath || null,
      audioCodec: opts.audioCodec || 'aac',
      audioBitrate: opts.audioBitrate || '256k',
      width: Math.max(2, Math.round(opts.width / 2) * 2),
      height: Math.max(2, Math.round(opts.height / 2) * 2),
      fps: opts.fps || 30,
      bitrateBps: Math.max(500_000, Math.round(opts.bitrateBps || 12_000_000)),
      tenBit: !!opts.tenBit || vc === 'prores' || (vc === 'dnxhr' && /hqx|444/i.test(opts.dnxProfile || '')),
      proResProfile: opts.proResProfile || null,
      dnxProfile: opts.dnxProfile || null,
      segments,
    },
  };
}

/** Query WinUI FabulaHyperRenderService capabilities over the WebView2 native bridge (null on Web). */
export async function probeNativeDesktopHyperRender(): Promise<NativeHyperRenderCapabilitiesDto | null> {
  if (typeof window === 'undefined') return null;
  try {
    const bridge = await import('../../windowsBridgeService');
    const me = bridge.getNativeMediaEngine();
    if (me?.invokeNative) {
      const res = await me.invokeNative('fabula.hyperRender.probe', {});
      if (res && typeof res.available === 'boolean') return res as NativeHyperRenderCapabilitiesDto;
    }
    const host = (window as any).chrome?.webview?.hostObjects?.plajahNative;
    if (host && typeof host.probeFabulaHyperRender === 'function') {
      const raw = await host.probeFabulaHyperRender();
      return typeof raw === 'string' ? JSON.parse(raw) : raw;
    }
  } catch {
    /* not available in this shell build */
  }
  return null;
}

/** Dispatch a Dual-Silicon Swarm manifest to Plajah.WinUI's FabulaHyperRenderService. */
export async function runNativeDesktopSwarmExport(
  manifest: NativeSwarmManifestDto,
  onProgress?: (progress: number, stage: string) => void,
  signal?: AbortSignal,
): Promise<NativeSwarmResultDto | null> {
  if (typeof window === 'undefined') return null;
  const bridge = await import('../../windowsBridgeService');
  const me = bridge.getNativeMediaEngine();
  const host = (window as any).chrome?.webview?.hostObjects?.plajahNative;
  if (!me?.invokeNative && !(host && typeof host.runFabulaHyperRenderSwarm === 'function')) return null;

  let unsub: (() => void) | null = null;
  if (onProgress && typeof (bridge as any).onNativeMessage === 'function') {
    unsub = (bridge as any).onNativeMessage((msg: any) => {
      if (msg?.type === 'FABULA_HYPERRENDER_PROGRESS' && msg?.jobId === manifest.jobId) {
        onProgress(Number(msg.progress || 0), String(msg.stage || 'Native Dual-Silicon Render'));
      }
    });
  }

  const onAbort = () => {
    void cancelNativeDesktopHyperRender(manifest.jobId);
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    if (me?.invokeNative) {
      const res = await me.invokeNative('fabula.hyperRender.runSwarm', manifest);
      return (res as NativeSwarmResultDto) || null;
    }
    const raw = await host.runFabulaHyperRenderSwarm(JSON.stringify(manifest));
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    unsub?.();
  }
}

export async function cancelNativeDesktopHyperRender(jobId: string): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const bridge = await import('../../windowsBridgeService');
    const me = bridge.getNativeMediaEngine();
    if (me?.invokeNative) {
      await me.invokeNative('fabula.hyperRender.cancel', { jobId });
      return;
    }
    const host = (window as any).chrome?.webview?.hostObjects?.plajahNative;
    if (host && typeof host.cancelFabulaHyperRender === 'function') {
      await host.cancelFabulaHyperRender(jobId);
    }
  } catch { /* ignore */ }
}
