/**
 * faceTab.ts — the Character Designer's face tools: match a photo, then mould the face by hand.
 *
 *   • Photo: drop in a picture of a face; it floats over the viewport, semi-transparent, locked to the avatar's eyes
 *     as you orbit, so you can sculpt to it.
 *   • Match to photo: the avatar's face landmarks are pulled onto the photo's (MediaPipe face landmarks on both, a
 *     smooth warp of the face's own vertices). Undoable, and the brushes refine it after.
 *   • Brushes (playkit/avatar/faceSculpt.ts): move, build, inflate, smooth, pinch, flatten; symmetry; undo/redo.
 *
 * Everything lands in the avatar's likeness blend shape, so expressions and blinks keep working. Roles: players get
 * the photo, Match and Move/Smooth; creators and developers get every brush.
 */
import * as THREE from 'three';
import { FaceSculpt, FACE_BRUSHES, type BrushSettings, type FaceBrush, type Likeness } from '../../../playkit/avatar/faceSculpt';
import { REGION, type BodyMap } from '../../../playkit/avatar/wardrobe/bodyMap';
import type { Role } from './context';

export interface FaceHost {
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  controls: { enabled: boolean; target: THREE.Vector3; update(): void };
  scene: THREE.Scene;
  body(): THREE.SkinnedMesh | null;
  map(): BodyMap | null;
  /** the face shape worn now (a look's, or the player's own) */
  likeness(): Likeness | null;
  /** the sculpt changed: store it as the player's own face and wear it */
  commit(l: Likeness | null): void;
  headHeight(): number;
  faceView(): void;
  /** stop any camera glide in progress (the designer eases between views) */
  holdCamera(): void;
  /** hide hair, brows, lashes and gear for a clean face read */
  helpers(on: boolean): void;
}

const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
let landmarker: Promise<any> | null = null;
function faceLandmarker() {
  landmarker ??= (async () => {
    const vision: any = await import('@mediapipe/tasks-vision');
    const fs = await vision.FilesetResolver.forVisionTasks('/node_modules/@mediapipe/tasks-vision/wasm');
    return vision.FaceLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: MODEL, delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 1 });
  })();
  return landmarker;
}
// landmarks matched: outline, eyes, brows, nose, lips
const IDS = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
  33, 133, 159, 145, 362, 263, 386, 374, 70, 105, 107, 336, 334, 300, 1, 2, 98, 327, 168, 6, 195, 61, 291, 0, 17, 13, 14, 78, 308];
type LM = Array<{ x: number; y: number }>;
type P2 = [number, number];
function normalise(lm: LM): P2[] {
  const a = lm[33], b = lm[263];
  const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, d = Math.hypot(b.x - a.x, b.y - a.y) || 1, ang = Math.atan2(b.y - a.y, b.x - a.x);
  const c = Math.cos(-ang), s = Math.sin(-ang);
  return IDS.map((i) => { const x = lm[i].x - cx, y = lm[i].y - cy; return [(x * c - y * s) / d, (x * s + y * c) / d]; });
}
const err = (a: P2[], b: P2[]) => a.reduce((t, p, i) => t + (p[0] - b[i][0]) ** 2 + (p[1] - b[i][1]) ** 2, 0) / a.length;
/** a slider in the designer's own style (avatarDesigner.css .ad-slider) */
const row = (label: string, attr: string, min: number, max: number, step: number, v: number, shown: string) =>
  `<div class="ad-slider"><label>${label}<output>${shown}</output></label><input type="range" ${attr} min="${min}" max="${max}" step="${step}" value="${v}" style="--fill:${((v - min) / (max - min)) * 100}%"/></div>`;
const raf = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

export class FaceTools {
  sculpt: FaceSculpt | null = null;
  settings: BrushSettings = { brush: 'move', radius: 0.02, strength: 0.5, symmetry: true };
  sculpting = false;
  overlayOpacity = 0.45;
  overlayOn = true;
  private photo: { img: HTMLCanvasElement; lm: LM } | null = null;
  private overlay: HTMLCanvasElement | null = null;
  private ring: THREE.Mesh;
  private stroke: { last: THREE.Vector3 | null; plane: THREE.Plane; invert: boolean; smooth: boolean } | null = null;
  private status = '';
  /** the last face render read (debugging) */
  lastShot: HTMLCanvasElement | null = null;
  private boundBody: THREE.SkinnedMesh | null = null;

