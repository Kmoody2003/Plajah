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
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
import { SCULPT } from '../../../playkit/avatar/sculpt';
import { REGION } from '../../../playkit/avatar/wardrobe/bodyMap';
import { skinTexelSampler } from '../../../playkit/avatar/skinMaterial';

const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
let landmarker: Promise<any> | null = null;
function faceLandmarker() {
  landmarker ??= (async () => {
    // the installed package (the CDN can be unreachable); its wasm served by the dev server
    const vision: any = await import('@mediapipe/tasks-vision').catch(() => import(/* @vite-ignore */ CDN));
    const fs = await vision.FilesetResolver.forVisionTasks('/node_modules/@mediapipe/tasks-vision/wasm');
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
  // canvas bytes are sRGB: decode them, or getHexString() (which encodes to sRGB) lightens every colour read here
  return new THREE.Color().setRGB(R / n / 255, G / n / 255, B / n / 255, THREE.SRGBColorSpace);
}

/** hair colour: a grid above the hairline, minus pixels like the backdrop or the skin, the darker half's mean
 *  (a single spot lands on a shine, on the forehead or on the backdrop) */
function hairColour(c: HTMLCanvasElement, x: number, y: number, eyeD: number, skin: THREE.Color): THREE.Color | null {
  const srgb = (k: THREE.Color) => { const o = { r: 0, g: 0, b: 0 }; k.getRGB(o, THREE.SRGBColorSpace); return o; };
  const dist = (a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }) => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b);
  const back = srgb(pixel(c, 6, 6, 5).lerp(pixel(c, c.width - 7, 6, 5), 0.5));
  const sk = srgb(skin);
  const hits: Array<{ r: number; g: number; b: number; l: number }> = [];
  for (let dy = 0.25; dy <= 0.75; dy += 0.1) for (let dx = -0.6; dx <= 0.6; dx += 0.2) {
    const py = y - eyeD * dy; if (py < 3) continue;
    const p = srgb(pixel(c, x + eyeD * dx, py, 2));
    if (dist(p, back) < 0.15 || dist(p, sk) < 0.15) continue;
    hits.push({ ...p, l: p.r * 0.3 + p.g * 0.59 + p.b * 0.11 });
  }
  if (hits.length < 4) return null;
  hits.sort((a, b) => a.l - b.l);
  const dark = hits.slice(0, Math.ceil(hits.length / 2));
  const m = dark.reduce((a, h) => ({ r: a.r + h.r / dark.length, g: a.g + h.g / dark.length, b: a.b + h.b / dark.length }), { r: 0, g: 0, b: 0 });
  return new THREE.Color().setRGB(m.r, m.g, m.b, THREE.SRGBColorSpace);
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
async function faceShot(distance = 0.9): Promise<{ c: HTMLCanvasElement; lm: any } | null> {
  const d = D(), cam = d.camera as THREE.PerspectiveCamera, ctl = d.controls;
  const y = d.headHeight() + 0.02;
  cam.clearViewOffset(); cam.fov = 20; cam.updateProjectionMatrix();
  ctl.target.set(0, y, 0.05); cam.position.set(0, y, distance); ctl.update();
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
async function fitLikeness(target: P2[], start?: Map<number, THREE.Vector3>): Promise<{ v: number[]; d: string; lm: number[] } | null> {
  const d = D(), map = d.fit.map;
  if (!map) return null;
  const body = map.body as THREE.SkinnedMesh, H = map.head;
  let acc = start ? new Map([...start].map(([k, v]) => [k, v.clone()])) : new Map<number, THREE.Vector3>();
  let best = acc, bestLoss = Infinity;
  if (start) { d.fit.setLikeness(encode(acc)); setHelpersVisible(false); await raf(); }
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
      cur.x = Math.max(-0.03, Math.min(0.03, cur.x + mx)); cur.y = Math.max(-0.03, Math.min(0.03, cur.y + my));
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
// ── likeness from a reconstructed head ──────────────────────────────────────────────────────────────────────────
/** render a mesh alone, straight on, and find its face landmarks; return them in 3D on the mesh */
async function landmarks3D(mesh: THREE.Mesh, centre: THREE.Vector3, size: number): Promise<Map<number, THREE.Vector3> | null> {
  const d = D(), scene = d.scene as THREE.Scene, cam = d.camera as THREE.PerspectiveCamera, ctl = d.controls;
  const hidden: THREE.Object3D[] = [];
  scene.children.forEach((o) => { if (o !== mesh && o.visible && !(o as THREE.Light).isLight) { o.visible = false; hidden.push(o); } });
  const wasVis = mesh.visible; mesh.visible = true;
  const bg = scene.background; scene.background = new THREE.Color(0x808080);
  cam.clearViewOffset(); cam.fov = 20; cam.updateProjectionMatrix();
  const dist = size / (2 * Math.tan((20 * Math.PI) / 360)) * 1.2;
  ctl.maxDistance = 100; ctl.target.copy(centre); cam.position.copy(centre).add(new THREE.Vector3(0, 0, dist)); ctl.update();
  await raf();
  const src = canvas();
  const s = Math.min(src.width, src.height);
  const ox = (src.width - s) / 2, oy = (src.height - s) / 2;
  const c = snapshot(src, ox, oy, s, s, 512);
  const r = (await faceLandmarker()).detect(c);
  scene.background = bg; hidden.forEach((o) => (o.visible = true)); mesh.visible = wasVis;
  const lm = r?.faceLandmarks?.[0];
  if (!lm) return null;
  const out = new Map<number, THREE.Vector3>();
  const rc = new THREE.Raycaster();
  (rc as any).firstHitOnly = true;
  for (let k = 0; k < lm.length; k++) {
    const px = ox + lm[k].x * s, py = oy + lm[k].y * s;
    rc.setFromCamera(new THREE.Vector2(px / src.width * 2 - 1, -(py / src.height * 2 - 1)), cam);
    const hit = rc.intersectObject(mesh, false)[0];
    if (hit) out.set(k, hit.point.clone());
  }
  return out;
}

/** similarity transform (scale, rotation, translation) taking points a onto b, least squares (Umeyama) */
function similarity(a: THREE.Vector3[], b: THREE.Vector3[]): THREE.Matrix4 {
  const n = a.length, ca = new THREE.Vector3(), cb = new THREE.Vector3();
  a.forEach((p) => ca.add(p)); b.forEach((p) => cb.add(p)); ca.divideScalar(n); cb.divideScalar(n);
  // covariance
  const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; let va = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i].clone().sub(ca), y = b[i].clone().sub(cb); va += x.lengthSq();
    const X = [x.x, x.y, x.z], Y = [y.x, y.y, y.z];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S[r][c] += Y[r] * X[c];
  }
  // rotation by Horn's quaternion method (largest eigenvector of the 4×4 N matrix, power iteration)
  const [[Sxx, Sxy, Sxz], [Syx, Syy, Syz], [Szx, Szy, Szz]] = [[S[0][0], S[0][1], S[0][2]], [S[1][0], S[1][1], S[1][2]], [S[2][0], S[2][1], S[2][2]]];
  // N built for rotating a → b: use the transpose convention
  const N = [
    [Sxx + Syy + Szz, Szy - Syz, Sxz - Szx, Syx - Sxy],
    [Szy - Syz, Sxx - Syy - Szz, Sxy + Syx, Szx + Sxz],
    [Sxz - Szx, Sxy + Syx, -Sxx + Syy - Szz, Syz + Szy],
    [Syx - Sxy, Szx + Sxz, Syz + Szy, -Sxx - Syy + Szz],
  ];
  const shift = 4 * Math.max(...N.flat().map(Math.abs));
  for (let i = 0; i < 4; i++) N[i][i] += shift;
  let q = [1, 0, 0, 0];
  for (let it = 0; it < 200; it++) { const nq = N.map((row) => row.reduce((t, v, j) => t + v * q[j], 0)); const l = Math.hypot(...nq); q = nq.map((v) => v / l); }
  const rot = new THREE.Quaternion(q[1], q[2], q[3], q[0]).normalize();
  let num = 0;
  for (let i = 0; i < n; i++) num += b[i].clone().sub(cb).dot(a[i].clone().sub(ca).applyQuaternion(rot));
  const sc = num / va;
  const t = cb.clone().sub(ca.clone().applyQuaternion(rot).multiplyScalar(sc));
  return new THREE.Matrix4().compose(t, rot, new THREE.Vector3(sc, sc, sc));
}

/**
 * Wrap our face onto the reconstructed head: align the head to ours by their face landmarks (scale, rotation, shift),
 * then move each face vertex along its normal to the head's surface (within 1.2 cm), easing off at the zone's edges,
 * around the eye and mouth openings (the eyeballs and teeth stay where they are), and where a beard adds volume.
 * Smoothed over the mesh; the result is the likeness blend shape.
 */
async function fitHead(lookId: string): Promise<{ depth: Map<number, THREE.Vector3>; align: string; hairShape?: { hair: string; v: number[]; t: string } } | null> {
  const d = D(), st = d.state, map = d.fit.map;
  if (!map) return null;
  const res = await fetch(`/__bases/heads/${lookId}.glb`);
  if (!res.ok) return null;
  const gltf = await new GLTFLoader().parseAsync(await res.arrayBuffer(), '');
  const geos: THREE.BufferGeometry[] = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o: any) => { if (o.isMesh) geos.push(o.geometry.clone().applyMatrix4(o.matrixWorld)); });
  if (!geos.length) return null;
  const hgeo = geos[0]; hgeo.computeVertexNormals();
  (hgeo as any).boundsTree = new MeshBVH(hgeo);
  // double-sided: rays cast from inside the head (outward to the hair, outward to a fuller face) must hit too
  const grey = new THREE.MeshStandardMaterial({ color: 0xb8a89a, roughness: 0.8, side: THREE.DoubleSide });
  const head = new THREE.Mesh(hgeo, grey); head.raycast = acceleratedRaycast as any;
  d.scene.add(head);
  // ours: a static copy of the shaped body (no skinning) for landmarks and rays
  const og = new THREE.BufferGeometry();
  og.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(map.pos), 3));
  og.setIndex(Array.from(map.index)); og.computeVertexNormals();
  (og as any).boundsTree = new MeshBVH(og);
  const ours = new THREE.Mesh(og, grey); ours.raycast = acceleratedRaycast as any;
  d.scene.add(ours);
  const H = map.head;
  try {
    hgeo.computeBoundingBox();
    const hb = hgeo.boundingBox!, hc = hb.getCenter(new THREE.Vector3()), hs = hb.getSize(new THREE.Vector3());
    // the head mesh's face fills its upper two thirds: frame there
    const lmH = await landmarks3D(head, new THREE.Vector3(hc.x, hc.y + hs.y * 0.05, hc.z), hs.y * 0.9);
    const ourCentre = new THREE.Vector3(H.centre.x, H.eyeL.y - 0.02, H.centre.z);
    const lmO = await landmarks3D(ours, ourCentre, 0.3);
    if (!lmH || !lmO) return null;
    // stable landmarks for the alignment: eye corners, brow line, nose bridge and tip, mouth corners, chin, cheeks
    const KEY = [33, 133, 362, 263, 70, 300, 168, 6, 1, 61, 291, 152, 234, 454, 10, 199, 13, 14, 105, 334];
    const A: THREE.Vector3[] = [], B: THREE.Vector3[] = [];
    for (const k of KEY) { const a = lmH.get(k), b = lmO.get(k); if (a && b) { A.push(a); B.push(b); } }
    if (A.length < 10) return null;
    const M = similarity(A, B);
    hgeo.applyMatrix4(M); hgeo.computeVertexNormals(); (hgeo as any).boundsTree = new MeshBVH(hgeo);
    // a check image: the aligned head (red, see-through) over ours, front and side
    {
      const scene = d.scene as THREE.Scene, cam = d.camera as THREE.PerspectiveCamera, ctl = d.controls;
      const hidden: THREE.Object3D[] = [];
      scene.children.forEach((o) => { if (o !== head && o !== ours && o.visible && !(o as THREE.Light).isLight) { o.visible = false; hidden.push(o); } });
      const red = new THREE.MeshBasicMaterial({ color: 0xff3040, transparent: true, opacity: 0.45, depthWrite: false });
      const prevMat = head.material; (head as THREE.Mesh).material = red as unknown as THREE.MeshStandardMaterial;
      const out = document.createElement('canvas'); out.width = 1024; out.height = 512;
      const og2 = out.getContext('2d')!;
      for (const [k, dir] of [[0, new THREE.Vector3(0, 0, 1)], [1, new THREE.Vector3(1, 0, 0)]] as const) {
        const c0 = new THREE.Vector3(H.centre.x, H.eyeL.y - 0.02, H.centre.z);
        cam.clearViewOffset(); cam.fov = 20; cam.updateProjectionMatrix();
        ctl.target.copy(c0); cam.position.copy(c0).addScaledVector(dir, 0.95); ctl.update();
        await raf();
        const src = canvas(), sz = Math.min(src.width, src.height);
        og2.drawImage(src, (src.width - sz) / 2, (src.height - sz) / 2, sz, sz, k * 512, 0, 512, 512);
      }
      head.material = prevMat; hidden.forEach((o) => (o.visible = true));
      const blob = await new Promise<Blob>((r2) => out.toBlob((b) => r2(b!), 'image/jpeg', 0.9));
      await fetch(`/__bases/fit/${lookId}-align.jpg`, { method: 'POST', body: blob });
    }
    // residual after alignment (metres)
    let rms = 0; A.forEach((a, i) => { rms += a.clone().applyMatrix4(M).distanceToSquared(B[i]); }); rms = Math.sqrt(rms / A.length);
    // wrap
    const beard = st.outfit.beard && st.outfit.beard !== 'none';
    const rc = new THREE.Raycaster(); (rc as any).firstHitOnly = true;
    const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    grey.side = THREE.FrontSide;          // the face wrap: never out into a beard or hair from inside
    const delta = new Map<number, THREE.Vector3>();
    const zoneW = new Map<number, number>();
    const p = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < map.count; i++) {
      const r = map.region[i];
      if (r !== REGION.skin && r !== REGION.lips) continue;
      p.set(map.pos[i * 3], map.pos[i * 3 + 1], map.pos[i * 3 + 2]);
      if (p.y < H.chinY - 0.05 || p.y > H.eyeL.y + 0.055) continue;
      if (p.z < H.centre.z - 0.07) continue;
      // the ears keep their own shape
      if (Math.abs(p.x - H.centre.x) > H.earX - 0.016 && p.y > H.mouthY - 0.01 && p.y < H.eyeL.y + 0.03 && p.z < H.centre.z + 0.01) continue;
      // zone weight: the face and its sides to the jaw corner, easing off toward the back of the jaw, the neck and the hairline
      const w = sm(H.centre.z - 0.07, H.centre.z - 0.03, p.z) * sm(H.chinY - 0.05, H.chinY - 0.03, p.y) * sm(H.eyeL.y + 0.055, H.eyeL.y + 0.035, p.y);
      if (w < 0.02) continue;
      zoneW.set(i, w);
      // eyelids and lips are not ray-cast (the head mesh's eyes and mouth are blobs): they're filled in below
      const de = Math.min(p.distanceTo(H.eyeL), p.distanceTo(H.eyeR));
      if (de < 0.022 || r === REGION.lips || Math.hypot((p.x - H.centre.x) / 1.4, p.y - H.mouthY) < 0.02) continue;
      n.set(map.normal[i * 3], map.normal[i * 3 + 1], map.normal[i * 3 + 2]).normalize();
      // the nearest point on the rebuilt head (all three directions: the real structure, not just depth)
      const cp = (hgeo as any).boundsTree.closestPointToPoint(p, {}) as { point: THREE.Vector3; distance: number } | null;
      if (!cp || cp.distance > 0.03) continue;
      const dv = cp.point.clone().sub(p);
      // a beard's volume is in the head mesh's jaw: don't grow the jaw outward under it
      if (beard && p.y < H.mouthY + 0.01 && dv.dot(n) > 0) dv.addScaledVector(n, -Math.min(dv.dot(n), 0.006));
      delta.set(i, dv);
    }
    // fill what wasn't measured (eyelids, lips, misses) from its neighbours, the measured part held fixed
    const adj: number[][] = Array.from({ length: map.count }, () => []);
    for (let k = 0; k < map.index.length; k += 3) for (let q = 0; q < 3; q++) { const a = map.index[k + q], b = map.index[k + (q + 1) % 3]; adj[a].push(b); adj[b].push(a); }
    const known = new Set(delta.keys());
    for (const i of zoneW.keys()) if (!delta.has(i)) delta.set(i, new THREE.Vector3());
    for (let it = 0; it < 60; it++) {
      for (const i of zoneW.keys()) {
        if (known.has(i)) continue;
        const avg = new THREE.Vector3(); let c = 0;
        for (const j of adj[i]) { const u = delta.get(j); if (u) { avg.add(u); c++; } }
        if (c) delta.get(i)!.copy(avg.divideScalar(c));
      }
    }
    // smooth everything a little (the head mesh is lumpy), then fade by the zone
    for (let it = 0; it < 5; it++) {
      const next = new Map<number, THREE.Vector3>();
      for (const [i, v] of delta) {
        const avg = v.clone(); let c = 1;
        for (const j of adj[i]) { const u = delta.get(j); if (u) { avg.add(u); c++; } }
        next.set(i, v.clone().multiplyScalar(0.5).addScaledVector(avg.divideScalar(c), 0.5));
      }
      for (const [i, v] of next) delta.set(i, v);
    }
    for (const [i, v] of delta) v.multiplyScalar(zoneW.get(i) ?? 0);
    // the whole shape is kept; the photo's landmarks refine it on top
    (window as any).__headFit = { eyes: (d.dresser as any)?.eyes?.length, eyeNames: [] as string[], rms: +rms.toFixed(4), scale: +new THREE.Vector3().setFromMatrixScale(M).x.toFixed(4), verts: delta.size };
    // ── hair volume: how far the rebuilt head stands out from our scalp, along its normals ──
    // (the alignment's own offset is taken out using the forehead just under the hairline, which is skin on both)
    let bias = 0, bn = 0;
    for (const [i, v] of delta) {
      const y = map.pos[i * 3 + 1];
      if (y > H.eyeL.y + 0.03 && y < H.eyeL.y + 0.05 && Math.abs(map.pos[i * 3] - H.centre.x) < 0.04) {
        n.set(map.normal[i * 3], map.normal[i * 3 + 1], map.normal[i * 3 + 2]).normalize(); bias += v.z * n.z; bn++;
      }
    }
    bias = bn ? bias / bn : 0;
    grey.side = THREE.DoubleSide;          // hair: from inside the scalp out to the hair's surface
    const hair = new Map<number, number>();
    for (let i = 0; i < map.count; i++) {
      if (map.region[i] !== REGION.scalp) continue;
      p.set(map.pos[i * 3], map.pos[i * 3 + 1], map.pos[i * 3 + 2]);
      n.set(map.normal[i * 3], map.normal[i * 3 + 1], map.normal[i * 3 + 2]).normalize();
      rc.set(p.clone().addScaledVector(n, -0.01), n); rc.far = 0.11;
      const h = rc.intersectObject(head, false)[0];
      hair.set(i, h ? Math.max(0, Math.min(0.1, h.distance - 0.01 - bias)) : 0);
    }
    for (let it = 0; it < 2; it++) {
      const next = new Map<number, number>();
      for (const [i, t] of hair) { let s2 = t * 2, c = 2; for (const j of adj[i]) { const u = hair.get(j); if (u !== undefined) { s2 += u; c++; } } next.set(i, s2 / c); }
      for (const [i, t] of next) hair.set(i, t);
    }
    const hv: number[] = [], hbytes: number[] = [];
    for (const [i, t] of hair) { hv.push(i); hbytes.push(Math.min(255, Math.round(t * 1000))); }
    let hstr = ''; for (const c of hbytes) hstr += String.fromCharCode(c);
    const hairShape = { hair: st.outfit.hair, v: hv, t: btoa(hstr) };
    const avg = [...hair.values()].reduce((a, b) => a + b, 0) / Math.max(1, hair.size);
    (window as any).__hairFit = { bias: +(bias * 1000).toFixed(1), meanMm: +(avg * 1000).toFixed(1), maxMm: +(Math.max(...hair.values()) * 1000).toFixed(1) };
    return { depth: delta, align: `${(rms * 1000).toFixed(1)} mm`, hairShape };
  } finally {
    d.scene.remove(head); d.scene.remove(ours);
  }
}

