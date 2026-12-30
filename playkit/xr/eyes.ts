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

/**
 * Two eyes looking through a window: a flat screen with depth. What stands `at` metres away lies on the glass, what is nearer comes out of it, the rest lies
 * behind. `part`: how far apart the far distance may fall on the glass, as a share of its width; the player's own eyes over the real screen's width is the most
 * that is comfortable.
 */
export function windowEyes(tall: number, aspect: number, at: number, part: number): EyeView[] {
  const h = tall, w = tall * aspect, s = part * 2 * w * at;
  return [-0.5, 0.5].map((k) => { const e = k * s, o = e / at; return { projection: new THREE.Matrix4().makePerspective((-w - o) * 0.1, (w - o) * 0.1, h * 0.1, -h * 0.1, 0.1, 10).elements as unknown as number[], fromMiddle: new THREE.Matrix4().makeTranslation(e, 0, 0) }; });
}

export class Eyes {
  readonly target: THREE.WebGLRenderTarget;
  layer: XRLayer | null = null;
  private binding: Binding | null = null;
  private readonly gl: WebGL2RenderingContext;
  private readonly mv: Multiview | null; private readonly ms: MultiviewMs | null;
  private fbo: WebGLFramebuffer | null = null; private readonly depths = new Map<string, WebGLTexture>();
  /** where the eyes are, one buffer for each of the last few drawings: the chip may still be drawing with the one before */
  private readonly ubos: WebGLBuffer[]; private turn = 0; private readonly slot: number;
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
    this.slot = 0;
    this.ubos = Array.from({ length: 8 }, () => { const b = gl.createBuffer()!; gl.bindBuffer(gl.UNIFORM_BUFFER, b); gl.bufferData(gl.UNIFORM_BUFFER, 128, gl.DYNAMIC_DRAW); return b; }); gl.bindBufferBase(gl.UNIFORM_BUFFER, this.slot, this.ubos[0]);
    const source = gl.shaderSource.bind(gl), link = gl.linkProgram.bind(gl), attach = gl.attachShader.bind(gl), ours = new WeakSet<object>(), programs = new WeakSet<object>();
    gl.shaderSource = (sh, src) => { const both = renderer.getRenderTarget() === this.target ? bothEyes(src) : null; if (both) ours.add(sh); source(sh, both ?? src); };
    gl.attachShader = (p, sh) => { if (ours.has(sh)) programs.add(p); attach(p, sh); };
    // a program's blocks read from place 0 until told otherwise, so nothing is asked of a new program here: any question makes the page wait until it is built (22 s at one race start, 2026-12-28)
    gl.linkProgram = (p) => { link(p); if (programs.has(p)) this.built++; };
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
  close(): void { this.layer = null; this.binding = null; for (const d of this.depths.values()) this.gl.deleteTexture(d); this.depths.clear(); }
  get size(): [number, number] { return [this.target.width, this.target.height]; }

