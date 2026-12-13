// Pulse 8.3 — glow pass: real bloom, light that spills, and a filmic finish, over whatever the show
// draws (the Pulse scenes, NoteField, the visualizer library).
//
//   scene (full res) ─► bright pass (¼ res) ─► blur H ─► blur V ─► blur H ─► blur V ─► composite
//
// WebGL1-safe (RGBA8 textures, no float targets, no mipmaps), so it runs on any screen that runs the
// scenes. Flash safety: `strength` must be smoothed by the caller (it never follows the kick), the
// composite keeps the same luminance ceiling and red clamp as the scenes' pulseSafe(), and the
// chromatic fringe moves pixels apart, it adds no light.

const VERT = `
attribute vec2 p;
varying vec2 v;
void main() { v = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }
`;

const BRIGHT = `
precision mediump float;
varying vec2 v;
uniform sampler2D src;
uniform vec2 texel;
uniform float knee;
void main() {
  // 4-tap box downsample, then a soft threshold so only the lit parts glow.
  vec3 c = texture2D(src, v + texel * vec2(-1.0, -1.0)).rgb + texture2D(src, v + texel * vec2(1.0, -1.0)).rgb
         + texture2D(src, v + texel * vec2(-1.0, 1.0)).rgb + texture2D(src, v + texel * vec2(1.0, 1.0)).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  float w = smoothstep(knee, knee + 0.35, l);
  gl_FragColor = vec4(c * w, 1.0);
}
`;

const BLUR = `
precision mediump float;
varying vec2 v;
uniform sampler2D src;
uniform vec2 dir;
void main() {
  // 9-tap Gaussian folded into 5 bilinear taps.
  vec3 c = texture2D(src, v).rgb * 0.2270270;
  c += texture2D(src, v + dir * 1.3846154).rgb * 0.3162162;
  c += texture2D(src, v - dir * 1.3846154).rgb * 0.3162162;
  c += texture2D(src, v + dir * 3.2307692).rgb * 0.0702703;
  c += texture2D(src, v - dir * 3.2307692).rgb * 0.0702703;
  gl_FragColor = vec4(c, 1.0);
}
`;

const COMPOSITE = `
precision mediump float;
varying vec2 v;
uniform sampler2D scene;
uniform sampler2D bloomTight;
uniform sampler2D bloomWide;
uniform vec2 res;
uniform float strength;
uniform float fringe;
uniform float time;
uniform float lumaCap;
uniform vec3 tint;

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
  vec2 d = v - 0.5;
  // Lens fringe: red and blue a hair apart toward the edges (only on impacts, never adds light).
  vec2 off = d * fringe * 0.012;
  vec3 c;
  c.r = texture2D(scene, v + off).r;
  c.g = texture2D(scene, v).g;
  c.b = texture2D(scene, v - off).b;

  vec3 tight = texture2D(bloomTight, v).rgb;
  vec3 wide = texture2D(bloomWide, v).rgb;
  // Tight bloom keeps lines crisp-hot; the wide one is the haze the light throws into the room.
  vec3 glow = tight * 0.9 + wide * (0.75 + 0.25 * length(tint));
  glow = mix(glow, glow * tint * 1.6, 0.25);
  c += glow * strength;

  // Filmic shoulder (soft roll-off instead of a hard clip), then the same ceiling as pulseSafe().
  c = c / (vec3(1.0) + c * 0.32);
  c *= 1.0 - 0.28 * dot(d, d) * 2.0;                       // gentle lens vignette
  c += (hash(v * res + fract(time) * 91.7) - 0.5) * 0.018; // fine grain, kills banding in the haze

  float sum = c.r + c.g + c.b + 0.001;
  float redRatio = c.r / sum;
  if (redRatio > 0.74) {
    float excess = (redRatio - 0.74) * sum;
    c.r -= excess * 0.7;
    c.g += excess * 0.35;
    c.b += excess * 0.35;
  }
  gl_FragColor = vec4(clamp(c, vec3(0.02), vec3(lumaCap)), 1.0);
}
`;

interface Target { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number }

export interface GlowParams {
  /** Bloom amount, already smoothed by the caller (0..~1.4). */
  strength: number;
  /** Chromatic fringe 0..1 (impacts). */
  fringe: number;
  /** Bloom colour lean (the chord colour). */
  tint: [number, number, number];
  timeSec: number;
  /** Luminance ceiling, as the scenes use (0.86 normally, lower for calm motion). */
  lumaCap: number;
}

export class PulseGlow {
  private readonly gl: WebGLRenderingContext;
  private readonly quad: WebGLBuffer;
  private readonly progs: Record<'bright' | 'blur' | 'comp', { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null>; a: number }>;
  private scene: Target | null = null;
  private a: Target | null = null;
  private b: Target | null = null;
  private wide: Target | null = null;
  private wideB: Target | null = null;
  private w = 0;
  private h = 0;

