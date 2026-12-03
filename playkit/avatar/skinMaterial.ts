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
    const l = new THREE.Color(tone).getHSL({ h: 0, s: 0, l: 0 }).l;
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
/** tiled pores and fine creases as a normal map */
function pores(): THREE.CanvasTexture {
  if (poreMap) return poreMap;
  const N = 512, h = new Float32Array(N * N);
  let s = 3; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 2600; i++) {                    // pores: small round dips
    const cx = rnd() * N, cy = rnd() * N, r = 0.8 + rnd() * 1.6, d = 0.6 + rnd() * 0.6;
    for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
      const k = Math.hypot(x - cx, y - cy) / r; if (k >= 1) continue;
      h[((y + N) % N) * N + ((x + N) % N)] -= d * (1 - k * k);
    }
  }
  for (let i = 0; i < 160; i++) {                     // fine creases: short wavering lines
    let x = rnd() * N, y = rnd() * N; const a0 = rnd() * Math.PI, len = 20 + rnd() * 60;
    for (let t = 0; t < len; t++) { const a = a0 + Math.sin(t * 0.15) * 0.3; x += Math.cos(a); y += Math.sin(a); h[((Math.round(y) % N + N) % N) * N + ((Math.round(x) % N + N) % N)] -= 0.5; }
  }
  for (let i = 0; i < N * N; i++) h[i] += (rnd() - 0.5) * 0.25;   // micro roughness
  const c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d')!, img = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const hx = h[y * N + ((x + 1) % N)] - h[y * N + ((x - 1 + N) % N)], hy = h[((y + 1) % N) * N + x] - h[((y - 1 + N) % N) * N + x];
    const nx = -hx * 0.6, ny = -hy * 0.6, nz = 1, l = Math.hypot(nx, ny, nz);
    const i = (y * N + x) * 4;
    img.data[i] = Math.round((nx / l * 0.5 + 0.5) * 255); img.data[i + 1] = Math.round((ny / l * 0.5 + 0.5) * 255); img.data[i + 2] = Math.round((nz / l * 0.5 + 0.5) * 255); img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  poreMap = new THREE.CanvasTexture(c);
  poreMap.wrapS = poreMap.wrapT = THREE.RepeatWrapping; poreMap.repeat.set(28, 28); poreMap.colorSpace = THREE.NoColorSpace;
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
export interface HeadSkin { tex: string; rect: [number, number, number, number] }
export const HEAD_BASE_URL = '/games/apex/avatar/heads/';

interface HeadLoaded { tex: THREE.CanvasTexture; alpha: Uint8ClampedArray; size: number }
const headCache = new Map<string, Promise<HeadLoaded>>();
/** The body's skin picture with a head's own picture laid over its place (the picture's alpha fades it out at the neck). */
function withHead(base: Loaded, baseKey: string, head: HeadSkin, headUrl: string): Promise<HeadLoaded> {
  const key = `${baseKey}|${headUrl}`;
  let p = headCache.get(key);
  if (!p) {
    p = new Promise<HTMLImageElement>((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error(`head skin ${headUrl}`)); im.src = headUrl; }).then((im) => {
      const N = 2048, c = document.createElement('canvas'); c.width = c.height = N;
      const g = c.getContext('2d')!;
      g.drawImage(base.tex.image as CanvasImageSource, 0, 0, N, N);
      const [u0, v0, u1, v1] = head.rect;
      g.drawImage(im, u0 * N, v0 * N, (u1 - u0) * N, (v1 - v0) * N);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.anisotropy = 8;
      // how much of the head picture is at each place (512² over the whole UV square), for the vertex colours
      const size = 512, a = document.createElement('canvas'); a.width = a.height = size;
      const ga = a.getContext('2d', { willReadFrequently: true })!;
      ga.drawImage(im, u0 * size, v0 * size, (u1 - u0) * size, (v1 - v0) * size);
      const px = ga.getImageData(0, 0, size, size).data, alpha = new Uint8ClampedArray(size * size);
      for (let i = 0; i < alpha.length; i++) alpha[i] = px[i * 4 + 3];
      return { tex, alpha, size };
    });
    headCache.set(key, p);
  }
  return p;
}

