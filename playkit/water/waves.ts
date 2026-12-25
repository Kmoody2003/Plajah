// A field of Gerstner waves, evaluated the same way on the CPU (what floats, what swims, what wades, the wake) and on
// the GPU (a surface displaced in the vertex stage and lit per pixel), so what you see and what you feel agree.
//
// The maths is Era Clash 3D's sea (games/era-clash-3d/src/core/ocean.ts): the same waves, the same crest pull capped
// below the fold, the same two-step inverse for the height under a point, the same orbital drift. What is new here is
// that the swell's strength is any field the game gives (`amp(x, z)`), not Era Clash's shore-to-open-sea ramp: Apex
// calms its water by depth and openness, so the Great Lake heaves while the river and the shallows lie nearly still.
//
// Use: `const sea = new WaveField(LAKE_CHOP, { level, amp })`, call `sea.update(dt)` each frame, ask
// `heightAt / normalAt / flowAt` (it is a `Surface` for playkit/water/buoyancy.ts and wake.ts), and on the GPU add
// `sea.displaceNode(rest, A, camDist)` to a material's position and `sea.slopeNode(rest, A, fragDist)` to its normal.
import * as THREE from 'three/webgpu';
import { float, vec2, vec3, sin, cos, smoothstep, } from 'three/tsl';
import { frameUniform as uniform } from '../render/frameUniform';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const G = 9.81;

/** Anything things can float on: a height, and optionally its slope and how the water moves. */
export interface Surface {
  heightAt(x: number, z: number): number;
  normalAt?(x: number, z: number, out?: THREE.Vector3): THREE.Vector3;
  flowAt?(x: number, z: number, out?: THREE.Vector3): THREE.Vector3;
}

export interface WaveSpec {
  /** Direction of travel (radians, 0 = +z). */
  dir: number;
  /** Wavelength (m). */
  len: number;
  /** Height of the crest above the mean at full swell (m). */
  amp: number;
  /** 0…1 how sharp the crest is (Gerstner horizontal pull; capped so crests never loop). */
  sharp?: number;
  phase?: number;
}

/** Era Clash's open sea: a brooding swell from the south-west, a cross sea from the south-east, the chop on both. */
export const OCEAN_SWELL: WaveSpec[] = [
  { dir: 0.22, len: 64, amp: 0.55, sharp: 0.55, phase: 0.0 },
  { dir: -0.42, len: 37, amp: 0.3, sharp: 0.6, phase: 1.7 },
  { dir: 0.78, len: 21, amp: 0.15, sharp: 0.7, phase: 4.1 },
  { dir: -0.95, len: 12.5, amp: 0.075, sharp: 0.7, phase: 2.6 },
  { dir: 0.35, len: 8.2, amp: 0.04, sharp: 0.6, phase: 5.3 },
  { dir: 1.4, len: 5.1, amp: 0.022, sharp: 0.5, phase: 0.9 },
  { dir: -1.9, len: 3.3, amp: 0.012, sharp: 0.4, phase: 3.3 },
  { dir: 2.6, len: 2.1, amp: 0.007, sharp: 0.3, phase: 1.2 },
];

/**
 * A big lake's chop (the Great Lakes): shorter and steeper than an ocean swell, the waves running roughly with the
 * wind at `windDir` (radians, 0 = +z), a cross sea off it, and ripples riding on both.
 */
export function lakeChop(windDir: number): WaveSpec[] {
  return [
    { dir: windDir + 0.08, len: 31, amp: 0.3, sharp: 0.55, phase: 0.0 },
    { dir: windDir - 0.52, len: 19, amp: 0.17, sharp: 0.6, phase: 1.9 },
    { dir: windDir + 0.61, len: 11.5, amp: 0.09, sharp: 0.65, phase: 4.3 },
    { dir: windDir - 0.2, len: 6.8, amp: 0.045, sharp: 0.6, phase: 2.2 },
    { dir: windDir + 1.2, len: 4.1, amp: 0.022, sharp: 0.5, phase: 5.1 },
    { dir: windDir - 1.4, len: 2.6, amp: 0.011, sharp: 0.4, phase: 0.7 },
  ];
}

export type WaveTier = 'low' | 'medium' | 'high' | 'ultra';

export interface WaveFieldOpts {
  /** Mean water level (m). */
  level: number;
  /** The swell's strength at (x, z), 0 flat … 1 as designed (shore calm, depth, sheltering). */
  amp?: (x: number, z: number) => number;
  /** low: 4 waves (3 displaced), medium 6 (4), high/ultra all (5) — Era Clash's tiers. */
  tier?: WaveTier;
}

interface W { dx: number; dz: number; k: number; w: number; a: number; q: number; ph: number; len: number }

