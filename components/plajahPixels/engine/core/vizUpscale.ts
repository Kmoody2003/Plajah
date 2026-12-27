// vizUpscale — one-pass edge-aware upscale for WebGL2, the raw-GL sibling of playkit/render/gsrUpscale.ts (same idea:
// a direction-aware Lanczos-2 kernel on edges, plain bilinear on flat pixels, sharpening in the kernel's negative
// lobe). Visualizers are mostly smooth light, so most pixels take the four-tap path.
import { type GL, type RenderTarget, createProgram, makeTarget } from './glUtil';

const VS = `#version 300 es
layout(location=0) in vec2 aPos; out vec2 vUv;
void main(){ vUv = aPos*0.5+0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uIn;
float luma(vec4 s){ return s.r*0.5 + s.g + s.b*0.5; }
vec4 tap(ivec2 p){ return texelFetch(uTex, clamp(p, ivec2(0), ivec2(uIn)-1), 0); }
void edge(inout vec2 dir, inout float len, float w, float a, float b, float c, float d, float e){
  float dx = d-b, lx = clamp(abs(dx)/max(max(abs(d-c), abs(c-b)), 1.5e-5), 0.0, 1.0);
  float dy = e-a, ly = clamp(abs(dy)/max(max(abs(e-c), abs(c-a)), 1.5e-5), 0.0, 1.0);
  dir += vec2(dx, dy)*w; len += (lx*lx + ly*ly)*w;
}
vec2 gDir, gLen; float gLob, gClp; vec4 gSum; float gW;
void add(vec2 off, vec4 c){
  vec2 v = vec2(dot(off, gDir), dot(off, vec2(-gDir.y, gDir.x)))*gLen;
  float d2 = min(dot(v, v), gClp), b = 0.4*d2-1.0, a = gLob*d2-1.0;
  float w = (1.5625*b*b-0.5625)*a*a; gSum += c*w; gW += w;
}
void main(){
  vec2 pp = vUv*uIn - 0.5, fp = floor(pp), f = pp-fp; ivec2 i = ivec2(fp);
  vec4 F = tap(i), G = tap(i+ivec2(1,0)), J = tap(i+ivec2(0,1)), K = tap(i+ivec2(1,1));
  vec4 flat_ = mix(mix(F,G,f.x), mix(J,K,f.x), f.y);
  float fL = luma(F), gL = luma(G), jL = luma(J), kL = luma(K);
  float mn = min(min(fL,gL),min(jL,kL)), mx = max(max(fL,gL),max(jL,kL));
  if (mx-mn <= mx*0.0625+0.004) { o = flat_; return; }
  vec4 B = tap(i+ivec2(0,-1)), C = tap(i+ivec2(1,-1)), E = tap(i+ivec2(-1,0)), H = tap(i+ivec2(2,0));
  vec4 I = tap(i+ivec2(-1,1)), L = tap(i+ivec2(2,1)), N = tap(i+ivec2(0,2)), O = tap(i+ivec2(1,2));
  vec2 dir = vec2(0.0); float len = 0.0;
  edge(dir, len, (1.0-f.x)*(1.0-f.y), luma(B), luma(E), fL, gL, jL);
  edge(dir, len, f.x*(1.0-f.y),       luma(C), fL, gL, luma(H), kL);
  edge(dir, len, (1.0-f.x)*f.y,       fL, luma(I), jL, kL, luma(N));
  edge(dir, len, f.x*f.y,             gL, jL, kL, luma(L), luma(O));
  float r = dot(dir, dir); gDir = r < 3e-5 ? vec2(1.0, 0.0) : dir*inversesqrt(r);
  len = len*0.5; len *= len;
  float stretch = 1.0/max(abs(gDir.x), abs(gDir.y));
  gLen = vec2(1.0+(stretch-1.0)*len, 1.0-0.5*len);
  gLob = 0.5-0.29*len; gClp = 1.0/gLob; gSum = vec4(0.0); gW = 0.0;
  add(vec2(0,-1)-f, B); add(vec2(1,-1)-f, C); add(vec2(-1,0)-f, E); add(-f, F); add(vec2(1,0)-f, G); add(vec2(2,0)-f, H);
  add(vec2(-1,1)-f, I); add(vec2(0,1)-f, J); add(vec2(1,1)-f, K); add(vec2(2,1)-f, L); add(vec2(0,2)-f, N); add(vec2(1,2)-f, O);
  // Held to the four nearest pixels, so an edge never rings.
  o = clamp(gSum/gW, min(min(F,G),min(J,K)), max(max(F,G),max(J,K)));
}`;

export class VizUpscale {
  private prog: WebGLProgram; private uTex: WebGLUniformLocation | null; private uIn: WebGLUniformLocation | null;
  private pool = new Map<string, RenderTarget>();
  constructor(private gl: GL, private quad: WebGLVertexArrayObject) {
    this.prog = createProgram(gl, VS, FS); this.uTex = gl.getUniformLocation(this.prog, 'uTex'); this.uIn = gl.getUniformLocation(this.prog, 'uIn');
  }
  /** Bring `src` up to w × h, in a texture kept for layer `id`. */
  run(id: string, src: RenderTarget, w: number, h: number): WebGLTexture {
    const gl = this.gl, out = makeTarget(gl, w, h, this.pool.get(id)); this.pool.set(id, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo); gl.viewport(0, 0, w, h); gl.disable(gl.BLEND);
    gl.useProgram(this.prog); gl.bindVertexArray(this.quad);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src.tex); gl.uniform1i(this.uTex, 0); gl.uniform2f(this.uIn, src.width, src.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
    return out.tex;
  }
  /** Drop a layer's full-size buffer (it left, or it draws at full size now). */
  release(id: string) { const t = this.pool.get(id); if (t) { this.gl.deleteTexture(t.tex); this.gl.deleteFramebuffer(t.fbo); this.pool.delete(id); } }
  dispose() { for (const id of [...this.pool.keys()]) this.release(id); this.gl.deleteProgram(this.prog); }
}
