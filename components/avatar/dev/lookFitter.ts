/**
 * lookFitter.ts — fit a Look to its reference turnaround sheet, in the Character Designer page.
 *
 *  1. Find the front figure on the sheet (the leftmost figure against the plain backdrop).
 *  2. Face: MediaPipe face landmarks on the (upscaled) head crop and on a straight-on render of the avatar, both
 *     normalised by the eyes; coordinate descent over the face sculpt channels and the appearance blend.
 *  3. Colour: skin tone from the cheeks, hair colour from above the forehead, corrected through the render.
 *  4. Body: silhouette widths of the torso at 12 heights (arms excluded where they hang apart), the avatar in the same
 *     A-pose; coordinate descent over weight, muscle, proportions and the torso / limb sculpt channels.
 *  5. A side-by-side (reference | avatar) and the fitted values are posted to the lab (/__bases/fit/…).
 */
import * as THREE from 'three';
import { SCULPT } from '../../../playkit/avatar/sculpt';
import { REGION } from '../../../playkit/avatar/wardrobe/bodyMap';
import { skinTexelSampler } from '../../../playkit/avatar/skinMaterial';

const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
let landmarker: Promise<any> | null = null;
function faceLandmarker() {
  landmarker ??= (async () => {
    const vision: any = await import(/* @vite-ignore */ CDN);
    const fs = await vision.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
    return vision.FaceLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: MODEL, delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 1 });
  })();
  return landmarker;
}

// landmarks compared: face outline, eyes, brows, nose, lips
const IDS = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
  33, 133, 159, 145, 362, 263, 386, 374, 70, 105, 107, 336, 334, 300, 1, 2, 98, 327, 168, 6, 195, 61, 291, 0, 17, 13, 14, 78, 308];

type P2 = [number, number];
function normalise(lm: Array<{ x: number; y: number }>, w: number, h: number): P2[] {
  const a = lm[33], b = lm[263];
  const ax = a.x * w, ay = a.y * h, bx = b.x * w, by = b.y * h;
  const cx = (ax + bx) / 2, cy = (ay + by) / 2, d = Math.hypot(bx - ax, by - ay) || 1, ang = Math.atan2(by - ay, bx - ax);
  const c = Math.cos(-ang), s = Math.sin(-ang);
  return IDS.map((i) => { const x = lm[i].x * w - cx, y = lm[i].y * h - cy; return [(x * c - y * s) / d, (x * s + y * c) / d]; });
}
const loss = (a: P2[], b: P2[]) => a.reduce((t, p, i) => t + (p[0] - b[i][0]) ** 2 + (p[1] - b[i][1]) ** 2, 0) / a.length;

const raf = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
const D = () => (window as any).designer;
const canvas = () => document.querySelector('#vp canvas') as HTMLCanvasElement;

function snapshot(src: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, out: number): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = out;
  const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high';
  g.fillStyle = '#808080'; g.fillRect(0, 0, out, out);
  const k = out / Math.max(sw, sh);
  g.drawImage(src, sx, sy, sw, sh, (out - sw * k) / 2, (out - sh * k) / 2, sw * k, sh * k);
  return c;
}
function pixel(c: HTMLCanvasElement, x: number, y: number, r = 3): THREE.Color {
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const d = g.getImageData(Math.max(0, Math.round(x - r)), Math.max(0, Math.round(y - r)), r * 2 + 1, r * 2 + 1).data;
  let R = 0, G = 0, B = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) { R += d[i]; G += d[i + 1]; B += d[i + 2]; n++; }
  return new THREE.Color(R / n / 255, G / n / 255, B / n / 255);
}

