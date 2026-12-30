// Finds the same picture, or the same piece of a picture, used twice. It looks at pictures side by side on this device and
// never sends them anywhere. A match is a question to ask, not proof of anything: a loading control may be reused on purpose.
export interface Pic { name: string; w: number; h: number; /** brightness, 0 to 255 */ g: Uint8Array | Float32Array }
export interface Box { x: number; y: number; w: number; h: number }
export interface Match { a: number; b: number; /** the whole picture, or a part of it */ whole: boolean; /** how B was turned to match A */ turn: number; at: Box; to: Box; points: number }
export const TURNS = ['the same way round', 'turned 90°', 'turned 180°', 'turned 270°', 'mirrored', 'mirrored and turned 90°', 'mirrored and turned 180°', 'mirrored and turned 270°'];

const R = 14, N = 8; // half the patch, and samples across it
/** Where a sample offset lands after each of the eight turns. */
const spin = (t: number, x: number, y: number): [number, number] => { if (t > 3) x = -x; for (let i = t % 4; i > 0; i--) [x, y] = [-y, x]; return [x, y]; };
interface Points { x: Int16Array; y: Int16Array; n: number; /** eight turns, two 32-bit halves each */ sig: Uint32Array }

function smooth(p: Pic): Float32Array { // a small box blur, so noise and saving as JPEG matter less
  const { w, h } = p, a = new Float32Array(w * h), b = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let d = -1; d <= 1; d++) s += p.g[y * w + Math.min(w - 1, Math.max(0, x + d))]; a[y * w + x] = s / 3; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let d = -1; d <= 1; d++) s += a[Math.min(h - 1, Math.max(0, y + d)) * w + x]; b[y * w + x] = s / 3; }
  return b;
}
/** Up to `max` corners, spread over the picture, each described by the pattern around it. */
function points(p: Pic, max = 1600): Points {
  const { w, h } = p, g = smooth(p), score = new Float32Array(w * h), k = 2;
  for (let y = k + 1; y < h - k - 1; y++) for (let x = k + 1; x < w - k - 1; x++) {
    let xx = 0, yy = 0, xy = 0; for (let v = -k; v <= k; v++) for (let u = -k; u <= k; u++) { const i = (y + v) * w + x + u, dx = g[i + 1] - g[i - 1], dy = g[i + w] - g[i - w]; xx += dx * dx; yy += dy * dy; xy += dx * dy; }
    score[y * w + x] = (xx * yy - xy * xy) / (xx + yy + 1e-3); }
  const found: [number, number, number][] = [], edge = R + 2;
  for (let y = edge; y < h - edge; y++) for (let x = edge; x < w - edge; x++) { const s = score[y * w + x]; if (s < 60) continue; let top = true; for (let v = -3; v <= 3 && top; v++) for (let u = -3; u <= 3; u++) { const o = score[(y + v) * w + x + u]; if (o > s || (o === s && (v < 0 || (v === 0 && u < 0)))) { top = false; break; } } if (top) found.push([s, x, y]); }
  const cell = Math.max(24, Math.sqrt((w * h) / max) * 2), per = new Map<number, number>(), keep: [number, number, number][] = []; found.sort((a, b) => b[0] - a[0]);
  for (const f of found) { const c = Math.floor(f[2] / cell) * 4096 + Math.floor(f[1] / cell), n = per.get(c) ?? 0; if (n >= 6) continue; per.set(c, n + 1); keep.push(f); if (keep.length >= max) break; }
  const n = keep.length, X = new Int16Array(n), Y = new Int16Array(n), sig = new Uint32Array(n * 16), step = (2 * R) / (N - 1), v = new Float32Array(N * N);
  keep.forEach(([, x, y], i) => { X[i] = x; Y[i] = y; for (let t = 0; t < 8; t++) {
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { const [dx, dy] = spin(t, -R + c * step, -R + r * step), fx = x + dx, fy = y + dy, ix = Math.floor(fx), iy = Math.floor(fy), ax = fx - ix, ay = fy - iy, o = iy * w + ix; v[r * N + c] = g[o] * (1 - ax) * (1 - ay) + g[o + 1] * ax * (1 - ay) + g[o + w] * (1 - ax) * ay + g[o + w + 1] * ax * ay; }
    let lo = 0, hi = 0; for (let j = 0; j < 64; j++) { const r = j >> 3, c = j & 7, bit = v[j] > v[c < 7 ? j + 1 : r * 8 + ((r + 3) & 7)] ? 1 : 0; if (j < 32) lo |= bit << j; else hi |= bit << (j - 32); } sig[i * 16 + t * 2] = lo; sig[i * 16 + t * 2 + 1] = hi; } });
  return { x: X, y: Y, n, sig };
}
const ones = (v: number) => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };

