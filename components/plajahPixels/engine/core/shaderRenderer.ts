// ShaderRenderer — renders a user Shadertoy-style fragment shader into a layer
// texture, exactly like GeneratorRenderer does for built-in generators, so shaders
// composite in the single-surface pipeline (live preview AND the deterministic
// offline render). Same audio convention: iChannel0 (the shared 512×2 AudioTexture)
// at TEXTURE2, iBass/iMid/iTreble/iLevel, iParam0..3, plus iTime injected by the
// caller — which is what makes it frame-deterministic and exportable (unlike
// butterchurn/milkdrop). A "generator clip" can thus carry a built-in mode OR a
// shader; both render everywhere.

import { GL, RenderTarget, createProgram, startProgram, programDone, finishProgram, createFullscreenQuad, makeTarget, type PendingProgram } from './glUtil';
import { PacedLayer } from './pacedLayer';
import { SlicedLook } from './slicedLook';
import { sourceKey } from './vizPace';

const VS = `#version 300 es
layout(location=0) in vec2 aPos;
void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }`;

// Matches ShaderLayer's surface so existing user shaders compile unchanged.
const HEADER = `#version 300 es
precision highp float;
out vec4 _frag;
uniform vec3 iResolution;
uniform float iTime;
uniform float iTimeDelta;
uniform int iFrame;
uniform vec4 iMouse;
uniform sampler2D iChannel0;
uniform float iBass, iMid, iTreble, iLevel;
uniform float iParam0, iParam1, iParam2, iParam3;
uniform float iSanctuary;
uniform float uFit;
`;
const MAIN = `
void main(){
  vec2 R = iResolution.xy;
  float aspect = R.x / max(R.y, 1.0);
  float fitScale = uFit > 0.0 ? uFit : 1.32 * max(1.0, 1.7777778 / max(aspect, 0.1));
  vec2 fc = 0.5 * R + (gl_FragCoord.xy - 0.5 * R) * fitScale;
  vec4 c = vec4(0.0,0.0,0.0,1.0);
  mainImage(c, fc);
  _frag = c;
}
`;

const U_NAMES = ['iResolution', 'iTime', 'iTimeDelta', 'iFrame', 'iMouse', 'iChannel0', 'iBass', 'iMid', 'iTreble', 'iLevel', 'iParam0', 'iParam1', 'iParam2', 'iParam3', 'iSanctuary', 'uFit'];

export interface ShaderContext {
  time: number;
  audio: { tex: WebGLTexture; bass: number; mid: number; treble: number; level: number };
  params: number[];
  /** Framing: 1 = the shader's own (what ShaderLayer shows). Left out = the wider layer framing. */
  fit?: number;
  /** Bind the meditation rules (see ShaderLayer). */
  sanctuary?: boolean;
  mouse?: [number, number, number, number];
  frame?: number;
  delta?: number;
}

export class ShaderRenderer {
  private quad: WebGLVertexArrayObject;
  // Program cache keyed by EXACT source (compiling is a stall; switching back to a
  // seen shader is then instant). null program = a source that failed to compile.
  private progs = new Map<string, { p: WebGLProgram | null; u: Record<string, WebGLUniformLocation | null> }>();
  private pool = new Map<string, RenderTarget>();
  /** Shaders compiling in the background (see warm). */
  private pending = new Map<string, PendingProgram>();
  private parallel: { COMPLETION_STATUS_KHR: number } | null | undefined;

  private errors = new Map<string, string>();
  private paced?: PacedLayer;
  private sliced?: SlicedLook<ShaderContext>;

  /** live: draw at the size this GPU can hold (vizPace). Leave off for exports and stills, which must be exact. */
  constructor(private gl: GL, opts: { live?: boolean } = {}) {
    this.quad = createFullscreenQuad(gl);
    if (opts.live) this.paced = new PacedLayer(gl, this.quad, true);
  }

  /** The compiler's message for a source that would not build, else null. */
  errorOf(src: string): string | null { return this.errors.get(src) ?? null; }

  /** A layer is gone: free its buffers, keep the built shaders. */
  releaseLayer(id: string) {
    this.paced?.release(id); this.sliced?.release(id);
    const t = this.pool.get(id); if (t) { this.gl.deleteTexture(t.tex); this.gl.deleteFramebuffer(t.fbo); this.pool.delete(id); }
  }

