/**
 * skinMaterial.ts — photographic skin for avatars on the Plajah body contract.
 *
 * The base is one of MakeHuman's CC0 skin textures (young / middle-aged / old × three ancestries × male / female),
 * painted for this exact UV layout: pores, stubble shading, lip colour, knuckles and nails, creases. The one nearest
 * the body (age, body type, the strongest appearance blend) is picked; the chosen skin tone is reached by scaling the
 * texture per vertex (keeping all its detail); teeth and tongue get their own colour by dividing out the texel under
 * them. A tiled pore normal map, a warm sheen standing in for light scattered under the skin, and skin-like roughness
 * and specular finish it. Works on WebGL and WebGPU (plain MeshPhysicalMaterial).
 */
import * as THREE from 'three';
import { evenForehead } from './foreheadEven';
import { faceDetail } from './faceDetail';
import { faceFade } from './faceFade';
import { REGION, type BodyMap } from './wardrobe/bodyMap';
import { headRefineOf } from './headRefine';
import { spreadToAppended } from '../head/refineBody';

export const SKIN_BASE_URL = '/games/apex/avatar/skins/';

export function skinTextureName(sliders: Record<string, number>, tone: string | null = null): string {
  const age = sliders.age ?? 28, sex = sliders.sex ?? 0.5;
  const a = sliders.blendA ?? 1 / 3, b = sliders.blendB ?? 1 / 3, c = sliders.blendC ?? 1 / 3;
  let anc = a >= b && a >= c ? 'african' : b >= c ? 'asian' : 'caucasian';
  // blends left even: the closest texture to the chosen tone (less tinting = more of the photograph survives)
  if (Math.max(a, b, c) - Math.min(a, b, c) < 0.08 && tone) {
    // (as the eye sees it: in linear light a mid brown is 0.19, and got the darkest photograph pulled up three times over, blotches and all)
    const l = new THREE.Color(tone).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace).l;
    anc = l < 0.36 ? 'african' : l < 0.62 ? 'asian' : 'caucasian';
  }
  const band = age < 36 ? 'young' : age < 58 ? 'middleage' : 'old';
  return `${band}_${anc}_${sex < 0.5 ? 'female' : 'male'}`;
}

interface Loaded { tex: THREE.Texture; pixels: Uint8ClampedArray; size: number; avg: THREE.Color }
const cache = new Map<string, Promise<Loaded>>();

function load(url: string): Promise<Loaded> {
  let p = cache.get(url);
  if (!p) {
    p = new THREE.TextureLoader().loadAsync(url).then((tex) => {
      tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.anisotropy = 8;
      // a 512² copy to sample from (tone, teeth, tongue)
      const size = 512, c = document.createElement('canvas'); c.width = c.height = size;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(tex.image as CanvasImageSource, 0, 0, size, size);
      const pixels = g.getImageData(0, 0, size, size).data;
      // the skin's own tone: the middle of the chest / belly island (MakeHuman layout: torso front, left half)
      const avg = new THREE.Color(0, 0, 0); let n = 0;
      for (let y = Math.round(size * 0.3); y < size * 0.45; y += 2) for (let x = Math.round(size * 0.3); x < size * 0.45; x += 2) {
        const i = (y * size + x) * 4; avg.r += pixels[i]; avg.g += pixels[i + 1]; avg.b += pixels[i + 2]; n++;
      }
      avg.setRGB(avg.r / n / 255, avg.g / n / 255, avg.b / n / 255, THREE.SRGBColorSpace);
      return { tex, pixels, size, avg };
    });
    cache.set(url, p);
  }
  return p;
}

let poreMap: THREE.CanvasTexture | null = null;
/** Dual-frequency 1024² skin micro-pore & fine dermal grain normal map (WebGL + WebGPU parity) */
function pores(): THREE.CanvasTexture {
  if (poreMap) return poreMap;
  const N = 1024, h = new Float32Array(N * N);
  let s = 3; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  // Primary dermal pores (~9000 subtle varied depressions)
  for (let i = 0; i < 9000; i++) {
    const cx = rnd() * N, cy = rnd() * N, r = 1.0 + rnd() * 2.2, d = 0.55 + rnd() * 0.65;
    for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
      const k = Math.hypot(x - cx, y - cy) / r; if (k >= 1) continue;
      h[((y + N) % N) * N + ((x + N) % N)] -= d * (1 - k * k);
    }
  }
  // Fine micro-creases & Langer skin-tension striations
  for (let i = 0; i < 420; i++) {
    let x = rnd() * N, y = rnd() * N; const a0 = rnd() * Math.PI, len = 28 + rnd() * 88;
    for (let t = 0; t < len; t++) { const a = a0 + Math.sin(t * 0.12) * 0.28; x += Math.cos(a); y += Math.sin(a); h[((Math.round(y) % N + N) % N) * N + ((Math.round(x) % N + N) % N)] -= 0.42; }
  }
  for (let i = 0; i < N * N; i++) h[i] += (rnd() - 0.5) * 0.22;   // subtle high-frequency dermal grain
  const c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d')!, img = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const hx = h[y * N + ((x + 1) % N)] - h[y * N + ((x - 1 + N) % N)], hy = h[((y + 1) % N) * N + x] - h[((y - 1 + N) % N) * N + x];
    const nx = -hx * 0.62, ny = -hy * 0.62, nz = 1, l = Math.hypot(nx, ny, nz);
    const i = (y * N + x) * 4;
    img.data[i] = Math.round((nx / l * 0.5 + 0.5) * 255); img.data[i + 1] = Math.round((ny / l * 0.5 + 0.5) * 255); img.data[i + 2] = Math.round((nz / l * 0.5 + 0.5) * 255); img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  poreMap = new THREE.CanvasTexture(c);
  poreMap.wrapS = poreMap.wrapT = THREE.RepeatWrapping; poreMap.repeat.set(22, 22); poreMap.colorSpace = THREE.NoColorSpace;
  return poreMap;
}

/**
 * Put the photographic skin on the body (async: the texture loads). `tone` is the chosen skin tone, or null to keep
 * the texture's own. Safe to call again after re-dressing (it repaints the vertex colours).
 */
/** A face tint fitted to a reference photo (lookFitter): body vertex ids and an rgb multiplier each (byte/128). */
export interface FaceTint { v: number[]; c: string }

export function decodeFaceTint(t: FaceTint): Map<number, [number, number, number]> {
  const bin = atob(t.c), out = new Map<number, [number, number, number]>();
  t.v.forEach((vi, k) => out.set(vi, [bin.charCodeAt(k * 3) / 128, bin.charCodeAt(k * 3 + 1) / 128, bin.charCodeAt(k * 3 + 2) / 128]));
  return out;
}

