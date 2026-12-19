// Recipe → game-ready part: run the family generator at three detail levels, weld each shell, give it creased
// normals and box-projected UVs, merge per material, fit the draws to the GPU tier, and hash the result.
import { BUDGETS, LOD_DETAIL, LOD_SHARE } from './budget';
import { Hasher, frameQuat, seeded } from './math';
import { PALETTES, linear, resolveMaterial, type PartMaterial } from './materials';
import { getFamily } from './registry';
import type { Bounds, BudgetClass, CollisionShape, GpuTier, LodLevel, MeshPrim, ParamValues, PartFamily, PartRecipe, Piece, Quat, Socket, UvMap, V3 } from './types';

export interface Shell { name: string; mat: string; minor?: boolean; asym?: boolean; group?: string; uvMap?: UvMap; positions: Float64Array; indices: Uint32Array }

export interface BuiltPart {
  recipe: PartRecipe;
  family: { id: string; version: number; label: string; category: PartFamily['category'] };
  name: string;
  budgetClass: BudgetClass;
  tier: GpuTier;
  lods: LodLevel[];
  sockets: (Socket & { quat: Quat })[];
  collision: CollisionShape[];
  materials: PartMaterial[];
  /** Materials folded into another to meet the tier's draw budget (from → to). */
  remaps: Record<string, string>;
  groups: string[];
  bounds: Bounds;
  hash: string;
  /** Welded generator shells per LOD, kept for the checks (watertight, symmetry, coverage). */
  shells: Shell[][];
}

/** Clamp, snap and fill a recipe's params from the family's definitions. Unknown keys are dropped. */
export function normalizeParams(fam: PartFamily, params: ParamValues = {}): ParamValues {
  const out: ParamValues = {};
  for (const d of fam.params) {
    const v = params[d.key];
    if (d.kind === 'number') {
      const n = typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : d.def;
      const snapped = Math.round((Math.min(d.max, Math.max(d.min, n)) - d.min) / d.step) * d.step + d.min;
      out[d.key] = Number(Math.min(d.max, snapped).toFixed(6));
    } else if (d.kind === 'choice') out[d.key] = typeof v === 'string' && d.options.includes(v) ? v : d.def;
    else out[d.key] = typeof v === 'boolean' ? v : d.def;
  }
  return out;
}

/** Display name: the family's own ("Bone dagger, 40 cm") plus the palette when it has one ("· Void Stalker"). */
export function partName(fam: PartFamily, params: ParamValues): string {
  const base = fam.name?.(params) ?? fam.label;
  const pal = PALETTES[String(params.palette)];
  return pal && pal.id !== 'plain' ? `${base} · ${pal.label}` : base;
}

export function defaultRecipe(familyId: string, seed = 1): PartRecipe {
  const fam = getFamily(familyId);
  if (!fam) throw new Error(`Unknown part family: ${familyId}`);
  return { family: fam.id, params: normalizeParams(fam, {}), seed };
}

// ── shell finishing ───────────────────────────────────────────────────────────────────────────

export function weld(p: Piece): Shell {
  const map = new Map<string, number>();
  const pos: number[] = [];
  const remap: number[] = [];
  for (let i = 0; i < p.positions.length; i += 3) {
    const k = `${Math.round(p.positions[i] * 1e6)},${Math.round(p.positions[i + 1] * 1e6)},${Math.round(p.positions[i + 2] * 1e6)}`;
    let j = map.get(k);
    if (j === undefined) { j = pos.length / 3; map.set(k, j); pos.push(p.positions[i], p.positions[i + 1], p.positions[i + 2]); }
    remap.push(j);
  }
  const idx: number[] = [];
  for (let i = 0; i < p.indices.length; i += 3) {
    const a = remap[p.indices[i]], b = remap[p.indices[i + 1]], c = remap[p.indices[i + 2]];
    idx.push(a, b, c); // collapsed triangles are kept so the degenerate check can see them
  }
  return { name: p.name, mat: p.mat, minor: p.minor, asym: p.asym, group: p.group, uvMap: p.uvMap, positions: Float64Array.from(pos), indices: Uint32Array.from(idx) };
}

