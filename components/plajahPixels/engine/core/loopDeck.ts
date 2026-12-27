// loopDeck — any live layer as a beat loop held on the graphics card.
//
// The deck listens to a layer while it plays, keeps the next few beats of it as frames, and from then on plays those
// frames in step with the music. A loop costs two texture reads a pixel whatever the look cost, so a stack of heavy looks
// becomes a stack of light ones. Frames are packed on the GPU as BC7 (a quarter of the memory; the format game textures
// use) and never pass through JavaScript; without BC7 they stay plain and smaller.
//
// Any picture loops: the frames caught just before the loop starts are faded in under its end, so the seam cannot be seen.
import { createFullscreenQuad, createProgram, finishProgram, makeTarget, programDone, startProgram, type GL, type PendingProgram, type RenderTarget } from './glUtil';

export type LoopBeats = 4 | 8 | 16;
const VS = `#version 300 es
layout(location=0) in vec2 a; out vec2 uv; void main(){ uv = a*.5 + .5; gl_Position = vec4(a, 0., 1.); }`;
const COPY = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D t; out vec4 o; void main(){ o = vec4(texture(t, uv).rgb, 1.); }`;
/** One 4x4 block per pixel: BC7 mode 6, two end colours of 7+1 bits a channel and sixteen steps between them. */
const PACK = `#version 300 es
precision highp float; precision highp int; uniform sampler2D t; out uvec4 o;
void main(){
  ivec2 b = ivec2(gl_FragCoord.xy)*4, last = textureSize(t, 0) - 1; vec3 c[16], m = vec3(0.); for (int i = 0; i < 16; i++) { c[i] = texelFetch(t, min(b + ivec2(i & 3, i >> 2), last), 0).rgb*255.; m += c[i]; } m /= 16.;
  vec3 r = vec3(0.), g = vec3(0.), bl = vec3(0.); for (int i = 0; i < 16; i++) { vec3 d = c[i] - m; r += d*d.r; g += d*d.g; bl += d*d.b; }
  vec3 ax = r.r > g.g ? (r.r > bl.b ? r : bl) : (g.g > bl.b ? g : bl); for (int k = 0; k < 3; k++) { ax = vec3(dot(r, ax), dot(g, ax), dot(bl, ax)); ax /= max(max(abs(ax.x), abs(ax.y)), max(abs(ax.z), 1e-6)); } ax = dot(ax, ax) > 0. ? normalize(ax) : vec3(.577);
  float lo = 1e9, hi = -1e9; for (int i = 0; i < 16; i++) { float s = dot(c[i] - m, ax); lo = min(lo, s); hi = max(hi, s); }
  vec3 e0 = clamp(m + ax*lo, 0., 255.), e1 = clamp(m + ax*hi, 0., 255.);
  uvec3 a0 = uvec3(clamp(floor((e0 - 0.)/2. + .5), 0., 127.)), a1 = uvec3(clamp(floor((e0 - 1.)/2. + .5), 0., 127.)), b0 = uvec3(clamp(floor(e1/2. + .5), 0., 127.)), b1 = uvec3(clamp(floor((e1 - 1.)/2. + .5), 0., 127.));
  vec3 d0 = vec3(a0*2u) - e0, d1 = vec3(a1*2u + 1u) - e0, d2 = vec3(b0*2u) - e1, d3 = vec3(b1*2u + 1u) - e1; uint p0 = dot(d1, d1) < dot(d0, d0) ? 1u : 0u, p1 = dot(d3, d3) < dot(d2, d2) ? 1u : 0u; uvec3 q0 = p0 == 1u ? a1 : a0, q1 = p1 == 1u ? b1 : b0;
  vec3 f0 = vec3(q0*2u + p0), f1 = vec3(q1*2u + p1), dir = f1 - f0; float len = dot(dir, dir); uint ix[16]; for (int i = 0; i < 16; i++) ix[i] = len < .5 ? 0u : uint(clamp(floor(dot(c[i] - f0, dir)/len*15. + .5), 0., 15.));
  if (ix[0] > 7u) { uvec3 q = q0; q0 = q1; q1 = q; uint p = p0; p0 = p1; p1 = p; for (int i = 0; i < 16; i++) ix[i] = 15u - ix[i]; }
  o.x = 64u | q0.r << 7 | q1.r << 14 | q0.g << 21 | (q1.g & 15u) << 28; o.y = q1.g >> 4 | q0.b << 3 | q1.b << 10 | 127u << 17 | 127u << 24 | p0 << 31;
  o.z = p1 | ix[0] << 1; for (int i = 1; i < 8; i++) o.z |= ix[i] << (i*4); o.w = 0u; for (int i = 8; i < 16; i++) o.w |= ix[i] << ((i - 8)*4);
}`;
const PLAY = `#version 300 es
precision highp float; precision highp sampler2DArray; in vec2 uv; uniform sampler2DArray t; uniform vec4 f; uniform vec2 k; out vec4 o;   // f: this frame, the next, the same two before the loop. k: between frames, seam
void main(){ vec3 c = mix(texture(t, vec3(uv, f.x)).rgb, texture(t, vec3(uv, f.y)).rgb, k.x); if (k.y > 0.) c = mix(c, mix(texture(t, vec3(uv, f.z)).rgb, texture(t, vec3(uv, f.w)).rgb, k.x), k.y); o = vec4(c, 1.); }`;

/** Where a loop stands at a beat: which stored frames to show. Frames 0..lead-1 were caught before the loop's first beat. */
export function loopFrames(beat: number, start: number, beats: number, frames: number, lead: number) {
  const p = ((beat - start) / beats % 1 + 1) % 1 * frames, i = Math.floor(p), j = (i + 1) % frames, into = p - (frames - lead);
  // under the last `lead` frames the lead-in fades up; it ends exactly where frame 0 begins
  const seam = into > 0 ? into / lead : 0, l = Math.max(0, Math.floor(into)); return { a: lead + i, b: lead + j, la: Math.min(l, lead - 1), lb: l + 1 < lead ? l + 1 : lead, mix: p - i, seam: seam * seam * (3 - 2 * seam) };
}
/** How many frames a loop keeps: as smooth as memory allows, never more than 30 a second. */
export function loopSize(beats: number, bpm: number, packed: boolean) { const most = packed ? 96 : 48, frames = Math.max(16, Math.min(most, Math.round(beats * 60 / bpm * 30))); return { frames, lead: Math.max(4, Math.round(frames / 6)) }; }

interface Loop { key: string; beats: number; frames: number; lead: number; start: number; next: number; w: number; h: number; tex: WebGLTexture; small: RenderTarget; block?: { tex: WebGLTexture; fbo: WebGLFramebuffer }; out?: RenderTarget; queue: { buf: WebGLBuffer; sync: WebGLSync; from: number; to: number }[]; free: WebGLBuffer[]; ready: boolean }

export class LoopDeck {
  private quad: WebGLVertexArrayObject; private bptc: { COMPRESSED_RGBA_BPTC_UNORM_EXT: number } | null; private parallel: { COMPLETION_STATUS_KHR: number } | null;
  private pend: Record<string, PendingProgram> = {}; private progs: Record<string, { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }> = {}; private loops = new Map<string, Loop>(); private up: WebGLTexture | null = null; private asked = new Map<string, { key: string; beat: number }>();
  /** @param pack  false: keep plain frames (tests, and devices without BC7) */
  constructor(private gl: GL, pack = true) { this.quad = createFullscreenQuad(gl); this.bptc = pack ? gl.getExtension('EXT_texture_compression_bptc') as never : null; this.parallel = gl.getExtension('KHR_parallel_shader_compile') as never; }
  get packed() { return !!this.bptc; }

  /** The loop's picture at this beat once it is caught, else null: draw the layer live and hand it to `feed`. */
  play(id: string, key: string, beats: number, beat: number, w: number, h: number): WebGLTexture | null {
    const l = this.loops.get(id); if (!l || l.key !== key || l.beats !== beats) return null;
    if (l.queue.length) this.land(l); if (!l.ready) return null;
    const gl = this.gl, f = loopFrames(beat, l.start, l.beats, l.frames, l.lead), q = this.use('play', PLAY), out = l.out = makeTarget(gl, w, h, l.out); if (!q) return null;
    this.into(out.fbo, w, h); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, l.tex); gl.uniform1i(q.u.t, 0); gl.uniform4f(q.u.f, f.a, f.b, f.la, f.lb); gl.uniform2f(q.u.k, f.mix, f.seam); this.tri(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null); return out.tex;
  }

  /** The layer's live picture this frame. Starts on a beat, and catches a frame whenever one is due. */
  feed(id: string, key: string, beats: number, beat: number, bpm: number, src: WebGLTexture | TexImageSource, w: number, h: number) {
    const gl = this.gl; if (!this.build()) return; let l = this.loops.get(id);
    if (l && (l.key !== key || l.beats !== beats)) { this.release(id); l = undefined; }
    // a slider being dragged is a new look every frame: wait until it has held still for a beat
    if (!l) { const q = this.asked.get(id); if (!q || q.key !== key + beats) { this.asked.set(id, { key: key + beats, beat }); return; } if (beat - q.beat < 1) return; }
    if (!l) this.loops.set(id, l = this.make(key, beats, beat, bpm, w, h)); if (l.ready) return;
    const total = l.frames + l.lead, due = Math.floor((beat - l.start) / l.beats * l.frames) + l.lead; if (l.next >= total || due < l.next) return;
    let tex = src as WebGLTexture; if (!(src instanceof WebGLTexture)) { tex = this.up ??= gl.createTexture()!; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src as TexImageSource); } catch { return; } finally { gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); } }
    gl.bindTexture(gl.TEXTURE_2D, tex); for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR); for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    const from = l.next, to = Math.min(total - 1, due); l.next = to + 1;       // a late frame also fills the ones it missed
    this.pass('copy', COPY, tex, l.small.fbo, l.w, l.h);
    if (l.block && this.bptc) {
      const bw = l.w / 4, bh = l.h / 4, size = bw * bh * 16; this.pass('pack', PACK, l.small.tex, l.block.fbo, bw, bh);
      const buf = l.free.pop() ?? gl.createBuffer()!; gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf); gl.bufferData(gl.PIXEL_PACK_BUFFER, size, gl.STREAM_COPY); gl.readPixels(0, 0, bw, bh, gl.RGBA_INTEGER, gl.UNSIGNED_INT, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      l.queue.push({ buf, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!, from, to }); this.land(l);
    } else { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, l.small.fbo); gl.bindTexture(gl.TEXTURE_2D_ARRAY, l.tex); for (let i = from; i <= to; i++) gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, 0, 0, l.w, l.h); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null); l.ready = l.next >= total; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  isReady(id: string) { return !!this.loops.get(id)?.ready; }
  /** 0..1 while a loop is being caught. */
  progress(id: string) { const l = this.loops.get(id); return l ? l.next / (l.frames + l.lead) : 0; }
  bytes() { let n = 0; for (const l of this.loops.values()) n += l.w * l.h * (l.frames + l.lead) * (l.block ? 1 : 4); return n; }

  /** Frames whose pack has finished go into the loop; nothing waits for the graphics card. */
  private land(l: Loop) {
    const gl = this.gl, bw = l.w / 4, bh = l.h / 4;
    for (let n = 0; n < 2 && l.queue.length; n++) {
      const q = l.queue[0], s = gl.clientWaitSync(q.sync, 0, 0); if (s === gl.TIMEOUT_EXPIRED) break; l.queue.shift(); gl.deleteSync(q.sync);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, l.tex); gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, q.buf); for (let i = q.from; i <= q.to; i++) gl.compressedTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, l.w, l.h, 1, this.bptc!.COMPRESSED_RGBA_BPTC_UNORM_EXT, bw * bh * 16, 0); gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null); l.free.push(q.buf);
    }
    if (!l.queue.length && l.next >= l.frames + l.lead) { l.ready = true; l.free.forEach(b => gl.deleteBuffer(b)); l.free = []; }
  }
  private make(key: string, beats: number, beat: number, bpm: number, w: number, h: number): Loop {
    const gl = this.gl, { frames, lead } = loopSize(beats, bpm, this.packed), k = Math.min(1, (this.packed ? 1280 : 854) / Math.max(w, h)), W = Math.max(16, Math.round(w * k / 4) * 4), H = Math.max(16, Math.round(h * k / 4) * 4), tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, this.bptc?.COMPRESSED_RGBA_BPTC_UNORM_EXT ?? gl.RGBA8, W, H, frames + lead); for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, p, gl.LINEAR); for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, p, gl.CLAMP_TO_EDGE); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    let block: Loop['block']; if (this.bptc) { const t = gl.createTexture()!, fbo = gl.createFramebuffer()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, W / 4, H / 4); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); block = { tex: t, fbo }; }
    // the loop's first beat is the next whole one that leaves room for the lead-in
    return { key, beats, frames, lead, start: Math.ceil(beat + lead / frames * beats), next: 0, w: W, h: H, tex, small: makeTarget(gl, W, H), block, queue: [], free: [], ready: false };
  }
  /** The three small programs, built without stopping the picture. */
  private build() { let ok = true; for (const [n, s] of [['copy', COPY], ['pack', PACK], ['play', PLAY]] as const) { if (this.progs[n]) continue; const p = this.pend[n] ??= startProgram(this.gl, VS, s); if (!programDone(this.gl, p, this.parallel)) { ok = false; continue; } this.keep(n, finishProgram(this.gl, p)); } return ok; }
  private keep(n: string, p: WebGLProgram) { const u: Record<string, WebGLUniformLocation | null> = {}; for (const k of ['t', 'f', 'k']) u[k] = this.gl.getUniformLocation(p, k); return this.progs[n] = { p, u }; }
  private use(n: string, src: string) { const q = this.progs[n] ?? this.keep(n, createProgram(this.gl, VS, src)); this.gl.useProgram(q.p); return q; }
  private into(fbo: WebGLFramebuffer, w: number, h: number) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, w, h); gl.disable(gl.BLEND); }
  private tri() { const gl = this.gl; gl.bindVertexArray(this.quad); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null); }
  private pass(n: string, src: string, tex: WebGLTexture, fbo: WebGLFramebuffer, w: number, h: number) { const gl = this.gl, q = this.use(n, src); this.into(fbo, w, h); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(q.u.t, 0); this.tri(); }

  release(id: string) {
    this.asked.delete(id); const l = this.loops.get(id), gl = this.gl; if (!l) return; this.loops.delete(id); gl.deleteTexture(l.tex); for (const t of [l.small, l.out, l.block]) if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); }
    l.queue.forEach(q => { gl.deleteSync(q.sync); gl.deleteBuffer(q.buf); }); l.free.forEach(b => gl.deleteBuffer(b));
  }
  /** Drop every loop whose layer is not named. */
  keepOnly(ids: Set<string>) { for (const id of [...this.loops.keys()]) if (!ids.has(id)) this.release(id); }
  dispose() { this.keepOnly(new Set()); for (const q of Object.values(this.progs)) this.gl.deleteProgram(q.p); if (this.up) this.gl.deleteTexture(this.up); }
}