/** the base skin texture's colour under each vertex (the loaded texture, 512² copy), for the fitter */
export async function skinTexelSampler(sliders: Record<string, number>, tone: string | null, baseUrl = SKIN_BASE_URL) {
  const L = await load(`${baseUrl}${skinTextureName(sliders, tone)}.jpg`);
  return (u: number, v: number) => {
    const x = Math.min(L.size - 1, Math.max(0, Math.round(u * (L.size - 1)))), y = Math.min(L.size - 1, Math.max(0, Math.round(v * (L.size - 1))));
    const p = (y * L.size + x) * 4;
    return new THREE.Color().setRGB(L.pixels[p] / 255, L.pixels[p + 1] / 255, L.pixels[p + 2] / 255, THREE.SRGBColorSpace);
  };
}

/** A head's own skin picture (scripts/avatar/turntableTexture.py): the file, and the part of the UV square it covers. */
export interface HeadSkin { tex: string; rect: [number, number, number, number]; sclera?: string; paintedScalp?: boolean }
export const HEAD_BASE_URL = '/games/apex/avatar/heads/';

const projectedNormals = new WeakMap<THREE.Material, { texture: {value:THREE.DataTexture|null}; rect:{value:THREE.Vector4} }>();
interface HeadLoaded { detail?: THREE.DataTexture; tex: THREE.CanvasTexture; alpha: Uint8ClampedArray; size: number }
const headCache = new Map<string, Promise<HeadLoaded>>();
/** The body's skin picture with a head's own picture laid over its place (the picture's alpha fades it out at the neck). */
function withHead(base: Loaded, baseKey: string, head: HeadSkin, headUrl: string, scale?: THREE.Color | null): Promise<HeadLoaded> {
  const sKey = scale ? `${scale.r.toFixed(2)},${scale.g.toFixed(2)},${scale.b.toFixed(2)}` : '1,1,1';
  const key = `${baseKey}|${sKey}|${headUrl.length > 160 ? `${headUrl.slice(0, 64)}:${headUrl.length}:${headUrl.slice(-32)}` : headUrl}`;
  let p = headCache.get(key);
  if (!p) {
    // Keep live projected data-URL cache bounded
    if (headCache.size > 6) {
      for (const k of headCache.keys()) {
        if (k.includes('data:')) { headCache.delete(k); break; }
      }
    }
    p = new Promise<HTMLImageElement>((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error(`head skin ${headUrl.slice(0, 80)}`)); im.src = headUrl; }).then((im) => {
      const [u0, v0, u1, v1] = head.rect;
      // 1024² for live data-URL head projections (4× faster compositing during <6s extraction); 2048² for baked production heads
      const N = headUrl.startsWith('data:') && im.width <= 512 ? 1024 : 2048;
      const c = document.createElement('canvas'); c.width = c.height = N;
      const g = c.getContext('2d', { willReadFrequently: true })!;   // it is read back whole below: from the graphics card that waits for the frame, 1-2 s a head in a busy game
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(base.tex.image as CanvasImageSource, 0, 0, N, N);
      // Sample the projected face's clean cheek/jaw perimeter vs the ACTUAL underlying base head/neck skin pixels
      // at those exact same UV coordinates! Because MakeHuman's base head/neck island is naturally darker & redder
      // than its chest (`L.avg`), computing this exact per-channel `neckCorr` eliminates the ΔE 16 face-to-neck seam
      // across EVERY skin tone on both WebGL and WebGPU!
      let sr = scale ? Math.pow(Math.max(0.01, scale.r), 1 / 2.2) : 1;
      let sg = scale ? Math.pow(Math.max(0.01, scale.g), 1 / 2.2) : 1;
      let sb = scale ? Math.pow(Math.max(0.01, scale.b), 1 / 2.2) : 1;
      let targetSkinR = 185, targetSkinG = 142, targetSkinB = 122;
      {
        const S = 128;
        const imCv = document.createElement('canvas'); imCv.width = imCv.height = S;
        const imgG = imCv.getContext('2d', { willReadFrequently: true })!;
        imgG.drawImage(im, 0, 0, S, S);
        const imPx = imgG.getImageData(0, 0, S, S).data;
        const bCv = document.createElement('canvas'); bCv.width = bCv.height = S;
        const bG = bCv.getContext('2d', { willReadFrequently: true })!;
        bG.drawImage(
          base.tex.image as CanvasImageSource,
          u0 * (base.tex.image as HTMLImageElement).width,
          v0 * (base.tex.image as HTMLImageElement).height,
          (u1 - u0) * (base.tex.image as HTMLImageElement).width,
          (v1 - v0) * (base.tex.image as HTMLImageElement).height,
          0, 0, S, S,
        );
        const bPx = bG.getImageData(0, 0, S, S).data;
        let ir = 0, ig = 0, ib = 0, br = 0, bg = 0, bb = 0, cnt = 0;
        for (let i = 0; i < S * S; i++) {
          const o = i * 4;
          const a = imPx[o + 3];
          // Sample ONLY clean outer cheek/jaw transition ring (`alpha 75..225`), skipping dark brows/eyes/lips!
          if (a < 75 || a > 225) continue;
          const pr = imPx[o], pg = imPx[o + 1], pb = imPx[o + 2];
          const pLum = 0.299 * pr + 0.587 * pg + 0.114 * pb;
          if (pLum < 68 || pLum > 238) continue;
          const qr = Math.min(255, bPx[o] * sr), qg = Math.min(255, bPx[o + 1] * sg), qb = Math.min(255, bPx[o + 2] * sb);
          const qLum = 0.299 * qr + 0.587 * qg + 0.114 * qb;
          if (qLum < 45) continue;
          ir += pr; ig += pg; ib += pb;
          br += qr; bg += qg; bb += qb;
          cnt++;
        }
        if (cnt >= 32) {
          targetSkinR = ir / cnt; targetSkinG = ig / cnt; targetSkinB = ib / cnt;
          const corrR = Math.max(0.72, Math.min(1.42, targetSkinR / Math.max(24, br / cnt)));
          const corrG = Math.max(0.72, Math.min(1.42, targetSkinG / Math.max(24, bg / cnt)));
          const corrB = Math.max(0.72, Math.min(1.42, targetSkinB / Math.max(24, bb / cnt)));
          // Harmonize the base skin smoothly to match the projected face's exact jaw/neck tone (`92%` strength!)
          sr *= 0.08 + 0.92 * corrR;
          sg *= 0.08 + 0.92 * corrG;
          sb *= 0.08 + 0.92 * corrB;
        }
      }
      // Pre-tint the ENTIRE base skin canvas cleanly AND soften MakeHuman's painted dark temple-stubble noise
      // on `REGION.scalp` (`u ∈ [0.64, 0.90], v ∈ [0.20, 0.84]`) when real 3D hair cards are active (`!paintedScalp`).
      const cleanScalpNoise = !head.paintedScalp;
      const needTint = Math.abs(sr - 1) > 0.012 || Math.abs(sg - 1) > 0.012 || Math.abs(sb - 1) > 0.012;
      if (needTint || cleanScalpNoise) {
        const full = g.getImageData(0, 0, N, N);
        const pd = full.data;
        const targetLum = 0.299 * targetSkinR + 0.587 * targetSkinG + 0.114 * targetSkinB;
        // Clean MakeHuman's scalp & pre-ear sideburn stubble (`u 0.65..0.91, v 0.18..0.86`) cleanly toward temple skin,
        // staying strictly clear of facial eyebrows/eyes/lips (`u < 0.65`)!
        const scU0 = Math.floor(0.65 * N), scU1 = Math.ceil(0.91 * N);
        const scV0 = Math.floor(0.18 * N), scV1 = Math.ceil(0.86 * N);
        const sm = (a: number, b: number, x: number) => {
          const t = Math.max(0, Math.min(1, (x - a) / Math.max(1e-5, b - a)));
          return t * t * (3 - 2 * t);
        };
        for (let py = 0; py < N; py++) {
          const inScalpV = cleanScalpNoise && py >= scV0 && py <= scV1;
          const rowOff = py * N;
          for (let px = 0; px < N; px++) {
            const o = (rowOff + px) * 4;
            let r = Math.min(255, pd[o] * sr);
            let grn = Math.min(255, pd[o + 1] * sg);
            let b = Math.min(255, pd[o + 2] * sb);
            if (inScalpV && px >= scU0 && px <= scU1) {
              const lum = 0.299 * r + 0.587 * grn + 0.114 * b;
              // Erase MakeHuman's grainy painted sideburn & buzzcut stubble toward clean cheek/temple skin!
              if (lum < targetLum * 0.92) {
                const edgeFade = sm(scU0, scU0 + Math.floor(0.025 * N), px);
                const lift = sm(targetLum * 0.92, targetLum * 0.54, lum) * 0.94 * edgeFade;
                r = r + (targetSkinR * 0.95 - r) * lift;
                grn = grn + (targetSkinG * 0.95 - grn) * lift;
                b = b + (targetSkinB * 0.95 - b) * lift;
              }
            }
            pd[o] = Math.round(r);
            pd[o + 1] = Math.round(grn);
            pd[o + 2] = Math.round(b);
          }
        }
        g.putImageData(full, 0, 0);
      }
      let face: CanvasImageSource = im;
      if (!head.paintedScalp) {                                        // the photographed hair is not worn: neither is its shadow
        const own = document.createElement('canvas'); own.width = im.width; own.height = im.height; const go = own.getContext('2d', { willReadFrequently: true })!;
        go.drawImage(im, 0, 0); const all = go.getImageData(0, 0, im.width, im.height); evenForehead(all.data, im.width, im.height, head.rect); go.putImageData(all, 0, 0); face = own;
      }
      g.drawImage(face, u0 * N, v0 * N, (u1 - u0) * N, (v1 - v0) * N);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.anisotropy = 8;
      // how much of the head picture is at each place (512² over the whole UV square), for the vertex colours
      const size = 512, a = document.createElement('canvas'); a.width = a.height = size;
      const ga = a.getContext('2d', { willReadFrequently: true })!;
      ga.drawImage(im, u0 * size, v0 * size, (u1 - u0) * size, (v1 - v0) * size);
      const px = ga.getImageData(0, 0, size, size).data, alpha = new Uint8ClampedArray(size * size);
      for (let i = 0; i < alpha.length; i++) alpha[i] = px[i * 4 + 3];
      let detail: THREE.DataTexture | undefined;
      if (headUrl.startsWith('data:image/png') && im.width > 512) {
        // Keep the residual in face UVs, independent of the tiled pore normal map.
        const side=Math.min(1024,im.width);
        a.width=a.height=side;
        ga.drawImage(im,0,0,side,side);
        const {normals}=faceDetail(ga.getImageData(0,0,side,side).data,side,side);
        detail=new THREE.DataTexture(new Uint8Array(normals.buffer),side,side);
        detail.magFilter=THREE.LinearFilter;
        detail.minFilter=THREE.LinearMipmapLinearFilter;
        detail.generateMipmaps=true;
        detail.needsUpdate=true;
      }
      return { tex, alpha, size, detail };
    });
    headCache.set(key, p);
  }
  return p;
}

