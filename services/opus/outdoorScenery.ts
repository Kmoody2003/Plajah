// Opus 8.4 — outdoor venue scenery: a live photographic plate, real terrain and instanced foliage.
//
// Three layers so an open-air venue reads as a place, not a render:
//   far   a photoreal panoramic plate (public/opus/plates, made by scripts/opus/generateOutdoorPlates.mjs)
//         on a cylinder past the terrain. A shader keeps it alive: clouds drift and morph, stars
//         twinkle, far windows and street lights flicker, and the light breathes slowly. Only the
//         sky moves (the plate's sky mask says where), so hills and skylines stay solid.
//   mid   a noise-shaped terrain ring rising from the lawn edge toward the plate's hills, and
//         instanced trees / shrubs / cypresses / rocks standing on it. Camera moves give true
//         parallax against the plate, which is what stops it reading as a backdrop.
//   life  wind sway in every tree (vertex shader, per-instance phase), fireflies in the woods.
//
// Cost: each layer is one draw call per kind (InstancedMesh / merged geometry); no shadows.

import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ConcertHallSpec } from './concertVenues';

export interface OutdoorScenery {
  /** Advance the living parts (sky, lights, wind). `timeSec` is the stage's animation clock. */
  update: (timeSec: number) => void;
  dispose: () => void;
}

interface PlateInfo {
  file: string;
  skyMask?: string;
  width: number;
  height: number;
  horizonFrac: number;
}

const PLATE_BASE = '/opus/plates/';
let plateManifest: Promise<Record<string, PlateInfo>> | null = null;
function loadPlateManifest(): Promise<Record<string, PlateInfo>> {
  plateManifest ??= fetch(`${PLATE_BASE}plates.json`)
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}));
  return plateManifest;
}

// ── deterministic noise ─────────────────────────────────────────────────────
function hash2(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, seed: number, oct = 4): number {
  let s = 0, amp = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += amp * valueNoise(x * f, y * f, seed + i * 17); f *= 2.03; amp *= 0.5; }
  return s;
}
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