/** the same point stored twice (UV seams) must move together, or the mesh cracks */
let weldGroups: number[][] | null = null;
function weld(acc: Map<number, THREE.Vector3>): void {
  const map = D().fit.map;
  if (!weldGroups) {
    const byKey = new Map<string, number[]>();
    for (let i = 0; i < map.count; i++) {
      const k = `${Math.round(map.pos[i * 3] * 2e4)},${Math.round(map.pos[i * 3 + 1] * 2e4)},${Math.round(map.pos[i * 3 + 2] * 2e4)}`;
      (byKey.get(k) ?? byKey.set(k, []).get(k)!).push(i);
    }
    weldGroups = [...byKey.values()].filter((g) => g.length > 1);
  }
  for (const g of weldGroups) {
    const vs = g.map((i) => acc.get(i)).filter((v): v is THREE.Vector3 => !!v);
    if (!vs.length) continue;
    const m = vs.reduce((a, v) => a.add(v), new THREE.Vector3()).divideScalar(g.length);
    for (const i of g) acc.set(i, m.clone());
  }
}

function encode(acc: Map<number, THREE.Vector3>): { v: number[]; d: string } | null {
  weld(acc);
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

/** ArcFace cosine of the avatar's current face (helpers hidden) against the look's reference, or null without the server */
async function identityOf(lookId: string): Promise<number | null> {
  setHelpersVisible(false);
  const s = await faceShot(); if (!s) return null;
  try {
    const r = await fetch('http://127.0.0.1:51130/identity', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ look: lookId, image: s.c.toDataURL('image/jpeg', 0.92) }) });
    const j = await r.json();
    return typeof j.cos === 'number' ? j.cos : null;
  } catch { return null; }
}
async function identityTune(lookId: string, params: Array<{ get: () => number; set: (v: number) => void; lo: number; hi: number }>): Promise<number[] | null> {
  const d = D();
  const c0 = await identityOf(lookId);
  if (c0 == null) return null;
  const evalLoss = async () => { d.fit.applyShapeOnly(); const c = await identityOf(lookId); return c == null ? 9 : -c; };
  const best = await coordinateDescent(params, evalLoss, [0.35, 0.18, 0.09]);
  d.fit.applyShapeOnly();
  return [+c0.toFixed(3), +(-best).toFixed(3)];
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
  // the sharp copy (RealESRGAN x4, scripts/avatar/headCrops.py) when there is one
  try {
    const up = new Image(); up.src = `/__bases/heads/${lookId}-face.png`; await up.decode();
    const c = snapshot(up, -up.naturalWidth * 0.15, -up.naturalHeight * 0.15, up.naturalWidth * 1.3, up.naturalHeight * 1.3, 384);
    const r = (await faceLandmarker()).detect(c)?.faceLandmarks?.[0];
    if (r) { refFace = c; rl = r; }
  } catch { /* no sharp copy: crop the sheet */ }
  for (const [sc, dy] of (rl ? [] : [[0.16, -0.1], [0.2, -0.12], [0.13, -0.05], [0.24, -0.15], [0.11, 0]]) as Array<[number, number]>) {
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
    const reg = () => SCULPT.reduce((t, c) => t + (st.sculpt[c.id] ?? 0) ** 2, 0) * 0.00001;
    const faceLoss = async () => { d.fit.applyShapeOnly(); const s = await faceShot(); return s ? loss(normalise(s.lm, 384, 384), target) + reg() : 9; };
    const params = [
      ...SCULPT.filter((c) => c.face && !c.id.startsWith('ear') && c.id !== 'headFat').map((c) => ({ get: () => st.sculpt[c.id] ?? 0, set: (v: number) => { st.sculpt[c.id] = v; }, lo: -1, hi: 1 })),
    ];
    const before = await faceLoss();
    const after = await coordinateDescent(params, faceLoss, [0.3, 0.15, 0.08]);
    // then the face's own geometry, landmark by landmark
    d.fit.setLikeness(null);
    setHelpersVisible(false);
    // the reconstructed head (scripts/avatar/headMeshes.ts) when there is one, else landmarks alone
    // depth from the reconstructed head (scripts/avatar/headMeshes.ts), then the front proportions from the photo
    const head = await fitHead(lookId);
    const likeness = await fitLikeness(target, head?.depth);
    report.likenessFrom = head ? `head shape (align ${head.align}) + landmarks` : 'landmarks';
    (report as any).__hair = head?.hairShape ?? null;
    (report as any).__likeness = likeness;
    report.likenessVerts = likeness?.v.length ?? 0;
    report.faceLossAfterLikeness = +(await faceLoss()).toFixed(5);
    if ((report as any).__hair) d.fit.setHairShape((report as any).__hair);    // the measured hair goes on after the face is scored
    // eye colour from the reference irises
    // eye colour: the iris ring (between the pupil and the limbus, landmarks 468-477), both eyes; very dark irises are
    // kept dark (a near-black brown) instead of being skipped, which left the default colour on them
    const ring = (c0: number, rim: number[]) => rim.map((k) => pixel(refFace, (rl[c0].x * 0.4 + rl[k].x * 0.6) * 384, (rl[c0].y * 0.4 + rl[k].y * 0.6) * 384, 1));
    const iSamples = rl[477] ? [...ring(468, [469, 470, 471, 472]), ...ring(473, [474, 475, 476, 477])] : [pixel(refFace, (rl[33].x + rl[133].x) * 192, (rl[159].y + rl[145].y) * 192, 2)];
    const iris = iSamples.reduce((a, c) => a.add(c), new THREE.Color(0, 0, 0)).multiplyScalar(1 / iSamples.length);
    { const h = iris.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
      if (h.l < 0.5) { st.iris = `#${new THREE.Color().setHSL(h.h, Math.min(0.6, h.s), Math.max(0.07, h.l * 1.1), THREE.SRGBColorSpace).getHexString()}`; d.fit.applyIris?.(); } }
    report.faceLoss = [+before.toFixed(4), +after.toFixed(4)];
    // colour: cheeks and above the forehead, corrected through the render
    const refCheek = pixel(refFace, rl[205].x * 384, rl[205].y * 384, 4).lerp(pixel(refFace, rl[425].x * 384, rl[425].y * 384, 4), 0.5);
    const eyeD = Math.hypot((rl[263].x - rl[33].x) * 384, (rl[263].y - rl[33].y) * 384);
    const refHair = hairColour(refFace, rl[10].x * 384, rl[10].y * 384, eyeD, refCheek);
    // skin tone straight from the photo's cheeks, kept in the human range (warm hue, not too pale or blue); HSL in sRGB
    const hsl = refCheek.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
    if (hsl.h < 0.14 || hsl.h > 0.95) await d.fit.setSkin(`#${new THREE.Color().setHSL(Math.min(0.09, Math.max(0.02, hsl.h > 0.5 ? 0.03 : hsl.h)), Math.min(0.55, Math.max(0.25, hsl.s)), Math.min(0.8, Math.max(0.12, hsl.l)), THREE.SRGBColorSpace).getHexString()}`);
    if (refHair && st.outfit.hair !== 'bald') st.outfit.hairColor = `#${refHair.getHexString()}`;
    report.skin = st.skin; report.hairColor = st.outfit.hairColor;
    // ── the reference face's colouring onto the face vertices ──
    const tint = await transferFace(refFace, rl);
    if (tint) { report.faceTintVerts = tint.v.length; (report as any).__tint = tint; await d.fit.setSkin(st.skin, tint); }
    // the photo's cheeks are lit and the skin colour is albedo, and the skin shader (subsurface) renders more saturated
    // than its albedo: with the tint on, nudge the albedo's lightness, saturation and hue until the avatar's rendered
    // cheeks match the photo's. Damped steps in HSL (per-channel gains drift the hue green or purple).
    if (hsl.h < 0.14 || hsl.h > 0.95) {
      // the render answers steeply (albedo × tint × base, then the shader), so a fixed step overshoots back and forth:
      // each step's size halves when its direction flips, and the closest try is the one kept
      let gl = 0.8, gs = 0.7, sl = 0, ss = 0, best: { skin: string; err: number } | null = null;
      const R = refCheek.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
      const wrap = (x: number) => x - Math.round(x);
      for (let k = 0; k < 10; k++) {
        setHelpersVisible(false);
        const s = await faceShot(); if (!s) break;
        const av = pixel(s.c, s.lm[205].x * 384, s.lm[205].y * 384, 4).lerp(pixel(s.c, s.lm[425].x * 384, s.lm[425].y * 384, 4), 0.5);
        const A = av.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
        const dl = R.l / Math.max(0.02, A.l), ds = R.s / Math.max(0.02, A.s), dh = wrap(R.h - A.h);
        const err = Math.abs(Math.log(dl)) + 0.5 * Math.abs(Math.log(ds)) + 8 * Math.abs(dh);
        ((report as any).skinLoop ??= []).push(`${st.skin} → #${av.getHexString(THREE.SRGBColorSpace)} ${err.toFixed(3)}`);
        if (!best || err < best.err) best = { skin: st.skin, err };
        if (Math.abs(dl - 1) < 0.04 && Math.abs(ds - 1) < 0.08 && Math.abs(dh) < 0.008) break;
        if (sl && Math.sign(dl - 1) !== sl) gl *= 0.5;
        if (ss && Math.sign(ds - 1) !== ss) gs *= 0.5;
        sl = Math.sign(dl - 1); ss = Math.sign(ds - 1);
        const cur = new THREE.Color(st.skin).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
        const hue = Math.min(0.11, Math.max(0.01, (cur.h > 0.5 ? cur.h - 1 : cur.h) + dh * 0.6));   // skin hues: red-orange
        const next = new THREE.Color().setHSL(hue, Math.min(0.75, Math.max(0.15, cur.s * Math.pow(Math.max(0.6, Math.min(1.5, ds)), gs))),
          Math.min(0.88, Math.max(0.06, cur.l * Math.pow(Math.max(0.6, Math.min(1.6, dl)), gl))), THREE.SRGBColorSpace);
        await d.fit.setSkin(`#${next.getHexString()}`, tint ?? undefined);
      }
      if (best && best.skin !== st.skin) await d.fit.setSkin(best.skin, tint ?? undefined);
    }
    report.skin = st.skin;
    // ── identity (DEVELOPMENT ONLY): tune the face sculpt to raise the ArcFace cosine against the reference ──
    // scripts/avatar/identityServer.py on 127.0.0.1:51130; skipped when it isn't running. The likeness shape stays on.
    report.identity = await identityTune(lookId, params as any);
    // face side-by-side, with the hair, brows and lashes back on
    setHelpersVisible(true);
    d.fit.redress(); await new Promise((r) => setTimeout(r, 500));
    if (tint) await d.fit.setSkin(st.skin, tint);
    // pull back so the avatar's eyes are as far apart in the frame as the reference's
    const fs0 = await faceShot();
    const eyeRef = Math.hypot((rl[263].x - rl[33].x) * 384, (rl[263].y - rl[33].y) * 384);
    const eyeAv = fs0 ? Math.hypot((fs0.lm[263].x - fs0.lm[33].x) * 384, (fs0.lm[263].y - fs0.lm[33].y) * 384) : eyeRef;
    const fs2 = await faceShot(0.9 * eyeAv / eyeRef);
    if (fs2) {
      // same scale for both: the avatar's render scaled so its eyes are as far apart as the reference's, eyes level
      const pair = document.createElement('canvas'); pair.width = 768; pair.height = 384;
      const pg = pair.getContext('2d')!; pg.drawImage(refFace, 0, 0);
      const al2 = fs2.lm, eyeA = Math.hypot((al2[263].x - al2[33].x) * 384, (al2[263].y - al2[33].y) * 384);
      const eyeR = Math.hypot((rl[263].x - rl[33].x) * 384, (rl[263].y - rl[33].y) * 384);
      const k = eyeR / eyeA, amx = (al2[33].x + al2[263].x) * 192, amy = (al2[33].y + al2[263].y) * 192, rmx = (rl[33].x + rl[263].x) * 192, rmy = (rl[33].y + rl[263].y) * 192;
      pg.save(); pg.beginPath(); pg.rect(384, 0, 384, 384); pg.clip();
      pg.fillStyle = '#000'; pg.fillRect(384, 0, 384, 384);
      pg.drawImage(fs2.c, 384 + rmx - amx * k, rmy - amy * k, 384 * k, 384 * k);
      pg.restore();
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

  // ── proof: the geometry alone (grey clay, no skin, no hair), front and three-quarter ──
  {
    const scene = d.scene as THREE.Scene, cam = d.camera as THREE.PerspectiveCamera, ctl = d.controls, H = d.fit.map.head;
    setHelpersVisible(false);
    scene.overrideMaterial = new THREE.MeshStandardMaterial({ color: 0xc8c0b8, roughness: 0.7 });
    const out = document.createElement('canvas'); out.width = 768; out.height = 384;
    const og = out.getContext('2d')!;
    const c0 = new THREE.Vector3(0, H.eyeL.y - 0.03, H.centre.z);
    for (const [k, dir] of [[0, new THREE.Vector3(0, 0, 1)], [1, new THREE.Vector3(0.75, 0, 0.66).normalize()]] as const) {
      cam.clearViewOffset(); cam.fov = 20; cam.updateProjectionMatrix();
      ctl.target.copy(c0); cam.position.copy(c0).addScaledVector(dir, 0.85); ctl.update();
      await raf();
      const src = canvas(), sz = Math.min(src.width, src.height) * 0.7;
      og.drawImage(src, (src.width - sz) / 2, (src.height - sz) / 2, sz, sz, k * 384, 0, 384, 384);
    }
    scene.overrideMaterial = null;
    setHelpersVisible(true);
    const blob = await new Promise<Blob>((r) => out.toBlob((b) => r(b!), 'image/jpeg', 0.9));
    await fetch(`/__bases/fit/${lookId}-geo.jpg`, { method: 'POST', body: blob });
  }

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
  const fit = { hairShape: (report as any).__hair, likeness: (report as any).__likeness, iris: st.iris, faceTint: (report as any).__tint, body: { ...st.sliders }, sculpt: Object.fromEntries(Object.entries(st.sculpt as Record<string, number>).filter(([, v]) => Math.abs(v) > 0.01).map(([k2, v]) => [k2, +v.toFixed(3)])), skin: st.skin, hairColor: st.outfit.hairColor };
  for (const k2 of Object.keys(fit.body)) fit.body[k2] = +(+fit.body[k2]).toFixed(3);
  delete (report as any).__tint; delete (report as any).__likeness; delete (report as any).__hair;
  await fetch(`/__bases/fit/${lookId}.json`, { method: 'POST', body: JSON.stringify({ ...fit, report }, null, 1) });
  d.fit.freezeFace(false);
  return { ...report, fit };
}

(window as any).lookFitter = { fitLook };
export const __frontFigure = frontFigure;