/** Points in A that look like points in B, grouped by how far apart they sit. A real copy moves every point by the same amount. */
function pair(A: Points, B: Points, a: Pic, b: Pic, same: boolean): Omit<Match, 'a' | 'b'>[] {
  const out: Omit<Match, 'a' | 'b'>[] = [], near = 7;
  for (let t = 0; t < 8; t++) {
    const votes = new Map<number, number[]>();
    for (let i = 0; i < A.n; i++) { const l = A.sig[i * 16], m = A.sig[i * 16 + 1]; for (let j = 0; j < B.n; j++) {
      const d = ones(l ^ B.sig[j * 16 + t * 2]); if (d > near || d + ones(m ^ B.sig[j * 16 + t * 2 + 1]) > near) continue;
      if (same && (i === j || (Math.abs(A.x[i] - B.x[j]) < 2 * R && Math.abs(A.y[i] - B.y[j]) < 2 * R))) continue;
      // Turning A's point into B's frame leaves only a shift.
      const [sx, sy] = spin(t, A.x[i], A.y[i]), dx = Math.round((B.x[j] - sx) / 5) + 2000, dy = Math.round((B.y[j] - sy) / 5) + 2000; for (let u = -1; u <= 0; u++) for (let v = -1; v <= 0; v++) { const key = (dx + u) * 10000 + dy + v, q = votes.get(key); if (q) q.push(i, j); else votes.set(key, [i, j]); } } }
    for (let round = 0; round < 4; round++) {
      let best: number[] | undefined; for (const q of votes.values()) if (!best || q.length > best.length) best = q; if (!best) break;
      const ia = new Set<number>(), ib = new Set<number>(); for (let q = 0; q < best.length; q += 2) { ia.add(best[q]); ib.add(best[q + 1]); } const n = Math.min(ia.size, ib.size); if (n < 9) break;
      const box = (P: Points, s: Set<number>): Box => { const xs = [...s].map(i => P.x[i]), ys = [...s].map(i => P.y[i]), x = Math.min(...xs) - R, y = Math.min(...ys) - R; return { x, y, w: Math.max(...xs) + R - x, h: Math.max(...ys) + R - y }; }, at = box(A, ia), to = box(B, ib);
      const spread = at.w > 3.4 * R && at.h > 3.4 * R, inside = [...Array(A.n).keys()].filter(i => A.x[i] >= at.x && A.x[i] <= at.x + at.w && A.y[i] >= at.y && A.y[i] <= at.y + at.h).length;
      if (spread && n / Math.max(1, inside) > 0.3) { const share = (o: Box, p: Pic) => (o.w * o.h) / (p.w * p.h); if (!out.some(o => overlap(o.at, at) > 0.5 && overlap(o.to, to) > 0.5)) out.push({ whole: share(at, a) > 0.7 && share(to, b) > 0.7, turn: t, at, to, points: n }); }
      for (const [key, q] of votes) { const left: number[] = []; for (let z = 0; z < q.length; z += 2) if (!ia.has(q[z]) && !ib.has(q[z + 1])) left.push(q[z], q[z + 1]); if (left.length < 18) votes.delete(key); else votes.set(key, left); }
    }
  }
  return out;
}
const overlap = (p: Box, q: Box) => { const w = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x), h = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y); return w <= 0 || h <= 0 ? 0 : (w * h) / Math.min(p.w * p.h, q.w * q.h); };

/** Compares every picture with every other, and with itself. Most convincing first. */
export function findRepeats(pics: Pic[], tick: (done: number, of: number) => void = () => {}): { matches: Match[]; /** too plain to compare, such as a simple line chart */ plain: number[] } {
  const P = pics.map(p => points(p)), matches: Match[] = [], total = (pics.length * (pics.length + 1)) / 2; let n = 0;
  for (let a = 0; a < pics.length; a++) for (let b = a; b < pics.length; b++) {
    for (const m of pair(P[a], P[b], pics[a], pics[b], a === b)) if (a !== b || !matches.some(x => x.a === a && x.b === a && overlap(x.at, m.to) > 0.5 && overlap(x.to, m.at) > 0.5)) matches.push({ a, b, ...m });
    tick(++n, total);
  }
  return { matches: matches.sort((x, y) => Number(y.whole) - Number(x.whole) || y.points - x.points), plain: P.flatMap((p, i) => (p.n < 9 ? [i] : [])) };
}
