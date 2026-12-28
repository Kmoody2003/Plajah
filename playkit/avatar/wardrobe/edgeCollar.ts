// A tailored collar sewn onto a jacket's own neck edge. A ring built round the neck stands where it was put; this one takes its place, its bones and
// its body shapes from the edge it is sewn to, so it stays on the jacket whatever body wears it and however the arms hang.
import type { Edge } from './edgeTrim';

/** the edge from one front to the other round the back of the neck, in order, or null where the garment has none */
export function neckEdge(pos: ArrayLike<number>, edges: Edge[], id: Int32Array, neck: { x: number; y: number; z: number }): number[] | null {
  let s = -1;
  edges.forEach((e, j) => { if (e && id[j] === j && Math.abs(pos[j * 3] - neck.x) < 0.025 && Math.abs(pos[j * 3 + 1] - neck.y) < 0.12 && pos[j * 3 + 2] < neck.z && (s < 0 || pos[j * 3 + 1] > pos[s * 3 + 1])) s = j; });
  if (s < 0) return null;
  const walk = (first: 0 | 1): number[] => {
    const out: number[] = []; let from = s, at = id[edges[s]![first]], run = 0;
    for (let k = 0; k < 80 && at !== s && edges[at]; k++) {
      run += Math.hypot(pos[at * 3] - pos[from * 3], pos[at * 3 + 1] - pos[from * 3 + 1], pos[at * 3 + 2] - pos[from * 3 + 2]);
      if (run > 0.3 || pos[at * 3 + 2] > neck.z + 0.09) break;             // the collarbone: the lapel's from here
      out.push(at); const [a, b] = edges[at]!, next = id[a] === from ? id[b] : id[a]; from = at; at = next;
    }
    return out;
  };
  const loop = [...walk(0).reverse(), s, ...walk(1)];
  return loop.length >= 9 ? loop : null;
}

