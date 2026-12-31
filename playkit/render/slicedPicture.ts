// playkit/render/slicedPicture.ts
// A heavy picture drawn a few milliseconds at a time, with the camera still moving on every frame.
//
// A map of a whole region is a thousand draws, and one processor thread hands them over: 50 ms a picture on a laptop, so the menu in front of it stood still ten times a second
// however few pictures it asked for (Apex, 2026-12-30). Here the picture is drawn into an image over as many frames as it needs, from a camera held where it stood when the picture
// began, a little wider than the screen. Every frame shows the last finished one, moved to where the camera is now: each pixel's ray is met with the ground, and the picture is read
// where that ground was drawn. For a view from high up that is right to within a pixel between two pictures; it is not for a street seen from a car.
import * as THREE from 'three/webgpu';
import { float, max, min, mix, select, smoothstep, texture, uniform, uv, vec2, vec4 } from 'three/tsl';

type Draw = Parameters<THREE.WebGPURenderer['setRenderObjectFunction']>[0];
type Pass = string | null;

/** Which draws are still to come of a picture made in several goes: each once, and none after the time is up. */
export class SliceGate {
  private done = new Map<object, { group: object | null; pass: Pass }[]>();
  private until = 0; private taken = 0; private ms = 0;
  /** draws that had to wait for the next go */
  left = 0;
  constructor(private now: () => number = () => performance.now()) {}
  restart(): void { this.done.clear(); }
  /** the clock starts with the first draw: what the renderer does before it is not the picture getting on */
  begin(ms: number): void { this.ms = ms; this.left = 0; this.taken = 0; }
  has(object: object, group: object | null, pass: Pass): boolean { return !!this.done.get(object)?.some((h) => h.group === group && h.pass === pass); }
  /** true: draw it now. At least one goes through in every go, so a picture always ends */
  take(object: object, group: object | null, pass: Pass): boolean {
    const had = this.done.get(object);
    if (had) for (const h of had) if (h.group === group && h.pass === pass) return false;
    if (this.taken === 0) this.until = this.now() + this.ms;
    if (this.left > 0 || (this.taken > 0 && this.now() >= this.until)) { this.left++; return false; }       // (once one waits all after it wait: what is see-through goes over what is not)
    if (had) had.push({ group, pass }); else this.done.set(object, [{ group, pass }]);
    this.taken++; return true;
  }
}

interface Item { object: THREE.Object3D; geometry: THREE.BufferGeometry; material: THREE.Material; groupOrder: number; z: number; group: object | null; clippingContext: unknown }
interface List { opaque: Item[]; transparent: Item[]; lightsArray: THREE.Light[]; bundles: unknown[]; push(o: unknown, g: unknown, m: unknown, order: number, z: number, group: unknown, clip: unknown): void; pushLight(l: unknown): void; pushBundle(b: unknown): void }
type Project = (o: THREE.Object3D, camera: THREE.Camera, order: number, list: List, clip: unknown) => void;

/** How a camera is moving, from where it stood on the last frames, and where it will stand a little later. */
export class CameraLead {
  private at = new THREE.Vector3(); private look = new THREE.Quaternion(); private since = -1;
  private nowAt = new THREE.Vector3(); private nowLook = new THREE.Quaternion(); private size = new THREE.Vector3(); private turn = new THREE.Quaternion();
  /** metres a second */ readonly speed = new THREE.Vector3();
  /** radians a second about each axis */ readonly spin = new THREE.Vector3();
  /** once a frame */
  see(world: THREE.Matrix4, now: number): void {
    world.decompose(this.nowAt, this.nowLook, this.size);
    const dt = (now - this.since) / 1000;
    if (this.since < 0 || dt > 0.5) { this.speed.set(0, 0, 0); this.spin.set(0, 0, 0); }
    else if (dt < 0.001) return;
    else {
      const k = 1 - Math.exp(-dt / 0.05), q = this.turn.copy(this.look).invert().premultiply(this.nowLook); if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      const s = Math.hypot(q.x, q.y, q.z), a = s > 1e-9 ? 2 * Math.atan2(s, q.w) / s / dt : 0;
      this.spin.lerp(this.size.set(q.x * a, q.y * a, q.z * a), k); this.speed.lerp(this.size.copy(this.nowAt).sub(this.at).divideScalar(dt), k);
    }
    this.at.copy(this.nowAt); this.look.copy(this.nowLook); this.since = now;
  }
  /** `world` moved on by `s` seconds, never by more than `most` radians. Returns how far it turns */
  ahead(world: THREE.Matrix4, s: number, most = 0.35): number {
    const w = this.spin.length(); if (w * s > most) s = most / w;
    world.decompose(this.nowAt, this.nowLook, this.size);
    const a = w * s; if (a > 1e-6) { const h = Math.sin(a / 2) / w; this.nowLook.premultiply(this.turn.set(this.spin.x * h, this.spin.y * h, this.spin.z * h, Math.cos(a / 2))); }
    world.compose(this.nowAt.addScaledVector(this.speed, s), this.nowLook, this.size); return a;
  }
}

