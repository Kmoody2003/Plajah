// Library cues: draw a Signature Series work (the Pixels/Stage visualizer library) straight to the
// screen, fed by the score-built spectrum (scoreSpectrum.ts) instead of a microphone or analyser.
// WebGL2 only (the library is GLSL ES 3.0); screens without it never get library cues. Shaders are
// compiled once per work and cached, and the library itself loads lazily.

import { SPEC_BINS, type ScoreSpectrum } from './scoreSpectrum';

/** The library's sets by mood, so a cue can ask for "calm" and get a fitting set. 3D works are
 *  excluded at render time (Series V raymarches; too heavy for a TV channel). */
export const LIBRARY_MOODS = {
  fierce: ['surge', 'ignition', 'combustion', 'impetus', 'vertigo', 'flux'],
  flowing: ['dilate', 'drift', 'refraction', 'crystalline', 'phosphor', 'equilibrium'],
  calm: ['stillpoint', 'vespers', 'numen', 'salon', 'manifesto'],
} as const;
export type LibraryMood = keyof typeof LIBRARY_MOODS;

export interface LibraryWork { id: string; name: string; set: string; kit3d: boolean; params: Array<{ name: string; def: number }>; body: string }

const VS = `#version 300 es
layout(location=0) in vec2 aPos;
void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }`;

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
uniform float uFade;
`;
// Same framing as the Pixels ShaderRenderer, so works look as they do there.
const MAIN = `
void main(){
  vec2 R = iResolution.xy;
  float aspect = R.x / max(R.y, 1.0);
  float fitScale = 1.32 * max(1.0, 1.7777778 / max(aspect, 0.1));
  vec2 fc = 0.5 * R + (gl_FragCoord.xy - 0.5 * R) * fitScale;
  vec4 c = vec4(0.0,0.0,0.0,1.0);
  mainImage(c, fc);
  _frag = vec4(c.rgb * uFade, 1.0);
}
`;
const U = ['iResolution', 'iTime', 'iTimeDelta', 'iFrame', 'iMouse', 'iChannel0', 'iBass', 'iMid', 'iTreble', 'iLevel', 'iParam0', 'iParam1', 'iParam2', 'iParam3', 'uFade'];

export class LibraryRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly buf: WebGLBuffer;
  private readonly tex: WebGLTexture;
  private readonly progs = new Map<string, { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> } | null>();

  constructor(gl: WebGL2RenderingContext, private readonly kit: string) {
    this.gl = gl;
    this.buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, SPEC_BINS, 2, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(SPEC_BINS * 2));
  }

  private program(work: LibraryWork) {
    if (this.progs.has(work.id)) return this.progs.get(work.id)!;
    const gl = this.gl;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'compile');
      return s;
    };
    let entry: { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> } | null = null;
    try {
      const p = gl.createProgram()!;
      gl.attachShader(p, compile(gl.VERTEX_SHADER, VS));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, `${HEADER}\n${this.kit}\n${work.body}\n${MAIN}`));
      gl.bindAttribLocation(p, 0, 'aPos');
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
      entry = { p, u: Object.fromEntries(U.map((n) => [n, gl.getUniformLocation(p, n)])) };
    } catch (e) {
      console.warn(`[notefield] library work ${work.id} unavailable:`, e);
    }
    this.progs.set(work.id, entry);
    return entry;
  }

  /** Draw `work`. Returns false if it could not compile here (the caller draws something else). */
  draw(work: LibraryWork, spec: ScoreSpectrum, p: { width: number; height: number; timeSec: number; fade: number }): boolean {
    const entry = this.program(work);
    if (!entry) return false;
    const gl = this.gl;
    const { u } = entry;
    gl.useProgram(entry.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SPEC_BINS, 2, gl.RED, gl.UNSIGNED_BYTE, spec.bytes);
    gl.uniform1i(u.iChannel0, 0);
    gl.uniform3f(u.iResolution, p.width, p.height, 1);
    gl.uniform1f(u.iTime, p.timeSec);
    gl.uniform1f(u.iTimeDelta, 1 / 60);
    gl.uniform1i(u.iFrame, Math.max(0, Math.floor(p.timeSec * 60)));
    gl.uniform4f(u.iMouse, 0, 0, 0, 0);
    gl.uniform1f(u.iBass, spec.bass);
    gl.uniform1f(u.iMid, spec.mid);
    gl.uniform1f(u.iTreble, spec.treble);
    gl.uniform1f(u.iLevel, spec.level);
    work.params.slice(0, 4).forEach((pr, i) => gl.uniform1f(u[`iParam${i}`], pr.def));
    for (let i = work.params.length; i < 4; i++) gl.uniform1f(u[`iParam${i}`], 0.5);
    gl.uniform1f(u.uFade, p.fade);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  dispose(): void {
    const gl = this.gl;
    this.progs.forEach((e) => { if (e) gl.deleteProgram(e.p); });
    gl.deleteBuffer(this.buf);
    gl.deleteTexture(this.tex);
  }
}

/** The library, loaded on first use: 2D works only, grouped by set. */
let libraryPromise: Promise<{ kit: string; bySet: Map<string, LibraryWork[]> }> | null = null;
export function loadLibrary(): Promise<{ kit: string; bySet: Map<string, LibraryWork[]> }> {
  libraryPromise ??= import('../../../components/plajahPixels/engine/presets/signatureShaders').then((m) => {
    const bySet = new Map<string, LibraryWork[]>();
    for (const w of m.SIGNATURE_WORKS as LibraryWork[]) {
      if (w.kit3d) continue;
      (bySet.get(w.set) ?? bySet.set(w.set, []).get(w.set)!).push(w);
    }
    return { kit: m.SIGNATURE_KIT as string, bySet };
  });
  return libraryPromise;
}

/** The work a cue plays: its set, and a seed-picked work in it (the same on every screen). */
export function workFor(bySet: Map<string, LibraryWork[]>, set: string, pick: number): LibraryWork | null {
  const list = bySet.get(set);
  if (!list?.length) return null;
  return list[Math.floor(Math.max(0, Math.min(0.9999, pick)) * list.length)];
}