/** rows across the collar: sewn, up the stand, over the roll, down the fall */
export const ROWS = 5;
export interface Collar { pos: Float32Array; uv: Float32Array; tris: number[]; /** the garment point each collar point goes with */ from: Int32Array }
export function sewCollar(pos: ArrayLike<number>, nor: ArrayLike<number>, loop: number[], neck: { x: number; z: number }, size = { stand: 0.026, fall: 0.034 }): Collar {
  const n = loop.length, out = new Float32Array(n * ROWS * 3), uv = new Float32Array(n * ROWS * 2), from = new Int32Array(n * ROWS), tris: number[] = [];
  const at = [0]; for (let i = 1; i < n; i++) at.push(at[i - 1] + Math.hypot(...[0, 1, 2].map((c) => pos[loop[i] * 3 + c] - pos[loop[i - 1] * 3 + c]))); const all = at[n - 1];
  // the skin dips at the spine between the two muscles of the neck; a collar is stiff and runs straight across
  let even = loop.map((j) => pos[j * 3 + 1]); for (let p = 0; p < 40; p++) even = even.map((y, i) => (i && i < n - 1 ? Math.max(pos[loop[i] * 3 + 1], (even[i - 1] + even[i + 1]) / 2) : y));
  for (let i = 0; i < n; i++) {
    const j = loop[i] * 3, up = even[i] - pos[j + 1], u = at[i] / all, k = Math.min(1, Math.min(u, 1 - u) / 0.3), full = k * k * (3 - 2 * k), p = [pos[j], pos[j + 1], pos[j + 2]], N = [nor[j], nor[j + 1], nor[j + 2]];
    let ix = neck.x - p[0], iz = neck.z - p[2]; const l = Math.hypot(ix, iz) || 1; ix /= l; iz /= l;                                   // toward the neck
    // down the cloth, away from the neck: the way the fall lies
    const d = -(ix * N[0] + iz * N[2]); let q = [-ix - N[0] * d, -N[1] * d, -iz - N[2] * d]; const ql = Math.hypot(...q) || 1; q = q.map((v) => v / ql);
    const st = size.stand * (0.25 + 0.75 * full), fa = size.fall * (0.55 + 0.45 * full), lean = Math.min(0.3 * st, l * 0.2);
    const rows = [[ix * 0.001 - N[0] * 0.002, -0.002, iz * 0.001 - N[2] * 0.002], [ix * lean, up + st * 0.75, iz * lean], [ix * lean * 0.6 - ix * 0.002, up + st, iz * lean * 0.6 - iz * 0.002],
      [-ix * 0.006 + N[0] * 0.004, up + st * 0.55 + N[1] * 0.004, -iz * 0.006 + N[2] * 0.004], [q[0] * fa + N[0] * 0.005, q[1] * fa + N[1] * 0.005, q[2] * fa + N[2] * 0.005]];
    rows.forEach((r, k2) => { const o = i * ROWS + k2; from[o] = loop[i]; for (let c = 0; c < 3; c++) out[o * 3 + c] = p[c] + r[c]; uv[o * 2] = at[i] * 4; uv[o * 2 + 1] = k2 / (ROWS - 1) * 0.25; });
    if (i) for (let r = 0; r < ROWS - 1; r++) { const a = (i - 1) * ROWS + r, b = i * ROWS + r; tris.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  return { pos: out, uv, tris, from };
}

/** the whole of a closed garment's neck edge, in order round the neck, or null where there is none (or it is open down the front) */
export function neckRing(pos: ArrayLike<number>, edges: Edge[], id: Int32Array, neck: { x: number; y: number; z: number }): number[] | null {
  let s = -1;
  edges.forEach((e, j) => { if (e && id[j] === j && Math.abs(pos[j * 3] - neck.x) < 0.03 && Math.abs(pos[j * 3 + 1] - neck.y) < 0.14 && pos[j * 3 + 2] < neck.z && (s < 0 || pos[j * 3 + 1] > pos[s * 3 + 1])) s = j; });
  if (s < 0) return null;
  const out = [s]; let from = s, at = id[edges[s]![1]], turn = 0;
  for (let k = 0; k < 400 && at !== s; k++) { if (!edges[at]) return null; out.push(at); const [a, b] = edges[at]!, next = id[a] === from ? id[b] : id[a]; from = at; at = next; }
  if (at !== s || out.length < 12) return null;
  for (let i = 0; i < out.length; i++) { const a = out[i] * 3, b = out[(i + 1) % out.length] * 3, ax = pos[a] - neck.x, az = pos[a + 2] - neck.z, bx = pos[b] - neck.x, bz = pos[b + 2] - neck.z; turn += Math.atan2(ax * bz - az * bx, ax * bx + az * bz); }
  return Math.abs(turn) > 5 ? out : null;                                  // it must go once round
}
/** rows of a standing band: low outside, up it, over the top, down inside */
export const BAND_ROWS = 5;
/** a close standing band (a race suit's, a roll neck's) sewn round that edge: level where the cut is ragged, a finger's width high, turned in at the top */
export function sewBand(pos: ArrayLike<number>, loop: number[], neck: { x: number; z: number }, height = 0.024): Collar {
  const n = loop.length, m = n + 1, out = new Float32Array(m * BAND_ROWS * 3), uv = new Float32Array(m * BAND_ROWS * 2), from = new Int32Array(m * BAND_ROWS), tris: number[] = [];
  // the line it stands on: the edge with its teeth ironed out, never far from it
  let line = loop.map((j) => [pos[j * 3], pos[j * 3 + 1], pos[j * 3 + 2]]); for (let p = 0; p < 30; p++) line = line.map((q, i) => q.map((v, c) => v * 0.5 + (line[(i + 1) % n][c] + line[(i + n - 1) % n][c]) * 0.25));
  let run = 0;
  for (let i = 0; i < m; i++) {
    const k = i % n, q = line[k], before = line[(i + n - 1) % n], drop = Math.max(0, q[1] - pos[loop[k] * 3 + 1]); if (i) run += Math.hypot(q[0] - before[0], q[1] - before[1], q[2] - before[2]);
    let ox = q[0] - neck.x, oz = q[2] - neck.z; const l = Math.hypot(ox, oz) || 1; ox /= l; oz /= l;
    const real = [pos[loop[k] * 3], pos[loop[k] * 3 + 2]], clear = Math.max(0, (real[0] - q[0]) * ox + (real[1] - q[2]) * oz);      // where the edge stood prouder than the line, the band stays outside it
    ([[clear + 0.0025, -0.006 - drop], [clear + 0.003, height * 0.55], [clear + 0.0015, height], [clear - 0.0015, height - 0.001], [clear - 0.001, -0.002]] as const).forEach(([o, y], r) => {
      const v = i * BAND_ROWS + r; from[v] = loop[k]; out[v * 3] = q[0] + ox * o; out[v * 3 + 1] = q[1] + y; out[v * 3 + 2] = q[2] + oz * o; uv[v * 2] = run * 4; uv[v * 2 + 1] = r / (BAND_ROWS - 1) * 0.2;
    });
    if (i) for (let r = 0; r < BAND_ROWS - 1; r++) { const a = (i - 1) * BAND_ROWS + r, b = i * BAND_ROWS + r; tris.push(a, a + 1, b, a + 1, b + 1, b); }
  }
  return { pos: out, uv, tris, from };
}
