/**
 * Draws a WebGL game for both eyes in ONE pass, with the game's own renderer, scene, materials and shaders.
 *
 * three.js draws a headset picture twice, once per eye. A game that is short of processor time (Apex on a Quest 3S) can't pay that. Here every draw call
 * goes to both eyes at once (OVR_multiview2). The game's shaders work in the view of one camera in the middle of the head; the one line added at the end
 * of each vertex shader moves the finished position into the left or the right eye:
 *
 *     clip(eye) = P(eye) · V(eye) · V(middle)⁻¹ · P(middle)⁻¹ · clip(middle)
 *
 * so instancing, batching, skinning and hand-written shaders all work as they are. Reflections and fog are the middle eye's: at 63 mm apart nobody can tell.
 *
 * The eye picture has a colour space of its own (the same numbers as sRGB, another name), so three.js keeps a separate shader for it and the ones for the
 * flat picture, the shadows and the reflections are left alone.
 */
import * as THREE from 'three';

const SPACE = 'srgb-eyes';
type Multiview = { framebufferTextureMultiviewOVR(target: number, attachment: number, texture: WebGLTexture, level: number, base: number, views: number): void };
type MultiviewMs = { framebufferTextureMultisampleMultiviewOVR(target: number, attachment: number, texture: WebGLTexture, level: number, samples: number, base: number, views: number): void };
type Binding = { createProjectionLayer(init: object): XRLayer; getViewSubImage(layer: XRLayer, view: XRView): { colorTexture: WebGLTexture; imageIndex: number; viewport: XRViewport } };