  /** once a frame, before drawing: the headset's picture to draw into, and where the two eyes are */
  begin(pose: XRViewerPose): void {
    const middle = new THREE.Matrix4().fromArray(pose.transform.matrix).invert();
    const sub = pose.views.map((v) => this.binding!.getViewSubImage(this.layer!, v))[0], vp = sub.viewport;
    this.views = pose.views.slice(0, 2).map((v) => ({ projection: v.projectionMatrix, fromMiddle: new THREE.Matrix4().fromArray(v.transform.matrix).premultiply(middle) }));
    if (this.views.length === 1) this.views.push(this.views[0]);
    this.into(sub.colorTexture, vp);
  }
  /** draw into another picture of two layers, one for each eye */
  aim(color: WebGLTexture, vp: { width: number; height: number }, views: EyeView[]): void { this.views = views; this.into(color, vp); }
  private into(color: WebGLTexture, vp: { width: number; height: number }): void {
    const gl = this.gl, state = this.renderer.state; this.sealed = false;
    if (this.target.width !== vp.width || this.target.height !== vp.height) { this.target.width = vp.width; this.target.height = vp.height; }
    this.target.viewport.set(0, 0, vp.width, vp.height); this.target.scissor.set(0, 0, vp.width, vp.height);
    const size = vp.width + 'x' + vp.height; let depth = this.depths.get(size);
    if (!depth) {
      if (this.depths.size > 1) { for (const d of this.depths.values()) gl.deleteTexture(d); this.depths.clear(); }
      this.depths.set(size, depth = gl.createTexture()!); state.activeTexture(gl.TEXTURE0); state.bindTexture(gl.TEXTURE_2D_ARRAY, depth);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.DEPTH_COMPONENT24, vp.width, vp.height, 2); state.bindTexture(gl.TEXTURE_2D_ARRAY, null as unknown as WebGLTexture);
    }
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fbo);
    for (const [at, tex] of [[gl.COLOR_ATTACHMENT0, color], [gl.DEPTH_ATTACHMENT, depth]] as const) {
      if (this.ms && this.samples > 1) this.ms.framebufferTextureMultisampleMultiviewOVR(gl.DRAW_FRAMEBUFFER, at, tex, 0, this.samples, 0, 2);
      else this.mv!.framebufferTextureMultiviewOVR(gl.DRAW_FRAMEBUFFER, at, tex, 0, 0, 2);
    }
    if (this.first) { this.first = false; const s = gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER); if (s !== gl.FRAMEBUFFER_COMPLETE) throw new Error('eye picture 0x' + s.toString(16)); }
  }

  /** the middle camera's view for this session's headset */
  view(near: number, far: number, out: THREE.Matrix4): THREE.Matrix4 { return out.copy(middleView(this.views, near, far)); }

  /** Draws `scene` for both eyes. The camera stands in the middle of the head and has this session's `view`. */
  /** right before and after the world is drawn: what has to be sent to the chip is sent here, never in the middle of the pass */
  before: ((camera: THREE.Camera, scene: THREE.Scene) => void) | null = null; after: (() => void) | null = null;
  draw(scene: THREE.Scene, camera: THREE.PerspectiveCamera, scale = 1): void {
    const gl = this.gl, r = this.renderer;
    this.views.forEach((v, i) => eyeFromMiddle(v, camera.projectionMatrix, camera.near, camera.far, scale).toArray(this.data, i * 16));
    gl.bindBufferBase(gl.UNIFORM_BUFFER, this.slot, this.ubos[this.turn++ % this.ubos.length]); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.data);
    camera.updateMatrixWorld(); this.before?.(camera, scene);
    gl.flush();                                                          // what was just sent belongs to this picture, not to the one before
    r.setRenderTarget(this.target);
    // And the picture goes to the chip now, before anything for the next one is sent. Left waiting, a Quest 3S put those later sendings IN FRONT of this pass:
    // cars with holes in them or gone, trees and signs flicking on and off. Measured in a race, 2026-12-28: 27 of 32 pictures broken without this, none of 32 with it.
    try { r.render(scene, camera); } finally { this.seal(); gl.flush(); r.setRenderTarget(null); this.after?.(); }
  }

  /** after the last drawing of a frame */
  end(): void { if (!this.sealed) this.seal(); }
  private sealed = false;
  /** the picture is complete. The depth is not needed any more: a headset's graphics chip then never writes it out to memory */
  private seal(): void {
    this.sealed = true;
    const gl = this.gl; this.renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fbo);
    // the picture is solid: whatever a material left in its alpha, the layer behind never shows through a tree, a car window or a glass front
    // (three.js is told, not asked: reading a setting back from the chip waits for everything it still has to draw, every frame)
    const color = this.renderer.state.buffers.color; this.renderer.state.setScissorTest(false);
    gl.colorMask(false, false, false, true); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.colorMask(true, true, true, true); color.reset();
    gl.invalidateFramebuffer(gl.DRAW_FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]); this.renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  }
}
