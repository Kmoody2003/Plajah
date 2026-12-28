/**
 * A Plajah game in a headset, as itself: the same world, menus and controls as on a screen, with the player inside.
 *
 * - The world is the game's own scene, drawn for both eyes in one pass (eyes.ts). In a race the player sits where the game's camera is and looks around freely.
 * - While a game shows its map, the world is laid on the player's floor, shrunk to a model they stand in.
 * - The page's menus hang round the player as panels, pressed by pointing (floatingPage.ts).
 * - The session's frames drive the page's own loop, so nothing in the game has to know it is in a headset.
 */
import * as THREE from 'three';
import { Eyes } from './eyes';
import { FloatingPage, type FloatingPageOptions, type Pointer } from './floatingPage';
import { pageFrames } from './pageFrames';
import { HeldThrough, racePad } from './racePad';

export interface FloorMap { /** the world point laid on the floor ahead of the player */ at: THREE.Vector3; /** world metres per real metre */ scale: number; near: number; far: number }
export interface ImmersiveOptions extends FloatingPageOptions {
  renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera;
  /** goes up when the game has drawn a picture; when it has not, the world is drawn again from where the head is now */
  drawn: () => number;
  /** there is a world to show (else: a calm room with the menus in it) */
  world: () => boolean;
  /** the car is being driven: the racing layout, not the menu one */
  racing: () => boolean;
  /** the map, while the game shows one */
  map?: () => FloorMap | null;
  /** a video covering the game right now */
  film?: () => HTMLVideoElement | null;
  /** the game's pause menu is open: Y closes it again */
  paused?: () => boolean;
  /** the colours of the sky, the horizon and the ground (css): what shows at the edge of the view when the head turns faster than pictures come */
  around?: () => readonly [string, string, string];
  onStart?: () => void; onEnd?: () => void;
  /** share of the headset's full picture size, 0.5 to 1 */
  sharpness?: number; hz?: number;
}

const Y = new THREE.Vector3(0, 1, 0);

export class XrImmersive {
  private session: XRSession | null = null; private space: XRReferenceSpace | null = null; private opening = false;
  private eyes: Eyes | null = null; private page: FloatingPage | null = null;
  private pose: XRViewerPose | null = null;
  private over = new HeldThrough();
  /** the player's seat in the headset's space: where the head was, and which way it looked, at the last centring */
  private readonly seat = new THREE.Matrix4(); private readonly seatInv = new THREE.Matrix4(); private seatUp = 1.4; private place = true; private r3 = false;
  private readonly kept = { p: new THREE.Vector3(), q: new THREE.Quaternion(), near: 1, far: 1, fov: 50, aspect: 1, view: null as null | THREE.PerspectiveCamera['view'], on: false };
  private mapYaw = 0; private mapZoom = 1; private readonly mapAt = new THREE.Vector3(); private mapScale = 0; private lastT = 0;
  private lastDrawn = -1; private onMenu = false;
  private movie: (XRLayer & { transform: XRRigidTransform }) | null = null; private movieOf: HTMLVideoElement | null = null;
  private readonly room = new THREE.Scene(); private readonly roomCam = new THREE.PerspectiveCamera(); private readonly beams: Record<string, THREE.Group> = {}; private readonly floor: THREE.Mesh;
  private back: (XRLayer & { needsRedraw?: boolean }) | null = null; private backOf = ''; private binding: XRWebGLBinding | null = null;
  private readonly ahead = new THREE.PerspectiveCamera(); private readonly turning = new THREE.Vector3(); private readonly wasQ = new THREE.Quaternion();
  error = ''; frames = 0; ms = 0;

