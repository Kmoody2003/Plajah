// A Cholesky factor that skips the zeros. Mixed models with many groups lead to large tables that are nearly all zero.
export interface Shape { n: number; /** columns of the upper triangle, as places in the value list */ from: Int32Array; row: Int32Array; /** L, by column */ lp: Int32Array; li: Int32Array; /** each row of L: which columns, in the order they are needed */ rp: Int32Array; rj: Int32Array; /** rough number of multiplications for one factor */ work: number }

/** Works out where L has values, or null when there would be too many. `from` and `row` hold the upper triangle by column, diagonal included. */
export function shape(n: number, from: Int32Array, row: Int32Array): Shape | null {
  const up = new Int32Array(n).fill(-1), old = new Int32Array(n).fill(-1), mark = new Int32Array(n).fill(-1), count = new Int32Array(n).fill(1);
  for (let k = 0; k < n; k++) for (let p = from[k]; p < from[k + 1]; p++) { let i = row[p]; while (i !== -1 && i < k) { const next = old[i]; old[i] = k; if (next === -1) up[i] = k; i = next; } }
  const rp = new Int32Array(n + 1), rows: number[] = [], path = new Int32Array(n), stack = new Int32Array(n);
  for (let k = 0; k < n; k++) { mark[k] = k; let top = n; for (let p = from[k]; p < from[k + 1]; p++) { let i = row[p], len = 0; if (i >= k) continue; while (mark[i] !== k) { path[len++] = i; mark[i] = k; i = up[i]; } while (len) stack[--top] = path[--len]; } for (let t = top; t < n; t++) { rows.push(stack[t]); count[stack[t]]++; } rp[k + 1] = rows.length; if (rows.length > 1.5e7) return null; }
  const lp = new Int32Array(n + 1); let work = 0; for (let k = 0; k < n; k++) { lp[k + 1] = lp[k] + count[k]; work += count[k] * count[k]; }
  const li = new Int32Array(lp[n]), at = lp.slice(0, n), rj = Int32Array.from(rows); for (let k = 0; k < n; k++) { for (let t = rp[k]; t < rp[k + 1]; t++) li[at[rj[t]]++] = k; li[at[k]++] = k; }
  return { n, from, row, lp, li, rp, rj, work };
}
/** Fills L for these values. Returns the log of the determinant, or NaN when the table is not positive definite. */
export function factor(s: Shape, ax: Float64Array, lx: Float64Array, x: Float64Array, at: Int32Array): number {
  const { n, from, row, lp, li, rp, rj } = s; let logs = 0; at.set(lp.subarray(0, n));
  for (let k = 0; k < n; k++) {
    x[k] = 0; for (let p = from[k]; p < from[k + 1]; p++) x[row[p]] = ax[p]; let d = x[k]; x[k] = 0;
    for (let t = rp[k], end = rp[k + 1]; t < end; t++) { const i = rj[t], v = x[i] / lx[lp[i]]; x[i] = 0; const stop = at[i]; for (let p = lp[i] + 1; p < stop; p++) x[li[p]] -= lx[p] * v; d -= v * v; lx[at[i]++] = v; }
    if (!(d > 0)) return NaN; lx[at[k]++] = Math.sqrt(d); logs += Math.log(d);
  }
  return logs;
}
/** L x = b, in place. */
export function down(s: Shape, lx: Float64Array, b: Float64Array): void { const { n, lp, li } = s; for (let k = 0; k < n; k++) { const v = b[k] /= lx[lp[k]]; if (v) for (let p = lp[k] + 1, e = lp[k + 1]; p < e; p++) b[li[p]] -= lx[p] * v; } }
/** L' x = b, in place. */
export function upward(s: Shape, lx: Float64Array, b: Float64Array): void { const { n, lp, li } = s; for (let k = n - 1; k >= 0; k--) { let v = b[k]; for (let p = lp[k] + 1, e = lp[k + 1]; p < e; p++) v -= lx[p] * b[li[p]]; b[k] = v / lx[lp[k]]; } }