// ── the reference ────────────────────────────────────────────────────────────────────────────────────────────────
interface Figure { img: HTMLImageElement; x0: number; x1: number; y0: number; y1: number; full: HTMLCanvasElement; mask: Uint8Array; W: number; H: number }
async function frontFigure(file: string): Promise<Figure> {
  const img = new Image(); img.src = `/__refs/${encodeURIComponent(file)}`; await img.decode();
  const W = img.naturalWidth, H = img.naturalHeight;
  const full = document.createElement('canvas'); full.width = W; full.height = H;
  const g = full.getContext('2d', { willReadFrequently: true })!; g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, W, H).data;
  // the backdrop is smooth (a studio wall and floor with a vignette): fit a cubic surface per channel by robust
  // least squares on a sparse grid, then the figure is what departs from it clearly
  const terms = (x: number, y: number) => { const u = x / W - 0.5, v = y / H - 0.5; return [1, u, v, u * u, u * v, v * v, u * u * u, u * u * v, u * v * v, v * v * v]; };
  const pts: Array<[number, number]> = [];
  for (let y = 4; y < H; y += 8) for (let x = 4; x < W; x += 8) pts.push([x, y]);
  // seed with the smoothest points (the backdrop has little texture; people, clothes and hair have a lot)
  const sum = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, j2 = (y * W + Math.min(W - 1, x + 1)) * 4, k2 = (Math.min(H - 1, y + 1) * W + x) * 4;
    sum[y * W + x] = Math.abs(d[i] + d[i + 1] + d[i + 2] - d[j2] - d[j2 + 1] - d[j2 + 2]) + Math.abs(d[i] + d[i + 1] + d[i + 2] - d[k2] - d[k2 + 1] - d[k2 + 2]);
  }
  const texAt = (x: number, y: number) => { let t = 0, n = 0; for (let yy = Math.max(0, y - 4); yy <= Math.min(H - 1, y + 4); yy++) for (let xx = Math.max(0, x - 4); xx <= Math.min(W - 1, x + 4); xx++) { t += sum[yy * W + xx]; n++; } return t / n; };
  const tex = pts.map(([x, y]) => texAt(x, y));
  const tq = [...tex].sort((a, b) => a - b)[Math.floor(tex.length * 0.4)];
  let keep = tex.map((t) => t < tq);
  const coef: number[][] = [[], [], []];
  const solve = (A: number[][], b: number[]) => {             // Gaussian elimination, 10×10
    const n = b.length, M = A.map((r, k) => [...r, b[k]]);
    for (let c = 0; c < n; c++) {
      let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
      [M[c], M[piv]] = [M[piv], M[c]];
      for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / (M[c][c] || 1e-12); for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    return M.map((r, k) => r[n] / (r[k] || 1e-12));
  };
  for (let pass = 0; pass < 5; pass++) {
    for (let ch = 0; ch < 3; ch++) {
      const A = Array.from({ length: 10 }, () => new Array(10).fill(0)), bb = new Array(10).fill(0);
      pts.forEach(([x, y], k) => { if (!keep[k]) return; const t = terms(x, y), val = d[(y * W + x) * 4 + ch]; for (let a = 0; a < 10; a++) { bb[a] += t[a] * val; for (let c2 = 0; c2 < 10; c2++) A[a][c2] += t[a] * t[c2]; } });
      coef[ch] = solve(A, bb);
    }
    const res = pts.map(([x, y]) => { const t = terms(x, y); let r = 0; for (let ch = 0; ch < 3; ch++) r += Math.abs(d[(y * W + x) * 4 + ch] - t.reduce((s2, tt, a) => s2 + tt * coef[ch][a], 0)); return r; });
    const kept = res.filter((_, k) => keep[k]).sort((a, b) => a - b);
    const cut = Math.max(15, (kept[kept.length >> 1] ?? 10) * 3);
    keep = res.map((r) => r < cut);
  }
  const raw = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = terms(x, y); let r = 0;
    for (let ch = 0; ch < 3; ch++) r += Math.abs(d[(y * W + x) * 4 + ch] - t.reduce((s2, tt, a) => s2 + tt * coef[ch][a], 0));
    raw[y * W + x] = r > 48 ? 1 : 0;
  }
  // keep only solid regions (a 7×7 neighbourhood mostly set): thin lines, text and grid marks go
  const mask = new Uint8Array(W * H);
  const sat = new Int32Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += raw[y * W + x]; sat[(y + 1) * (W + 1) + x + 1] = sat[y * (W + 1) + x + 1] + row; } }
  const box = (x0b: number, y0b: number, x1b: number, y1b: number) => sat[y1b * (W + 1) + x1b] - sat[y0b * (W + 1) + x1b] - sat[y1b * (W + 1) + x0b] + sat[y0b * (W + 1) + x0b];
  for (let y = 3; y < H - 3; y++) for (let x = 3; x < W - 3; x++) if (raw[y * W + x] && box(x - 3, y - 3, x + 4, y + 4) >= 30) mask[y * W + x] = 1;
  const col = new Int32Array(W);
  for (let x = 0; x < W; x++) { let c = 0; for (let y = 0; y < H; y++) c += mask[y * W + x]; col[x] = c; }
  // the first figure from the left: a run of columns wide enough to be a person
  const thr = H * 0.2;                                     // torso / legs columns (arms and vignette stay below this)
  let x0 = -1, x1 = -1;
  for (let x = 0; x < W; x++) {
    if (col[x] > thr) { if (x0 < 0) x0 = x; x1 = x; }
    else if (x0 >= 0 && x - x1 > W * 0.025) { if (x1 - x0 > W * 0.04) break; x0 = -1; x1 = -1; }
  }
  let y0 = H, y1 = 0;
  for (let y = 0; y < H; y++) for (let x = x0; x <= x1; x++) if (mask[y * W + x]) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { img, x0, x1, y0, y1, full, mask, W, H };
}