// ── per-venue look ──────────────────────────────────────────────────────────
type FoliageKind = 'conifer' | 'broadleaf' | 'birch' | 'cypress' | 'shrub' | 'rock' | 'grass';
interface SceneryLook {
  ground: [number, number];          // low / high terrain colours
  hillHeight: number;                // metres of the berm that rings the lawn
  /** How far the ground falls away past the berm (metres at the rim). The plates are vistas taken
   *  from high ground, so the venue sits on a crest and the photo's valley shows over its edge;
   *  flat ground out to the plate would hide everything below the horizon. */
  rimDrop: number;
  foliage: Array<{ kind: FoliageKind; count: number; rMin: number; rMax: number; scale: [number, number]; color: [number, number] }>;
  fireflies: number;
  /** Plate exposure (scene is tone-mapped, the plate is not). */
  exposure: number;
  /** Where the true horizon (far ridge, water line) sits in the plate, from the bottom. Set by eye:
   *  the mask's edge is the nearest silhouette (a treeline), far too high for perspective. */
  eyeFrac: number;
  /** Open water behind the stage (harbour): no land or foliage in the -z sector. */
  waterBehind?: boolean;
}
const LOOKS: Record<string, SceneryLook> = {
  'hollywood-bowl-shell': {
    ground: [0x14130f, 0x24221a], hillHeight: 4, rimDrop: 16,
    foliage: [
      { kind: 'shrub', count: 340, rMin: 17, rMax: 54, scale: [0.7, 1.6], color: [0x1d2416, 0x2c3320] },
      { kind: 'grass', count: 2200, rMin: 13, rMax: 46, scale: [0.8, 1.5], color: [0x2a2c1a, 0x3d3b22] },
      { kind: 'broadleaf', count: 46, rMin: 30, rMax: 54, scale: [0.6, 1.0], color: [0x18200f, 0x243019] },
    ],
    fireflies: 0, exposure: 0.95, eyeFrac: 0.41,
  },
  'tanglewood-shed-berkshires': {
    ground: [0x1a2413, 0x2c3a1c], hillHeight: 4, rimDrop: 7,
    foliage: [
      { kind: 'conifer', count: 150, rMin: 24, rMax: 55, scale: [0.8, 1.5], color: [0x13241a, 0x1d3322] },
      { kind: 'broadleaf', count: 110, rMin: 26, rMax: 55, scale: [0.8, 1.35], color: [0x2a3a1a, 0x4a4a22] },
      { kind: 'grass', count: 2600, rMin: 13, rMax: 46, scale: [0.9, 1.6], color: [0x24361a, 0x3a4a22] },
    ],
    fireflies: 140, exposure: 1.0, eyeFrac: 0.56,
  },
  'verona-roman-arena': {
    ground: [0x1c1813, 0x2b241b], hillHeight: 3, rimDrop: 12,
    foliage: [
      { kind: 'cypress', count: 70, rMin: 26, rMax: 52, scale: [0.85, 1.4], color: [0x101a12, 0x1a2618] },
      { kind: 'shrub', count: 170, rMin: 17, rMax: 50, scale: [0.6, 1.2], color: [0x1e2216, 0x2a2e1d] },
      { kind: 'grass', count: 1600, rMin: 13, rMax: 44, scale: [0.7, 1.2], color: [0x34321e, 0x4a4428] },
    ],
    fireflies: 0, exposure: 0.92, eyeFrac: 0.42,
  },
  'red-rocks-canyon': {
    ground: [0x3a1a10, 0x6a2e1a], hillHeight: 6, rimDrop: 10,
    foliage: [
      { kind: 'rock', count: 90, rMin: 22, rMax: 54, scale: [0.6, 2.6], color: [0x6a2c1b, 0x9a4a2c] },
      { kind: 'shrub', count: 180, rMin: 17, rMax: 52, scale: [0.4, 0.9], color: [0x2a2a1a, 0x3a3622] },
      { kind: 'grass', count: 1200, rMin: 13, rMax: 44, scale: [0.6, 1.0], color: [0x4a3a22, 0x5a4a2a] },
    ],
    fireflies: 0, exposure: 0.95, eyeFrac: 0.31,
  },
  'sydney-harbor-pavilion': {
    ground: [0x121512, 0x1d231b], hillHeight: 2.5, rimDrop: 6,
    foliage: [
      { kind: 'broadleaf', count: 60, rMin: 26, rMax: 48, scale: [0.7, 1.2], color: [0x152016, 0x1f2c1d] },
      { kind: 'rock', count: 40, rMin: 28, rMax: 50, scale: [0.4, 1.2], color: [0x2b2b2e, 0x3d3c3f] },
      { kind: 'grass', count: 1500, rMin: 13, rMax: 40, scale: [0.7, 1.2], color: [0x22301c, 0x34422a] },
    ],
    fireflies: 0, exposure: 0.92, eyeFrac: 0.52, waterBehind: true,
  },
  'waldbuhne-forest-berlin': {
    ground: [0x152014, 0x223020], hillHeight: 3.5, rimDrop: 5,
    foliage: [
      { kind: 'broadleaf', count: 170, rMin: 22, rMax: 55, scale: [0.9, 1.6], color: [0x14261a, 0x223a22] },
      { kind: 'birch', count: 70, rMin: 22, rMax: 50, scale: [0.9, 1.4], color: [0x2a3a1e, 0x3a4a26] },
      { kind: 'grass', count: 2600, rMin: 13, rMax: 46, scale: [0.9, 1.6], color: [0x223a1e, 0x34502a] },
    ],
    fireflies: 220, exposure: 1.0, eyeFrac: 0.48,
  },
};

// Keep scenery off the stage, the audience terraces and the camera rails: the stage spans
// x ±9 at z -12..0, the audience x ±12 at z 0..26.
function inWater(x: number, z: number, look: SceneryLook): boolean {
  return Boolean(look.waterBehind) && z < -8 && Math.abs(x) < -z * 1.6;
}
function blocked(x: number, z: number): boolean {
  if (Math.abs(x) < 13 && z > -16 && z < 30) return true;
  if (z < -10 && Math.abs(x) < 11 && z > -26) return true; // keep the view over the stage open
  return false;
}

