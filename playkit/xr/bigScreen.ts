/**
 * The game on a big screen inside a VR session, exactly as it is drawn on the page.
 *
 * Why it exists: a headset's browser gives a page no controllers at all (navigator.getGamepads() is empty on Quest 3S, 2026-12-28; triggers and sticks only
 * point and scroll). Inside a VR session they are all there. This opens a session, shows the page's own finished picture on a screen the headset's system
 * draws, and hands over the controllers. The game's renderer is not touched: no shader is rebuilt, nothing is drawn twice, and the screen stays steady as
 * the head moves even when the game itself runs at 30 fps.
 *
 * Make it at start-up (it routes requestAnimationFrame, which stops during a session, so everything that waits for a frame keeps running), and call
 * `enter` from a click.
 */
import { HudMirror } from './hudMirror';
import { pageFrames } from './pageFrames';
import { HeldThrough, racePad } from './racePad';

export interface BigScreenOptions {
  gl: WebGL2RenderingContext;
  /** goes up when the game has drawn a picture; an unchanged number leaves the screen as it is */
  drawn: () => number;
  /** the car is being driven: the racing layout, not the menu one */
  racing: () => boolean;
  /** parts of the page to show over the picture */
  hud?: () => (HTMLElement | null | undefined)[];
  /** a video covering the game right now, if any */
  film?: () => HTMLVideoElement | null;
  /** the session has opened and the controllers are live */
  onStart?: () => void;
  /** the session has ended (the player left, took the headset off for good, or `leave` was called) */
  onEnd?: () => void;
  /** metres across, and away */
  width?: number; distance?: number;
}

type Layer = XRLayer & { transform: XRRigidTransform; destroy(): void };
type LayerInit = Record<string, unknown>;
interface Binding { createQuadLayer(init: LayerInit): Layer; getSubImage(layer: Layer, frame: XRFrame): { colorTexture: WebGLTexture; viewport: XRViewport } }
interface FilmBinding { createQuadLayer(video: HTMLVideoElement, init: LayerInit): Layer }

export class XrBigScreen {
  private session: XRSession | null = null;
  private space: XRReferenceSpace | null = null;
  private binding: Binding | null = null;
  private screen: Layer | null = null; private glass: Layer | null = null; private movie: Layer | null = null;
  private movieOf: HTMLVideoElement | null = null;
  private lastDrawn = -1; private frames = 0; private place = true; private r3 = false; private opening = false;
  private draw: WebGLFramebuffer | null = null;
  private readonly paper = document.createElement('canvas');
  private over = new HeldThrough();
  private readonly mirror: HudMirror | null;
  /** what went wrong, for a person to read */
  error = '';

  constructor(private readonly o: BigScreenOptions) {
    this.mirror = o.hud ? new HudMirror(o.hud) : null;
    this.paper.width = 1024; this.paper.height = 576;
    pageFrames.install();
  }

  static get possible(): boolean { return typeof navigator !== 'undefined' && 'xr' in navigator && typeof XRWebGLBinding !== 'undefined' && 'createQuadLayer' in XRWebGLBinding.prototype; }
  get showing(): boolean { return !!this.session; }

  /** From a click. False when it could not open; the game simply carries on in the page. */
  async enter(): Promise<boolean> {
    if (this.session || this.opening || !XrBigScreen.possible) return this.showing;
    this.opening = true;
    let s: XRSession | null = null;
    try {
      s = await navigator.xr!.requestSession('immersive-vr', { requiredFeatures: ['layers'] });
      const gl = this.o.gl, W = gl.canvas.width, H = gl.canvas.height;
      await gl.makeXRCompatible();
      this.space = await s.requestReferenceSpace('local');
      this.binding = new XRWebGLBinding(s, gl) as unknown as Binding;
      const w = this.o.width ?? 3.2, h = w * H / W, at = this.poseAt(null);
      // WebXR takes half sizes for quads
      this.screen = this.binding.createQuadLayer({ space: this.space, transform: at, width: w / 2, height: h / 2, viewPixelWidth: W, viewPixelHeight: H, layout: 'mono' });
      if (this.mirror) { this.glass = this.binding.createQuadLayer({ space: this.space, transform: at, width: w / 2, height: h / 2, viewPixelWidth: this.paper.width, viewPixelHeight: this.paper.height, layout: 'mono' }); (this.glass as unknown as { blendTextureSourceAlpha: boolean }).blendTextureSourceAlpha = true; }
      this.draw ??= gl.createFramebuffer();
      this.session = s; pageFrames.hold(); this.lastDrawn = -1; this.frames = 0; this.place = true; this.error = ''; this.over = new HeldThrough();
      this.stack();
      s.addEventListener('end', () => this.ended());
      s.requestAnimationFrame(this.frame);
      this.o.onStart?.();
      return true;
    } catch (e) {
      this.error = String((e as Error)?.message ?? e); console.warn('[big screen]', this.error);
      if (this.session) { this.session = null; pageFrames.release(); } if (s) await s.end().catch(() => undefined);
      return false;
    } finally { this.opening = false; }
  }

