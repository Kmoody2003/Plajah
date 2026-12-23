// How the 1590s weather a building (docs/era-clash-3d-castle-architecture.md, "Weathering"): one set of rules for every
// building material in the game, worked out in world space from where the surface is and which way it faces, so a wall,
// a roof and the stone under them age together.
//   plaster  grey runs below the eaves, damp and splashed mud at the foot, the lime coat gone in patches over the clay
//   timber   silvered where the weather reaches it, still dark in the shelter of the joints, rot and mud at the foot
//   stone    lichen in pale discs, moss on ledges and in the damp foot, water stains down the face
//   tile     lichen and moss on the lower courses and the shaded side, each course a little different, a sheen when wet
//   thatch   grey on top, moss on the shaded side
// Everything darkens and takes a sheen in the rain (rainAmount). Costs two or three fetches of one small noise texture.
import * as THREE from 'three/webgpu';
import { attribute, float, mix, normalWorldGeometry, positionWorld, smoothstep, texture, uv, vec2, vec3 } from 'three/tsl';
import { detailOn, macroTexture, rainAmount } from './core/materials';
import { builtMaterial, WOODS } from './builtSurfaces';
import type { Surf } from './sengokuKit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
export type Weathered = 'plaster' | 'timber' | 'stone' | 'tile' | 'thatch';
export interface WeatherOpts {
  /** Rain runs and stains, 0…1. */ stain?: number;
  /** How far timber has gone silver, 0…1. */ silver?: number;
  /** Moss and lichen, 0…1. */ moss?: number;
  /** Lime coat lost over the clay, 0…1 (plaster). */ flake?: number;
}
const DEF: Record<Weathered, Required<WeatherOpts>> = {
  plaster: { stain: 0.75, silver: 0, moss: 0.25, flake: 0.5 },
  timber: { stain: 0.5, silver: 0.45, moss: 0.2, flake: 0 },
  stone: { stain: 0.6, silver: 0, moss: 0.7, flake: 0 },
  tile: { stain: 0.4, silver: 0, moss: 0.5, flake: 0 },
  thatch: { stain: 0.3, silver: 0.4, moss: 0.6, flake: 0 },
};
/** Age a building material. Every mesh that wears it needs a `grime` vertex attribute: 1 at the foot of a wall … 0. */
export function weatherBuilding(m: THREE.MeshStandardNodeMaterial, kind: Weathered, opts: WeatherOpts = {}) {
  const o = { ...DEF[kind], ...opts }, T = macroTexture(), p: N = positionWorld, n: N = normalWorldGeometry;
  const flat = kind === 'tile' || kind === 'thatch';
  // along the wall whichever way it faces (roofs: across the slope, which is the same direction)
  const hl: N = n.xz.length().max(0.001), along: N = p.x.mul(n.z.div(hl)).sub(p.z.mul(n.x.div(hl)));
  const foot: N = (attribute('grime', 'float') as N).clamp(0, 1), up: N = n.y.max(0), upright: N = smoothstep(0.75, 0.3, n.y.abs());
  // broad patches (metres) and fine ones (a hand's breadth), and the thin runs water leaves
  const S: N = texture(T, vec2(along.mul(0.11).add(p.y.mul(0.03)), p.y.mul(0.13).add(p.x.mul(0.02)))).r;
  const F: N = texture(T, vec2(along.mul(0.73), p.y.mul(0.69).add(p.z.mul(flat ? 0.4 : 0.05)))).r;
  const run: N = texture(T, vec2(along.mul(0.42), p.y.mul(0.018))).r;
  const runs: N = smoothstep(0.54, 0.74, run).mul(smoothstep(0.3, 0.6, S)).mul(upright);
  let c: N = m.colorNode ?? vec3(1), r: N = m.roughnessNode ?? float(m.roughness);
  c = c.mul(S.mul(0.34).add(0.83));
  if (o.silver > 0) {
    const grey: N = c.dot(vec3(0.3, 0.59, 0.11)), sun: N = smoothstep(0.32, 0.72, S.mul(0.65).add(F.mul(0.35))).mul(float(1).sub(foot.mul(0.6)));
    c = mix(c, vec3(grey).mul(vec3(1.1, 1.08, 1.05)), sun.mul(0.5).add(0.5).mul(o.silver));
  }
  if (o.flake > 0) {   // the top coat gone: a hard edge, the straw-coloured clay a shade below
    const lost: N = smoothstep(0.665, 0.69, F.mul(0.55).add(S.mul(0.45)).add(foot.mul(0.2)).add((o.flake - 0.5) * 0.12)).mul(upright);
    c = mix(c, vec3(0.3, 0.225, 0.15).mul(F.mul(0.7).add(0.65)), lost.mul(0.85));
    r = mix(r, float(0.96), lost);
  }
  if (o.stain > 0) c = c.mul(mix(vec3(1), kind === 'plaster' ? vec3(0.62, 0.61, 0.57) : vec3(0.6, 0.59, 0.56), runs.mul(o.stain)));
  if (o.moss > 0) {
    // moss lies where water stays: ledges, the foot of a wall, the shaded (north) side of a roof
    const shade: N = n.z.mul(0.5).add(0.5), bed: N = flat ? shade.mul(0.2).add(0.12) : up.mul(0.24).add(foot.mul(0.3));
    const moss: N = smoothstep(0.62, 0.8, S.mul(0.5).add(F.mul(0.42)).add(bed)).mul(o.moss);
    c = mix(c, mix(vec3(0.055, 0.07, 0.026), vec3(0.13, 0.14, 0.055), F), moss.mul(0.8));
    r = mix(r, float(0.95), moss);
    if ((kind === 'stone' || kind === 'tile') && detailOn()) {   // lichen: pale grey-green discs
      const L: N = texture(T, vec2(along.mul(1.9).add(p.z.mul(0.3)), p.y.mul(1.9).add(p.x.mul(0.3)))).r;
      c = mix(c, vec3(0.42, 0.43, 0.36), smoothstep(0.68, 0.74, L).mul(smoothstep(0.45, 0.62, S)).mul(0.42 * o.moss));
    }
  }
  // splashed mud, thickest at the ground and ragged above
  const mud: N = foot.mul(foot).mul(F.mul(0.9).add(0.35)).clamp(0, 1).mul(kind === 'stone' ? 0.45 : 0.62);
  c = mix(c, vec3(0.13, 0.1, 0.07), mud);
  // rain: soaked surfaces darken and shine, most where it falls on them
  const wet: N = (rainAmount as N).mul(up.mul(0.55).add(0.45)).mul(kind === 'plaster' ? 0.55 : 1);
  m.colorNode = c.mul(wet.mul(-0.36).add(1));
  m.roughnessNode = r.mul(wet.mul(-0.5).add(1)).clamp(0.08, 1);
  return m;
}

