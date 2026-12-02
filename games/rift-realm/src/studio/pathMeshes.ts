// Paths in Vesselbound: trails, roads, rivers and tracks drawn in the Game Studio, built as a strip laid on the
// ground. Shared by the World view (studioMain.ts) and Play (projectHook.ts) so a path looks the same in both.
// The strip is a surface only: it isn't added to collision, so it never changes where the player can walk.

import * as THREE from 'three/webgpu';
import { attribute, color, floor, float, fract, mix, normalMap, smoothstep, step, texture, uv, vec2, vec3 } from 'three/tsl';
import { curve, ribbonEdges, surfaceOf } from '../../../../services/gamestudio/paths';
import type { LevelPath, PathSurface, Vec3 } from '../../../../services/gamestudio/schema';
import { pbr } from '../textures';
import { riftCreek } from '../creek';

/** Height of the ground under (x, z), searching down from `fromY`; null if there is nothing. */
export type GroundAt = (x: number, z: number, fromY: number) => number | null;

const LIFT: Record<LevelPath['kind'], number> = { trail: 0.06, road: 0.08, river: 0.15, track: 0.09 };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Each surface: the game's material set it's cut from, a tint, and how many metres one tile of it covers. */
const SURFACE_LOOK: Record<PathSurface, { set: string; tint: number; tile: number; maps: Array<'normal' | 'roughness' | 'ao'>; roughness?: number }> = {
  dirt: { set: 'marsh-mud', tint: 0xc9b89c, tile: 3, maps: ['normal', 'roughness'] },
  gravel: { set: 'volc-ash', tint: 0xd8d4cc, tile: 2.5, maps: ['normal', 'roughness', 'ao'] },
  paving: { set: 'glacial-brick', tint: 0xd6cbbd, tile: 3.5, maps: ['normal', 'roughness', 'ao'] },
  asphalt: { set: 'volc-ash', tint: 0x4a4a50, tile: 1.6, maps: ['normal', 'roughness', 'ao'], roughness: 0.85 },
  planks: { set: 'marsh-wood', tint: 0xd2c2a8, tile: 3, maps: ['normal', 'roughness', 'ao'] },
  marble: { set: 'celestial-marble', tint: 0xffffff, tile: 4, maps: ['normal', 'roughness'] },
  snow: { set: 'glacial-ground', tint: 0xffffff, tile: 4, maps: ['normal', 'roughness'] },
  obsidian: { set: 'celestial-obsidian', tint: 0xffffff, tile: 4, maps: ['normal', 'roughness', 'ao'] },
};

/** Materials are shared by every path of the same surface (and kind: a track wears its markings). */
const mats = new Map<string, THREE.Material>();
/** Low tier (phones): plain water instead of the refracting creek. */
let lowTierWater = false;
export function setPathTier(low: boolean) { lowTierWater = low; }

