// playkit/world/pjworld/format.ts
//
// PJWorld v3: Plajah's own static-world format. No three.js (and nothing else from a renderer) may be imported here: a browser renderer, the native
// renderer and the World Compiler all read the same bytes. See docs/PLAJAH_RENDERER.md.
//
//   world    = materials + objects + clusters + vertices + triangles
//   object   = one thing that picks its level of detail as a whole (a building). Every level is kept, unlike the PJS2 wire codec (leaves only).
//   cluster  = up to 124 triangles of one material with a bounding sphere and a normal cone: the unit the GPU culls.
//
// GPU layouts (little endian, exactly what the WGSL structs in shaders.ts read):
//   vertex   20 B  18 bits each: x, y, z in steps from the middle of the cluster's sphere; 9+9 bits octahedral normal; 8 bits each: r, g, b; snorm16x2 uv
//                  times the cluster's uv scale; f32 aux (the mesh's own extra number: a city wall's height above its building's base). A city is mostly
//                  separate quads, two corners a triangle: 32 B a corner was 0.9 GB of it (2026-12-27). readVertices() unpacks.
//   triangle  4 B  three u8 vertex numbers inside the cluster, one spare byte
//   cluster  64 B  f32x4 sphere | f32x4 cone axis + cutoff | u32 firstVertex, firstTriangle, triangleCount, material | u32 object, level, flags | f32 farthest
//                  distance it is drawn at (0 = any). flags: 1 casts a shadow, 2 Strata, bits 8-15 and 16-23 the powers of two (as float
//                  exponents) that a position step and a uv unit are. Middles lie on the step's grid, so clusters with one step share corners exactly
//   object   32 B  f32x4 sphere | f32x3 geometric error of level 0..2 (metres) | u32 levelCount
import { MeshoptClusterizer } from 'meshoptimizer';

export const PJWORLD_VERSION = 3;
export const MAX_CLUSTER_TRIANGLES = 124, MAX_CLUSTER_VERTICES = 255, MAX_LEVELS = 3;
export const VERTEX_BYTES = 20, CLUSTER_BYTES = 64, OBJECT_BYTES = 32;
export const CLUSTER_CASTS_SHADOW = 1;
/** the cluster picks its own detail (strata.ts): `object` is the group it is simplified in, `level` the group it was made by (NO_GROUP: the finest) */
export const CLUSTER_STRATA = 2, NO_GROUP = 0xffffffff;

/** Materials of one class share a pipeline (and one indirect draw). The first three are the tower kit's world-projected surfaces; the rest are meshes
 *  with their own UVs (`PJMaterial.mesh`): a city wall, city curtain-wall glass, the ground beside a street. The last three have no pictures:
 *  `plain` is one colour, roughness and metalness (three's MeshStandardMaterial without maps), `paint` the same laid flush on the ground (drawn
 *  over it without writing depth), `line` unlit line segments (a part's indices are then pairs, and it has no use for normals). `mapped` is the general
 *  material of any game: colour, relief and occlusion / roughness / metalness pictures on the mesh's own UVs, each optional, times a tint and the
 *  vertex colour (three's MeshStandardMaterial with maps); `mappedBoth` is the same seen from both sides. `charted` is `opaque` on large flat faces
 *  whose vertex aux number is their chart (charts.ts), so that surfaceMemory.ts can remember them; drawn directly it looks the same as `opaque`. */
export type SurfaceClass = 'opaque' | 'glass' | 'stained' | 'facade' | 'cityGlass' | 'ground' | 'plain' | 'paint' | 'line' | 'mapped' | 'mappedBoth' | 'charted';
export const SURFACE_CLASSES: readonly SurfaceClass[] = ['opaque', 'glass', 'stained', 'facade', 'cityGlass', 'ground', 'plain', 'paint', 'line', 'mapped', 'mappedBoth', 'charted'];