  constructor(private readonly host: FaceHost, private readonly vp: HTMLElement, private readonly role: Role, private readonly onChange: () => void) {
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 48), new THREE.MeshBasicMaterial({ color: 0xff3d9a, transparent: true, opacity: 0.85, depthTest: false, side: THREE.DoubleSide }));
    this.ring.renderOrder = 999; this.ring.visible = false; host.scene.add(this.ring);
    const cv = host.renderer.domElement;
    cv.addEventListener('pointerdown', (e) => this.down(e), true);
    cv.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', () => this.up());
    window.addEventListener('keydown', (e) => this.key(e));
    const tick = () => { this.alignOverlay(); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }

  /** brushes allowed for this role */
  get brushes() { return this.role === 'player' ? FACE_BRUSHES.filter((b) => b.id === 'move' || b.id === 'smooth' || b.id === 'inflate') : FACE_BRUSHES; }

  /** (re)attach to the body as it is now: after a look change, a redress or a slider */
  bind(): void {
    const body = this.host.body(), map = this.host.map();
    if (!body || !map) { this.sculpt = null; return; }
    if (this.sculpt && this.boundBody === body && !this.stroke) { this.sculpt.refreshPosed(); return; }
    this.boundBody = body;
    this.sculpt = new FaceSculpt(body, map, this.host.likeness(), (l) => this.host.commit(l));
  }
  /** the body was reshaped or re-dressed outside the tools (sliders, looks) */
  invalidate(): void { this.boundBody = null; this.sculpt = null; }

  // ── panel ──
  html(): string {
    const b = this.settings;
    const pct = (v: number) => `${Math.round(v * 100)}`;
    return `
    <div class="ad-eyebrow">Match a photo</div>
    <div class="ad-chips">
      <label class="ad-chip ad-file">${this.photo ? 'Change photo' : 'Add a photo'}<input type="file" accept="image/*" data-face-photo hidden></label>
      ${this.photo ? `<button class="ad-chip" data-face-match>Match to photo</button><button class="ad-chip" data-face-overlay aria-pressed="${this.overlayOn}">Overlay</button>` : ''}
    </div>
    ${this.photo ? row('Overlay', 'data-face-opacity', 0.1, 0.9, 0.05, this.overlayOpacity, pct(this.overlayOpacity)) : ''}
    ${this.status ? `<div class="ad-note">${this.status}</div>` : '<div class="ad-note">A straight-on photo, eyes open, works best. It stays on this device.</div>'}
    <div class="ad-eyebrow">Sculpt</div>
    <div class="ad-chips"><button class="ad-chip" data-face-sculpt aria-pressed="${this.sculpting}">${this.sculpting ? 'Sculpting — drag on the face' : 'Sculpt the face'}</button></div>
    ${this.sculpting ? `<div class="ad-chips">${this.brushes.map((x) => `<button class="ad-chip" data-face-brush="${x.id}" aria-pressed="${b.brush === x.id}" title="${x.hint} (${x.key})">${x.label}</button>`).join('')}</div>
    ${row('Size', 'data-face-radius', 0.006, 0.06, 0.001, b.radius, `${(b.radius * 100).toFixed(1)} cm`)}
    ${row('Strength', 'data-face-strength', 0.05, 1, 0.05, b.strength, pct(b.strength))}
    <div class="ad-chips">
      <button class="ad-chip" data-face-sym aria-pressed="${b.symmetry}">Symmetry</button>
      <button class="ad-chip" data-face-undo ${this.sculpt?.canUndo ? '' : 'disabled'}>Undo</button>
      <button class="ad-chip" data-face-redo ${this.sculpt?.canRedo ? '' : 'disabled'}>Redo</button>
      <button class="ad-chip" data-face-clear>Clear sculpt</button>
    </div>
    <div class="ad-note">Alt reverses a brush · Shift smooths · drag off the face to orbit</div>` : ''}`;
  }
  /** delegated from the panel; true when handled */
  click(el: HTMLElement): boolean {
    const d = el.dataset;
    if (d.faceMatch !== undefined) { void this.matchPhoto(); return true; }
    if (d.faceOverlay !== undefined) { this.overlayOn = !this.overlayOn; this.onChange(); return true; }
    if (d.faceSculpt !== undefined) { this.sculpting = !this.sculpting; if (this.sculpting) { this.bind(); this.host.faceView(); } this.ring.visible = false; this.onChange(); return true; }
    if (d.faceBrush) { this.settings.brush = d.faceBrush as FaceBrush; this.onChange(); return true; }
    if (d.faceSym !== undefined) { this.settings.symmetry = !this.settings.symmetry; this.onChange(); return true; }
    if (d.faceUndo !== undefined) { this.bind(); this.sculpt?.undo(); this.onChange(); return true; }
    if (d.faceRedo !== undefined) { this.bind(); this.sculpt?.redo(); this.onChange(); return true; }
    if (d.faceClear !== undefined) { this.bind(); this.sculpt?.set(null); this.onChange(); return true; }
    return false;
  }
  input(el: HTMLInputElement): boolean {
    const d = el.dataset, v = parseFloat(el.value), out = el.parentElement?.querySelector('output');
    if (el.type === 'range') el.style.setProperty('--fill', `${((v - parseFloat(el.min)) / (parseFloat(el.max) - parseFloat(el.min))) * 100}%`);
    if (d.faceRadius !== undefined) { this.settings.radius = v; if (out) out.textContent = `${(v * 100).toFixed(1)} cm`; return true; }
    if (d.faceStrength !== undefined) { this.settings.strength = v; if (out) out.textContent = `${Math.round(v * 100)}`; return true; }
    if (d.faceOpacity !== undefined) { this.overlayOpacity = v; if (out) out.textContent = `${Math.round(v * 100)}`; return true; }
    if (d.facePhoto !== undefined && el.files?.[0]) { void this.loadPhoto(el.files[0]); return true; }
    return false;
  }

  // ── photo ──
  async loadPhoto(file: Blob): Promise<void> {
    this.status = 'Reading the face…'; this.onChange();
    const img = await createImageBitmap(file);
    const k = Math.min(1, 1024 / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const r = (await faceLandmarker()).detect(c)?.faceLandmarks?.[0];
    if (!r) { this.status = 'No face found in that photo. Try a straight-on one with the eyes visible.'; this.onChange(); return; }
    this.photo = { img: c, lm: r.map((p: any) => ({ x: p.x * c.width, y: p.y * c.height })) };
    this.status = ''; this.overlayOn = true;
    this.host.faceView();
    this.onChange();
  }
  /** the photo over the viewport, scaled and turned so its eyes sit on the avatar's */
  private alignOverlay(): void {
    const show = !!this.photo && this.overlayOn && !!this.host.map();
    if (!show) { if (this.overlay) this.overlay.style.display = 'none'; return; }
    if (!this.overlay) {
      this.overlay = document.createElement('canvas');
      Object.assign(this.overlay.style, { position: 'absolute', left: '0', top: '0', pointerEvents: 'none', transformOrigin: '0 0', zIndex: '2' });
      this.vp.appendChild(this.overlay);
    }
    const o = this.overlay, p = this.photo!;
    if (o.width !== p.img.width || o.dataset.src !== String(p.img.height)) {
      o.width = p.img.width; o.height = p.img.height; o.dataset.src = String(p.img.height);
      o.style.width = `${o.width}px`; o.style.height = `${o.height}px`;        // .ad-viewport canvas stretches canvases otherwise
      o.getContext('2d')!.drawImage(p.img, 0, 0);
    }
    const body = this.host.body()!, H = this.host.map()!.head, cam = this.host.camera, cv = this.host.renderer.domElement;
    const sc = (v: THREE.Vector3) => { const w = body.localToWorld(v.clone()).project(cam); return [(w.x + 1) / 2 * cv.clientWidth, (1 - w.y) / 2 * cv.clientHeight]; };
    // the subject's right eye (image left) = avatar's right eye = -x
    const [ax, ay] = sc(H.eyeR), [bx, by] = sc(H.eyeL);
    const pa = { x: (p.lm[33].x + p.lm[133].x) / 2, y: (p.lm[33].y + p.lm[133].y) / 2 }, pb = { x: (p.lm[362].x + p.lm[263].x) / 2, y: (p.lm[362].y + p.lm[263].y) / 2 };
    const s = Math.hypot(bx - ax, by - ay) / Math.hypot(pb.x - pa.x, pb.y - pa.y);
    const r = Math.atan2(by - ay, bx - ax) - Math.atan2(pb.y - pa.y, pb.x - pa.x);
    const cs = Math.cos(r) * s, sn = Math.sin(r) * s;
    o.style.transform = `matrix(${cs},${sn},${-sn},${cs},${ax - (cs * pa.x - sn * pa.y)},${ay - (sn * pa.x + cs * pa.y)})`;
    o.style.opacity = String(this.overlayOpacity);
    o.style.display = '';
  }

  /** straight-on render of the face, landmarks found on it */
  private async shot(): Promise<{ lm: LM; toPx: (w: THREE.Vector3) => [number, number] } | null> {
    const { camera: cam, controls: ctl } = this.host;
    this.host.holdCamera();
    const y = this.host.headHeight() + 0.02;
    cam.clearViewOffset(); cam.fov = 20; cam.updateProjectionMatrix();
    ctl.target.set(0, y, 0.05); cam.position.set(0, y, 0.9); ctl.update();
    this.host.helpers(false);
    await raf();
    this.host.renderer.render(this.host.scene, cam);
    // crop around the avatar's own eyes (the canvas can be any shape, and part of it sits under the panel)
    const src = this.host.renderer.domElement, body = this.host.body()!, H = this.host.map()!.head;
    const px = (v: THREE.Vector3) => { const n = body.localToWorld(v.clone()).project(cam); return [(n.x + 1) / 2 * src.width, (1 - n.y) / 2 * src.height]; };
    const [ex0, ey0] = px(H.eyeL), [ex1, ey1] = px(H.eyeR), eye = Math.hypot(ex1 - ex0, ey1 - ey0);
    const s = eye * 4.2, ox = (ex0 + ex1) / 2 - s / 2, oy = (ey0 + ey1) / 2 - s * 0.42;
    const c = document.createElement('canvas'); c.width = c.height = 512;
    c.getContext('2d')!.drawImage(src, ox, oy, s, s, 0, 0, 512, 512);
    this.lastShot = c;
    const r = (await faceLandmarker()).detect(c)?.faceLandmarks?.[0];
    if (!r) return null;
    const toPx = (w: THREE.Vector3): [number, number] => { const n = w.clone().project(cam); return [((n.x + 1) / 2 * src.width - ox) * 512 / s, ((1 - n.y) / 2 * src.height - oy) * 512 / s]; };
    return { lm: r.map((p: any) => ({ x: p.x * 512, y: p.y * 512 })), toPx };
  }

  /** pull the avatar's face landmarks onto the photo's: a smooth warp of the face's own vertices, a few passes */
  async matchPhoto(): Promise<void> {
    if (!this.photo) return;
    this.bind();
    const sc = this.sculpt, body = this.host.body(), map = this.host.map();
    if (!sc || !body || !map) return;
    this.status = 'Matching…'; this.onChange();
    const cam = this.host.camera, saved = { pos: cam.position.clone(), tgt: this.host.controls.target.clone(), fov: cam.fov };
    const target = normalise(this.photo.lm);
    const start = sc.delta.slice(), next = sc.delta.slice();
    const H = map.head, LIM = 127 * 0.00025;
    let best = next.slice(), bestErr = Infinity;
    try {
      for (let pass = 0; pass < 4; pass++) {
        const s = await this.shot(); if (!s) break;
        const al = s.lm, e = err(normalise(al), target);
        if (e >= bestErr) break;
        bestErr = e; best = next.slice();
        const cx = (al[33].x + al[263].x) / 2, cy = (al[33].y + al[263].y) / 2, dist = Math.hypot(al[263].x - al[33].x, al[263].y - al[33].y), ang = Math.atan2(al[263].y - al[33].y, al[263].x - al[33].x);
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const disp = IDS.map((id, k) => ({ x: al[id].x, y: al[id].y, dx: cx + (target[k][0] * ca - target[k][1] * sa) * dist - al[id].x, dy: cy + (target[k][0] * sa + target[k][1] * ca) * dist - al[id].y }));
        body.updateMatrixWorld(true);
        const p = new THREE.Vector3();
        const e0 = s.toPx(body.localToWorld(H.eyeL.clone())), e1 = s.toPx(body.localToWorld(H.eyeR.clone()));
        const pxPerM = Math.hypot(e0[0] - e1[0], e0[1] - e1[1]) / H.eyeL.distanceTo(H.eyeR);
        const sig = dist * 0.22;
        for (const i of sc.headVertices) {
          if (map.pos[i * 3 + 2] < H.centre.z - 0.02 || map.pos[i * 3 + 1] > H.crown) continue;
          const r = map.region[i]; if (r === REGION.teeth || r === REGION.tongue) continue;
          (body as any).getVertexPosition(i, p); body.localToWorld(p);
          const [sx, sy] = s.toPx(p);
          let wx = 0, wy = 0, ws = 0, wmax = 0;
          for (const q of disp) { const w = Math.exp(-((q.x - sx) ** 2 + (q.y - sy) ** 2) / (2 * sig * sig)); wx += q.dx * w; wy += q.dy * w; ws += w; wmax = Math.max(wmax, w); }
          if (ws < 1e-4) continue;
          const fade = Math.min(1, wmax * 2);
          const mx = (wx / ws) / pxPerM * fade * 0.8, my = -(wy / ws) / pxPerM * fade * 0.8;
          next[i * 3] = Math.max(-LIM, Math.min(LIM, next[i * 3] + mx));
          next[i * 3 + 1] = Math.max(-LIM, Math.min(LIM, next[i * 3 + 1] + my));
        }
        sc.apply(next);
        await raf();
      }
      sc.delta = start;                     // so the match is one undo step
      sc.set(bestErr < Infinity ? best : start);
      this.status = bestErr < Infinity ? 'Matched. Refine with the brushes; Undo puts it back.' : 'Could not read the avatar\'s face from the front.';
    } finally {
      cam.fov = saved.fov; cam.updateProjectionMatrix(); cam.position.copy(saved.pos); this.host.controls.target.copy(saved.tgt); this.host.controls.update();
      this.host.faceView();                 // glide to the face, so the result is in view
      this.host.helpers(true);
      this.onChange();
    }
  }

  // ── pointer ──
  private ray(e: PointerEvent): THREE.Ray {
    const cv = this.host.renderer.domElement, r = cv.getBoundingClientRect();
    const rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.host.camera);
    return rc.ray;
  }
  private current(e: { altKey: boolean; shiftKey: boolean }): BrushSettings {
    return e.shiftKey ? { ...this.settings, brush: 'smooth' } : this.settings;
  }
  private down(e: PointerEvent): void {
    if (!this.sculpting || e.button !== 0) return;
    this.bind();
    const hit = this.sculpt?.pick(this.ray(e));
    if (!hit || !this.sculpt) return;                         // off the face: orbit as usual
    e.stopPropagation(); e.preventDefault();
    this.host.controls.enabled = false;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    this.sculpt.begin();
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(this.host.camera.getWorldDirection(new THREE.Vector3()).negate(), hit.point);
    this.stroke = { last: hit.point.clone(), plane, invert: e.altKey, smooth: e.shiftKey };
    if (this.current(e).brush !== 'move') this.sculpt.stamp(hit, this.current(e), e.altKey);
  }
  private move(e: PointerEvent): void {
    if (!this.sculpting || !this.sculpt) { this.ring.visible = false; return; }
    const ray = this.ray(e);
    const s = this.current(e);
    if (this.stroke && s.brush === 'move') {
      const p = ray.intersectPlane(this.stroke.plane, new THREE.Vector3());
      if (p && this.stroke.last) {
        const drag = p.clone().sub(this.stroke.last);
        this.sculpt.stamp({ point: this.stroke.last, normal: this.stroke.plane.normal }, s, false, drag);
        this.stroke.last = p;
        this.showRing(p, this.stroke.plane.normal);
      }
      return;
    }
    const hit = this.sculpt.pick(ray);
    if (!hit) { this.ring.visible = false; return; }
    this.showRing(hit.point, hit.normal);
    if (this.stroke && this.stroke.last && hit.point.distanceTo(this.stroke.last) > s.radius * 0.25) {
      this.sculpt.stamp(hit, s, e.altKey);
      this.stroke.last = hit.point.clone();
    }
  }
  private up(): void {
    if (!this.stroke) return;
    this.stroke = null;
    this.host.controls.enabled = true;
    this.sculpt?.end();
    this.onChange();
  }
  private showRing(p: THREE.Vector3, n: THREE.Vector3) {
    this.ring.visible = true;
    this.ring.position.copy(p).addScaledVector(n, 0.001);
    this.ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    this.ring.scale.setScalar(this.settings.radius);
  }
  private key(e: KeyboardEvent): void {
    if (!this.sculpting || (e.target as HTMLElement)?.tagName === 'INPUT') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); this.bind(); e.shiftKey ? this.sculpt?.redo() : this.sculpt?.undo(); this.onChange(); return; }
    if (e.key === '[') { this.settings.radius = Math.max(0.006, this.settings.radius * 0.85); this.onChange(); return; }
    if (e.key === ']') { this.settings.radius = Math.min(0.06, this.settings.radius / 0.85); this.onChange(); return; }
    const b = this.brushes.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
    if (b && !e.ctrlKey && !e.metaKey) { this.settings.brush = b.id; this.onChange(); }
  }
}

