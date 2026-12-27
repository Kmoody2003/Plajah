// fxPreview.ts — the shared live-preview engine behind the app's animated
// thumbnail galleries (Fabula FX + looks + transitions + generators, and Plajah
// Pixels shaders + generators). It is the universal preview primitive.
//
// One WebGL2 context runs the real renderers (FxRenderer / ShaderRenderer /
// GeneratorRenderer / ForgeTransitionRenderer) and presents each into a per-tile
// 2D canvas via drawImage — the "one context → many canvases" pattern, so
// hundreds of tiles never hit the browser's ~16 live-context cap. Only on-screen
// tiles (IntersectionObserver) render, and the loop stops when nothing is visible.
//
// A tile opens on its shipped picture (ui/vizStills) at once. Its shader then builds in the background and the tile
// starts moving when it is done; nothing here ever waits for the compiler. The GPU's own clock times each tile, and all
// tiles together get a few milliseconds of a frame — less while frames are arriving late, because a gallery shares the
// machine with whatever is on air.
import { FxRenderer } from './fxRenderer';
import { AudioTexture } from '../core/audioTexture';
import { GeneratorRenderer, hasGenerator } from '../core/generators';
import { ShaderRenderer } from '../core/shaderRenderer';
import { ForgeTransitionRenderer } from './transitionRenderer';
import { createGL, createProgram, createFullscreenQuad, makeSourceTexture, uploadElement, type GL } from '../core/glUtil';
import { previewSource } from './previewScene';
import { MODE_TO_FLUX_SCENE } from '../../types';
import { SILENT_AUDIO } from '../../../../services/fabula/fluxNode';
import { GpuTimer } from '../core/gpuTimer';
import { drawStrip, setPicture, fluxStrip, shippedModeStill, shippedShaderStill, stillImage } from '../../ui/vizStills';
let fluxPreview:typeof import('../core/flux')|undefined;
let fluxPreviewLoading=false;

const PW = 256, PH = 144;                  // internal render size; tiles downscale from this
const BUDGET_MS = 4, LEAST_MS = 0.6;       // GPU time per frame for all tiles together
const UNKNOWN_MS = 1.2;                    // a tile never timed yet
const TILE_GAP = 32;                       // a tile moves at 30 frames a second when there is room