/** torso widths (in figure heights) at 12 rows from the shoulders to the knees; only the run through the centre */
function widths(mask: Uint8Array, W: number, x0: number, x1: number, y0: number, y1: number): number[] {
  const h = y1 - y0, cx = Math.round((x0 + x1) / 2), out: number[] = [];
  for (let k = 0; k < 12; k++) {
    const y = Math.round(y0 + h * (0.17 + 0.4 * (k / 11)));
    let l = cx, r = cx;                       // runs may pass the box (shoulders), they stop at the first gap
    while (l > 0 && mask[y * W + l - 1]) l--;
    while (r < W - 1 && mask[y * W + r + 1]) r++;
    out.push((r - l) / h);
  }
  return out;
}

// ── the avatar ───────────────────────────────────────────────────────────────────────────────────────────────────
function setHelpersVisible(on: boolean) {
  D().scene.traverse((o: any) => { if (o.isMesh && /^(hair|beard|brow|lashes|gear|skirt|collar)/.test(o.name)) o.visible = on; if (o.isGroup && /^(hair:|beard:|brows|gear:)/.test(o.name)) o.visible = on; });
}
async function faceShot(): Promise<{ c: HTMLCanvasElement; lm: any } | null> {
  const d = D(), cam = d.camera as THREE.PerspectiveCamera, ctl = d.controls;
  const y = d.headHeight() + 0.02;
  cam.clearViewOffset(); cam.fov = 20; cam.updateProjectionMatrix();
  ctl.target.set(0, y, 0.05); cam.position.set(0, y, 0.9); ctl.update();
  await raf();
  const src = canvas();
  const s = Math.min(src.width, src.height) * 0.55;
  const c = snapshot(src, (src.width - s) / 2, (src.height - s) / 2, s, s, 384);
  const r = (await faceLandmarker()).detect(c);
  return r?.faceLandmarks?.[0] ? { c, lm: r.faceLandmarks[0] } : null;
}

