// A square of real fabric falling over a round table, on Build's cloth solver (services/soft/drape). Millimetres, grams, seconds.
import { ClothSim, DEFAULT_SIM, buildCloth } from '../../soft/drape/cloth';
import { FABRICS, fabricById, type Fabric } from '../../soft/drape/fabrics';
import type { SdfGrid } from '../../soft/drape/avatar';

export { FABRICS };
export const TABLE = { r: 230, top: 420, thick: 24, edge: 8 };
const sd = (x: number, y: number, z: number) => { const dx = Math.hypot(x, z) - TABLE.r + TABLE.edge, dy = Math.abs(y - TABLE.top + TABLE.thick / 2) - TABLE.thick / 2 + TABLE.edge; return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - TABLE.edge; };
let grid: SdfGrid | null = null;
function table(): SdfGrid {
  if (grid) return grid; const cell = 8, half = TABLE.r + 64, nx = Math.ceil(2 * half / cell) + 1, ny = 21, y0 = TABLE.top - 104, data = new Float32Array(nx * ny * nx);
  for (let k = 0; k < nx; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) data[(k * ny + j) * nx + i] = Math.min(60, sd(i * cell - half, y0 + j * cell, k * cell - half));
  return (grid = { origin: [-half, y0, -half], cell, nx, ny, nz: nx, data, far: 60 });
}
export const findFabric = (name: string): Fabric | undefined => { const q = name.trim().toLowerCase(); return fabricById(q) ?? FABRICS.find(f => f.name.toLowerCase() === q) ?? FABRICS.find(f => f.name.toLowerCase().includes(q)); };
export function dropFabric(f: Fabric, size = 760, h = 20): ClothSim {
  const s = size / 2, m = buildCloth([{ id: 'sheet', name: 'Sheet', pieceId: 'sheet', role: 'other', seam: [[-s, -s], [s, -s], [s, s], [-s, s]], fabric: f, grainAngle: 0, map: q => [q[0], TABLE.top + 60, q[1]] }], [], h);
  return new ClothSim(m, table(), { ...DEFAULT_SIM, substeps: 10, damping: 1.6 });
}
/** Share of the overhanging ring the hanging fabric covers when seen from above: 100 is a board, low is limp. */
export function drapePercent(sim: ClothSim): number {
  const { pos, tris } = sim.m, c = 4, half = 560, n = 2 * half / c, hit = new Uint8Array(n * n);
  for (let t = 0; t < tris.length; t += 3) {
    const p = [0, 1, 2].map(k => [(pos[3 * tris[t + k]] + half) / c, (pos[3 * tris[t + k] + 2] + half) / c]), A = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1]); if (Math.abs(A) < 1e-9) continue;
    const lo = (k: number) => Math.max(0, Math.floor(Math.min(p[0][k], p[1][k], p[2][k]))), hi = (k: number) => Math.min(n - 1, Math.ceil(Math.max(p[0][k], p[1][k], p[2][k])));
    for (let y = lo(1); y <= hi(1); y++) for (let x = lo(0); x <= hi(0); x++) { const e = (a: number[], b: number[]) => ((b[0] - a[0]) * (y + 0.5 - a[1]) - (x + 0.5 - a[0]) * (b[1] - a[1])) / A; if (e(p[0], p[1]) >= 0 && e(p[1], p[2]) >= 0 && e(p[2], p[0]) >= 0) hit[y * n + x] = 1; }
  }
  let a = 0; for (const v of hit) a += v; const disc = Math.PI * TABLE.r ** 2, flat = (sim.m.rest2.reduce((m, v) => Math.max(m, v), 0) * 2) ** 2;
  return Math.max(0, Math.min(100, (a * c * c - disc) / (flat - disc) * 100));
}