/** Terrain height: 0 on the lawn, a noisy berm around it, then the slope falling away to the rim. */
function terrainHeight(x: number, z: number, look: SceneryLook, seed: number): number {
  if (inWater(x, z, look)) return -0.5;
  const r = Math.hypot(x, z + 2);
  const n = fbm(x * 0.045, z * 0.045, seed) * 0.75 + fbm(x * 0.13, z * 0.13, seed + 5) * 0.25;
  const berm = THREE.MathUtils.smoothstep(r, 22, 32) * (1 - THREE.MathUtils.smoothstep(r, 36, 48));
  const fall = THREE.MathUtils.smoothstep(r, 34, 57);
  // the fall is uneven too, so the crest line against the plate is a ridge, not a lathe edge
  const crest = 0.7 + 0.6 * fbm(Math.atan2(z + 2, x) * 3.1, 0.5, seed + 23, 3);
  return berm * look.hillHeight * (0.45 + 0.9 * n) - fall * fall * look.rimDrop * crest - 0.02;
}

// ── archetype geometry (built once, merged, vertex-coloured) ─────────────────
function mergeGeos(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of prepared) n += g.getAttribute('position').count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const g of prepared) {
    const p = g.getAttribute('position'), q = g.getAttribute('normal'), c = g.getAttribute('color');
    for (let i = 0; i < p.count; i++, o++) {
      pos.set([p.getX(i), p.getY(i), p.getZ(i)], o * 3);
      nor.set([q.getX(i), q.getY(i), q.getZ(i)], o * 3);
      col.set(c ? [c.getX(i), c.getY(i), c.getZ(i)] : [1, 1, 1], o * 3);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}
function tint(g: THREE.BufferGeometry, rgb: number, jitter = 0.08, seed = 1): THREE.BufferGeometry {
  const r = rng(seed);
  const p = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  const c = new Float32Array(p.count * 3);
  const base = new THREE.Color(rgb);
  for (let i = 0; i < p.count; i++) {
    // lighter toward the top and on sky-facing leaves, darker underneath (cheap crown occlusion)
    const up = nrm ? nrm.getY(i) : 0;
    const k = (1 + (r() - 0.5) * jitter * 2 + p.getY(i) * 0.015) * (0.62 + 0.38 * (up * 0.5 + 0.5));
    c.set([base.r * k, base.g * k, base.b * k], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
/** Lumpy blob: an icosphere pushed out by noise, so crowns and rocks are never perfect spheres. */
function lumpy(radius: number, detail: number, amount: number, seed: number, squashY = 1): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  const p = g.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = valueNoise(v.x * 1.7 + seed, v.y * 1.7, seed) * 0.6 + valueNoise(v.x * 4.1, v.z * 4.1 + seed, seed + 3) * 0.4
      + (valueNoise(v.y * 9.3 + seed, v.z * 9.3 - v.x * 3.1, seed + 7) - 0.5) * 0.35; // leaf clumps
    v.multiplyScalar(1 + (n - 0.5) * amount);
    v.y *= squashY;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  // Icosahedra come unindexed: weld them first or every face gets its own flat normal (faceted, CG).
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const w = mergeVertices(g);
  g.dispose();
  w.computeVertexNormals();
  return w;
}
const TRUNK = 0x2e2218;
function archetype(kind: FoliageKind, leaf: number, seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const trunk = (h: number, rad: number, col = TRUNK) => {
    const t = new THREE.CylinderGeometry(rad * 0.7, rad, h, 6, 1);
    t.translate(0, h / 2, 0);
    parts.push(tint(t, col, 0.05, seed));
  };
  switch (kind) {
    case 'conifer': {
      trunk(2.2, 0.22);
      for (let i = 0; i < 4; i++) {
        const h = 3.6 - i * 0.55, rad = 2.3 - i * 0.48;
        const c = new THREE.ConeGeometry(rad, h, 9, 2);
        const pp = c.getAttribute('position');
        for (let k = 0; k < pp.count; k++) { const y = pp.getY(k); pp.setX(k, pp.getX(k) * (1 + (r() - 0.5) * 0.25)); pp.setZ(k, pp.getZ(k) * (1 + (r() - 0.5) * 0.25)); pp.setY(k, y); }
        c.computeVertexNormals();
        c.translate(0, 2.0 + i * 1.75 + h / 2, 0);
        parts.push(tint(c, leaf, 0.12, seed + i));
      }
      break;
    }
    case 'broadleaf': {
      trunk(3.4, 0.28);
      for (let i = 0; i < 5; i++) {
        const b = lumpy(1.5 + r() * 0.9, 3, 0.55, seed + i, 0.8);
        b.translate((r() - 0.5) * 2.4, 4.4 + r() * 1.8, (r() - 0.5) * 2.4);
        parts.push(tint(b, leaf, 0.14, seed + i));
      }
      break;
    }
    case 'birch': {
      trunk(6.5, 0.16, 0xc9c3b5);
      for (let i = 0; i < 4; i++) {
        const b = lumpy(0.9 + r() * 0.6, 2, 0.6, seed + i, 1.1);
        b.translate((r() - 0.5) * 1.6, 5.2 + i * 0.9, (r() - 0.5) * 1.6);
        parts.push(tint(b, leaf, 0.16, seed + i));
      }
      break;
    }
    case 'cypress': {
      trunk(0.8, 0.18);
      const c = lumpy(1, 3, 0.3, seed, 1);
      c.scale(0.85, 5.2, 0.85);
      c.translate(0, 5.6, 0);
      parts.push(tint(c, leaf, 0.1, seed));
      break;
    }
    case 'shrub': {
      for (let i = 0; i < 3; i++) {
        const b = lumpy(0.55 + r() * 0.35, 2, 0.65, seed + i, 0.7);
        b.translate((r() - 0.5) * 0.9, 0.35 + r() * 0.2, (r() - 0.5) * 0.9);
        parts.push(tint(b, leaf, 0.16, seed + i));
      }
      break;
    }
    case 'grass': {
      // a tuft: thin leaning blades, so the lawn has a nap instead of a flat colour
      for (let i = 0; i < 7; i++) {
        const h = 0.28 + r() * 0.42;
        const b = new THREE.ConeGeometry(0.035, h, 3, 1);
        b.translate(0, h / 2, 0);
        b.rotateZ((r() - 0.5) * 0.7);
        b.rotateX((r() - 0.5) * 0.7);
        b.translate((r() - 0.5) * 0.35, 0, (r() - 0.5) * 0.35);
        parts.push(tint(b, leaf, 0.22, seed + i));
      }
      break;
    }
    case 'rock': {
      const b = lumpy(1, 3, 0.8, seed, 0.75);
      // sandstone strata: banded colour by height
      const p = b.getAttribute('position');
      const c = new Float32Array(p.count * 3);
      const base = new THREE.Color(leaf);
      for (let i = 0; i < p.count; i++) {
        const band = 0.86 + 0.14 * Math.sin(p.getY(i) * 9 + seed);
        c.set([base.r * band, base.g * band, base.b * band], i * 3);
      }
      b.setAttribute('color', new THREE.BufferAttribute(c, 3));
      b.translate(0, 0.35, 0);
      parts.push(b);
      break;
    }
  }
  return mergeGeos(parts);
}

/** A weathered sandstone fin for the canyon venue: an icosphere carved by noise, stepped into
 *  strata ledges, banded in colour and streaked with dark desert varnish running downhill.
 *  Unit size (about ±1); the caller scales it into a fin. Vertex-coloured, smooth normals. */
export function sandstoneFin(seed: number, base = 0x8a3d28): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 10);
  const p = g.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const big = fbm(v.x * 1.3 + seed, v.y * 1.1 + v.z * 1.3, seed, 4);
    // strata: radius steps in and out with height, so ledges catch the light
    const layer = v.y * 7.5 + big * 1.6;
    const ledge = Math.abs((layer % 1 + 1) % 1 - 0.5) * 2; // triangle 0..1
    const pits = valueNoise(v.x * 9 + seed, v.y * 9 + v.z * 9, seed + 5);
    const k = 1 + (big - 0.5) * 0.55 + (ledge - 0.5) * 0.07 + (pits - 0.5) * 0.05;
    v.multiplyScalar(k);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const w = mergeVertices(g);
  g.dispose();
  w.computeVertexNormals();
  const wp = w.getAttribute('position');
  const col = new Float32Array(wp.count * 3);
  const c0 = new THREE.Color(base), light = new THREE.Color(0xb8663e), varnish = new THREE.Color(0x3a1a12);
  const tmp = new THREE.Color();
  for (let i = 0; i < wp.count; i++) {
    const x = wp.getX(i), y = wp.getY(i), z = wp.getZ(i);
    const band = 0.5 + 0.5 * Math.sin(y * 13 + fbm(x * 2, z * 2, seed + 9, 2) * 4);
    tmp.copy(c0).lerp(light, band * 0.35);
    // varnish streaks: thin in x/z, long in y, strongest below overhangs
    const streak = valueNoise(x * 14 + seed, z * 14, seed + 13) * valueNoise(x * 3, y * 0.8 + z * 3, seed + 17);
    tmp.lerp(varnish, Math.min(0.55, Math.max(0, streak * 1.6 - 0.35)));
    col.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  w.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return w;
}

/** Wind sway in the vertex shader: sway grows with height, each instance on its own phase. */
function windMaterial(sway: number): { mat: THREE.MeshStandardMaterial; time: { value: number } } {
  const time = { value: 0 };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  if (sway > 0) {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uWindTime = time;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
#ifdef USE_INSTANCING
          float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
#else
          float ph = 0.0;
#endif
          float hgt = max(0.0, transformed.y - 1.0);
          float gust = 0.6 + 0.4 * sin(uWindTime * 0.21 + ph * 0.3);
          transformed.x += sin(uWindTime * 1.13 + ph) * ${sway.toFixed(4)} * hgt * hgt * gust;
          transformed.z += cos(uWindTime * 0.87 + ph * 1.7) * ${(sway * 0.6).toFixed(4)} * hgt * hgt * gust;`,
        );
    };
  }
  return { mat, time };
}

// ── the live plate ──────────────────────────────────────────────────────────
const PLATE_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const PLATE_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform sampler2D uSky;
uniform float uTime;
uniform float uExposure;
uniform vec3 uHaze;
uniform float uHorizon;
varying vec2 vUv;

float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y);
}
float fbm2(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vn(p); p *= 2.07; a *= 0.5; } return s; }

void main() {
  vec2 uv = vUv;
  float sky = texture2D(uSky, uv).r;
  float skyCore = smoothstep(0.35, 1.0, sky);

  // Clouds drift and slowly morph: a moving domain warp, only where the mask says sky.
  vec2 q = uv * vec2(5.0, 2.6);
  vec2 warp = vec2(fbm2(q + vec2(uTime * 0.010, 0.0)), fbm2(q + vec2(3.1, uTime * 0.007))) - 0.5;
  vec2 suv = uv + skyCore * (warp * 0.007 + vec2(sin(uTime * 0.013) * 0.0025, 0.0));
  vec3 col = texture2D(uMap, suv).rgb;

  // Point lights (stars in the sky, windows and street lights on land): a pixel brighter than
  // its blurred surroundings. Stars twinkle fast; land lights shimmer slowly and rarely blink.
  vec3 blur = texture2D(uMap, uv, 3.5).rgb;
  float pt = max(0.0, dot(col - blur, vec3(0.3, 0.5, 0.2)));
  vec2 cell = floor(uv * vec2(900.0, 450.0));
  float rnd = h21(cell);
  float twinkle = 0.55 + 0.45 * sin(uTime * (2.0 + 4.0 * rnd) + rnd * 40.0);
  float shimmer = 0.85 + 0.15 * sin(uTime * (0.6 + rnd) + rnd * 20.0) * sin(uTime * 0.17 + rnd * 7.0);
  col += pt * 2.2 * mix((shimmer - 1.0), (twinkle - 0.7), sky);

  // The light over the hour: a slow breath in exposure and a horizon glow that ebbs.
  float breath = 1.0 + 0.035 * sin(uTime * 0.021) + 0.015 * sin(uTime * 0.057 + 1.3);
  float glowBand = exp(-pow((uv.y - uHorizon) / 0.07, 2.0));
  col *= breath * (1.0 + glowBand * 0.06 * sin(uTime * 0.031));

  // Haze toward the horizon so the plate sits in the same air as the 3D terrain in front of it.
  col = mix(col, uHaze, glowBand * 0.18);

  float topFade = 1.0 - smoothstep(0.72, 0.985, uv.y);
  gl_FragColor = vec4(col * uExposure, topFade);
  #include <colorspace_fragment>
}`;

function buildPlate(
  group: THREE.Group,
  hall: ConcertHallSpec,
  look: SceneryLook,
  skyDomeMat: THREE.MeshBasicMaterial | null,
  owned: THREE.Texture[],
  timeUniform: { value: number },
  isAlive: () => boolean,
): void {
  void loadPlateManifest().then((man) => {
    const info = man[hall.id];
    if (!info || !isAlive()) return;
    const loader = new THREE.TextureLoader();
    const mapP = loader.loadAsync(PLATE_BASE + info.file);
    const skyP = info.skyMask ? loader.loadAsync(PLATE_BASE + info.skyMask) : Promise.resolve(null);
    void Promise.all([mapP, skyP]).then(([map, skyTex]) => {
      if (!isAlive()) { map.dispose(); skyTex?.dispose(); return; }
      map.colorSpace = THREE.SRGBColorSpace;
      map.wrapS = THREE.MirroredRepeatWrapping;
      map.anisotropy = 4;
      owned.push(map);
      let sky: THREE.Texture;
      if (skyTex) {
        sky = skyTex;
      } else {
        const d = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
        d.needsUpdate = true;
        sky = d;
      }
      sky.wrapS = THREE.MirroredRepeatWrapping;
      owned.push(sky);

      // One image width per half circle, mirrored, so the circle closes without a seam.
      const radius = 58;
      const height = (Math.PI * radius) * (info.height / info.width);
      const eyeY = 3.2;
      const bottom = eyeY - height * look.eyeFrac;
      const geo = new THREE.CylinderGeometry(radius, radius, height, 96, 1, true);
      // Repeat the image twice around (second copy mirrored) and face it inward.
      const uvA = geo.getAttribute('uv');
      for (let i = 0; i < uvA.count; i++) uvA.setX(i, 1 - uvA.getX(i) * 2);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: map },
          uSky: { value: sky },
          uTime: timeUniform,
          uExposure: { value: look.exposure },
          uHaze: { value: new THREE.Color(hall.fogHex).convertSRGBToLinear() },
          uHorizon: { value: look.eyeFrac },
        },
        vertexShader: PLATE_VERT,
        fragmentShader: PLATE_FRAG,
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      });
      const plate = new THREE.Mesh(geo, mat);
      // Centre the first (un-mirrored) image on the view behind the stage (-z).
      plate.rotation.y = Math.PI * 0.5;
      plate.position.set(0, bottom + height / 2, -2);
      plate.renderOrder = -10;
      plate.name = 'opus_plate';
      group.add(plate);

      // Recolour the dome above the plate from the plate's own sky so the seam disappears.
      if (skyDomeMat) {
        const img = map.image as HTMLImageElement | ImageBitmap;
        const c = document.createElement('canvas');
        c.width = 32; c.height = 64;
        const g = c.getContext('2d');
        if (g) {
          g.drawImage(img as CanvasImageSource, 0, 0, 32, 64);
          const row = (y: number) => {
            const d = g.getImageData(0, y, 32, 1).data;
            let r = 0, gg = 0, b = 0;
            for (let i = 0; i < 32; i++) { r += d[i * 4]; gg += d[i * 4 + 1]; b += d[i * 4 + 2]; }
            return `rgb(${Math.round(r / 32)},${Math.round(gg / 32)},${Math.round(b / 32)})`;
          };
          const top = row(1);
          const sc = document.createElement('canvas');
          sc.width = 8; sc.height = 256;
          const sg = sc.getContext('2d');
          if (sg) {
            const grad = sg.createLinearGradient(0, 0, 0, 256);
            grad.addColorStop(0, top);
            grad.addColorStop(0.5, top);
            grad.addColorStop(0.62, row(Math.max(0, Math.round(64 * (1 - look.eyeFrac)) - 6)));
            grad.addColorStop(1, '#050406');
            sg.fillStyle = grad;
            sg.fillRect(0, 0, 8, 256);
            const t = new THREE.CanvasTexture(sc);
            t.colorSpace = THREE.SRGBColorSpace;
            skyDomeMat.map?.dispose();
            skyDomeMat.map = t;
            // The plate is drawn untoned at look.exposure; the dome must match or the seam shows.
            skyDomeMat.toneMapped = false;
            skyDomeMat.color.setScalar(look.exposure);
            skyDomeMat.needsUpdate = true;
            owned.push(t);
          }
        }
      }
    }).catch(() => { /* no plate: the procedural dome stays */ });
  });
}

