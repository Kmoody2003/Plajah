/**
 * interiorPbrTextures.ts — Seamless tileable photoreal PBR texture sets (albedo/map, tangent normalMap, roughnessMap)
 * generated procedurally on CPU (zero external network fetches, zero 404s, cached globally, WebGPU & WebGL safe).
 *
 * Sets:
 *   - 'nappa'       : pebbled automotive Nappa leather (fine cellular pores + subtle sheen variation)
 *   - 'quilted'     : diamond-quilted luxury leather with deep padded pillows & recessed double stitch seams
 *   - 'carbon'      : crisp 2x2 diagonal twill carbon fiber weave with anisotropic specular roughness
 *   - 'walnut'      : rich organic oiled / burled walnut wood grain for classic & executive luxury cabins
 *   - 'alcantara'   : directional micro-suede motorsport nap (ultra-matte velvet roughness)
 *   - 'brushed'     : fine linear brushed aluminum / satin brass / gunmetal grain
 *   - 'carpet'      : dense automotive loop-pile floor carpet
 */
import * as THREE from 'three';

export interface InteriorPbrSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export type InteriorTexKind = 'nappa' | 'quilted' | 'carbon' | 'walnut' | 'alcantara' | 'brushed' | 'carpet';

const _cache = new Map<string, InteriorPbrSet>();
/** a kind's three pictures, painted once however often it repeats (each repeat used to paint them again, ~60 ms) */
const _painted = new Map<InteriorTexKind, [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement]>();
/** paint them ahead, one a step: eleven sets in a row held the game 0.4 s when the first car's cabin was built */
export async function warmInterior(rest: () => Promise<void>): Promise<void> {
  if (typeof document === 'undefined') return;
  for (const k of ['nappa', 'quilted', 'carbon', 'walnut', 'alcantara', 'brushed', 'carpet'] as const) if (!_painted.has(k)) { await rest(); paint(k); }
}

