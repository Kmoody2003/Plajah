// ═══════════════════════════════════════════════════════════════════════════
// gopPlanner — Cut-Aligned GOP Partitioning, Smart Bitstream Pass-Through
// Classification, Content-Addressed GOP Recipe Hashing, and Multi-Silicon
// Encoder Topology Detection for Fabula HyperRender.
//
// Pure & deterministic — shared by live speculative background pre-rendering,
// parallel multi-pipeline offline export, and unit tests.
// ═══════════════════════════════════════════════════════════════════════════

import { frameToSeconds, secondsToFrame, toRationalRate, type RationalRate } from './avClock';

/** Pure grade-identity check (mirrors compositor.isGradeIdentity without pulling WebGL/FX shaders into workers). */
function isInputGradeIdentity(g?: any | null): boolean {
  if (!g) return true;
  if (g.curveLut) return false;
  if (g.qualifier) return false;
  const lift = g.lift ?? g.wheel?.lift;
  const gamma = g.gamma ?? g.wheel?.gamma;
  const gain = g.gain ?? g.wheel?.gain;
  const temp = g.temp ?? g.wheel?.temp;
  const tint = g.tint ?? g.wheel?.tint;
  const v3 = (a?: [number, number, number], d = 0) => !a || (a[0] === d && a[1] === d && a[2] === d);
  return v3(lift, 0) && v3(gamma, 1) && v3(gain, 1)
    && (g.contrast ?? 1) === 1 && (g.sat ?? 1) === 1 && !(g.hue) && !(temp) && !(tint);
}

export type GopMode = 'passthrough' | 'cached' | 'render';

export interface PassthroughDescriptor {
  clipId: string;
  assetId: string;
  sourceUrl: string;
  /** Offset into the source media (seconds) at startFrame. */
  sourceStartSec: number;
  /** Exact duration to copy (seconds). */
  durationSec: number;
}

export interface GopSegment {
  /** Monotonic 0-based segment index along the timeline. */
  index: number;
  /** Inclusive start video frame index on the output timeline. */
  startFrame: number;
  /** Exclusive end video frame index on the output timeline. */
  endFrame: number;
  /** Exact start time in seconds derived from rational frame index. */
  startSec: number;
  /** Exact end time in seconds derived from rational frame index. */
  endSec: number;
  /** Number of output frames in this GOP segment. */
  frameCount: number;
  /** Deterministic content-addressed recipe hash for this exact GOP + render profile. */
  recipeHash: string;
  /** Execution mode determined by planner (+ optional cache lookup). */
  mode: GopMode;
  /** Populated when `mode === 'passthrough'`. */
  passthrough?: PassthroughDescriptor;
  /** True if every overlapping clip is static (image/color/static title) — eligible for fast hold rendering. */
  isStaticSpan: boolean;
  /** Active clip ids touching this GOP (for diagnostics & invalidation). */
  clipIds: string[];
}

export interface GopPlanProfile {
  width: number;
  height: number;
  fps: number | RationalRate;
  videoCodec: 'h264' | 'h265' | 'av1' | 'vp9';
  bitrate: number;
  quality?: boolean;
  /** Target GOP duration in seconds (default 2.0s). Cuts split earlier cleanly. */
  gopDurationSec?: number;
  cubeLutId?: string | null;
  cubeLutStrength?: number;
  /** Optional known source metadata (by assetId or url) for smart pass-through eligibility. */
  sourceMetadata?: Record<string, {
    codec?: string | null;
    width?: number;
    height?: number;
    fps?: number;
    rotation?: number;
  }>;
}

export interface GopPlanSummary {
  segments: GopSegment[];
  totalFrames: number;
  durationSec: number;
  passthroughFrames: number;
  cachedFrames: number;
  renderFrames: number;
  staticFrames: number;
  passthroughRatio: number;
  cacheHitRatio: number;
}