/** Build the outdoor layers into `group`. `skyDomeMat` is recoloured once the plate arrives. */
export function buildOutdoorScenery(
  hall: ConcertHallSpec,
  group: THREE.Group,
  skyDomeMat: THREE.MeshBasicMaterial | null,
): OutdoorScenery {
  const look = LOOKS[hall.id];
  const owned: THREE.Texture[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const winds: Array<{ value: number }> = [];
  const time = { value: 0 };
  let alive = true;
  if (!look) return { update: () => {}, dispose: () => {} };
  const seed = hall.id.length * 7919 + hall.id.charCodeAt(0);

  // The plate cylinder rises past the dome sphere (r 64) at its top; an opaque, depth-writing dome
  // would clip it along a wavy line. The dome is the farthest thing anyway, so it just paints.
  if (skyDomeMat) skyDomeMat.depthWrite = false;
  buildPlate(group, hall, look, skyDomeMat, owned, time, () => alive);

  // ── terrain ring ──
  const terrain = new THREE.RingGeometry(12, 57, 160, 40);
  terrain.rotateX(-Math.PI / 2);
  const tp = terrain.getAttribute('position');
  const tc = new Float32Array(tp.count * 3);
  const lo = new THREE.Color(look.ground[0]), hi = new THREE.Color(look.ground[1]);
  const tmp = new THREE.Color();
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), z = tp.getZ(i) - 2;
    tp.setZ(i, z);
    const y = blocked(x, z) ? -0.02 : terrainHeight(x, z, look, seed);
    tp.setY(i, y);
    const n = fbm(x * 0.2, z * 0.2, seed + 11, 3);
    tmp.copy(lo).lerp(hi, Math.min(1, Math.max(0, n * 1.2 - 0.1 + y * 0.03)));
    tc.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  terrain.setAttribute('color', new THREE.BufferAttribute(tc, 3));
  terrain.computeVertexNormals();
  const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.97, metalness: 0 });
  // Ground detail in world space: patchy grass and bare earth at two scales, so the land never
  // reads as one flat colour between the tufts.
  terrainMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGroundXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vGroundXZ;