/**
 * Teeth. The kit's teeth are two plain bands (upper and lower arch); what makes them teeth is drawn in the skin's
 * shader from where a point lies on its arch: millimetres round the arch from the midline, and how far from the root
 * (0) to the biting edge (1). Each tooth at its own width with the dark between them opening toward the edge, the gum
 * and its scalloped margin, enamel warmer at the neck and thinner at the edge, the arch falling into the mouth's dark
 * at the molars, and a wet surface.
 */
const TOOTH_MM = { upper: [8.6, 6.6, 7.6, 7.0, 6.8, 10.2, 9.6], lower: [5.4, 5.9, 6.9, 7.0, 7.2, 11.0, 10.4] };
function toothCoords(map: BodyMap, uv?: { getX(i: number): number; getY(i: number): number }): Float32Array | null {
  const out = new Float32Array(map.count * 3), ids: number[] = [];
  for (let i = 0; i < map.count; i++) if (map.region[i] === REGION.teeth) ids.push(i);
  if (!ids.length) return null;
  // the two arches are separate pieces
  const par = new Map<number, number>(ids.map((i) => [i, i]));
  const find = (a: number): number => { let r = a; while (par.get(r) !== r) r = par.get(r)!; par.set(a, r); return r; };
  for (let t = 0; t + 2 < map.index.length; t += 3) {
    const a = map.index[t], b = map.index[t + 1], c = map.index[t + 2];
    if (par.has(a) && par.has(b) && par.has(c)) { par.set(find(a), find(b)); par.set(find(b), find(c)); }
  }
  const pieces = new Map<number, number[]>();
  for (const i of ids) { const r = find(i); if (!pieces.has(r)) pieces.set(r, []); pieces.get(r)!.push(i); }
  const arches = [...pieces.values()].filter((m) => m.length > 8).map((m) => ({ m, y: m.reduce((s, i) => s + map.pos[i * 3 + 1], 0) / m.length })).sort((a, b) => b.y - a.y);
  arches.forEach(({ m }, k) => {
    let a = 0, z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity, cx = 0;
    for (const i of m) cx += map.pos[i * 3] / m.length;
    for (const i of m) { a = Math.max(a, Math.abs(map.pos[i * 3] - cx)); z0 = Math.min(z0, map.pos[i * 3 + 2]); z1 = Math.max(z1, map.pos[i * 3 + 2]); y0 = Math.min(y0, map.pos[i * 3 + 1]); y1 = Math.max(y1, map.pos[i * 3 + 1]); }
    const b = Math.max(1e-4, z1 - z0), upper = k === 0;
    for (const i of m) {
      const x = map.pos[i * 3] - cx, th = Math.atan2(Math.abs(x) / a, (map.pos[i * 3 + 2] - z0) / b);
      let len = 0; const N = 24;                                      // the arch as half an ellipse: length round it from the front
      for (let j = 0; j < N; j++) { const t = (j + 0.5) / N * th; len += Math.hypot(a * Math.cos(t), b * Math.sin(t)) * th / N; }
      out[i * 3] = Math.sign(x) * len * 1000;
      out[i * 3 + 1] = upper ? (y1 - map.pos[i * 3 + 1]) / (y1 - y0) : (map.pos[i * 3 + 1] - y0) / (y1 - y0);
      out[i * 3 + 2] = upper ? 1 : 2;
    }
  });
  // the tongue (3; seated by mouthSeat.ts) and the lining of the mouth (4: its own island in the picture, bottom right), with how many mm each point lies behind the lips
  let lips = -Infinity, low = Infinity; for (let i = 0; i < map.count; i++) if (map.region[i] === REGION.lips) { lips = Math.max(lips, map.pos[i * 3 + 2]); low = Math.min(low, map.pos[i * 3 + 1]); }
  for (let i = 0; i < map.count; i++) {
    const r = map.region[i], tongue = r === REGION.tongue;
    if (!tongue && (!uv || r === REGION.teeth || r === REGION.hand || r === REGION.lips || uv.getX(i) < 0.745 || uv.getY(i) < 0.845 || map.pos[i * 3 + 1] < low - 0.08)) continue;
    out[i * 3] = Math.max(0, lips - map.pos[i * 3 + 2]) * 1000; out[i * 3 + 1] = 0; out[i * 3 + 2] = tongue ? 3 : 4;
  }
  return out;
}
/**
 * Expression wrinkles. Skin folds where the face's muscles gather it: lines across the forehead when the brows go
 * up, the two between the brows in a frown, the fan at the eye's outer corner in a squint or a smile, the fold from
 * the nose's wing to the mouth's corner. They are drawn in the skin's shader as creases in the surface (the light
 * catches them; nothing is moved), each as deep as its muscles are pulling — faceDriver.ts writes those six amounts
 * to the material's `userData.wrinkle` every frame.
 *
 * Where a point is on the face: x in half eye-distances from the midline (the eyes at ±1), y in eye-to-mouth
 * heights from the eye line (the mouth at −1), and whether it is on the head at all.
 */