function material(kind: LevelPath['kind'], surface: PathSurface | null): THREE.Material {
  const k = `${kind}:${surface ?? 'water'}:${lowTierWater ? 'lo' : 'hi'}`;
  let m = mats.get(k);
  if (m) return m;
  if (kind === 'river' || !surface) {
    // the game's creek water: flowing ripples, foam at the banks, the bed seen through it (uv in metres, `wflow`/`wdir` per vertex)
    m = riftCreek({ lowTier: lowTierWater, deep: 0x0a3036, shallow: 0x2f6a62, absorb: [0.62, 0.21, 0.15], glow: 0x5ff4ff, glowAmt: 0.08 });
  } else {
    const look = SURFACE_LOOK[surface];
    const sm = pbr(look.set, { maps: look.maps, tint: look.tint, roughness: look.roughness ?? 1, normalScale: 0.9 });
    // uv is in metres along the path (x across, y along); one tile covers `tile` metres
    const tuv: N = uv().div(look.tile);
    const base: N = texture(sm.map!, tuv).rgb.mul(color(look.tint));
    // the other maps sampled at the same tiling (the textures themselves are shared with the level's walls: untouched)
    if (sm.normalMap) { sm.normalNode = normalMap(texture(sm.normalMap, tuv), vec2(0.9, 0.9)); sm.normalMap = null; }
    if (sm.roughnessMap) { sm.roughnessNode = float(look.roughness ?? 1).mul(texture(sm.roughnessMap, tuv).g); sm.roughnessMap = null; }
    if (sm.aoMap) { sm.aoNode = texture(sm.aoMap, tuv).r.mul(0.9).add(0.1); sm.aoMap = null; }
    const P: N = attribute('pathuv', 'vec2'); // x: 0 at the left edge → 1 at the right; y: metres from the start
    const a: N = P.x;
    // worn, darker edges: the surface frays into the ground it's laid on
    const edge: N = float(1).sub(smoothstep(0.78, 1, a.mul(2).sub(1).abs()).mul(surface === 'dirt' ? 0.45 : 0.25));
    let col: N = base.mul(edge);
    if (kind === 'track') {
      // racing markings: red and white kerbs on both edges, a white line inside them, and a chequered start line
      const kerb: N = step(a, 0.06).add(step(0.94, a)).min(1);
      const stripe: N = step(0.5, fract(P.y.div(2.2)));
      const kerbCol: N = mix(color(0xd42a2a), color(0xf2f0ea), stripe);
      const line: N = step(0.085, a).mul(step(a, 0.105)).add(step(0.895, a).mul(step(a, 0.915))).min(1);
      const startLine: N = step(P.y, 2.4).mul(step(0.5, fract(floor(a.mul(14)).add(floor(P.y.div(0.6))).mul(0.5))));
      const startBand: N = step(P.y, 2.4);
      col = mix(col, kerbCol, kerb);
      col = mix(col, vec3(0.92, 0.92, 0.9), line.mul(float(1).sub(kerb)));
      col = mix(col, mix(vec3(0.05, 0.05, 0.05), vec3(0.95, 0.95, 0.95), startLine), startBand.mul(float(1).sub(kerb)));
    }
    sm.colorNode = col;
    sm.side = THREE.DoubleSide;
    m = sm;
  }
  m.userData.shared = true;
  mats.set(k, m);
  return m;
}

/**
 * Paths clear the grass they run over: the level's vegetation ground (if it has one) gets zero cover under each
 * path, a little wider than the path. The level's own cover is kept, so calling this again after paths change
 * (an edit, an undo) puts grass back where a path no longer runs. Returns how many grass texels were cleared.
 */
export function clearGrassAlong(root: THREE.Object3D, paths: LevelPath[]): number {
  const ground = root.getObjectByName('vegetation')?.userData.vegetation?.ground as
    | { bounds: { x0: number; z0: number; size: number; res: number }; cover: THREE.DataTexture } | null | undefined;
  if (!ground) return 0;
  const { x0, z0, size, res } = ground.bounds;
  const data = ground.cover.image.data as Uint8Array;
  const orig: Uint8Array = ground.cover.userData.coverOrig ?? (ground.cover.userData.coverOrig = data.slice());
  data.set(orig);
  const texel = size / res;
  let cleared = 0;
  for (const t of paths) {
    const half = t.width / 2 + 0.6, reach = Math.ceil(half / texel);
    for (const p of curve(t, Math.min(1, texel))) {
      const ci = Math.floor((p[0] - x0) / texel), cj = Math.floor((p[2] - z0) / texel);
      for (let j = cj - reach; j <= cj + reach; j++) for (let i = ci - reach; i <= ci + reach; i++) {
        if (i < 0 || j < 0 || i >= res || j >= res) continue;
        const x = x0 + (i + 0.5) * texel, z = z0 + (j + 0.5) * texel;
        if (Math.hypot(x - p[0], z - p[2]) > half) continue;
        const k = (i + j * res) * 4;
        if (data[k] | data[k + 1] | data[k + 2] | data[k + 3]) { data[k] = data[k + 1] = data[k + 2] = data[k + 3] = 0; cleared++; }
      }
    }
  }
  ground.cover.needsUpdate = true;
  return cleared;
}

/**
 * The strip for one path, laid onto the ground edge by edge (so it follows slopes sideways too). A graded path
 * (services/gamestudio/grading.ts) passes its designed `profile` instead: the road surface's height at each curve
 * sample, laid flat across its width on the ground built up under it.
 */
