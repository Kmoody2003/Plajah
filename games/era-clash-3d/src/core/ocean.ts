// The open sea: a sum of Gerstner waves, evaluated the same way on the CPU (what floats: ships, boats, debris,
// swimmers, the wake) and on the GPU (the surface itself, displaced in the vertex stage, lit per pixel).
//
// · The surface is a radial grid that follows the camera (fine under the camera, coarse at the horizon), so the
//   cost is a fixed ~10–35k vertices whatever the size of the sea. Waves shorter than the local grid spacing fall
//   out of the vertex stage by distance and live on only in the per-pixel normal (no shimmering facets far off).
// · `calm` is a field: the swell builds from flat water at the shore to full height out at sea, so the harbour lies
//   still between its piers while the open water heaves. CPU and GPU share the same formula.
// · Tiers: low (weak iGPUs, WebGL2 fallback) 3 displaced waves on a coarse grid and a cheap normal; medium (the
//   Intel baseline) 4 + 6; high/ultra 5 + 8 with the detail ripples and crest foam.
//
// Reusable: any scene with a sea gives `new Ocean({...})`, adds `.mesh`, calls `.update(dt, camera)` each frame
// and asks `.heightAt / .normalAt` for anything that floats (core/buoyancy.ts, core/wake.ts).
import * as THREE from 'three/webgpu';
import {
  Fn, uniform, positionLocal, positionWorld, cameraPosition, vec2, vec3, float, sin, cos, mix, smoothstep, normalize, dot, max, pow, clamp,
  texture, length, varying, transformNormalToView, abs, exp, step,
} from 'three/tsl';
import { setReflect } from './materials';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const G = 9.81;

