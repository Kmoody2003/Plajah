// offlineRenderer.ts — the offline, accelerated, NON-realtime renderer.
//
// Steps the scene timeline frame-by-frame (t = N/fps), and for each frame:
//   • computes the audio spectrum at EXACTLY t from the decoded buffer (OfflineAudio)
//   • renders the active scene's layers through the same GPU Compositor the live
//     engine uses — generators with injected time+audio, media seeked to the frame
//   • encodes the frame (WebCodecs H.264) + muxes the song's audio (AAC)
// Because time and audio are pure functions of the frame index, the output is
// frame/beat/sample-accurate — a traditional editor-style render, not a screen grab.
//
// Renders generator + shader + node-graph + media + color + text/title layers, plus
// MILKDROP (butterchurn driven deterministically from the stored waveform — see
// milkdropDriver), the global color grade, baked-in camera shake, and the music track.

import { Muxer, ArrayBufferTarget, StreamTarget } from 'mp4-muxer';
import { Compositor, LayerInput, ShakeParams } from './compositor';
import { segmentSubject } from '../../../../services/fabula/subjectMatte';
import { estimateDepth, depthRangeCanvas } from '../../../../services/fabula/depthMatte';
import { segmentSam } from '../../../../services/fabula/samMatte';
import { renderModel3d } from './model3d';
import { renderShowFrame } from '../../../../services/slideshow/fabulaShow';
import { renderFlux } from './flux';
import { SILENT_AUDIO } from '../../../../services/fabula/fluxNode';
import { FluxMusicSampler } from '../../../../services/fabula/fluxMusic';
import { MODE_TO_FLUX_SCENE } from '../../types';
import { GeneratorRenderer, hasGenerator, hexToRgb } from './generators';
import { ShaderRenderer } from './shaderRenderer';
import { createMilkdropDriver, MilkdropDriver } from './milkdropDriver';
import { NodeGraphRenderer } from './nodeGraph';
import { AudioTexture } from './audioTexture';
import { OfflineAudio } from './offlineAudio';
import { MusicAnalysis, analysisAt } from './musicAnalysis';
import { AudioDriverSampler } from '../audioDrivers';
import { getTextCanvas } from './textLayer';
import { getTitleCanvas } from './titleLayer';
import { getLowerThirdCanvas } from './lowerThirdLayer';
import { getBroadcastGraphicCanvas, ensureBroadcastGraphic } from './broadcastGraphicLayer';
import { findCgGraphic } from '../../../../services/fabula/cg/cgLibrary';
import { drawCgGraphic, ensureCgFonts, preloadCgImages } from '../../../../services/fabula/cg/cgRender';
import { renderMotionClipFrame, ensureMotionTemplateFonts } from '../../../../services/tela/telaMotionTemplate';
import { findLowerThird } from '../../../../services/fabula/lowerThirdRegistry';
import { materialShaderSource } from '../presets/materialShaders';
import { SceneTimeline, RenderLayer, activeBlockAt, localTime } from '../timeline/sceneTimeline';
import { normalizeVideoFrameRate } from '../../../../services/videoFrameRate';
import type { CubeLutData } from '../../../../services/fabula/cubeLut';
import { getEffect } from '../fx/effects';
import { TextOverlayCache } from '../../../../services/fabula/textOverlay';
import { meshAuxElement } from '../../../../services/fabula/meshTrack';
import {
  frameToMicroseconds,
  frameToSeconds,
} from '../../../../services/fabula/hyperRender/avClock';
import {
  selectHardwareVideoEncoder,
  type HyperVideoCodecId,
} from '../../../../services/fabula/hyperRender/codecSelect';
import {
  StreamingVideoDecoderPool,
  streamingWebCodecsAvailable,
} from '../../../../services/fabula/hyperRender/streamVideoPool';
import { computeStaticFrameKey } from '../../../../services/fabula/hyperRender';
import type { CompiledGopArtifact, EncodedPacketRecord } from '../../../../services/fabula/hyperRender/gopCache';

export interface RenderOptions {
  timeline?: SceneTimeline;              // single-track Pixels path (activeBlockAt)
  /** Multi-track path: return the composited layers (bottom→top) at time t, each
   *  carrying its own `time`. Takes precedence over `timeline`. */
  resolveLayers?: (t: number) => RenderLayer[];
  duration?: number;                     // total seconds (required when using resolveLayers)
  audioBuffer: AudioBuffer | null;
  config: any;            // VisualizationConfig — colorPalette + grade* fields
  width: number;
  height: number;
  fps: number;
  bitrate?: number;
  /** Fast mode: don't WAIT for each video seek to land (draw the nearest decoded
   *  frame). Generators/shaders/text are unaffected (no seeking); media timing is
   *  approximate but the render no longer stalls seconds-per-frame. */
  fast?: boolean;
  /** Precomputed stored analysis — drives the visuals deterministically (and skips
   *  the per-frame FFT). If absent, the song buffer is analyzed on the fly. */
  analysis?: MusicAnalysis;
  onProgress?: (p: number, stage: string) => void;
  signal?: AbortSignal;
  cubeLut?: CubeLutData | null;
  /** Stream the MP4 out as it encodes (fragmented MP4, written strictly in order) instead of
   *  holding it in memory — for feature-length masters. The returned Blob is then empty. */
  sink?: (bytes: Uint8Array) => void | Promise<void>;
  /** Encoder 'quality' latency mode (slower, better) — used for disc masters. */
  quality?: boolean;
  /** Target video codec for direct single-pass hardware WebCodecs encoding (default 'h264'). */
  videoCodec?: HyperVideoCodecId;
  /** Optional shared StreamingVideoDecoderPool (reused across multi-GOP renders to avoid reopening files). */
  videoPool?: StreamingVideoDecoderPool;
  /** Optional frame range (inclusive startFrame, exclusive endFrame) for GOP-chunked / speculative rendering. */
  startFrame?: number;
  endFrame?: number;
  /** Optional GOP recipe hash when compiling a single GOP artifact instead of a full MP4. */
  gopRecipeHash?: string;
}

export interface CompiledGopResult {
  artifact: CompiledGopArtifact;
  skippedStaticFrames: number;
  streamingDecodeFrames: number;
}