async function silhouette(): Promise<{ w: number[]; c: HTMLCanvasElement } | null> {
  const d = D(), cam = d.camera as THREE.PerspectiveCamera, ctl = d.controls, scene = d.scene as THREE.Scene, root = d.fit.root as THREE.Object3D;
  const hidden: THREE.Object3D[] = [];
  scene.children.forEach((o) => { if (o !== root && (o as THREE.Mesh).isMesh && o.visible) { o.visible = false; hidden.push(o); } });
  const bg = scene.background; scene.background = new THREE.Color(0x000000);
  scene.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  cam.clearViewOffset(); cam.fov = 9; cam.updateProjectionMatrix();
  ctl.maxDistance = 100; ctl.target.set(0, 0.9, 0); cam.position.set(0, 0.9, 13); ctl.update();
  await raf();
  const src = canvas();
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(src, 0, 0);
  const px = g.getImageData(0, 0, c.width, c.height).data, W = c.width, H = c.height;
  const mask = new Uint8Array(W * H);
  let x0 = W, x1 = 0, y0 = H, y1 = 0;
  for (let i = 0; i < W * H; i++) if (px[i * 4] > 128) { mask[i] = 1; const x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  scene.overrideMaterial = null; scene.background = bg; hidden.forEach((o) => (o.visible = true));
  if (x1 <= x0) return null;
  return { w: widths(mask, W, x0, x1, y0, y1), c };
}

async function coordinateDescent(params: Array<{ get: () => number; set: (v: number) => void; lo: number; hi: number }>, evalLoss: () => Promise<number>, steps: number[]): Promise<number> {
  let best = await evalLoss();
  for (const step of steps) {
    for (const p of params) {
      const v0 = p.get();
      for (const dir of [1, -1]) {
        const v = Math.max(p.lo, Math.min(p.hi, v0 + dir * step));
        if (v === v0) continue;
        p.set(v);
        const l = await evalLoss();
        if (l < best) { best = l; break; }
        p.set(v0);
      }
    }
  }
  return best;
}

/**
 * Map each visible face vertex of the avatar to the reference photo (through the two sets of landmarks: an inverse-
 * distance warp of the nearest landmark offsets), sample the photo there, and divide by the base skin texture under the
 * vertex. Broad photo lighting is removed by normalising with the ratio's own average over a few centimetres, so only
 * the face's features and colouring transfer (brows, lips, beard shadow, eye area, complexion).
 */
/**
 * Likeness: move the face's own vertices so its landmarks land where the reference's are (in the face plane, from the
 * front photo), smoothly between landmarks (Gaussian RBF), a few millimetres at most. Stored as one relative blend
 * shape, so every expression, blink and the jaw still work on top of it. Repeated a few times against fresh renders.
 */
async function fitLikeness(target: P2[]): Promise<{ v: number[]; d: string; lm: number[] } | null> {
  const d = D(), map = d.fit.map;
  if (!map) return null;
  const body = map.body as THREE.SkinnedMesh, H = map.head;
  let acc = new Map<number, THREE.Vector3>();
  let best = acc, bestLoss = Infinity;
  const cam = d.camera as THREE.PerspectiveCamera;
  for (let pass = 0; pass < 4; pass++) {
    const shot = await faceShot(); if (!shot) break;
    const al = shot.lm as Array<{ x: number; y: number }>;
    const lNow = loss(normalise(al, 384, 384), target);
    if (lNow >= bestLoss) break;                       // the last pass didn't help: keep the best one
    bestLoss = lNow; best = new Map([...acc].map(([k, v]) => [k, v.clone()]));
    // the avatar's eye frame in shot pixels: where the reference's normalised landmarks land on the avatar
    const ax = al[33].x * 384, ay = al[33].y * 384, bx = al[263].x * 384, by = al[263].y * 384;
    const cx = (ax + bx) / 2, cy = (ay + by) / 2, dist = Math.hypot(bx - ax, by - ay), ang = Math.atan2(by - ay, bx - ax);
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const disp: Array<{ x: number; y: number; dx: number; dy: number }> = IDS.map((id, k) => {
      const tx = cx + (target[k][0] * ca - target[k][1] * sa) * dist, ty = cy + (target[k][0] * sa + target[k][1] * ca) * dist;
      return { x: al[id].x * 384, y: al[id].y * 384, dx: tx - al[id].x * 384, dy: ty - al[id].y * 384 };
    });
    // pixels per metre at the face
    const src = canvas(), s = Math.min(src.width, src.height) * 0.55, ox = (src.width - s) / 2, oy = (src.height - s) / 2;
    const toShot = (w: THREE.Vector3) => { const n = w.clone().project(cam); return [((n.x + 1) / 2 * src.width - ox) * 384 / s, ((1 - n.y) / 2 * src.height - oy) * 384 / s]; };
    body.updateMatrixWorld(true);
    const p = new THREE.Vector3();
    const e0 = toShot(body.localToWorld(H.eyeL.clone())), e1 = toShot(body.localToWorld(H.eyeR.clone()));
    const pxPerM = Math.hypot(e0[0] - e1[0], e0[1] - e1[1]) / H.eyeL.distanceTo(H.eyeR);
    const sig = dist * 0.22;
    for (let i = 0; i < map.count; i++) {
      if (map.pos[i * 3 + 1] < H.chinY - 0.05 || map.pos[i * 3 + 1] > H.crown || map.pos[i * 3 + 2] < H.centre.z - 0.02) continue;
      const r = map.region[i];
      if (r === REGION.teeth || r === REGION.tongue) continue;
      (body as any).getVertexPosition(i, p); body.localToWorld(p);
      const [sx, sy] = toShot(p);
      let wx = 0, wy = 0, ws = 0, wmax = 0;
      for (const q of disp) { const w = Math.exp(-((q.x - sx) ** 2 + (q.y - sy) ** 2) / (2 * sig * sig)); wx += q.dx * w; wy += q.dy * w; ws += w; wmax = Math.max(wmax, w); }
      if (ws < 1e-4) continue;
      const fade = Math.min(1, wmax * 2);                                         // fades out away from the face
      const mx = (wx / ws) / pxPerM * fade * 0.8, my = -(wy / ws) / pxPerM * fade * 0.8;
      const cur = acc.get(i) ?? new THREE.Vector3();
      cur.x = Math.max(-0.006, Math.min(0.006, cur.x + mx)); cur.y = Math.max(-0.006, Math.min(0.006, cur.y + my));
      acc.set(i, cur);
    }
    const enc = encode(acc);
    d.fit.setLikeness(enc);
    setHelpersVisible(false);                     // the re-dress brought hair, brows and lashes back
    await raf();
    void pxPerM;
  }
  acc = best;
  const out = encode(acc);
  d.fit.setLikeness(out);
  setHelpersVisible(false);
  return out ? { ...out, lm: target.flat().map((v) => +v.toFixed(4)) } : null;
}
function encode(acc: Map<number, THREE.Vector3>): { v: number[]; d: string } | null {
  const v: number[] = [], b: number[] = [];
  for (const [i, x] of acc) { const q = [x.x, x.y, x.z].map((c) => Math.max(-127, Math.min(127, Math.round(c / 0.00025)))); if (q.every((c) => c === 0)) continue; v.push(i); b.push(...q.map((c) => (c + 256) % 256)); }
  if (!v.length) return null;
  let s = ''; for (const c of b) s += String.fromCharCode(c);
  return { v, d: btoa(s) };
}

async function transferFace(refFace: HTMLCanvasElement, rl: Array<{ x: number; y: number }>): Promise<{ v: number[]; c: string } | null> {
  const d = D(), st = d.state, map = d.fit.map;
  if (!map) return null;
  const shot = await faceShot();
  if (!shot) return null;
  const al = shot.lm as Array<{ x: number; y: number }>;
  const cam = d.camera as THREE.PerspectiveCamera, src = canvas();
  const s = Math.min(src.width, src.height) * 0.55, ox = (src.width - s) / 2, oy = (src.height - s) / 2;
  const body = map.body as THREE.SkinnedMesh;
  body.updateMatrixWorld(true);
  const uv = body.geometry.getAttribute('uv') as THREE.BufferAttribute;
  const texel = await skinTexelSampler(st.sliders, st.skin);
  const camDir = new THREE.Vector3(); cam.getWorldDirection(camDir);
  const p = new THREE.Vector3(), nrm = new THREE.Vector3();
  const H = map.head, eyeY = H.eyeL.y;
  const g = refFace.getContext('2d', { willReadFrequently: true })!;
  const img = g.getImageData(0, 0, 384, 384).data;
  const sample = (x: number, y: number) => { const xi = Math.max(0, Math.min(383, Math.round(x))), yi = Math.max(0, Math.min(383, Math.round(y))); const k = (yi * 384 + xi) * 4; return new THREE.Color().setRGB(img[k] / 255, img[k + 1] / 255, img[k + 2] / 255, THREE.SRGBColorSpace); };
  const ids: number[] = [], ratio: THREE.Color[] = [], pos3: THREE.Vector3[] = [];
  const NB = 8;
  for (let i = 0; i < map.count; i++) {
    const r = map.region[i];
    if (r !== REGION.skin && r !== REGION.lips && r !== REGION.scalp) continue;
    if (map.pos[i * 3 + 1] < H.chinY - 0.06 || map.pos[i * 3 + 2] < H.centre.z) continue;   // the front of the head
    nrm.set(map.normal[i * 3], map.normal[i * 3 + 1], map.normal[i * 3 + 2]).transformDirection(body.matrixWorld);
    if (nrm.dot(camDir) > -0.35) continue;                                                 // facing the camera
    (body as any).getVertexPosition(i, p); body.localToWorld(p);
    const ndc = p.clone().project(cam);
    const sx = ((ndc.x + 1) / 2 * src.width - ox) * 384 / s, sy = ((1 - ndc.y) / 2 * src.height - oy) * 384 / s;
    // nearest avatar landmarks → their offsets to the reference landmarks, inverse-distance weighted
    const near: Array<[number, number]> = [];
    for (let k = 0; k < al.length; k++) { const dd = (al[k].x * 384 - sx) ** 2 + (al[k].y * 384 - sy) ** 2; if (near.length < NB || dd < near[NB - 1][1]) { near.push([k, dd]); near.sort((a, b) => a[1] - b[1]); if (near.length > NB) near.pop(); } }
    if (near[0][1] > 30 * 30) continue;                                                     // outside the tracked face
    let wx = 0, wy = 0, ws = 0;
    for (const [k, dd] of near) { const w = 1 / (dd + 4); wx += (rl[k].x - al[k].x) * 384 * w; wy += (rl[k].y - al[k].y) * 384 * w; ws += w; }
    const rc = sample(sx + wx / ws, sy + wy / ws);
    const bc = texel(uv.getX(i), uv.getY(i));
    ids.push(i); pos3.push(new THREE.Vector3(map.pos[i * 3], map.pos[i * 3 + 1], map.pos[i * 3 + 2]));
    ratio.push(new THREE.Color(rc.r / Math.max(0.03, bc.r), rc.g / Math.max(0.03, bc.g), rc.b / Math.max(0.03, bc.b)));
  }
  if (ids.length < 200) return null;
  // remove the photo's broad light: divide by the ratio's average within 3 cm; keep the overall tone (the cheeks' mean)
  const out = new Uint8Array(ids.length * 3);
  const mean = ratio.reduce((a, c) => a.add(c), new THREE.Color(0, 0, 0)).multiplyScalar(1 / ratio.length);
  for (let j = 0; j < ids.length; j++) {
    const avg = new THREE.Color(0, 0, 0); let n = 0;
    for (let k = 0; k < ids.length; k += 3) if (pos3[k].distanceToSquared(pos3[j]) < 0.03 * 0.03) { avg.add(ratio[k]); n++; }
    avg.multiplyScalar(1 / Math.max(1, n));
    // fade the tint out toward the edge of the mapped area (no seam at the hairline or jaw)
    const edge = Math.min(1, Math.max(0, (pos3[j].z - H.centre.z) / 0.04)) * Math.min(1, Math.max(0, (pos3[j].y - (H.chinY - 0.06)) / 0.03));
    for (const [c, key] of [[0, 'r'], [1, 'g'], [2, 'b']] as const) {
      const m = (ratio[j][key] / Math.max(0.05, avg[key])) * (avg[key] / Math.max(0.05, mean[key]) * 0.35 + 0.65);
      const v = 1 + (Math.max(0.72, Math.min(1.3, m)) - 1) * edge * 0.75;
      out[j * 3 + c] = Math.max(0, Math.min(255, Math.round(v * 128)));
    }
  }
  let bin = ''; for (const b of out) bin += String.fromCharCode(b);
  return { v: ids, c: btoa(bin) };
}

export async function fitLook(lookId: string, file: string): Promise<Record<string, unknown>> {
  const d = D(), st = d.state;
  d.fit.freezeFace(true);
  st.faceLook = '';
  await (async () => { document.querySelector<HTMLButtonElement>(`[data-look="${lookId}"]`)?.click(); })();
  await new Promise((r) => setTimeout(r, 1500));
  st.faceLook = '';
  await d.fit.setSkin(st.skin, null);
  d.setMotion('still');
  const ref = await frontFigure(file);
  const fh = ref.y1 - ref.y0;
  const report: Record<string, unknown> = { look: lookId, file };

  // ── face ──
  // the head: centre of the top rows of the figure; several crops until the face is found
  let hx = 0, hn = 0;
  for (let y = ref.y0; y < ref.y0 + fh * 0.08; y++) for (let x = ref.x0; x <= ref.x1; x++) if (ref.mask[y * ref.W + x]) { hx += x; hn++; }
  const fcx = hn ? hx / hn : (ref.x0 + ref.x1) / 2;
  let refFace: HTMLCanvasElement | null = null, rl: any = null;
  for (const [sc, dy] of [[0.16, -0.1], [0.2, -0.12], [0.13, -0.05], [0.24, -0.15], [0.11, 0]] as const) {
    const head = fh * sc;
    const c = snapshot(ref.full, fcx - head * 0.75, ref.y0 + head * dy, head * 1.5, head * 1.5, 384);
    const r = (await faceLandmarker()).detect(c)?.faceLandmarks?.[0];
    if (r) { refFace = c; rl = r; break; }
  }
  report.refFace = !!rl;
  if (rl && refFace) {
    const target = normalise(rl, 384, 384);
    setHelpersVisible(false);
    // landmark distance + a pull toward the neutral face (a 70 px face can't justify extreme sculpting)
    const reg = () => SCULPT.reduce((t, c) => t + (st.sculpt[c.id] ?? 0) ** 2, 0) * 0.00004;
    const faceLoss = async () => { d.fit.applyShapeOnly(); const s = await faceShot(); return s ? loss(normalise(s.lm, 384, 384), target) + reg() : 9; };
    const params = [
      ...SCULPT.filter((c) => c.face && !c.id.startsWith('ear') && c.id !== 'headFat').map((c) => ({ get: () => st.sculpt[c.id] ?? 0, set: (v: number) => { st.sculpt[c.id] = v; }, lo: -0.7, hi: 0.7 })),
    ];
    const before = await faceLoss();
    const after = await coordinateDescent(params, faceLoss, [0.3, 0.15, 0.08]);
    // then the face's own geometry, landmark by landmark
    d.fit.setLikeness(null);
    setHelpersVisible(false);
    const likeness = await fitLikeness(target);
    (report as any).__likeness = likeness;
    report.likenessVerts = likeness?.v.length ?? 0;
    report.faceLossAfterLikeness = +(await faceLoss()).toFixed(5);
    // eye colour from the reference irises
    const iris = pixel(refFace, rl[468]?.x ? rl[468].x * 384 : (rl[33].x + rl[133].x) * 192, rl[468]?.y ? rl[468].y * 384 : (rl[159].y + rl[145].y) * 192, 2);
    { const l = iris.getHSL({ h: 0, s: 0, l: 0 }).l; if (l > 0.03 && l < 0.45) { st.iris = `#${iris.clone().multiplyScalar(1.1).getHexString()}`; d.fit.applyIris?.(); } }
    report.faceLoss = [+before.toFixed(4), +after.toFixed(4)];
    // colour: cheeks and above the forehead, corrected through the render
    const refCheek = pixel(refFace, rl[205].x * 384, rl[205].y * 384, 4).lerp(pixel(refFace, rl[425].x * 384, rl[425].y * 384, 4), 0.5);
    const eyeD = Math.hypot((rl[263].x - rl[33].x) * 384, (rl[263].y - rl[33].y) * 384);
    const refHair = pixel(refFace, rl[10].x * 384, rl[10].y * 384 - eyeD * 0.35, 4);
    // skin tone straight from the photo's cheeks, kept in the human range (warm hue, not too pale or blue)
    const hsl = refCheek.getHSL({ h: 0, s: 0, l: 0 });
    if (hsl.h < 0.14 || hsl.h > 0.95) await d.fit.setSkin(`#${new THREE.Color().setHSL(Math.min(0.09, Math.max(0.02, hsl.h > 0.5 ? 0.03 : hsl.h)), Math.min(0.55, Math.max(0.25, hsl.s)), Math.min(0.8, Math.max(0.12, hsl.l))).getHexString()}`);
    const skinish = Math.abs(refHair.r - refCheek.r) + Math.abs(refHair.g - refCheek.g) + Math.abs(refHair.b - refCheek.b) < 0.12;
    if (!skinish && st.outfit.hair !== 'bald') st.outfit.hairColor = `#${refHair.clone().multiplyScalar(0.92).getHexString()}`;
    report.skin = st.skin; report.hairColor = st.outfit.hairColor;
    // ── the reference face's colouring onto the face vertices ──
    const tint = await transferFace(refFace, rl);
    if (tint) { report.faceTintVerts = tint.v.length; (report as any).__tint = tint; await d.fit.setSkin(st.skin, tint); }
    // face side-by-side, with the hair, brows and lashes back on
    setHelpersVisible(true);
    d.fit.redress(); await new Promise((r) => setTimeout(r, 500));
    if (tint) await d.fit.setSkin(st.skin, tint);
    const fs2 = await faceShot();
    if (fs2) {
      const pair = document.createElement('canvas'); pair.width = 768; pair.height = 384;
      const pg = pair.getContext('2d')!; pg.drawImage(refFace, 0, 0); pg.drawImage(fs2.c, 384, 0);
      const blob = await new Promise<Blob>((r2) => pair.toBlob((b) => r2(b!), 'image/jpeg', 0.9));
      await fetch(`/__bases/fit/${lookId}-face.jpg`, { method: 'POST', body: blob });
    }
  }

  // ── body: A-pose silhouette ──
  const refW = widths(ref.mask, ref.W, ref.x0, ref.x1, ref.y0, ref.y1);
  const pose = () => { d.poser.begin(); d.poser.relaxArms(1.15, 0.12); };
  const bodyLoss = async () => { d.fit.applyShapeOnly(); pose(); const s = await silhouette(); return s ? s.w.reduce((t, w, i) => t + (w - refW[i]) ** 2, 0) / refW.length : 9; };
  const bodyParams = [
    ...['mass', 'muscle', 'proportions'].map((k) => ({ get: () => st.sliders[k], set: (v: number) => { st.sliders[k] = v; }, lo: 0, hi: 1 })),
    ...['shoulders', 'chest', 'waist', 'hips', 'belly', 'thighs', 'neckWidth'].map((id) => ({ get: () => st.sculpt[id] ?? 0, set: (v: number) => { st.sculpt[id] = v; }, lo: -1, hi: 1 })),
  ];
  const b0 = await bodyLoss();
  const b1 = await coordinateDescent(bodyParams, bodyLoss, [0.25, 0.12, 0.06]);
  report.bodyLoss = [+b0.toFixed(5), +b1.toFixed(5)];
  report.refWidths = refW.map((w) => +w.toFixed(3));

  // ── result ──
  d.fit.redress();
  await new Promise((r) => setTimeout(r, 600));
  pose();
  d.fit.freezeFace(true);
  const cam = d.camera as THREE.PerspectiveCamera;
  cam.clearViewOffset(); cam.fov = 9; cam.updateProjectionMatrix(); d.controls.maxDistance = 100; d.controls.target.set(0, 0.9, 0); cam.position.set(0, 0.9, 13); d.controls.update();
  await raf();
  const src = canvas();
  const out = document.createElement('canvas'); out.width = 1000; out.height = 640;
  const g = out.getContext('2d')!; g.fillStyle = '#1a1a1a'; g.fillRect(0, 0, 1000, 640);
  const k = 600 / fh;
  g.drawImage(ref.full, ref.x0 - 20, ref.y0 - 10, ref.x1 - ref.x0 + 40, fh + 20, 20, 20, (ref.x1 - ref.x0 + 40) * k, (fh + 20) * k);
  const sh = src.height * 0.92;
  g.drawImage(src, (src.width - sh * 0.75) / 2, (src.height - sh) / 2, sh * 0.75, sh, 520, 20, 450, 600);
  g.fillStyle = '#fff'; g.font = '16px sans-serif'; g.fillText(`${lookId} — reference | avatar`, 20, 632);
  const blob = await new Promise<Blob>((r) => out.toBlob((b) => r(b!), 'image/jpeg', 0.9));
  await fetch(`/__bases/fit/${lookId}.jpg`, { method: 'POST', body: blob });
  const fit = { likeness: (report as any).__likeness, iris: st.iris, faceTint: (report as any).__tint, body: { ...st.sliders }, sculpt: Object.fromEntries(Object.entries(st.sculpt as Record<string, number>).filter(([, v]) => Math.abs(v) > 0.01).map(([k2, v]) => [k2, +v.toFixed(3)])), skin: st.skin, hairColor: st.outfit.hairColor };
  for (const k2 of Object.keys(fit.body)) fit.body[k2] = +(+fit.body[k2]).toFixed(3);
  delete (report as any).__tint; delete (report as any).__likeness;
  await fetch(`/__bases/fit/${lookId}.json`, { method: 'POST', body: JSON.stringify({ ...fit, report }, null, 1) });
  d.fit.freezeFace(false);
  return { ...report, fit };
}

(window as any).lookFitter = { fitLook };
export const __frontFigure = frontFigure;