/** what a mesh surface ('facade', 'cityGlass') needs besides the fields below. Pictures are named; the host supplies them ('' = none). */
export interface PJMeshLook {
  base: string; normal: string; orm: string; height: string;
  uvScale: [number, number]; uvOffset: [number, number];
  /** a wall drawn at real size (PJMaterial.wall) in place of the photo: its colour picture and its relief (xy) + roughness (z) picture */
  wallA: string; wallN: string;
  /** metres per repeat when the surface is laid out in world metres; 0 = the mesh's own UVs */
  worldTile: number;
  /** the vertex colour multiplies the surface colour */
  vertexColors: boolean;
  /** facade without an orm picture: smooth metal cladding */
  metalTrim: boolean;
  /** facade: no dirt runs and no painted-window glass. Glass: the simple room (mid and low detail) */
  lean: boolean;
  /** the vertex aux number is the height above the building's base plus a per-building seed (cityBatch.ts); otherwise world height is used */
  cityHeight: boolean;
  /** facade with a height picture: depth of the relief shift. mapped: how much of the orm picture's occlusion counts, 0..1 */
  parallax: number;
}

export interface PJMaterial {
  id: string;
  surface: SurfaceClass;
  /** texture set name; the host maps it to base / normal / roughness images (for a drawn wall: base, relief xy + roughness z, grime) */
  textureSet: string;
  /** metres covered by one repeat */
  tile: [number, number];
  /** a drawn wall: `units` across x courses up fill one repeat of `size` metres, every other course shifted by `bond` units; null = a plain tiled photo */
  wall: { size: number; units: [number, number]; bond: number } | null;
  /** all colours are linear RGB */
  tint: [number, number, number];
  reflectTint: [number, number, number];
  emissive: [number, number, number];
  roughness: number;
  metalness: number;
  normalScale: number;
  weather: number;
  patina: boolean;
  roofBallast: boolean;
  /** strength of the warm night uplights; 0 = none */
  heritageLight: number;
  modernLight: boolean;
  /** set for the mesh surfaces */
  mesh?: PJMeshLook;
}

export interface PJObject { id: string; sphere: [number, number, number, number]; /** error in metres of each stored level, finest first */ errors: number[] }

export interface PJWorldPart {
  object: string;
  /** 0 = finest */
  level: number;
  material: string;
  castShadow: boolean;
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  /** two per vertex (left out: 0) */
  uvs?: ArrayLike<number>;
  /** one per vertex (left out: 0) */
  aux?: ArrayLike<number>;
  /** three per vertex, 0..1 (left out: white) */
  colors?: ArrayLike<number>;
  /** set by strata.ts: the group (an object id) this piece was made by, '' = it is the finest */
  strata?: string;
  /** not drawn farther away than this (left out: always) */
  maxDist?: number;
}

export interface PJWorld {
  version: number;
  name: string;
  materials: PJMaterial[];
  objects: PJObject[];
  /** clusters are sorted by surface class; this is each class's [first, count]. A class's vertices and triangles are contiguous too. */
  classRanges: Record<SurfaceClass, [number, number]>;
  clusterCount: number;
  vertexCount: number;
  triangleCount: number;
  vertices: ArrayBuffer;
  triangles: Uint32Array;
  clusters: ArrayBuffer;
}

export const pjWorldReady: Promise<void> = MeshoptClusterizer.ready;

/** unit vector -> octahedral snorm16x2 packed in a u32 (x in the low half) */
export function packOct(x: number, y: number, z: number): number {
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let u = x / s, v = y / s;
  if (z < 0) { const a = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1), b = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1); u = a; v = b; }
  const q = (k: number): number => Math.round(Math.max(-1, Math.min(1, k)) * 32767) & 0xffff;
  return (q(u) | (q(v) << 16)) >>> 0;
}

export function unpackOct(p: number): [number, number, number] {
  return unoct(((p << 16) >> 16) / 32767, (p >> 16) / 32767);
}
function unoct(u: number, v: number): [number, number, number] {
  const z = 1 - Math.abs(u) - Math.abs(v), t = Math.max(-z, 0);
  u += u >= 0 ? -t : t; v += v >= 0 ? -t : t;
  const l = Math.hypot(u, v, z) || 1;
  return [u / l, v / l, z / l];
}