function hash2(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function tileNoise(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq, y = v * freq;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const p = (ix: number, iy: number) => hash2(((ix % freq) + freq) % freq, ((iy % freq) + freq) % freq, seed);
  const a = p(x0, y0), b = p(x0 + 1, y0), c = p(x0, y0 + 1), d = p(x0 + 1, y0 + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbmTile(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  let sum = 0, amp = 0.5, norm = 0, f = baseFreq;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u, v, f, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

function makeCanvas(S: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  return [c, c.getContext('2d')!];
}

function finishTex(canvas: HTMLCanvasElement, srgb: boolean, repeatX: number, repeatY: number): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = 4;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

function buildNormalFromHeight(h: Float32Array, S: number, strength: number): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(S);
  const img = ctx.createImageData(S, S);
  const d = img.data;
  const idx = (x: number, y: number) => ((y + S) % S) * S + ((x + S) % S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (h[idx(x + 1, y)] - h[idx(x - 1, y)]) * strength;
      const dy = (h[idx(x, y + 1)] - h[idx(x, y - 1)]) * strength;
      const nx = -dx, ny = -dy, nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      const o = (y * S + x) * 4;
      d[o] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      d[o + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      d[o + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

export function getInteriorPbrSet(kind: InteriorTexKind, repeatX = 2, repeatY = 2): InteriorPbrSet | null {
  if (typeof document === 'undefined') return null;
  const key = `${kind}:${repeatX}:${repeatY}`;
  const hit = _cache.get(key);
  if (hit) return hit;
  const [a, n, r] = paint(kind);
  const set: InteriorPbrSet = { map: finishTex(a, true, repeatX, repeatY), normalMap: finishTex(n, false, repeatX, repeatY), roughnessMap: finishTex(r, false, repeatX, repeatY) };
  _cache.set(key, set);
  return set;
}

function paint(kind: InteriorTexKind): [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement] {
  const had = _painted.get(kind); if (had) return had;
  const S = 256;
  const [aCanvas, aCtx] = makeCanvas(S);
  const [rCanvas, rCtx] = makeCanvas(S);
  const aImg = aCtx.createImageData(S, S);
  const rImg = rCtx.createImageData(S, S);
  const ad = aImg.data, rd = rImg.data;
  const height = new Float32Array(S * S);

  let normalStrength = 2.6;

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const i = y * S + x;
      const o = i * 4;
      let ar = 200, ag = 200, ab = 200;
      let rough = 0.65;
      let hv = 0.5;

      if (kind === 'nappa') {
        const fine = fbmTile(u, v, 32, 3, 11);
        const grain = Math.pow(tileNoise(u, v, 64, 29), 0.72);
        const macro = fbmTile(u, v, 8, 2, 73);
        hv = grain * 0.55 + fine * 0.35 + macro * 0.1;
        const shade = 0.84 + hv * 0.28;
        ar = ag = ab = Math.round(Math.min(255, shade * 235));
        rough = 0.46 + (1 - grain) * 0.26;
        normalStrength = 2.8;
      } else if (kind === 'quilted') {
        const grain = tileNoise(u, v, 64, 41) * 0.6 + fbmTile(u, v, 24, 2, 17) * 0.4;
        // Diagonal diamond quilting lattice (4x4 diamonds per tile)
        const p1 = Math.abs(((u + v) * 4) % 1 - 0.5) * 2;
        const p2 = Math.abs(((u - v + 4) * 4) % 1 - 0.5) * 2;
        const seamD = Math.min(p1, p2);
        const pillow = Math.pow(Math.min(1, seamD * 1.15), 0.48);
        const stitch = seamD < 0.035 && ((Math.floor(((u + v) * 96)) % 2 === 0) || (Math.floor(((u - v + 4) * 96)) % 2 === 0));
        const creviceAO = 0.52 + 0.48 * pillow;
        hv = pillow * 0.85 + grain * 0.15 - (stitch ? 0.12 : 0);
        const lum = Math.min(255, (stitch ? 250 : 230 * creviceAO + grain * 18));
        ar = ag = ab = Math.round(lum);
        rough = stitch ? 0.78 : 0.38 + (1 - pillow) * 0.34 + (1 - grain) * 0.14;
        normalStrength = 5.4;
      } else if (kind === 'carbon') {
        // Authentic 2x2 diagonal twill weave (alternating warp/weft highlights)
        const cell = 16;
        const gx = u * cell, gy = v * cell;
        const ix = Math.floor(gx), iy = Math.floor(gy);
        const fx = gx - ix, fy = gy - iy;
        const twill = ((ix + iy) % 4) < 2;
        const rib = twill ? Math.sin(fx * Math.PI) : Math.sin(fy * Math.PI);
        const micro = tileNoise(u, v, 64, 83) * 0.08;
        hv = 0.25 + rib * 0.65 + micro;
        const base = twill ? 28 + rib * 46 : 16 + rib * 28;
        ar = Math.round(base);
        ag = Math.round(base + 2);
        ab = Math.round(base + 6);
        rough = twill ? 0.22 + (1 - rib) * 0.22 : 0.34 + (1 - rib) * 0.18;
        normalStrength = 3.2;
      } else if (kind === 'walnut') {
        // Organic burled walnut wood grain (warped concentric growth rings + warm pore streaks)
        const warp = fbmTile(u, v, 4, 3, 5) * 0.42 + fbmTile(u, v, 10, 2, 19) * 0.14;
        const ring = Math.sin((v * 14 + warp * 12) * Math.PI * 2) * 0.5 + 0.5;
        const pore = tileNoise(u * 2.0, v * 0.25, 48, 97);
        const fig = Math.pow(ring, 0.72) * 0.72 + pore * 0.28;
        hv = 0.35 + fig * 0.55;
        ar = Math.round(138 + fig * 98);
        ag = Math.round(92 + fig * 74);
        ab = Math.round(58 + fig * 52);
        rough = 0.18 + (1 - pore) * 0.18; // rich satin-lacquered burl sheen
        normalStrength = 1.6;
      } else if (kind === 'alcantara') {
        const nap = fbmTile(u, v, 12, 3, 61);
        const fuzz = hash2(x, y, 131);
        hv = nap * 0.45 + fuzz * 0.55;
        const lum = Math.round(178 + nap * 42 + (fuzz - 0.5) * 32);
        ar = ag = ab = Math.max(0, Math.min(255, lum));
        rough = 0.88 + fuzz * 0.10;
        normalStrength = 1.8;
      } else if (kind === 'brushed') {
        const streak = tileNoise(u, v * 0.08, 64, 151) * 0.7 + tileNoise(u, v * 0.2, 128, 179) * 0.3;
        hv = 0.4 + streak * 0.3;
        const lum = Math.round(196 + streak * 50);
        ar = ag = ab = lum;
        rough = 0.22 + (1 - streak) * 0.22;
        normalStrength = 1.3;
      } else {
        // carpet loop-pile
        const loop = Math.sin(u * 64 * Math.PI) * Math.sin(v * 64 * Math.PI) * 0.5 + 0.5;
        const fuzz = hash2(x, y, 211);
        hv = loop * 0.55 + fuzz * 0.45;
        const lum = Math.round(115 + hv * 75);
        ar = ag = ab = lum;
        rough = 0.94;
        normalStrength = 3.5;
      }

      ad[o] = ar; ad[o + 1] = ag; ad[o + 2] = ab; ad[o + 3] = 255;
      const rv = Math.round(Math.max(0.05, Math.min(0.99, rough)) * 255);
      rd[o] = rd[o + 1] = rd[o + 2] = rv; rd[o + 3] = 255;
      height[i] = hv;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const nCanvas = buildNormalFromHeight(height, S, normalStrength);

  const out: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement] = [aCanvas, nCanvas, rCanvas];
  _painted.set(kind, out);
  return out;
}