export class WaveField implements Surface {
  readonly level: number;
  /** The water's own clock: the GPU reads it, so CPU samples and the drawn surface agree to the frame. */
  t = 0;
  /** Overall swell (0 glassy … 1 as designed … >1 a storm); eased toward `swellTarget`. */
  swell = 1; swellTarget = 1;
  /** false: the water is flat everywhere (a renderer that cannot draw the waves should not feel them either). */
  enabled = true;
  readonly uTime = uniform(0);
  readonly uSwell = uniform(1);
  private waves: W[];
  readonly nVert: number;
  private ampFn: (x: number, z: number) => number;

  constructor(specs: WaveSpec[], o: WaveFieldOpts) {
    this.level = o.level;
    this.ampFn = o.amp ?? (() => 1);
    const tier = o.tier ?? 'high';
    const nWaves = tier === 'low' ? 4 : tier === 'medium' ? 6 : specs.length;
    this.nVert = tier === 'low' ? 3 : tier === 'medium' ? 4 : 5;
    const used = specs.slice(0, nWaves);
    const nD = Math.max(1, Math.min(this.nVert, used.length));
    this.waves = used.map((s) => {
      const k = (2 * Math.PI) / s.len;
      // the horizontal pull: sharp crests, never beyond the fold (Σ q·k·a ≤ 1 over the displaced waves, at up to 1.6× swell)
      const q = Math.min(s.sharp ?? 0.5, 0.9 / (k * s.amp * 1.6 * nD));
      return { dx: Math.sin(s.dir), dz: Math.cos(s.dir), k, w: Math.sqrt(G * k), a: s.amp, q, ph: s.phase ?? 0, len: s.len };
    });
  }

  update(dt: number) {
    this.t += dt;
    this.swell += (this.swellTarget - this.swell) * Math.min(1, dt * 0.4);
    this.uTime.value = this.t; this.uSwell.value = this.enabled ? this.swell : 0;
  }

  // ── CPU ────────────────────────────────────────────────────────────────────────────────────────────
  /** The swell's strength at (x, z) (the game's field times the overall swell). */
  ampAt(x: number, z: number) { return this.enabled ? this.ampFn(x, z) * this.swell : 0; }
  private _d = new THREE.Vector3();
  /** Displacement of the surface point that rests at (x, z), at strength A. */
  displace(x: number, z: number, A = this.ampAt(x, z), out = this._d) {
    const t = this.t;
    let dx = 0, dy = 0, dz = 0;
    if (A > 0) for (const w of this.waves) {
      const f = w.k * (w.dx * x + w.dz * z) - w.w * t + w.ph, c = Math.cos(f), s = Math.sin(f), a = w.a * A;
      dx += w.q * a * w.dx * c; dz += w.q * a * w.dz * c; dy += a * s;
    }
    return out.set(dx, dy, dz);
  }
  /** The water's height at world (x, z) (undoes the crests' horizontal pull in two steps). */
  heightAt(x: number, z: number) {
    const A = this.ampAt(x, z);
    if (A <= 0) return this.level;
    let px = x, pz = z;
    for (let i = 0; i < 2; i++) { const d = this.displace(px, pz, A); px = x - d.x; pz = z - d.z; }
    return this.level + this.displace(px, pz, A).y;
  }
  /** The surface normal at world (x, z). */
  normalAt(x: number, z: number, out = new THREE.Vector3()) {
    const A = this.ampAt(x, z), t = this.t;
    let nx = 0, ny = 1, nz = 0;
    if (A > 0) for (const w of this.waves) {
      const f = w.k * (w.dx * x + w.dz * z) - w.w * t + w.ph, c = Math.cos(f), s = Math.sin(f), wa = w.k * w.a * A;
      nx -= w.dx * wa * c; nz -= w.dz * wa * c; ny -= w.q * wa * s;
    }
    return out.set(nx, ny, nz).normalize();
  }
  /** How the water moves at (x, z) (horizontal orbital velocity, m/s): floating things drift on it. */
  flowAt(x: number, z: number, out = new THREE.Vector3()) {
    const A = this.ampAt(x, z), t = this.t;
    let vx = 0, vz = 0;
    if (A > 0) for (let i = 0; i < Math.min(3, this.waves.length); i++) {
      const w = this.waves[i];
      const f = w.k * (w.dx * x + w.dz * z) - w.w * t + w.ph, s = Math.sin(f), v = w.w * w.a * A * 0.6;
      vx += w.dx * v * s; vz += w.dz * v * s;
    }
    return out.set(vx, 0, vz);
  }
  /** How fast the surface at (x, z) is rising (m/s): a body treading water rides it. */
  riseAt(x: number, z: number) {
    const A = this.ampAt(x, z), t = this.t;
    let v = 0;
    if (A > 0) for (const w of this.waves) v -= w.w * w.a * A * Math.cos(w.k * (w.dx * x + w.dz * z) - w.w * t + w.ph);
    return v;
  }