  constructor(private readonly o: ImmersiveOptions) {
    pageFrames.install();
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(4, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x171126 }));
    this.room.add(this.floor);
    for (const h of ['left', 'right']) {
      const g = new THREE.Group(), beam = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0025, 1, 6).rotateX(Math.PI / 2).translate(0, 0, -0.5), new THREE.MeshBasicMaterial({ color: 0x00daf3, transparent: true, opacity: 0.55 }));
      const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.05, 4, 10).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x2a2338 })); beam.name = 'beam'; g.add(beam, grip); g.visible = false; this.room.add(g); this.beams[h] = g;
    }
    this.room.matrixAutoUpdate = true;
  }

  static possible(renderer: THREE.WebGLRenderer): boolean { return typeof navigator !== 'undefined' && 'xr' in navigator && Eyes.possible(renderer); }
  get showing(): boolean { return !!this.session; }
  get size(): [number, number] { return this.eyes?.size ?? [0, 0]; }
  get panels(): number { return this.page?.count ?? 0; }
  get builtForEyes(): number { return this.eyes?.built ?? 0; }

  /** From a click. False when it could not open; the game simply carries on in the page. */
  async enter(): Promise<boolean> {
    if (this.session || this.opening) return this.showing;
    this.opening = true; let s: XRSession | null = null;
    try {
      s = await navigator.xr!.requestSession('immersive-vr', { requiredFeatures: ['layers', 'local-floor'] });
      const gl = this.o.renderer.getContext() as WebGL2RenderingContext; await gl.makeXRCompatible();
      this.space = await s.requestReferenceSpace('local-floor');
      this.eyes ??= new Eyes(this.o.renderer);
      this.eyes.open(s, this.o.sharpness ?? 0.8);
      this.page = new FloatingPage(gl, this.o); this.page.open(s, this.space);
      this.binding = new XRWebGLBinding(s, gl); this.back = null; this.backOf = '';
      const Wide = this.binding as unknown as { createEquirectLayer?(i: object): XRLayer };
      if (this.o.around && Wide.createEquirectLayer) try { this.back = Wide.createEquirectLayer({ space: this.space, viewPixelWidth: 16, viewPixelHeight: 128, layout: 'mono', radius: 0, centralHorizontalAngle: Math.PI * 2, upperVerticalAngle: Math.PI / 2, lowerVerticalAngle: -Math.PI / 2 }); } catch (e) { console.warn('[immersive] surround', e); }
      this.session = s; pageFrames.hold(); this.place = true; this.over = new HeldThrough(); this.error = ''; this.lastDrawn = this.o.drawn(); this.pose = null; this.mapScale = 0; this.mapYaw = 0; this.mapZoom = 1;
      void (s as unknown as { updateTargetFrameRate?(hz: number): Promise<void> }).updateTargetFrameRate?.(this.o.hz ?? 72).catch(() => undefined);
      this.stack();
      s.addEventListener('end', () => this.ended());
      s.requestAnimationFrame(this.frame);
      this.o.onStart?.();
      return true;
    } catch (e) {
      this.error = String((e as Error)?.message ?? e); console.warn('[immersive]', this.error);
      if (this.session) { this.session = null; pageFrames.release(); } this.eyes?.close(); if (s) await s.end().catch(() => undefined);
      return false;
    } finally { this.opening = false; }
  }
  leave(): void { void this.session?.end().catch(() => undefined); }
  centre(): void { this.place = true; }

  private ended(): void {
    if (!this.session) return;
    this.takeOff(); this.page?.close(); this.page = null; this.eyes?.close(); this.session = null; this.movie = null; this.movieOf = null; this.pose = null; this.back = null; this.binding = null;
    pageFrames.release(); this.o.onEnd?.();
  }
  private stack(): void { void this.session?.updateRenderState({ layers: [this.back, this.eyes!.layer, this.movie, ...(this.page?.layers ?? [])].filter(Boolean) as XRLayer[] }); }

  // ---------- the head ----------
  private sit(): void {
    const m = new THREE.Matrix4().fromArray(this.pose!.transform.matrix), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); m.decompose(p, q, s);
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q), yaw = Math.atan2(-f.x, -f.z);
    this.seat.compose(p, new THREE.Quaternion().setFromAxisAngle(Y, yaw), new THREE.Vector3(1, 1, 1)); this.seatInv.copy(this.seat).invert(); this.seatUp = p.y; this.place = false; this.page?.again();
    if (this.movie) this.movie.transform = this.rigid(new THREE.Vector3(0, 0.05, -2.6));
  }
  private rigid(at: THREE.Vector3): XRRigidTransform { const p = at.clone().applyMatrix4(this.seat), q = new THREE.Quaternion().setFromRotationMatrix(this.seat); return new XRRigidTransform({ x: p.x, y: p.y, z: p.z }, { x: q.x, y: q.y, z: q.z, w: q.w }); }

  /** Puts the game's camera where the player's head is, until `takeOff`: what the game keeps or drops from view then follows the head. */
  putOn(): void {
    if (!this.session || !this.pose || this.kept.on) return;
    const c = this.o.camera, k = this.kept, map = this.o.map?.() ?? null;
    k.on = true; k.p.copy(c.position); k.q.copy(c.quaternion); k.near = c.near; k.far = c.far; k.fov = c.fov; k.aspect = c.aspect; k.view = c.view ? { ...c.view } : null; c.view = null;
    const head = new THREE.Matrix4().fromArray(this.pose.transform.matrix).premultiply(this.seatInv), hp = new THREE.Vector3(), hq = new THREE.Quaternion(); head.decompose(hp, hq, new THREE.Vector3());
    if (map) {
      if (!this.mapScale) { this.mapScale = map.scale; this.mapAt.copy(map.at); }
      const ease = Math.min(1, this.dt * 2.6); this.mapScale += (map.scale * this.mapZoom - this.mapScale) * ease; this.mapAt.lerp(map.at, ease);          // the map slides under the player to the course in hand
      const turn = new THREE.Quaternion().setFromAxisAngle(Y, this.mapYaw), S = this.mapScale;
      hp.y += this.seatUp; hp.z += 1.5;                                                              // the point in hand lies a step ahead, on the floor
      c.position.copy(hp.multiplyScalar(S).applyQuaternion(turn)).add(this.mapAt); c.quaternion.copy(turn).multiply(hq); c.near = Math.max(map.near, S * 0.12); c.far = map.far;
    } else {
      this.mapScale = 0;
      const e = new THREE.Euler().setFromQuaternion(k.q, 'YXZ'), level = new THREE.Quaternion().setFromEuler(new THREE.Euler(e.x * 0.25, e.y, 0, 'YXZ'));         // the horizon stays level: a tilting world makes people sick
      c.position.copy(hp.applyQuaternion(level)).add(k.p); c.quaternion.copy(level).multiply(hq); c.near = Math.min(k.near, 0.25);
    }
    const [l, r, b, t] = this.lens(c); c.fov = 2 * Math.atan(Math.max(-b, t)) * 180 / Math.PI; c.aspect = (r - l) / (t - b);
    c.updateMatrixWorld(true);
  }
  /** For work that is spread over several frames: the view with room round it, turned a little to where the head is going. Only while the head is on. */
  soon(): THREE.PerspectiveCamera | null {
    if (!this.kept.on) return null;
    const c = this.o.camera, a = this.ahead, p = a.projectionMatrix.copy(c.projectionMatrix).elements, by = this.turning.length() * 0.1;
    p[0] /= 1.35; p[5] /= 1.2; a.projectionMatrixInverse.copy(a.projectionMatrix).invert();
    a.position.copy(c.position); a.quaternion.copy(c.quaternion); if (by > 1e-3) a.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(this.turning.clone().normalize(), Math.min(0.55, by)));
    a.near = c.near; a.far = c.far; a.updateMatrixWorld(true); return a;
  }
  /** how fast the head turns, in its own axes */
  private feel(): void {
    const o = this.pose!.transform.orientation, q = new THREE.Quaternion(o.x, o.y, o.z, o.w), d = this.wasQ.clone().invert().multiply(q); if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
    const s = Math.hypot(d.x, d.y, d.z), w = s < 1e-5 ? 0 : 2 * Math.atan2(s, d.w) / this.dt / s; this.turning.lerp(new THREE.Vector3(d.x * w, d.y * w, d.z * w), 0.6); this.wasQ.copy(q);
  }
  private surround(f: XRFrame, calm: boolean): void {
    if (!this.back) return; const c = calm ? ['#07050d', '#07050d', '#07050d'] : this.o.around!(), key = c.join(); if (key === this.backOf && !this.back.needsRedraw) return; this.backOf = key;
    const pic = document.createElement('canvas'); pic.width = 16; pic.height = 128; const g = pic.getContext('2d')!, up = g.createLinearGradient(0, 0, 0, 128); up.addColorStop(0, c[0]); up.addColorStop(0.47, c[1]); up.addColorStop(0.53, c[2]); up.addColorStop(1, c[2]); g.fillStyle = up; g.fillRect(0, 0, 16, 128);
    const gl = this.o.renderer.getContext() as WebGL2RenderingContext, sub = (this.binding as unknown as { getSubImage(l: XRLayer, f: XRFrame): { colorTexture: WebGLTexture } }).getSubImage(this.back, f), tex = gl.getParameter(gl.TEXTURE_BINDING_2D), flip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
    gl.bindTexture(gl.TEXTURE_2D, sub.colorTexture); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, pic); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip); gl.bindTexture(gl.TEXTURE_2D, tex);
  }
  private lens(c: THREE.PerspectiveCamera): [number, number, number, number] { this.eyes!.view(c.near, c.far, c.projectionMatrix); c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); const p = c.projectionMatrix.elements; return [(p[8] - 1) / p[0], (p[8] + 1) / p[0], (p[9] - 1) / p[5], (p[9] + 1) / p[5]]; }
  takeOff(): void {
    const k = this.kept, c = this.o.camera; if (!k.on) return; k.on = false;
    c.position.copy(k.p); c.quaternion.copy(k.q); c.near = k.near; c.far = k.far; c.fov = k.fov; c.aspect = k.aspect; c.view = k.view; c.updateProjectionMatrix(); c.updateMatrixWorld(true);
  }

  /** the world and the player's hands, into the headset */
  render(): void {
    if (!this.session || !this.pose) return;
    const mine = !this.kept.on; if (mine) this.putOn();
    const c = this.o.camera; this.lens(c); c.updateMatrixWorld(true);
    this.eyes!.draw(this.o.scene, c, this.o.map?.() ? this.mapScale : 1);
    if (mine) this.takeOff();
    this.hands(false); this.fresh = true;
  }
  private fresh = false;

  private hands(alone: boolean): void {
    if (!alone && this.o.racing()) return;                                                            // hands off the picture in a race: the car has the wheel
    const r = this.o.renderer, c = this.roomCam, auto = r.autoClear, bg = this.room.background;
    this.floor.visible = alone; this.floor.position.y = -this.seatUp;
    new THREE.Matrix4().fromArray(this.pose!.transform.matrix).premultiply(this.seatInv).decompose(c.position, c.quaternion, c.scale); c.near = 0.03; c.far = 60; this.lens(c); c.updateMatrixWorld(true);
    this.room.background = alone ? new THREE.Color(0x07050d) : null; r.autoClear = alone;
    if (!alone) { r.setRenderTarget(this.eyes!.target); r.clearDepth(); }
    const sh = r.shadowMap.autoUpdate, need = r.shadowMap.needsUpdate; r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = false;
    try { this.eyes!.draw(this.room, c); } finally { r.autoClear = auto; this.room.background = bg; r.shadowMap.autoUpdate = sh; r.shadowMap.needsUpdate = need; }
  }

  // ---------- the controllers ----------
  /** the controllers as a standard pad, or null outside a session */
  pad(): Gamepad | null {
    if (!this.session) return null;
    const racing = this.o.racing(), g = racePad(this.session.inputSources as unknown as Iterable<XRInputSource>, racing, performance.now(), (strong, weak, ms) => {
      for (const s of this.session?.inputSources ?? []) { const a = (s.gamepad as unknown as { hapticActuators?: { pulse?(v: number, ms: number): Promise<boolean> }[] } | undefined)?.hapticActuators?.[0]; const v = s.handedness === 'left' ? strong : weak; if (v > 0.02) void a?.pulse?.(Math.min(1, v), Math.min(350, ms)).catch(() => undefined); }
    }, this.over, !!this.o.paused?.());
    if (g && !racing) { const off = { pressed: false, touched: false, value: 0 } as GamepadButton; (g.buttons as GamepadButton[])[6] = off; (g.buttons as GamepadButton[])[7] = off; (g.axes as number[])[2] = 0; (g.axes as number[])[3] = 0; }   // in menus the triggers press what is pointed at and the right stick turns the map
    return g;
  }
  private dt = 0.016;

  private reach(f: XRFrame): void {
    const rays: Pointer[] = [], racing = this.o.racing();
    for (const h of ['left', 'right']) this.beams[h].visible = false;
    if (!racing) for (const s of this.session!.inputSources) {
      const p = s.targetRaySpace && f.getPose(s.targetRaySpace, this.space!), g = this.beams[s.handedness]; if (!p || !g) continue;
      new THREE.Matrix4().fromArray(p.transform.matrix).premultiply(this.seatInv).decompose(g.position, g.quaternion, g.scale); g.visible = true;
      rays.push({ hand: s.handedness, from: g.position.clone(), to: new THREE.Vector3(0, 0, -1).applyQuaternion(g.quaternion), pressed: (s.gamepad?.buttons[0]?.value ?? 0) > 0.5 || !!s.gamepad?.buttons[0]?.pressed, scroll: s.gamepad?.axes[3] ?? 0 });
    }
    this.onMenu = this.page!.point(rays);
    for (const r of rays) { const d = this.page!.dots.get(r.hand), beam = this.beams[r.hand].getObjectByName('beam')!; beam.scale.z = d ? d.distanceTo(r.from) : 0.35; }
    const right = [...this.session!.inputSources].find((s) => s.handedness === 'right')?.gamepad;
    if (!racing && right && this.o.map?.()) { const x = right.axes[2] ?? 0, y = right.axes[3] ?? 0; if (Math.abs(x) > 0.15) this.mapYaw += x * this.dt * 1.1; if (!this.onMenu && Math.abs(y) > 0.15) this.mapZoom = Math.max(0.25, Math.min(1.8, this.mapZoom * Math.exp(y * this.dt * 0.9))); }
  }

  /** a film gets a layer of its own: the headset plays it, not the game's thread */
  private follow(): void {
    const v = this.o.film?.() ?? null; if (v === this.movieOf) return;
    this.movieOf = v; this.movie = null;
    const Media = (globalThis as unknown as { XRMediaBinding?: new (s: XRSession) => { createQuadLayer(v: HTMLVideoElement, i: object): XRLayer & { transform: XRRigidTransform } } }).XRMediaBinding;
    if (v && Media) try { this.movie = new Media(this.session!).createQuadLayer(v, { space: this.space, transform: this.rigid(new THREE.Vector3(0, 0.05, -2.6)), layout: 'mono', width: 2.1, height: 2.1 * 9 / 16 }); } catch (e) { this.error = 'film: ' + String(e); }
    this.stack();
  }

  private readonly frame = (t: number, f: XRFrame): void => {
    const s = this.session; if (!s) return;
    s.requestAnimationFrame(this.frame);
    const pose = f.getViewerPose(this.space!) ?? null, began = performance.now();
    this.dt = Math.min(0.1, Math.max(0.001, (t - this.lastT) / 1000)); this.lastT = t;
    if (pose) {
      this.pose = pose; this.feel();
      const r3 = !!this.pad()?.buttons[11]?.pressed; if (r3 && !this.r3) this.place = true; this.r3 = r3;
      if (this.place) this.sit();
      try { this.eyes!.begin(pose); } catch (e) { this.error = String(e); console.warn('[immersive]', e); this.leave(); return; }
      this.reach(f);
    }
    this.takeOff(); this.fresh = false;                                   // the game threw while it had the head on
    pageFrames.pump(t);
    if (this.session !== s) return;                                      // the game left the session in its own frame
    this.follow();
    if (pose) {
      if (this.movie || !this.o.world()) this.hands(true);                 // loading, titles, a film: a calm room. What the game drew behind them stays unseen
      else if (!this.fresh) this.render();                                 // a menu that holds its picture: the head never waits
      this.eyes!.end();
      this.surround(f, !!this.movie || !this.o.world());
      this.page!.frame(f, this.seat, new THREE.Matrix4().fromArray(pose.transform.matrix).premultiply(this.seatInv));
      if (this.page!.changed) { this.page!.changed = false; this.stack(); }
    }
    this.frames++; this.ms += (performance.now() - began - this.ms) * 0.1;
  };
}
