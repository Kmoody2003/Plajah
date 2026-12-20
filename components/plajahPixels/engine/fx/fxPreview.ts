// fxPreview.ts — the shared live-preview engine behind the app's animated
// thumbnail galleries (Fabula FX + looks + transitions + generators, and Plajah
// Pixels shaders + generators). It is the universal preview primitive.
//
// One WebGL2 context runs the real renderers (FxRenderer / ShaderRenderer /
// GeneratorRenderer / ForgeTransitionRenderer) and presents each into a per-tile
// 2D canvas via drawImage — the "one context → many canvases" pattern, so
// hundreds of tiles never hit the browser's ~16 live-context cap. Only on-screen
// tiles (IntersectionObserver) render, at a ~30fps budget, and the loop sleeps
// when the tab is hidden or nothing is visible.
import { FxRenderer } from './fxRenderer';
import { AudioTexture } from '../core/audioTexture';
import { GeneratorRenderer, hasGenerator } from '../core/generators';
import { ShaderRenderer } from '../core/shaderRenderer';
import { ForgeTransitionRenderer } from './transitionRenderer';
import { createGL, createProgram, createFullscreenQuad, makeSourceTexture, uploadElement, type GL } from '../core/glUtil';
import { previewSource } from './previewScene';
import { MODE_TO_FLUX_SCENE } from '../../types';
import { SILENT_AUDIO } from '../../../../services/fabula/fluxNode';
let fluxPreview:typeof import('../core/flux')|undefined;
let fluxPreviewLoading=false;

const PW = 320, PH = 180; // internal render size; tiles downscale from this
const MAX_PER_FRAME = 10; // cap GPU work per frame; extra visible tiles render round-robin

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
}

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
  private raf = 0; private t0 = 0; private lastFrame = 0; private rr = 0;
  private freq = new Uint8Array(256); private wave = new Uint8Array(256);
  private failed = false;

  private init(): boolean {
    if (this.gl) return true;
    if (this.failed || typeof document === 'undefined') return false;
    try {
      this.glCanvas = document.createElement('canvas'); this.glCanvas.width = PW; this.glCanvas.height = PH;
      const gl = createGL(this.glCanvas); if (!gl) { this.failed = true; return false; }
      this.gl = gl;
      this.renderer = new FxRenderer(gl);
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

  register(tile: FxPreviewTileRef) { this.tiles.add(tile); this.ensureLoop(); }
  unregister(tile: FxPreviewTileRef) { this.tiles.delete(tile); if (!this.tiles.size) this.stop(); }
  setVisible(tile: FxPreviewTileRef, v: boolean) { tile.visible = v; if (v) this.ensureLoop(); }

  private ensureLoop() { if (!this.raf && this.init()) { if (!this.t0) this.t0 = performance.now(); this.raf = requestAnimationFrame(this.tick); } }
  private stop() { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; }

  /** Generator modes whose first render (shader compile start) has happened. */
  private warmed = new Set<string>();

  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    if (typeof document !== 'undefined' && document.hidden) return;
    if (now - this.lastFrame < 33) return; // ~30fps
    this.lastFrame = now;
    const gl = this.gl; if (!gl) return;
    const time = (now - this.t0) / 1000;

    const allVisible = [...this.tiles].filter(t => t.visible && t.canvas.isConnected);
    if (!allVisible.length) return; // nothing on screen — idle (RAF still armed, but no GPU work)
    // Budget: render at most MAX_PER_FRAME tiles per frame, round-robin, so a dense
    // grid of heavy shaders degrades to a lower per-tile fps instead of stalling.
    let visible = allVisible;
    if (allVisible.length > MAX_PER_FRAME) {
      const start = this.rr % allVisible.length;
      visible = [];
      for (let i = 0; i < MAX_PER_FRAME; i++) visible.push(allVisible[(start + i) % allVisible.length]);
      this.rr = (this.rr + MAX_PER_FRAME) % allVisible.length;
    }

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

    // These tiles share the main thread with live output (Stage Program, Tela playback): never let a
    // grid of them eat a frame. One NEW shader starts compiling per tick (opening the Visualizers tab
    // used to kick off ten at once — 0.5–4 s each on Quadro FXC), and a tick stops after ~4 ms;
    // the round-robin picks up the rest next time.
    const tickStart = performance.now();
    let newCompiles = 0;
    for (const tile of visible) {
      if (performance.now() - tickStart > 4) break;
      if (tile.kind === 'gen' && tile.mode && !this.warmed.has(tile.mode)) {
        if (newCompiles >= 1) continue;
        newCompiles++;
        this.warmed.add(tile.mode);
      }
      try {
        let out: WebGLTexture;
        if (tile.kind === 'gen' && tile.mode && hasGenerator(tile.mode)) {
          if (!this.gen) this.gen = new GeneratorRenderer(gl);
          out = this.gen.render('fxprev:' + tile.mode, tile.mode, PW, PH, { time, audio: this.audio, colors: tile.colors || [], params: tile.params || [] });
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
          if (!this.shader) this.shader = new ShaderRenderer(gl);
          out = this.shader.render('fxprev:shader:' + (tile.effectId || ''), tile.shaderSrc, PW, PH, { time, audio: this.audio, params: tile.params || [] });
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
      } catch { /* one bad effect must not kill the loop */ }
    }
  };
}

export const fxPreview = new FxPreviewEngine();
