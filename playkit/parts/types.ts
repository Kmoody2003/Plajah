// playkit/parts — code-built game parts (docs/plajah-parts.md).
// A part is written as code: a family generator turns a small recipe (family, params, seed) into closed meshes,
// sockets and collision. Same recipe → same bytes → same hash, on every device. Engine-agnostic: plain arrays,
// no three.js classes, so `three` and `three/webgpu` games both use it (see ./three.ts for the adapter).

export type V3 = [number, number, number];
export type V2 = [number, number];
/** Unit quaternion x, y, z, w. */
export type Quat = [number, number, number, number];

export type PartCategory = 'weapon' | 'cosmetic' | 'prop' | 'building';
/** Budget class: what the part is for decides how much it may cost to draw. */
export type BudgetClass = 'hand' | 'large' | 'cosmetic' | 'prop' | 'building' | 'tower';
/** GPU tier. `low` is the baseline: Intel Arc iGPU in a browser at 60 fps. */
export type GpuTier = 'low' | 'high';

export type ParamDef =
  | { key: string; label: string; kind: 'number'; min: number; max: number; step: number; def: number; unit?: string }
  | { key: string; label: string; kind: 'choice'; options: string[]; def: string }
  | { key: string; label: string; kind: 'bool'; def: boolean };

export type ParamValues = Record<string, number | string | boolean>;

/** What gets saved and synced. Everything else is rebuilt from it. */
export interface PartRecipe {
  family: string;
  params: ParamValues;
  /** Varies the small details (rune glyphs, wear) without changing the shape the params describe. */
  seed: number;
}

/** One closed shell with one material. Generators emit pieces; the builder welds, checks and merges them. */
export interface Piece {
  name: string;
  mat: string;
  positions: number[];
  indices: number[];
  /** Dropped at the far LOD (small trim, inlays). */
  minor?: boolean;
  /** Deliberately not mirror-symmetric (seeded glyphs); skipped by the symmetry check. */
  asym?: boolean;
  /** A moving part (chest lid, lantern hoop). It gets its own node, pivoting at the socket of the same name. */
  group?: string;
  /** Planar UVs into a rectangle of an atlas (a shop sign, a poster) instead of the box-projected metre UVs. */
  uvMap?: UvMap;
}

/**
 * A planar projection: a point p maps to s = (p - o)·u / |u|², t = (p - o)·v / |v|² (0..1 across the panel), then
 * into `rect` = [u0, v0, u1, v1] of the texture. u and v are the panel's full width and height as vectors.
 */
export interface UvMap { o: V3; u: V3; v: V3; rect: [number, number, number, number] }

export type SocketKind = 'grip' | 'grip_off' | 'sheath' | 'back' | 'hip' | 'tip' | 'shoulder' | 'neck' | 'chest' | 'ground' | 'handle' | 'light' | 'lid';

export interface Socket {
  name: string;
  kind: SocketKind;
  pos: V3;
  /** Socket frame: +Y = `up`, +Z = `fwd` (orthonormalised by the builder). */
  up: V3;
  fwd: V3;
}

export type CollisionShape =
  | { type: 'box'; center: V3; half: V3 }
  | { type: 'capsule'; a: V3; b: V3; r: number }
  | { type: 'cylinder'; center: V3; halfHeight: number; r: number }
  | { type: 'sphere'; center: V3; r: number };

/** What a family generator returns for one detail level. */
export interface GenOutput {
  pieces: Piece[];
  sockets: Socket[];
  collision: CollisionShape[];
}

export interface GenContext {
  /** 1 = full detail; 0.5 and 0.25 for the lower LODs. Generators scale segment counts by it. */
  detail: number;
  /** Seeded random (0..1), restarted per build so every LOD sees the same sequence. */
  rand: () => number;
  /** Segment count helper: n scaled by detail, never below `min`. */
  seg: (n: number, min?: number) => number;
}

export interface PartFamily {
  id: string;
  /** Bumped whenever a change alters the output for existing recipes. Saved recipes pin the version they were made with. */
  version: number;
  label: string;
  category: PartCategory;
  budget: BudgetClass;
  blurb: string;
  params: ParamDef[];
  /** Sockets every build of this family must carry. */
  requiredSockets: SocketKind[];
  /** Mirror plane the shape must respect (decorations marked `asym` excepted). */
  symmetry?: 'x' | 'z';
  /** Words a request can use to reach this family ("dagger", "lantern"). */
  words: string[];
  generate(p: ParamValues, ctx: GenContext): GenOutput;
  /** Short display name for a recipe ("Bone dagger, 40 cm"). */
  name?(p: ParamValues): string;
  /** When the budget class depends on the params (a 1.6 m axe is `large`). */
  budgetFor?(p: ParamValues): BudgetClass;
}

/** A finished mesh for one material: welded, creased normals, box-projected UVs (1 unit = 1 m). */
export interface MeshPrim {
  mat: string;
  /** Moving-part group ('' = the static body). Geometry stays in part space; adapters pivot it at its socket. */
  group: string;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

export interface LodLevel {
  detail: number;
  prims: MeshPrim[];
  triangles: number;
  draws: number;
}

export interface Bounds { min: V3; max: V3 }