const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
/** the smallest power of two that is not under v, as a float's exponent bits; value = 2^(e - 127) */
const powerOver = (v: number, least: number): number => { let e = least; while (2 ** (e - 127) < v && e < 254) e++; return e; };
/** finest position step: 2^-11 m, half a millimetre, so clusters up to 64 m from the middle share one grid */
const STEP = 116, HALF = 131072;

/** every vertex as eight numbers: position, (its packed normal: `u`), uv, aux, (its colour, 0xffbbggrr: `u`); for tests and tools */
export function readVertices(w: PJWorld): { f: Float32Array; u: Uint32Array } {
  const out = new ArrayBuffer(w.vertexCount * 32), f = new Float32Array(out), u = new Uint32Array(out), v = new Uint32Array(w.vertices), cf = new Float32Array(w.clusters), cu = new Uint32Array(w.clusters);
  for (let c = 0; c < w.clusterCount; c++) {
    const k = c * 16, end = c + 1 < w.clusterCount ? cu[k + 24] : w.vertexCount, step = 2 ** (((cu[k + 14] >> 8) & 255) - 127), unit = 2 ** (((cu[k + 14] >> 16) & 255) - 127) / 32767;
    for (let i = cu[k + 8]; i < end; i++) {
      const a = v[i * 5], b = v[i * 5 + 1], d = v[i * 5 + 2], uv = v[i * 5 + 3], o = i * 8, q = [a & 0x3ffff, (a >>> 18) | ((b & 15) << 14), (b >>> 4) & 0x3ffff], n = (b >>> 22) | ((d >>> 24) << 10);
      for (let x = 0; x < 3; x++) f[o + x] = cf[k + x] + (q[x] - HALF) * step;
      const s9 = (t: number): number => Math.max(-1, ((t << 23) >> 23) / 255), un = unoct(s9(n & 511), s9(n >> 9)); u[o + 3] = packOct(un[0], un[1], un[2]);
      f[o + 4] = ((uv << 16) >> 16) * unit; f[o + 5] = (uv >> 16) * unit; u32[0] = v[i * 5 + 4]; f[o + 6] = f32[0]; u[o + 7] = ((d & 0xffffff) | 0xff000000) >>> 0;
    }
  }
  return { f, u };
}