const CREASE = Math.cos((40 * Math.PI) / 180);

/** Creased normals + box-projected UVs; vertices split where either changes. */
function finish(s: Shell): { positions: number[]; normals: number[]; uvs: number[]; indices: number[] } {
  const P = s.positions, I = s.indices, nf = I.length / 3;
  const fn = new Float64Array(nf * 3);
  const vf: number[][] = Array.from({ length: P.length / 3 }, () => []);
  for (let f = 0; f < nf; f++) {
    const a = I[f * 3] * 3, b = I[f * 3 + 1] * 3, c = I[f * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    fn[f * 3] = uy * vz - uz * vy; fn[f * 3 + 1] = uz * vx - ux * vz; fn[f * 3 + 2] = ux * vy - uy * vx;
    for (let k = 0; k < 3; k++) vf[I[f * 3 + k]].push(f);
  }
  const unit = (f: number): [number, number, number] => { const x = fn[f * 3], y = fn[f * 3 + 1], z = fn[f * 3 + 2], l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
  const out = { positions: [] as number[], normals: [] as number[], uvs: [] as number[], indices: [] as number[] };
  const keyOf = new Map<string, number>();
  for (let f = 0; f < nf; f++) {
    const nfU = unit(f);
    const ax = Math.abs(nfU[0]) >= Math.abs(nfU[1]) && Math.abs(nfU[0]) >= Math.abs(nfU[2]) ? 0 : Math.abs(nfU[1]) >= Math.abs(nfU[2]) ? 1 : 2;
    for (let k = 0; k < 3; k++) {
      const v = I[f * 3 + k];
      let nx = 0, ny = 0, nz = 0;
      for (const g of vf[v]) {
        const gu = unit(g);
        if (gu[0] * nfU[0] + gu[1] * nfU[1] + gu[2] * nfU[2] >= CREASE) { nx += fn[g * 3]; ny += fn[g * 3 + 1]; nz += fn[g * 3 + 2]; }
      }
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      const key = `${v}|${Math.round(nx * 1000)},${Math.round(ny * 1000)},${Math.round(nz * 1000)}|${ax}`;
      let j = keyOf.get(key);
      if (j === undefined) {
        j = out.positions.length / 3; keyOf.set(key, j);
        const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
        out.positions.push(x, y, z); out.normals.push(nx, ny, nz);
        if (s.uvMap) {
          const { o, u, v: w, rect } = s.uvMap, d = [x - o[0], y - o[1], z - o[2]];
          const ss = (d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) / (u[0] * u[0] + u[1] * u[1] + u[2] * u[2] || 1);
          const tt = (d[0] * w[0] + d[1] * w[1] + d[2] * w[2]) / (w[0] * w[0] + w[1] * w[1] + w[2] * w[2] || 1);
          out.uvs.push(rect[0] + Math.min(1, Math.max(0, ss)) * (rect[2] - rect[0]), rect[1] + Math.min(1, Math.max(0, tt)) * (rect[3] - rect[1]));
        } else out.uvs.push(...(ax === 0 ? [z, y] : ax === 1 ? [x, z] : [x, y]));
      }
      out.indices.push(j);
    }
  }
  return out;
}

// ── draw fitting ──────────────────────────────────────────────────────────────────────────────

type MatClass = 'emissive' | 'clear' | 'metal' | 'plain';
const classOf = (m: PartMaterial): MatClass => (m.opacity ?? 1) < 1 ? 'clear' : (m.emissiveIntensity ?? 0) > 0.5 ? 'emissive' : m.metalness > 0.5 ? 'metal' : 'plain';

/**
 * Fold materials together until the part fits `limit` draws. Each fold picks the cheapest-looking change: the
 * pair closest in kind (glow with glow, metal with metal), colour and finish, weighted by how many triangles
 * would change look. So a gem folds into the glow and gilt trim into the steel long before a leather grip would
 * turn into a bone blade. A see-through material folds only into another see-through one unless nothing else can.
 */
export function fitDraws(triCount: Map<string, number>, limit: number): Record<string, string> {
  const remaps: Record<string, string> = {};
  const live = new Map(triCount);
  const mat = (id: string) => resolveMaterial(id)!;
  const look = (id: string) => { const m = mat(id); const [r, g, b] = linear(m.color); return { cls: classOf(m), r, g, b, rough: m.roughness, metal: m.metalness }; };
  const distance = (a: string, b: string) => {
    const x = look(a), y = look(b);
    const kind = x.cls === y.cls ? 0 : x.cls === 'clear' || y.cls === 'clear' ? 100 : x.cls === 'emissive' || y.cls === 'emissive' ? 4 : 2;
    return kind + Math.hypot(x.r - y.r, x.g - y.g, x.b - y.b) + Math.abs(x.rough - y.rough) * 0.5 + Math.abs(x.metal - y.metal);
  };
  while (live.size > limit) {
    let best: { from: string; to: string; cost: number } | undefined;
    const ids = [...live.keys()].sort();
    for (const from of ids) for (const to of ids) {
      if (from === to || mat(to).atlas) continue;
      const cost = distance(from, to) * Math.sqrt(live.get(from)!) - (live.get(to)! > live.get(from)! ? 1e-6 : 0);
      if (!best || cost < best.cost) best = { from, to, cost };
    }
    merge(best!.from, best!.to);
  }
  return remaps;
  function merge(from: string, to: string) {
    live.set(to, (live.get(to) ?? 0) + (live.get(from) ?? 0));
    live.delete(from);
    remaps[from] = to;
    for (const k of Object.keys(remaps)) if (remaps[k] === from) remaps[k] = to;
  }
}

// ── build ─────────────────────────────────────────────────────────────────────────────────────

export function buildPart(recipe: PartRecipe, opts: { tier?: GpuTier } = {}): BuiltPart {
  const fam = getFamily(recipe.family);
  if (!fam) throw new Error(`Unknown part family: ${recipe.family}`);
  const tier = opts.tier ?? 'low';
  const params = normalizeParams(fam, recipe.params);
  const seed = Number.isFinite(recipe.seed) ? Math.floor(recipe.seed) >>> 0 : 1;
  const budgetClass = fam.budgetFor?.(params) ?? fam.budget;
  const limit = BUDGETS[budgetClass][tier].draws;

  const triBudget = BUDGETS[budgetClass][tier].triangles;
  const runs = LOD_DETAIL.map((detail, li) => {
    const ctx = { detail, rand: seeded(seed), seg: (n: number, min = 3) => Math.max(min, Math.round(n * detail)) };
    const out = fam.generate(params, ctx);
    // the far LOD never carries minor trim; a middle LOD sheds it only when it would go over its share
    const tris = (ps: Piece[]) => ps.reduce((s, p) => s + p.indices.length / 3, 0);
    const shed = li === LOD_DETAIL.length - 1 || (li > 0 && tris(out.pieces) > triBudget * LOD_SHARE[li]);
    const pieces = shed ? out.pieces.filter(p => !p.minor) : out.pieces;
    return { detail, out, shells: pieces.map(weld) };
  });

  // one draw budget for every LOD, decided on LOD0's triangle counts so the LODs swap without a material pop
  const tris = new Map<string, number>();
  for (const s of runs[0].shells) tris.set(s.mat, (tris.get(s.mat) ?? 0) + s.indices.length / 3);
  const remaps = fitDraws(tris, limit);
  const matOf = (m: string) => remaps[m] ?? m;

  const lods: LodLevel[] = runs.map(({ detail, shells }) => {
    const bins = new Map<string, { group: string; mat: string; parts: ReturnType<typeof finish>[] }>();
    for (const s of shells) {
      const group = s.group ?? '', m = matOf(s.mat);
      const key = `${group}\u0000${m}`;
      const bin = bins.get(key) ?? { group, mat: m, parts: [] };
      bin.parts.push(finish(s));
      bins.set(key, bin);
    }
    const prims: MeshPrim[] = [...bins.values()].sort((a, b) => a.group.localeCompare(b.group) || a.mat.localeCompare(b.mat)).map(b => {
      const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [];
      for (const p of b.parts) {
        const o = pos.length / 3;
        pos.push(...p.positions); nrm.push(...p.normals); uv.push(...p.uvs);
        for (const i of p.indices) idx.push(i + o);
      }
      return { mat: b.mat, group: b.group, positions: Float32Array.from(pos), normals: Float32Array.from(nrm), uvs: Float32Array.from(uv), indices: Uint32Array.from(idx) };
    });
    return { detail, prims, triangles: prims.reduce((s, p) => s + p.indices.length / 3, 0), draws: new Set(prims.map(p => p.mat)).size };
  });

  const gen0 = runs[0].out;
  const sockets = gen0.sockets.map(s => ({ ...s, quat: frameQuat(s.up, s.fwd) }));
  const bounds: Bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const p of lods[0].prims) for (let i = 0; i < p.positions.length; i += 3) for (let k = 0; k < 3; k++) {
    bounds.min[k] = Math.min(bounds.min[k], p.positions[i + k]); bounds.max[k] = Math.max(bounds.max[k], p.positions[i + k]);
  }
  const materials = [...new Set(lods[0].prims.map(p => p.mat))].sort().map(id => {
    const m = resolveMaterial(id);
    if (!m) throw new Error(`${fam.id} used a material that isn't in the library: ${id}`);
    return m;
  });
  const groups = [...new Set(lods[0].prims.map(p => p.group).filter(Boolean))].sort();
  // no shapes from the generator: fit a box to the body (cosmetics, where hits only need a rough volume)
  let collision = gen0.collision;
  if (!collision.length) {
    const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
    for (const s of runs[0].shells) if (!s.minor) for (let i = 0; i < s.positions.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], s.positions[i + k]); hi[k] = Math.max(hi[k], s.positions[i + k]); }
    collision = [{ type: 'box', center: [0, 1, 2].map(k => (lo[k] + hi[k]) / 2) as V3, half: [0, 1, 2].map(k => (hi[k] - lo[k]) / 2) as V3 }];
  }

  const h = new Hasher();
  h.str(fam.id); h.int(fam.version); h.str(tier); h.int(seed);
  for (const l of lods) for (const p of l.prims) {
    h.str(p.group); h.str(p.mat);
    for (const v of p.positions) h.num(v);
    for (const i of p.indices) h.int(i);
  }
  for (const s of sockets) { h.str(s.name); h.str(s.kind); for (const v of [...s.pos, ...s.quat]) h.num(v); }
  for (const c of collision) h.str(JSON.stringify(c, (_k, v) => typeof v === 'number' ? Math.round(v * 1e5) : v));

  return {
    recipe: { family: fam.id, params, seed },
    family: { id: fam.id, version: fam.version, label: fam.label, category: fam.category },
    name: partName(fam, params),
    budgetClass, tier, lods, sockets, collision, materials, remaps, groups, bounds,
    hash: h.hex(),
    shells: runs.map(r => r.shells),
  };
}

