// ═══════════════════════════════════════════════════════════════════════════
// Fabula HyperRender — Unified Fast Video Rendering & A/V Sync Engine.
//
// Exports the complete Wave 1 architecture:
//   • Rational Frame- & Sample-Accurate Master Clock (`avClock`)
//   • Streaming Zero-Seek WebCodecs Decoder Pool (`streamVideoPool`)
//   • Multi-Codec Direct Hardware Encoder Selection (`codecSelect`)
//   • Cut-Aligned GOP Planner + Content-Addressed Hashing + Multi-Silicon
//     Topology Detection (`gopPlanner`)
//   • "Render-as-You-Edit" Speculative GOP Cache (`gopCache`)
//   • Smart Bitstream Pass-Through, Lossless GOP Splicing, & Work-Stealing
//     Dual-Silicon GOP Swarm Scheduler (`smartPassthrough`)
//   • Static-Frame Temporal Deduplication Fingerprint (`computeStaticFrameKey`)
// ═══════════════════════════════════════════════════════════════════════════

export * from './avClock';
export * from './codecSelect';
export * from './streamVideoPool';
export * from './gopPlanner';
export * from './gopCache';
export * from './smartPassthrough';
export * from './workerPool';
export * from './nativeDesktopBridge';

import {
  detectRenderSiliconTopology,
  hashCanonicalString,
  type NativeAccelProbeLike,
  type RenderSiliconTopology,
} from './gopPlanner';
import { streamingWebCodecsAvailable } from './streamVideoPool';
import { sharedGopCache, type GopCacheStats } from './gopCache';

export interface HyperRenderRunReport {
  mode: 'passthrough-splice' | 'hybrid-gop-splice' | 'streaming-webcodecs' | 'legacy-fallback';
  totalFrames: number;
  passthroughFrames: number;
  cachedFrames: number;
  renderedFrames: number;
  skippedStaticFrames: number;
  elapsedMs: number;
  effectiveFps: number;
  realtimeMultiplier: number;
  topology: RenderSiliconTopology;
  codec: string;
}

export interface FabulaHyperRenderCapabilities {
  webCodecsStreamingDecode: boolean;
  webGpuZeroCopy: boolean;
  directHevcSupported: boolean;
  directAv1Supported: boolean;
  topology: RenderSiliconTopology;
  cacheStats: GopCacheStats;
}

/**
 * Compute a fast temporal fingerprint for a resolved layer stack when every
 * layer in the frame is static (images, solid colors, un-animated text/titles,
 * or gaps). Returns `null` if ANY layer is time-varying (video, generator,
 * shader, 3D model, flux, milkdrop, active transition, or animated title).
 *
 * When two consecutive frames return the exact same non-null key, the offline
 * renderer reuses the previous composited GPU canvas directly — skipping the
 * entire WebGL/WebGPU render pass for static slides, podcasts, and holds.
 */
export function computeStaticFrameKey(
  layers: any[],
  opts?: { hasShake?: boolean; hasAudioFx?: boolean },
): string | null {
  if (opts?.hasShake || opts?.hasAudioFx) return null;
  if (!layers || layers.length === 0) return 'empty-black';

  const parts: string[] = [];
  for (const layer of layers) {
    if (!layer) continue;
    if (layer.forgeTransition || layer.wipe) return null;
    if (Array.isArray(layer.forgeEffects) && layer.forgeEffects.some((e: any) => e && e.enabled !== false)) return null;
    const clip = layer.clip;
    if (!clip) continue;
    const t = clip.type;
    if (t === 'color') {
      parts.push(`c:${clip.fillColor || ''}:${layer.opacity ?? 1}:${layer.blendMode || 'normal'}`);
    } else if (t === 'media' && clip.mediaType === 'image') {
      parts.push(`img:${clip.mediaUrl || ''}:${layer.opacity ?? 1}:${layer.blendMode || 'normal'}:${JSON.stringify(layer.transform || null)}:${JSON.stringify(layer.grade || null)}:${JSON.stringify(layer.glGrade || null)}:${JSON.stringify(layer.homography || null)}`);
    } else if (t === 'text') {
      parts.push(`txt:${clip.text || ''}:${clip.fillColor || ''}:${layer.opacity ?? 1}`);
    } else if (t === 'title' && !clip.tAnim && !clip.tGraphic && !clip.mGraphic && !clip.cGraphic && !clip.bGraphic) {
      parts.push(`ttl:${clip.text || ''}:${clip.subtitle || ''}:${clip.titleStyle || ''}:${clip.tFont || ''}:${clip.tColor || ''}:${clip.tSize || ''}:${clip.tx ?? ''}:${clip.ty ?? ''}:${layer.opacity ?? 1}`);
    } else {
      // Video, generator, shader, nodegraph, model3d, flux, milkdrop, show, animated graphic → dynamic!
      return null;
    }
  }
  return hashCanonicalString(parts.join('|'));
}

/** Query live hardware & HyperRender capabilities (probing Plajah.WinUI native silicon when present). */
export async function getFabulaHyperRenderCapabilities(): Promise<FabulaHyperRenderCapabilities> {
  let nativeProfile: NativeAccelProbeLike | null = null;
  if (typeof window !== 'undefined') {
    const cached = (window as any).__PLAJAH_WIN_ACCEL_PROFILE__;
    if (cached) {
      nativeProfile = cached;
    } else {
      try {
        const bridge = await import('../../windowsBridgeService');
        if (bridge.isWindowsApp?.() && typeof (bridge as any).getWindowsAccelerationProfile === 'function') {
          nativeProfile = await (bridge as any).getWindowsAccelerationProfile();
          if (nativeProfile) (window as any).__PLAJAH_WIN_ACCEL_PROFILE__ = nativeProfile;
        }
      } catch {
        /* browser mode */
      }
    }
  }

  const topology = detectRenderSiliconTopology({ nativeProfile });
  const webGpuZeroCopy = typeof navigator !== 'undefined' && !!(navigator as any).gpu;

  let directHevcSupported = false;
  let directAv1Supported = false;
  if (typeof VideoEncoder !== 'undefined') {
    try {
      const h = await VideoEncoder.isConfigSupported({
        codec: 'hvc1.1.6.L123.B0',
        width: 1920,
        height: 1080,
        bitrate: 10_000_000,
        framerate: 30,
        hardwareAcceleration: 'prefer-hardware',
        latencyMode: 'realtime',
      });
      directHevcSupported = !!h.supported;
    } catch { /* unsupported */ }
    try {
      const a = await VideoEncoder.isConfigSupported({
        codec: 'av01.0.09M.08',
        width: 1920,
        height: 1080,
        bitrate: 8_000_000,
        framerate: 30,
        hardwareAcceleration: 'prefer-hardware',
        latencyMode: 'realtime',
      });
      directAv1Supported = !!a.supported;
    } catch { /* unsupported */ }
  }

  return {
    webCodecsStreamingDecode: streamingWebCodecsAvailable(),
    webGpuZeroCopy,
    directHevcSupported,
    directAv1Supported,
    topology,
    cacheStats: sharedGopCache.stats(),
  };
}
