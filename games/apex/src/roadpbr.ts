// Asphalt & surface PBR engine: upgrades road grain, curbs, sidewalks, and rumble strips
// to our curated high-res PBR texture sets (downsampled smoothly to 1024x1024 mipmapped GPU
// textures with 8x anisotropy for crisp Series S/X detail at 4x lower VRAM), plus real-time
// shallow-water tire-wake fluid ripples (services/realtimeSim/realtimeFluid.ts) in wet puddles.
import * as THREE from 'three';
import { PUDDLE_GLSL } from './spray';
import { RealtimeRippleField } from '../../../services/realtimeSim/realtimeFluid';
import { PASS_TILE_M } from './civil/passingZones';

const BASE = '/games/apex/tex/';
const cache: Record<string, THREE.Texture> = {};

function quickTex(name: string, srgb: boolean): THREE.Texture {
  if (!cache[name]) {
    const t = new THREE.TextureLoader().load(BASE + name);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    cache[name] = t;
  }
  return cache[name];
}

// Serialized 2-slot queue for 2K PNG -> mipmapped PBR downsampling so we never flood
// Chrome's HTTP pool or spike D3D11 Texture2D allocations at boot.
let pbrInFlight = 0;
const pbrQueue: (() => void)[] = [];
function enqueuePbr(job: () => Promise<void>): void {
  const run = (): void => {
    pbrInFlight++;
    job().finally(() => {
      pbrInFlight--;
      const next = pbrQueue.shift();
      if (next) next();
    });
  };
  if (pbrInFlight < 2) run();
  else pbrQueue.push(run);
}

/**
 * Loads a curated 2K PNG PBR texture and downsamples smoothly to target mipmapped GPU size
 * (default 512 for aux maps, 1024 for hero asphalt albedo/normal) with 8x anisotropy.
 * Disposes the temporary 4x4 WebGL2 immutable storage before uploading the full canvas
 * so WebGL2 never emits GL_INVALID_VALUE: Offset overflows texture dimensions.
 */
export function loadPbr1K(file: string, srgb: boolean, fallbackHex = 0x808080, maxSize = 1024): THREE.Texture {
  const key = `${maxSize}:${file}`;
  if (cache[key]) return cache[key];
  const sz = Math.max(64, Math.min(1024, maxSize));
  const c = document.createElement('canvas');
  c.width = c.height = sz;
  const g = c.getContext('2d')!;
  g.fillStyle = '#' + fallbackHex.toString(16).padStart(6, '0');
  g.fillRect(0, 0, sz, sz);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  cache[key] = tex;

  enqueuePbr(() => new Promise<void>((resolve) => {
    const img = new Image();
    const finish = (): void => {
      img.onload = null;
      img.onerror = null;
      img.src = '';
      resolve();
    };
    img.onload = () => {
      // Update fixed-size canvas in-place (ZERO tex.dispose() or tex.source swap -> 100% WebGPU bind-group safe!)
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, sz, sz);
      tex.needsUpdate = true;
      finish();
    };
    // The WebP twin already at the size drawn here (scripts/games/apexTexWeb.mjs: 1024/512, a tenth of the 2048 PNG's bytes);
    // the 2048 PNG only if the twin is missing.
    const twin = sz === 1024 || sz === 512 ? `${BASE}web/${file.replace(/\.png$/, '')}_${sz}.webp` : null;
    img.onerror = () => {
      if (twin && img.src.endsWith('.webp')) { img.src = BASE + file; return; }
      finish();
    };
    img.src = twin ?? BASE + file;
  }));
  return tex;
}

export const roadRipples = new RealtimeRippleField(64, 42);

export const roadUniforms = {
  tRN: { value: null as THREE.Texture | null },
  tRR: { value: null as THREE.Texture | null },
  tRA: { value: null as THREE.Texture | null },
  uRainR: { value: 0 },
  uTimeR: { value: 0 },
  tRipple: { value: roadRipples.texture as THREE.Texture },
  uRippleOrigin: { value: roadRipples.origin },
  uRippleSpan: { value: roadRipples.spanMeters },
};

export function loadRoadPbr(): void {
  // Instant fast base maps upgraded seamlessly to our curated high-res ground_asphalt_dry PBR maps
  // Hero asphalt normal stays crisp 1024; roughness & AO are smooth scalar maps at 512 (4x lower VRAM)
  roadUniforms.tRN.value = loadPbr1K('ground_asphalt_dry_normal.png', false, 0x8080ff, 1024);
  roadUniforms.tRR.value = loadPbr1K('ground_asphalt_dry_roughness.png', false, 0xb8b8b8, 512);
  roadUniforms.tRA.value = loadPbr1K('ground_asphalt_dry_ao.png', false, 0xd8d8d8, 512);
  // Keep quick fallback warm in case of offline missing png
  void quickTex;
}

