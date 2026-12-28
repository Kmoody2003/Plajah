// playkit/avatar/foreheadEven.ts
// A face photographed with hair keeps the hair's shadow at the corners of its forehead; under a different hairline that is a smudge. Broad darkness above
// the brows is lifted to the forehead's own colour. Only the broad part: pores, freckles and the skin's grain are finer than what is measured, and stay.

/** `px`: the head picture, RGBA, in place. `rect`: the part of the UV square it covers (u grows down the face there; the brows begin at u 0.823). */
export function evenForehead(px: Uint8ClampedArray, w: number, h: number, rect: readonly [number, number, number, number]): void {
  const [u0, v0, u1, v1] = rect, X = (u: number): number => (u - u0) / (u1 - u0) * w, Y = (v: number): number => (v - v0) / (v1 - v0) * h, end = Math.min(w, Math.ceil(X(0.816))), full = X(0.803); if (end < 8) return;
  const mid: [number, number, number][] = [];
  for (let y = Math.max(0, Math.floor(Y(0.47))); y < Math.min(h, Y(0.53)); y += 2) for (let x = Math.max(0, Math.floor(X(0.785))); x < Math.min(w, X(0.805)); x += 2) { const o = (y * w + x) * 4; if (px[o + 3] > 200) mid.push([px[o], px[o + 1], px[o + 2]]); }
  if (mid.length < 24) return;
  const want = [0, 1, 2].map((c) => mid.map((m) => m[c]).sort((a, b) => a - b)[mid.length >> 1]);
  // the broad colour, on a coarse grid, by how much of the picture is there
  const S = Math.max(2, Math.round(w / 64)), gw = Math.ceil(end / S) + 1, gh = Math.ceil(h / S), sum = new Float32Array(gw * gh * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < end; x++) { const o = (y * w + x) * 4, a = px[o + 3], k = ((y / S | 0) * gw + (x / S | 0)) * 4; for (let c = 0; c < 3; c++) sum[k + c] += px[o + c] * a; sum[k + 3] += a; }
  let grid = sum; for (let pass = 0; pass < 2; pass++) { const to = new Float32Array(grid.length); for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const q = Math.min(gh - 1, Math.max(0, y + j)) * gw + Math.min(gw - 1, Math.max(0, x + i)); for (let c = 0; c < 4; c++) to[(y * gw + x) * 4 + c] += grid[q * 4 + c]; } grid = to; }
  const at = (x: number, y: number, c: number): number => { const fx = Math.min(gw - 1.001, Math.max(0, x / S - 0.5)), fy = Math.min(gh - 1.001, Math.max(0, y / S - 0.5)), i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, k = (j * gw + i) * 4 + c, r = gw * 4; return (grid[k] * (1 - a) + grid[k + 4] * a) * (1 - b) + (grid[k + r] * (1 - a) + grid[k + r + 4] * a) * b; };
  for (let y = 0; y < h; y++) for (let x = 0; x < end; x++) {
    const o = (y * w + x) * 4; if (!px[o + 3]) continue; const n = at(x, y, 3); if (n < 1) continue;
    const t = Math.min(1, Math.max(0, (end - x) / Math.max(1, end - full))), keep = t * t * (3 - 2 * t);
    for (let c = 0; c < 3; c++) { const gain = Math.min(2.2, Math.max(1, want[c] * 0.96 / Math.max(8, at(x, y, c) / n))); px[o + c] *= 1 + (gain - 1) * keep; }
  }
}
