// GLCompositorView — the wrap-first bridge to the single-surface GPU compositor.
//
// Replaces the old LayerStack DOM mix-blend-mode stack. Every active launcher
// layer still renders to its OWN element (video / image / generator canvas /
// shader canvas / milkdrop canvas) — but those elements are mounted hidden,
// uploaded to GPU textures each frame, and composited by the WebGL2 Compositor
// into ONE canvas presented in a single vsync-locked draw. That alone removes the
// per-layer CSS compositing + the multi-present tearing, applies blend modes +
// opacity on the GPU, and gives us one recordable surface — all WITHOUT porting a
// single generator. Generators get ported to native GLSL passes incrementally
// (replacing element-upload with a ready texture) behind this same interface.
//
// Resolution is capped to a 1080p-class target (per the approved plan). If WebGL2
// is unavailable, we fall back to the original DOM LayerStack so nothing breaks.

import React, { useEffect, useRef, useState, useMemo } from 'react';
import LayerStack, { LayerSource } from './LayerStack';
import BackgroundLayer from './BackgroundLayer';
import { Compositor, LayerInput, ShakeParams } from '../engine/core/compositor';
import { AudioTexture } from '../engine/core/audioTexture';
import { GeneratorRenderer, hasGenerator, hexToRgb } from '../engine/core/generators';
import { LoopDeck } from '../engine/core/loopDeck';
import { beatClock } from '../engine/core/beatClock';
import { sourceKey } from '../engine/core/vizPace';
import { ShaderRenderer } from '../engine/core/shaderRenderer';
import { ShaderAudio } from '../engine/core/shaderAudio';
import { ensureProxy } from '../engine/core/proxyCache';
import { AudioDriverSampler } from '../engine/audioDrivers';
import { VisualizationConfig, BackgroundMedia } from '../types';
import type { LauncherLayer } from './ClipLauncher';

interface Props {
  layers: LauncherLayer[];
  analyser: AnalyserNode | null;
  config: VisualizationConfig;
  isPlaying: boolean;
  /** When set, the stage "Mirror slicing" surface (BackgroundLayer) is composited
   *  as the bottom layer. */
  bgSlice?: { mediaList1: BackgroundMedia[]; mediaList2: BackgroundMedia[] } | null;
  /** Opt-in: render supported generators natively on the GPU (no Canvas2D). */
  gpuGenerators?: boolean;
  /** Hands the live composite canvas up so the recorder can captureStream it
   *  (hardware, drop-free) instead of screen-capturing the tab. */
  onCanvas?: (canvas: HTMLCanvasElement | null) => void;
  /** Overlay layers (text/lighting/3D/matte/…) to composite ON TOP of the clip
   *  stack. Rendered hidden; their canvases are uploaded as top layers each frame.
   *  When set, the single GL canvas becomes the FULL output. */
  overlays?: React.ReactNode;
  /** Preload clips from the upcoming column for locked 60fps scene/column swaps (Step 8). */
  upcomingCol?: number | null;
}

const MAX_HEIGHT = 1080; // internal render-target cap (aspect preserved)

const HIDDEN_SRC: React.CSSProperties = { position: 'absolute', inset: 0, zIndex: 0 };

// Pick the renderable element inside a layer wrapper: a media element if present,
// else the visible canvas (generators like StudioStage keep two canvases and hide
// one), else any non-zero canvas.
function pickSource(w: HTMLElement | null | undefined): HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | null {
  if (!w) return null;
  const media = w.querySelector('video, img') as HTMLVideoElement | HTMLImageElement | null;
  if (media) return media;
  const canvases = Array.from(w.querySelectorAll('canvas')) as HTMLCanvasElement[];
  if (!canvases.length) return null;
  const visible = canvases.find(c => c.width > 0 && c.height > 0
    && getComputedStyle(c).visibility !== 'hidden' && getComputedStyle(c).display !== 'none');
  return visible ?? canvases.find(c => c.width > 0 && c.height > 0) ?? canvases[0];
}