/** Build a world. Call after `await pjWorldReady`. Parts of one (object, level) must describe the whole object at that level. */
export function buildPJWorld(name: string, parts: PJWorldPart[], materials: PJMaterial[], errors: Record<string, number[]> = {}, groups?: Map<string, { sphere: [number, number, number, number]; error: number }>): PJWorld {
  const matIndex = new Map(materials.map((m, i) => [m.id, i]));
  const objIndex = new Map<string, number>();
  const boxes: number[][] = [], levels: Set<number>[] = [];
  for (const p of parts) {
    if (!matIndex.has(p.material)) throw new Error(`PJWorld: part of ${p.object} uses unknown material ${p.material}`);
    if (p.level < 0 || p.level >= MAX_LEVELS) throw new Error(`PJWorld: ${p.object} has level ${p.level}, the limit is ${MAX_LEVELS - 1}`);
    let o = objIndex.get(p.object);
    if (o === undefined) { objIndex.set(p.object, o = boxes.length); boxes.push([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]); levels.push(new Set()); }
    levels[o].add(p.level);
    const b = boxes[o], q = p.positions;
    for (let i = 0; i < q.length; i += 3) for (let a = 0; a < 3; a++) { if (q[i + a] < b[a]) b[a] = q[i + a]; if (q[i + a] > b[a + 3]) b[a + 3] = q[i + a]; }
  }
  const objects: PJObject[] = [...objIndex].map(([id, o]) => {
    const b = boxes[o], n = levels[o].size, group = groups?.get(id); if (group) return { id, errors: [group.error], sphere: group.sphere };
    for (let l = 0; l < n; l++) if (!levels[o].has(l)) throw new Error(`PJWorld: ${id} skips level ${l}`);
    const e = errors[id] ?? Array.from({ length: n }, (_, l) => l);
    if (e.length !== n || e.some((v, i) => i > 0 && v < e[i - 1])) throw new Error(`PJWorld: ${id} needs ${n} rising level errors, got ${e.join(', ')}`);
    return { id, errors: e, sphere: [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2, Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2] };
  });

  // class, then material, then object: the draw order is fixed, so coplanar faces never swap from frame to frame
  const classOf = (p: PJWorldPart): number => SURFACE_CLASSES.indexOf(materials[matIndex.get(p.material)!].surface);
  const sorted = parts.filter((p) => p.indices.length).map((p, i) => ({ p, i }))
    .sort((a, b) => classOf(a.p) - classOf(b.p) || matIndex.get(a.p.material)! - matIndex.get(b.p.material)! || a.i - b.i);

  const vtx: ArrayBuffer[] = [], tri: Uint32Array[] = [], clu: ArrayBuffer[] = [];
  let nv = 0, nt = 0, nc = 0;
  const classRanges = Object.fromEntries(SURFACE_CLASSES.map((c) => [c, [0, 0]])) as PJWorld['classRanges'];
  for (const { p } of sorted) {
    const both = SURFACE_CLASSES[classOf(p)] === 'mappedBoth', lines = SURFACE_CLASSES[classOf(p)] === 'line' ? lineClusters(p) : null, per = lines ? 2 : 3;
    const built = lines ? null : MeshoptClusterizer.buildMeshlets(p.indices, p.positions, 3, MAX_CLUSTER_VERTICES, MAX_CLUSTER_TRIANGLES, 0.25);
    const bounds = built ? MeshoptClusterizer.computeMeshletBounds(built, p.positions, 3) : null;
    const count = built ? built.meshletCount : lines!.length, cb = new ArrayBuffer(count * CLUSTER_BYTES), cf = new Float32Array(cb), cu = new Uint32Array(cb);
    const range = classRanges[SURFACE_CLASSES[classOf(p)]];
    if (!range[1]) range[0] = nc;
    range[1] += count;
    for (let c = 0; c < count; c++) {
      const m = built ? MeshoptClusterizer.extractMeshlet(built, c) : lines![c], b = bounds ? bounds[c] : lines![c].bounds;
      const vb = new ArrayBuffer(m.vertices.length * VERTEX_BYTES), vf = new Float32Array(vb), vu = new Uint32Array(vb), mid = [b.centerX, b.centerY, b.centerZ];
      let far = 0, wide = 0;
      for (let i = 0; i < m.vertices.length; i++) { const v = m.vertices[i]; for (let a = 0; a < 3; a++) far = Math.max(far, Math.abs(p.positions[v * 3 + a] - mid[a])); if (p.uvs) wide = Math.max(wide, Math.abs(p.uvs[v * 2]), Math.abs(p.uvs[v * 2 + 1])); }
      const se = powerOver(far / (HALF - 4), STEP), ue = powerOver(wide, 107), step = 2 ** (se - 127), unit = 32767 / 2 ** (ue - 127), grid = mid.map((v) => Math.round(v / step));
      for (let i = 0; i < m.vertices.length; i++) {
        const v = m.vertices[i], s = v * 3, o = i * 5, x = Math.round(p.positions[s] / step) - grid[0] + HALF, y = Math.round(p.positions[s + 1] / step) - grid[1] + HALF, z = Math.round(p.positions[s + 2] / step) - grid[2] + HALF, n = oct9(p.normals[s], p.normals[s + 1], p.normals[s + 2]);
        vu[o] = (x | (y << 18)) >>> 0; vu[o + 1] = ((y >>> 14) | (z << 4) | (n << 22)) >>> 0;
        vu[o + 2] = ((p.colors ? unorm8(p.colors[s]) | (unorm8(p.colors[s + 1]) << 8) | (unorm8(p.colors[s + 2]) << 16) : 0xffffff) | ((n >>> 10) << 24)) >>> 0;
        if (p.uvs) vu[o + 3] = ((Math.round(p.uvs[v * 2] * unit) & 0xffff) | (Math.round(p.uvs[v * 2 + 1] * unit) << 16)) >>> 0;
        if (p.aux) vf[o + 4] = p.aux[v];
      }
      const n = m.triangles.length / per, t = new Uint32Array(n);
      if (lines) for (let i = 0; i < n; i++) t[i] = m.triangles[i * 2] | (m.triangles[i * 2 + 1] << 8);
      else for (let i = 0; i < n; i++) t[i] = m.triangles[i * 3] | (m.triangles[i * 3 + 1] << 8) | (m.triangles[i * 3 + 2] << 16);
      const o = c * 16;
      cf.set([grid[0] * step, grid[1] * step, grid[2] * step, b.radius + step * 2, b.coneAxisX, b.coneAxisY, b.coneAxisZ, both ? 1 : b.coneCutoff], o);   // cutoff 1: never culled by facing
      cu.set([nv, nt, n, matIndex.get(p.material)!, objIndex.get(p.object)!, p.strata === undefined ? p.level : p.strata ? objIndex.get(p.strata)! : NO_GROUP, (p.castShadow ? CLUSTER_CASTS_SHADOW : 0) | (p.strata === undefined ? 0 : CLUSTER_STRATA) | (se << 8) | (ue << 16)], o + 8);
      cf[o + 15] = p.maxDist !== undefined && Number.isFinite(p.maxDist) ? p.maxDist : 0;   // under 0: drawn at any distance, whatever the view's own limit
      vtx.push(vb); tri.push(t); nv += m.vertices.length; nt += n;
    }
    clu.push(cb); nc += count;
  }
  const join = (list: ArrayBuffer[], bytes: number): ArrayBuffer => { const out = new Uint8Array(bytes); let at = 0; for (const b of list) { out.set(new Uint8Array(b), at); at += b.byteLength; } return out.buffer; };
  const triangles = new Uint32Array(nt); let at = 0;
  for (const t of tri) { triangles.set(t, at); at += t.length; }
  return { version: PJWORLD_VERSION, name, materials, objects, classRanges, clusterCount: nc, vertexCount: nv, triangleCount: nt, vertices: join(vtx, nv * VERTEX_BYTES), triangles, clusters: join(clu, nc * CLUSTER_BYTES) };
}