export const WRINKLES = ['browRaise', 'frown', 'crowLeft', 'crowRight', 'foldLeft', 'foldRight'] as const;
function faceCoords(map: BodyMap): { face: Float32Array; mm: [number, number] } {
  const h = map.head, midX = (h.eyeL.x + h.eyeR.x) / 2, eyeY = (h.eyeL.y + h.eyeR.y) / 2;
  const half = Math.max(0.01, Math.abs(h.eyeL.x - h.eyeR.x) / 2), tall = Math.max(0.02, eyeY - h.mouthY);
  const face = new Float32Array(map.count * 3);
  for (let i = 0; i < map.count; i++) {
    const x = map.pos[i * 3], y = map.pos[i * 3 + 1], r = map.region[i];
    face[i * 3] = (x - midX) / half; face[i * 3 + 1] = (y - eyeY) / tall;
    face[i * 3 + 2] = Math.abs(x - midX) < half * 4 && r !== REGION.teeth && r !== REGION.tongue ? faceFade(y - h.chinY, map.pos[i * 3 + 2] - h.centre.z) : 0;
  }
  return { face, mm: [half * 1000, tall * 1000] };
}
/**
 * Flesh under the skin. Light does not stop at the skin's surface: it goes in, scatters through the flesh (red the
 * furthest) and comes out a little way off, so the edge of a shadow on a face is soft and warm, and thin parts — the
 * ears, the nose's wings — glow when lit from behind. The shader does both per light: a wrapped, red-leaning band
 * past the shadow's edge, and light let through where the flesh is thin (`thin`, below).
 *
 * Blood. Skin's colour is partly the blood under it, and that moves: a face flushes in anger or effort and goes pale
 * in fear, and where muscles bunch the skin up (the cheeks in a smile, between the brows in a frown) it reddens.
 * faceDriver.ts writes the flush (−1 pale … +1 flushed) to the material's `userData.blood`; the bunching follows the
 * same six amounts the wrinkles use.
 *
 * How thin the flesh is at each vertex of the head, 0…1: how far the point stands proud of the smoothed surface
 * (ears, nose, lips stand out; the skull does not).
 */