/** the vertex shader, sent to both eyes. Null when it is not one we can change. */
export function bothEyes(src: string): string | null {
  const main = /\bvoid\s+main\s*\(\s*(?:void)?\s*\)/;
  if (!/^\s*#version 300 es/.test(src) || !main.test(src) || !src.includes('gl_Position')) return null;
  const lines = src.trimStart().split('\n');
  lines.splice(1, 0, '#extension GL_OVR_multiview2 : require');
  let at = 1; for (let i = 1; i < lines.length; i++) if (/^\s*#extension/.test(lines[i])) at = i;                     // a layout may only follow the last extension
  lines.splice(at + 1, 0, 'layout(num_views = 2) in;', 'layout(std140) uniform PkEyes { highp mat4 pkEye[2]; };');
  return lines.join('\n').replace(main, 'void pkOneEye()') + '\nvoid main() { pkOneEye(); gl_Position = pkEye[gl_ViewID_OVR] * gl_Position; }\n';
}

export interface EyeView { projection: Float32Array | number[]; /** eye to middle of the head, metres */ fromMiddle: THREE.Matrix4 }
/** the edges of a view as slopes: left, right, bottom, top */
export const edges = (p: ArrayLike<number>): [number, number, number, number] => [(p[8] - 1) / p[0], (p[8] + 1) / p[0], (p[9] - 1) / p[5], (p[9] + 1) / p[5]];

/** One view that holds both eyes'. `pad` covers what each eye sees past the other close by. */
export function middleView(eyes: readonly EyeView[], near: number, far: number, pad = 0.04): THREE.Matrix4 {
  const e = eyes.map((v) => edges(v.projection)), l = Math.min(...e.map((x) => x[0])) - pad, r = Math.max(...e.map((x) => x[1])) + pad, b = Math.min(...e.map((x) => x[2])) - pad, t = Math.max(...e.map((x) => x[3])) + pad;
  return new THREE.Matrix4().makePerspective(l * near, r * near, t * near, b * near, near, far);
}
/** the matrix the vertex shaders end with, for one eye. `scale`: how many world metres one real metre is (the map on the floor: over a thousand). */
export function eyeFromMiddle(eye: EyeView, middle: THREE.Matrix4, near: number, far: number, scale = 1): THREE.Matrix4 {
  const [l, r, b, t] = edges(eye.projection), v = eye.fromMiddle.clone();
  v.elements[12] *= scale; v.elements[13] *= scale; v.elements[14] *= scale;
  return new THREE.Matrix4().makePerspective(l * near, r * near, t * near, b * near, near, far).multiply(v.invert()).multiply(middle.clone().invert());
}

export class Eyes {
  readonly target: THREE.WebGLRenderTarget;
  layer: XRLayer | null = null;
  private binding: Binding | null = null;
  private readonly gl: WebGL2RenderingContext;
  private readonly mv: Multiview | null; private readonly ms: MultiviewMs | null;
  private fbo: WebGLFramebuffer | null = null; private depth: WebGLTexture | null = null; private depthSize = '';
  private readonly ubo: WebGLBuffer; private readonly slot: number;
  private readonly data = new Float32Array(32);
  private views: EyeView[] = [];
  private first = true;
  /** shaders built for the eyes so far */
  built = 0;

  static possible(renderer: THREE.WebGLRenderer): boolean {
    const gl = renderer.getContext();
    return typeof XRWebGLBinding !== 'undefined' && 'createProjectionLayer' in XRWebGLBinding.prototype && !!(gl.getExtension('OCULUS_multiview') ?? gl.getExtension('OVR_multiview2'));
  }

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly samples = 4) {
    const gl = this.gl = renderer.getContext() as WebGL2RenderingContext;
    this.ms = gl.getExtension('OCULUS_multiview') as MultiviewMs | null;
    this.mv = (gl.getExtension('OVR_multiview2') ?? this.ms) as Multiview | null;
    const cm = THREE.ColorManagement as unknown as { spaces: Record<string, object>; define(s: Record<string, object>): void };
    if (!cm.spaces[SPACE]) cm.define({ [SPACE]: { ...cm.spaces[THREE.SRGBColorSpace] } });
    this.target = new THREE.WebGLRenderTarget(16, 16, { depthBuffer: true, stencilBuffer: false });
    this.target.texture.colorSpace = SPACE as THREE.ColorSpace;
    (this.target as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;                             // tone mapping and colour as on the screen
    this.slot = (gl.getParameter(gl.MAX_UNIFORM_BUFFER_BINDINGS) as number) - 1;
    this.ubo = gl.createBuffer()!; gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo); gl.bufferData(gl.UNIFORM_BUFFER, 128, gl.DYNAMIC_DRAW); gl.bindBufferBase(gl.UNIFORM_BUFFER, this.slot, this.ubo);
    const source = gl.shaderSource.bind(gl), link = gl.linkProgram.bind(gl), attach = gl.attachShader.bind(gl), ours = new WeakSet<object>(), programs = new WeakSet<object>();
    gl.shaderSource = (sh, src) => { const both = renderer.getRenderTarget() === this.target ? bothEyes(src) : null; if (both) ours.add(sh); source(sh, both ?? src); };
    gl.attachShader = (p, sh) => { if (ours.has(sh)) programs.add(p); attach(p, sh); };
    gl.linkProgram = (p) => { link(p); if (!programs.has(p)) return; this.built++; const i = gl.getUniformBlockIndex(p, 'PkEyes'); if (i !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, i, this.slot); };
    // shaders asked for ahead of time are for the picture that will be drawn: the eyes', once a session is open
    const compile = renderer.compile.bind(renderer);
    renderer.compile = ((...a: Parameters<typeof compile>) => { if (!this.layer || renderer.getRenderTarget()) return compile(...a); renderer.setRenderTarget(this.target); try { return compile(...a); } finally { renderer.setRenderTarget(null); } }) as typeof renderer.compile;
    this.fbo = gl.createFramebuffer();
    (renderer as unknown as { setRenderTargetFramebuffer(t: THREE.WebGLRenderTarget, f: WebGLFramebuffer): void }).setRenderTargetFramebuffer(this.target, this.fbo!);
  }

  open(session: XRSession, scaleFactor: number): XRLayer {
    this.binding = new XRWebGLBinding(session, this.gl) as unknown as Binding;
    this.layer = this.binding.createProjectionLayer({ textureType: 'texture-array', colorFormat: this.gl.RGBA8, depthFormat: 0, scaleFactor });
    (this.layer as unknown as { fixedFoveation: number }).fixedFoveation = 1;
    this.first = true;
    return this.layer;
  }
  close(): void { this.layer = null; this.binding = null; }
  get size(): [number, number] { return [this.target.width, this.target.height]; }

  /** once a frame, before drawing: the headset's picture to draw into, and where the two eyes are */
  begin(pose: XRViewerPose): void {
    const gl = this.gl, state = this.renderer.state, middle = new THREE.Matrix4().fromArray(pose.transform.matrix).invert();
    const sub = pose.views.map((v) => this.binding!.getViewSubImage(this.layer!, v))[0], vp = sub.viewport;
    this.views = pose.views.slice(0, 2).map((v) => ({ projection: v.projectionMatrix, fromMiddle: new THREE.Matrix4().fromArray(v.transform.matrix).premultiply(middle) }));
    if (this.views.length === 1) this.views.push(this.views[0]);
    if (this.target.width !== vp.width || this.target.height !== vp.height) { this.target.width = vp.width; this.target.height = vp.height; }
    this.target.viewport.set(0, 0, vp.width, vp.height); this.target.scissor.set(0, 0, vp.width, vp.height);
    if (this.depthSize !== vp.width + 'x' + vp.height) {
      this.depthSize = vp.width + 'x' + vp.height; if (this.depth) gl.deleteTexture(this.depth);
      this.depth = gl.createTexture(); state.activeTexture(gl.TEXTURE0); state.bindTexture(gl.TEXTURE_2D_ARRAY, this.depth!);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.DEPTH_COMPONENT24, vp.width, vp.height, 2); state.bindTexture(gl.TEXTURE_2D_ARRAY, null as unknown as WebGLTexture);
    }
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fbo);
    for (const [at, tex] of [[gl.COLOR_ATTACHMENT0, sub.colorTexture], [gl.DEPTH_ATTACHMENT, this.depth!]] as const) {
      if (this.ms && this.samples > 1) this.ms.framebufferTextureMultisampleMultiviewOVR(gl.DRAW_FRAMEBUFFER, at, tex, 0, this.samples, 0, 2);
      else this.mv!.framebufferTextureMultiviewOVR(gl.DRAW_FRAMEBUFFER, at, tex, 0, 0, 2);
    }
    if (this.first) { this.first = false; const s = gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER); if (s !== gl.FRAMEBUFFER_COMPLETE) throw new Error('eye picture 0x' + s.toString(16)); }
  }

  /** the middle camera's view for this session's headset */
  view(near: number, far: number, out: THREE.Matrix4): THREE.Matrix4 { return out.copy(middleView(this.views, near, far)); }

  /** Draws `scene` for both eyes. The camera stands in the middle of the head and has this session's `view`. */
  draw(scene: THREE.Scene, camera: THREE.PerspectiveCamera, scale = 1): void {
    const gl = this.gl, r = this.renderer;
    this.views.forEach((v, i) => eyeFromMiddle(v, camera.projectionMatrix, camera.near, camera.far, scale).toArray(this.data, i * 16));
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.data);
    r.setRenderTarget(this.target);
    try { r.render(scene, camera); } finally { r.setRenderTarget(null); }
  }

  /** the depth is not needed any more: a headset's graphics chip then never writes it out to memory */
  end(): void { const gl = this.gl; this.renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fbo); gl.invalidateFramebuffer(gl.DRAW_FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]); this.renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null); }
}