export interface OceanWave {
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

export type OceanTier = 'low' | 'medium' | 'high' | 'ultra';

export interface OceanOpts {
  tier: OceanTier;
  /** Mean sea level. */
  level?: number;
  /** The swell builds from `shoreZ` (calm) out to `openZ` (full); +z runs inland. */
  shoreZ: number; openZ: number;
  /** The swell's fraction at the shore (0 flat … 1 full). */
  calm?: number;
  waves?: OceanWave[];
  /** How far the surface reaches from the camera (m). */
  reach?: number;
  /** Look: deep water, the water lit through a crest, foam (linear-ish sRGB hex). */
  colors?: { deep?: number; scatter?: number; shallow?: number; foam?: number };
  /** Where the shallows begin (z): jade water and a surf line toward the beach. */
  shallow?: { z0: number; z1: number; surf0: number; surf1: number };
  /** A tileable normal map for the small ripples (optional). */
  ripples?: THREE.Texture;
}

/** A brooding swell from the south-west, a cross sea from the south-east, and the chop riding on both. */
export const OMINOUS_SWELL: OceanWave[] = [
  { dir: 0.22, len: 64, amp: 0.55, sharp: 0.55, phase: 0.0 },
  { dir: -0.42, len: 37, amp: 0.3, sharp: 0.6, phase: 1.7 },
  { dir: 0.78, len: 21, amp: 0.15, sharp: 0.7, phase: 4.1 },
  { dir: -0.95, len: 12.5, amp: 0.075, sharp: 0.7, phase: 2.6 },
  { dir: 0.35, len: 8.2, amp: 0.04, sharp: 0.6, phase: 5.3 },
  { dir: 1.4, len: 5.1, amp: 0.022, sharp: 0.5, phase: 0.9 },
  { dir: -1.9, len: 3.3, amp: 0.012, sharp: 0.4, phase: 3.3 },
  { dir: 2.6, len: 2.1, amp: 0.007, sharp: 0.3, phase: 1.2 },
];

interface W { dx: number; dz: number; k: number; w: number; a: number; q: number; ph: number; len: number }

export class Ocean {
  readonly mesh: THREE.Mesh;
  readonly level: number;
  /** The sea's own clock (the GPU reads it, so CPU samples and the drawn surface agree to the frame). */
  t = 0;
  /** Overall swell (0 glassy … 1 as designed … >1 a storm); eased toward `swellTarget`. */
  swell = 1; swellTarget = 1;
  private waves: W[];
  private nVert: number;
  private tU = uniform(0);
  private swellU = uniform(1);
  private originU = uniform(new THREE.Vector3());
  private shoreZ: number; private openZ: number; private calm: number;
  /** Hulls afloat near the camera (setHulls): the sea is cut out inside them, so it never shows through a floor. */
  static readonly HULL_SLOTS = 8;
  private hullA = Array.from({ length: Ocean.HULL_SLOTS }, () => uniform(new THREE.Vector4(0, 0, 1, 0)));   // x, z, cos yaw, sin yaw
  private hullB = Array.from({ length: Ocean.HULL_SLOTS }, () => uniform(new THREE.Vector4(0, 0, 0.6, 0))); // half length, half beam, transom
  /**
   * The boats and ships floating now (bow along +z at `yaw`); the nearest HULL_SLOTS to (cx, cz) get a dry hold.
   * The cut is a little inside the hull line, so from outside the waterline still meets the planking.
   */
  setHulls(list: { x: number; z: number; yaw: number; len: number; beam: number; transom: number }[], cx: number, cz: number) {
    const near = list.slice().sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz)).slice(0, Ocean.HULL_SLOTS);
    for (let i = 0; i < Ocean.HULL_SLOTS; i++) {
      const h = near[i], A = this.hullA[i].value, B = this.hullB[i].value;
      if (!h) { B.set(0, 0, 0.6, 0); continue; }
      A.set(h.x, h.z, Math.cos(h.yaw), Math.sin(h.yaw));
      B.set(h.len * 0.5 * 0.97, h.beam * 0.5 * 0.9, h.transom, 0);
    }
  }

  /**
   * 1 where the world point `xz` lies inside one of the hulls given to setHulls (the shape of ships.ts hullStation: a
   * fine bow, a transom stern), else 0. The sea is cut a little inside the hull line (`full` false); `full` takes the
   * whole hull, for what floats on the sea and must never lie across a boat's floor (the wake's foam: dryNode).
   */
  insideHull(xz: N, full = false): N {
    const kl = full ? 1 / 0.97 : 1, kb = full ? 1 / 0.9 : 1;
    let inside: N = float(0);
    for (let i = 0; i < Ocean.HULL_SLOTS; i++) {
      const a = this.hullA[i], b = this.hullB[i];
      const d: N = xz.sub(vec2(a.x, a.y));
      const lz: N = d.x.mul(a.w).add(d.y.mul(a.z)), lx: N = d.x.mul(a.z).sub(d.y.mul(a.w));
      const u: N = lz.div(max(b.x.mul(kl), float(0.01)));
      const bow: N = float(1).sub(pow(clamp(u, 0, 1), 2.1));
      const stern: N = b.z.add(float(1).sub(b.z).mul(float(1).sub(pow(clamp(u.negate(), 0, 1), 2.6))));
      const hw: N = mix(stern, bow, step(float(0), u)).mul(b.y.mul(kb));
      inside = max(inside, step(abs(u), float(0.999)).mul(step(abs(lx), hw)));
    }
    return inside;
  }
  /** The mask for things lying on the sea (Wake.setDry): false inside any hull, so foam never covers a boat's floor. */
  dryNode(): N { return this.insideHull(positionWorld.xz, true).lessThan(0.5); }

  constructor(o: OceanOpts) {
    this.level = o.level ?? 0.02;
    this.shoreZ = o.shoreZ; this.openZ = o.openZ; this.calm = o.calm ?? 0.12;
    const tier = o.tier;
    const src = o.waves ?? OMINOUS_SWELL;
    const nWaves = tier === 'low' ? 4 : tier === 'medium' ? 6 : src.length;
    this.nVert = tier === 'low' ? 3 : tier === 'medium' ? 4 : 5;
    const used = src.slice(0, nWaves);
    const N = Math.max(1, Math.min(this.nVert, used.length));
    this.waves = used.map((s) => {
      const k = (2 * Math.PI) / s.len;
      // the horizontal pull: sharp crests, never beyond the fold (Σ q·k·a ≤ 1 over the displaced waves)
      const q = Math.min(s.sharp ?? 0.5, 0.9 / (k * s.amp * N));
      return { dx: Math.sin(s.dir), dz: Math.cos(s.dir), k, w: Math.sqrt(G * k), a: s.amp, q, ph: s.phase ?? 0, len: s.len };
    });
    this.mesh = this.build(o);
  }

  // ── CPU side ──────────────────────────────────────────────────────────────────────────────────────
  /** The swell's fraction at (x, z): flat by the shore, full out at sea. */
  ampAt(_x: number, z: number) {
    const t = Math.min(1, Math.max(0, (this.shoreZ - z) / (this.shoreZ - this.openZ)));
    return (this.calm + (1 - this.calm) * t * t * (3 - 2 * t)) * this.swell;
  }
  private _d = new THREE.Vector3();
  /** Displacement of the surface point that rests at (x, z) (all waves). */
  displace(x: number, z: number, out = this._d, all = true) {
    const A = this.ampAt(x, z), t = this.t;
    let dx = 0, dy = 0, dz = 0;
    const n = all ? this.waves.length : this.nVert;
    for (let i = 0; i < n; i++) {
      const w = this.waves[i];
      const f = w.k * (w.dx * x + w.dz * z) - w.w * t + w.ph, c = Math.cos(f), s = Math.sin(f), a = w.a * A;
      dx += w.q * a * w.dx * c; dz += w.q * a * w.dz * c; dy += a * s;
    }
    return out.set(dx, dy, dz);
  }
  /** The water's height at world (x, z) (undoes the crests' horizontal pull in two steps). */
  heightAt(x: number, z: number) {
    let px = x, pz = z;
    for (let i = 0; i < 2; i++) { const d = this.displace(px, pz); px = x - d.x; pz = z - d.z; }
    return this.level + this.displace(px, pz).y;
  }
  /** The surface normal at world (x, z). */
  normalAt(x: number, z: number, out = new THREE.Vector3()) {
    const A = this.ampAt(x, z), t = this.t;
    let nx = 0, ny = 1, nz = 0;
    for (const w of this.waves) {
      const f = w.k * (w.dx * x + w.dz * z) - w.w * t + w.ph, c = Math.cos(f), s = Math.sin(f), wa = w.k * w.a * A;
      nx -= w.dx * wa * c; nz -= w.dz * wa * c; ny -= w.q * wa * s;
    }
    return out.set(nx, ny, nz).normalize();
  }
  /** How the water moves at (x, z) (horizontal orbital velocity, m/s): floating things drift on it. */
  flowAt(x: number, z: number, out = new THREE.Vector3()) {
    const A = this.ampAt(x, z), t = this.t;
    let vx = 0, vz = 0;
    for (let i = 0; i < Math.min(3, this.waves.length); i++) {
      const w = this.waves[i];
      const f = w.k * (w.dx * x + w.dz * z) - w.w * t + w.ph, s = Math.sin(f), v = w.w * w.a * A * 0.6;
      vx += w.dx * v * s; vz += w.dz * v * s;
    }
    return out.set(vx, 0, vz);
  }

  update(dt: number, camera: THREE.Camera) {
    this.t += dt;
    this.swell += (this.swellTarget - this.swell) * Math.min(1, dt * 0.4);
    this.tU.value = this.t; this.swellU.value = this.swell;
    // the grid follows the camera, snapped so its rings don't crawl over the waves
    const s = 4, x = Math.round(camera.position.x / s) * s, z = Math.round(camera.position.z / s) * s;
    this.mesh.position.set(x, this.level, z);
    (this.originU.value as THREE.Vector3).set(x, this.level, z);
  }

  // ── GPU side ──────────────────────────────────────────────────────────────────────────────────────
  private build(o: OceanOpts) {
    const tier = o.tier;
    const geo = radialGrid(o.reach ?? 4200, tier === 'low' ? 84 : tier === 'medium' ? 120 : 168, tier === 'low' ? 96 : tier === 'medium' ? 132 : 200);
    const m = new THREE.MeshStandardNodeMaterial({ transparent: false });
    const T = this.tU, SW = this.swellU, O = this.originU;
    const ampField = (z: N): N => {
      const t = clamp(float(this.shoreZ).sub(z).div(this.shoreZ - this.openZ), 0, 1);
      return float(this.calm).add(float(1 - this.calm).mul(t.mul(t).mul(float(3).sub(t.mul(2))))).mul(SW);
    };
    const waves = this.waves, nVert = this.nVert;
    // vertex: Gerstner displacement of the resting grid point (waves too short for the local spacing fade out)
    const rest: N = positionLocal.xz.add(O.xz);
    const camD: N = length(rest.sub(cameraPosition.xz));
    m.positionNode = Fn(() => {
      const A = ampField(rest.y);
      let d: N = vec3(0, 0, 0);
      for (let i = 0; i < Math.min(nVert, waves.length); i++) {
        const w = waves[i];
        const fade = smoothstep(float(w.len * 40), float(w.len * 12), camD);
        const f = float(w.k).mul(rest.x.mul(w.dx).add(rest.y.mul(w.dz))).sub(T.mul(w.w)).add(w.ph);
        const a: N = A.mul(w.a).mul(fade);
        const cf: N = cos(f), sf: N = sin(f);
        d = d.add(vec3(cf.mul(a.mul(w.q * w.dx)), sf.mul(a), cf.mul(a.mul(w.q * w.dz))));
      }
      return positionLocal.add(d);
    })();
    // the rest position and the crest height travel to the fragment stage
    const vRest: N = varying(rest, 'vOceanRest');
    const vH: N = varying(Fn(() => {
      const A = ampField(rest.y); let h: N = float(0);
      for (let i = 0; i < Math.min(nVert, waves.length); i++) {
        const w = waves[i];
        const f = float(w.k).mul(rest.x.mul(w.dx).add(rest.y.mul(w.dz))).sub(T.mul(w.w)).add(w.ph);
        h = h.add(sin(f).mul(A.mul(w.a)));
      }
      return h.div(max(A, 0.05));   // normalised: ~-1 trough … ~+1 crest
    })(), 'vOceanH');
    // fragment: the analytic normal of every wave (the short ones fade with distance), plus the ripple map
    const fragD: N = length(positionWorld.sub(cameraPosition));
    const nW: N = Fn(() => {
      const A = ampField(vRest.y);
      let nx: N = float(0), nz: N = float(0), ny: N = float(1);
      for (const w of waves) {
        const fade = smoothstep(float(w.len * 60), float(w.len * 8), fragD);
        const f = float(w.k).mul(vRest.x.mul(w.dx).add(vRest.y.mul(w.dz))).sub(T.mul(w.w)).add(w.ph);
        const wa = A.mul(w.k * w.a).mul(fade);
        nx = nx.sub(cos(f).mul(wa.mul(w.dx))); nz = nz.sub(cos(f).mul(wa.mul(w.dz))); ny = ny.sub(sin(f).mul(wa.mul(w.q)));
      }
      let n: N = vec3(nx, ny, nz);
      if (o.ripples && tier !== 'low') {
        const p: N = positionWorld.xz;
        const r1: N = texture(o.ripples, p.mul(1 / 7.5).add(vec2(T.mul(0.021), T.mul(0.013)))).rgb.mul(2).sub(1);
        const r2: N = texture(o.ripples, p.mul(1 / 19).add(vec2(T.mul(-0.011), T.mul(0.017)))).rgb.mul(2).sub(1);
        const near: N = smoothstep(float(220), float(20), fragD).mul(0.28);
        n = n.add(vec3(r1.x.add(r2.x), 0, r1.y.add(r2.y)).mul(near));
      }
      return normalize(n);
    })();
    m.normalNode = transformNormalToView(nW);

    const C = o.colors ?? {};
    const deep = vec3(...hexLin(C.deep ?? 0x05121a)), scatter = vec3(...hexLin(C.scatter ?? 0x1d4d4b)),
      shallowC = vec3(...hexLin(C.shallow ?? 0x2a5f58)), foamC = vec3(...hexLin(C.foam ?? 0xc9d2d0));
    const view: N = normalize(cameraPosition.sub(positionWorld));
    const fres: N = pow(float(1).sub(max(dot(view, nW), 0)), 4);
    // light through the crests: the faces of the waves glow a dark bottle green where they stand up
    const crest: N = smoothstep(0.1, 0.95, vH);
    const facing: N = max(dot(nW.xz, view.xz.negate()), 0);
    let body: N = mix(deep, scatter, crest.mul(0.55).add(facing.mul(0.35)).mul(float(1).sub(fres.mul(0.6))));
    if (o.shallow) {
      const sh = o.shallow;
      const shallow: N = smoothstep(float(sh.z0), float(sh.z1), positionWorld.z);
      body = mix(body, shallowC, shallow.mul(0.75));
      const surf: N = smoothstep(float(sh.surf0), float(sh.surf1), positionWorld.z)
        .mul(smoothstep(0.35, 0.9, sin(positionWorld.z.mul(0.42).sub(T.mul(1.15))).mul(0.5).add(0.5))).mul(0.3);
      body = mix(body, foamC, surf);
    }
    // crest foam: whitecaps where the swell peaks (broken up by the ripple pattern), only where the sea runs high
    let foam: N = float(0);
    if (tier !== 'low') {
      const A = ampField(vRest.y);
      const brk: N = o.ripples ? texture(o.ripples, positionWorld.xz.mul(1 / 3.1).add(vec2(T.mul(0.04), 0))).r : float(0.5);
      foam = smoothstep(0.62, 0.95, vH).mul(smoothstep(0.35, 0.9, A)).mul(smoothstep(0.45, 0.62, brk)).mul(0.55);
      body = mix(body, foamC, foam);
    }
    m.colorNode = body;
    // dry holds: no sea inside a hull
    m.maskNode = this.insideHull(positionWorld.xz).lessThan(0.5);
    m.roughnessNode = mix(float(0.05), float(0.5), foam).add(smoothstep(float(300), float(2400), fragD).mul(0.08));
    m.metalnessNode = float(0);
    setReflect(m, mix(float(0.9), float(0.2), foam), m.roughnessNode);
    void abs; void exp;
    const mesh = new THREE.Mesh(geo, m);
    mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.name = 'ocean';
    return mesh;
  }
}

function hexLin(h: number): [number, number, number] { const c = new THREE.Color(h); return [c.r, c.g, c.b]; }

/** A disc of `rings` × `segs`: rings spaced finely at the centre and geometrically wider out to `reach`. */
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
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), reach);
  return geo;
}