function thinness(map: BodyMap): Float32Array {
  const thin = new Float32Array(map.count), h = map.head, low = h.chinY - 0.03;
  const id = new Int32Array(map.count).fill(-1), key = new Map<string, number>(), P: number[] = [];
  for (let i = 0; i < map.count; i++) {
    if (map.pos[i * 3 + 1] < low || map.region[i] === REGION.teeth || map.region[i] === REGION.tongue) continue;
    const k = `${Math.round(map.pos[i * 3] * 2e4)},${Math.round(map.pos[i * 3 + 1] * 2e4)},${Math.round(map.pos[i * 3 + 2] * 2e4)}`;
    let j = key.get(k);
    if (j === undefined) { j = P.length / 3; key.set(k, j); P.push(map.pos[i * 3], map.pos[i * 3 + 1], map.pos[i * 3 + 2]); }
    id[i] = j;
  }
  const n = P.length / 3, edges: number[] = [], deg = new Float32Array(n);
  for (let t = 0; t + 2 < map.index.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = id[map.index[t + e]], b = id[map.index[t + (e + 1) % 3]];
    if (a >= 0 && b >= 0 && a !== b) { edges.push(a, b); deg[a]++; deg[b]++; }
  }
  let S = Float32Array.from(P), acc = new Float32Array(n * 3);
  for (let it = 0; it < 24; it++) {
    acc.fill(0);
    for (let e = 0; e < edges.length; e += 2) { const a = edges[e] * 3, b = edges[e + 1] * 3; for (let c = 0; c < 3; c++) { acc[a + c] += S[b + c]; acc[b + c] += S[a + c]; } }
    for (let v = 0; v < n; v++) if (deg[v] > 0) for (let c = 0; c < 3; c++) acc[v * 3 + c] = 0.5 * S[v * 3 + c] + 0.5 * acc[v * 3 + c] / deg[v]; else for (let c = 0; c < 3; c++) acc[v * 3 + c] = S[v * 3 + c];
    [S, acc] = [acc, S];
  }
  for (let i = 0; i < map.count; i++) {
    const j = id[i]; if (j < 0) continue;
    const proud = (map.pos[i * 3] - S[j * 3]) * map.normal[i * 3] + (map.pos[i * 3 + 1] - S[j * 3 + 1]) * map.normal[i * 3 + 1] + (map.pos[i * 3 + 2] - S[j * 3 + 2]) * map.normal[i * 3 + 2];
    thin[i] = Math.min(1, Math.max(0, (proud - 0.001) / 0.005));
  }
  return thin;
}
const SCATTER_LIGHT = `
	#ifdef PLAJAH_TEETH
	{
		float sNL = dot( geometryNormal, directLight.direction );
		vec3 sW = vec3( 0.5, 0.2, 0.1 );                                // how far past the shadow's edge each colour comes out
		vec3 sBand = clamp( ( sNL + sW ) / ( 1.0 + sW ), 0.0, 1.0 ) - dotNL;
		vec3 sOut = directLight.color * sBand * vec3( 1.0, 0.5, 0.4 ) * 0.85 * plajahSkin;
		sOut += directLight.color * vec3( 0.95, 0.2, 0.08 ) * plajahThin * clamp( 0.3 - 0.7 * sNL, 0.0, 1.0 );   // through thin flesh
		reflectedLight.directDiffuse += sOut * BRDF_Lambert( material.diffuseContribution );
	}
	#endif
`;
const DIRECT_DIFFUSE = 'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseContribution );';
const glslColor = (hex: string, k = 1): string => { const c = new THREE.Color(hex); return `vec3(${(c.r * k).toFixed(4)}, ${(c.g * k).toFixed(4)}, ${(c.b * k).toFixed(4)})`; };   // THREE.Color(hex) is already linear
export interface SkinPhysiologyState {
  /** Facial emotional flush (-1 pale fear/cold .. 0 neutral .. +1 flushed anger/blush). */
  flush: number;
  /** Full-body athletic exertion & capillary blood flow (0 resting .. 1 peak sprint/effort). */
  exertion: number;
  /** Sweat / moisture specular sheen on brow, chest, shoulders & arms (0 dry .. 1 glistened). */
  sweat: number;
  /** Subcutaneous venous vascularity on forearms, hands, temples & calves (0 smooth .. 1 vascular). */
  veins: number;
  /** Subsurface dermal light scattering multiplier (0 off .. 1 natural .. 1.6 enhanced). */
  sss: number;
  /** Systolic cardiac pulse phase in radians (advances at 60–155 BPM). */
  pulsePhase: number;
}

/** Write live full-body blood flow, cardiac pulse, sweat, veins, and SSS uniforms onto the skin material. */
export function updateLivingSkinPhysiology(
  mat: THREE.Material | null | undefined,
  state: Partial<SkinPhysiologyState>,
): void {
  if (!mat?.userData) return;
  const ud = mat.userData as Record<string, { value: number } | undefined>;
  if (state.flush !== undefined && ud.blood) ud.blood.value = Math.max(-1, Math.min(1, state.flush));
  if (state.exertion !== undefined && ud.exertion) ud.exertion.value = Math.max(0, Math.min(1, state.exertion));
  if (state.sweat !== undefined && ud.sweat) ud.sweat.value = Math.max(0, Math.min(1, state.sweat));
  if (state.veins !== undefined && ud.veins) ud.veins.value = Math.max(0, Math.min(1, state.veins));
  if (state.sss !== undefined && ud.sss) ud.sss.value = Math.max(0, Math.min(1.8, state.sss));
  if (state.pulsePhase !== undefined && ud.pulse) ud.pulse.value = state.pulsePhase;
}