// Per-element record of the SOURCE frame currently presented. frameDur is the MINIMUM positive
// delta ever observed between presentations — the only safe estimate of the true source frame
// duration (averaging consecutive deltas OVERESTIMATES it when the render fps is below the
// source fps, which made the skip window too wide and duplicated frames on 60fps clips — the
// "some clips stutter in exports" regression). The skip only engages after 3 measurements and
// only within 60% of that minimum — correctness beats speed here.
const presented = new WeakMap<HTMLVideoElement, { mediaTime: number; frameDur: number; samples: number }>();
/** One reusable canvas per motion-template layer (Ambo slide / scripture clips). */
const motionCanvases = new Map<string, HTMLCanvasElement>();
/** CG graphics whose fonts/images are already loaded for this session. */
const cgPrepared = new Set<string>();

// ── Background-safe pacing ──────────────────────────────────────────────────
// Fabula renders in the background while you work elsewhere — including with its tab or window
// hidden / minimised. Browsers throttle timers in hidden pages (≥1 s, then once a minute) and stop
// requestVideoFrameCallback entirely, which used to freeze a render the moment Fabula lost focus.
// The loop therefore waits on EVENTS (encoder 'dequeue', media 'seeked') and yields through a
// MessageChannel, none of which are throttled.
// Note: a backgrounded WebView / occluded window throttles all of this while still reporting
// document.hidden === false, so nothing below relies on detecting visibility.
const yieldTask = () => new Promise<void>((r) => { const ch = new MessageChannel(); ch.port1.onmessage = () => { ch.port1.close(); r(); }; ch.port2.postMessage(0); });
const yieldToBrowser = yieldTask;
/** Resolve after `ms` using un-throttled ticks (a timer would sleep ≥1 s when backgrounded). */
async function waitMs(ms: number, until?: () => boolean) {
  const end = performance.now() + ms;
  while (performance.now() < end) { if (until?.()) return; await yieldTask(); }
}
/** requestVideoFrameCallback stops firing when the page isn't being painted. Once it misses its
 *  deadline during a render, stop asking for it (renderTimeline resets this per render). */
let frameCallbacksWork = true;
/** Wait for a WebCodecs encoder's queue to fall to `max`, by its dequeue event where supported. */
async function drainEncoder(enc: any, max: number, aborted?: () => boolean) {
  while (enc.encodeQueueSize > max) {
    if (aborted?.()) throw new Error('aborted');
    if ('ondequeue' in enc) {
      // Race a short timer so an encoder that stops emitting can never hang the render.
      await new Promise<void>((r) => { let t: any; const on = () => { clearTimeout(t); r(); }; enc.addEventListener('dequeue', on, { once: true }); t = setTimeout(() => { enc.removeEventListener('dequeue', on); r(); }, 50); });
    } else await yieldTask();
  }
}

function seekVideo(v: HTMLVideoElement, t: number, timeoutMs = 2500): Promise<void> {
  // ALWAYS RESOLVES — never rejects. A paused seek presents exactly ONE frame (the nearest
  // decodable frame ≤ target); that frame IS the seek result and must be used, even when it sits
  // a little before the target. Rejecting on an "imperfect" frame here failed the whole render on
  // essentially every seek — the render-failure regression. We wait for the presentation for
  // accuracy, but if the display/GPU misses the callback we fall through and use what's there.
  return new Promise((resolve) => {
    const target = Math.max(0, Math.min(t, (v.duration || t) - 0.0005));
    // FAST PATH (conservative): target provably inside the frame already presented.
    const cur = presented.get(v);
    if (cur && cur.samples >= 3 && v.readyState >= 2
      && target >= cur.mediaTime - 1e-4 && target < cur.mediaTime + cur.frameDur * 0.6) { resolve(); return; }
    let done = false;
    const settle = () => {
      if (done) return; done = true;
      if (frameCallbacksWork && typeof (v as any).requestVideoFrameCallback === 'function') {
        let fired = false;
        // Cap the present-wait so a missed callback can't stall the render; resolve with
        // whatever frame is on the element (never fail). A miss means the page isn't painting
        // (background / occluded) — later frames then rely on 'seeked' alone.
        void waitMs(300, () => fired).then(() => { if (!fired) { fired = true; frameCallbacksWork = false; resolve(); } });
        (v as any).requestVideoFrameCallback((_now: number, meta: any) => {
          if (meta && typeof meta.mediaTime === 'number') {
            const prev = presented.get(v);
            const delta = prev ? meta.mediaTime - prev.mediaTime : 0;
            const frameDur = prev && delta > 0.001 && delta < 0.5
              ? Math.min(prev.frameDur, delta)          // min-track → true source frame duration
              : (prev?.frameDur ?? 1 / 120);            // pessimistic default until measured
            presented.set(v, { mediaTime: meta.mediaTime, frameDur, samples: (prev?.samples || 0) + (delta > 0.001 ? 1 : 0) });
          }
          if (!fired) { fired = true; resolve(); }
        });
      } else resolve();
    };
    const finish = () => { v.removeEventListener('seeked', finish); clearTimeout(timer); settle(); };
    const timer = setTimeout(finish, timeoutMs); // seek timeout → use current frame, don't fail
    v.addEventListener('seeked', finish);
    try { v.currentTime = target; } catch { finish(); }
  });
}

async function loadMediaEl(url: string, type: 'video' | 'image'): Promise<HTMLVideoElement | HTMLImageElement | null> {
  try {
    if (type === 'image') {
      const img = new Image(); img.crossOrigin = 'anonymous'; img.src = url;
      await img.decode().catch(() => new Promise<void>((r, j) => { img.onload = () => r(); img.onerror = () => j(new Error('img')); }));
      return img;
    }
    const v = document.createElement('video');
    v.crossOrigin = 'anonymous'; v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    // Wait for the clip to be fully buffered (canplaythrough) so per-frame seeks are
    // instant rather than stalling on range fetches — the main render-speed killer.
    await new Promise<void>((res, rej) => {
      let done = false; const ok = () => { if (!done) { done = true; res(); } };
      v.oncanplaythrough = ok;
      v.onloadeddata = () => setTimeout(ok, 1200); // fallback if canplaythrough never fires
      v.onerror = () => { if (!done) { done = true; rej(new Error('video')); } };
      setTimeout(ok, 12000);                       // hard cap so a stuck load can't hang the render
    });
    return v;
  } catch { return null; }
}