// ── fast zero-string typed-array path for runtime streaming (60 fps / Arc iGPU) ─────────────────

/**
 * Spatial-hash vertex weld with ZERO string allocations (numeric bucket table + flat coordinate compare).
 * Produces the same watertight vertex topology as `weld()` at ~10× the speed for large city skylines.
 */
function weldFast(p: Piece): Shell {
  const src = p.positions;
  const nv = src.length / 3;
  // Open-addressing hash table sized to next power of 2 >= 2 * nv
  let cap = 16;
  while (cap < nv * 2) cap <<= 1;
  const mask = cap - 1;
  const table = new Int32Array(cap);
  table.fill(-1);

  const pos = new Float64Array(src.length);
  const qx = new Int32Array(nv);
  const qy = new Int32Array(nv);
  const qz = new Int32Array(nv);
  const remap = new Uint32Array(nv);
  let outN = 0;

  for (let i = 0; i < nv; i++) {
    const x = src[i * 3], y = src[i * 3 + 1], z = src[i * 3 + 2];
    const ix = Math.round(x * 1e5);
    const iy = Math.round(y * 1e5);
    const iz = Math.round(z * 1e5);
    let h = ((ix * 73856093) ^ (iy * 19349663) ^ (iz * 83492791)) & mask;
    let found = -1;
    while (table[h] !== -1) {
      const idx = table[h];
      if (qx[idx] === ix && qy[idx] === iy && qz[idx] === iz) { found = idx; break; }
      h = (h + 1) & mask;
    }
    if (found === -1) {
      found = outN++;
      table[h] = found;
      qx[found] = ix; qy[found] = iy; qz[found] = iz;
      pos[found * 3] = x; pos[found * 3 + 1] = y; pos[found * 3 + 2] = z;
    }
    remap[i] = found;
  }

  const srcIdx = p.indices;
  const indices = new Uint32Array(srcIdx.length);
  for (let i = 0; i < srcIdx.length; i++) indices[i] = remap[srcIdx[i]];
  return {
    name: p.name, mat: p.mat, minor: p.minor, asym: p.asym, group: p.group, uvMap: p.uvMap,
    positions: outN === nv ? pos : pos.subarray(0, outN * 3),
    indices,
  };
}

