// slicedLook — for the few looks too heavy to draw whole in one frame even at the smallest size.
//
// The picture is drawn a band at a time over a few frames, with time and sound held still so the bands match, and the
// screen gets a fresh blend between the last two finished pictures on every frame. The show never drops a frame; the
// look itself moves a little softer and about a tenth of a second behind.
import { type GL, type RenderTarget, createProgram, makeTarget } from './glUtil';

const VS = `#version 300 es
layout(location=0) in vec2 aPos; out vec2 vUv;
void main(){ vUv = aPos*0.5+0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uA, uB; uniform float uK;
void main(){ o = mix(texture(uA, vUv), texture(uB, vUv), uK); }`;

interface State<F> { a?: RenderTarget; b?: RenderTarget; back?: RenderTarget; out?: RenderTarget; band: number; bands: number; held: F | null; audio: RenderTarget; whole: number; key: string }

export class SlicedLook<F extends { audio: { tex: WebGLTexture } }> {
  private st = new Map<string, State<F>>();
  private prog: WebGLProgram; private u: (WebGLUniformLocation | null)[]; private read: WebGLFramebuffer;
  constructor(private gl: GL, private quad: WebGLVertexArrayObject) {
    this.prog = createProgram(gl, VS, FS); this.u = ['uA', 'uB', 'uK'].map(n => gl.getUniformLocation(this.prog, n)); this.read = gl.createFramebuffer()!;
  }

  /** Draw one band of the look and return this frame's blend. `draw` renders the whole look into the bound target; the scissor keeps it to the band. */
  run(id: string, key: string, w: number, h: number, bands: number, now: F, draw: (t: RenderTarget, f: F, bands: number) => void): RenderTarget {
    const gl = this.gl; let s = this.st.get(id);
    if (!s) { s = { band: 0, bands, held: null, audio: makeTarget(gl, 512, 2), whole: 0, key }; this.st.set(id, s); }
    if (s.key !== key || (s.back && (s.back.width !== w || s.back.height !== h))) { s.key = key; s.band = 0; s.whole = 0; s.held = null; }
    if (!s.held) {
      // A new picture starts: hold this moment's settings and sound for all of its bands.
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.read);
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, now.audio.tex, 0);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s.audio.tex); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, 512, 2);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      const { bass, mid, treble, level } = now.audio as any;
      s.held = { ...now, audio: { tex: s.audio.tex, bass, mid, treble, level } }; s.band = 0; s.bands = bands;
    }
    s.back = makeTarget(gl, w, h, s.back);
    const y0 = Math.floor(h * s.band / s.bands), y1 = Math.floor(h * (s.band + 1) / s.bands);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(0, y0, w, Math.max(1, y1 - y0));
    draw(s.back, s.held, s.bands); gl.disable(gl.SCISSOR_TEST);
    if (++s.band >= s.bands) { const old = s.a; s.a = s.b; s.b = s.back; s.back = old; s.held = null; s.band = 0; s.whole++; }
    if (s.whole < 2) return s.b ?? s.back!;                      // the first picture fills in; from the second on, blend
    s.out = makeTarget(gl, w, h, s.out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.out.fbo); gl.viewport(0, 0, w, h); gl.disable(gl.BLEND);
    gl.useProgram(this.prog); gl.bindVertexArray(this.quad);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, (s.a ?? s.b)!.tex); gl.uniform1i(this.u[0], 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, s.b!.tex); gl.uniform1i(this.u[1], 1);
    gl.uniform1f(this.u[2], s.band / s.bands);
    gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
    return s.out;
  }

  release(id: string) {
    const s = this.st.get(id); if (!s) return;
    for (const t of [s.a, s.b, s.back, s.out, s.audio]) if (t) { this.gl.deleteTexture(t.tex); this.gl.deleteFramebuffer(t.fbo); }
    this.st.delete(id);
  }
  dispose() { for (const id of [...this.st.keys()]) this.release(id); this.gl.deleteProgram(this.prog); this.gl.deleteFramebuffer(this.read); }
}