/** The surfaces of the kit's parts (sengokuKit.ts): one material each, shared by every building made from them. */
export function sengokuSurfaces(town: { plaster: THREE.Material }): Record<Surf, THREE.Material> {
  // drawn at real size with their heights in metres (builtSurfaces.ts), then aged where they stand
  const stone = weatherBuilding(builtMaterial('ishigaki', { detail: 'granite' }), 'stone', { stain: 0.5, moss: 0.55 });
  const quoin = weatherBuilding(builtMaterial('granite'), 'stone', { stain: 0.5, moss: 0.35 });
  const board = weatherBuilding(builtMaterial('shitami'), 'timber', { silver: 0.15, moss: 0.1 });
  const timber = weatherBuilding(builtMaterial('timber', { tint: WOODS.aged }), 'timber', { silver: 0.25, moss: 0.1 });
  const wood = weatherBuilding(builtMaterial('timber', { tint: WOODS.bare }), 'timber', { silver: 0.55 });
  const tile = weatherBuilding(builtMaterial('kawara', { unit: 2 }), 'tile', { moss: 0.3 });
  // ridge courses, tile rolls and demon tiles: the same smoked clay, a joint every hand's breadth up it
  const ridge = new THREE.MeshStandardNodeMaterial();
  {
    const u: N = uv(), k: N = texture(macroTexture(), u.mul(vec2(0.31, 0.77))).r, joint: N = u.y.div(0.145).fract(), line: N = smoothstep(0, 0.09, joint).mul(smoothstep(1, 0.93, joint));
    ridge.colorNode = mix(vec3(0.026, 0.026, 0.024), vec3(0.072, 0.077, 0.086).mul(k.mul(0.7).add(0.65)), line); ridge.roughnessNode = mix(float(0.85), k.mul(0.3).add(0.32), line); ridge.aoNode = line.mul(0.5).add(0.5);
    weatherBuilding(ridge, 'tile', { moss: 0.15 });
  }
  const dark = new THREE.MeshStandardNodeMaterial({ color: 0x0b0908, roughness: 1 });
  const metal = builtMaterial('bronze', { tint: [0.17, 0.135, 0.1], metal: 0.7, rough: 1.05 });   // black iron and dark bronze
  return { stone, quoin, board, ridge, dark, metal, plaster: town.plaster, timber, wood, tile };
}