function drawTeeth(mat: THREE.MeshPhysicalMaterial): void {
  if (mat.userData.teeth) return;
  mat.userData.teeth = true;
  mat.userData.wrinkle ??= { value: [0, 0, 0, 0, 0, 0] };
  mat.userData.blood ??= { value: 0 };
  mat.userData.exertion ??= { value: 0 };
  mat.userData.sweat ??= { value: 0 };
  mat.userData.veins ??= { value: 0 };
  mat.userData.sss ??= { value: 1.0 };
  mat.userData.pulse ??= { value: 0 };
  mat.userData.faceMm ??= { value: new THREE.Vector2(32, 65) };
  mat.defines = { ...(mat.defines ?? {}), PLAJAH_TEETH: '' };
  const before = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, renderer) => {
    before?.call(mat, sh, renderer);
    sh.uniforms.uWrinkle = mat.userData.wrinkle;
    sh.uniforms.uFlush = mat.userData.blood;
    sh.uniforms.uExertion = mat.userData.exertion;
    sh.uniforms.uSweat = mat.userData.sweat;
    sh.uniforms.uVeins = mat.userData.veins;
    sh.uniforms.uSss = mat.userData.sss;
    const projected=projectedNormals.get(mat);
    if (projected) {
      sh.uniforms.uFaceDetail=projected.texture;
      sh.uniforms.uFaceRect=projected.rect;
    }
    sh.uniforms.uPulse = mat.userData.pulse;
    sh.uniforms.uFaceMm = mat.userData.faceMm;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute vec3 tooth;
attribute vec3 face;
attribute float thin;
varying vec3 vTooth;
varying vec3 vFace;
varying float vThin;
varying vec3 vBodyPos;`).replace('#include <begin_vertex>', `#include <begin_vertex>
vTooth = tooth;
vFace = face;
vThin = thin;
vBodyPos = position;`);
    const lights = THREE.ShaderChunk.lights_physical_pars_fragment;
    if (lights.includes(DIRECT_DIFFUSE)) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_pars_fragment>', lights.replace(DIRECT_DIFFUSE, DIRECT_DIFFUSE + SCATTER_LIGHT));
    else console.warn('[skin] this three.js lights the skin differently: no light under the skin');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vTooth;
varying vec3 vFace;
varying float vThin;
varying vec3 vBodyPos;
uniform float uWrinkle[6];
uniform float uFlush;
uniform float uExertion;
uniform float uSweat;
uniform float uVeins;
uniform float uSss;
#ifdef PLAJAH_FACE_DETAIL
uniform sampler2D uFaceDetail;
uniform vec4 uFaceRect;
#endif
uniform float uPulse;
float plajahSkin = 1.0;
float plajahThin = 0.0;
uniform vec2 uFaceMm;
float wrLine(float d, float w) { float q = d / w; return exp(-q * q); }
// how deep the skin is creased here, in metres
float wrinkleDepth() {
  float on = vFace.z;
  if (on <= 0.0) return 0.0;
  float x = vFace.x, y = vFace.y, ax = abs(x), side = step(0.0, x), d = 0.0;
  // forehead: four lines that wander a little
  float fy = y + 0.03 * sin(x * 3.1 + y * 5.0), fm = (1.0 - smoothstep(1.3, 2.0, ax)) * smoothstep(0.42, 0.52, y) * (1.0 - smoothstep(1.08, 1.2, y));
  d += 0.00045 * uWrinkle[0] * fm * (wrLine(fy - 0.56, 0.032) + wrLine(fy - 0.72, 0.034) + 0.9 * wrLine(fy - 0.88, 0.034) + 0.7 * wrLine(fy - 1.03, 0.032));
  // between the brows: two upright lines, leaning out as they rise
  d += 0.00042 * uWrinkle[1] * wrLine(ax - 0.15 - 0.12 * (y - 0.25), 0.04) * smoothstep(0.1, 0.24, y) * (1.0 - smoothstep(0.36, 0.56, y));
  // the eye's outer corner: a fan of three
  vec2 c = vec2((ax - 1.42) * uFaceMm.x, (y + 0.03) * uFaceMm.y); float r = length(c), a = atan(c.y, max(c.x, 0.001));
  float crow = (wrLine((a + 0.55) * r, 1.1) + wrLine((a + 0.08) * r, 1.1) + wrLine((a - 0.42) * r, 1.1)) * smoothstep(2.0, 5.0, c.x) * (1.0 - smoothstep(11.0, 20.0, r));
  d += 0.0004 * mix(uWrinkle[3], uWrinkle[2], side) * crow;
  // nose wing to mouth corner
  vec2 p = vec2(ax * uFaceMm.x, y * uFaceMm.y), fa = vec2(0.48 * uFaceMm.x, -0.5 * uFaceMm.y), fb = vec2(0.98 * uFaceMm.x, -1.08 * uFaceMm.y);
  float t = clamp(dot(p - fa, fb - fa) / dot(fb - fa, fb - fa), 0.0, 1.0);
  d += 0.0008 * mix(uWrinkle[5], uWrinkle[4], side) * wrLine(length(p - mix(fa, fb, t)), 2.4) * sin(3.1416 * clamp(t * 1.1, 0.0, 1.0));
  return d * on;
}`).replace('#include <color_fragment>', `#include <color_fragment>
float wrDepth = wrinkleDepth();
diffuseColor.rgb *= 1.0 - min(0.3, wrDepth * 420.0);              // a crease holds a little shade
if (vTooth.z < 0.5) {                                              // skin: full-body blood flow, cardiac pulse & dermal vascularity
  float bx = abs(vFace.x), by = vFace.y, bon = vFace.z, bside = step(0.0, vFace.x);
  float bcheek = exp(-(pow((bx - 1.25) / 0.7, 2.0) + pow((by + 0.5) / 0.45, 2.0)));
  float bnose = exp(-(pow(bx / 0.45, 2.0) + pow((by + 0.45) / 0.3, 2.0)));
  float bbrow = exp(-(pow(bx / 0.5, 2.0) + pow((by - 0.3) / 0.25, 2.0)));
  float bear = vThin * smoothstep(1.7, 2.3, bx);
  float pulseBeat = 1.0 + (0.08 + 0.14 * uExertion) * pow(max(0.0, sin(uPulse)), 3.0);
  float faceBlood = (uFlush + uExertion * 0.68) * bon * clamp(0.4 + 0.6 * bcheek + 0.4 * bnose + bear, 0.0, 1.0);
  faceBlood += bon * (0.3 * bcheek * mix(uWrinkle[5], uWrinkle[4], bside) + 0.35 * bbrow * uWrinkle[1]);   // bunched skin reddens
  // Full-body capillary perfusion under exertion: neck, collarbones, upper chest, shoulders, forearms & quads warm cleanly
  float bodyChest = smoothstep(1.12, 1.48, vBodyPos.y) * (1.0 - smoothstep(1.42, 1.64, vBodyPos.y));
  float bodyArms = smoothstep(0.18, 0.38, abs(vBodyPos.x)) * smoothstep(1.05, 1.45, vBodyPos.y);
  float bodyLegs = smoothstep(0.28, 0.72, vBodyPos.y) * (1.0 - smoothstep(0.70, 0.96, vBodyPos.y));
  float bodyFlush = (1.0 - bon) * (uExertion * 0.52 + max(0.0, uFlush) * 0.22) * clamp(0.32 + 0.58 * bodyChest + 0.42 * bodyArms + 0.28 * bodyLegs, 0.0, 1.0);
  float blood = (faceBlood + bodyFlush) * pulseBeat;
  diffuseColor.rgb *= mix(vec3(1.0), vec3(1.06, 0.74, 0.72), clamp(blood, 0.0, 1.0));
  float bpale = clamp(-faceBlood, 0.0, 1.0), blum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  diffuseColor.rgb = mix(diffuseColor.rgb, blum * vec3(1.1, 1.05, 0.93), 0.45 * bpale);
  // Subtle anatomical subcutaneous veins on forearms/hands, temples & calves when vascularity > 0
  if (uVeins > 0.01) {
    float vZone = clamp(smoothstep(0.26, 0.48, abs(vBodyPos.x)) + (1.0 - smoothstep(0.22, 0.56, vBodyPos.y)) * 0.7 + bon * smoothstep(1.3, 1.85, bx) * smoothstep(0.1, 0.5, by) * 0.45, 0.0, 1.0);
    float vp1 = sin(vBodyPos.x * 92.0 + sin(vBodyPos.y * 28.0) * 1.9 + vBodyPos.z * 48.0);
    float vp2 = sin(vBodyPos.y * 68.0 - sin(vBodyPos.x * 34.0) * 1.6 + vBodyPos.z * 54.0);
    float veinLine = smoothstep(0.84, 0.99, abs(vp1 * 0.65 + vp2 * 0.35));
    float veinAmt = veinLine * vZone * uVeins * (0.20 + 0.14 * uExertion);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.74, 0.87, 0.96), clamp(veinAmt, 0.0, 0.34));
  }
  plajahSkin = clamp(uSss, 0.0, 1.8);
  plajahThin = vThin * clamp(uSss, 0.0, 1.8);
} else plajahSkin = 0.0;
if (vTooth.z > 2.5) diffuseColor.rgb = ${glslColor('#8a3f48', 0.3)};                             // the tongue, in the mouth's shade
else if (vTooth.z > 0.5) {
  float ts = abs(vTooth.x), tv = clamp(vTooth.y, 0.0, 1.0);
  float tup[7] = float[7](${TOOTH_MM.upper.map((v) => v.toFixed(1)).join(', ')});
  float tdn[7] = float[7](${TOOTH_MM.lower.map((v) => v.toFixed(1)).join(', ')});
  float tw[7];
  for (int i = 0; i < 7; i++) tw[i] = vTooth.z < 1.5 ? tup[i] : tdn[i];
  float tlo = 0.0, thi = tw[0], tacc = 0.0;
  for (int i = 0; i < 7; i++) { if (ts >= tacc) { tlo = tacc; thi = tacc + tw[i]; } tacc += tw[i]; }
  float tt = clamp((ts - tlo) / (thi - tlo), 0.0, 1.0);
  float tedge = max(0.0, min(ts - tlo, thi - ts));                 // mm to the nearest gap
  float tround = 0.5 - 0.5 * cos(6.2832 * tt);                     // 0 at a tooth's sides, 1 down its middle
  float tgumLine = 0.52 - 0.07 * tround;                           // the gum comes down between the teeth
  float tgum = 1.0 - smoothstep(tgumLine - 0.025, tgumLine + 0.025, tv);
  float tgap = 1.0 - smoothstep(0.0, 0.22 + 1.1 * tv * tv * tv, tedge);
  vec3 tcol = mix(${glslColor('#d9c9a6')}, ${glslColor('#ece6d8')}, smoothstep(tgumLine, tgumLine + 0.3, tv));
  tcol = mix(tcol, ${glslColor('#cfd6dc')}, 0.45 * smoothstep(0.86, 1.0, tv));
  tcol *= (1.0 - 0.6 * tgap) * (0.88 + 0.12 * tround);
  tcol = mix(tcol, ${glslColor('#b25a63')} * (0.8 + 0.2 * tround), tgum);
  tcol *= mix(1.0, 0.35, smoothstep(12.0, 42.0, ts));              // the arch runs back into the mouth's dark
  diffuseColor.rgb = tcol;
}`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
if (vTooth.z > 0.5) {
  roughnessFactor = vTooth.z > 2.5 ? 0.34 : 0.2;
} else {
  // MetaHuman facial zone roughness (1:1 parity with WebGPU livingSkin.ts): oilier T-zone & nose, moist lips, matte cheeks
  float ron = vFace.z;
  float rax = abs(vFace.x), ry = vFace.y;
  float rNose = exp(-(pow(rax / 0.42, 2.0) + pow((ry + 0.45) / 0.50, 2.0)));
  float rBrow = exp(-(pow(rax / 1.30, 2.0) + pow((ry - 0.80) / 0.45, 2.0)));
  float rLips = exp(-(pow(rax / 0.62, 2.0) + pow((ry + 1.00) / 0.17, 2.0)));
  float rLids = exp(-(pow((rax - 1.00) / 0.50, 2.0) + pow((ry - 0.06) / 0.13, 2.0)));
  float rJaw  = (1.0 - smoothstep(-1.15, -0.75, ry)) * (1.0 - rLips);
  float zoneR = clamp(roughnessFactor - rNose * 0.09 - rBrow * 0.06 - rLips * 0.16 - rLids * 0.04 + rJaw * 0.05, 0.42, 0.80);
  roughnessFactor = mix(roughnessFactor, zoneR, ron);
  // Exertion & athletic sweat sheen across brow, nose, collarbones, shoulders & upper chest
  if (uSweat > 0.01) {
    float sweatZone = clamp(ron * (0.55 + 0.45 * (rBrow + rNose)) + (1.0 - ron) * smoothstep(1.02, 1.50, vBodyPos.y) * 0.85, 0.0, 1.0);
    roughnessFactor = clamp(roughnessFactor - sweatZone * uSweat * 0.24, 0.14, 0.74);
  }
}`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
#if defined(PLAJAH_FACE_DETAIL) && defined(USE_MAP) && defined(USE_NORMALMAP_TANGENTSPACE)
  vec2 patchUv = (vMapUv-uFaceRect.xy)/max(uFaceRect.zw-uFaceRect.xy,vec2(0.00001));
  vec2 faceSlope = (texture2D(uFaceDetail, patchUv).rg * 255.0 - 128.0) / 127.0;
  vec2 edge = min(patchUv, 1.0-patchUv);
  float faceWeight = smoothstep(0.0,0.04,min(edge.x,edge.y)) * vFace.z;
  normal = normalize(normal + (tbn * vec3(faceSlope,0.0)) * faceWeight * 0.30);
#endif
{                                                // the crease as a dent in the surface
  vec3 wsx = dFdx(-vViewPosition), wsy = dFdy(-vViewPosition);
  float wbx = dFdx(-wrDepth), wby = dFdy(-wrDepth);
  vec3 wr1 = cross(wsy, normal), wr2 = cross(normal, wsx);
  float wdet = dot(wsx, wr1) * faceDirection;
  // Evaluate derivatives for the full pixel quad, including crease boundaries.
  float pixelMm = 1000.0 * max(length(wsx), length(wsy));
  float detail = 1.0 - smoothstep(0.6, 2.5, pixelMm);
  if (abs(wdet) > 1e-12) normal = normalize(normal - detail * (wbx * wr1 + wby * wr2) / wdet);
}`);
  };
  mat.needsUpdate = true;
}

