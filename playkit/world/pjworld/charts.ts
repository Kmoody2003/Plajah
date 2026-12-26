// playkit/world/pjworld/charts.ts
//
// Finds the large flat faces of a world (walls, roads, floors, roofs) so that surfaceMemory.ts can remember what they look like. Each plane of one
// material becomes a chart. A point's place on its chart is its own world position seen along the axis nearest the plane's normal (the projection the
// `opaque` surface uses), so a chart needs no texture coordinates: only its number, kept in the vertex aux number. No three.js here.
import type { PJMaterial, PJWorldPart } from './format';

/** plane: normal and distance along it */
export interface PJChart { plane: [number, number, number, number]; material: string; area: number }
/** a chart number has to fit the tile key (surfaceMemory.ts) */
export const MAX_CHARTS = 1 << 17;

export const chartedId = (material: string): string => `${material}@charted`;

/**
 * Splits the parts: triangles on planes of at least `minArea` m2 move to parts of a `charted` twin of their material, the rest stay as they were.
 * Smooth (curved) faces are never charted. A chart's vertex number is its index + 1; 0 means none.
 */
export function chartParts(parts: PJWorldPart[], materials: PJMaterial[], minArea = 1.5): { parts: PJWorldPart[]; materials: PJMaterial[]; charts: PJChart[]; chartedArea: number; area: number } {
  const byId = new Map(materials.map((m) => [m.id, m])), planes = new Map<string, PJChart>(), owner: (PJChart | null)[][] = []; let area = 0;
  for (const p of parts) {
    const m = byId.get(p.material), mine: (PJChart | null)[] = []; owner.push(mine);
    if (!m || m.surface !== 'opaque' || m.emissive.some((v) => v > 0)) continue;
    const q = p.positions, N = p.normals, ix = p.indices;
    for (let t = 0; t < ix.length; t += 3) {
      const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3, ux = q[b] - q[a], uy = q[b + 1] - q[a + 1], uz = q[b + 2] - q[a + 2], vx = q[c] - q[a], vy = q[c + 1] - q[a + 1], vz = q[c + 2] - q[a + 2];
      let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; const l = Math.hypot(x, y, z); mine.push(null); if (l < 1e-9) continue;
      x /= l; y /= l; z /= l; area += l / 2;
      if ([a, b, c].some((k) => N[k] * x + N[k + 1] * y + N[k + 2] * z < 0.9998)) continue;
      const d = x * q[a] + y * q[a + 1] + z * q[a + 2], key = `${p.material}|${Math.round(x * 1000)}|${Math.round(y * 1000)}|${Math.round(z * 1000)}|${Math.round(d * 200)}`;
      let ch = planes.get(key); if (!ch) planes.set(key, ch = { plane: [x, y, z, d], material: p.material, area: 0 });
      ch.area += l / 2; mine[mine.length - 1] = ch;
    }
  }
  const charts = [...planes.values()].filter((c) => c.area >= minArea).sort((a, b) => b.area - a.area).slice(0, MAX_CHARTS - 1), number = new Map(charts.map((c, i) => [c, i + 1])), out: PJWorldPart[] = [], twins = new Map<string, PJMaterial>();
  parts.forEach((p, k) => {
    const split = [[] as number[], [] as number[]], nums: number[] = [];
    owner[k].forEach((c, t) => { const n = c ? number.get(c) ?? 0 : 0, to = split[n ? 1 : 0]; to.push(p.indices[t * 3], p.indices[t * 3 + 1], p.indices[t * 3 + 2]); if (n) nums.push(n); });
    if (!nums.length) { out.push(p); return; }
    if (split[0].length) out.push(pick(p, split[0]));
    if (!twins.has(p.material)) twins.set(p.material, { ...byId.get(p.material)!, id: chartedId(p.material), surface: 'charted' });
    out.push({ ...pick(p, split[1], nums), material: chartedId(p.material) });
  });
  return { parts: out, materials: [...materials, ...twins.values()], charts, chartedArea: charts.reduce((s, c) => s + c.area, 0), area };
}

/** the part with only these triangles; `nums` = each triangle's chart, written to its vertices (one vertex per corner and chart) */
function pick(p: PJWorldPart, corners: number[], nums?: number[]): PJWorldPart {
  const at = new Map<number, number>(), from: number[] = [], aux: number[] = [], indices = new Uint32Array(corners.length), span = p.positions.length / 3;
  corners.forEach((v, i) => { const n = nums ? nums[Math.floor(i / 3)] : 0, k = n * span + v; let l = at.get(k); if (l === undefined) { at.set(k, l = from.length); from.push(v); aux.push(n); } indices[i] = l; });
  const take = (a: ArrayLike<number>, w: number): Float32Array => { const o = new Float32Array(from.length * w); from.forEach((v, i) => { for (let c = 0; c < w; c++) o[i * w + c] = a[v * w + c]; }); return o; };
  return { ...p, positions: take(p.positions, 3), normals: take(p.normals, 3), indices, uvs: p.uvs && take(p.uvs, 2), colors: p.colors && take(p.colors, 3), aux: nums ? aux : p.aux && take(p.aux, 1) };
}