// ── Deterministic 64-bit FNV-1a (two independent 32-bit lanes) for fast, collision-resistant hashes ──

export function hashCanonicalString(input: string): string {
  let h1 = 0x811c9dc5 >>> 0;
  let h2 = 0x01000193 >>> 0;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (c + i) & 0xffff;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  h1 ^= h1 >>> 16; h1 = Math.imul(h1, 0x7feb352d) >>> 0; h1 ^= h1 >>> 15;
  h2 ^= h2 >>> 13; h2 = Math.imul(h2, 0xc2b2ae35) >>> 0; h2 ^= h2 >>> 16;
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

function stableSerialize(val: unknown): string {
  if (val === null || val === undefined) return 'null';
  const t = typeof val;
  if (t === 'number') return Number.isFinite(val as number) ? Number((val as number).toFixed(5)).toString() : '0';
  if (t === 'boolean' || t === 'string') return JSON.stringify(val);
  if (Array.isArray(val)) return '[' + val.map(stableSerialize).join(',') + ']';
  if (t === 'object') {
    const obj = val as Record<string, unknown>;
    const keys = Object.keys(obj).sort();
    const parts: string[] = [];
    for (const k of keys) {
      const v = obj[k];
      if (v === undefined || typeof v === 'function') continue;
      parts.push(JSON.stringify(k) + ':' + stableSerialize(v));
    }
    return '{' + parts.join(',') + '}';
  }
  return 'null';
}

function isNeutralSimpleGrade(g: any): boolean {
  if (!g) return true;
  return (
    (g.bri == null || Math.abs(g.bri - 1) < 1e-4) &&
    (g.con == null || Math.abs(g.con - 1) < 1e-4) &&
    (g.sat == null || Math.abs(g.sat - 1) < 1e-4) &&
    (!g.hue || Math.abs(g.hue) < 1e-4) &&
    (!g.warm || Math.abs(g.warm) < 1e-4) &&
    (!g.blur || Math.abs(g.blur) < 1e-4)
  );
}

function isNeutralTransform(tf: any): boolean {
  if (!tf) return true;
  return (
    (!tf.x || Math.abs(tf.x) < 1e-4) &&
    (!tf.y || Math.abs(tf.y) < 1e-4) &&
    (tf.scale == null || Math.abs(tf.scale - 1) < 1e-4) &&
    (!tf.rot || Math.abs(tf.rot) < 1e-4)
  );
}

function clipHasActiveFxOrGrade(clip: any, segStart: number, segEnd: number): boolean {
  if (!clip) return false;
  if (clip.opacity != null && clip.opacity < 0.999) return true;
  if (clip.blendMode && clip.blendMode !== 'normal') return true;
  if (!isNeutralTransform(clip.transform || clip.fx?.transform)) return true;
  if (clip.homography || clip.planarTrack || clip.stabilize) return true;
  if (!isNeutralSimpleGrade(clip.grade)) return true;
  if (clip.glGrade && !isInputGradeIdentity(clip.glGrade)) return true;
  if (Array.isArray(clip.glGrades) && clip.glGrades.some((g: any) => !isInputGradeIdentity(g))) return true;
  if (Array.isArray(clip.forgeEffects) && clip.forgeEffects.some((e: any) => e && e.enabled !== false)) return true;
  if (Array.isArray(clip.effects) && clip.effects.some((e: any) => e && e.enabled !== false)) return true;
  if (clip.speed != null && Math.abs(clip.speed - 1) > 1e-4) return true;
  if (clip.reverse) return true;
  if (clip.keyframes && Object.keys(clip.keyframes).length > 0) return true;
  // Incoming transition covers [clip.start, clip.start + trans.dur]
  const transDur = clip.fx?.trans?.dur || 0;
  if (transDur > 0.01 && segStart < clip.start + transDur - 1e-4) return true;
  // Video fade-in / fade-out
  const fadeIn = clip.fx?.fadeIn || 0;
  const fadeOut = clip.fx?.fadeOut || 0;
  if (fadeIn > 0.01 && segStart < clip.start + fadeIn - 1e-4) return true;
  if (fadeOut > 0.01 && segEnd > clip.start + clip.duration - fadeOut + 1e-4) return true;
  return false;
}

function codecMatchesTarget(sourceCodec: string | null | undefined, target: GopPlanProfile['videoCodec']): boolean {
  if (!sourceCodec) return false;
  const c = sourceCodec.toLowerCase();
  if (target === 'h264') return c === 'avc' || c === 'h264' || c.startsWith('avc1');
  if (target === 'h265') return c === 'hevc' || c === 'h265' || c.startsWith('hvc1') || c.startsWith('hev1');
  if (target === 'av1') return c === 'av1' || c.startsWith('av01');
  if (target === 'vp9') return c === 'vp9' || c.startsWith('vp09');
  return false;
}

/**
 * Partition a Fabula timeline into cut-aligned, content-addressed GOP segments.
 *
 * Cuts, overlay entries/exits, and transition boundaries force clean GOP boundaries so:
 *   1. Editing clip #14 only invalidates the GOPs touching clip #14 — every other GOP stays cache-hot.
 *   2. Straight, unmodified video spans become eligible for zero-render bitstream pass-through.
 *   3. Dirty GOPs can be dispatched in parallel across multi-worker / multi-silicon encoders.
 */
export function planTimelineGops(
  clips: any[],
  mediaPool: any[],
  profile: GopPlanProfile,
  opts?: {
    durationSec?: number;
    hasCachedGop?: (recipeHash: string) => boolean;
  },
): GopPlanSummary {
  const rate = toRationalRate(profile.fps);
  const fpsVal = rate.num / rate.den;
  const gopDur = Math.max(0.5, Math.min(8, profile.gopDurationSec ?? 2.0));
  const maxGopFrames = Math.max(1, Math.round(fpsVal * gopDur));

  const visualClips = (clips || []).filter((c) => {
    if (!c || c.disabled) return false;
    const tid = String(c.trackId || '');
    return /^v\d+$/i.test(tid) || c.kind === 'title' || c.kind === 'subtitle' || tid === 't1' || tid === 'sub';
  });

  const computedEnd = visualClips.reduce((m, c) => Math.max(m, (c.start || 0) + (c.duration || 0)), 0);
  const allEnd = (clips || []).reduce((m, c) => (!c || c.disabled ? m : Math.max(m, (c.start || 0) + (c.duration || 0))), 0);
  const durationSec = Math.max(0, opts?.durationSec ?? Math.max(computedEnd, allEnd));
  const totalFrames = Math.max(1, secondsToFrame(durationSec, rate));
  const poolById = new Map<string, any>();
  for (const m of mediaPool || []) if (m?.id) poolById.set(m.id, m);

  // Collect exact cut/transition/overlay boundaries in integer frame coordinates.
  const boundarySet = new Set<number>([0, totalFrames]);
  for (const c of visualClips) {
    const f0 = Math.max(0, Math.min(totalFrames, secondsToFrame(c.start || 0, rate)));
    const f1 = Math.max(0, Math.min(totalFrames, secondsToFrame((c.start || 0) + (c.duration || 0), rate)));
    boundarySet.add(f0);
    boundarySet.add(f1);
    const transDur = c.fx?.trans?.dur || 0;
    if (transDur > 0.01) {
      boundarySet.add(Math.max(f0, Math.min(f1, secondsToFrame((c.start || 0) + transDur, rate))));
    }
    const fadeIn = c.fx?.fadeIn || 0;
    if (fadeIn > 0.01) boundarySet.add(Math.max(f0, Math.min(f1, secondsToFrame((c.start || 0) + fadeIn, rate))));
    const fadeOut = c.fx?.fadeOut || 0;
    if (fadeOut > 0.01) boundarySet.add(Math.max(f0, Math.min(f1, secondsToFrame((c.start || 0) + (c.duration || 0) - fadeOut, rate))));
  }

  const cuts = [...boundarySet].sort((a, b) => a - b);
  const rawRanges: Array<{ startFrame: number; endFrame: number }> = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    let f = cuts[i];
    const end = cuts[i + 1];
    while (f < end) {
      const next = Math.min(end, f + maxGopFrames);
      rawRanges.push({ startFrame: f, endFrame: next });
      f = next;
    }
  }

  const profileKey = stableSerialize({
    w: profile.width,
    h: profile.height,
    fpsNum: rate.num,
    fpsDen: rate.den,
    codec: profile.videoCodec,
    bitrate: profile.bitrate,
    quality: !!profile.quality,
    lut: profile.cubeLutId || null,
    lutStr: profile.cubeLutId ? (profile.cubeLutStrength ?? 1) : 0,
  });

  const segments: GopSegment[] = [];
  let passthroughFrames = 0;
  let cachedFrames = 0;
  let renderFrames = 0;
  let staticFrames = 0;

  rawRanges.forEach((range, index) => {
    const startSec = frameToSeconds(range.startFrame, rate);
    const endSec = frameToSeconds(range.endFrame, rate);
    const frameCount = range.endFrame - range.startFrame;

    // Active visual clips overlapping this segment (strict interior test avoids boundary bleed).
    const active = visualClips
      .filter((c) => {
        const c0 = c.start || 0;
        const c1 = c0 + (c.duration || 0);
        return c0 < endSec - 1e-5 && c1 > startSec + 1e-5;
      })
      .sort((a, b) => String(a.trackId || '').localeCompare(String(b.trackId || '')) || String(a.id || '').localeCompare(String(b.id || '')));

    // Build canonical recipe payload strictly relative to this GOP's local slice so moving
    // unrelated earlier/later clips or edits elsewhere NEVER alters this GOP's hash!
    const layerRecipes = active.map((c) => {
      const asset = c.assetId ? poolById.get(c.assetId) : null;
      const localOffset = Math.max(0, startSec - (c.start || 0)) + (c.srcIn || 0);
      return {
        trackId: c.trackId || 'v1',
        kind: c.kind || asset?.type || 'video',
        assetKey: asset?.contentHash || asset?.id || asset?.url || c.assetId || null,
        localOffset: Number(localOffset.toFixed(5)),
        dur: Number((endSec - startSec).toFixed(5)),
        opacity: c.opacity ?? 1,
        blendMode: c.blendMode || 'normal',
        transform: c.transform || c.fx?.transform || null,
        grade: c.grade || null,
        glGrade: c.glGrade || null,
        glGrades: c.glGrades || null,
        fx: c.fx || null,
        forgeEffects: c.forgeEffects || null,
        effects: c.effects || null,
        text: c.text || null,
        subtitle: c.subtitle || null,
        titleStyle: c.titleStyle || null,
        tGraphic: c.tGraphic || null,
        bGraphic: c.bGraphic || null,
        cGraphic: c.cGraphic || null,
        mGraphic: c.mGraphic || null,
        speed: c.speed ?? 1,
        reverse: !!c.reverse,
        homography: c.homography || null,
        pixels: asset?.pixels ? hashCanonicalString(stableSerialize(asset.pixels)) : null,
      };
    });

    const recipeHash = hashCanonicalString(
      `${profileKey}|frames:${frameCount}|layers:${stableSerialize(layerRecipes)}`,
    );

    // Determine whether this GOP is completely static (still image / color / un-animated title / gap).
    const isStaticSpan =
      active.length === 0 ||
      active.every((c) => {
        const asset = c.assetId ? poolById.get(c.assetId) : null;
        const isStill = asset?.type === 'image' || asset?.type === 'graphic' || c.kind === 'color';
        const isStaticTitle = (c.kind === 'title' || c.kind === 'subtitle') && !c.tAnim && !c.tDynamic && !c.tGraphic && !c.mGraphic && !c.cGraphic;
        return (isStill || isStaticTitle) && !clipHasActiveFxOrGrade(c, startSec, endSec);
      });

    // Check Smart Bitstream Pass-Through ("Zero-Render Cut"):
    // Eligible iff: no global cube LUT, exactly 1 active video clip, no active grade/FX/overlay/transform,
    // and source metadata confirms matching codec + resolution + frame rate + zero rotation.
    let passthrough: PassthroughDescriptor | undefined;
    if (!profile.cubeLutId && active.length === 1) {
      const only = active[0];
      const asset = only.assetId ? poolById.get(only.assetId) : null;
      if (asset?.type === 'video' && asset.url && !asset.pixels && !clipHasActiveFxOrGrade(only, startSec, endSec)) {
        const meta = profile.sourceMetadata?.[asset.id] || profile.sourceMetadata?.[asset.url];
        if (meta) {
          const sameCodec = codecMatchesTarget(meta.codec, profile.videoCodec);
          const sameSize = meta.width === profile.width && meta.height === profile.height;
          const sameFps = !meta.fps || Math.abs(meta.fps - fpsVal) / fpsVal <= 0.015;
          const noRot = !meta.rotation;
          if (sameCodec && sameSize && sameFps && noRot) {
            passthrough = {
              clipId: only.id,
              assetId: asset.id,
              sourceUrl: asset.url,
              sourceStartSec: (only.srcIn || 0) + Math.max(0, startSec - (only.start || 0)),
              durationSec: endSec - startSec,
            };
          }
        }
      }
    }

    let mode: GopMode = 'render';
    if (passthrough) {
      mode = 'passthrough';
      passthroughFrames += frameCount;
    } else if (opts?.hasCachedGop?.(recipeHash)) {
      mode = 'cached';
      cachedFrames += frameCount;
    } else {
      renderFrames += frameCount;
    }
    if (isStaticSpan) staticFrames += frameCount;

    segments.push({
      index,
      startFrame: range.startFrame,
      endFrame: range.endFrame,
      startSec,
      endSec,
      frameCount,
      recipeHash,
      mode,
      passthrough,
      isStaticSpan,
      clipIds: active.map((c) => String(c.id || '')).filter(Boolean),
    });
  });

  return {
    segments,
    totalFrames,
    durationSec,
    passthroughFrames,
    cachedFrames,
    renderFrames,
    staticFrames,
    passthroughRatio: totalFrames > 0 ? passthroughFrames / totalFrames : 0,
    cacheHitRatio: totalFrames > 0 ? cachedFrames / totalFrames : 0,
  };
}