/** unit vector -> octahedral, 9 bits each */
function oct9(x: number, y: number, z: number): number {
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; let u = x / s, v = y / s;
  if (z < 0) { const a = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1), b = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1); u = a; v = b; }
  return (Math.round(u * 255) & 511) | ((Math.round(v * 255) & 511) << 9);
}

/** line segments in runs of up to 124, in the order given (a game hands them over span by span, so a run is already a neighbourhood). The cone
 *  (no axis, cutoff 1) never culls. */
function lineClusters(p: PJWorldPart): { vertices: number[]; triangles: number[]; bounds: { centerX: number; centerY: number; centerZ: number; radius: number; coneAxisX: number; coneAxisY: number; coneAxisZ: number; coneCutoff: number } }[] {
  const out: ReturnType<typeof lineClusters> = [], q = p.positions;
  let local = new Map<number, number>(), vertices: number[] = [], triangles: number[] = [];
  const flush = (): void => {
    if (!triangles.length) return;
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const v of vertices) for (let a = 0; a < 3; a++) { const x = q[v * 3 + a]; if (x < b[a]) b[a] = x; if (x > b[a + 3]) b[a + 3] = x; }
    out.push({ vertices, triangles, bounds: { centerX: (b[0] + b[3]) / 2, centerY: (b[1] + b[4]) / 2, centerZ: (b[2] + b[5]) / 2, radius: Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2, coneAxisX: 0, coneAxisY: 0, coneAxisZ: 0, coneCutoff: 1 } });
    local = new Map(); vertices = []; triangles = [];
  };
  for (let i = 0; i + 1 < p.indices.length; i += 2) {
    if (triangles.length / 2 >= MAX_CLUSTER_TRIANGLES || local.size + 2 > MAX_CLUSTER_VERTICES) flush();
    for (let k = 0; k < 2; k++) { const v = p.indices[i + k]; let l = local.get(v); if (l === undefined) { local.set(v, l = vertices.length); vertices.push(v); } triangles.push(l); }
  }
  flush();
  return out;
}

