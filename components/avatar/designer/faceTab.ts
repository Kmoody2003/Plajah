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
import type { HeadSkin } from '../../../playkit/avatar/skinMaterial';
import { headRefineOf } from '../../../playkit/avatar/headRefine';
import { buildHeadLevels } from '../../../playkit/head/headMesh';
import {
  computeRenderResidualCorrections,
  fitHeadGeometryFromMultiView,
  type EyeSocketReference,
  type HeadLandmarkView,
  type HeadProfileView,
  type MultiViewHeadFitReport,
} from '../../../services/characterRigger/headGeometryFit';
import { probeHolisticRuntimes, runOpenVinoMoge } from '../../../services/characterRigger/pipelineClient';
import type { SheetPanel } from '../../../services/characterRigger/sheetAnalyzer';
import type { Role } from './context';
import { neutralizeProjectedMouthSmile } from '../../../playkit/character/facialMicroDetail';

export interface ProjectedHeadResult {
  headSkin: HeadSkin;
  skinHex?: string;
  irisHex?: string;
  geometryReport?: MultiViewHeadFitReport;
}

export interface FaceHost {
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  controls: { enabled: boolean; target: THREE.Vector3; update(): void };
  scene: THREE.Scene;
  body(): THREE.SkinnedMesh | null;
  eyeMeshes?(): THREE.SkinnedMesh[];
  map(): BodyMap | null;
  /** the face shape worn now (a look's, or the player's own) */
  likeness(): Likeness | null;
  /** the sculpt changed: store it as the player's own face and wear it (set deferRedress=true mid-loop so hair/cloth rebuild waits for final commit) */
  commit(l: Likeness | null, deferRedress?: boolean): void;
  /** live projected head texture from an uploaded portrait or head sheet */
  onProjectedHead?(res: ProjectedHeadResult): void;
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
// landmarks matched: outline, eyes, brows, nose, lips, cheeks & nostrils
const IDS = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
  33, 133, 159, 145, 160, 144, 158, 153, 362, 263, 386, 374, 387, 373, 385, 380,
  70, 63, 105, 66, 107, 336, 296, 334, 293, 300,
  1, 2, 4, 5, 98, 327, 129, 358, 168, 6, 195,
  61, 291, 0, 17, 13, 14, 78, 308, 37, 267, 84, 314,
  116, 123, 345, 352];