// ── Multi-Silicon Hardware Encoder Topology Detection ────────────────────────

export interface SiliconEncoderSlot {
  id: string;
  vendor: 'nvidia' | 'intel' | 'amd' | 'apple' | 'qualcomm' | 'webcodecs';
  backend: 'nvenc' | 'qsv' | 'amf' | 'videotoolbox' | 'mft' | 'webcodecs-worker';
  label: string;
  /** Relative throughput weight used by the adaptive work-stealing scheduler. */
  weight: number;
}

export interface RenderSiliconTopology {
  mode: 'dual-silicon-swarm' | 'multi-worker-webcodecs' | 'single-pipeline';
  slots: SiliconEncoderSlot[];
  recommendedConcurrency: number;
  summary: string;
}

export interface NativeAccelProbeLike {
  gpu?: { adapterName?: string; vendorName?: string; dedicatedVramMb?: number };
  video?: { nvenc?: boolean; nvdec?: boolean; qsv?: boolean; quickSync?: boolean; oneVpl?: boolean; qualcommMft?: boolean; isArm64?: boolean };
  hardware?: { nvidiaDriver?: boolean; oneVpl?: boolean; isArm64?: boolean; isQualcomm?: boolean };
}

/**
 * Compute the optimal parallel encoding topology from hardware capabilities.
 *
 * On hybrid Windows PCs (NVIDIA RTX + Intel QuickSync iGPU), schedules GOP chunks
 * across BOTH NVENC (1–2 sessions) AND Intel QSV simultaneously — unlocking the
 * dormant iGPU media engine alongside the discrete GPU.
 */