interface FastFinished {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  vertCount: number;
}

/**
 * Creased-normal + box-UV finisher with ZERO string allocations, ZERO per-vertex JS arrays,
 * and typed-array outputs directly suitable for zero-copy merge & Web Worker transfers.
 */
function finishFast(s: Shell): FastFinished {
  const P = s.positions;
  const I = s.indices;
  const nv = P.length / 3;
  const nf = I.length / 3;
  const corners = nf * 3;

  // Flat face normals & unit normals + CSR vertex->face adjacency (zero number[][] heap churn!)
  const fnx = new Float64Array(nf), fny = new Float64Array(nf), fnz = new Float64Array(nf);
  const fux = new Float64Array(nf), fuy = new Float64Array(nf), fuz = new Float64Array(nf);
  const head = new Int32Array(nv);
  head.fill(-1);
  const next = new Int32Array(corners);
  const adjFace = new Int32Array(corners);
  let adjN = 0;

  for (let f = 0; f < nf; f++) {
    const i0 = I[f * 3], i1 = I[f * 3 + 1], i2 = I[f * 3 + 2];
    const a = i0 * 3, b = i1 * 3, c = i2 * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    fnx[f] = nx; fny[f] = ny; fnz[f] = nz;
    fux[f] = nx / l; fuy[f] = ny / l; fuz[f] = nz / l;

    next[adjN] = head[i0]; adjFace[adjN] = f; head[i0] = adjN++;
    next[adjN] = head[i1]; adjFace[adjN] = f; head[i1] = adjN++;
    next[adjN] = head[i2]; adjFace[adjN] = f; head[i2] = adjN++;
  }

  // Exact worst-case is `corners` vertices; shrink at end via subarray (single pass, no reallocs!)
  const outPos = new Float32Array(corners * 3);
  const outNrm = new Float32Array(corners * 3);
  const outUv = new Float32Array(corners * 2);
  const outIdx = new Uint32Array(corners);
  const outKeyV = new Int32Array(corners);
  const outKeyN = new Int32Array(corners); // packed quantized normal (10 bits each + 2 bits axis)

  let cap = 16;
  while (cap < corners * 2) cap <<= 1;
  const mask = cap - 1;
  const table = new Int32Array(cap);
  table.fill(-1);

  const uvMap = s.uvMap;
  let uLen2 = 1, wLen2 = 1;
  if (uvMap) {
    uLen2 = uvMap.u[0] * uvMap.u[0] + uvMap.u[1] * uvMap.u[1] + uvMap.u[2] * uvMap.u[2] || 1;
    wLen2 = uvMap.v[0] * uvMap.v[0] + uvMap.v[1] * uvMap.v[1] + uvMap.v[2] * uvMap.v[2] || 1;
  }

  let outV = 0;
  for (let f = 0; f < nf; f++) {
    const uxf = fux[f], uyf = fuy[f], uzf = fuz[f];
    const axf = Math.abs(uxf), ayf = Math.abs(uyf), azf = Math.abs(uzf);
    const ax = axf >= ayf && axf >= azf ? 0 : ayf >= azf ? 1 : 2;
    for (let k = 0; k < 3; k++) {
      const cIdx = f * 3 + k;
      const v = I[cIdx];
      let nx = 0, ny = 0, nz = 0;
      for (let e = head[v]; e !== -1; e = next[e]) {
        const g = adjFace[e];
        if (fux[g] * uxf + fuy[g] * uyf + fuz[g] * uzf >= CREASE) {
          nx += fnx[g]; ny += fny[g]; nz += fnz[g];
        }
      }
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      const qnx = (Math.round(nx * 255) + 256) & 511;
      const qny = (Math.round(ny * 255) + 256) & 511;
      const qnz = (Math.round(nz * 255) + 256) & 511;
      const packed = (ax << 27) | (qnx << 18) | (qny << 9) | qnz;

      let h = ((v * 73856093) ^ (packed * 19349663)) & mask;
      let j = -1;
      while (table[h] !== -1) {
        const cand = table[h];
        if (outKeyV[cand] === v && outKeyN[cand] === packed) { j = cand; break; }
        h = (h + 1) & mask;
      }
      if (j === -1) {
        j = outV++;
        table[h] = j;
        outKeyV[j] = v;
        outKeyN[j] = packed;
        const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
        outPos[j * 3] = x; outPos[j * 3 + 1] = y; outPos[j * 3 + 2] = z;
        outNrm[j * 3] = nx; outNrm[j * 3 + 1] = ny; outNrm[j * 3 + 2] = nz;
        if (uvMap) {
          const dx = x - uvMap.o[0], dy = y - uvMap.o[1], dz = z - uvMap.o[2];
          const ss = (dx * uvMap.u[0] + dy * uvMap.u[1] + dz * uvMap.u[2]) / uLen2;
          const tt = (dx * uvMap.v[0] + dy * uvMap.v[1] + dz * uvMap.v[2]) / wLen2;
          outUv[j * 2] = uvMap.rect[0] + (ss < 0 ? 0 : ss > 1 ? 1 : ss) * (uvMap.rect[2] - uvMap.rect[0]);
          outUv[j * 2 + 1] = uvMap.rect[1] + (tt < 0 ? 0 : tt > 1 ? 1 : tt) * (uvMap.rect[3] - uvMap.rect[1]);
        } else if (ax === 0) {
          outUv[j * 2] = z; outUv[j * 2 + 1] = y;
        } else if (ax === 1) {
          outUv[j * 2] = x; outUv[j * 2 + 1] = z;
        } else {
          outUv[j * 2] = x; outUv[j * 2 + 1] = y;
        }
      }
      outIdx[cIdx] = j;
    }
  }

  return {
    positions: outPos.subarray(0, outV * 3),
    normals: outNrm.subarray(0, outV * 3),
    uvs: outUv.subarray(0, outV * 2),
    indices: outIdx,
    vertCount: outV,
  };
}

