// Small picture tools on a one-byte-per-pixel ink mask (1 = ink), used to read drawings: grow, shrink, distance,
// connected areas and clean outlines. Everything here is deterministic and runs in a worker.
export interface Mask { w: number; h: number; on: Uint8Array }
export type P = [number, number];
export const mask = (w: number, h: number): Mask => ({ w, h, on: new Uint8Array(w * h) });

/** Straight-line distance, in pixels, from each pixel to the nearest one that is `to` (Felzenszwalb and Huttenlocher). */
export function distance(m: Mask, to: 0 | 1): Float32Array {
  const { w, h, on } = m, BIG = 1e12, f = new Float64Array(Math.max(w, h)), d = new Float64Array(Math.max(w, h)), v = new Int32Array(Math.max(w, h)), z = new Float64Array(Math.max(w, h) + 1), g = new Float64Array(w * h);
  const line = (n: number) => { let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity; for (let q = 1; q < n; q++) { let s = 0; for (;;) { const p = v[k]; s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p); if (s <= z[k]) k--; else break; } k++; v[k] = q; z[k] = s; z[k + 1] = Infinity; } k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) ** 2 + f[v[k]]; } };
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = on[y * w + x] === to ? 0 : BIG; line(h); for (let y = 0; y < h; y++) g[y * w + x] = d[y]; }
  const out = new Float32Array(w * h); for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = g[y * w + x]; line(w); for (let x = 0; x < w; x++) out[y * w + x] = Math.sqrt(d[x]); } return out;
}
export const grow = (m: Mask, r: number): Mask => { if (r <= 0) return m; const d = distance(m, 1); return { ...m, on: Uint8Array.from(d, x => (x <= r ? 1 : 0)) }; };
export const thin = (m: Mask, r: number): Mask => { if (r <= 0) return m; const d = distance(m, 0); return { ...m, on: Uint8Array.from(d, x => (x > r ? 1 : 0)) }; };
/** Drop everything narrower than about 2r. */
export const open = (m: Mask, r: number) => grow(thin(m, r), r);

/** Areas of one colour that touch side by side. Label 0 means "the other colour". */
export function areas(m: Mask, colour: 0 | 1): { label: Int32Array; size: number[]; box: Array<[number, number, number, number]>; edge: boolean[] } {
  const { w, h, on } = m, label = new Int32Array(w * h), size = [0], box: Array<[number, number, number, number]> = [[0, 0, 0, 0]], edge = [false], todo = new Int32Array(w * h);
  for (let s = 0; s < on.length; s++) {
    if (on[s] !== colour || label[s]) continue; const id = size.length, b: [number, number, number, number] = [w, h, 0, 0]; let n = 0, top = 0, rim = false; todo[top++] = s; label[s] = id;
    while (top) { const i = todo[--top], x = i % w, y = (i - x) / w; n++; if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; if (!x || !y || x === w - 1 || y === h - 1) rim = true;
      if (x && on[i - 1] === colour && !label[i - 1]) { label[i - 1] = id; todo[top++] = i - 1; } if (x < w - 1 && on[i + 1] === colour && !label[i + 1]) { label[i + 1] = id; todo[top++] = i + 1; } if (y && on[i - w] === colour && !label[i - w]) { label[i - w] = id; todo[top++] = i - w; } if (y < h - 1 && on[i + w] === colour && !label[i + w]) { label[i + w] = id; todo[top++] = i + w; } }
    size.push(n); box.push(b); edge.push(rim);
  }
  return { label, size, box, edge };
}

/** Outlines of a mask along pixel edges. Outer loops run counter-clockwise with y up, holes the other way. */
export function outlines(m: Mask): P[][] {
  const { w, h, on } = m, at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && on[y * w + x] === 1, next = new Map<number, number[]>(), W = w + 1, add = (a: number, b: number) => { const l = next.get(a); if (l) l.push(b); else next.set(a, [b]); };
  // Walk with ink on the left (in a picture whose y runs down, seen with y up).
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (at(x, y)) { const a = y * W + x; if (!at(x, y - 1)) add(a + 1, a); if (!at(x - 1, y)) add(a, a + W); if (!at(x, y + 1)) add(a + W, a + W + 1); if (!at(x + 1, y)) add(a + W + 1, a + 1); }
  const out: P[][] = [];
  for (const [start] of next) while (next.get(start)?.length) {
    const loop: P[] = []; let a = start, from = 0; do { loop.push([a % W, Math.floor(a / W)]); const l = next.get(a)!; let k = 0;
      // Where two corners touch, turn so the loops stay apart.
      if (l.length > 1) { const turn = (b: number) => { const d1 = [a % W - from % W, Math.floor(a / W) - Math.floor(from / W)], d2 = [b % W - a % W, Math.floor(b / W) - Math.floor(a / W)]; return d1[0] * d2[1] - d1[1] * d2[0]; }; k = turn(l[0]) < turn(l[1]) ? 0 : 1; }
      const b = l.splice(k, 1)[0]; from = a; a = b; } while (a !== start);
    out.push(loop);
  }
  return out;
}
/** Keep only the corners that matter: no point of the outline ends up further than `tol` from the result. */
export function tidy(loop: P[], tol: number): P[] {
  if (loop.length < 5) return loop; const far = (a: P, b: P, p: P) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
  let j = 0, most = 0; loop.forEach((p, i) => { const d = Math.hypot(p[0] - loop[0][0], p[1] - loop[0][1]); if (d > most) { most = d; j = i; } });
  const cut = (pts: P[]): P[] => { const keep = new Uint8Array(pts.length), todo: Array<[number, number]> = [[0, pts.length - 1]]; keep[0] = keep[pts.length - 1] = 1; while (todo.length) { const [a, b] = todo.pop()!; let k = -1, d = tol; for (let i = a + 1; i < b; i++) { const e = far(pts[a], pts[b], pts[i]); if (e > d) { d = e; k = i; } } if (k > 0) { keep[k] = 1; todo.push([a, k], [k, b]); } } return pts.filter((_, i) => keep[i]); };
  let r = [...cut(loop.slice(0, j + 1)).slice(0, -1), ...cut([...loop.slice(j), loop[0]]).slice(0, -1)];
  // The two points the outline was split at may lie on a straight run.
  r = r.filter((p, i) => far(r[(i - 1 + r.length) % r.length], r[(i + 1) % r.length], p) > tol * 0.75); return r.length > 2 ? r : loop;
}
/** A circle, if the outline is one: centre and radius. */
export function roundOf(loop: P[]): { c: P; r: number } | null {
  if (loop.length < 12) return null; const xs = loop.map(p => p[0]), ys = loop.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), c: P = [(x0 + x1) / 2, (y0 + y1) / 2], r = (x1 - x0 + y1 - y0) / 4;
  if (r < 3 || Math.abs((x1 - x0) - (y1 - y0)) > Math.max(2, r * 0.08)) return null; const tol = Math.max(1.3, r * 0.05); return loop.every(p => Math.abs(Math.hypot(p[0] - c[0], p[1] - c[1]) - r) <= tol) ? { c, r } : null;
}
