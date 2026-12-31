/**
 * renderShot.ts — Plajah Render Cinema (`plajah.cinema/1`) Shot-to-Video Engine.
 *
 * Unifies Argilla 3D Shots, Character Rigger turntables, and Fabula/Pixels video encoding:
 *   • Probes active silicon (Qualcomm Snapdragon Adreno+Hexagon, Desktop RTX+QSV, Apple, Browser)
 *   • Renders keyframes at adaptive internal resolution + crisp upscale into the output frame
 *   • Runs Predictive Motion-Vector Frame Synthesis (`planPredictiveKeyframes` + `synthesizePredictiveFrame`)
 *     for 2×–3× real-world speedup with cut-safe guard & zero ghosting
 *   • Applies Filmic Post (AgX/ACES roll-off, 180° shutter motion blur, highlight halation, bokeh
 *     vignette, deterministic 35mm organic grain — Rule 4 reproducible!)
 *   • Deterministically steps animated crowds/rigs via `onFrameStep(frameIndex, dt)` before encoding
 *     directly to hardware MP4/WebM via Mediabunny / WebCodecs!
 */

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { cameraAt, type Shot } from './shot';
import { pickVideoCodec } from '../../anima/exportAnima';
import {
  CINEMA_RENDER_PRESETS,
  applyFilmicPostPass,
  createCinemaRenderJob,
  planPredictiveKeyframes,
  synthesizePredictiveFrame,
  type CameraMotionSample,
  type CinemaPresetId,
} from '../../../playkit/render/cinema';
import { probeActiveCinemaSilicon } from '../../render/androidSiliconBridge';

export class RenderCancelled extends Error {
  constructor() { super('Render cancelled'); }
}

export interface RenderShotOptions {
  presetId?: CinemaPresetId;
  width?: number;
  height?: number;
  fps?: number;
  seed?: number;
  /** Override predictive intermediate frame synthesis (default from preset). */
  predictive?: boolean;
  /** Apply AgX/ACES filmic post, 180° shutter motion blur, halation & 35mm grain (default true). */
  filmicPost?: boolean;
  onProgress?: (done: number, total: number, detail?: string) => void;
  signal?: AbortSignal;
  /** Called before and after the render so the room can hide its gizmos. */
  prepare?: (rendering: boolean) => void;
  /** Optional deterministic per-frame hook (e.g. step Argilla's `PlajahCrowdSimulation` or rig pose). */
  onFrameStep?: (frameIndex: number, timeSec: number, dtSec: number) => void;
}

export interface RenderedShot {
  blob: Blob;
  mime: string;
  width: number;
  height: number;
  fps: number;
  seconds: number;
  cinema?: {
    presetId: CinemaPresetId;
    siliconLabel: string;
    keyframesRendered: number;
    framesSynthesized: number;
    elapsedMs: number;
    effectiveFps: number;
    realtimeMultiplier: number;
  };
}

/**
 * Render an Argilla / Character Rigger `Shot` through Plajah Render Cinema into MP4 (H.264) or WebM.
 */