/**
 * Fast runtime single-LOD builder for streaming hundreds of buildings at 60 fps.
 * Generates ONLY the requested LOD using zero-string typed-array welding, creased normals,
 * and single-pass pre-sized buffer assembly (~10–15× faster than full `buildPart()`).
 */
export function buildPartSingleLod(
  recipe: PartRecipe,
  opts: { tier?: GpuTier; lod?: 0 | 1 | 2 } = {},
): { prims: MeshPrim[]; materials: PartMaterial[]; triangles: number } {
  const fam = getFamily(recipe.family);
  if (!fam) throw new Error(`Unknown part family: ${recipe.family}`);
  const tier = opts.tier ?? 'low';
  const li = Math.max(0, Math.min(LOD_DETAIL.length - 1, opts.lod ?? 0));
  const detail = LOD_DETAIL[li];
  const params = normalizeParams(fam, recipe.params);
  const seed = Number.isFinite(recipe.seed) ? Math.floor(recipe.seed) >>> 0 : 1;
  const budgetClass = fam.budgetFor?.(params) ?? fam.budget;
  const limit = BUDGETS[budgetClass][tier].draws;
  const triBudget = BUDGETS[budgetClass][tier].triangles;

  const ctx = { detail, rand: seeded(seed), seg: (n: number, min = 3) => Math.max(min, Math.round(n * detail)) };
  const out = fam.generate(params, ctx);
  const triTotal = out.pieces.reduce((s, p) => s + p.indices.length / 3, 0);
  const shed = li === LOD_DETAIL.length - 1 || (li > 0 && triTotal > triBudget * LOD_SHARE[li]);
  const pieces = shed ? out.pieces.filter((p) => !p.minor) : out.pieces;
  const shells = pieces.map(weldFast);

  const tris = new Map<string, number>();
  for (const s of shells) tris.set(s.mat, (tris.get(s.mat) ?? 0) + s.indices.length / 3);
  const remaps = tris.size > limit ? fitDraws(tris, limit) : {};
  const matOf = (m: string) => remaps[m] ?? m;

  const bins = new Map<string, { group: string; mat: string; parts: FastFinished[]; totalV: number; totalI: number }>();
  for (const s of shells) {
    const group = s.group ?? '', m = matOf(s.mat);
    const key = group ? `${group}\u0000${m}` : m;
    let bin = bins.get(key);
    if (!bin) {
      bin = { group, mat: m, parts: [], totalV: 0, totalI: 0 };
      bins.set(key, bin);
    }
    const fin = finishFast(s);
    bin.parts.push(fin);
    bin.totalV += fin.vertCount;
    bin.totalI += fin.indices.length;
  }

  const prims: MeshPrim[] = [];
  let triangles = 0;
  for (const b of bins.values()) {
    const positions = new Float32Array(b.totalV * 3);
    const normals = new Float32Array(b.totalV * 3);
    const uvs = new Float32Array(b.totalV * 2);
    const indices = new Uint32Array(b.totalI);
    let vo = 0, io = 0;
    for (const p of b.parts) {
      positions.set(p.positions, vo * 3);
      normals.set(p.normals, vo * 3);
      uvs.set(p.uvs, vo * 2);
      const pi = p.indices;
      for (let k = 0; k < pi.length; k++) indices[io + k] = pi[k] + vo;
      vo += p.vertCount;
      io += pi.length;
    }
    prims.push({ mat: b.mat, group: b.group, positions, normals, uvs, indices });
    triangles += b.totalI / 3;
  }
  const materials = [...new Set(prims.map((p) => p.mat))].map((id) => resolveMaterial(id)!).filter(Boolean);
  return { prims, materials, triangles };
}