export function detectRenderSiliconTopology(opts?: {
  nativeProfile?: NativeAccelProbeLike | null;
  hardwareConcurrency?: number;
  userAgent?: string;
}): RenderSiliconTopology {
  const cores = opts?.hardwareConcurrency ?? (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4);
  const ua = opts?.userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const slots: SiliconEncoderSlot[] = [];
  const np = opts?.nativeProfile;

  if (np?.video) {
    const hasNvenc = !!(np.video.nvenc || np.hardware?.nvidiaDriver);
    const hasQsv = !!(np.video.qsv || np.video.quickSync || np.video.oneVpl || np.hardware?.oneVpl);
    const gpuName = (np.gpu?.adapterName || '').toLowerCase();
    const isDualNvenc = /rtx\s*(4070\s*ti|4080|4090|5070|5080|5090|a5000|a6000|6000\s*ada|5000\s*ada)/i.test(gpuName);

    if (hasNvenc) {
      slots.push({ id: 'nvenc-0', vendor: 'nvidia', backend: 'nvenc', label: 'NVIDIA NVENC #1', weight: 1.8 });
      if (isDualNvenc) {
        slots.push({ id: 'nvenc-1', vendor: 'nvidia', backend: 'nvenc', label: 'NVIDIA NVENC #2', weight: 1.8 });
      }
    }
    if (hasQsv) {
      slots.push({ id: 'qsv-0', vendor: 'intel', backend: 'qsv', label: 'Intel QuickSync (OneVPL)', weight: 1.3 });
    }
    if (np.video.qualcommMft || np.hardware?.isQualcomm) {
      slots.push({ id: 'qcom-0', vendor: 'qualcomm', backend: 'mft', label: 'Qualcomm Adreno MFT', weight: 1.2 });
    }
    if (!slots.length && gpuName.includes('radeon')) {
      slots.push({ id: 'amf-0', vendor: 'amd', backend: 'amf', label: 'AMD AMF', weight: 1.5 });
    }
  }

  if (slots.length >= 2) {
    return {
      mode: 'dual-silicon-swarm',
      slots,
      recommendedConcurrency: slots.length,
      summary: `Dual-Silicon Swarm (${slots.map((s) => s.label).join(' + ')})`,
    };
  }

  // Browser / macOS / Apple Silicon multi-engine WebCodecs parallel worker pool
  const isAppleSilicon = /Macintosh|Mac OS X/i.test(ua) && cores >= 8;
  const workerCount = isAppleSilicon ? Math.min(4, Math.max(2, Math.floor(cores / 4))) : cores >= 8 ? 2 : 1;
  if (slots.length === 0) {
    for (let i = 0; i < workerCount; i++) {
      slots.push({
        id: `webcodecs-${i}`,
        vendor: isAppleSilicon ? 'apple' : 'webcodecs',
        backend: isAppleSilicon ? 'videotoolbox' : 'webcodecs-worker',
        label: isAppleSilicon ? `Apple Media Engine #${i + 1}` : `WebCodecs Hardware Pipeline #${i + 1}`,
        weight: 1.0,
      });
    }
  }

  return {
    mode: slots.length > 1 ? 'multi-worker-webcodecs' : 'single-pipeline',
    slots,
    recommendedConcurrency: slots.length,
    summary: slots.length > 1 ? `${slots.length}× Parallel Hardware Pipelines` : slots[0].label,
  };
}
