// ButterchurnLayer — renders Milkdrop presets via butterchurn (open-source, WebGL).
// Driven by the SHARED analyser. Lazy-loaded. Includes GPU perf hints + thumbnail capture.

import React, { useEffect, useRef } from 'react';

interface Props {
  analyser:       AnalyserNode;
  presetIndex:    number;
  blendSeconds?:  number;
  /** CSS mix-blend-mode to composite this layer over the visualizer below it. */
  blendMode?:     string;
  /** 0–1 opacity for this layer. */
  layerOpacity?:  number;
  /** Reports the loaded preset count + current preset name back to the UI. */
  onMeta?:        (meta: { count: number; name: string }) => void;
  /** Called after each preset settles with a JPEG thumbnail dataURL. */
  onThumbnail?:   (name: string, dataUrl: string) => void;
  /** Cap the render loop to N fps (0/undefined = uncapped). Set on low-power targets like TV,
   *  where a held 30 looks better than an unstable 45. */
  fpsCap?:        number;
  renderScale?:   number;
}

const ButterchurnLayer: React.FC<Props> = ({
  analyser, presetIndex, blendSeconds = 2.0, blendMode, layerOpacity, onMeta, onThumbnail, fpsCap, renderScale = 1,
}) => {
  const canvasRef      = useRef<HTMLCanvasElement>(null);
  const vizRef         = useRef<any>(null);
  const namesRef       = useRef<string[]>([]);
  const presetsRef     = useRef<Record<string, any> | null>(null);
  const rafRef         = useRef<number>(0);
  const cleanupRef     = useRef<() => void>(() => {});
  const thumbnailsRef  = useRef<Record<string, string>>({});
  const thumbTimerRef  = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Capture a thumbnail for the current preset (debounced).
  const captureThumbnail = (name: string, delay: number) => {
    if (!onThumbnail || thumbnailsRef.current[name]) return; // already captured or not requested
    if (thumbTimerRef.current) clearTimeout(thumbTimerRef.current);
    thumbTimerRef.current = setTimeout(() => {
      const canvas = canvasRef.current;
      const viz = vizRef.current;
      if (!canvas || !viz) return;
      // Render a few extra frames so the preset has settled
      try {
        for (let i = 0; i < 5; i++) viz.render();
        const dataUrl = canvas.toDataURL('image/jpeg', 0.4);
        thumbnailsRef.current[name] = dataUrl;
        onThumbnail?.(name, dataUrl);
      } catch { /* canvas may be tainted or context lost */ }
    }, delay);
  };

  // Init once (per analyser).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      try {
        // Hint the browser to use the high-performance GPU for this canvas
        // before butterchurn creates its own WebGL context.
        canvas.getContext('webgl2', {
          powerPreference: 'high-performance',
          antialias: false,
          alpha: true,
        });

        const [bcMod, presetMod] = await Promise.all([
          import('butterchurn'),
          import('butterchurn-presets'),
        ]);
        if (cancelled) return;

        const butterchurn: any = (bcMod as any).default || bcMod;
        const presetApi: any   = (presetMod as any).default || presetMod;
        const presets: Record<string, any> = (presetApi.getPresets ? presetApi.getPresets() : presetApi) || {};
        presetsRef.current = presets;
        namesRef.current   = Object.keys(presets);

        const ctx = analyser.context as AudioContext;
        // Size to the canvas's own box, not the window — this layer remounts on every
        // preset switch, and a small embedded card (album FX Stage, Mixes port) was
        // being rendered at full-window resolution, wasting GPU headroom for no visible
        // gain and contributing to long-set context exhaustion (see cleanup below).
        const dpr = Math.min(window.devicePixelRatio || 1, 2) * Math.max(.35, Math.min(1, renderScale));
        const rect = { width: canvas.clientWidth, height: canvas.clientHeight };
        const w = Math.max(1, Math.round(rect.width || window.innerWidth));
        const h = Math.max(1, Math.round(rect.height || window.innerHeight));
        // butterchurn never touches the canvas's own backing store — it only tracks its
        // internal render size — so without this the element keeps its default 300x150
        // drawing buffer and the visual is drawn at 300x150 then stretched to fill,
        // arriving visibly soft. Set it ourselves to match what we hand createVisualizer.
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        const viz = butterchurn.createVisualizer(ctx, canvas, {
          width: w, height: h,
          pixelRatio: dpr,
          textureRatio: 2, // higher-quality textures on HiDPI
        });
        viz.connectAudio(analyser);
        vizRef.current = viz;
        applyPreset(presetIndex, 0);

        // Frame budget for the cap; the -2ms slack keeps a frame that lands a hair early from
        // being deferred to the next vsync and halving the effective rate.
        const minFrameMs = fpsCap && fpsCap > 0 ? (1000 / fpsCap) - 2 : 0;
        let lastDrawn = 0;
        let lastResume = 0;
        const render = () => {
          const tNow = performance.now();
          // Periodically resume suspended AudioContext (~every 5 seconds)
          if (tNow - lastResume > 5000) {
            lastResume = tNow;
            const ctx = analyser.context as AudioContext;
            if (ctx?.state === 'suspended') ctx.resume().catch(() => {});
          }
          if (!minFrameMs || tNow - lastDrawn >= minFrameMs) {
            lastDrawn = tNow;
            try { vizRef.current?.render(); } catch { /* frame skip */ }
          }
          rafRef.current = requestAnimationFrame(render);
        };
        rafRef.current = requestAnimationFrame(render);

        // First thumbnail after initial preset settles
        const initName = namesRef.current[
          ((presetIndex % namesRef.current.length) + namesRef.current.length) % namesRef.current.length
        ];
        captureThumbnail(initName, 500);

        const onResize = () => {
          const r = { width: canvas.clientWidth, height: canvas.clientHeight };
          const ww = Math.max(1, Math.round(r.width || window.innerWidth));
          const hh = Math.max(1, Math.round(r.height || window.innerHeight));
          const bw = Math.round(ww * dpr), bh = Math.round(hh * dpr);
          if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
          try { vizRef.current?.setRendererSize(ww, hh); } catch { /* */ }
        };
        window.addEventListener('resize', onResize);
        const ro = new ResizeObserver(onResize); ro.observe(canvas);
        onResize();
        cleanupRef.current = () => {
          window.removeEventListener('resize', onResize);
          ro.disconnect();
          // Explicitly free the GPU context. Without this, a long Mix set — which
          // switches visuals every few seconds via its energy-aware auto-show — can
          // exhaust the browser's live-WebGL-context ceiling over time; once that
          // happens getContext('webgl2') silently returns null and the port goes
          // black with no error surfaced anywhere.
          try {
            const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl')) as WebGLRenderingContext | WebGL2RenderingContext | null;
            gl?.getExtension('WEBGL_lose_context')?.loseContext();
          } catch { /* */ }
        };
      } catch (e) {
        console.warn('[Plajah Pixels] Milkdrop (butterchurn) failed to load:', e);
        onMeta?.({ count: 0, name: 'unavailable' });
      }
    })();
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafRef.current);
      if (thumbTimerRef.current) clearTimeout(thumbTimerRef.current);
      cleanupRef.current();
      vizRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analyser]);

  // React to preset changes.
  useEffect(() => {
    applyPreset(presetIndex, blendSeconds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetIndex]);

  function applyPreset(index: number, blend: number) {
    const presets = presetsRef.current, viz = vizRef.current, names = namesRef.current;
    if (!presets || !viz || names.length === 0) return;
    const name = names[((index % names.length) + names.length) % names.length];
    try { viz.loadPreset(presets[name], blend); } catch { /* */ }
    onMeta?.({ count: names.length, name });
    // Capture thumbnail for newly loaded preset (300ms debounce)
    captureThumbnail(name, 300);
  }

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full"
      style={{
        willChange: 'transform',
        imageRendering: 'auto',
        mixBlendMode: (blendMode ?? 'screen') as any,
        opacity: layerOpacity ?? 1,
      }}
    />
  );
};

export default ButterchurnLayer;