// The stage "Mirror slicing" surface (BackgroundLayer) renders its sliced/mirrored
// RESULT to an output <canvas>, while its raw source <video>/<img> sit hidden in the
// same wrapper. pickSource() would return that raw media first and bypass slicing
// entirely — so for this surface we grab the output canvas specifically.
function pickSliceCanvas(w: HTMLElement | null | undefined): HTMLCanvasElement | null {
  if (!w) return null;
  const canvases = Array.from(w.querySelectorAll('canvas')) as HTMLCanvasElement[];
  return canvases.find(c => c.width > 0 && c.height > 0) ?? null;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** What a loop was caught from: any change to it means catching again. */
const loopKeyOf = (c: NonNullable<LauncherLayer['clips'][number]>) => [c.type, c.sceneMode, c.shaderSrc && sourceKey(c.shaderSrc), c.milkdropIdx, (c.params || []).join()].join(':');

const GLCompositorView: React.FC<Props> = ({ layers, analyser, config, isPlaying, bgSlice, gpuGenerators, onCanvas, overlays, upcomingCol }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayHostRef = useRef<HTMLDivElement>(null);
  const compRef = useRef<Compositor | null>(null);
  const genRef = useRef<GeneratorRenderer | null>(null);
  const audioTexRef = useRef<AudioTexture | null>(null);
  // Shader clips draw in the compositor's own context: no second context and no copy between them, per layer.
  const shaderRef = useRef<ShaderRenderer | null>(null);
  const shaderAudioRef = useRef<ShaderAudio | null>(null);
  const lastTickRef = useRef(0);
  // Beat loops: a looped layer is caught once, then played from the graphics card instead of being drawn.
  const loopRef = useRef<LoopDeck | null>(null);
  const loopSampler = useRef<AudioDriverSampler | null>(null);
  const [looped, setLooped] = useState('');            // layers whose hidden source can rest: "id|clip" joined by newlines
  const loopedRef = useRef('');
  const startRef = useRef<number>(0);
  const [failed, setFailed] = useState(false);

  // GPU generators only kick in for modes with a GLSL port AND the opt-in flag.
  const useGpuGen = (clip: NonNullable<LauncherLayer['clips'][number]>) =>
    !!gpuGenerators && clip.type === 'generator' && hasGenerator(clip.sceneMode);

  // Live refs read inside the rAF loop so it never restarts on a fire.
  const layersRef = useRef(layers);    layersRef.current = layers;
  const bgSliceRef = useRef(bgSlice);  bgSliceRef.current = bgSlice;
  const analyserRef = useRef(analyser); analyserRef.current = analyser;
  const configRef = useRef(config);    configRef.current = config;
  const gpuGenRef = useRef(gpuGenerators); gpuGenRef.current = gpuGenerators;

  // layerId → hidden wrapper element; + per-color-layer scratch canvas.
  const wrapRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const bgWrapRef = useRef<HTMLDivElement | null>(null);
  // Global camera shake — drives a CSS transform on the whole composite from the
  // drum/intensity signal (track energy = baseline throb, snare = sharp kick,
  // density = sustained shake during fills/rolls). Cheap (GPU-composited transform).
  const shakeSamplerRef = useRef<AudioDriverSampler | null>(null);
  const shakeAmpRef = useRef(0);
  const colorCanvases = useRef<Map<string, HTMLCanvasElement>>(new Map());

  const setWrap = (id: string) => (el: HTMLDivElement | null) => {
    if (el) wrapRefs.current.set(id, el); else wrapRefs.current.delete(id);
  };
  const colorCanvasFor = (id: string, color: string): HTMLCanvasElement => {
    let c = colorCanvases.current.get(id);
    if (!c) { c = document.createElement('canvas'); c.width = c.height = 16; colorCanvases.current.set(id, c); }
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = color || '#000'; ctx.fillRect(0, 0, 16, 16);
    return c;
  };

  // ── Pre-warmed media pool (Phase 4) ──────────────────────────────────────
  // Every launcher media clip gets a persistent, always-decoded element so firing
  // it is an instant texture swap, not a fresh decode. crossOrigin='anonymous' is
  // REQUIRED for the GL compositor to texture remote media (without it, cross-origin
  // video/images taint the canvas and upload as black). Capped + LRU-evicted.
  const mediaPool = useRef<Map<string, HTMLVideoElement | HTMLImageElement>>(new Map());
  const proxyMap = useRef<Map<string, string>>(new Map());      // originalUrl → ready proxy object-URL
  const pendingSwap = useRef<Map<string, string>>(new Map());   // proxy ready but clip mid-play → swap on next pause
  const POOL_CAP = 24;

  const makePooledVideo = (src: string): HTMLVideoElement => {
    const v = document.createElement('video');
    v.crossOrigin = 'anonymous';
    v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto';
    v.src = src;
    v.load(); // decode-ready but PAUSED; the active clip is played in the loop
    return v;
  };

  // Rebuild a pooled video from its finished proxy — but only when the clip is
  // PAUSED (idle) so the swap is invisible. If it's mid-play, defer to next pause.
  const applyProxy = (url: string, proxyUrl: string) => {
    const pool = mediaPool.current;
    const cur = pool.get(url);
    if (!(cur instanceof HTMLVideoElement) || cur.src === proxyUrl) return;
    if (!cur.paused) { pendingSwap.current.set(url, proxyUrl); return; }
    pool.set(url, makePooledVideo(proxyUrl));
    try { cur.pause(); cur.removeAttribute('src'); cur.load(); } catch { /* */ }
  };

  const getWarmMedia = (url: string, type: 'video' | 'image' | undefined): HTMLVideoElement | HTMLImageElement => {
    const pool = mediaPool.current;
    let el = pool.get(url);
    if (!el) {
      if (type === 'image') {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        (img as any).decoding = 'async';
        img.src = url;
        el = img;
      } else {
        // Prefer a ready proxy; else play the original now and kick off a background
        // transcode that hot-swaps this entry once the playback-optimized proxy lands.
        const ready = proxyMap.current.get(url);
        el = makePooledVideo(ready ?? url);
        if (!ready) ensureProxy(url, (proxyUrl) => { proxyMap.current.set(url, proxyUrl); applyProxy(url, proxyUrl); });
      }
      pool.set(url, el);
      if (pool.size > POOL_CAP) {
        const oldestKey = pool.keys().next().value as string | undefined;
        if (oldestKey && oldestKey !== url) {
          const old = pool.get(oldestKey);
          if (old instanceof HTMLVideoElement) { try { old.pause(); old.removeAttribute('src'); old.load(); } catch { /* */ } }
          pool.delete(oldestKey);
        }
      }
    } else {
      // keep recently-used at the back (LRU) so the eviction picks truly-stale ones
      pool.delete(url); pool.set(url, el);
    }
    return el;
  };

  // Pre-warm ALL launcher media on any change, plus proactively buffer the upcoming column
  // (Step 8: Next-Column Preload) so every clip is decode-ready before it's fired.
  useEffect(() => {
    for (const layer of layers) {
      for (const clip of layer.clips) {
        if (clip && clip.type === 'media' && clip.mediaUrl) getWarmMedia(clip.mediaUrl, clip.mediaType);
      }
    }
    // Proactively buffer upcoming column media for locked 60fps transitions
    if (upcomingCol != null) {
      for (const layer of layers) {
        const clip = layer.clips[upcomingCol];
        if (clip && clip.type === 'media' && clip.mediaUrl) {
          const el = getWarmMedia(clip.mediaUrl, clip.mediaType);
          if (el instanceof HTMLVideoElement && el.readyState < 2) {
            try { el.load(); } catch { /* ignore */ }
          }
        }
      }
    }
  }, [layers, upcomingCol]);

  // Init the compositor once. Fall back to the DOM stack if WebGL2 is missing.
  useEffect(() => {
    if (!canvasRef.current) return;
    try {
      const comp = new Compositor(canvasRef.current);
      compRef.current = comp;
      genRef.current = new GeneratorRenderer(comp.gl, { live: true });
      audioTexRef.current = new AudioTexture(comp.gl);
      shaderRef.current = new ShaderRenderer(comp.gl, { live: true });
      shaderAudioRef.current = new ShaderAudio(comp.gl);
      loopRef.current = new LoopDeck(comp.gl);
      startRef.current = performance.now();
      onCanvas?.(canvasRef.current);
    } catch (e) {
      console.warn('[PixelsCore] compositor init failed, falling back to DOM stack:', e);
      setFailed(true);
      return;
    }
    return () => {
      onCanvas?.(null);
      genRef.current?.dispose(); genRef.current = null;
      audioTexRef.current?.dispose(); audioTexRef.current = null;
      shaderRef.current?.dispose(); shaderRef.current = null;
      shaderAudioRef.current?.dispose(); shaderAudioRef.current = null;
      loopRef.current?.dispose(); loopRef.current = null;
      compRef.current?.dispose(); compRef.current = null;
      mediaPool.current.forEach(el => { if (el instanceof HTMLVideoElement) { try { el.pause(); el.removeAttribute('src'); el.load(); } catch { /* */ } } });
      mediaPool.current.clear();
      // proxy object-URLs are owned/memoized by proxyCache (persist across remounts), so just drop the local mirrors
      proxyMap.current.clear(); pendingSwap.current.clear();
    };
  }, []);

  // The single render loop.
  useEffect(() => {
    if (failed) return;
    let raf = 0;
    const tick = () => {
      const comp = compRef.current;
      const container = containerRef.current;
      if (comp && container) {
        // Size the target (1080p cap, aspect preserved).
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        let w = Math.max(1, Math.round(container.clientWidth * dpr));
        let h = Math.max(1, Math.round(container.clientHeight * dpr));
        if (h > MAX_HEIGHT) { w = Math.round(w * (MAX_HEIGHT / h)); h = MAX_HEIGHT; }
        comp.resize(w, h);

        // Upload audio once per frame for any GPU generators this frame.
        const gen = genRef.current, audioTex = audioTexRef.current;
        const genActive = !!gpuGenRef.current && gen && audioTex;
        if (genActive) audioTex!.update(analyserRef.current);
        const palette = (configRef.current.colorPalette || []).slice(0, 3).map(hexToRgb);
        const time = (performance.now() - startRef.current) / 1000;

        const nowMs = performance.now(), dt = lastTickRef.current ? (nowMs - lastTickRef.current) / 1000 : 0; lastTickRef.current = nowMs;
        let heard = false;
        const deck = loopRef.current, wantsLoop = layersRef.current.some(l => l.loopBeats), keep = new Set<string>(), resting: string[] = [];
        if (wantsLoop && analyserRef.current) { const s = (loopSampler.current ??= new AudioDriverSampler()); s.update(analyserRef.current, nowMs); beatClock.update(nowMs, s.bpm, s.isKick); }
        else beatClock.update(nowMs);
        const inputs: LayerInput[] = [];
        const activeMedia = new Set<string>(); // media URLs on-screen this frame
        // Bottom: stage slicing surface.
        if (bgSliceRef.current) {
          const el = pickSliceCanvas(bgWrapRef.current); // the SLICED output canvas, not the raw source media
          // CSS opacity on the canvas is lost when sampled as a texture → pass it as layer opacity.
          if (el) inputs.push({ element: el, opacity: clamp01(configRef.current.backgroundOpacity ?? 1), blendMode: 'normal' });
        }
        // Launcher layers, bottom (index 0) → top.
        const ls = layersRef.current;
        for (let i = 0; i < ls.length; i++) {
          const layer = ls[i];
          if (layer.bypassed || layer.muted || layer.activeCol == null) continue;
          const clip = layer.clips[layer.activeCol];
          if (!clip || clip.type === 'empty') continue;
          if (clip.type === 'generator' && clip.sceneMode?.startsWith('__fx_')) continue;
          const opacity = clamp01((layer.opacity ?? 1) * (clip.opacity ?? 1));
          const beats = clip.type === 'media' || clip.type === 'color' ? 0 : layer.loopBeats || 0, loopKey = beats ? loopKeyOf(clip) : '';
          if (beats && deck) {
            keep.add(layer.id);
            const tex = deck.play(layer.id, loopKey, beats, beatClock.beat, w, h);
            if (tex) { resting.push(layer.id + '|' + loopKey); inputs.push({ texture: tex, opacity, blendMode: layer.blendMode || 'normal' }); continue; }
          }
          const catchLoop = (src: WebGLTexture | TexImageSource) => { if (beats && deck) deck.feed(layer.id, loopKey, beats, beatClock.beat, beatClock.bpm, src, w, h); };
          // Native GPU generator → render straight into a texture (no Canvas2D).
          if (genActive && clip.type === 'generator' && hasGenerator(clip.sceneMode)) {
            const tex = gen!.render(layer.id, clip.sceneMode!, w, h, {
              time, audio: audioTex!, colors: palette, params: clip.params || [],
            });
            catchLoop(tex);
            inputs.push({ texture: tex, opacity, blendMode: layer.blendMode || 'normal' });
            continue;
          }
          if (clip.type === 'shader' && clip.shaderSrc && shaderRef.current && shaderAudioRef.current) {
            if (!analyserRef.current) continue;                       // as LayerSource: no sound source, no picture
            if (!heard) { shaderAudioRef.current.update(analyserRef.current, nowMs, dt); heard = true; }
            const tex = shaderRef.current.render(layer.id, clip.shaderSrc, w, h, { time: nowMs / 1000, delta: dt, audio: shaderAudioRef.current, params: clip.params || [], fit: 1 });
            catchLoop(tex);
            inputs.push({ texture: tex, opacity, blendMode: layer.blendMode || 'normal' });
            continue;
          }
          let element: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | null = null;
          if (clip.type === 'color') element = colorCanvasFor(layer.id, clip.fillColor || '#000');
          else if (clip.type === 'media' && clip.mediaUrl) {
            activeMedia.add(clip.mediaUrl);
            const m = getWarmMedia(clip.mediaUrl, clip.mediaType); // pre-warmed pool → instant
            if (m instanceof HTMLVideoElement && m.paused) m.play().catch(() => {});
            element = m;
          }
          else element = pickSource(wrapRefs.current.get(layer.id));
          if (element && beats) catchLoop(element);
          if (element) inputs.push({ element, opacity, blendMode: layer.blendMode || 'normal' });
        }
        deck?.keepOnly(keep);
        const rest = resting.join('\n'); if (rest !== loopedRef.current) { loopedRef.current = rest; setLooped(rest); }
        // Pause off-screen pooled videos so only on-screen clips actually decode —
        // keeps the pool warm without overwhelming the hardware decoders.
        mediaPool.current.forEach((el, url) => {
          if (el instanceof HTMLVideoElement && !el.paused && !activeMedia.has(url)) {
            el.pause();
            // Clip just went idle — a good moment to apply a deferred proxy swap.
            const pending = pendingSwap.current.get(url);
            if (pending) { pendingSwap.current.delete(url); applyProxy(url, pending); }
          }
        });
        // Overlay layers (unify mode): upload each overlay canvas as a top layer,
        // in DOM order (viz below fg), source-over like the CSS planes they replace.
        const host = overlayHostRef.current;
        if (host) {
          host.querySelectorAll('canvas').forEach(cv => {
            const c = cv as HTMLCanvasElement;
            if (c.width > 0 && c.height > 0) inputs.push({ element: c, opacity: 1, blendMode: 'normal' });
          });
        }
        const cfg = configRef.current;
        // ── Global camera shake — computed from the drum/intensity signal and BAKED
        //    into the present pass (uniform transform), so it lands in the recorded /
        //    captured pixels, not just a CSS transform only the live page sees. ──
        let shake: ShakeParams | undefined;
        const an = analyserRef.current;
        if (cfg.enableBassShake && an) {
          const s = (shakeSamplerRef.current ??= new AudioDriverSampler());
          s.update(an, performance.now());
          const target = s.intensity * 0.4 + s.density * 0.55;         // intensity + drum-roll density
          shakeAmpRef.current = Math.max(shakeAmpRef.current * 0.82, target); // hold-to-peak, decay
          if (s.isSnare) shakeAmpRef.current = Math.min(1.6, shakeAmpRef.current + 0.9); // snare = sharp kick
          if (s.isKick)  shakeAmpRef.current = Math.min(1.6, shakeAmpRef.current + 0.4); // kick = thump
          const amp = shakeAmpRef.current * (cfg.bassShakeIntensity ?? 1);
          if (amp > 0.01) {
            const mag = amp * 14; // px
            const ang = (Math.random() - 0.5) * amp * 0.015; // radians — slight roll for a real "camera" feel
            shake = {
              offX: ((Math.random() - 0.5) * mag) / w,  // px → UV
              offY: ((Math.random() - 0.5) * mag) / h,
              sin: Math.sin(ang), cos: Math.cos(ang),
              scale: 1 + amp * 0.03, // overscan so translate/rotate never reveals edges
            };
          }
        } else {
          shakeAmpRef.current = 0;
        }
        comp.render(inputs, {
          brightness: cfg.gradeBrightness ?? 1,
          contrast: cfg.gradeContrast ?? 1,
          saturation: cfg.gradeSaturation ?? 1,
          gamma: cfg.gradeGamma ?? 1,
        }, shake);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [failed]);

  // Which layers need a hidden source wrapper (everything except color/fx/empty).
  const sourced = useMemo(() => layers.map((layer) => {
    if (layer.bypassed || layer.muted || layer.activeCol == null) return null;
    const clip = layer.clips[layer.activeCol];
    if (!clip || clip.type === 'empty' || clip.type === 'color' || clip.type === 'media') return null; // media → pre-warmed pool, no wrapper
    if (clip.type === 'generator' && clip.sceneMode?.startsWith('__fx_')) return null;
    if (clip.type === 'shader') return null;  // drawn natively in the loop
    if (layer.loopBeats && looped.split('\n').includes(layer.id + '|' + loopKeyOf(clip))) return null; // playing from its loop
    if (useGpuGen(clip)) return null; // rendered natively on the GPU — no Canvas2D needed
    return { layer, clip };
  }).filter(Boolean) as { layer: LauncherLayer; clip: NonNullable<LauncherLayer['clips'][number]> }[], [layers, gpuGenerators, looped]);

  // Fallback: the original DOM composite (only if WebGL2 init failed).
  if (failed) {
    return (
      <div className="absolute inset-0">
        {bgSlice && <BackgroundLayer mediaList1={bgSlice.mediaList1} mediaList2={bgSlice.mediaList2} config={config} analyser={analyser} isPlaying={isPlaying} id="px-bg-slice" />}
        <LayerStack layers={layers} analyser={analyser} config={config} isPlaying={isPlaying} />
        {overlays /* unify mode: render overlays as visible DOM since there's no GL canvas */}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="absolute inset-0" style={{ overflow: 'hidden' }}>
      {/* Hidden layer sources — render to their own elements, covered by the GL
          canvas. Sampled into textures each frame; never shown directly. */}
      <div aria-hidden style={HIDDEN_SRC}>
        {bgSlice && (
          <div ref={bgWrapRef} style={{ position: 'absolute', inset: 0 }}>
            <BackgroundLayer mediaList1={bgSlice.mediaList1} mediaList2={bgSlice.mediaList2} config={config} analyser={analyser} isPlaying={isPlaying} id="px-bg-slice" />
          </div>
        )}
        {sourced.map(({ layer, clip }) => (
          <div key={layer.id} ref={setWrap(layer.id)} style={{ position: 'absolute', inset: 0 }}>
            {/* Key on clip identity so swapping a clip/mode REMOUNTS a fresh source
                (otherwise some generators keep showing their last frame on swap). */}
            <LayerSource
              key={`${clip.type}:${clip.sceneMode ?? clip.shaderSrc?.slice(0, 24) ?? clip.mediaUrl ?? clip.milkdropIdx ?? clip.fillColor}`}
              clip={clip} analyser={analyser} config={config} isPlaying={isPlaying} />
          </div>
        ))}
        {/* Overlay layers (unify mode) — rendered hidden; their canvases are
            uploaded as top compositor layers each frame. */}
        {overlays && <div ref={overlayHostRef} style={{ position: 'absolute', inset: 0 }}>{overlays}</div>}
      </div>
      {/* The single composited surface. */}
      <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 1, display: 'block' }} />
    </div>
  );
};

export default GLCompositorView;