const unorm8 = (v: number): number => Math.round(Math.max(0, Math.min(1, v)) * 255);

/** where one class of a world sits in its vertex and triangle arrays (a class's clusters, vertices and triangles are each one run) */
export function classSpan(w: PJWorld, c: SurfaceClass): { clusters: [number, number]; vertices: [number, number]; triangles: [number, number] } {
  const [first, count] = w.classRanges[c] ?? [0, 0], u = new Uint32Array(w.clusters);   // a file written before a class existed has none of it
  if (!count) return { clusters: [first, 0], vertices: [0, 0], triangles: [0, 0] };
  const end = first + count, v0 = u[first * 16 + 8], t0 = u[first * 16 + 9];
  const v1 = end < w.clusterCount ? u[end * 16 + 8] : w.vertexCount, t1 = end < w.clusterCount ? u[end * 16 + 9] : w.triangleCount;
  return { clusters: [first, count], vertices: [v0, v1 - v0], triangles: [t0, t1 - t0] };
}

export function packObjects(objects: PJObject[]): ArrayBuffer {
  const buf = new ArrayBuffer(objects.length * OBJECT_BYTES), f = new Float32Array(buf), u = new Uint32Array(buf);
  objects.forEach((o, i) => { f.set(o.sphere, i * 8); f.set(o.errors, i * 8 + 4); u[i * 8 + 7] = o.errors.length; });
  return buf;
}

const MAGIC = 0x33574a50;   // 'PJW3'

/** one file: magic, JSON byte length, JSON padded to 16 bytes, then vertices, triangles (padded), clusters */
export function encodePJWorld(w: PJWorld): ArrayBuffer {
  const { vertices, triangles, clusters, ...head } = w;
  const json = new TextEncoder().encode(JSON.stringify(head));
  const start = (8 + json.length + 15) & ~15, triPad = (triangles.byteLength + 15) & ~15;
  const out = new Uint8Array(start + vertices.byteLength + triPad + clusters.byteLength);
  new DataView(out.buffer).setUint32(0, MAGIC, true); new DataView(out.buffer).setUint32(4, json.length, true);
  out.set(json, 8);
  out.set(new Uint8Array(vertices), start);
  out.set(new Uint8Array(triangles.buffer, triangles.byteOffset, triangles.byteLength), start + vertices.byteLength);
  out.set(new Uint8Array(clusters), start + vertices.byteLength + triPad);
  return out.buffer;
}

export function decodePJWorld(buf: ArrayBuffer): PJWorld {
  const dv = new DataView(buf);
  if (buf.byteLength < 8 || dv.getUint32(0, true) !== MAGIC) throw new Error('PJWorld: not a PJW3 file');
  const n = dv.getUint32(4, true);
  if (8 + n > buf.byteLength) throw new Error('PJWorld: truncated file');
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))) as Omit<PJWorld, 'vertices' | 'triangles' | 'clusters'>;
  if (head.version !== PJWORLD_VERSION) throw new Error(`PJWorld: version ${head.version}, this build reads ${PJWORLD_VERSION}`);
  const a = (8 + n + 15) & ~15, b = a + head.vertexCount * VERTEX_BYTES, c = b + ((head.triangleCount * 4 + 15) & ~15), end = c + head.clusterCount * CLUSTER_BYTES;
  if (end !== buf.byteLength) throw new Error(`PJWorld: expected ${end} bytes, got ${buf.byteLength}`);
  return { ...head, vertices: buf.slice(a, b), triangles: new Uint32Array(buf.slice(b, b + head.triangleCount * 4)), clusters: buf.slice(c, end) };
}
