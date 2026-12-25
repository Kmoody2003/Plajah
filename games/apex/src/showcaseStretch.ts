// The showcase stretch (?stretch=1): Mill Road, 1.4 km of paved country road above Millbrook, with one photographed sky lighting everything and scanned ground
// that blends from the asphalt's edge out into the meadow. Off by default: without the flag nothing here runs and the map draws as before.
//  - ground: the terrain tiles round the road use the scanned grass / dirt / rock material (tsl/worldTsl.ts cliffGroundLayer) with a road-distance map, so the
//    gravel, packed dirt and dry verge follow the road; the shoulder strips use the same function, so there is no seam where strip meets terrain.
//  - sky: a CC0 Poly Haven HDRI (public/hdri) is the dome, the image-based light, the fill light's colour and the haze colour. The panorama is turned so its
//    photographed sun stands where the game's `clear` sun is (48 degrees up in the photo, 50 in the game).
// The sky replaces the `clear` preset everywhere while the flag is on; the ground only changes inside STRETCH_PAD m of Mill Road.
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

export const STRETCH_ON = typeof location !== 'undefined' && new URLSearchParams(location.search).get('stretch') === '1';
export const STRETCH_ROAD = 'Mill Road';
/** ground treatment past the road's bounding box: full to this many metres, then fading out over STRETCH_FADE */
export const STRETCH_PAD = 90, STRETCH_FADE = 160;
/** the road-distance map stores 0..DIST_RANGE m from the centreline */
export const DIST_RANGE = 24;

export interface RoadDistance {
  data: Uint8Array; w: number; h: number;
  /** world x, z of the first texel's corner, and metres per texel */
  x0: number; z0: number; mpp: number;
}

/** Distance (m, capped at DIST_RANGE) from every texel to the centreline, over the line's bounding box plus DIST_RANGE and a texel of margin. */
export function bakeRoadDistance(xz: number[][], mpp = 0.75): RoadDistance {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of xz) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
  const m = DIST_RANGE + 2 * mpp, x0 = minX - m, z0 = minZ - m;
  // a multiple of 4 wide, so the byte rows need no padding on upload
  const w = Math.ceil((maxX - minX + 2 * m) / mpp / 4) * 4, h = Math.ceil((maxZ - minZ + 2 * m) / mpp);
  const d2 = new Float32Array(w * h).fill(DIST_RANGE * DIST_RANGE);
  for (let s = 0; s + 1 < xz.length; s++) {
    const [ax, az] = xz[s], [bx, bz] = xz[s + 1], ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez || 1e-9;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - DIST_RANGE - x0) / mpp)), i1 = Math.min(w - 1, Math.ceil((Math.max(ax, bx) + DIST_RANGE - x0) / mpp));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) - DIST_RANGE - z0) / mpp)), j1 = Math.min(h - 1, Math.ceil((Math.max(az, bz) + DIST_RANGE - z0) / mpp));
    for (let j = j0; j <= j1; j++) {
      const z = z0 + (j + 0.5) * mpp;
      for (let i = i0; i <= i1; i++) {
        const x = x0 + (i + 0.5) * mpp, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2));
        const dx = x - ax - ex * t, dz = z - az - ez * t, q = dx * dx + dz * dz, k = j * w + i;
        if (q < d2[k]) d2[k] = q;
      }
    }
  }
  const data = new Uint8Array(w * h);
  for (let i = 0; i < data.length; i++) data[i] = Math.round(Math.sqrt(d2[i]) / DIST_RANGE * 255);
  return { data, w, h, x0, z0, mpp };
}

/** metres from the centreline at a world point (bilinear, as the GPU reads it); DIST_RANGE outside the map */
export function sampleRoadDistance(r: RoadDistance, x: number, z: number): number {
  const u = (x - r.x0) / r.mpp - 0.5, v = (z - r.z0) / r.mpp - 0.5, i = Math.floor(u), j = Math.floor(v);
  if (i < 0 || j < 0 || i + 1 >= r.w || j + 1 >= r.h) return DIST_RANGE;
  const fu = u - i, fv = v - j, k = j * r.w + i, d = r.data;
  return ((d[k] * (1 - fu) + d[k + 1] * fu) * (1 - fv) + (d[k + r.w] * (1 - fu) + d[k + r.w + 1] * fu) * fv) / 255 * DIST_RANGE;
}

export interface StretchVerge {
  dist: THREE.DataTexture;
  /** x0, z0, width m, depth m */
  rect: THREE.Vector4;
  /** half the asphalt's width, m */
  half: number;
}
export interface Stretch { map: RoadDistance; verge: StretchVerge; zone: THREE.Vector4 }

let current: Stretch | null = null;
export function stretch(): Stretch | null { return current; }

export function setupStretch(road: { xz: number[][]; half: number }): Stretch {
  const map = bakeRoadDistance(road.xz);
  const dist = new THREE.DataTexture(map.data, map.w, map.h, THREE.RedFormat, THREE.UnsignedByteType);
  dist.magFilter = dist.minFilter = THREE.LinearFilter; dist.generateMipmaps = false; dist.colorSpace = THREE.NoColorSpace; dist.needsUpdate = true;
  const p = STRETCH_PAD - DIST_RANGE;
  current = {
    map,
    verge: { dist, rect: new THREE.Vector4(map.x0, map.z0, map.w * map.mpp, map.h * map.mpp), half: road.half },
    zone: new THREE.Vector4(map.x0 - p, map.z0 - p, map.x0 + map.w * map.mpp + p, map.z0 + map.h * map.mpp + p),
  };
  return current;
}

