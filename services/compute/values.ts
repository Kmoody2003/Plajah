// Compute's values: real matrices (stored by column), text, functions, and records with named fields.
import { ComputeError } from './parse';
export class Mat {
  /** true for the answers of comparisons, which can pick elements out */ logic = false;
  constructor(readonly r: number, readonly c: number, readonly d: Float64Array = new Float64Array(r * c)) {}
  get n() { return this.d.length; }
  static of(x: number) { const m = new Mat(1, 1); m.d[0] = x; return m; }
  static col(a: ArrayLike<number>) { return new Mat(a.length, 1, Float64Array.from(a)); }
  static row(a: ArrayLike<number>) { return new Mat(1, a.length, Float64Array.from(a)); }
  static bool(b: boolean) { const m = Mat.of(b ? 1 : 0); m.logic = true; return m; }
  at(i: number, j: number) { return this.d[j * this.r + i]; }
  t() { const m = new Mat(this.c, this.r); for (let i = 0; i < this.r; i++) for (let j = 0; j < this.c; j++) m.d[i * this.c + j] = this.d[j * this.r + i]; m.logic = this.logic; return m; }
  map(f: (x: number) => number) { return new Mat(this.r, this.c, this.d.map(f)); }
}
export class Fn { constructor(readonly text: string, readonly call: (args: Value[], nout: number) => Value[]) {} }
export class Rec { constructor(readonly f: Map<string, Value> = new Map()) {} static from(o: Record<string, Value | number | string | ArrayLike<number>>) { return new Rec(new Map(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? Mat.of(v) : typeof v === 'string' || v instanceof Mat || v instanceof Fn || v instanceof Rec ? v : Mat.col(v as ArrayLike<number>)]))); } }
export type Value = Mat | string | Fn | Rec;

export const MAX = 4_000_000;
export function make(r: number, c: number) { if (r * c > MAX) throw new ComputeError(`That table would hold ${(r * c).toLocaleString('en-US')} numbers. The limit is ${MAX.toLocaleString('en-US')}.`); return new Mat(r, c); }
export const size = (m: Mat) => `${m.r}×${m.c}`;
export function mat(v: Value | undefined, what = 'This'): Mat {
  if (v instanceof Mat) return v; if (typeof v === 'string') return Mat.row([...v].map(c => c.codePointAt(0)!));
  throw new ComputeError(v === undefined ? `${what} needs another number.` : v instanceof Fn ? `${what} needs numbers, not a function.` : `${what} needs numbers. Pick one of its parts, like name.part.`);
}
export function num(v: Value | undefined, what = 'This'): number { const m = mat(v, what); if (m.n !== 1) throw new ComputeError(`${what} needs one number, not a ${size(m)} table.`); return m.d[0]; }
export function str(v: Value | undefined, what = 'This'): string { if (typeof v === 'string') return v; throw new ComputeError(`${what} needs text in quotes.`); }
export function fn(v: Value | undefined, what = 'This'): Fn { if (v instanceof Fn) return v; throw new ComputeError(`${what} needs a function, like @(x) x.^2.`); }
export function truth(v: Value): boolean { if (typeof v === 'string') return v.length > 0; const m = mat(v, 'A condition'); return m.n > 0 && m.d.every(x => x !== 0); }

/** Element by element, stretching single numbers, rows and columns to match. */
export function zip(a: Mat, b: Mat, f: (x: number, y: number) => number, sign = ''): Mat {
  if (a.r === b.r && a.c === b.c) { const o = new Mat(a.r, a.c); for (let i = 0; i < o.n; i++) o.d[i] = f(a.d[i], b.d[i]); return o; }
  if (b.n === 1) { const y = b.d[0], o = new Mat(a.r, a.c); for (let i = 0; i < o.n; i++) o.d[i] = f(a.d[i], y); return o; }
  if (a.n === 1) { const x = a.d[0], o = new Mat(b.r, b.c); for (let i = 0; i < o.n; i++) o.d[i] = f(x, b.d[i]); return o; }
  if ((a.r !== b.r && a.r !== 1 && b.r !== 1) || (a.c !== b.c && a.c !== 1 && b.c !== 1)) throw new ComputeError(`The sizes don’t match: ${size(a)} and ${size(b)}${sign ? ` around “${sign}”` : ''}.`);
  const o = make(Math.max(a.r, b.r), Math.max(a.c, b.c)); for (let j = 0; j < o.c; j++) for (let i = 0; i < o.r; i++) o.d[j * o.r + i] = f(a.at(a.r === 1 ? 0 : i, a.c === 1 ? 0 : j), b.at(b.r === 1 ? 0 : i, b.c === 1 ? 0 : j)); return o;
}
export function times(a: Mat, b: Mat): Mat {
  if (a.n === 1 || b.n === 1) return zip(a, b, (x, y) => x * y);
  if (a.c !== b.r) throw new ComputeError(`Can’t multiply ${size(a)} by ${size(b)}: the inner sizes must match.${a.r === b.r && a.c === b.c ? ' For element by element, use .*' : ''}`);
  const o = make(a.r, b.c); for (let j = 0; j < b.c; j++) for (let k = 0; k < a.c; k++) { const y = b.d[j * b.r + k]; if (y) for (let i = 0; i < a.r; i++) o.d[j * a.r + i] += a.d[k * a.r + i] * y; } return o;
}

const short = (x: number): string => { if (!Number.isFinite(x)) return Number.isNaN(x) ? 'NaN' : x > 0 ? 'Inf' : '-Inf'; if (Number.isInteger(x) && Math.abs(x) < 1e10) return String(x); const a = Math.abs(x); return a !== 0 && (a < 1e-3 || a >= 1e6) ? x.toExponential(4) : String(Number(x.toPrecision(6))); };
export function show(v: Value): string {
  if (typeof v === 'string') return v; if (v instanceof Fn) return v.text;
  if (v instanceof Rec) return [...v.f].map(([k, x]) => `${k}: ${x instanceof Mat && x.n > 8 ? `${size(x)} numbers` : x instanceof Rec ? 'a record' : show(x).trim().replace(/\n/g, '; ')}`).join('\n');
  if (!v.n) return '(empty)'; if (v.n === 1) return v.logic ? (v.d[0] ? 'true' : 'false') : short(v.d[0]);
  const R = Math.min(v.r, 14), C = Math.min(v.c, 10), cells = Array.from({ length: R }, (_, i) => Array.from({ length: C }, (_, j) => short(v.at(i, j)))), w = Math.max(...cells.flat().map(s => s.length));
  return cells.map(r => r.map(s => s.padStart(w)).join('  ') + (C < v.c ? '  …' : '')).join('\n') + (R < v.r || C < v.c ? `\n(${size(v)})` : '');
}