export interface SlicedPictureOptions {
  /** the picture is wider than the screen by this share on each side, for the camera to turn into */
  margin?: number;
  /** the country the map shows: seen once from straight above while nothing moves, it fills in what a quick turn brings into view before it is drawn */
  over?: { x: number; z: number; half: number; size?: number };
  /** metres: how far a ray that never meets the ground is followed */
  far?: number;
}

export class SlicedPicture {
  readonly stats = { pictures: 0, goes: 0, goesLast: 0 };
  /** a finished picture is there to be shown */
  ready = false;
  private gate = new SliceGate();
  private above: THREE.RenderTarget | null = null; private aboveNow = false; private aboveAt = -Infinity; private aboveMap; private turning = false; private over: SlicedPictureOptions['over'];
  private shown: THREE.RenderTarget; private next: THREE.RenderTarget;
  private eyeNext = new THREE.PerspectiveCamera(); private drawing = false; private goes = 0;
  private size = new THREE.Vector2(); private quad: THREE.QuadMesh; private map; private margin: number;
  private u = { drawnBy: uniform(new THREE.Matrix4()), rays: uniform(new THREE.Matrix4()), eye: uniform(new THREE.Vector3()), ground: uniform(0), aboveBy: uniform(new THREE.Matrix4()), hasAbove: uniform(0) };
  /** what the first go found to draw: the later ones go on from here instead of searching the world again */
  private found: { items: Item[]; lights: THREE.Light[]; bundles: unknown[] } | null = null;
  private lead = new CameraLead(); private startedAt = 0; private took = 0.1;
  private drawnBy = new THREE.Matrix4(); private corner = new THREE.Vector4();

  constructor(private renderer: THREE.WebGPURenderer, { margin = 0.10, far = 60_000, over }: SlicedPictureOptions = {}) {
    this.margin = margin; this.over = over;
    // the same kind of image three draws a tone-mapped picture into: another kind would mean every shader of the world a second time
    const image = (): THREE.RenderTarget => new THREE.RenderTarget(4, 4, { type: renderer.getOutputBufferType(), format: THREE.RGBAFormat, colorSpace: THREE.ColorManagement.workingColorSpace, depthBuffer: renderer.depth, stencilBuffer: renderer.stencil, samples: renderer.samples });
    this.shown = image(); this.next = image(); if (over) { this.above = image(); this.above.texture.name = 'sliced-picture-above'; }
    const u = this.u, ndc = vec2(uv().x.mul(2).sub(1), float(1).sub(uv().y.mul(2)));
    const at = u.rays.mul(vec4(ndc, 0.5, 1)).toVar(), dir = at.xyz.div(at.w).sub(u.eye).normalize().toVar();
    const down = u.eye.y.sub(u.ground), t = select(dir.y.lessThan(-1e-5), min(down.div(max(dir.y.negate(), 1e-5)), far), float(far));
    const spot = vec4(u.eye.add(dir.mul(t)), 1).toVar(), was = u.drawnBy.mul(spot).toVar(), high = u.aboveBy.mul(spot).toVar();
    const seen = was.xy.div(max(was.w, 1e-4)).toVar(), seenHigh = high.xy.div(max(high.w, 1e-4)).toVar();
    const mapUv = seen.mul(vec2(0.5, -0.5)).add(0.5).clamp(vec2(0.002, 0.002), vec2(0.998, 0.998));
    const aboveUv = seenHigh.mul(vec2(0.5, -0.5)).add(0.5).clamp(vec2(0.002, 0.002), vec2(0.998, 0.998));
    this.map = texture(this.shown.texture, mapUv);
    this.aboveMap = texture((this.above ?? this.shown).texture, aboveUv);
    // Feather any out-of-frame fallback gently past the 10% overscan border instead of a hard seam that shears 3D skyscrapers against the nadir fallback
    const edgeDist = max(seen.x.abs(), seen.y.abs());
    const edgeK = select(was.w.lessThanEqual(0), float(1), smoothstep(float(0.985), float(1.06), edgeDist));
    const there = max(seenHigh.x.abs(), seenHigh.y.abs()).lessThan(1).and(dir.y.lessThan(-1e-5)).and(u.hasAbove.greaterThan(0.5));
    const blended = mix(this.map.rgb, this.aboveMap.rgb, select(there, edgeK, float(0)));
    const m = new THREE.NodeMaterial(); m.name = 'sliced-picture'; m.depthTest = false; m.depthWrite = false; m.fog = false; m.lights = false; m.fragmentNode = vec4(blended, 1);
    this.quad = new THREE.QuadMesh(m);
  }