const VS = `#version 300 es
layout(location=0) in vec2 aPos; out vec2 vUv; void main(){ vUv = aPos*0.5+0.5; gl_Position = vec4(aPos,0.0,1.0); }`;
const BLIT_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uTex; void main(){ o = texture(uTex, vUv); }`;

export interface FxPreviewTileRef {
  canvas: HTMLCanvasElement; visible: boolean;
  kind?: 'fx' | 'gen' | 'trans' | 'look' | 'shader'; // default 'fx'
  effectId?: string; params?: number[];    // fx (P0..Pn) / gen (iParam0..3) / shader (iParam0..3)
  mode?: string; colors?: number[][];      // gen
  transId?: string; transParams?: Record<string, number>; // trans
  look?: { effectId: string; params: number[]; mix?: number }[]; // look = resolved effect stack
  shaderSrc?: string;                       // shader (generative GLSL: void mainImage(out vec4, in vec2))
  /** Set by the engine. */
  drawn?: number; pictured?: boolean;
}
const costKey = (t: FxPreviewTileRef) => (t.kind || 'fx') + ':' + (t.kind === 'gen' ? t.mode : t.kind === 'trans' ? t.transId : t.effectId);
/** The shipped picture for a tile, when it has one. */
const stillFor = (t: FxPreviewTileRef) => t.kind === 'gen' && t.mode && fluxStrip(t.mode) || (t.kind === 'shader' && t.shaderSrc ? shippedShaderStill(t.shaderSrc) : t.kind === 'gen' && t.mode ? shippedModeStill(t.mode) : null);

class FxPreviewEngine {
  private gl: GL | null = null;
  private glCanvas!: HTMLCanvasElement;
  private renderer!: FxRenderer;
  private gen?: GeneratorRenderer;
  private shader?: ShaderRenderer;
  private trans?: ForgeTransitionRenderer;
  private audio!: AudioTexture;
  private srcTex!: WebGLTexture;
  private srcTex2!: WebGLTexture; // "incoming" frame for transition previews
  private srcCanvas!: HTMLCanvasElement;
  private srcCanvas2!: HTMLCanvasElement;
  private blit!: WebGLProgram; private quad!: WebGLVertexArrayObject; private uTex!: WebGLUniformLocation | null;
  private tiles = new Set<FxPreviewTileRef>();
  private raf = 0; private t0 = 0; private lastFrame = 0;
  private timer!: GpuTimer; private cost = new Map<string, number>(); private budget = BUDGET_MS; private building: { key: string; tile: FxPreviewTileRef } | null = null; private ready = new Set<string>(); private dead = new Set<string>();
  private freq = new Uint8Array(256); private wave = new Uint8Array(256);
  private failed = false;

  private init(): boolean {
    if (this.gl) return true;
    if (this.failed || typeof document === 'undefined') return false;
    try {
      this.glCanvas = document.createElement('canvas'); this.glCanvas.width = PW; this.glCanvas.height = PH;
      const gl = createGL(this.glCanvas); if (!gl) { this.failed = true; return false; }
      this.gl = gl;
      this.renderer = new FxRenderer(gl); this.timer = new GpuTimer(gl);
      this.audio = new AudioTexture(gl);
      this.srcTex = makeSourceTexture(gl);
      this.srcTex2 = makeSourceTexture(gl);
      this.srcCanvas = document.createElement('canvas');
      this.srcCanvas2 = document.createElement('canvas');
      this.blit = createProgram(gl, VS, BLIT_FS); this.quad = createFullscreenQuad(gl);
      this.uTex = gl.getUniformLocation(this.blit, 'uTex');
      return true;
    } catch { this.failed = true; return false; }
  }

  available(): boolean { return !this.failed && (!!this.gl || this.init()); }

  register(tile: FxPreviewTileRef) {
    this.tiles.add(tile);
  }
  /** About to scroll into view: put its shipped picture up. */
  setNear(tile: FxPreviewTileRef) {
    if (tile.pictured || tile.drawn) return; tile.pictured = true;
    const u = stillFor(tile); if (!u) return;
    setPicture(tile.canvas, u);
  }
  unregister(tile: FxPreviewTileRef) { this.tiles.delete(tile); if (!this.tiles.size) this.stop(); }
  setVisible(tile: FxPreviewTileRef, v: boolean) { tile.visible = v; if (v) { this.setNear(tile); this.ensureLoop(); } }

  private ensureLoop() { if (!this.raf && this.init()) { if (!this.t0) this.t0 = performance.now(); this.raf = requestAnimationFrame(this.tick); } }
  private stop() { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; }

  /** Built and ready to draw without waiting? Starts one build at a time. */
  private built(t: FxPreviewTileRef): boolean {
    const key = costKey(t);
    if (this.ready.has(key)) return true;
    if (t.kind !== 'shader' && !(t.kind === 'gen' && t.mode && hasGenerator(t.mode))) return true;
    if (this.building && this.building.key !== key) {
      if (this.building.tile.visible && this.tiles.has(this.building.tile)) return false;
      this.building = null;                                                  // scrolled away: the next one may start
    }
    const ok = t.kind === 'shader' ? (this.shader ??= new ShaderRenderer(this.gl!)).warm(t.shaderSrc!) : (this.gen ??= new GeneratorRenderer(this.gl!)).isReady(t.mode!);
    if (ok) this.ready.add(key);
    this.building = ok ? null : { key, tile: t };
    return ok;
  }

  private tick = (now: number) => {
    const allVisible = [...this.tiles].filter(t => t.visible && t.canvas.isConnected);
    if (!allVisible.length) { this.raf = 0; this.lastFrame = 0; return; }        // nothing on screen: stop until something is
    this.raf = requestAnimationFrame(this.tick);
    if (typeof document !== 'undefined' && document.hidden) return;
    const gap = this.lastFrame ? now - this.lastFrame : 16; this.lastFrame = now;
    this.budget = gap > 25 ? Math.max(LEAST_MS, this.budget * 0.7) : Math.min(BUDGET_MS, this.budget + 0.03);
    const gl = this.gl; if (!gl) return;
    const time = (now - this.t0) / 1000;

    // Longest-waiting tiles first, until this frame's GPU time is spent. A heavy tile moves at a lower rate.
    const visible: FxPreviewTileRef[] = []; let spend = 0;
    for (const t of allVisible.filter(t => now - (t.drawn ?? 0) >= Math.max(TILE_GAP, (this.cost.get(costKey(t)) ?? 0) * 10) - 4).sort((x, y) => (x.drawn ?? 0) - (y.drawn ?? 0))) {
      if (this.dead.has(costKey(t))) continue;
      const strip = t.kind === 'gen' && t.mode && !hasGenerator(t.mode) ? fluxStrip(t.mode) : null;
      if (strip) {
        const img = stillImage(strip), ctx = img && t.canvas.getContext('2d');
        if (img && ctx) { drawStrip(ctx, img, time, t.canvas.width, t.canvas.height); t.drawn = now; }
        continue;
      }
      if (!this.built(t)) continue;
      const ms = this.cost.get(costKey(t)) ?? UNKNOWN_MS;
      if (visible.length && spend + ms > this.budget) break;
      visible.push(t); spend += ms;
    }
    if (!visible.length) return;

    // One animated source frame + synthetic audio, shared by every tile this frame.
    // previewSource returns a NEW canvas unless the one passed already matches PW×PH,
    // so capture the return — otherwise the first frame uploads a blank canvas forever.
    // It draws a real photo (from previewAssets) when present, else the synthetic
    // reference pattern. Only tiles that transform a source (fx/look/trans) need it.
    const needSrc = visible.some(t => !t.kind || t.kind === 'fx' || t.kind === 'look' || t.kind === 'trans');
    if (needSrc) { this.srcCanvas = previewSource(PW, PH, Math.floor(time * 24), this.srcCanvas, 0); uploadElement(gl, this.srcTex, this.srcCanvas); }
    // A visibly different "incoming" frame, only needed when a transition tile is on screen.
    const needTrans = visible.some(t => t.kind === 'trans');
    if (needTrans) { this.srcCanvas2 = previewSource(PW, PH, Math.floor(time * 24) + 47, this.srcCanvas2, 1); uploadElement(gl, this.srcTex2, this.srcCanvas2); }
    for (let i = 0; i < 256; i++) {
      this.freq[i] = Math.max(0, Math.min(255, 150 * Math.exp(-i / 42) * (0.6 + 0.4 * Math.sin(time * 2.2 - i * 0.05)) + 26));
      this.wave[i] = Math.max(0, Math.min(255, 128 + 62 * Math.sin(time * 6 + i * 0.19)));
    }
    try { this.audio.updateFromArrays(this.freq, this.wave, 48000); } catch { /* audio optional */ }

    const tickStart = performance.now();
    for (const tile of visible) {
      if (performance.now() - tickStart > 4) break;          // the page's own time is shared with live output too
      const key = costKey(tile); tile.drawn = now;
      const timing = this.timer.begin(ms => { const c = this.cost.get(key); this.cost.set(key, c === undefined ? ms : c + (ms - c) * 0.3); });
      try {
        let out: WebGLTexture;
        if (tile.kind === 'gen' && tile.mode && hasGenerator(tile.mode)) {
          out = (this.gen ??= new GeneratorRenderer(gl)).render('fxprev:' + tile.mode, tile.mode, PW, PH, { time, audio: this.audio, colors: tile.colors || [], params: tile.params || [] });
        } else if(tile.kind==='gen'&&tile.mode&&MODE_TO_FLUX_SCENE[tile.mode]){
          if(!fluxPreview){
            if(!fluxPreviewLoading){fluxPreviewLoading=true;void import('../core/flux').then(m=>{fluxPreview=m;}).catch(()=>{fluxPreviewLoading=false;});}
            continue;
          }
          const canvas=fluxPreview.renderFluxLatest({scene:MODE_TO_FLUX_SCENE[tile.mode] as any},PW,PH,time,SILENT_AUDIO);
          if(!canvas)continue;
          const ctx=tile.canvas.getContext('2d');
          if(ctx){if(tile.canvas.width!==PW||tile.canvas.height!==PH){tile.canvas.width=PW;tile.canvas.height=PH;}ctx.drawImage(canvas,0,0,PW,PH);}
          continue;
        } else if (tile.kind === 'shader' && tile.shaderSrc) {
          out = (this.shader ??= new ShaderRenderer(gl)).render('fxprev:shader', tile.shaderSrc, PW, PH, { time, audio: this.audio, params: tile.params || [], fit: 1 });
          if (this.shader.errorOf(tile.shaderSrc)) { this.dead.add(key); continue; }      // will not build here: keep the picture
        } else if (tile.kind === 'trans' && tile.transId) {
          if (!this.trans) this.trans = new ForgeTransitionRenderer(gl);
          const progress = Math.sin(time * 1.4) * 0.5 + 0.5; // ping-pong so both directions read
          out = this.trans.render(this.srcTex, this.srcTex2, PW, PH, { id: tile.transId, progress, time, params: tile.transParams });
        } else if (tile.kind === 'look' && tile.look?.length) {
          // A look is a stack: chain each effect onto the previous output, honouring per-step mix.
          let tex: WebGLTexture = this.srcTex;
          for (let i = 0; i < tile.look.length; i++) {
            const st = tile.look[i];
            tex = this.renderer.render('fxprev:look:' + (tile.effectId || '') + ':' + i, st.effectId, st.params, tex, PW, PH, { time, audio: this.audio }, undefined, st.mix != null ? { mix: st.mix } : undefined);
          }
          out = tex;
        } else {
          out = this.renderer.render('fxprev:' + tile.effectId, tile.effectId!, tile.params || [], this.srcTex, PW, PH, { time, audio: this.audio });
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, PW, PH); gl.disable(gl.BLEND);
        gl.useProgram(this.blit); gl.bindVertexArray(this.quad);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, out); gl.uniform1i(this.uTex, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
        const ctx = tile.canvas.getContext('2d');
        if (ctx) { ctx.clearRect(0, 0, tile.canvas.width, tile.canvas.height); ctx.drawImage(this.glCanvas, 0, 0, tile.canvas.width, tile.canvas.height); }
      } catch { /* one bad effect must not kill the loop */ } finally { if (timing) this.timer.end(); }
    }
  };
}

export const fxPreview = new FxPreviewEngine();