export async function applySkinTexture(map: BodyMap, sliders: Record<string, number>, tone: string | null, baseUrl = SKIN_BASE_URL, faceTint?: FaceTint | null, head?: HeadSkin | null, headBaseUrl = HEAD_BASE_URL): Promise<string> {
  const name = skinTextureName(sliders, tone);
  const L = await load(`${baseUrl}${name}.jpg`);
  // Compute toneScale BEFORE compositing `withHead` so the head UV rect of `base` is pre-tinted seamlessly
  // (note: `new THREE.Color(hex)` already converts sRGB hex -> linear RGB in Three.js r152+!)
  const toneScale = tone ? new THREE.Color(tone) : null;
  const avgLin = L.avg.clone();
  const scale = toneScale ? new THREE.Color(toneScale.r / Math.max(0.02, avgLin.r), toneScale.g / Math.max(0.02, avgLin.g), toneScale.b / Math.max(0.02, avgLin.b)) : new THREE.Color(1, 1, 1);
  for (const k of ['r', 'g', 'b'] as const) scale[k] = Math.min(4, Math.max(0.15, scale[k]));
  const headUrl = head ? (/^(data:|blob:|https?:|\/)/.test(head.tex) ? head.tex : `${headBaseUrl}${head.tex}`) : '';
  const H = head ? await withHead(L, name, head, headUrl, scale).catch((e) => { console.warn('[skin]', e); return null; }) : null;
  const body = map.body, g = body.geometry;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const mat = body.material as THREE.MeshPhysicalMaterial;
  mat.map = H ? H.tex : L.tex;
  mat.defines ??= {};
  if (H?.detail && head) {
    const projected=projectedNormals.get(mat) ?? {texture:{value:null},rect:{value:new THREE.Vector4()}};
    projected.texture.value=H.detail;
    projected.rect.value.fromArray(head.rect);
    projectedNormals.set(mat,projected);
    mat.defines.PLAJAH_FACE_DETAIL='';
  } else {
    delete mat.defines.PLAJAH_FACE_DETAIL;
    const previous=projectedNormals.get(mat);
    if(previous) previous.texture.value=null;
  }
  mat.normalMap = pores(); mat.normalScale = new THREE.Vector2(0.28, 0.28);
  mat.color.set(0xffffff);
  mat.vertexColors = true;
  // Physically calibrated natural human skin (F0 ≈ 0.028, zero plastic lacquer clearcoat, velvety matte outdoor roughness)
  mat.roughness = 0.62; mat.specularIntensity = 0.26; mat.specularColor = new THREE.Color(1, 0.96, 0.93);
  mat.envMapIntensity = 0.38;
  mat.sheen = 0.14; mat.sheenRoughness = 0.76; mat.sheenColor = new THREE.Color(0.62, 0.44, 0.38);   // soft peach-fuzz / warm subsurface rim
  mat.clearcoat = 0.0; mat.clearcoatRoughness = 0.65;
  mat.needsUpdate = true;
  const teeth = new THREE.Color('#e9e3d2'), tongue = new THREE.Color('#b0505a');
  const texel = (i: number) => {
    if (!uv) return new THREE.Color(1, 1, 1);
    const x = Math.min(L.size - 1, Math.max(0, Math.round(uv.getX(i) * (L.size - 1)))), y = Math.min(L.size - 1, Math.max(0, Math.round(uv.getY(i) * (L.size - 1))));
    const p = (y * L.size + x) * 4;
    return new THREE.Color().setRGB(L.pixels[p] / 255, L.pixels[p + 1] / 255, L.pixels[p + 2] / 255, THREE.SRGBColorSpace);
  };
  const col = new Float32Array(map.count * 3);
  const preTinted = !!H;
  const white = new THREE.Color(1, 1, 1);
  // MakeHuman's hand/finger UV island is notably lighter & cooler than the torso/neck/face island.
  // Measure actual hand texel average vs torso average (`L.avg`) and softly balance `REGION.hand` so
  // hands holding mics/steering wheels match the neck, arms, and projected face naturally under sunlight!
  let handR = 0, handG = 0, handB = 0, handN = 0;
  if (uv) {
    for (let i = 0; i < map.count; i++) {
      if (map.region[i] !== REGION.hand) continue;
      const t = texel(i);
      handR += t.r; handG += t.g; handB += t.b; handN++;
    }
  }
  const handCorr = new THREE.Color(1, 1, 1);
  if (handN > 16) {
    const hAvgR = handR / handN, hAvgG = handG / handN, hAvgB = handB / handN;
    // Gently pull pale/greyish hand albedo toward torso skin tone (preserving natural knuckle/palm lightness variation)
    handCorr.setRGB(
      Math.min(1.10, Math.max(0.72, 0.25 + 0.75 * (avgLin.r / Math.max(0.03, hAvgR)) * 0.94)),
      Math.min(1.06, Math.max(0.66, 0.25 + 0.75 * (avgLin.g / Math.max(0.03, hAvgG)) * 0.88)),
      Math.min(1.02, Math.max(0.60, 0.25 + 0.75 * (avgLin.b / Math.max(0.03, hAvgB)) * 0.84)),
    );
  }
  const handColor = preTinted ? handCorr : scale.clone().multiply(handCorr);
  for (let i = 0; i < map.count; i++) {
    const r = map.region[i];
    let c = r === REGION.hand ? handColor : (preTinted ? white : scale);
    if (r === REGION.teeth || r === REGION.tongue) {
      const t = texel(i), want = r === REGION.teeth ? teeth : tongue;
      const tr = preTinted ? t.r * scale.r : t.r;
      const tg = preTinted ? t.g * scale.g : t.g;
      const tb = preTinted ? t.b * scale.b : t.b;
      c = new THREE.Color(want.r / Math.max(0.03, tr), want.g / Math.max(0.03, tg), want.b / Math.max(0.03, tb));
    }
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  // the reference face's own colouring (brows, lips, beard shadow, complexion) over the tone
  const tint = faceTint && !H ? decodeFaceTint(faceTint) : null, plan = headRefineOf(g);
  if (tint && plan) spreadToAppended(plan, (v) => tint.get(v), (x, y): [number, number, number] => [(x[0] + y[0]) / 2, (x[1] + y[1]) / 2, (x[2] + y[2]) / 2], (v, x) => { if (!tint.has(v)) tint.set(v, x); });
  if (tint) for (const [vi, m] of tint) if (vi < map.count) { col[vi * 3] *= m[0]; col[vi * 3 + 1] *= m[1]; col[vi * 3 + 2] *= m[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const tooth = toothCoords(map, g.getAttribute('uv') as THREE.BufferAttribute | undefined);
  const fc = faceCoords(map);
  g.setAttribute('tooth', new THREE.BufferAttribute(tooth ?? new Float32Array(map.count * 3), 3));
  g.setAttribute('face', new THREE.BufferAttribute(fc.face, 3));
  g.setAttribute('thin', new THREE.BufferAttribute(thinness(map), 1));
  drawTeeth(mat);
  (mat.userData.faceMm.value as THREE.Vector2).set(fc.mm[0], fc.mm[1]);
  return name;
}