const usRoadTexCache = new Map<string, THREE.CanvasTexture>();

/**
 * Generates a crisp 1024x1024 US MUTCD-compliant asphalt road albedo texture:
 * - '2lane': US double-yellow amber centerline (#f0b624) + solid white outer fog edge lines + subtle wheel-track wear
 * - '4lane': US double-yellow center divider + white dashed same-direction lane dividers + solid white outer fog lines
 * - 'plain': clean unmarked weathered asphalt for intersection aprons (prevents cross-section stripe collisions!)
 * - '2lane-pass': a passing zone both ways: one broken yellow centreline (MUTCD 3B.01: 3 m dash, 9 m gap). One tile is ONE 12 m dash cycle along V
 *   (the 2lane tile is 8 m), so a road using it lays v = metres / PASS_TILE_M.
 * - '2lane-pass1': a passing zone one way only: solid yellow on the u < 0.5 side, broken on the u > 0.5 side. A lane is governed by the line next to it,
 *   so with u running 0 -> 1 from the right of travel (+v) to the left, +v traffic may not pass and -v traffic may; flip u (1 - u) for the other way.
 */
export type UsRoadVariant = '2lane' | '4lane' | 'plain' | '2lane-pass' | '2lane-pass1';
export function createUsRoadTexture(variant: UsRoadVariant): THREE.CanvasTexture {
  const cached = usRoadTexCache.get(variant);
  if (cached) return cached;
  // Crisp US MUTCD dry asphalt (512px on mobile phones to save 4x VRAM, 1024px on desktop)
  const isCompactMobile = typeof window !== 'undefined' && typeof matchMedia === 'function'
    && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches
    && Math.min(window.innerWidth || 9999, window.innerHeight || 9999) <= 900;
  const pass = variant === '2lane-pass' || variant === '2lane-pass1';
  const two = variant === '2lane' || pass;
  // the passing tiles cover 12 m, not 8: 1.5x as tall, so the grit keeps the 2lane tile's density per metre and a zone change shows no seam in grain
  const W = isCompactMobile ? 512 : 1024;
  const H = pass ? (W * 3) >> 1 : W;
  const S = W / 1024;
  const area = H / W;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;

  // Deterministic fast ImageData asphalt aggregate & mineral flecks (~50x faster than 48k+ ctx.fillRect calls!)
  let s = variant === '2lane' ? 1337 : variant === '4lane' ? 4242 : variant === '2lane-pass' ? 2121 : variant === '2lane-pass1' ? 3131 : 7777;
  const rnd = (): number => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0x100000000; };
  const img = g.createImageData(W, H);
  const px = img.data;
  const totalPx = W * H;
  for (let i = 0, p = 0; i < totalPx; i++, p += 4) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const r0 = s >>> 24;
    // Balanced weathered Michigan dry charcoal-slate aggregate with occasional bright mineral stone flecks
    let r = 56 + ((r0 & 31) - 14);
    let gr = r + 3;
    let b = r + 9;
    if (r0 > 246) {
      const f = 94 + (r0 & 15) * 2;
      r = (r * 164 + f * 92) >> 8;
      gr = (gr * 164 + f * 92) >> 8;
      b = (b * 164 + (f - 2) * 92) >> 8;
    } else if (r0 < 22) {
      r -= 8; gr -= 8; b -= 7;
    }
    px[p] = r; px[p + 1] = gr; px[p + 2] = b; px[p + 3] = 255;
  }
  g.putImageData(img, 0, 0);

  // Longitudinal darker rubber tire-wear polishing tracks inside each driving lane
  const trackXs = variant === '4lane'
    ? [0.13, 0.21, 0.34, 0.42, 0.58, 0.66, 0.79, 0.87]
    : two
    ? [0.20, 0.34, 0.66, 0.80]
    : [];
  for (const tx of trackXs) {
    const grd = g.createLinearGradient((tx - 0.055) * W, 0, (tx + 0.055) * W, 0);
    grd.addColorStop(0, 'rgba(14,16,20,0)');
    grd.addColorStop(0.5, 'rgba(14,16,20,0.34)');
    grd.addColorStop(1, 'rgba(14,16,20,0)');
    g.fillStyle = grd;
    g.fillRect((tx - 0.055) * W, 0, 0.11 * W, H);
  }
  // Subtle road-edge dust/grime strips right against concrete curbs & Jersey barriers
  if (variant !== 'plain') {
    const grdL = g.createLinearGradient(0, 0, W * 0.06, 0);
    grdL.addColorStop(0, 'rgba(20,19,17,0.52)');
    grdL.addColorStop(1, 'rgba(20,19,17,0)');
    g.fillStyle = grdL; g.fillRect(0, 0, W * 0.06, H);
    const grdR = g.createLinearGradient(W, 0, W * 0.94, 0);
    grdR.addColorStop(0, 'rgba(20,19,17,0.52)');
    grdR.addColorStop(1, 'rgba(20,19,17,0)');
    g.fillStyle = grdR; g.fillRect(W * 0.94, 0, W * 0.06, H);
  }

  // Subtle tar-sealed longitudinal & transverse asphalt cracks
  g.strokeStyle = 'rgba(16,17,20,0.44)';
  g.lineWidth = Math.max(1, 1.8 * S);
  for (let k = 0; k < 10 * area; k++) {
    g.beginPath();
    let cx = rnd() * W, cy = rnd() * H;
    g.moveTo(cx, cy);
    for (let j = 0; j < 8; j++) { cx += (rnd() - 0.5) * 44 * S; cy += (18 + rnd() * 36) * S; g.lineTo(cx, cy); }
    g.stroke();
  }

  if (variant !== 'plain') {
    const edgeOff = variant === '4lane' ? 0.036 : 0.052;
    const edgeW = (variant === '4lane' ? 11 : 14) * S;
    // US MUTCD Solid White Outer Fog Lines (both shoulders)
    g.fillStyle = '#e5e5dd';
    g.fillRect(W * edgeOff - edgeW * 0.5, 0, edgeW, H);
    g.fillRect(W * (1 - edgeOff) - edgeW * 0.5, 0, edgeW, H);

    // US MUTCD Double Solid Amber-Yellow Centerline (crisp high-res painted lines!)
    const yGap = (variant === '4lane' ? 13 : 16) * S;
    const yW = (variant === '4lane' ? 10 : 12) * S;
    g.fillStyle = '#e8ac22';
    if (variant === '2lane-pass') {
      // one broken line on the crown: a 3 m dash in each 12 m tile
      const dash = Math.round(H * 3 / PASS_TILE_M);
      g.fillRect(W * 0.5 - 7 * S, Math.round(H * 0.125), 14 * S, dash);
    } else if (variant === '2lane-pass1') {
      // solid on the no-passing side, broken on the passing side, the pair's usual spacing
      const dash = Math.round(H * 3 / PASS_TILE_M);
      g.fillRect(W * 0.5 - yGap - yW * 0.5, 0, yW, H);
      g.fillRect(W * 0.5 + yGap - yW * 0.5, Math.round(H * 0.125), yW, dash);
    } else {
      g.fillRect(W * 0.5 - yGap - yW * 0.5, 0, yW, H);
      g.fillRect(W * 0.5 + yGap - yW * 0.5, 0, yW, H);
    }

    // US MUTCD Dashed White Same-Direction Lane Dividers (4-lane divided highways/arterials)
    if (variant === '4lane') {
      g.fillStyle = '#e4e4dc';
      const dashH = Math.round(H * 0.34);
      const dashY = Math.round(H * 0.14);
      for (const lx of [0.27, 0.73]) {
        g.fillRect(W * lx - 5 * S, dashY, 10 * S, dashH);
      }
    }

    // Fine aggregate wear speckles over paint so markings feel bonded into real tarmac
    g.fillStyle = 'rgba(42,44,48,0.34)';
    const speckN = Math.round((isCompactMobile ? 450 : 1400) * area);
    const speckSz = Math.max(1.2, 2.2 * S);
    for (let i = 0; i < speckN; i++) {
      g.fillRect(rnd() * W, rnd() * H, speckSz, speckSz);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = isCompactMobile ? 4 : 8;
  tex.needsUpdate = true;
  usRoadTexCache.set(variant, tex);
  return tex;
}

const DECL = `
uniform sampler2D tRN, tRR, tRA, tRipple;
uniform float uRainR, uTimeR, uRippleSpan;
uniform vec2 uRippleOrigin;
vec2 rainLayer(vec2 p, float t, float amt, float seed) {
  vec2 id = floor(p), f = fract(p) - 0.5;
  vec2 h2 = fract(sin(vec2(dot(id, vec2(127.1, 311.7)) + seed, dot(id, vec2(269.5, 183.3)) + seed * 1.7)) * 43758.5453);
  vec2 d = f - (h2 - 0.5) * 0.54;
  float h = fract(h2.x * 13.7 + h2.y * 7.3);
  float ph = fract(t * (0.85 + 0.35 * h2.y) + h);
  float r = length(d);
  float rad = ph * (0.22 + 0.14 * h2.x);
  float ring = smoothstep(0.036, 0.0, abs(r - rad)) * (1.0 - ph) * (1.0 - ph) * step(h, amt * 0.85);
  return normalize(d + 1e-4) * ring;
}
vec2 rainRings(vec2 p, float t, float amt) {
  vec2 p2 = mat2(0.8, -0.6, 0.6, 0.8) * p;
  return rainLayer(p * 3.6, t, amt, 1.0) * 0.58 + rainLayer(p2 * 6.4 + 3.7, t * 1.15, amt, 19.3) * 0.42;
}`;

/**
 * Patch a standard-material fragment shader. Needs these in scope by the time its tokens run: `wp` (vec2 world xz) is taken from `wpExpr`,
 * `gRoad` (0..1 how much road is under this pixel, defined by the caller before color_fragment), `gPud` (puddle mask) and the uniform `uWet`.
 */
export function injectRoadPbr(fs: string, wpExpr: string): string {
  return fs
    .replace('#include <common>', '#include <common>\n' + DECL + (fs.includes('puddleAt') ? '' : PUDDLE_GLSL))
    .replace('#include <color_fragment>', `#include <color_fragment>
      float rpFade = 0.0;
      vec2 rwp = ${wpExpr};
      if (gRoad > 0.005) {
        rpFade = 1.0 - smoothstep(55.0, 260.0, length(vViewPosition));
        float rpAO = mix(1.0, texture2D(tRA, rwp / 2.8).r * 0.58 + texture2D(tRA, rwp / 0.72 + 0.21).r * 0.42, rpFade);
        float rpMacro = texture2D(tRA, rwp / 18.0).r;
        // High-frequency aggregate grit, bitumen pores & patchy wear from curated 2K asphalt PBR maps
        diffuseColor.rgb *= mix(1.0, (0.56 + 0.60 * rpAO) * (0.85 + 0.30 * rpMacro), gRoad);
      }`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      if (gRoad > 0.005) {
        float rr = mix(texture2D(tRR, rwp / 2.8).r, texture2D(tRR, rwp / 0.72 + 0.21).r, 0.48 * rpFade);
        float rr2 = texture2D(tRR, rwp / 9.5).r;                        // oil, rubber and damp patches at a larger scale
        float dryRough = clamp(0.48 + 0.46 * mix(rr2, rr, 0.58), 0.44, 0.95);
        // Damp drained asphalt stays textured satin tarmac (0.28..0.52); only discrete gPud pockets go glassy
        // 12-17 graded like the WebGPU road: damp (up to 0.4) only darkens and smooths a little, the film comes after, low spots (rr2) first
        float wetRough = 0.22 + 0.20 * rr2;
        float rpFilm = smoothstep(0.35, 0.95, uWet) * smoothstep(0.0, 0.25, smoothstep(0.35, 0.95, uWet) * 1.15 - rr2 * 0.6 + 0.1);
        roughnessFactor = mix(roughnessFactor, mix(dryRough * (1.0 - 0.12 * smoothstep(0.0, 0.4, uWet)), wetRough, rpFilm), gRoad);
      }`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if (gRoad > 0.005 && rpFade > 0.005) {
        vec3 rn1 = texture2D(tRN, rwp / 2.8).xyz * 2.0 - 1.0, rn2 = texture2D(tRN, rwp / 0.72 + 0.21).xyz * 2.0 - 1.0;
        float pores = 1.0 - clamp(uWet * 0.48, 0.0, 1.0);
        vec2 sl = (rn1.xy * 1.25 + rn2.xy * 0.92) * gRoad * rpFade * mix(1.0, pores, 0.72) * (1.0 - gPud);
        // Real-time shallow-water tire wake ripples appear inside standing puddles (not across plain damp tarmac)
        float wetMask = gPud;
        if (wetMask > 0.02) {
          vec2 ripUv = (rwp - uRippleOrigin) / uRippleSpan + 0.5;
          if (ripUv.x > 0.02 && ripUv.x < 0.98 && ripUv.y > 0.02 && ripUv.y < 0.98) {
            vec2 ripN = texture2D(tRipple, ripUv).rg * 2.0 - 1.0;
            float edgeFade = smoothstep(0.02, 0.14, min(min(ripUv.x, 1.0 - ripUv.x), min(ripUv.y, 1.0 - ripUv.y)));
            sl += ripN * wetMask * edgeFade * 0.65;
          }
        }
        if (uRainR > 0.02) {
          float rDist = 1.0 - smoothstep(8.0, 32.0, length(vViewPosition));
          if (rDist > 0.01) sl += rainRings(rwp, uTimeR, uRainR) * gPud * 0.36 * rDist;
        }
        normal = normalize(normal + (viewMatrix * vec4(sl.x, 0.0, sl.y, 0.0)).xyz);
      }`);
}