type LM = Array<{ x: number; y: number; z?: number }>;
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
  private photo: { img: HTMLCanvasElement; lm: LM; normLm: LM } | null = null;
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
  setOverlayVisible(on: boolean): void {
    this.overlayOn = on;
    if (!on && this.overlay) this.overlay.style.display = 'none';
  }
  async loadPhoto(
    file: Blob,
    opts: { showOverlay?: boolean; focusCamera?: boolean; autoMatch?: boolean; projectTexture?: boolean } = {},
  ): Promise<ProjectedHeadResult | null> {
    const showOverlay = opts.showOverlay ?? true;
    const focusCamera = opts.focusCamera ?? true;
    this.status = 'Reading the face…'; this.onChange();
    const img = await createImageBitmap(file);
    const k = Math.min(1, 1024 / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const r = (await faceLandmarker()).detect(c)?.faceLandmarks?.[0];
    if (!r) { this.status = 'No face found in that photo. Try a straight-on one with the eyes visible.'; this.onChange(); return null; }
    this.photo = {
      img: c,
      lm: r.map((p: any) => ({ x: p.x * c.width, y: p.y * c.height, z: p.z * c.width })),
      normLm: r.map((p: any) => ({ x: p.x, y: p.y, z: p.z })),
    };
    this.status = '';
    this.overlayOn = showOverlay;
    if (!showOverlay && this.overlay) this.overlay.style.display = 'none';
    if (focusCamera) this.host.faceView();
    this.onChange();
    if (opts.autoMatch) {
      await this.matchPhoto(focusCamera, opts.projectTexture ?? false);
      return this.lastProjected;
    }
    return null;
  }
  lastProjected: ProjectedHeadResult | null = null;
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

  /** Render head at `yawRad` (0 = straight-on front, ±0.56 = 3/4 view) and detect 468 MediaPipe landmarks on it. */
  private async shot(yawRad = 0): Promise<{ lm: LM; toPx: (w: THREE.Vector3) => [number, number]; viewDir: THREE.Vector3 } | null> {
    const { camera: cam, controls: ctl } = this.host;
    this.host.holdCamera();
    const y = this.host.headHeight() + 0.02;
    const dist = 0.85;
    cam.clearViewOffset(); cam.fov = 20; cam.updateProjectionMatrix();
    ctl.target.set(0, y, 0.05);
    cam.position.set(Math.sin(yawRad) * dist, y, 0.05 + Math.cos(yawRad) * dist);
    ctl.update();
    this.host.helpers(false);
    await raf();
    this.host.renderer.render(this.host.scene, cam);
    const src = this.host.renderer.domElement, body = this.host.body()!, H = this.host.map()!.head;
    const px = (v: THREE.Vector3) => { const n = body.localToWorld(v.clone()).project(cam); return [(n.x + 1) / 2 * src.width, (1 - n.y) / 2 * src.height]; };
    const [ex0, ey0] = px(H.eyeL), [ex1, ey1] = px(H.eyeR);
    const eye = Math.max(24, Math.hypot(ex1 - ex0, ey1 - ey0) / Math.max(0.55, Math.cos(yawRad)));
    const s = eye * 4.2, ox = (ex0 + ex1) / 2 - s / 2, oy = (ey0 + ey1) / 2 - s * 0.42;
    const c = document.createElement('canvas'); c.width = c.height = 512;
    c.getContext('2d')!.drawImage(src, ox, oy, s, s, 0, 0, 512, 512);
    if (Math.abs(yawRad) < 0.05) this.lastShot = c;
    const r = (await faceLandmarker()).detect(c)?.faceLandmarks?.[0];
    if (!r) return null;
    // Freeze THIS shot's exact view-projection matrix so later `shot(yawRad)` calls never corrupt `toPx`!
    cam.updateMatrixWorld(true);
    const viewProj = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const toPx = (w: THREE.Vector3): [number, number] => {
      const n = w.clone().applyMatrix4(viewProj);
      return [((n.x + 1) / 2 * src.width - ox) * 512 / s, ((1 - n.y) / 2 * src.height - oy) * 512 / s];
    };
    const viewDir = new THREE.Vector3(Math.sin(yawRad), 0, Math.cos(yawRad)).normalize();
    return { lm: r.map((p: any) => ({ x: p.x * 512, y: p.y * 512 })), toPx, viewDir };
  }

  /** Build a morphed base head cage (body sliders + sculpts active, excluding likeness/expressions) & eye socket refs. */
  private buildMorphedHeadCageAndEyes(body: THREE.SkinnedMesh): { cage: ReturnType<typeof headRefineOf> extends infer P ? P extends { cage: infer C } ? C : never : never; eyeRef?: EyeSocketReference; l1BodyIds?: Uint32Array } | null {
    const plan = headRefineOf(body.geometry);
    if (!plan) return null;
    const dict = body.morphTargetDictionary ?? {};
    const infl = body.morphTargetInfluences ?? [];
    const morphs = body.geometry.morphAttributes.position as THREE.BufferAttribute[] | undefined;
    const pos = Float32Array.from(plan.cage.position);
    if (morphs) {
      for (const [name, idx] of Object.entries(dict)) {
        if (!name.startsWith('body_') && !name.startsWith('sculpt_')) continue;
        const w = infl[idx] ?? 0;
        if (Math.abs(w) < 1e-4) continue;
        const attr = morphs[idx];
        if (!attr) continue;
        for (let i = 0; i < plan.cage.bodyVertex.length; i++) {
          const bv = plan.cage.bodyVertex[i];
          pos[i * 3] += w * attr.getX(bv);
          pos[i * 3 + 1] += w * attr.getY(bv);
          pos[i * 3 + 2] += w * attr.getZ(bv);
        }
      }
    }
    let eyeRef: EyeSocketReference | undefined;
    const eyes = this.host.eyeMeshes?.() ?? [];
    if (eyes.length >= 2) {
      let cL: [number, number, number] | null = null;
      let cR: [number, number, number] | null = null;
      let radius = 0.012;
      for (const em of eyes) {
        const ep = em.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
        if (!ep) continue;
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (let i = 0; i < ep.count; i++) {
          const x = ep.getX(i), y = ep.getY(i), z = ep.getZ(i);
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
          if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
        }
        const centre: [number, number, number] = [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5];
        const eDict = em.morphTargetDictionary ?? {};
        const eInfl = em.morphTargetInfluences ?? [];
        const eMorphs = em.geometry.morphAttributes.position as THREE.BufferAttribute[] | undefined;
        if (eMorphs) {
          for (const [name, idx] of Object.entries(eDict)) {
            if (!name.startsWith('body_') && !name.startsWith('sculpt_')) continue;
            const w = eInfl[idx] ?? 0;
            if (Math.abs(w) < 1e-4) continue;
            const attr = eMorphs[idx];
            if (!attr) continue;
            let mx = 0, my = 0, mz = 0;
            for (let i = 0; i < ep.count; i++) { mx += attr.getX(i); my += attr.getY(i); mz += attr.getZ(i); }
            centre[0] += w * (mx / ep.count);
            centre[1] += w * (my / ep.count);
            centre[2] += w * (mz / ep.count);
          }
        }
        radius = (maxX - minX) * 0.5;
        const isL = /Left/.test(em.name + (em.parent?.name ?? '')) || (centre[0] > 0 && !/Right/.test(em.name + (em.parent?.name ?? '')));
        if (isL) cL = centre; else cR = centre;
      }
      if (cL && cR) eyeRef = { L: cL, R: cR, radius };
    }
    return {
      cage: { ...plan.cage, position: pos },
      eyeRef,
      l1BodyIds: plan.level === 1 ? plan.bodyId : undefined,
    };
  }

  /** Pre-warm MediaPipe FaceLandmarker WASM quietly in the background so extraction & Fit Face have zero cold-start lag. */
  prewarmLandmarker(): void {
    void faceLandmarker().catch(() => {});
  }

  /**
   * True Multi-View 3D Head Geometry Resculpter + Texture Projector from split character sheet panels
   * (`headFront` + optional `headThreeQuarter` + optional `headProfile`).
   * Resculpts the base 3D head cage in X, Y, and Z via 468-landmark triangulation + multi-view bare-skin
   * silhouette carving (`fitCageWithOutlines`), reseats eyeballs, and projects the face onto the new geometry.
   */
  async fitFromHeadPanels(
    panels: { front: SheetPanel; threeQuarter?: SheetPanel; profile?: SheetPanel },
    opts: { projectTexture?: boolean; skinRgb?: [number, number, number]; hairRgb?: [number, number, number]; fast?: boolean } = {},
  ): Promise<Partial<ProjectedHeadResult> | null> {
    const body = this.host.body(), map = this.host.map();
    if (!body || !map) return null;
    const rgbaToCanvas = (rgba: { width: number; height: number; data: Uint8ClampedArray }) => {
      const c = document.createElement('canvas');
      c.width = rgba.width; c.height = rgba.height;
      const g = c.getContext('2d')!;
      const id = g.createImageData(rgba.width, rgba.height);
      id.data.set(rgba.data);
      g.putImageData(id, 0, 0);
      return c;
    };

    const lmEngine = await faceLandmarker();
    const frontCv = rgbaToCanvas(panels.front.rgba);
    const frontDet = lmEngine.detect(frontCv)?.faceLandmarks?.[0];
    if (!frontDet) {
      this.status = 'No face landmarks found on headFront panel.';
      this.onChange();
      return null;
    }
    const frontNorm: LM = frontDet.map((p: any) => ({ x: p.x, y: p.y, z: p.z }));
    this.photo = {
      img: frontCv,
      lm: frontDet.map((p: any) => ({ x: p.x * frontCv.width, y: p.y * frontCv.height, z: p.z * frontCv.width })),
      normLm: frontNorm,
    };
    this.overlayOn = false;
    if (this.overlay) this.overlay.style.display = 'none';

    let threeQuarterView: HeadLandmarkView | null = null;
    let threeQuarterProj: { img: HTMLCanvasElement; lm: LM; yawRad: number } | null = null;
    if (panels.threeQuarter && !opts.fast) {
      const qCv = rgbaToCanvas(panels.threeQuarter.rgba);
      const qDet = lmEngine.detect(qCv)?.faceLandmarks?.[0];
      if (qDet) {
        const qNorm = qDet.map((p: any) => ({ x: p.x, y: p.y, z: p.z }));
        threeQuarterView = {
          lm: qNorm,
          width: qCv.width,
          height: qCv.height,
          rgba: panels.threeQuarter.rgba,
          mask: panels.threeQuarter.mask,
        };
        // Estimate 3/4 head yaw sign from nose tip vs eye midpoint so our oblique UV render matches the artwork angle!
        const eyeMidX = (qNorm[33].x + qNorm[263].x) * 0.5;
        const eyeSpanQ = Math.max(0.05, Math.abs(qNorm[263].x - qNorm[33].x));
        const noseShift = (qNorm[1].x - eyeMidX) / eyeSpanQ;
        const yawEst = Math.max(-0.68, Math.min(0.68, -noseShift * 1.05));
        threeQuarterProj = {
          img: qCv,
          lm: qDet.map((p: any) => ({ x: p.x * qCv.width, y: p.y * qCv.height, z: p.z * qCv.width })),
          yawRad: Math.abs(yawEst) > 0.18 ? yawEst : 0.52,
        };
      }
    }
    const profileView: HeadProfileView | null = panels.profile
      ? { rgba: panels.profile.rgba, mask: panels.profile.mask }
      : null;

    // Opportunistic neural depth from local OpenVINO Arc/NPU lane (`:51125`) ONLY when cached probe saw it online!
    const snap = await probeHolisticRuntimes().catch(() => null);
    const local = snap?.openVino;
    const depthOf = (rgba: SheetPanel['rgba']) => local
      ? runOpenVinoMoge(rgba, { timeoutMs: opts.fast ? 450 : 2500, health: local }).catch(() => null)
      : Promise.resolve(null);
    const [ovDepth, oblique] = await Promise.all([
      depthOf(panels.front.rgba),
      threeQuarterView && panels.threeQuarter ? depthOf(panels.threeQuarter.rgba) : null,
    ]);
    if (oblique && threeQuarterView) threeQuarterView.depth = { data: oblique.depth, width: oblique.width, height: oblique.height };
    const frontView: HeadLandmarkView = {
      lm: frontNorm,
      width: frontCv.width,
      height: frontCv.height,
      rgba: panels.front.rgba,
      mask: panels.front.mask,
      ...(ovDepth ? { depth: { data: ovDepth.depth, width: ovDepth.width, height: ovDepth.height } } : {}),
    };

    const cageData = this.buildMorphedHeadCageAndEyes(body);
    let geometryReport: MultiViewHeadFitReport | undefined;
    let bestFinalShot: Awaited<ReturnType<FaceTools['shot']>> = null;
    let bestQShot: Awaited<ReturnType<FaceTools['shot']>> = null;
    const cam = this.host.camera;
    const saved = { pos: cam.position.clone(), tgt: this.host.controls.target.clone(), fov: cam.fov };
    try {
      if (cageData) {
        this.status = 'Resculpting 3D head geometry from multi-view sheets…';
        this.onChange();
        await raf();
        const isFast = !!opts.fast;
        // Prebuild Catmull-Clark Level-2 head hierarchy ONCE and reuse across initial + closed-loop passes!
        const levels = buildHeadLevels(cageData.cage, 2);
        const baseFitOpts = {
          stiffness: 15,
          hold: 0.34,
          rounds: isFast ? 2 : 4,
          iterations: isFast ? 180 : 360,
          outlineWeight: 0.22,
          symmetryBlend: 0.62,
          eyeRef: cageData.eyeRef,
          skinRgb: opts.skinRgb,
          hairRgb: opts.hairRgb,
          levels,
          l1BodyIds: cageData.l1BodyIds,
        };
        geometryReport = fitHeadGeometryFromMultiView(
          cageData.cage,
          frontView,
          threeQuarterView,
          profileView,
          baseFitOpts,
        );
        // Apply immediately WITHOUT triggering a mid-loop 700ms redress() while we run closed-loop feedback!
        this.host.commit(geometryReport.likeness, true);
        this.invalidate();
        this.bind();
        await raf();

        // Closed-loop 3D render-vs-reference geometric feedback pass (fast mode: 1 front render shot reused directly
        // for residual measurement + UV projection so full extraction finishes in < 6 s!).
        const Hnow = this.host.map()?.head ?? map.head;
        const eyeSpanM = Math.max(0.045, Hnow.eyeL.distanceTo(Hnow.eyeR));
        let bestReport = geometryReport;
        const renF = await this.shot(0);
        const renQ = !isFast && threeQuarterProj ? await this.shot(threeQuarterProj.yawRad) : null;
        if (renF) {
          bestFinalShot = renF;
          bestQShot = renQ;
          const fb = computeRenderResidualCorrections(renF.lm, this.photo.lm, eyeSpanM, {
            qRenderLm: renQ?.lm ?? null,
            qRefLm: threeQuarterProj?.lm ?? null,
            qYawRad: threeQuarterProj?.yawRad ?? 0,
            gain: 0.80,
          });
          let bestRmsMm = fb.rmsMm;
          bestReport = { ...geometryReport, closedLoopRmsMm: fb.rmsMm, closedLoopGeometryPct: fb.geometryPct };
          if (!isFast && fb.geometryPct < 98.2) {
            this.status = `Closed-loop 3D head polish (${fb.geometryPct.toFixed(1)}% · ${fb.rmsMm.toFixed(1)}mm)…`;
            this.onChange();
            await raf();
            const refined = fitHeadGeometryFromMultiView(
              cageData.cage,
              frontView,
              threeQuarterView,
              profileView,
              { ...baseFitOpts, stiffness: 13.5, rounds: 3, iterations: 320, residualOffsetsM: fb.offsetsM },
            );
            this.host.commit(refined.likeness, true);
            this.invalidate();
            this.bind();
            await raf();
            const checkF = await this.shot(0);
            const checkQ = threeQuarterProj ? await this.shot(threeQuarterProj.yawRad) : null;
            if (checkF && (!renQ || checkQ)) {
              const checkFb = computeRenderResidualCorrections(checkF.lm, this.photo.lm, eyeSpanM, {
                gain: 0, qRenderLm: renQ ? checkQ?.lm : null,
                qRefLm: threeQuarterProj?.lm, qYawRad: threeQuarterProj?.yawRad,
              });
              if (checkFb.rmsMm <= bestRmsMm) {
                bestRmsMm = checkFb.rmsMm;
                bestReport = { ...refined, closedLoopRmsMm: checkFb.rmsMm, closedLoopGeometryPct: checkFb.geometryPct };
                bestFinalShot = checkF;
                bestQShot = checkQ;
              }
            }
            if (bestReport.likeness === geometryReport.likeness) {
              this.host.commit(bestReport.likeness, true);
              this.invalidate();
              this.bind();
              await raf();
            }
          }
        }
        geometryReport = bestReport;
        // Final commit: defer redundant 700ms redress timer when projectTexture will invoke onProjectedHead -> redress immediately
        this.host.commit(geometryReport.likeness, !!opts.projectTexture);
      } else {
        await this.matchPhoto(false, false);
      }

      let projResult: ProjectedHeadResult | null = null;
      if (opts.projectTexture) {
        const finalShot = bestFinalShot ?? (await raf(), await this.shot(0));
        // Reuse matching oblique 3/4 render (skip extra MediaPipe pass in fast <6s mode)
        const qShot = !opts.fast && threeQuarterProj ? (bestQShot ?? await this.shot(threeQuarterProj.yawRad)) : null;
        if (finalShot) {
          const proj = this.projectPhotoToHeadSkin(
            body,
            this.host.map() ?? map,
            finalShot,
            !opts.fast && threeQuarterProj && qShot ? { threeQuarter: { img: threeQuarterProj.img, lm: threeQuarterProj.lm, shot: qShot } } : undefined,
            opts.fast ? 512 : Math.max(frontCv.width, frontCv.height) > 1024 ? 2048 : 1024,
          );
          if (proj) {
            projResult = { ...proj, geometryReport };
            this.lastProjected = projResult;
            this.host.onProjectedHead?.(projResult);
          }
        }
      }
      this.status = geometryReport
        ? `3D head sculpted (${geometryReport.viewsUsed.join(' + ')}): ${geometryReport.beforeMm.toFixed(1)}mm → ${geometryReport.afterMm.toFixed(1)}mm${geometryReport.closedLoopGeometryPct ? ` · ${geometryReport.closedLoopGeometryPct.toFixed(1)}% render geometry (${geometryReport.closedLoopRmsMm?.toFixed(1)}mm)` : ''}.`
        : 'Matched head geometry.';
      this.onChange();
      return projResult ?? (geometryReport ? { geometryReport } : null);
    } finally {
      cam.fov = saved.fov; cam.updateProjectionMatrix();
      cam.position.copy(saved.pos); this.host.controls.target.copy(saved.tgt); this.host.controls.update();
      this.host.helpers(true);
    }
  }

  /** pull the avatar's face onto the photo's 3D bone structure using the 468-landmark Laplacian head cage solver
   *  (falls back to 2D landmark warp only if the head isn't refined), and optionally project the crisp HeadSkin UV. */
  async matchPhoto(focusCamera = true, projectTexture = false): Promise<void> {
    if (!this.photo) return;
    this.bind();
    const sc = this.sculpt, body = this.host.body(), map = this.host.map();
    if (!sc || !body || !map) return;
    this.status = 'Sculpting 3D head to photo…'; this.onChange();
    const cam = this.host.camera, saved = { pos: cam.position.clone(), tgt: this.host.controls.target.clone(), fov: cam.fov };
    let fittedOk = false;
    let geometryReport: MultiViewHeadFitReport | undefined;
    try {
      const cageData = this.buildMorphedHeadCageAndEyes(body);
      let cachedShot: Awaited<ReturnType<FaceTools['shot']>> = null;
      if (cageData && this.photo.normLm.length >= 468) {
        const levels = buildHeadLevels(cageData.cage, 2);
        const frontView: HeadLandmarkView = {
          lm: this.photo.normLm,
          width: this.photo.img.width,
          height: this.photo.img.height,
        };
        geometryReport = fitHeadGeometryFromMultiView(cageData.cage, frontView, null, null, {
          stiffness: 15,
          hold: 0.36,
          iterations: 360,
          symmetryBlend: 0.58,
          eyeRef: cageData.eyeRef,
          levels,
          l1BodyIds: cageData.l1BodyIds,
        });
        this.host.commit(geometryReport.likeness, true);
        this.invalidate();
        this.bind();
        fittedOk = true;
        await raf();
        // Closed-loop render-vs-photo polish pass tightens jaw, chin, nose, brow & eyelid fit
        const renF = await this.shot(0);
        if (renF) {
          cachedShot = renF;
          const Hnow = this.host.map()?.head ?? map.head;
          const eyeSpanM = Math.max(0.045, Hnow.eyeL.distanceTo(Hnow.eyeR));
          const fb = computeRenderResidualCorrections(renF.lm, this.photo.lm, eyeSpanM, { gain: 0.78 });
          if (fb.geometryPct < 98.2) {
            const refined = fitHeadGeometryFromMultiView(cageData.cage, frontView, null, null, {
              stiffness: 13.5,
              hold: 0.34,
              iterations: 320,
              symmetryBlend: 0.60,
              eyeRef: cageData.eyeRef,
              levels,
              l1BodyIds: cageData.l1BodyIds,
              residualOffsetsM: fb.offsetsM,
            });
            this.host.commit(refined.likeness, true);
            this.invalidate();
            this.bind();
            await raf();
            const checkF = await this.shot(0);
            const checkFb = checkF ? computeRenderResidualCorrections(checkF.lm, this.photo.lm, eyeSpanM, { gain: 0 }) : null;
            if (!checkFb || checkFb.rmsMm <= fb.rmsMm + 0.08) {
              geometryReport = { ...refined, closedLoopRmsMm: checkFb?.rmsMm ?? fb.rmsMm, closedLoopGeometryPct: checkFb?.geometryPct ?? fb.geometryPct };
              if (checkF) cachedShot = checkF;
            } else {
              this.host.commit(geometryReport.likeness, true);
              this.invalidate();
              this.bind();
              await raf();
              geometryReport = { ...geometryReport, closedLoopRmsMm: fb.rmsMm, closedLoopGeometryPct: fb.geometryPct };
            }
          } else {
            geometryReport = { ...geometryReport, closedLoopRmsMm: fb.rmsMm, closedLoopGeometryPct: fb.geometryPct };
          }
        }
        this.host.commit(geometryReport.likeness, projectTexture);
      } else {
        const target = normalise(this.photo.lm);
        const start = sc.delta.slice(), next = sc.delta.slice();
        const H = map.head, LIM = 127 * 0.00025;
        let best = next.slice(), bestErr = Infinity;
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
        sc.delta = start;
        sc.set(bestErr < Infinity ? best : start);
        fittedOk = bestErr < Infinity;
      }
      if (projectTexture && fittedOk) {
        const finalShot = cachedShot ?? (await raf(), await this.shot());
        if (finalShot) {
          const proj = this.projectPhotoToHeadSkin(body, map, finalShot);
          if (proj) {
            this.lastProjected = { ...proj, geometryReport };
            this.host.onProjectedHead?.(this.lastProjected);
          }
        }
      }
      this.status = geometryReport
        ? `3D head matched (${geometryReport.beforeMm.toFixed(1)}mm → ${geometryReport.afterMm.toFixed(1)}mm). Refine with brushes.`
        : fittedOk ? 'Matched. Refine with the brushes; Undo puts it back.' : 'Could not read the avatar\'s face from the front.';
    } finally {
      cam.fov = saved.fov; cam.updateProjectionMatrix(); cam.position.copy(saved.pos); this.host.controls.target.copy(saved.tgt); this.host.controls.update();
      if (focusCamera) this.host.faceView(); // glide to the face only when matching interactively on Face tab
      this.host.helpers(true);
      this.onChange();
    }
  }

  /**
   * Project the aligned front head photograph (and optional 3/4 oblique head view for multi-view cheek/jaw
   * detail fusion!) onto the fitted 3D head mesh's UV island using per-triangle affine rasterization,
   * landmark RBF residual mapping, cross-view cheek gain harmonization, and seamless jaw/temple feathering.
   */
  private projectPhotoToHeadSkin(
    body: THREE.SkinnedMesh,
    map: BodyMap,
    s: { lm: LM; toPx: (w: THREE.Vector3) => [number, number]; viewDir?: THREE.Vector3 },
    extraViews?: { threeQuarter?: { img: HTMLCanvasElement; lm: LM; shot: { lm: LM; toPx: (w: THREE.Vector3) => [number, number]; viewDir: THREE.Vector3 } } },
    texSize = 1024,
  ): ProjectedHeadResult | null {
    if (!this.photo) return null;
    const uvAttr = body.geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const idxAttr = body.geometry.getIndex();
    if (!uvAttr || !idxAttr) return null;

    const photoImg = this.photo.img;
    const plm = this.photo.lm;
    const alm = s.lm;
    const H = map.head;
    const midX = (H.eyeL.x + H.eyeR.x) * 0.5;
    const eyeSpan = Math.max(0.04, Math.abs(H.eyeL.x - H.eyeR.x));

    // Similarity transform + smooth RBF landmark residual from 3D render px -> photo px
    const acx = (alm[33].x + alm[263].x) * 0.5, acy = (alm[33].y + alm[263].y) * 0.5;
    const adist = Math.hypot(alm[263].x - alm[33].x, alm[263].y - alm[33].y) || 1;
    const aang = Math.atan2(alm[263].y - alm[33].y, alm[263].x - alm[33].x);

    const pcx = (plm[33].x + plm[263].x) * 0.5, pcy = (plm[33].y + plm[263].y) * 0.5;
    const pdist = Math.hypot(plm[263].x - plm[33].x, plm[263].y - plm[33].y) || 1;
    const pang = Math.atan2(plm[263].y - plm[33].y, plm[263].x - plm[33].x);

    const scale = pdist / adist;
    const dAng = pang - aang;
    const cs = Math.cos(dAng) * scale, sn = Math.sin(dAng) * scale;
    const sim = (sx: number, sy: number): [number, number] => {
      const dx = sx - acx, dy = sy - acy;
      return [pcx + dx * cs - dy * sn, pcy + dx * sn + dy * cs];
    };
    const residuals = IDS.map((id) => {
      const [bx, by] = sim(alm[id].x, alm[id].y);
      return { x: alm[id].x, y: alm[id].y, dx: plm[id].x - bx, dy: plm[id].y - by };
    });
    const sig2 = (adist * 0.25) ** 2;
    const toPhotoPx = (sx: number, sy: number): [number, number] => {
      const [bx, by] = sim(sx, sy);
      let wx = 0, wy = 0, ws = 0, wmax = 0;
      for (const r of residuals) {
        const w = Math.exp(-((r.x - sx) ** 2 + (r.y - sy) ** 2) / (2 * sig2));
        wx += r.dx * w; wy += r.dy * w; ws += w; if (w > wmax) wmax = w;
      }
      if (ws < 1e-4) return [bx, by];
      const f = Math.min(1, wmax * 2.2);
      return [bx + (wx / ws) * f, by + (wy / ws) * f];
    };

    // Sample lit cheek skin hex directly from photoImg inside cheek landmarks so neck matches projected face
    const pCtx = photoImg.getContext('2d', { willReadFrequently: true });
    let skinHex: string | undefined;
    let rawCheekHex: string | undefined;
    let irisHex: string | undefined;
    if (pCtx) {
      const pData = pCtx.getImageData(0, 0, photoImg.width, photoImg.height).data;
      const samplePatch = (cx: number, cy: number, rad: number) => {
        const out: Array<[number, number, number, number]> = [];
        const x0 = Math.max(0, Math.floor(cx - rad)), x1 = Math.min(photoImg.width - 1, Math.ceil(cx + rad));
        const y0 = Math.max(0, Math.floor(cy - rad)), y1 = Math.min(photoImg.height - 1, Math.ceil(cy + rad));
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const o = (y * photoImg.width + x) * 4;
            const r = pData[o], g = pData[o + 1], b = pData[o + 2];
            out.push([0.299 * r + 0.587 * g + 0.114 * b, r, g, b]);
          }
        }
        return out;
      };
      const cheekIds = [116, 117, 118, 123, 132, 136, 345, 346, 347, 352, 361, 365];
      const cheekSamples: Array<[number, number, number, number]> = [];
      for (const id of cheekIds) {
        if (plm[id]) cheekSamples.push(...samplePatch(plm[id].x, plm[id].y, Math.max(3, pdist * 0.06)));
      }
      if (cheekSamples.length >= 16) {
        cheekSamples.sort((a, b) => a[0] - b[0]);
        // Sample TRUE median lit cheek tone (35th–68th percentile — NOT bright specular highlight!) so neck & side-cheek match seamlessly
        const lo = Math.floor(cheekSamples.length * 0.35);
        const hi = Math.max(lo + 1, Math.floor(cheekSamples.length * 0.68));
        let rs = 0, gs = 0, bs = 0, n = 0;
        for (let i = lo; i < hi; i++) { rs += cheekSamples[i][1]; gs += cheekSamples[i][2]; bs += cheekSamples[i][3]; n++; }
        const hRaw = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
        rawCheekHex = `#${hRaw(rs / n)}${hRaw(gs / n)}${hRaw(bs / n)}`;
        // Match `skinMaterial.ts` vertex-color tone scale accurately without over-lifting side-cheek/neck brightness!
        skinHex = rawCheekHex;
      }
      if (plm[468] && plm[473]) {
        const irisSamples = [
          ...samplePatch(plm[468].x, plm[468].y, Math.max(2, pdist * 0.035)),
          ...samplePatch(plm[473].x, plm[473].y, Math.max(2, pdist * 0.035)),
        ];
        if (irisSamples.length >= 8) {
          irisSamples.sort((a, b) => a[0] - b[0]);
          const lo = Math.floor(irisSamples.length * 0.25);
          const hi = Math.max(lo + 1, Math.floor(irisSamples.length * 0.65));
          let rs = 0, gs = 0, bs = 0, n = 0;
          for (let i = lo; i < hi; i++) { rs += irisSamples[i][1]; gs += irisSamples[i][2]; bs += irisSamples[i][3]; n++; }
          const h2 = (v: number) => Math.max(18, Math.min(180, Math.round(v))).toString(16).padStart(2, '0');
          irisHex = `#${h2(rs / n)}${h2(gs / n)}${h2(bs / n)}`;
        }
      }
    }

    // Collect front-facing head skin triangles (never rely on this.sculpt being non-null!)
    body.updateMatrixWorld(true);
    const idx = idxAttr.array;
    const headSet = new Set<number>(this.sculpt?.headVertices ?? []);
    if (headSet.size === 0) {
      const plan = headRefineOf(body.geometry);
      if (plan) {
        for (let i = 0; i < plan.bodyId.length; i++) headSet.add(plan.bodyId[i]);
      } else {
        for (let i = 0; i < map.count; i++) {
          if (map.pos[i * 3 + 1] > H.chinY - 0.06) headSet.add(i);
        }
      }
    }
    const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
    const ab = new THREE.Vector3(), ac = new THREE.Vector3(), fn = new THREE.Vector3();
    interface ProjTri {
      u0: number; v0: number; u1: number; v1: number; u2: number; v2: number;
      p0: [number, number]; p1: [number, number]; p2: [number, number];
      alpha: number;
    }
    const tris: ProjTri[] = [];
    let minU = 1, minV = 1, maxU = 0, maxV = 0;
    const pxCache = new Map<number, [number, number]>();
    const worldCache = new Map<number, THREE.Vector3>();
    const getWorld = (vi: number) => {
      let w = worldCache.get(vi);
      if (!w) {
        w = new THREE.Vector3();
        (body as any).getVertexPosition(vi, w);
        body.localToWorld(w);
        worldCache.set(vi, w);
      }
      return w;
    };
    const getPhoto = (vi: number) => {
      let pt = pxCache.get(vi);
      if (!pt) {
        const [sx, sy] = s.toPx(getWorld(vi));
        pt = toPhotoPx(sx, sy);
        pxCache.set(vi, pt);
      }
      return pt;
    };

    const smoothstep = (e0: number, e1: number, x: number) => {
      const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-6, e1 - e0)));
      return t * t * (3 - 2 * t);
    };

    for (let k = 0; k + 2 < idx.length; k += 3) {
      const a = idx[k], b = idx[k + 1], c = idx[k + 2];
      if (!headSet.has(a) || !headSet.has(b) || !headSet.has(c)) continue;
      const ra = map.region[a], rb = map.region[b], rc = map.region[c];
      if (ra === REGION.teeth || rb === REGION.teeth || rc === REGION.teeth) continue;
      if (ra === REGION.tongue || rb === REGION.tongue || rc === REGION.tongue) continue;

      const py = (map.pos[a * 3 + 1] + map.pos[b * 3 + 1] + map.pos[c * 3 + 1]) / 3;
      const pz = (map.pos[a * 3 + 2] + map.pos[b * 3 + 2] + map.pos[c * 3 + 2]) / 3;
      const px = (map.pos[a * 3] + map.pos[b * 3] + map.pos[c * 3]) / 3;
      if (py < H.chinY - 0.045 || py > H.crown || pz < H.centre.z - 0.01) continue;

      va.copy(getWorld(a)); vb.copy(getWorld(b)); vc.copy(getWorld(c));
      ab.subVectors(vb, va); ac.subVectors(vc, va);
      fn.crossVectors(ab, ac);
      const flen = fn.length();
      if (flen < 1e-9) continue;
      const nz = fn.z / flen;
      const distMid = Math.abs(px - midX);
      const centerLock = 1 - smoothstep(eyeSpan * 0.56, eyeSpan * 0.78, distMid);
      if (nz < (centerLock > 0.2 ? -0.08 : 0.14)) continue;

      // Skip triangles straddling UV seams
      const ua = uvAttr.getX(a), vaUv = uvAttr.getY(a);
      const ub = uvAttr.getX(b), vbUv = uvAttr.getY(b);
      const uc = uvAttr.getX(c), vcUv = uvAttr.getY(c);
      if (Math.max(Math.abs(ua - ub), Math.abs(ub - uc), Math.abs(uc - ua)) > 0.25) continue;

      // Feather smoothly to 0 WELL INSIDE front-facing cheeks so side-profile skin uses clean seamless base texture,
      // while keeping steep central eyelid, nostril, and lip creases watertight at full alpha!
      const frontFade = Math.max(smoothstep(0.42, 0.86, nz), centerLock * smoothstep(-0.08, 0.22, nz));
      const chinFade = smoothstep(H.chinY + 0.002, H.chinY + 0.036, py);
      const sideFade = 1 - smoothstep(eyeSpan * 0.72, eyeSpan * 1.10, distMid);
      // Anchor forehead feather to anatomical eye height (`H.eyeL.y`) with curved temple drop so eyebrows stay
      // 100% sharp (`+0.022 m`) while the photo's dark upper-forehead hair corners feather out cleanly!
      const templeDrop = 0.015 * Math.pow(Math.min(1, distMid / Math.max(0.03, eyeSpan * 0.85)), 2);
      const topFade = 1 - smoothstep(H.eyeL.y + 0.048 - templeDrop, H.eyeL.y + 0.066 - templeDrop, py);
      const alpha = frontFade * chinFade * sideFade * topFade;
      if (alpha < 0.01) continue;

      const p0 = getPhoto(a), p1 = getPhoto(b), p2 = getPhoto(c);
      tris.push({ u0: ua, v0: vaUv, u1: ub, v1: vbUv, u2: uc, v2: vcUv, p0, p1, p2, alpha });
    }
    if (tris.length < 40) return null;

    // Reject stray non-face UV island outliers (e.g. an inner-mouth/neck triangle at u≈0) that would otherwise
    // blow up `[minU..maxU, minV..maxV]` to the entire UV square and crush face resolution 5×!
    const coreUs: number[] = [], coreVs: number[] = [];
    for (const t of tris) {
      if (t.alpha >= 0.25) {
        coreUs.push((t.u0 + t.u1 + t.u2) / 3);
        coreVs.push((t.v0 + t.v1 + t.v2) / 3);
      }
    }
    coreUs.sort((a, b) => a - b);
    coreVs.sort((a, b) => a - b);
    const medU = coreUs.length ? coreUs[Math.floor(coreUs.length * 0.5)] : 0.8;
    const medV = coreVs.length ? coreVs[Math.floor(coreVs.length * 0.5)] : 0.5;
    const faceTris = tris.filter((t) => {
      const cu = (t.u0 + t.u1 + t.u2) / 3;
      const cv = (t.v0 + t.v1 + t.v2) / 3;
      return Math.abs(cu - medU) <= 0.26 && Math.abs(cv - medV) <= 0.26;
    });
    const useTris = faceTris.length >= 40 ? faceTris : tris;
    for (const t of useTris) {
      minU = Math.min(minU, t.u0, t.u1, t.u2); maxU = Math.max(maxU, t.u0, t.u1, t.u2);
      minV = Math.min(minV, t.v0, t.v1, t.v2); maxV = Math.max(maxV, t.v0, t.v1, t.v2);
    }
    if (maxU <= minU || maxV <= minV) return null;

    const pad = 0.032;
    const u0 = Math.max(0, minU - pad), v0 = Math.max(0, minV - pad);
    const u1 = Math.min(1, maxU + pad), v1 = Math.min(1, maxV + pad);
    const SIZE = texSize;
    const colCv = document.createElement('canvas'); colCv.width = colCv.height = SIZE;
    const cg = colCv.getContext('2d', { willReadFrequently: true })!;
    const alpCv = document.createElement('canvas'); alpCv.width = alpCv.height = SIZE;
    const ag = alpCv.getContext('2d', { willReadFrequently: true })!;

    // Fill UV gutter with true photo sRGB cheek tone AND fill `alpCv` with opaque black FIRST so
    // Canvas2D Gaussian blur operates cleanly without premultiplied-alpha step edges!
    cg.fillStyle = rawCheekHex ?? '#b68167';
    cg.fillRect(0, 0, SIZE, SIZE);
    ag.fillStyle = '#000000';
    ag.fillRect(0, 0, SIZE, SIZE);

    const toUvX = (u: number) => ((u - u0) / (u1 - u0)) * SIZE;
    const toUvY = (v: number) => ((v - v0) / (v1 - v0)) * SIZE;

    for (const t of useTris) {
      const dx0 = toUvX(t.u0), dy0 = toUvY(t.v0);
      const dx1 = toUvX(t.u1), dy1 = toUvY(t.v1);
      const dx2 = toUvX(t.u2), dy2 = toUvY(t.v2);
      const [sx0, sy0] = t.p0, [sx1, sy1] = t.p1, [sx2, sy2] = t.p2;
      const det = sx0 * (sy1 - sy2) + sx1 * (sy2 - sy0) + sx2 * (sy0 - sy1);
      if (Math.abs(det) < 1e-4) continue;

      const m11 = (dx0 * (sy1 - sy2) + dx1 * (sy2 - sy0) + dx2 * (sy0 - sy1)) / det;
      const m12 = (dx0 * (sx2 - sx1) + dx1 * (sx0 - sx2) + dx2 * (sx1 - sx0)) / det;
      const m13 = (dx0 * (sx1 * sy2 - sx2 * sy1) + dx1 * (sx2 * sy0 - sx0 * sy2) + dx2 * (sx0 * sy1 - sx1 * sy0)) / det;
      const m21 = (dy0 * (sy1 - sy2) + dy1 * (sy2 - sy0) + dy2 * (sy0 - sy1)) / det;
      const m22 = (dy0 * (sx2 - sx1) + dy1 * (sx0 - sx2) + dy2 * (sx1 - sx0)) / det;
      const m23 = (dy0 * (sx1 * sy2 - sx2 * sy1) + dy1 * (sx2 * sy0 - sx0 * sy2) + dy2 * (sx0 * sy1 - sx1 * sy0)) / det;

      // Expand clip triangle slightly (0.8 px) to avoid subpixel seams between adjacent triangles
      const gcx = (dx0 + dx1 + dx2) / 3, gcy = (dy0 + dy1 + dy2) / 3;
      const exp = (x: number, y: number): [number, number] => {
        const vx = x - gcx, vy = y - gcy, l = Math.hypot(vx, vy) || 1;
        return [x + (vx / l) * 0.85, y + (vy / l) * 0.85];
      };
      const [ex0, ey0] = exp(dx0, dy0), [ex1, ey1] = exp(dx1, dy1), [ex2, ey2] = exp(dx2, dy2);

      cg.save();
      cg.beginPath(); cg.moveTo(ex0, ey0); cg.lineTo(ex1, ey1); cg.lineTo(ex2, ey2); cg.closePath();
      cg.clip();
      cg.setTransform(m11, m21, m12, m22, m13, m23);
      cg.drawImage(photoImg, 0, 0);
      cg.restore();

      const aByte = Math.round(t.alpha * 255);
      ag.fillStyle = `rgb(${aByte},${aByte},${aByte})`;
      ag.beginPath(); ag.moveTo(ex0, ey0); ag.lineTo(ex1, ey1); ag.lineTo(ex2, ey2); ag.closePath();
      ag.fill();
    }

    // Multi-view 3/4 oblique cheek/zygoma/jaw detail fusion: rasterize oblique face triangles facing the 3/4
    // camera with color-gain harmonization onto `colCv` and `alpCv` so 3/4 and profile cheekbones carry real
    // photographic micro-shading from the 3/4 head sheet!
    if (extraViews?.threeQuarter) {
      const tq = extraViews.threeQuarter;
      const qlm = tq.lm, qalm = tq.shot.lm;
      const qacx = (qalm[33].x + qalm[263].x) * 0.5, qacy = (qalm[33].y + qalm[263].y) * 0.5;
      const qadist = Math.hypot(qalm[263].x - qalm[33].x, qalm[263].y - qalm[33].y) || 1;
      const qaang = Math.atan2(qalm[263].y - qalm[33].y, qalm[263].x - qalm[33].x);
      const qpcx = (qlm[33].x + qlm[263].x) * 0.5, qpcy = (qlm[33].y + qlm[263].y) * 0.5;
      const qpdist = Math.hypot(qlm[263].x - qlm[33].x, qlm[263].y - qlm[33].y) || 1;
      const qpang = Math.atan2(qlm[263].y - qlm[33].y, qlm[263].x - qlm[33].x);
      const qScale = qpdist / qadist, qdAng = qpang - qaang;
      const qcs = Math.cos(qdAng) * qScale, qsn = Math.sin(qdAng) * qScale;
      const qSim = (sx: number, sy: number): [number, number] => {
        const dx = sx - qacx, dy = sy - qacy;
        return [qpcx + dx * qcs - dy * qsn, qpcy + dx * qsn + dy * qcs];
      };
      const qRes = IDS.map((id) => {
        const [bx, by] = qSim(qalm[id].x, qalm[id].y);
        return { x: qalm[id].x, y: qalm[id].y, dx: qlm[id].x - bx, dy: qlm[id].y - by };
      });
      const qSig2 = (qadist * 0.28) ** 2;
      const toQPx = (sx: number, sy: number): [number, number] => {
        const [bx, by] = qSim(sx, sy);
        let wx = 0, wy = 0, ws = 0, wmax = 0;
        for (const r of qRes) {
          const w = Math.exp(-((r.x - sx) ** 2 + (r.y - sy) ** 2) / (2 * qSig2));
          wx += r.dx * w; wy += r.dy * w; ws += w; if (w > wmax) wmax = w;
        }
        if (ws < 1e-4) return [bx, by];
        const f = Math.min(1, wmax * 2.0);
        return [bx + (wx / ws) * f, by + (wy / ws) * f];
      };
      const qCache = new Map<number, [number, number]>();
      const getQPhoto = (vi: number) => {
        let pt = qCache.get(vi);
        if (!pt) {
          const [sx, sy] = tq.shot.toPx(getWorld(vi));
          pt = toQPx(sx, sy);
          qCache.set(vi, pt);
        }
        return pt;
      };
      const qColCv = document.createElement('canvas'); qColCv.width = qColCv.height = SIZE;
      const qcg = qColCv.getContext('2d', { willReadFrequently: true })!;
      const qAlpCv = document.createElement('canvas'); qAlpCv.width = qAlpCv.height = SIZE;
      const qag = qAlpCv.getContext('2d', { willReadFrequently: true })!;
      qcg.fillStyle = rawCheekHex ?? '#b68167';
      qcg.fillRect(0, 0, SIZE, SIZE);
      qag.fillStyle = '#000000';
      qag.fillRect(0, 0, SIZE, SIZE);
      const vd = tq.shot.viewDir;
      let qTriCount = 0;
      for (let k = 0; k + 2 < idx.length; k += 3) {
        const a = idx[k], b = idx[k + 1], c = idx[k + 2];
        if (!headSet.has(a) || !headSet.has(b) || !headSet.has(c)) continue;
        const ra = map.region[a], rb = map.region[b], rc = map.region[c];
        if (ra === REGION.teeth || rb === REGION.teeth || rc === REGION.teeth) continue;
        if (ra === REGION.tongue || rb === REGION.tongue || rc === REGION.tongue) continue;
        const py = (map.pos[a * 3 + 1] + map.pos[b * 3 + 1] + map.pos[c * 3 + 1]) / 3;
        const pz = (map.pos[a * 3 + 2] + map.pos[b * 3 + 2] + map.pos[c * 3 + 2]) / 3;
        const px = (map.pos[a * 3] + map.pos[b * 3] + map.pos[c * 3]) / 3;
        if (py < H.chinY - 0.005 || py > H.crown - 0.032 || pz < H.centre.z - 0.015) continue;
        // Strictly preserve crisp frontal eyes, eyebrows, nose bridge & lips — fuse 3/4 ONLY onto outer lateral cheek/zygoma/jaw!
        if (Math.abs(px - midX) < eyeSpan * 0.82 && py > H.mouthY - 0.024 && py < H.eyeL.y + 0.045) continue;
        va.copy(getWorld(a)); vb.copy(getWorld(b)); vc.copy(getWorld(c));
        ab.subVectors(vb, va); ac.subVectors(vc, va);
        fn.crossVectors(ab, ac);
        const flen = fn.length();
        if (flen < 1e-9) continue;
        fn.divideScalar(flen);
        // Target oblique cheek/zygoma/jaw faces seen cleanly by 3/4 view (extends smoothly toward pre-auricular jaw!)
        const viewDot = fn.dot(vd);
        if (viewDot < 0.50 || fn.z > 0.72 || fn.z < -0.04) continue;
        const ua = uvAttr.getX(a), vaUv = uvAttr.getY(a);
        const ub = uvAttr.getX(b), vbUv = uvAttr.getY(b);
        const uc = uvAttr.getX(c), vcUv = uvAttr.getY(c);
        if (Math.max(Math.abs(ua - ub), Math.abs(ub - uc), Math.abs(uc - ua)) > 0.25) continue;
        if (ua < u0 || ua > u1 || vaUv < v0 || vaUv > v1) continue;
        const obliqueW = smoothstep(0.50, 0.84, viewDot)
          * (1 - smoothstep(0.45, 0.72, fn.z))
          * smoothstep(H.chinY - 0.002, H.chinY + 0.032, py)
          * (1 - smoothstep(eyeSpan * 1.32, eyeSpan * 1.72, Math.abs(px - midX)));
        if (obliqueW < 0.04) continue;
        const dx0 = toUvX(ua), dy0 = toUvY(vaUv), dx1 = toUvX(ub), dy1 = toUvY(vbUv), dx2 = toUvX(uc), dy2 = toUvY(vcUv);
        const [sx0, sy0] = getQPhoto(a), [sx1, sy1] = getQPhoto(b), [sx2, sy2] = getQPhoto(c);
        const det = sx0 * (sy1 - sy2) + sx1 * (sy2 - sy0) + sx2 * (sy0 - sy1);
        if (Math.abs(det) < 1e-4) continue;
        const m11 = (dx0 * (sy1 - sy2) + dx1 * (sy2 - sy0) + dx2 * (sy0 - sy1)) / det;
        const m12 = (dx0 * (sx2 - sx1) + dx1 * (sx0 - sx2) + dx2 * (sx1 - sx0)) / det;
        const m13 = (dx0 * (sx1 * sy2 - sx2 * sy1) + dx1 * (sx2 * sy0 - sx0 * sy2) + dx2 * (sx0 * sy1 - sx1 * sy0)) / det;
        const m21 = (dy0 * (sy1 - sy2) + dy1 * (sy2 - sy0) + dy2 * (sy0 - sy1)) / det;
        const m22 = (dy0 * (sx2 - sx1) + dy1 * (sx0 - sx2) + dy2 * (sx1 - sx0)) / det;
        const m23 = (dy0 * (sx1 * sy2 - sx2 * sy1) + dy1 * (sx2 * sy0 - sx0 * sy2) + dy2 * (sx0 * sy1 - sx1 * sy0)) / det;
        qcg.save();
        qcg.beginPath(); qcg.moveTo(dx0, dy0); qcg.lineTo(dx1, dy1); qcg.lineTo(dx2, dy2); qcg.closePath();
        qcg.clip(); qcg.setTransform(m11, m21, m12, m22, m13, m23); qcg.drawImage(tq.img, 0, 0); qcg.restore();
        const qb = Math.round(obliqueW * 185);
        qag.fillStyle = `rgb(${qb},${qb},${qb})`;
        qag.beginPath(); qag.moveTo(dx0, dy0); qag.lineTo(dx1, dy1); qag.lineTo(dx2, dy2); qag.closePath(); qag.fill();
        qTriCount++;
      }
      if (qTriCount >= 12) {
        // Blend gain-harmonized 3/4 oblique skin pixels into `colCv`/`alpCv` while guarding against dark hair pixels
        const qBlur = document.createElement('canvas'); qBlur.width = qBlur.height = SIZE;
        const qbg = qBlur.getContext('2d', { willReadFrequently: true })!;
        qbg.fillStyle = '#000000'; qbg.fillRect(0, 0, SIZE, SIZE); qbg.filter = 'blur(36px)'; qbg.drawImage(qAlpCv, 0, 0);
        const qCd = qcg.getImageData(0, 0, SIZE, SIZE).data;
        const qAd = qbg.getImageData(0, 0, SIZE, SIZE).data;
        const fCd = cg.getImageData(0, 0, SIZE, SIZE);
        const fAd = ag.getImageData(0, 0, SIZE, SIZE);
        const gCol = new THREE.Color(rawCheekHex ?? '#b68167').convertLinearToSRGB();
        const gR = gCol.r * 255, gG = gCol.g * 255, gB = gCol.b * 255;
        const gLum = 0.299 * gR + 0.587 * gG + 0.114 * gB;
        // Measure average 3/4 skin luminance to match front-view exposure seamlessly
        let qSumR = 0, qSumG = 0, qSumB = 0, qCnt = 0;
        for (let i = 0; i < SIZE * SIZE; i += 4) {
          if (qAd[i * 4] < 80) continue;
          const o = i * 4, r = qCd[o], g = qCd[o + 1], b = qCd[o + 2];
          if (0.299 * r + 0.587 * g + 0.114 * b < gLum * 0.65) continue;
          qSumR += r; qSumG += g; qSumB += b; qCnt++;
        }
        const gainR = qCnt > 40 ? Math.max(0.75, Math.min(1.30, gR / Math.max(20, qSumR / qCnt))) : 1;
        const gainG = qCnt > 40 ? Math.max(0.75, Math.min(1.30, gG / Math.max(20, qSumG / qCnt))) : 1;
        const gainB = qCnt > 40 ? Math.max(0.75, Math.min(1.30, gB / Math.max(20, qSumB / qCnt))) : 1;
        for (let i = 0; i < SIZE * SIZE; i++) {
          const qa = qAd[i * 4] / 255;
          if (qa < 0.03) continue;
          const o = i * 4;
          const qr = Math.min(255, qCd[o] * gainR), qg = Math.min(255, qCd[o + 1] * gainG), qb = Math.min(255, qCd[o + 2] * gainB);
          const qLum = 0.299 * qr + 0.587 * qg + 0.114 * qb;
          if (qLum < gLum * 0.68) continue; // never paint 3/4 hair onto side cheeks/temples!
          const fa = fAd.data[o] / 255;
          const blend = qa * (1 - fa * 0.82) * 0.74;
          if (blend > 0.01) {
            fCd.data[o] = Math.round(fCd.data[o] * (1 - blend) + qr * blend);
            fCd.data[o + 1] = Math.round(fCd.data[o + 1] * (1 - blend) + qg * blend);
            fCd.data[o + 2] = Math.round(fCd.data[o + 2] * (1 - blend) + qb * blend);
            const newA = Math.min(255, Math.round(Math.max(fa, qa * 0.78) * 255));
            fAd.data[o] = fAd.data[o + 1] = fAd.data[o + 2] = newA;
          }
        }
        cg.putImageData(fCd, 0, 0);
        ag.putImageData(fAd, 0, 0);
      }
    }

    // Soften alpha mask edge (28px blur over the tightly packed 1024² face island), apply gentle low-frequency
    // studio delighting (neutralizes directional studio shadows so 3D PBR lights never double-shadow the cheeks!),
    // and suppress dark hair/shadow pixels ONLY along the very outer feather boundary (`aNorm < 0.48`)!
    const blurAlp = document.createElement('canvas'); blurAlp.width = blurAlp.height = SIZE;
    const bag = blurAlp.getContext('2d', { willReadFrequently: true })!;
    bag.fillStyle = '#000000';
    bag.fillRect(0, 0, SIZE, SIZE);
    bag.filter = 'blur(28px)';
    bag.drawImage(alpCv, 0, 0);

    const colData = cg.getImageData(0, 0, SIZE, SIZE);
    const alpData = bag.getImageData(0, 0, SIZE, SIZE).data;
    const gutterCol = new THREE.Color(rawCheekHex ?? '#b68167').convertLinearToSRGB();
    const gr = Math.round(gutterCol.r * 255), gg = Math.round(gutterCol.g * 255), gb = Math.round(gutterCol.b * 255);
    const gutterLum = 0.299 * gr + 0.587 * gg + 0.114 * gb;

    // Fast low-frequency illumination field (64² blurred skin-only luminance map, < 10 ms):
    // Fills dark features (brows/eyes/nostrils/lips) with `gutterLum` before blurring so delighting NEVER creates halos!
    const LOW = 64;
    const lumGrid = new Float32Array(LOW * LOW);
    const stepPx = SIZE / LOW;
    for (let ly = 0; ly < LOW; ly++) {
      const sy = Math.min(SIZE - 1, Math.floor((ly + 0.5) * stepPx));
      for (let lx = 0; lx < LOW; lx++) {
        const sx = Math.min(SIZE - 1, Math.floor((lx + 0.5) * stepPx));
        const idx4 = (sy * SIZE + sx) * 4;
        const a = alpData[idx4] / 255;
        const r = colData.data[idx4], g = colData.data[idx4 + 1], b = colData.data[idx4 + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        // Treat very dark non-skin features (brows, irises, nostrils, mouth line) as neutral cheek luminance
        const isSkin = a > 0.35 && lum >= gutterLum * 0.58 && lum <= gutterLum * 1.48;
        lumGrid[ly * LOW + lx] = isSkin ? lum : gutterLum;
      }
    }
    // Separable 7-tap box blur (×2 passes) extracts purely broad directional studio light shading
    const blur1D = (src: Float32Array, dst: Float32Array, horiz: boolean) => {
      for (let y = 0; y < LOW; y++) {
        for (let x = 0; x < LOW; x++) {
          let acc = 0, cnt = 0;
          for (let d = -4; d <= 4; d++) {
            const nx = horiz ? Math.max(0, Math.min(LOW - 1, x + d)) : x;
            const ny = horiz ? y : Math.max(0, Math.min(LOW - 1, y + d));
            acc += src[ny * LOW + nx]; cnt++;
          }
          dst[y * LOW + x] = acc / cnt;
        }
      }
    };
    const tmpGrid = new Float32Array(LOW * LOW);
    blur1D(lumGrid, tmpGrid, true); blur1D(tmpGrid, lumGrid, false);
    blur1D(lumGrid, tmpGrid, true); blur1D(tmpGrid, lumGrid, false);

    const sampleLowLum = (x: number, y: number): number => {
      const fx = Math.max(0, Math.min(LOW - 1.001, (x + 0.5) / stepPx - 0.5));
      const fy = Math.max(0, Math.min(LOW - 1.001, (y + 0.5) / stepPx - 0.5));
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const tx = fx - x0, ty = fy - y0;
      const a00 = lumGrid[y0 * LOW + x0], a10 = lumGrid[y0 * LOW + x0 + 1];
      const a01 = lumGrid[(y0 + 1) * LOW + x0], a11 = lumGrid[(y0 + 1) * LOW + x0 + 1];
      return (a00 * (1 - tx) + a10 * tx) * (1 - ty) + (a01 * (1 - tx) + a11 * tx) * ty;
    };

    for (let py = 0; py < SIZE; py++) {
      for (let px = 0; px < SIZE; px++) {
        const i = py * SIZE + px;
        const aByte = alpData[i * 4];
        const aNorm = aByte / 255;
        const o = i * 4;
        if (aByte > 0) {
          let pr = colData.data[o], pg = colData.data[o + 1], pb = colData.data[o + 2];
          const pLum = 0.299 * pr + 0.587 * pg + 0.114 * pb;
          // Gentle 46% studio-lighting neutralization on skin pixels (never washes out brows, eyes, lashes, or lips!)
          if (pLum >= gutterLum * 0.52) {
            const lLow = sampleLowLum(px, py);
            const rawGain = gutterLum / Math.max(24, lLow);
            const skinWeight = smoothstep(gutterLum * 0.52, gutterLum * 0.72, pLum);
            const gain = Math.max(0.80, Math.min(1.24, 1 + (rawGain - 1) * 0.46 * skinWeight));
            pr = Math.min(255, pr * gain);
            pg = Math.min(255, pg * gain);
            pb = Math.min(255, pb * gain);
          }
          // Suppress dark photo hair/background pixels ONLY in the outer rim (`aNorm < 0.48`) — NEVER erase eyebrows!
          const darkGuard = aNorm < 0.48 && pLum < gutterLum * 0.56 ? smoothstep(gutterLum * 0.30, gutterLum * 0.56, pLum) : 1.0;
          const keep = smoothstep(0.10, 0.58, aNorm) * darkGuard;
          if (keep < 0.999) {
            colData.data[o] = Math.round(gr + (pr - gr) * keep);
            colData.data[o + 1] = Math.round(gg + (pg - gg) * keep);
            colData.data[o + 2] = Math.round(gb + (pb - gb) * keep);
          } else {
            colData.data[o] = Math.round(pr);
            colData.data[o + 1] = Math.round(pg);
            colData.data[o + 2] = Math.round(pb);
          }
          // Taper alpha cleanly with S-curve so outer feather dissolves invisibly into tone-matched base skin
          colData.data[o + 3] = Math.round(smoothstep(0.04, 0.72, aNorm) * darkGuard * 255);
        } else {
          colData.data[o + 3] = 0;
        }
      }
    }
    // Neutralize baked white open-smile teeth inside the projected lip slit so 3D expressions animate cleanly
    {
      let mMinU = 1, mMaxU = 0, mMinV = 1, mMaxV = 0, mCnt = 0;
      for (let i = 0; i < map.count; i++) {
        if (map.region[i] !== REGION.lips) continue;
        const u = uvAttr.getX(i), v = uvAttr.getY(i);
        if (u < u0 || u > u1 || v < v0 || v > v1) continue;
        if (u < mMinU) mMinU = u; if (u > mMaxU) mMaxU = u;
        if (v < mMinV) mMinV = v; if (v > mMaxV) mMaxV = v;
        mCnt++;
      }
      if (mCnt >= 6 && mMaxU > mMinU && mMaxV > mMinV) {
        neutralizeProjectedMouthSmile(
          colData.data,
          SIZE,
          SIZE,
          {
            x0: ((mMinU - u0) / Math.max(1e-5, u1 - u0)) * SIZE,
            x1: ((mMaxU - u0) / Math.max(1e-5, u1 - u0)) * SIZE,
            y0: ((mMinV - v0) / Math.max(1e-5, v1 - v0)) * SIZE,
            y1: ((mMaxV - v0) / Math.max(1e-5, v1 - v0)) * SIZE,
          },
          [gr, gg, gb],
          0.84,
        );
      }
    }
    cg.putImageData(colData, 0, 0);

    return {
      headSkin: { tex: colCv.toDataURL('image/png'), rect: [u0, v0, u1, v1] },
      skinHex,
      irisHex,
    };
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