export async function applySkinTexture(map: BodyMap, sliders: Record<string, number>, tone: string | null, baseUrl = SKIN_BASE_URL, faceTint?: FaceTint | null, head?: HeadSkin | null, headBaseUrl = HEAD_BASE_URL): Promise<string> {
  const name = skinTextureName(sliders, tone);
  const L = await load(`${baseUrl}${name}.jpg`);
  const H = head ? await withHead(L, name, head, `${headBaseUrl}${head.tex}`).catch((e) => { console.warn('[skin]', e); return null; }) : null;
  const body = map.body, g = body.geometry;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const mat = body.material as THREE.MeshPhysicalMaterial;
  mat.map = H ? H.tex : L.tex;
  mat.normalMap = pores(); mat.normalScale = new THREE.Vector2(0.28, 0.28);
  mat.color.set(0xffffff);
  mat.vertexColors = true;
  mat.roughness = 0.52; mat.specularIntensity = 0.42; mat.specularColor = new THREE.Color(1, 0.97, 0.95);
  mat.sheen = 0.18; mat.sheenRoughness = 0.6; mat.sheenColor = new THREE.Color(0.62, 0.42, 0.36);   // light under the skin, a warm edge
  mat.clearcoat = 0.06; mat.clearcoatRoughness = 0.45;
  mat.needsUpdate = true;
  // per-vertex colour: the chosen tone over the texture's own; teeth and tongue their true colour
  const toneScale = tone ? new THREE.Color(tone).convertSRGBToLinear() : null;
  const avgLin = L.avg.clone();
  const scale = toneScale ? new THREE.Color(toneScale.r / Math.max(0.02, avgLin.r), toneScale.g / Math.max(0.02, avgLin.g), toneScale.b / Math.max(0.02, avgLin.b)) : new THREE.Color(1, 1, 1);
  // keep the scale sane (very dark ↔ very light textures)
  for (const k of ['r', 'g', 'b'] as const) scale[k] = Math.min(4, Math.max(0.15, scale[k]));
  const teeth = new THREE.Color('#e9e3d2').convertSRGBToLinear(), tongue = new THREE.Color('#b0505a').convertSRGBToLinear();
  const texel = (i: number) => {
    if (!uv) return new THREE.Color(1, 1, 1);
    const x = Math.min(L.size - 1, Math.max(0, Math.round(uv.getX(i) * (L.size - 1)))), y = Math.min(L.size - 1, Math.max(0, Math.round(uv.getY(i) * (L.size - 1))));
    const p = (y * L.size + x) * 4;
    return new THREE.Color().setRGB(L.pixels[p] / 255, L.pixels[p + 1] / 255, L.pixels[p + 2] / 255, THREE.SRGBColorSpace);
  };
  const col = new Float32Array(map.count * 3);
  for (let i = 0; i < map.count; i++) {
    const r = map.region[i];
    let c = scale;
    if (r === REGION.teeth || r === REGION.tongue) {
      const t = texel(i), want = r === REGION.teeth ? teeth : tongue;
      c = new THREE.Color(want.r / Math.max(0.03, t.r), want.g / Math.max(0.03, t.g), want.b / Math.max(0.03, t.b));
    }
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  // under the head's own picture the vertex colour fades to white: the picture already is the person's colour
  if (H && uv) for (let i = 0; i < map.count; i++) {
    const r = map.region[i];
    if (r === REGION.teeth || r === REGION.tongue) continue;
    const x = Math.min(H.size - 1, Math.max(0, Math.round(uv.getX(i) * (H.size - 1)))), y = Math.min(H.size - 1, Math.max(0, Math.round(uv.getY(i) * (H.size - 1))));
    const a = H.alpha[y * H.size + x] / 255;
    if (a > 0) for (let c = 0; c < 3; c++) col[i * 3 + c] += (1 - col[i * 3 + c]) * a;
  }
  // the reference face's own colouring (brows, lips, beard shadow, complexion) over the tone
  const tint = faceTint && !H ? decodeFaceTint(faceTint) : null, plan = headRefineOf(g);
  if (tint && plan) spreadToAppended(plan, (v) => tint.get(v), (x, y): [number, number, number] => [(x[0] + y[0]) / 2, (x[1] + y[1]) / 2, (x[2] + y[2]) / 2], (v, x) => { if (!tint.has(v)) tint.set(v, x); });
  if (tint) for (const [vi, m] of tint) if (vi < map.count) { col[vi * 3] *= m[0]; col[vi * 3 + 1] *= m[1]; col[vi * 3 + 2] *= m[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return name;
}