export async function renderShot(scene: THREE.Scene, shot: Shot, o: RenderShotOptions = {}): Promise<RenderedShot> {
  if (!shot.camera.length) throw new Error('Give the shot a camera move first.');
  const tStart = performance.now();
  const presetId: CinemaPresetId = o.presetId ?? 'filmic-24';
  const preset = CINEMA_RENDER_PRESETS[presetId];
  const { profile: silicon } = await probeActiveCinemaSilicon();

  const fps = o.fps ?? shot.fps ?? preset.defaultFps;
  const job = createCinemaRenderJob({
    title: shot.title || 'Plajah 3D Shot',
    sourceFormat: '3d-scene',
    presetId,
    width: o.width ?? preset.defaultWidth,
    height: o.height ?? preset.defaultHeight,
    fps,
    durationSec: shot.seconds,
    seed: o.seed ?? 20260417,
    internalScale: Math.min(preset.internalRenderScale, Math.max(0.55, silicon.recommendedInternalScale + 0.08)),
    predictive: o.predictive !== undefined
      ? { enabled: o.predictive, maxKeyframeStride: o.predictive ? Math.max(2, preset.predictive.maxKeyframeStride) as 1 | 2 | 3 : 1 }
      : undefined,
  });

  const { width, height, internalWidth, internalHeight, totalFrames } = job;
  const { Output, BufferTarget, WebMOutputFormat, Mp4OutputFormat, CanvasSource, QUALITY_HIGH } = await import('mediabunny');
  let format: 'mp4' | 'webm' = 'mp4';
  let codec = await pickVideoCodec('mp4', width, height);
  if (!codec) { format = 'webm'; codec = await pickVideoCodec('webm', width, height); }
  if (!codec) throw new Error("This browser can't encode video. Open Plajah 3D in the Plajah desktop app.");

  // Plan adaptive predictive keyframes across the camera trajectory
  const camSamples: CameraMotionSample[] = [];
  for (let i = 0; i < totalFrames; i++) {
    const at = cameraAt(shot.camera, i / fps)!;
    camSamples.push({ frameIndex: i, position: at.position, target: at.target, fovDeg: at.fov });
  }
  const schedule = planPredictiveKeyframes(camSamples, job.predictive);

  // Internal render canvas (silicon-scaled for 2× mobile/midrange throughput) + Output presentation canvas
  const renderCanvas = document.createElement('canvas');
  renderCanvas.width = internalWidth;
  renderCanvas.height = internalHeight;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true })!;
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';

  const renderer = new THREE.WebGLRenderer({ canvas: renderCanvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(internalWidth, internalHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = job.look.exposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const camera = new THREE.PerspectiveCamera(38, width / height, 0.01, 1000);

  // The room's reflection map lives in the room's GL context; this renderer needs its own or metal goes black.
  const roomEnvironment = scene.environment;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = roomEnvironment ? pmrem.fromScene(new RoomEnvironment(), 0.04).texture : null;
  pmrem.dispose();

  const target = new BufferTarget();
  const output = new Output({
    format: format === 'webm' ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: 'in-memory' }),
    target,
  });
  const source = new CanvasSource(outCanvas, { codec, bitrate: QUALITY_HIGH, keyFrameInterval: 2 });
  output.addVideoTrack(source, { frameRate: fps });

  const useFilmicPost = o.filmicPost !== false;
  const needPixelBuffers = schedule.synthesizedCount > 0 || useFilmicPost;
  const scratchCanvas = needPixelBuffers ? document.createElement('canvas') : null;
  let scratchCtx: CanvasRenderingContext2D | null = null;
  if (scratchCanvas) {
    scratchCanvas.width = internalWidth;
    scratchCanvas.height = internalHeight;
    scratchCtx = scratchCanvas.getContext('2d', { willReadFrequently: true });
  }

  let lastSteppedFrame = -1;
  const advanceSceneToFrame = (frameIdx: number) => {
    if (!o.onFrameStep) return;
    while (lastSteppedFrame < frameIdx) {
      lastSteppedFrame++;
      o.onFrameStep(lastSteppedFrame, lastSteppedFrame / fps, 1 / fps);
    }
  };

  // Render a true shaded keyframe at `internalWidth × internalHeight` and return its RGBA pixels when needed.
  const renderKeyframePixels = (frameIdx: number): Uint8ClampedArray | null => {
    advanceSceneToFrame(frameIdx);
    const s = camSamples[frameIdx];
    camera.position.set(...s.position);
    camera.fov = s.fovDeg;
    camera.updateProjectionMatrix();
    camera.lookAt(...s.target);
    renderer.render(scene, camera);
    if (!scratchCtx) return null;
    scratchCtx.drawImage(renderCanvas, 0, 0, internalWidth, internalHeight);
    return scratchCtx.getImageData(0, 0, internalWidth, internalHeight).data;
  };

  const presentRgbaToOutput = (rgba: Uint8ClampedArray, frameIdx: number, flowNorm: [number, number]) => {
    if (!scratchCanvas || !scratchCtx) return;
    const processed = useFilmicPost
      ? applyFilmicPostPass(rgba, internalWidth, internalHeight, job.look, {
          frameIndex: frameIdx,
          seed: job.seed,
          motionVecPx: [flowNorm[0] * internalWidth, flowNorm[1] * internalHeight],
        })
      : rgba;
    const img = new ImageData(new Uint8ClampedArray(processed.buffer, processed.byteOffset, processed.byteLength), internalWidth, internalHeight);
    scratchCtx.putImageData(img, 0, 0);
    outCtx.drawImage(scratchCanvas, 0, 0, width, height);
  };

  o.prepare?.(true);
  if (environment) scene.environment = environment;
  await output.start();

  // Streaming sliding keyframe cache (holds at most 2 keyframes in RAM — mobile-safe!)
  const keyCache = new Map<number, Uint8ClampedArray>();
  let keyframesRendered = 0;
  let framesSynthesized = 0;

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (o.signal?.aborted) throw new RenderCancelled();
      const entry = schedule.entries[i];

      if (entry.kind === 'keyframe') {
        let px = keyCache.get(i);
        if (!px) {
          const rendered = renderKeyframePixels(i);
          keyframesRendered++;
          if (rendered) {
            px = rendered;
            keyCache.set(i, px);
          }
        }
        if (px && needPixelBuffers) {
          presentRgbaToOutput(px, i, entry.cameraFlowNorm);
        } else {
          outCtx.drawImage(renderCanvas, 0, 0, width, height);
        }
        // Evict any earlier keyframes no longer needed
        for (const k of [...keyCache.keys()]) {
          if (k < i) keyCache.delete(k);
        }
      } else {
        // Synthesize intermediate frame from bracketing keyframes A & B (predictive 2×–3× speed boost!)
        let pxA = keyCache.get(entry.prevKeyFrame);
        if (!pxA) {
          const renderedA = renderKeyframePixels(entry.prevKeyFrame);
          keyframesRendered++;
          if (renderedA) { pxA = renderedA; keyCache.set(entry.prevKeyFrame, pxA); }
        }
        let pxB = keyCache.get(entry.nextKeyFrame);
        if (!pxB) {
          const renderedB = renderKeyframePixels(entry.nextKeyFrame);
          keyframesRendered++;
          if (renderedB) { pxB = renderedB; keyCache.set(entry.nextKeyFrame, pxB); }
        }
        if (pxA && pxB) {
          const synth = synthesizePredictiveFrame(pxA, pxB, internalWidth, internalHeight, entry.alpha, entry.cameraFlowNorm);
          framesSynthesized++;
          presentRgbaToOutput(synth, i, entry.cameraFlowNorm);
        } else {
          outCtx.drawImage(renderCanvas, 0, 0, width, height);
        }
      }

      await source.add(i / fps, 1 / fps);
      o.onProgress?.(i + 1, totalFrames, `${preset.label} · ${keyframesRendered} keys / ${framesSynthesized} pred`);
      if (i % 6 === 5) await new Promise((r) => setTimeout(r, 0));
    }
    await output.finalize();
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  } finally {
    keyCache.clear();
    scene.environment = roomEnvironment;
    environment?.dispose();
    o.prepare?.(false);
    renderer.dispose();
  }

  const elapsedMs = Math.max(1, performance.now() - tStart);
  const effectiveFps = Math.round((totalFrames / (elapsedMs / 1000)) * 10) / 10;
  const seconds = totalFrames / fps;
  const mime = format === 'webm' ? 'video/webm' : 'video/mp4';

  return {
    blob: new Blob([target.buffer!], { type: mime }),
    mime,
    width,
    height,
    fps,
    seconds,
    cinema: {
      presetId,
      siliconLabel: silicon.label,
      keyframesRendered,
      framesSynthesized,
      elapsedMs: Math.round(elapsedMs),
      effectiveFps,
      realtimeMultiplier: Math.round((seconds / (elapsedMs / 1000)) * 100) / 100,
    },
  };
}