export function buildPathMesh(path: Pick<LevelPath, 'id' | 'kind' | 'points' | 'closed' | 'width' | 'surface'>, groundAt?: GroundAt, profile?: number[]): THREE.Mesh {
  const samples = curve(path, 1);
  const graded = profile && profile.length === samples.length ? profile : null;
  const { left, right } = ribbonEdges(samples, path.width, path.closed);
  const lift = LIFT[path.kind];
  // each slice across the path: the ground at its centre first, then every column near that height, so an edge
  // that runs past a rock, a mushroom or a wall stays on the ground instead of climbing on top of it
  const centreY = (p: Vec3) => groundAt?.(p[0], p[2], p[1] + 3) ?? p[1];
  const drop = (p: Vec3, cy: number): Vec3 => {
    if (graded) return [p[0], cy + lift, p[2]];
    const y = groundAt?.(p[0], p[2], cy + 1.5);
    const yy = y === null || y === undefined || y > cy + 1 || y < cy - 3 ? cy : y;
    return [p[0], yy + lift, p[2]];
  };
  const n = samples.length;
  // a few columns across, each laid on the ground, so a wide path follows a bumpy floor instead of cutting into it
  const cols = Math.min(10, Math.max(1, Math.ceil(path.width / 2.5)));
  const row = cols + 1;
  const pos = new Float32Array(n * row * 3);
  const uv = new Float32Array(n * row * 2);
  const puv = new Float32Array(n * row * 2);
  const river = path.kind === 'river';
  const wflow = river ? new Float32Array(n * row * 4) : null;
  const wdir = river ? new Float32Array(n * row * 3) : null;
  let along = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) along += Math.hypot(samples[i][0] - samples[i - 1][0], samples[i][2] - samples[i - 1][2]);
    const l = left[i], r = right[i];
    const cy = graded ? graded[i] : centreY(samples[i]);
    for (let j = 0; j <= cols; j++) {
      const u = j / cols;
      pos.set(drop([l[0] + (r[0] - l[0]) * u, l[1] + (r[1] - l[1]) * u, l[2] + (r[2] - l[2]) * u], cy), (i * row + j) * 3);
      const vi = i * row + j;
      // uv in metres: x across (from the left edge), y along the path
      uv.set([(u - 0.5) * path.width, along], vi * 2);
      puv.set([u, along], vi * 2);
      if (wflow && wdir) {
        const across = Math.abs(u * 2 - 1);
        const a = samples[Math.max(0, i - 1)], b = samples[Math.min(n - 1, i + 1)];
        const dl = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
        // current 1.1 m/s, a little white where the bed drops; deepest mid-channel; closeness to the bank
        const drop = Math.max(0, (a[1] - b[1]) / dl);
        wflow.set([1.1 + drop * 6, Math.min(1, drop * 8), Math.max(0.05, 0.9 * (1 - across * across)), across], vi * 4);
        wdir.set([(b[0] - a[0]) / dl, (b[2] - a[2]) / dl, across], vi * 3);
      }
    }
  }
  const idx: number[] = [];
  const segs = path.closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = i * row, b = ((i + 1) % n) * row;
    for (let j = 0; j < cols; j++) idx.push(a + j, b + j, a + j + 1, a + j + 1, b + j, b + j + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('pathuv', new THREE.BufferAttribute(puv, 2));
  if (wflow && wdir) { g.setAttribute('wflow', new THREE.BufferAttribute(wflow, 4)); g.setAttribute('wdir', new THREE.BufferAttribute(wdir, 3)); }
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material(path.kind, surfaceOf(path)));
  mesh.name = `path:${path.id}`;
  mesh.userData.pathId = path.id;
  mesh.userData.closed = path.closed;
  mesh.userData.row = row;
  mesh.userData.graded = !!graded;
  mesh.userData.noCollide = true; // a surface to look at, not something to walk on or bump into
  mesh.receiveShadow = true;
  mesh.renderOrder = path.kind === 'river' ? 2 : 1;
  return mesh;
}