  leave(): void { void this.session?.end().catch(() => undefined); }

  private ended(): void {
    if (!this.session) return;
    this.session = null; this.screen = this.glass = this.movie = null; this.movieOf = null; this.binding = null;
    pageFrames.release();
    this.o.onEnd?.();
  }

  private stack(): void { void this.session?.updateRenderState({ layers: [this.movie ?? this.screen, this.glass].filter(Boolean) as XRLayer[] }); }

  /** straight ahead of where the head is looking, level */
  private poseAt(p: XRPose | null): XRRigidTransform {
    const d = this.o.distance ?? 2.2; if (!p) return new XRRigidTransform({ x: 0, y: 0, z: -d });
    const q = p.transform.orientation, o = p.transform.position, yaw = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x));
    return new XRRigidTransform({ x: o.x - Math.sin(yaw) * d, y: o.y, z: o.z - Math.cos(yaw) * d }, { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
  }

  /** the controllers as a standard pad, or null outside a session */
  pad(): Gamepad | null {
    if (!this.session) return null;
    return racePad(this.session.inputSources as unknown as Iterable<XRInputSource>, this.o.racing(), performance.now(), (strong, weak, ms) => {
      for (const s of this.session?.inputSources ?? []) { const a = (s.gamepad as unknown as { hapticActuators?: { pulse?(v: number, ms: number): Promise<boolean> }[] } | undefined)?.hapticActuators?.[0]; const v = s.handedness === 'left' ? strong : weak; if (v > 0.02) void a?.pulse?.(Math.min(1, v), Math.min(350, ms)).catch(() => undefined); }
    }, this.over);
  }

  private readonly frame = (t: number, f: XRFrame): void => {
    const s = this.session; if (!s) return;
    s.requestAnimationFrame(this.frame);
    const r3 = !!this.pad()?.buttons[11]?.pressed; if (r3 && !this.r3) this.place = true; this.r3 = r3;
    if (this.place) { const p = f.getViewerPose(this.space!); if (p) { this.place = false; const at = this.poseAt(p); for (const l of [this.screen, this.glass, this.movie]) if (l) l.transform = at; } }
    pageFrames.pump(t);
    if (this.session !== s) return;                                      // the game left the session in its own frame
    this.follow();
    const n = this.o.drawn();
    if (n !== this.lastDrawn && !this.movie) { this.lastDrawn = n; this.copy(f); }
    if (this.glass && this.frames++ % 3 === 0) this.words(f);
  };

  /** a film over the game gets a layer of its own: the headset plays it, not the game's thread */
  private follow(): void {
    const v = this.o.film?.() ?? null; if (v === this.movieOf) return;
    this.movieOf = v; this.movie = null;
    const Media = (globalThis as unknown as { XRMediaBinding?: new (s: XRSession) => FilmBinding }).XRMediaBinding;
    if (v && Media) try { const w = this.o.width ?? 3.2; this.movie = new Media(this.session!).createQuadLayer(v, { space: this.space, transform: this.screen!.transform, layout: 'mono', width: w / 2, height: w * 9 / 32 }); } catch (e) { this.error = 'film: ' + String(e); }
    this.stack();
  }

  /** the finished picture, from the page's canvas to the screen */
  private copy(f: XRFrame): void {
    const gl = this.o.gl, sub = this.binding!.getSubImage(this.screen!, f), v = sub.viewport;
    const rd = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), dr = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), sc = gl.isEnabled(gl.SCISSOR_TEST), mask = gl.getParameter(gl.COLOR_WRITEMASK) as boolean[], cc = gl.getParameter(gl.COLOR_CLEAR_VALUE) as Float32Array;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.draw);
    gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sub.colorTexture, 0);
    gl.disable(gl.SCISSOR_TEST);
    gl.blitFramebuffer(0, 0, gl.canvas.width, gl.canvas.height, v.x, v.y, v.x + v.width, v.y + v.height, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    gl.colorMask(false, false, false, true); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);             // solid, whatever alpha the game left behind
    gl.colorMask(mask[0], mask[1], mask[2], mask[3]); gl.clearColor(cc[0], cc[1], cc[2], cc[3]);
    if (sc) gl.enable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, rd); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dr);
  }

  private words(f: XRFrame): void {
    const c = this.paper.getContext('2d'); if (!c || !this.mirror) return;
    this.mirror.paint(c);
    const gl = this.o.gl, sub = this.binding!.getSubImage(this.glass!, f), tex = gl.getParameter(gl.TEXTURE_BINDING_2D), flip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL), pre = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
    gl.bindTexture(gl.TEXTURE_2D, sub.colorTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, sub.viewport.x, sub.viewport.y, gl.RGBA, gl.UNSIGNED_BYTE, this.paper);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, pre);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }
}