  /** Compile without blocking the thread. True once render() can draw it (or knows it is broken). */
  warm(src: string): boolean {
    if (this.progs.has(src)) return true;
    if (this.parallel === undefined) this.parallel = this.gl.getExtension('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null;
    let pp = this.pending.get(src);
    if (!pp) { pp = startProgram(this.gl, VS, HEADER + '\n' + src + '\n' + MAIN); this.pending.set(src, pp); }
    if (!programDone(this.gl, pp, this.parallel)) return false;
    this.program(src);
    return true;
  }

  private program(src: string) {
    let entry = this.progs.get(src);
    if (!entry) {
      let p: WebGLProgram | null = null;
      const pp = this.pending.get(src);
      this.pending.delete(src);
      try { p = pp ? finishProgram(this.gl, pp) : createProgram(this.gl, VS, HEADER + '\n' + src + '\n' + MAIN); }
      catch (e) { this.errors.set(src, String((e as Error)?.message || e)); console.warn('[ShaderRenderer] compile failed:', (e as Error)?.message || e); p = null; }
      const u: Record<string, WebGLUniformLocation | null> = {};
      if (p) for (const n of U_NAMES) u[n] = this.gl.getUniformLocation(p, n);
      entry = { p, u };
      this.progs.set(src, entry);
    }
    return entry;
  }

  /** Render `src` into a pooled texture (keyed by layer id) and return it. */
  render(id: string, src: string, w: number, h: number, ctx: ShaderContext): WebGLTexture {
    const gl = this.gl;
    // On screen, never wait for the compiler: the layer keeps its last picture (black at first) until the look is built.
    if (this.paced && !this.warm(src)) {
      const last = this.pool.get(id); if (last) return last.tex;
      const t = makeTarget(gl, 2, 2); this.pool.set(id, t);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); return t.tex;
    }
    const { p, u } = this.program(src), cost = this.paced ? sourceKey(src) : '', W = w, H = h;
    if (this.paced && p) ({ w, h } = this.paced.size(id, cost, w, h));
    const bands = this.paced && p ? this.paced.bands(id) : 1;
    if (bands > 1) {
      this.sliced ??= new SlicedLook(gl, this.quad);
      const t = this.sliced.run(id, cost, w, h, bands, ctx, (into, held, n) => this.draw(p!, u, into, held, W, H, id, cost, w * h / n, n));
      return this.paced!.finish(id, t, W, H);
    }
    this.sliced?.release(id);
    const target = makeTarget(gl, w, h, this.pool.get(id));
    this.pool.set(id, target);

    if (!p) { // bad shader → transparent
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo); gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return target.tex;
    }
    this.draw(p, u, target, ctx, W, H, id, cost, w * h);
    return this.paced ? this.paced.finish(id, target, W, H) : target.tex;
  }

  /** The look itself, into `target`. `px` = pixels really drawn (a band draws fewer). */
  private draw(p: WebGLProgram, u: Record<string, WebGLUniformLocation | null>, target: RenderTarget, ctx: ShaderContext, W: number, H: number, id: string, cost: string, px: number, bands = 1) {
    const gl = this.gl, w = target.width, h = target.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, w, h);

    gl.disable(gl.BLEND);
    gl.useProgram(p);
    gl.bindVertexArray(this.quad);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, ctx.audio.tex);
    gl.uniform1i(u.iChannel0, 2);
    gl.uniform3f(u.iResolution, w, h, 1);
    gl.uniform1f(u.iTime, ctx.time);
    gl.uniform1f(u.iTimeDelta, ctx.delta ?? 1 / 60);
    gl.uniform1i(u.iFrame, ctx.frame ?? Math.max(0, Math.floor(ctx.time * 60)));
    const m = ctx.mouse, mx = w / W, my = h / H;
    gl.uniform4f(u.iMouse, m ? m[0] * mx : 0, m ? m[1] * my : 0, m ? m[2] * mx : 0, m ? m[3] * my : 0);
    gl.uniform1f(u.iSanctuary, ctx.sanctuary ? 1 : 0);
    gl.uniform1f(u.uFit, ctx.fit ?? 0);
    gl.uniform1f(u.iBass, ctx.audio.bass);
    gl.uniform1f(u.iMid, ctx.audio.mid);
    gl.uniform1f(u.iTreble, ctx.audio.treble);
    gl.uniform1f(u.iLevel, ctx.audio.level);
    gl.uniform1f(u.iParam0, ctx.params[0] ?? 0.5);
    gl.uniform1f(u.iParam1, ctx.params[1] ?? 0.5);
    gl.uniform1f(u.iParam2, ctx.params[2] ?? 0.5);
    gl.uniform1f(u.iParam3, ctx.params[3] ?? 0.5);

    this.paced?.begin(id, cost, px, bands);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.paced?.end();
    gl.bindVertexArray(null);
  }

  dispose() {
    const gl = this.gl;
    this.progs.forEach(e => { if (e.p) gl.deleteProgram(e.p); });
    this.pool.forEach(t => { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); });
    this.paced?.dispose(); this.sliced?.dispose();
    this.progs.clear(); this.pool.clear();
  }
}
