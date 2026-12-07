// NoteField renderer: draws a packed score frame (score.ts) with the NoteField shader into any
// WebGL1 context. It owns its program and buffer and rebinds them on every draw, so it can share a
// canvas with other programs (Pulse's scenes, Stage layers).

import { MAX_EVENTS, type NoteFieldFrame } from './score';
import { NOTEFIELD_FRAG, NOTEFIELD_VERT } from './shader';

/** A look: what the VJ council (or a Stage/Tela user) sets on top of the score. */
export interface NoteFieldLook {
  /** 0 orbit (circle of fifths) · 1 horizon (pitch as height) · 2 bloom (petals). */
  form: 0 | 1 | 2;
  /** Overall amount of light from the notes, 0.4..1.4. */
  density: number;
  /** How strongly the notes drive the picture, 0..1 (low = mostly the field and the chord). */
  follow: number;
  /** Palette rotation in radians. */
  hue: number;
  /** How fast the whole field turns with the beat, 0..2. */
  motion: number;
}

export const DEFAULT_LOOK: NoteFieldLook = { form: 0, density: 1, follow: 1, hue: 0, motion: 1 };

export interface NoteFieldDrawParams {
  width: number;
  height: number;
  timeSec: number;
  beat: number;
  colA: ArrayLike<number>;
  colB: ArrayLike<number>;
  colDeep: ArrayLike<number>;
  colU: ArrayLike<number>;
  /** Flash safety: the most a drum impulse may change brightness (FlashGovernor's luma cap), 0..1. */
  lumaCap: number;
  /** 0..1 how much of the song's own unique moment is on screen. */
  unique: number;
  /** 0..1 output level, for cross-fades. */
  fade: number;
  look: NoteFieldLook;
}

const NAMES = ['res', 'time', 'beat', 'ev', 'evCount', 'chord', 'chordCount', 'kick', 'snare', 'hat', 'crash', 'section', 'energy', 'progress',
  'colA', 'colB', 'colDeep', 'colU', 'form', 'density', 'follow', 'hue', 'motion', 'lumaCap', 'unique', 'fade'] as const;

export class NoteFieldRenderer {
  private readonly gl: WebGLRenderingContext;
  private readonly prog: WebGLProgram;
  private readonly buf: WebGLBuffer;
  private readonly attr: number;
  private readonly U: Record<(typeof NAMES)[number], WebGLUniformLocation | null>;

  /** Throws if the shader does not compile here (the caller falls back to another source). */
  constructor(gl: WebGLRenderingContext) {
    this.gl = gl;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`notefield shader: ${gl.getShaderInfoLog(s)}`);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, NOTEFIELD_VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, NOTEFIELD_FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`notefield link: ${gl.getProgramInfoLog(prog)}`);
    this.prog = prog;
    this.buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.attr = gl.getAttribLocation(prog, 'p');
    this.U = Object.fromEntries(NAMES.map((n) => [n, gl.getUniformLocation(prog, n)])) as NoteFieldRenderer['U'];
  }

  draw(frame: NoteFieldFrame, p: NoteFieldDrawParams): void {
    const { gl, U } = this;
    gl.useProgram(this.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.enableVertexAttribArray(this.attr);
    gl.vertexAttribPointer(this.attr, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(U.res, p.width, p.height);
    gl.uniform1f(U.time, p.timeSec);
    gl.uniform1f(U.beat, p.beat);
    gl.uniform4fv(U.ev, frame.events.subarray(0, MAX_EVENTS * 4));
    gl.uniform1f(U.evCount, frame.count);
    gl.uniform1fv(U.chord, frame.chord);
    gl.uniform1f(U.chordCount, frame.chordCount);
    gl.uniform1f(U.kick, frame.kick);
    gl.uniform1f(U.snare, frame.snare);
    gl.uniform1f(U.hat, frame.hat);
    gl.uniform1f(U.crash, frame.crash);
    gl.uniform1f(U.section, frame.sectionKind);
    gl.uniform1f(U.energy, frame.energy);
    gl.uniform1f(U.progress, frame.progress);
    gl.uniform3fv(U.colA, Array.from(p.colA));
    gl.uniform3fv(U.colB, Array.from(p.colB));
    gl.uniform3fv(U.colDeep, Array.from(p.colDeep));
    gl.uniform3fv(U.colU, Array.from(p.colU));
    gl.uniform1f(U.form, p.look.form);
    gl.uniform1f(U.density, p.look.density);
    gl.uniform1f(U.follow, p.look.follow);
    gl.uniform1f(U.hue, p.look.hue);
    gl.uniform1f(U.motion, p.look.motion);
    gl.uniform1f(U.lumaCap, p.lumaCap);
    gl.uniform1f(U.unique, p.unique);
    gl.uniform1f(U.fade, p.fade);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose(): void {
    this.gl.deleteProgram(this.prog);
    this.gl.deleteBuffer(this.buf);
  }
}