/** the plants' side of the verge: bare on the gravel, sparse and straw-coloured just past it. null = leave the plant alone. */
export function vergePlant(x: number, z: number, rand: number): { grow: boolean; dry: number } | null {
  if (!current) return null;
  const d = sampleRoadDistance(current.map, x, z) - current.verge.half;
  if (d > 9) return null;
  const wander = 0.5 * Math.sin(x * 0.61 + Math.sin(z * 0.37) * 1.9) + 0.5 * Math.sin(z * 0.83 + x * 0.21);
  const cover = Math.max(0, Math.min(1, (d - 1.7 - wander * 0.45) / 2.2));
  return { grow: rand < cover, dry: 1 - Math.max(0, Math.min(1, (d - 3) / 6)) };
}

// ---------------------------------------------------------------- the sky

export interface SkyLight { fog: THREE.Color; hemiSky: THREE.Color; hemiGround: THREE.Color; sunU: number; sunElev: number }
const SKY_FILE = '/hdri/kloofendal_48d_partly_cloudy_puresky.hdr';
/** the sun's disc is cut to this: the directional light carries the sun's energy, and the image must not add it twice */
const SKY_MAX = 6;

/** Turns an equirectangular float RGBA image (row 0 = straight up) so its sun sits at `sunU`, flips it to row 0 = straight down (v = 0, no flipY), clips the
 *  disc and reads off the light: the haze is the mean of the band 1.5 to 5 degrees over the horizon, the fill is the cosine-weighted mean of the sky. */
export function readSky(src: Float32Array, w: number, h: number, sunU: number, gain = 1): { data: Float32Array; light: SkyLight } {
  let best = -1, at = 0;
  for (let i = 0; i < w * h; i++) { const L = src[i * 4] * 0.2126 + src[i * 4 + 1] * 0.7152 + src[i * 4 + 2] * 0.0722; if (L > best) { best = L; at = i; } }
  const srcX = at % w, sunElev = 90 - ((Math.floor(at / w) + 0.5) / h) * 180, shift = Math.round(sunU * w - 0.5) - srcX;
  const data = new Float32Array(w * h * 4), fog = [0, 0, 0], hemi = [0, 0, 0]; let nf = 0, nh = 0;
  for (let y = 0; y < h; y++) {
    const el = (0.5 - (y + 0.5) / h) * Math.PI, deg = el * 180 / Math.PI, wt = el > 0 ? Math.sin(el) * Math.cos(el) : 0;
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4, t = ((h - 1 - y) * w + (((x + shift) % w) + w) % w) * 4;
      const L = (src[s] * 0.2126 + src[s + 1] * 0.7152 + src[s + 2] * 0.0722) * gain, k = gain * (L > SKY_MAX ? SKY_MAX / L : 1);
      for (let c = 0; c < 3; c++) {
        const v = src[s + c] * k; data[t + c] = v;
        if (deg > 1.5 && deg < 5) fog[c] += v;
        hemi[c] += v * wt;
      }
      data[t + 3] = 1;
      if (deg > 1.5 && deg < 5) nf++;
      nh += wt;
    }
  }
  const f = fog.map((v) => v / Math.max(1, nf)), s = hemi.map((v) => v / Math.max(1e-6, nh)), m = Math.max(...s, 1e-6);
  return {
    data,
    light: {
      fog: new THREE.Color(f[0], f[1], f[2]), hemiSky: new THREE.Color(s[0] / m, s[1] / m, s[2] / m),
      // light off sunlit meadow and dry gravel, under this sky
      hemiGround: new THREE.Color(0.105, 0.098, 0.062), sunU, sunElev,
    },
  };
}

export interface StretchSky { texture: THREE.DataTexture; light: SkyLight }
let sky: StretchSky | null = null;
export function stretchSky(): StretchSky | null { return sky; }

/** loads the panorama for the sun direction of the `clear` preset; null (and the usual sky) if it cannot be read */
export async function loadStretchSky(sunPos: [number, number, number], timeoutMs = 20000): Promise<StretchSky | null> {
  try {
    const hdr = await Promise.race([
      new HDRLoader().setDataType(THREE.FloatType).loadAsync(SKY_FILE),
      new Promise<null>((r) => setTimeout(() => r(null), timeoutMs)),
    ]);
    if (!hdr) throw new Error('timed out');
    const { data: src, width: w, height: h } = hdr.image as unknown as { data: Float32Array; width: number; height: number };
    const { data, light } = readSky(src, w, h, Math.atan2(sunPos[2], sunPos[0]) / (2 * Math.PI) + 0.5);
    const half = new Uint16Array(data.length);
    for (let i = 0; i < data.length; i++) half[i] = THREE.DataUtils.toHalfFloat(data[i]);
    const t = new THREE.DataTexture(half, w, h, THREE.RGBAFormat, THREE.HalfFloatType, THREE.EquirectangularReflectionMapping, THREE.RepeatWrapping, THREE.ClampToEdgeWrapping, THREE.LinearFilter, THREE.LinearFilter);
    t.colorSpace = THREE.LinearSRGBColorSpace; t.generateMipmaps = false; t.flipY = false; t.needsUpdate = true;
    hdr.dispose();
    sky = { texture: t, light };
    console.log('[stretch] sky ready', w, h, 'sun elevation', light.sunElev.toFixed(1), 'haze', light.fog.toArray().map((v) => +v.toFixed(3)).join(' '));
    return sky;
  } catch (e) { console.warn('[stretch] the sky panorama did not load: the usual clear sky stays', e); return null; }
}