/** Render a single GOP frame range into compressed EncodedPacketRecords (for Parallel GOP Swarm & Speculative Cache). */
export async function compileTimelineGop(
  opts: RenderOptions & { startFrame: number; endFrame: number; gopRecipeHash: string },
): Promise<CompiledGopResult | null> {
  let result: CompiledGopResult | null = null;
  await renderTimelineInternal(opts, (compiled) => { result = compiled; });
  return result;
}

/** Render the timeline to an MP4 Blob, or null on failure / unsupported / abort. */
export async function renderTimeline(opts: RenderOptions): Promise<Blob | null> {
  return renderTimelineInternal(opts);
}

async function renderTimelineInternal(
  opts: RenderOptions,
  onGopCompiled?: (compiled: CompiledGopResult) => void,
): Promise<Blob | null> {
  const { timeline, resolveLayers, audioBuffer, config, fast, analysis, onProgress, signal, cubeLut } = opts;
  const fps = normalizeVideoFrameRate(opts.fps) || 30;
  frameCallbacksWork = true; // re-probe each render: the page may be visible again
  const width = Math.max(2, Math.round(opts.width / 2) * 2);
  const height = Math.max(2, Math.round(opts.height / 2) * 2);
  const bitrate = opts.bitrate ?? Math.round(Math.min(24_000_000, Math.max(8_000_000, width * height * fps * 0.12)));

  const requestedCodec: HyperVideoCodecId = opts.videoCodec || 'h264';
  const picked = (await selectHardwareVideoEncoder({
    codecId: requestedCodec,
    width,
    height,
    bitrate,
    fps,
    quality: opts.quality,
  })) || (requestedCodec !== 'h264' ? await selectHardwareVideoEncoder({ codecId: 'h264', width, height, bitrate, fps, quality: opts.quality }) : null);
  if (!picked) { console.warn('[Pixels render] WebCodecs hardware/software video encoder unavailable in this browser'); return null; }
  const { codecString: codec, hardwareAcceleration, muxerCodec } = picked;
  const gopOnlyMode = typeof onGopCompiled === 'function';
  if (hardwareAcceleration !== 'prefer-hardware') console.warn('[Pixels render] no hardware video encoder — falling back to software (slower).');
  const hwStreamActive = streamingWebCodecsAvailable();
  if (!gopOnlyMode) {
    onProgress?.(
      0,
      hardwareAcceleration === 'prefer-hardware'
        ? `HyperRender · GPU HW ${picked.codecId.toUpperCase()}${hwStreamActive ? ' + Streaming NVDEC/QSV' : ''}`
        : `Rendering — SOFTWARE ${picked.codecId.toUpperCase()} encoder (no hw encode on this device)`,
    );
  }

  const durationSec = timeline?.duration ?? opts.duration ?? 0;
  const fullTotal = Math.max(1, Math.ceil(durationSec * fps));
  const frameStart = Math.max(0, Math.min(fullTotal, Math.floor(opts.startFrame ?? 0)));
  const frameEnd = Math.max(frameStart, Math.min(fullTotal, Math.floor(opts.endFrame ?? fullTotal)));
  const total = Math.max(1, frameEnd - frameStart);
  const aborted = () => signal?.aborted;

  // GL stack (offscreen, headless) — same classes the live engine uses.
  const canvas = new OffscreenCanvas(width, height);
  let comp: Compositor;
  try { comp = new Compositor(canvas as any); }
  catch (e) { console.warn('[Pixels render] WebGL2 unavailable:', e); return null; }
  comp.resize(width, height);
  const gen = new GeneratorRenderer(comp.gl, { waitForShaders: true });
  const shaderRend = new ShaderRenderer(comp.gl);
  const graphRend = new NodeGraphRenderer(comp.gl);
  const audioTex = new AudioTexture(comp.gl);
  const offAudio = audioBuffer ? new OfflineAudio(audioBuffer) : null;

  // HyperRender Streaming WebCodecs Video Decoder Pool (zero `<video>.currentTime` seeking!).
  const ownsVideoPool = !opts.videoPool;
  const videoPool = opts.videoPool || (hwStreamActive ? new StreamingVideoDecoderPool(10) : null);
  // Scratch 2D canvas used ONLY when an ML mask (subject/SAM/depth) needs a 2D-canvas image from a VideoFrame.
  let maskFrameCanvas: HTMLCanvasElement | null = null;
  const frameToMaskCanvas = (vf: VideoFrame): HTMLCanvasElement => {
    const fw = Math.max(2, vf.displayWidth || vf.codedWidth || width);
    const fh = Math.max(2, vf.displayHeight || vf.codedHeight || height);
    if (!maskFrameCanvas) maskFrameCanvas = document.createElement('canvas');
    if (maskFrameCanvas.width !== fw || maskFrameCanvas.height !== fh) { maskFrameCanvas.width = fw; maskFrameCanvas.height = fh; }
    const mctx = maskFrameCanvas.getContext('2d');
    if (mctx) { mctx.clearRect(0, 0, fw, fh); mctx.drawImage(vf, 0, 0, fw, fh); }
    return maskFrameCanvas;
  };

  // Legacy fallback media elements (images, or exotic video codecs not supported by WebCodecs VideoDecoder).
  const mediaEls = new Map<string, HTMLVideoElement | HTMLImageElement | null>();
  const getMedia = async (url: string, type: 'video' | 'image') => {
    if (!mediaEls.has(url)) mediaEls.set(url, await loadMediaEl(url, type));
    return mediaEls.get(url) ?? null;
  };
  // Milkdrop (butterchurn) drivers — created lazily per layer, driven deterministically
  // from the stored waveform (no live analyser) so the export is reproducible. Each
  // renders to its own canvas which we composite as an element layer.
  const milkDrivers = new Map<string, MilkdropDriver | null>();
  const milkPreset = new Map<string, string | number>();
  let bcAudioCtx: AudioContext | null = null;
  const getMilkdrop = async (id: string, preset: string | number): Promise<MilkdropDriver | null> => {
    if (!milkDrivers.has(id)) {
      bcAudioCtx = bcAudioCtx || new (window.AudioContext || (window as any).webkitAudioContext)();
      const d = await createMilkdropDriver({ width, height, audioCtx: bcAudioCtx, fps });
      if (d) { d.setPreset(preset); milkPreset.set(id, preset); }
      milkDrivers.set(id, d);
    }
    const d = milkDrivers.get(id) || null;
    if (d && milkPreset.get(id) !== preset) { d.setPreset(preset, 0); milkPreset.set(id, preset); }
    return d;
  };

  // Text-as-input overlays: rasterised once per distinct string, reused across frames.
  const textAux = new TextOverlayCache();
  const gradeCanvases = new Map<string, HTMLCanvasElement>(); // per-layer graded-frame buffers (Fabula color page)
  const colorCanvases = new Map<string, HTMLCanvasElement>();
  const colorEl = (hex: string) => {
    let c = colorCanvases.get(hex);
    if (!c) { c = document.createElement('canvas'); c.width = 4; c.height = 4; const x = c.getContext('2d')!; x.fillStyle = hex; x.fillRect(0, 0, 4, 4); colorCanvases.set(hex, c); }
    return c;
  };

  // Muxer + encoders.
  // Streaming sink: writes queue in order; the frame loop waits if the writer falls behind.
  let pending: Promise<void> = Promise.resolve();
  let queued = 0, written = 0, sinkErr: any = null;
  const sink = opts.sink;
  const enqueue = (data: Uint8Array, position: number) => {
    if (position !== written) { sinkErr = sinkErr || new Error(`master stream wrote out of order (${position} ≠ ${written})`); return; }
    const copy = data.slice(); written += copy.length; queued += copy.length;
    pending = pending.then(() => sink!(copy)).then(() => { queued -= copy.length; }, e => { sinkErr = sinkErr || e; });
  };
  const muxer = gopOnlyMode ? null : new Muxer({
    target: sink ? new StreamTarget({ onData: enqueue, chunked: true, chunkSize: 16 * 1024 * 1024 }) : new ArrayBufferTarget(),
    // mp4-muxer uses this as its exact track timescale. Fractional rates cannot
    // be used as an integer MP4 timescale, so retain its precise 57,600 fallback.
    video: { codec: muxerCodec, width, height, ...(Number.isInteger(fps) ? { frameRate: fps } : {}) },
    ...(audioBuffer ? { audio: { codec: 'aac' as const, numberOfChannels: Math.min(2, audioBuffer.numberOfChannels), sampleRate: audioBuffer.sampleRate } } : {}),
    fastStart: sink ? 'fragmented' : 'in-memory',
  });

  let encErr: any = null;
  let encodedFrameCount = 0;
  const gopPackets: EncodedPacketRecord[] = [];
  let gopDescription: Uint8Array | undefined;
  const videoEnc = new VideoEncoder({
    output: (chunk, meta) => {
      if (gopOnlyMode) {
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        if (!gopDescription && meta?.decoderConfig?.description) {
          const d = meta.decoderConfig.description;
          gopDescription = d instanceof Uint8Array
            ? d.slice()
            : ArrayBuffer.isView(d)
              ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice()
              : new Uint8Array(d as ArrayBuffer).slice();
        }
        gopPackets.push({
          data: bytes,
          type: chunk.type === 'key' ? 'key' : 'delta',
          relTimestampUs: chunk.timestamp,
          durationUs: Math.max(1, chunk.duration || Math.round(1_000_000 / fps)),
        });
      } else {
        muxer!.addVideoChunk(chunk, meta);
      }
      encodedFrameCount++;
    },
    error: (e) => { encErr = e; },
  });
  // realtime = throughput over the default multi-pass 'quality' analysis; prefer-hardware
  // routes to the GPU encoder. Together these are the difference between minutes and an hour.
  videoEnc.configure({ codec, width, height, bitrate, framerate: fps, hardwareAcceleration, latencyMode: opts.quality ? 'quality' : 'realtime' });

  const gopFrames = Math.max(1, Math.round(fps * 2)); // keyframe every 2s
  const palette = (config.colorPalette || []).slice(0, 3).map(hexToRgb);
  const grade = {
    brightness: config.gradeBrightness ?? 1, contrast: config.gradeContrast ?? 1,
    saturation: config.gradeSaturation ?? 1, gamma: config.gradeGamma ?? 1,
  };
  // Camera shake — same drum/intensity model as live, but fed deterministically
  // from the offline FFT so it bakes into the rendered file on the right beats.
  const wantShake = !!config.enableBassShake;
  const shakeInt = config.bassShakeIntensity ?? 1;
  const shakeSampler = new AudioDriverSampler();
  const fluxMusicSamplers=new Map<string,FluxMusicSampler>();
  let shakeAmp = 0;

  try {
    // ── Video pass (HyperRender Streaming Decode + Static-Frame Reuse) ──────
    const renderStartMs = performance.now();
    let lastReport = 0;
    let lastStaticKey: string | null = null;
    let skippedStaticFrames = 0;
    let streamingDecodeFrames = 0;

    for (let localIdx = 0; localIdx < total; localIdx++) {
      if (aborted()) throw new Error('aborted');
      if (encErr) throw encErr;
      const i = frameStart + localIdx;
      const t = frameToSeconds(i, fps);

      let shake: ShakeParams | undefined;
      // Prefer the stored analysis (deterministic, no per-frame FFT); else analyze live.
      const aud = analysis ? analysisAt(analysis, t) : (offAudio ? offAudio.sample(t) : null);
      if (aud) {
        audioTex.updateFromArrays(aud.freq, aud.wave, audioBuffer?.sampleRate || offAudio?.sampleRate || 48_000);
        comp.updateAudio(aud.freq, aud.wave);   // Forge effects + Beat Reactor bindings
        if (wantShake) {
          shakeSampler.updateFromArray(aud.freq, t * 1000, audioBuffer?.sampleRate || offAudio?.sampleRate || 48000);
          const target = shakeSampler.intensity * 0.4 + shakeSampler.density * 0.55;
          shakeAmp = Math.max(shakeAmp * 0.82, target);
          if (shakeSampler.isSnare) shakeAmp = Math.min(1.6, shakeAmp + 0.9);
          if (shakeSampler.isKick)  shakeAmp = Math.min(1.6, shakeAmp + 0.4);
          const amp = shakeAmp * shakeInt;
          if (amp > 0.01) {
            const mag = amp * 14;
            const ang = (Math.random() - 0.5) * amp * 0.015;
            shake = { offX: ((Math.random() - 0.5) * mag) / width, offY: ((Math.random() - 0.5) * mag) / height, sin: Math.sin(ang), cos: Math.cos(ang), scale: 1 + amp * 0.03 };
          }
        }
      }

      // Multi-track resolver wins; else the single-track Pixels timeline (activeBlockAt).
      let layers: RenderLayer[];
      if (resolveLayers) {
        layers = resolveLayers(t);
      } else if (timeline) {
        const block = activeBlockAt(timeline, t);
        const lt = block ? localTime(block, t) : 0;
        layers = block ? block.snapshot.layers.map(l => ({ ...l, time: lt })) : [];
      } else { layers = []; }

      // Temporal Static-Frame Deduplication: if this frame is a static hold identical
      // to the previous frame (slides, titles, stills, gaps), skip compositing and
      // re-encode the already-rendered GPU canvas directly!
      const staticKey = computeStaticFrameKey(layers, { hasShake: !!shake });
      if (staticKey && staticKey === lastStaticKey && localIdx > 0) {
        skippedStaticFrames++;
      } else {
        const inputs: LayerInput[] = [];
        const frameHandles: Array<{ close(): void }> = [];
        try {
          for (const layer of layers) {
            const inputStart = inputs.length;
            const clip = layer.clip;
            const lt = layer.time ?? 0;
            const forgeEffects = await Promise.all(((layer as any).forgeEffects || []).map(async (instance: any) => {
              if (instance.maskUrl) {
                if (instance.maskMediaType === 'video' && videoPool) {
                  const mh = await videoPool.getFrame(instance.maskUrl, `${layer.id}:mask:${instance.id}`, lt, signal);
                  if (mh) {
                    frameHandles.push(mh);
                    instance = { ...instance, maskElement: mh.frame };
                  }
                }
                if (!instance.maskElement) {
                  const maskEl = await getMedia(instance.maskUrl, instance.maskMediaType === 'video' ? 'video' : 'image');
                  if (maskEl instanceof HTMLVideoElement) { const dur = maskEl.duration || 0; const seek = dur > 0 ? lt % dur : lt; if (fast) { try { maskEl.currentTime = seek; } catch { /* */ } } else await seekVideo(maskEl, seek); }
                  instance = { ...instance, maskElement: maskEl };
                }
              }
              const eff = getEffect(instance.effectId);
              if (eff?.auxInput?.kind === 'mesh') {
                return { ...instance, auxElement: meshAuxElement(instance.meshTrack, Math.round(lt * fps)) };
              }
              if (eff?.auxInput?.kind === 'text') {
                return { ...instance, auxElement: textAux.resolve(instance.id, instance.textOverlay, { localT: lt, fps }, width, height) };
              }
              if (!instance.auxUrl) return instance;
              if (instance.auxMediaType === 'video' && videoPool) {
                const ah = await videoPool.getFrame(instance.auxUrl, `${layer.id}:aux:${instance.id}`, lt, signal);
                if (ah) {
                  frameHandles.push(ah);
                  return { ...instance, auxElement: ah.frame };
                }
              }
              const auxElement = await getMedia(instance.auxUrl, instance.auxMediaType === 'video' ? 'video' : 'image');
              if (auxElement instanceof HTMLVideoElement) {
                const dur = auxElement.duration || 0; const seek = dur > 0 ? lt % dur : lt;
                if (fast) { try { auxElement.currentTime = seek; } catch { /* */ } } else await seekVideo(auxElement, seek);
              }
              return { ...instance, auxElement };
            }));
            const opacity = Math.max(0, Math.min(1, (layer.opacity ?? 1) * (clip.opacity ?? 1)));
            if (clip.type === 'generator' && clip.sceneMode && hasGenerator(clip.sceneMode)) {
              const tex = gen.render(layer.id, clip.sceneMode, width, height, { time: lt, audio: audioTex, colors: palette, params: clip.params || [], clock: t });
              inputs.push({ texture: tex, opacity, blendMode: layer.blendMode, transform: layer.transform, homography: (layer as any).homography });
            } else if ((clip as any).type === 'show' && (clip as any).show) {
              const cnv = await renderShowFrame((clip as any).show, width, height, lt);
              if (cnv) inputs.push({ element: cnv, opacity, blendMode: layer.blendMode, transform: layer.transform, homography: (layer as any).homography, grade: (layer as any).glGrade, grades: (layer as any).glGrades, effects: forgeEffects, time: layer.time, wipe: (layer as any).wipe, transition: (layer as any).forgeTransition });
            } else if (clip.type === 'model3d' && (clip.model3dUrl || (clip as any).model3d?.url)) {
              const cnv = await renderModel3d(clip.model3dUrl || (clip as any).model3d.url, (clip as any).model3d || {}, width, height, lt);
              if (cnv) inputs.push({ element: cnv, opacity, blendMode: layer.blendMode, transform: layer.transform, homography: (layer as any).homography, grade: (layer as any).glGrade, grades: (layer as any).glGrades, effects: forgeEffects, time: layer.time, wipe: (layer as any).wipe, transition: (layer as any).forgeTransition });
            } else if ((clip.type === 'flux' && (clip.flux?.scene || clip.fluxScene))||(clip.type==='generator'&&MODE_TO_FLUX_SCENE[clip.sceneMode||''])) {
              const spec = { ...(clip.flux || {}), scene: (clip.type==='generator'?MODE_TO_FLUX_SCENE[clip.sceneMode!]:clip.flux?.scene || clip.fluxScene) as any };
              let music=fluxMusicSamplers.get(layer.id);
              if(!music){music=new FluxMusicSampler();fluxMusicSamplers.set(layer.id,music);}
              const fluxAudio=aud?music.sample(aud.freq,t,audioBuffer?.sampleRate||offAudio?.sampleRate||48000):SILENT_AUDIO;
              const cnv = await renderFlux(spec, width, height, lt, fluxAudio);
              if (cnv) inputs.push({ element: cnv, opacity, blendMode: layer.blendMode, transform: layer.transform, homography: (layer as any).homography, grade: (layer as any).glGrade, grades: (layer as any).glGrades, effects: forgeEffects, time: layer.time, wipe: (layer as any).wipe, transition: (layer as any).forgeTransition });
            } else if (clip.type === 'media' && clip.mediaUrl) {
              const gradeCss = (layer as any).grade as { bri: number; con: number; sat: number; hue: number; warm: number; blur: number } | undefined;
              const isGradeCssNeutral = !gradeCss || (
                (gradeCss.bri == null || Math.abs(gradeCss.bri - 1) < 1e-4) &&
                (gradeCss.con == null || Math.abs(gradeCss.con - 1) < 1e-4) &&
                (gradeCss.sat == null || Math.abs(gradeCss.sat - 1) < 1e-4) &&
                !gradeCss.hue && !gradeCss.warm && !gradeCss.blur
              );
              const applyGrade = (src: HTMLVideoElement | HTMLImageElement | VideoFrame): HTMLCanvasElement | HTMLVideoElement | HTMLImageElement | VideoFrame => {
                if (isGradeCssNeutral || !gradeCss) return src;
                const sw = (src as any).displayWidth || (src as any).codedWidth || (src as HTMLVideoElement).videoWidth || (src as HTMLImageElement).naturalWidth || width;
                const sh = (src as any).displayHeight || (src as any).codedHeight || (src as HTMLVideoElement).videoHeight || (src as HTMLImageElement).naturalHeight || height;
                const gw = Math.min(sw, 4096), gh = Math.round(gw * (sh / Math.max(1, sw)));
                let gc = gradeCanvases.get(layer.id);
                if (!gc || gc.width !== gw || gc.height !== gh) { gc = document.createElement('canvas'); gc.width = gw; gc.height = gh; gradeCanvases.set(layer.id, gc); }
                const g = gc.getContext('2d')!;
                g.imageSmoothingEnabled = true; (g as any).imageSmoothingQuality = 'high';
                g.clearRect(0, 0, gw, gh);
                g.filter = `blur(${gradeCss.blur || 0}px) brightness(${gradeCss.bri}) contrast(${gradeCss.con}) saturate(${gradeCss.sat})${gradeCss.warm ? ` sepia(${Math.min(1, gradeCss.warm)})` : ''}${gradeCss.hue ? ` hue-rotate(${gradeCss.hue}deg)` : ''}`;
                g.drawImage(src as any, 0, 0, gw, gh);
                g.filter = 'none';
                return gc;
              };

              const isVideoMedia = (clip.mediaType ?? 'video') === 'video';
              // HyperRender Fast Path: Zero-seek WebCodecs hardware streaming decode straight to GPU!
              const streamed = isVideoMedia && videoPool
                ? await videoPool.getFrame(clip.mediaUrl, layer.id || 'v1', lt, signal)
                : null;

              if (streamed) {
                streamingDecodeFrames++;
                frameHandles.push(streamed);
                const needsMlMask = forgeEffects.some((inst: any) => inst?.subjectMask || inst?.samMask || inst?.depthMask || (inst?.auxSource === 'depth' && !inst.auxElement));
                if (needsMlMask) {
                  const mlSrc = frameToMaskCanvas(streamed.frame);
                  for (const inst of forgeEffects) if (inst?.subjectMask) inst.maskElement = await segmentSubject(mlSrc, 512, Math.max(2, Math.round(512 * (streamed.height || 9) / (streamed.width || 16))));
                  for (const inst of forgeEffects) if (inst?.samMask) inst.maskElement = await segmentSam(mlSrc, inst.samMask, 512, Math.max(2, Math.round(512 * (streamed.height || 9) / (streamed.width || 16))), inst.samMask.feather);
                  for (const inst of forgeEffects) if (inst?.depthMask) { const d = await estimateDepth(mlSrc, 384, Math.max(2, Math.round(384 * (streamed.height || 9) / (streamed.width || 16)))); inst.maskElement = d ? depthRangeCanvas(d, inst.depthMask.near, inst.depthMask.far, inst.depthMask.feather) : null; }
                  for (const inst of forgeEffects) if (inst?.auxSource === 'depth' && !inst.auxElement) inst.auxElement = await estimateDepth(mlSrc, 384, Math.max(2, Math.round(384 * (streamed.height || 9) / (streamed.width || 16))));
                }
                inputs.push({ element: applyGrade(streamed.frame), opacity, blendMode: layer.blendMode, transform: layer.transform, homography: (layer as any).homography, grade: (layer as any).glGrade, grades: (layer as any).glGrades, effects: forgeEffects, time: layer.time, wipe: (layer as any).wipe, transition: (layer as any).forgeTransition });
              } else {
                const el = await getMedia(clip.mediaUrl, clip.mediaType ?? 'video');
                if (el instanceof HTMLVideoElement) {
                  const dur = el.duration || 0;
                  let st = lt;
                  if (dur > 0) st = st % dur;
                  if (fast) { try { el.currentTime = st; } catch { /* */ } }
                  else await seekVideo(el, st);
                  for (const inst of forgeEffects) if (inst?.subjectMask) inst.maskElement = await segmentSubject(el, 512, Math.max(2, Math.round(512 * (el.videoHeight || 9) / (el.videoWidth || 16))));
                  for (const inst of forgeEffects) if (inst?.samMask) inst.maskElement = await segmentSam(el, inst.samMask, 512, Math.max(2, Math.round(512 * (el.videoHeight || 9) / (el.videoWidth || 16))), inst.samMask.feather);
                  for (const inst of forgeEffects) if (inst?.depthMask) { const d = await estimateDepth(el, 384, Math.max(2, Math.round(384 * (el.videoHeight || 9) / (el.videoWidth || 16)))); inst.maskElement = d ? depthRangeCanvas(d, inst.depthMask.near, inst.depthMask.far, inst.depthMask.feather) : null; }
                  for (const inst of forgeEffects) if (inst?.auxSource === 'depth' && !inst.auxElement) inst.auxElement = await estimateDepth(el, 384, Math.max(2, Math.round(384 * (el.videoHeight || 9) / (el.videoWidth || 16))));
                  inputs.push({ element: applyGrade(el), opacity, blendMode: layer.blendMode, transform: layer.transform, homography: (layer as any).homography, grade: (layer as any).glGrade, grades: (layer as any).glGrades, effects: forgeEffects, time: layer.time, wipe: (layer as any).wipe, transition: (layer as any).forgeTransition });
                } else if (el instanceof HTMLImageElement) {
                  for (const inst of forgeEffects) if (inst?.subjectMask) inst.maskElement = await segmentSubject(el, 512, Math.max(2, Math.round(512 * (el.naturalHeight || 9) / (el.naturalWidth || 16))));
                  for (const inst of forgeEffects) if (inst?.samMask) inst.maskElement = await segmentSam(el, inst.samMask, 512, Math.max(2, Math.round(512 * (el.naturalHeight || 9) / (el.naturalWidth || 16))), inst.samMask.feather);
                  for (const inst of forgeEffects) if (inst?.depthMask) { const d = await estimateDepth(el, 384, Math.max(2, Math.round(384 * (el.naturalHeight || 9) / (el.naturalWidth || 16)))); inst.maskElement = d ? depthRangeCanvas(d, inst.depthMask.near, inst.depthMask.far, inst.depthMask.feather) : null; }
                  for (const inst of forgeEffects) if (inst?.auxSource === 'depth' && !inst.auxElement) inst.auxElement = await estimateDepth(el, 384, Math.max(2, Math.round(384 * (el.naturalHeight || 9) / (el.naturalWidth || 16))));
                  inputs.push({ element: applyGrade(el), opacity, blendMode: layer.blendMode, transform: layer.transform, homography: (layer as any).homography, grade: (layer as any).glGrade, grades: (layer as any).glGrades, effects: forgeEffects, time: layer.time, wipe: (layer as any).wipe, transition: (layer as any).forgeTransition });
                }
              }
            } else if (clip.type === 'color' && clip.fillColor) {
              inputs.push({ element: colorEl(clip.fillColor), opacity, blendMode: layer.blendMode, transform: layer.transform, homography: (layer as any).homography });
            } else if (clip.type === 'text' && clip.text) {
              inputs.push({ element: getTextCanvas(clip.text, clip.fillColor), opacity, blendMode: layer.blendMode, transform: layer.transform, homography: (layer as any).homography });
            } else if (clip.type === 'title' && (clip as any).tGraphic && findLowerThird((clip as any).tGraphic.specId)) {
              const tc = clip as any;
              const spec = findLowerThird(tc.tGraphic.specId)!;
              const fusion = spec.shaderFusion;
              const fusionSource = fusion ? materialShaderSource(fusion.shaderId) : undefined;
              if (fusion && fusionSource) {
                const tex = shaderRend.render(`${layer.id}:fusion`, fusionSource, width, height, { time: layer.time ?? 0, audio: audioTex, params: fusion.params || [] });
                inputs.push({ texture: tex, opacity: opacity * fusion.opacity, blendMode: fusion.blend, transform: layer.transform, homography: (layer as any).homography });
              }
              inputs.push({ element: getLowerThirdCanvas({ spec, ref: tc.tGraphic, title: tc.rawText ?? clip.text ?? '', subtitle: clip.subtitle, tag: tc.tag, t: layer.time ?? 0, duration: tc.tDur ?? Infinity, origin: tc.tx != null && tc.ty != null ? { x: tc.tx, y: tc.ty } : undefined, width, height }), opacity, blendMode: 'normal', transform: layer.transform, homography: (layer as any).homography });
            } else if (clip.type === 'title' && (clip as any).cGraphic) {
              const tc = clip as any;
              const g = findCgGraphic(tc.cGraphic);
              if (g) {
                if (!cgPrepared.has(g.id)) { cgPrepared.add(g.id); await ensureCgFonts(g); await preloadCgImages(g, tc.cGraphic); }
                let cnv = motionCanvases.get(layer.id);
                if (!cnv) { cnv = document.createElement('canvas'); motionCanvases.set(layer.id, cnv); }
                if (cnv.width !== width || cnv.height !== height) { cnv.width = width; cnv.height = height; }
                const cctx = cnv.getContext('2d');
                if (cctx) { cctx.clearRect(0, 0, width, height); drawCgGraphic(cctx, g, layer.time ?? 0, tc.tDur ?? Infinity, width, height, tc.cGraphic, { now: Date.now(), tracking: false }); inputs.push({ element: cnv, opacity, blendMode: 'normal', transform: layer.transform, homography: (layer as any).homography }); }
              }
            } else if (clip.type === 'title' && (clip as any).mGraphic) {
              const tc = clip as any;
              await ensureMotionTemplateFonts(tc.mGraphic);
              let cnv = motionCanvases.get(layer.id);
              if (!cnv) { cnv = document.createElement('canvas'); motionCanvases.set(layer.id, cnv); }
              if (cnv.width !== width || cnv.height !== height) { cnv.width = width; cnv.height = height; }
              const mctx = cnv.getContext('2d');
              if (mctx) { mctx.clearRect(0, 0, width, height); renderMotionClipFrame(mctx, tc.mGraphic, layer.time ?? 0, tc.tDur ?? 5, width, height); inputs.push({ element: cnv, opacity, blendMode: 'normal', transform: layer.transform, homography: (layer as any).homography }); }
            } else if (clip.type === 'title' && (clip as any).bGraphic) {
              const tc = clip as any;
              const texts = { title: tc.rawText ?? clip.text ?? '', subtitle: clip.subtitle };
              await ensureBroadcastGraphic(tc.bGraphic, texts);
              const cnv = getBroadcastGraphicCanvas({ ref: tc.bGraphic, title: texts.title, subtitle: texts.subtitle, t: layer.time ?? 0, duration: tc.tDur ?? Infinity, width, height });
              if (cnv) inputs.push({ element: cnv, opacity, blendMode: 'normal', transform: layer.transform, homography: (layer as any).homography });
            } else if (clip.type === 'title' && clip.text) {
              const tc = clip as any;
              inputs.push({ element: getTitleCanvas(clip.text, clip.subtitle, clip.titleStyle, clip.fillColor, { font: tc.tFont, color: tc.tColor, subColor: tc.tSubColor, size: tc.tSize, x: tc.tx, y: tc.ty }, { anim: tc.tAnim, t: layer.time ?? 0, duration: tc.tDur }), opacity, blendMode: layer.blendMode, transform: layer.transform, homography: (layer as any).homography });
            } else if (clip.type === 'shader' && clip.shaderSrc) {
              const tex = shaderRend.render(layer.id, clip.shaderSrc, width, height, { time: lt, audio: audioTex, params: clip.params || [] });
              inputs.push({ texture: tex, opacity, blendMode: layer.blendMode, transform: layer.transform, homography: (layer as any).homography });
            } else if (clip.type === 'nodegraph' && clip.graph) {
              const tex = graphRend.evaluate(clip.graph, width, height, { time: lt, audio: audioTex, colors: palette });
              if (tex) inputs.push({ texture: tex, opacity, blendMode: layer.blendMode, transform: layer.transform, homography: (layer as any).homography });
            } else if (clip.type === 'milkdrop') {
              const preset = clip.milkdropName ?? clip.milkdropIdx ?? 0;
              const d = await getMilkdrop(layer.id, preset);
              if (d) {
                d.renderFrame(aud ? aud.wave : null);
                inputs.push({ element: d.canvas, opacity, blendMode: layer.blendMode, transform: layer.transform, homography: (layer as any).homography });
              }
            }
            for (let added = inputStart; added < inputs.length; added++) {
              (inputs[added] as any).precomposeGroup = (layer as any).precomposeGroup;
              if ((layer as any).forgeTransition) (inputs[added] as any).transition = (layer as any).forgeTransition;
            }
          }

          // Collapse every marked compound scene to one same-context texture before
          // it enters the two-input transition renderer.
          const finalInputs: LayerInput[] = [];
          for (let inputIndex = 0; inputIndex < inputs.length; inputIndex++) {
            const input = inputs[inputIndex];
            if (!input.precomposeGroup) { finalInputs.push(input); continue; }
            const children: LayerInput[] = [];
            const groupId = input.precomposeGroup; let transition = input.transition;
            while (inputIndex < inputs.length && inputs[inputIndex].precomposeGroup === groupId) {
              const child = { ...inputs[inputIndex], transition: null, precomposeGroup: undefined };
              transition ||= inputs[inputIndex].transition; children.push(child); inputIndex++;
            }
            inputIndex--;
            finalInputs.push({ precompose: children, opacity: 1, blendMode: 'normal', transition });
          }
          comp.render(finalInputs, grade, shake, cubeLut);
        } finally {
          for (const h of frameHandles) h.close();
        }
        lastStaticKey = staticKey;
      }

      const timing = frameToMicroseconds(localIdx, fps);
      const frame = new VideoFrame(canvas as any, timing);
      videoEnc.encode(frame, { keyFrame: localIdx === 0 || (!gopOnlyMode && localIdx % gopFrames === 0) });
      frame.close();

      // Let the encoder pipeline run deep before waiting (more parallelism = faster).
      await drainEncoder(videoEnc, 24, aborted);
      if (sink && queued > 192 * 1024 * 1024) await pending;
      if (sinkErr) throw sinkErr;

      const now = performance.now();
      if (!gopOnlyMode && (localIdx % 24 === 0 || now - lastReport > 500)) {
        lastReport = now;
        const elapsedSec = Math.max(0.05, (now - renderStartMs) / 1000);
        const effFps = Math.round((localIdx + 1) / elapsedSec);
        const rtMult = (effFps / Math.max(1, fps)).toFixed(1);
        const tag = streamingDecodeFrames > 0 ? 'HyperRender HW Stream' : 'Rendering frames';
        onProgress?.(localIdx / total * 0.92, `${tag} · ${effFps} fps (${rtMult}× realtime)`);
        await yieldToBrowser();
      }
    }
    await videoEnc.flush();
    if (encErr) throw encErr;
    if (encodedFrameCount !== total) console.warn(`[Pixels render] encoder emitted ${encodedFrameCount}/${total} frames — delivering anyway.`);
    if (encodedFrameCount < 1) return null;

    // GOP-only compilation mode: return compressed packet artifact for Speculative Cache / Parallel Splicer.
    if (gopOnlyMode) {
      const durUs = Math.round((total / fps) * 1_000_000);
      const artifact: CompiledGopArtifact = {
        recipeHash: opts.gopRecipeHash || `${frameStart}-${frameEnd}`,
        codec,
        width,
        height,
        frameCount: gopPackets.length,
        durationUs: durUs,
        description: gopDescription,
        packets: gopPackets,
        byteSize: gopPackets.reduce((n, p) => n + p.data.byteLength, gopDescription?.byteLength || 0),
        createdAt: Date.now(),
      };
      onGopCompiled!({ artifact, skippedStaticFrames, streamingDecodeFrames });
      return null;
    }

    // ── Audio pass (AAC) ────────────────────────────────────────────────────
    if (audioBuffer && typeof AudioEncoder !== 'undefined' && muxer) {
      onProgress?.(0.94, 'Encoding audio');
      const chs = Math.min(2, audioBuffer.numberOfChannels);
      const sr = audioBuffer.sampleRate;
      let audioErr: any = null;
      const audioEnc = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: (e) => { audioErr = e; } });
      audioEnc.configure({ codec: 'mp4a.40.2', sampleRate: sr, numberOfChannels: chs, bitrate: 192_000 });
      const CH = audioBuffer.getChannelData(0);
      const CH1 = chs > 1 ? audioBuffer.getChannelData(1) : null;
      const BLK = 4096;
      for (let off = 0; off < CH.length; off += BLK) {
        if (audioErr) break;
        const n = Math.min(BLK, CH.length - off);
        const planar = new Float32Array(n * chs);
        planar.set(CH.subarray(off, off + n), 0);
        if (CH1) planar.set(CH1.subarray(off, off + n), n);
        const ad = new AudioData({ format: 'f32-planar', sampleRate: sr, numberOfFrames: n, numberOfChannels: chs, timestamp: Math.round(off / sr * 1e6), data: planar });
        audioEnc.encode(ad); ad.close();
        await drainEncoder(audioEnc, 16);
      }
      await audioEnc.flush();
      audioEnc.close();
      if (audioErr) console.warn('[Pixels render] audio encode failed — video-only output:', audioErr);
    }

    muxer!.finalize();
    if (sink) {
      await pending;
      if (sinkErr) throw sinkErr;
      onProgress?.(1, 'Done');
      return written > 1024 ? new Blob([], { type: 'video/mp4' }) : null;
    }
    const buf = (muxer!.target as ArrayBufferTarget).buffer;
    onProgress?.(1, 'Done');
    if (!buf || buf.byteLength < 1024) return null;
    return new Blob([buf], { type: 'video/mp4' });
  } catch (e) {
    console.warn('[Pixels render] failed:', (e as Error)?.message || e);
    return null;
  } finally {
    try { videoEnc.state !== 'closed' && videoEnc.close(); } catch { /* */ }
    if (ownsVideoPool && videoPool) { try { await videoPool.dispose(); } catch { /* */ } }
    gen.dispose(); shaderRend.dispose(); graphRend.dispose(); audioTex.dispose(); comp.dispose();
    mediaEls.forEach(el => { if (el instanceof HTMLVideoElement) { try { el.pause(); el.removeAttribute('src'); el.load(); } catch { /* */ } } });
    milkDrivers.forEach(d => { try { d?.dispose(); } catch { /* */ } });
    try { bcAudioCtx?.close(); } catch { /* */ }
  }
}