  // ── GPU (TSL) ──────────────────────────────────────────────────────────────────────────────────────
  /**
   * The Gerstner displacement (vec3) of the resting point `rest` (vec2 world xz) at strength `A` (float, the game's
   * field; the overall swell is applied here). Waves shorter than the grid can carry at `camDist` fade out.
   */
  displaceNode(rest: N, A: N, camDist?: N): N {
    let d: N = vec3(0, 0, 0);
    const AS: N = A.mul(this.uSwell);
    for (let i = 0; i < Math.min(this.nVert, this.waves.length); i++) {
      const w = this.waves[i];
      const f: N = float(w.k).mul(rest.x.mul(w.dx).add(rest.y.mul(w.dz))).sub(this.uTime.mul(w.w)).add(w.ph);
      let a: N = AS.mul(w.a);
      if (camDist) a = a.mul(smoothstep(float(w.len * 40), float(w.len * 12), camDist));
      const cf: N = cos(f), sf: N = sin(f);
      d = d.add(vec3(cf.mul(a.mul(w.q * w.dx)), sf.mul(a), cf.mul(a.mul(w.q * w.dz))));
    }
    return d;
  }
  /**
   * The waves' slope (vec2: the x and z of the unnormalised normal, to add to a `normalize(vec3(s.x, 1, s.y))`
   * style normal), every wave, the short ones fading with `fragDist`.
   */
  slopeNode(rest: N, A: N, fragDist?: N): N {
    let nx: N = float(0), nz: N = float(0);
    const AS: N = A.mul(this.uSwell);
    for (const w of this.waves) {
      const f: N = float(w.k).mul(rest.x.mul(w.dx).add(rest.y.mul(w.dz))).sub(this.uTime.mul(w.w)).add(w.ph);
      let wa: N = AS.mul(w.k * w.a);
      if (fragDist) wa = wa.mul(smoothstep(float(w.len * 60), float(w.len * 8), fragDist));
      nx = nx.sub(cos(f).mul(wa.mul(w.dx))); nz = nz.sub(cos(f).mul(wa.mul(w.dz)));
    }
    return vec2(nx, nz);
  }
}

/**
 * Short wind ripples as analytic wave trains (fragment stage, no texture): the coherent, directional capillary/chop
 * pattern Era Clash's sea gets from its short Gerstner waves, for water whose swell is flat (rivers, harbours, the
 * lee of a breakwater). Three trains fanned about `dir` (radians, 0 = +z), each moving at its deep-water speed; each
 * fades once it is shorter than the pixel footprint at `dist`, so far water never sparkles. Returns a slope vec2 to
 * add to a `normalize(vec3(s.x, 1, s.y))` style normal. Cost: three sin/cos per pixel.
 */
export function rippleSlopeNode(p: N, dir: N, time: N, strength: N, dist: N): N {
  const trains: [number, number, number, number][] = [[0.0, 2.9, 0.12, 0.0], [0.55, 1.55, 0.1, 2.1], [-0.7, 0.85, 0.08, 4.4]];   // [angle off dir, len m, slope k·a, phase]
  let sx: N = float(0), sz: N = float(0);
  for (const [off, len, ka, ph] of trains) {
    const a: N = dir.add(off), dx: N = sin(a), dz: N = cos(a);
    const k = (2 * Math.PI) / len, w = Math.sqrt(G * k);
    const f: N = p.x.mul(dx).add(p.y.mul(dz)).mul(k).sub(time.mul(w)).add(ph);
    const s: N = cos(f).mul(strength).mul(ka).mul(smoothstep(float(len * 140), float(len * 30), dist));
    sx = sx.sub(s.mul(dx)); sz = sz.sub(s.mul(dz));
  }
  return vec2(sx, sz);
}

/** A disc of `rings` × `segs`: rings spaced finely at the centre and geometrically wider out to `reach` (Era Clash's sea grid). */
export function radialGrid(reach: number, rings: number, segs: number) {
  const first = 0.7;
  // the growth g with first·(g^rings − 1)/(g − 1) = reach
  let lo = 1.0001, hi = 1.5;
  for (let i = 0; i < 60; i++) { const g = (lo + hi) / 2; if (first * (Math.pow(g, rings) - 1) / (g - 1) > reach) hi = g; else lo = g; }
  const g = (lo + hi) / 2;
  const pos: number[] = [0, 0, 0], idx: number[] = [];
  for (let r = 1; r <= rings; r++) {
    const rad = first * (Math.pow(g, r) - 1) / (g - 1);
    for (let s = 0; s < segs; s++) { const a = (s / segs) * Math.PI * 2; pos.push(Math.sin(a) * rad, 0, Math.cos(a) * rad); }
  }
  for (let s = 0; s < segs; s++) idx.push(0, 1 + s, 1 + ((s + 1) % segs));
  for (let r = 1; r < rings; r++) {
    const a0 = 1 + (r - 1) * segs, a1 = 1 + r * segs;
    for (let s = 0; s < segs; s++) {
      const s1 = (s + 1) % segs;
      idx.push(a0 + s, a1 + s, a1 + s1, a0 + s, a1 + s1, a0 + s1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), reach);
  return geo;
}
