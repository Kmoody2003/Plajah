// Words and lines off a PDF page, in points from its top-left corner as the page is meant to be seen.
import type { Stroke, Word } from './types';

type M = [number, number, number, number, number, number];
const mul = (a: M, b: number[]): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
/** A run of text as separate words, each with its own box. */
export function wordsFrom(items: any[], view: number[]): Word[] {
  const out: Word[] = []; for (const it of items) { const s: string = it.str ?? ''; if (!s.trim() || !it.transform) continue; const m = mul(view as M, it.transform), k = Math.hypot(view[0], view[1]), h = Math.hypot(m[2], m[3]) * 0.72, long = Math.abs(it.width || 0) * k, turn = ((Math.round(Math.atan2(m[1], m[0]) * 180 / Math.PI) % 360) + 360) % 360, ux = Math.cos(turn * Math.PI / 180), uy = Math.sin(turn * Math.PI / 180), each = long / s.length; if (!(h > 0.5) || !(long > 0)) continue;
    for (const w of s.matchAll(/\S+/g)) { const a = w.index! * each, b = a + w[0].length * each, xs = [m[4] + ux * a, m[4] + ux * b, m[4] + ux * a + uy * h, m[4] + ux * b + uy * h], ys = [m[5] + uy * a, m[5] + uy * b, m[5] + uy * a - ux * h, m[5] + uy * b - ux * h], x = Math.min(...xs), y = Math.min(...ys); out.push({ t: w[0], x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, ...(turn ? { turn } : {}) }); } }
  return out;
}
/** Every straight line and curve the page strokes or fills, up to `most`. */
export function strokesFrom(list: { fnArray: number[]; argsArray: any[] }, OPS: Record<string, number>, view: number[], most = 80_000): Stroke[] {
  const out: Stroke[] = [], stack: Array<{ m: M; w: number }> = []; let m = view.slice() as M, w = 1; const put = (a: [number, number], b: [number, number], t: number) => { if (out.length < most && Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.05) out.push([a[0], a[1], b[0], b[1], t].map(v => Math.round(v * 100) / 100) as Stroke); };
  for (let i = 0; i < list.fnArray.length && out.length < most; i++) { const f = list.fnArray[i], a = list.argsArray[i];
    if (f === OPS.save) stack.push({ m, w }); else if (f === OPS.restore) { const s = stack.pop(); if (s) { m = s.m; w = s.w; } } else if (f === OPS.transform) m = mul(m, a); else if (f === OPS.setLineWidth) w = a[0]; else if (f === OPS.paintFormXObjectBegin) { stack.push({ m, w }); if (a?.[0]) m = mul(m, a[0]); } else if (f === OPS.paintFormXObjectEnd) { const s = stack.pop(); if (s) { m = s.m; w = s.w; } }
    else if (f === OPS.constructPath) { if (a[0] === OPS.endPath) continue; const d: ArrayLike<number> | undefined = a[1]?.[0]; if (!d || typeof d.length !== 'number') continue; const at = (x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]], t = w * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])); let p: [number, number] = [0, 0], s = p;
      for (let j = 0; j < d.length;) { const c = d[j++]; if (c === 0) { p = s = at(d[j], d[j + 1]); j += 2; } else if (c === 1) { const q = at(d[j], d[j + 1]); j += 2; put(p, q, t); p = q; } else if (c === 2) { const b = at(d[j], d[j + 1]), e = at(d[j + 2], d[j + 3]), q = at(d[j + 4], d[j + 5]), n = Math.min(12, Math.max(2, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 6))); j += 6; let z = p; for (let k = 1; k <= n; k++) { const u = k / n, v = 1 - u, g: [number, number] = [0, 1].map(o => v * v * v * p[o] + 3 * v * v * u * b[o] + 3 * v * u * u * e[o] + u * u * u * q[o]) as [number, number]; put(z, g, t); z = g; } p = q; } else if (c === 3) { put(p, s, t); p = s; } else break; } } }
  return out;
}