  constructor(gl: WebGLRenderingContext) {
    this.gl = gl;
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const mk = (frag: string, names: string[]) => {
      const sh = (type: number, src: string) => {
        const s = gl.createShader(type)!;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`[pulse glow] ${gl.getShaderInfoLog(s)}`);
        return s;
      };
      const p = gl.createProgram()!;
      gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT));
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, frag));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('[pulse glow] link failed');
      return { p, a: gl.getAttribLocation(p, 'p'), u: Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)])) };
    };
    this.progs = {
      bright: mk(BRIGHT, ['src', 'texel', 'knee']),
      blur: mk(BLUR, ['src', 'dir']),
      comp: mk(COMPOSITE, ['scene', 'bloomTight', 'bloomWide', 'res', 'strength', 'fringe', 'time', 'lumaCap', 'tint']),
    };
  }

  private target(w: number, h: number, old: Target | null): Target {
    const gl = this.gl;
    if (old && old.w === w && old.h === h) return old;
    if (old) { gl.deleteFramebuffer(old.fb); gl.deleteTexture(old.tex); }
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('[pulse glow] framebuffer incomplete');
    return { fb, tex, w, h };
  }

  /** Point drawing at the off-screen scene. Everything the show draws next lands there. */
  begin(w: number, h: number): void {
    const gl = this.gl;
    if (w !== this.w || h !== this.h) {
      this.w = w;
      this.h = h;
      const qw = Math.max(8, Math.round(w / 4)), qh = Math.max(8, Math.round(h / 4));
      const ew = Math.max(4, Math.round(w / 8)), eh = Math.max(4, Math.round(h / 8));
      this.scene = this.target(w, h, this.scene);
      this.a = this.target(qw, qh, this.a);
      this.b = this.target(qw, qh, this.b);
      this.wide = this.target(ew, eh, this.wide);
      this.wideB = this.target(ew, eh, this.wideB);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene!.fb);
    gl.viewport(0, 0, w, h);
  }

  private pass(prog: 'bright' | 'blur' | 'comp', to: Target | null, setup: (u: Record<string, WebGLUniformLocation | null>) => void): void {
    const gl = this.gl;
    const P = this.progs[prog];
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.fb : null);
    gl.viewport(0, 0, to ? to.w : this.w, to ? to.h : this.h);
    gl.useProgram(P.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(P.a);
    gl.vertexAttribPointer(P.a, 2, gl.FLOAT, false, 0, 0);
    setup(P.u);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private bind(unit: number, tex: WebGLTexture, loc: WebGLUniformLocation | null): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(loc, unit);
  }

  /** Bloom the captured scene onto the screen. */
  end(p: GlowParams): void {
    const gl = this.gl;
    const scene = this.scene!, a = this.a!, b = this.b!, wide = this.wide!, wideB = this.wideB!;
    gl.disable(gl.BLEND);
    // Bright pass at ¼ res.
    this.pass('bright', a, (u) => {
      this.bind(0, scene.tex, u.src);
      gl.uniform2f(u.texel, 1 / scene.w, 1 / scene.h);
      gl.uniform1f(u.knee, 0.22);
    });
    // Tight bloom: two blur rounds at ¼.
    for (let i = 0; i < 2; i++) {
      this.pass('blur', b, (u) => { this.bind(0, a.tex, u.src); gl.uniform2f(u.dir, (1 + i) / a.w, 0); });
      this.pass('blur', a, (u) => { this.bind(0, b.tex, u.src); gl.uniform2f(u.dir, 0, (1 + i) / a.h); });
    }
    // Wide haze: the tight bloom again at ⅛, blurred wider.
    this.pass('blur', wide, (u) => { this.bind(0, a.tex, u.src); gl.uniform2f(u.dir, 1 / a.w, 0); });
    for (let i = 0; i < 2; i++) {
      this.pass('blur', wideB, (u) => { this.bind(0, wide.tex, u.src); gl.uniform2f(u.dir, (1.5 + i) / wide.w, 0); });
      this.pass('blur', wide, (u) => { this.bind(0, wideB.tex, u.src); gl.uniform2f(u.dir, 0, (1.5 + i) / wide.h); });
    }
    this.pass('comp', null, (u) => {
      this.bind(0, scene.tex, u.scene);
      this.bind(1, a.tex, u.bloomTight);
      this.bind(2, wide.tex, u.bloomWide);
      gl.uniform2f(u.res, this.w, this.h);
      gl.uniform1f(u.strength, p.strength);
      gl.uniform1f(u.fringe, p.fringe);
      gl.uniform1f(u.time, p.timeSec);
      gl.uniform1f(u.lumaCap, p.lumaCap);
      gl.uniform3f(u.tint, p.tint[0], p.tint[1], p.tint[2]);
    });
    gl.activeTexture(gl.TEXTURE0);
  }

  dispose(): void {
    const gl = this.gl;
    for (const t of [this.scene, this.a, this.b, this.wide, this.wideB]) if (t) { gl.deleteFramebuffer(t.fb); gl.deleteTexture(t.tex); }
    for (const P of Object.values(this.progs)) gl.deleteProgram(P.p);
    gl.deleteBuffer(this.quad);
  }
}