  /** the next go starts a picture afresh, and nothing old is shown (the view was cut to another place) */
  reset(): void { this.ready = false; this.drawing = false; this.found = null; }

  /** Draws for about `ms`. True: this go finished the picture, and it is the one shown from now on. */
  draw(scene: THREE.Scene, camera: THREE.PerspectiveCamera, ms: number): boolean {
    if (this.drawing && this.aboveNow && this.turning) { this.drawing = false; this.found = null; }          // it can wait: the map is being turned
    const r = this.renderer, first = !this.drawing;
    if (first) { this.aboveNow = !!this.above && this.ready && !this.turning && performance.now() - this.aboveAt > 20_000; if (this.aboveNow) this.startAbove(camera); else this.start(camera); }
    const held = { target: r.getRenderTarget(), clear: r.autoClear, fn: r.getRenderObjectFunction() as Draw | null, back: scene.background, eye: this.eyeNext };
    const inner = held.fn ?? r.renderObject.bind(r) as unknown as Draw;
    r.setRenderTarget(this.aboveNow ? this.above : this.next); r.autoClear = first;
    if (!first && (scene.background as THREE.Color | null)?.isColor) scene.background = null;                 // (three clears for a plain colour whatever autoClear says)
    this.gate.begin(ms);
    r.setRenderObjectFunction(((...a: Parameters<Draw>) => {
      // [object, scene, camera, geometry, material, group, lights, clipping, pass]; a reflection or a probe drawn on the way is another camera's, and whole
      if ((a[2] as unknown) !== held.eye || this.gate.take(a[0], (a[5] as object | null) ?? null, (a[8] as Pass) ?? null)) inner(...a);
    }) as Draw);
    const own = r as unknown as { _projectObject: Project }, search = own._projectObject;
    if (typeof search === 'function') own._projectObject = (o, c, order, list, clip) => {
      if ((o as unknown) !== scene || (c as unknown) !== held.eye) { search.call(r, o, c, order, list, clip); return; }
      if (first || !this.found) {
        own._projectObject = search;                                                                           // (it calls itself for every child)
        search.call(r, o, c, order, list, clip);
        this.found = { items: [...list.opaque, ...list.transparent].map((i) => ({ ...i })), lights: [...list.lightsArray], bundles: [...list.bundles] }; return;
      }
      for (const l of this.found.lights) list.pushLight(l);
      for (const i of this.found.items) if (i.object.parent && i.object.visible && !this.gate.has(i.object, i.group, null)) list.push(i.object, i.geometry, i.material, i.groupOrder, i.z, i.group, i.clippingContext);
    };
    try { r.render(scene, held.eye); } finally { own._projectObject = search; r.setRenderObjectFunction(held.fn as Draw); r.setRenderTarget(held.target); r.autoClear = held.clear; scene.background = held.back; }
    this.goes++; this.stats.goes++;
    if (this.gate.left > 0) return false;
    if (this.aboveNow) { this.u.aboveBy.value.copy(this.drawnBy); this.u.hasAbove.value = 1; this.aboveAt = performance.now(); this.found = null; this.drawing = false; return false; }
    [this.shown, this.next] = [this.next, this.shown]; this.map.value = this.shown.texture; this.u.drawnBy.value.copy(this.drawnBy);
    this.took = Math.min(0.6, (performance.now() - this.startedAt) / 1000);
    this.found = null; this.drawing = false; this.ready = true; this.stats.pictures++; this.stats.goesLast = this.goes;
    return true;
  }

  /** the country is there from above, so a turn never brings an empty edge: no need to hurry a picture for it */
  get backed(): boolean { return this.u.hasAbove.value > 0.5; }

  /** true while a picture is part drawn: the scene has not moved for it, so its matrices need no second look */
  get underway(): boolean { return this.drawing; }

  /** true while the user or auto-orbit is actively moving the map camera */
  get isTurning(): boolean { return this.turning; }