float gh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gn(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gh(i), gh(i + vec2(1, 0)), u.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), u.x), u.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float patchy = gn(vGroundXZ * 0.35) * 0.6 + gn(vGroundXZ * 1.7) * 0.3 + gn(vGroundXZ * 7.0) * 0.1;
  float grain = gn(vGroundXZ * 23.0);
  diffuseColor.rgb *= 0.72 + 0.5 * patchy + 0.12 * (grain - 0.5);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.25, 1.1, 0.8), smoothstep(0.62, 0.8, patchy) * 0.5);
}`);
  };
  const terrainMesh = new THREE.Mesh(terrain, terrainMat);
  terrainMesh.receiveShadow = false;
  terrainMesh.name = 'opus_terrain';
  group.add(terrainMesh);
  geos.push(terrain);
  mats.push(terrainMat);

  // ── instanced foliage / rocks ──
  const r = rng(seed);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  look.foliage.forEach((f, fi) => {
    // Two archetype variants per kind so neighbours are not clones.
    for (let variant = 0; variant < 2; variant++) {
      const leaf = new THREE.Color(f.color[0]).lerp(new THREE.Color(f.color[1]), variant * 0.7 + 0.15).getHex();
      const geo = archetype(f.kind, leaf, seed + fi * 31 + variant * 7);
      const sway = f.kind === 'rock' || f.kind === 'grass' ? 0 : f.kind === 'shrub' ? 0.010 : f.kind === 'birch' ? 0.0026 : 0.0016;
      const { mat, time: wt } = windMaterial(sway);
      winds.push(wt);
      const count = Math.round(f.count / 2);
      const inst = new THREE.InstancedMesh(geo, mat, count);
      let placed = 0;
      for (let tries = 0; placed < count && tries < count * 20; tries++) {
        const ang = r() * Math.PI * 2;
        const rad = f.rMin + Math.sqrt(r()) * (f.rMax - f.rMin);
        const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad - 2;
        if (blocked(x, z) || inWater(x, z, look)) continue;
        // clump: favour spots where low-frequency noise is high, so stands form groves and clearings
        if (f.kind !== 'rock' && f.kind !== 'grass' && fbm(x * 0.06, z * 0.06, seed + 99, 2) < 0.38 + r() * 0.12) continue;
        const sc = f.scale[0] + r() * (f.scale[1] - f.scale[0]);
        p.set(x, terrainHeight(x, z, look, seed) - (f.kind === 'grass' ? 0.04 : 0.15), z);
        q.setFromAxisAngle(up, r() * Math.PI * 2);
        if (f.kind === 'rock') {
          const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.5, 0, (r() - 0.5) * 0.5));
          q.multiply(tilt);
          s.set(sc * (0.8 + r() * 0.8), sc * (0.6 + r() * 1.2), sc * (0.8 + r() * 0.8));
        } else {
          s.set(sc * (0.9 + r() * 0.2), sc, sc * (0.9 + r() * 0.2));
        }
        m4.compose(p, q, s);
        inst.setMatrixAt(placed++, m4);
      }
      inst.count = placed;
      inst.instanceMatrix.needsUpdate = true;
      inst.castShadow = false;
      inst.receiveShadow = false;
      inst.frustumCulled = false; // one ring around the venue; bounding sphere of the archetype is wrong
      inst.name = `opus_${f.kind}_${variant}`;
      group.add(inst);
      geos.push(geo);
      mats.push(mat);
    }
  });

  // ── fireflies ──
  let fireflyMat: THREE.ShaderMaterial | null = null;
  if (look.fireflies > 0) {
    const n = look.fireflies;
    const pos = new Float32Array(n * 3), ph = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let x = 0, z = 0;
      for (let k = 0; k < 20; k++) {
        const a = r() * Math.PI * 2, rad = 18 + r() * 26;
        x = Math.cos(a) * rad; z = Math.sin(a) * rad - 2;
        if (!blocked(x, z) && !inWater(x, z, look)) break;
      }
      pos.set([x, terrainHeight(x, z, look, seed) + 0.6 + r() * 2.6, z], i * 3);
      ph[i] = r() * 100;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('phase', new THREE.BufferAttribute(ph, 1));
    fireflyMat = new THREE.ShaderMaterial({
      uniforms: { uTime: time },
      vertexShader: /* glsl */ `
        attribute float phase; uniform float uTime; varying float vA;
        void main() {
          vec3 p = position + vec3(sin(uTime * 0.31 + phase) * 0.9, sin(uTime * 0.53 + phase * 1.7) * 0.4, cos(uTime * 0.27 + phase) * 0.9);
          float blink = max(0.0, sin(uTime * (0.5 + fract(phase) * 0.6) + phase));
          vA = blink * blink * blink;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = (3.0 + 3.0 * vA) * (30.0 / -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vA;
        void main() { float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d) * vA; gl_FragColor = vec4(vec3(1.0, 0.86, 0.42) * 1.6, a); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(g, fireflyMat);
    pts.frustumCulled = false;
    pts.name = 'opus_fireflies';
    group.add(pts);
    geos.push(g);
    mats.push(fireflyMat);
  }

  return {
    update: (t: number) => {
      time.value = t;
      for (const w of winds) w.value = t;
    },
    dispose: () => {
      alive = false;
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of owned) t.dispose();
    },
  };
}
