// ShaderLayer — render a user-pasted, Shadertoy-style fragment shader full-screen,
// audio-reactive. Exposes the Shadertoy uniform surface (iResolution, iTime,
// iTimeDelta, iFrame, iMouse) PLUS an audio iChannel0 texture (row 0 = FFT,
// row 1 = waveform, à la Shadertoy's audio input) and iBass/iMid/iTreble/iLevel
// scalars. Paste a shader, it compiles live; errors are surfaced to the UI.

import React, { useEffect, useRef } from 'react';
import { createProgram, createFullscreenQuad } from '../engine/core/glUtil';
import { ShaderRenderer } from '../engine/core/shaderRenderer';
import { ShaderAudio } from '../engine/core/shaderAudio';

interface Props {
  /** Optional for silent design previews; live hosts pass their master analyser. */
  analyser?: AnalyserNode | null;
  /** User fragment source (must define `void mainImage(out vec4, in vec2)`). */
  source: string;
  startTimeMs: number;
  onError?: (msg: string | null) => void;
  /** CSS mix-blend-mode for layer compositing. */
  blendMode?: string;
  /** 0–1 layer opacity. */
  layerOpacity?: number;
  /**
   * Bind the meditation rules. Set by Stillness and channel 8.1; left off in the VJ studio, so
   * a field can be calm in one host and lively in the other without being two shaders.
   */
  sanctuary?: boolean;
  /** Up to 4 user-controlled parameters exposed as iParam0..iParam3 uniforms (0–1). */
  params?: number[];
  /** Cap the render loop to N fps (0/undefined = uncapped). Set on low-power targets like TV,
   *  where a held 30 looks better than an unstable 45. */
  fpsCap?: number;
  renderScale?: number;
  /** Deterministic timeline time. Omit to use the normal wall-clock transport. */
  timeSeconds?: number;
  /** 1 = as made, 0 = still. Changing it never makes the picture jump. */
  speed?: number;
}

const SHOW_VS = `#version 300 es
layout(location=0) in vec2 aPos; out vec2 vUv; void main(){ vUv = aPos*0.5+0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;
const SHOW_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uTex; void main(){ o = texture(uTex, vUv); }`;

const ShaderLayer: React.FC<Props> = ({ analyser, source, startTimeMs, onError, blendMode, layerOpacity, params, sanctuary, fpsCap, renderScale = 1, timeSeconds, speed }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mouseRef = useRef<[number, number, number, number]>([0, 0, 0, 0]);
  // Read inside the loop, so a new look, knob or clock never restarts it.
  const live = useRef({ source, params, sanctuary, timeSeconds, startTimeMs, fpsCap, renderScale, onError, speed });
  live.current = { source, params, sanctuary, timeSeconds, startTimeMs, fpsCap, renderScale, onError, speed };
  const analyserRef = useRef(analyser); analyserRef.current = analyser;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: true, powerPreference: 'high-performance' } as WebGLContextAttributes);
    if (!gl) { live.current.onError?.('WebGL2 unavailable'); return; }
    // The renderer builds shaders in the background (the last look stays up meanwhile) and draws at the size this GPU can hold.
    const looks = new ShaderRenderer(gl, { live: true }), audio = new ShaderAudio(gl);
    const show = createProgram(gl, SHOW_VS, SHOW_FS), quad = createFullscreenQuad(gl), uTex = gl.getUniformLocation(show, 'uTex');

    // Sized by the observer, not by asking for layout every frame.
    let cssW = 0, cssH = 0;
    const measure = () => { cssW = canvas.clientWidth || window.innerWidth; cssH = canvas.clientHeight || window.innerHeight; };
    measure();
    const ro = new ResizeObserver(measure); ro.observe(canvas);

    let ahead = 0, raf = 0, lastDrawn = 0, lastResume = 0, last = 0, frame = 0, shown = '', told = '';
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const p = live.current, now = performance.now();
      // Frame budget for the cap. Subtract a slice so a frame that lands a hair early still draws,
      // instead of being pushed to the next vsync and halving the effective rate to 15.
      if (p.fpsCap && p.fpsCap > 0 && now - lastDrawn < 1000 / p.fpsCap - 2) return;
      lastDrawn = now;
      if (gl.isContextLost()) return;
      const a = analyserRef.current;
      if (a && now - lastResume > 5000) {           // browsers suspend idle audio; wake it now and then
        lastResume = now;
        const ctx = a.context as AudioContext;
        if (ctx?.state === 'suspended') ctx.resume().catch(() => {});
      }
      const dt = last ? (now - last) / 1000 : 0; last = now;
      audio.update(a, now, dt);
      if (told !== p.source && looks.warm(p.source)) { told = p.source; frame = 0; p.onError?.(looks.errorOf(p.source)?.slice(0, 500) ?? null); }
      if (told === p.source && !looks.errorOf(p.source)) shown = p.source;    // a broken or unbuilt look leaves the last one up
      if (!shown) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2) * Math.max(.35, Math.min(1, p.renderScale ?? 1));
      const w = Math.max(1, Math.round(cssW * dpr)), h = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      const tex = looks.render('layer', shown, w, h, {
        time: p.timeSeconds ?? (now - p.startTimeMs) / 1000 + (ahead += dt * ((p.speed ?? 1) - 1)), delta: dt, frame: frame++, audio, params: p.params ?? [], fit: 1, sanctuary: p.sanctuary, mouse: mouseRef.current,
      });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); gl.disable(gl.BLEND);
      gl.useProgram(show); gl.bindVertexArray(quad);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(uTex, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf); ro.disconnect();
      looks.releaseLayer('layer');
      // Free the GPU context explicitly: this layer remounts often, and browsers allow only about sixteen live ones
      // before getContext starts returning null and the canvas goes black with no error.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={(e) => {
        const c = canvasRef.current; if (!c) return;
        c.setPointerCapture(e.pointerId); const r = c.getBoundingClientRect();
        const x = (e.clientX - r.left) / Math.max(1, r.width) * c.width, y = (1 - (e.clientY - r.top) / Math.max(1, r.height)) * c.height;
        mouseRef.current = [x, y, x, y];
      }}
      onPointerMove={(e) => {
        const c = canvasRef.current; if (!c) return; const r = c.getBoundingClientRect();
        const x = (e.clientX - r.left) / Math.max(1, r.width) * c.width, y = (1 - (e.clientY - r.top) / Math.max(1, r.height)) * c.height;
        mouseRef.current[0] = x; mouseRef.current[1] = y;
      }}
      onPointerUp={() => { mouseRef.current[2] = -Math.abs(mouseRef.current[2]); mouseRef.current[3] = -Math.abs(mouseRef.current[3]); }}
      className="absolute inset-0 w-full h-full"
      style={{
        mixBlendMode: (blendMode ?? 'normal') as any,
        opacity: layerOpacity ?? 1,
        touchAction: 'none',
      }}
    />
  );
};

export default ShaderLayer;