  /** Shows the last finished picture as this camera sees it. `ground`: the height, in metres, most of the view stands on. */
  show(camera: THREE.PerspectiveCamera, ground: number): void {
    const u = this.u; camera.updateMatrixWorld(); this.lead.see(camera.matrixWorld, performance.now()); this.turning = this.lead.spin.length() > 0.05;
    u.rays.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse); u.eye.value.setFromMatrixPosition(camera.matrixWorld); u.ground.value = ground;
    this.quad.render(this.renderer);
  }

  /** how far outside the shown picture this camera looks: 0 none of it, 1 a whole screen */
  uncovered(camera: THREE.PerspectiveCamera, ground: number): number {
    if (!this.ready) return 1;
    const c = this.corner, eye = camera.matrixWorld.elements; let out = 0;
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      c.set(x, y, 0.5, 1).applyMatrix4(camera.projectionMatrixInverse).applyMatrix4(camera.matrixWorld); c.divideScalar(c.w);
      const dx = c.x - eye[12], dy = c.y - eye[13], dz = c.z - eye[14], l = Math.hypot(dx, dy, dz), t = dy < 0 ? Math.min((eye[13] - ground) / (-dy / l), 60_000) : 60_000;
      c.set(eye[12] + dx / l * t, eye[13] + dy / l * t, eye[14] + dz / l * t, 1).applyMatrix4(this.u.drawnBy.value);
      if (c.w <= 0) return 1;
      out = Math.max(out, Math.abs(c.x / c.w) - 1, Math.abs(c.y / c.w) - 1);
    }
    return Math.min(1, Math.max(0, out));
  }

  dispose(): void { this.above?.dispose(); this.shown.dispose(); this.next.dispose(); (this.quad.material as THREE.Material).dispose(); }

  private startAbove(camera: THREE.PerspectiveCamera): void {
    const o = this.over!, n = o.size ?? 2048, e = this.eyeNext, high = o.half / Math.tan(Math.PI / 9); this.above!.setSize(n, n);
    e.copy(camera, false); e.matrixAutoUpdate = false; e.matrixWorldAutoUpdate = false; e.clearViewOffset(); (e as unknown as { _reversedDepth?: boolean })._reversedDepth = camera.reversedDepth;
    e.fov = 40; e.aspect = 1; e.zoom = 1; e.near = high * 0.5; e.far = high * 1.2; e.updateProjectionMatrix();
    e.matrixWorld.makeRotationX(-Math.PI / 2).setPosition(o.x, high, o.z); e.matrixWorldInverse.copy(e.matrixWorld).invert();
    this.drawnBy.multiplyMatrices(e.projectionMatrix, e.matrixWorldInverse); this.gate.restart(); this.drawing = true; this.goes = 0;
  }

  private start(camera: THREE.PerspectiveCamera): void {
    const s = this.renderer.getDrawingBufferSize(this.size), px = Math.round(s.x * this.margin), py = Math.round(s.y * this.margin);
    this.next.setSize(s.x + 2 * px, s.y + 2 * py);                                                             // whole pixels on each side: with the camera still, every pixel lands on its own
    camera.updateMatrixWorld();
    const e = this.eyeNext; e.copy(camera, false); e.matrixAutoUpdate = false; e.matrixWorldAutoUpdate = false;
    // Keep camera lead gentle (<= 0.06 rad) and projection widen minimal (<= 14%) so fast menu map panning/orbiting
    // never overshoots or fisheye-warps 3D skyscrapers and hills during reprojection.
    e.matrixWorld.copy(camera.matrixWorld); const turns = this.ready ? this.lead.ahead(e.matrixWorld, Math.min(0.08, this.took * 0.45), 0.06) : 0, wide = turns > 0.015 ? 1 / (1 + Math.min(0.14, turns * 1.1)) : 1;
    e.matrixWorldInverse.copy(e.matrixWorld).invert(); e.projectionMatrix.copy(camera.projectionMatrix); this.startedAt = performance.now();
    const p = e.projectionMatrix.elements, kx = wide * s.x / (s.x + 2 * px), ky = wide * s.y / (s.y + 2 * py);
    for (const c of [0, 4, 8, 12]) { p[c] *= kx; p[c + 1] *= ky; }
    e.projectionMatrixInverse.copy(e.projectionMatrix).invert(); this.drawnBy.multiplyMatrices(e.projectionMatrix, e.matrixWorldInverse);
    this.gate.restart(); this.drawing = true; this.goes = 0;
  }
}
