// Runs Compute cells: each cell sees the names the cells before it made. No access to the page, the network or the disk.
import { ComputeError, parse, type Expr, type Stmt } from './parse';
import { LIB, callSheet, functionNames, hasSheetFn, type Around, type Ctx, type Output, type Plot } from './lib';
import { solve } from './linear';
import { Fn, Mat, Rec, fn, make, mat, num, show, size, times, truth, zip, type Value } from './values';

export type { Around, Output, Plot, SimId, Line, Worked } from './lib';
export { functionNames } from './lib';
export const NO_AROUND: Around = { data: {}, sheets: {} };
type Scope = Map<string, Value>;
const CONST: Record<string, number> = { pi: Math.PI, inf: Infinity, eps: 2 ** -52, e: Math.E }, STEPS = 40_000_000;
class Leave { constructor(readonly how: 'break' | 'continue' | 'return') {} }
const cmp: Record<string, (x: number, y: number) => boolean> = { '<': (x, y) => x < y, '<=': (x, y) => x <= y, '>': (x, y) => x > y, '>=': (x, y) => x >= y, '==': (x, y) => x === y, '~=': (x, y) => x !== y, '&': (x, y) => !!x && !!y, '|': (x, y) => !!x || !!y };

export class Session {
  vars: Scope = new Map(); private funcs = new Map<string, Extract<Stmt, { k: 'func' }>>(); private steps = 0; private depth = 0; private ctx: Ctx;
  constructor(public around: Around = { ...NO_AROUND }, private limit = STEPS) {
    let s = 1; const seed = (n: number) => { s = (Math.floor(n) >>> 0) || 1; };
    // Mulberry32, always started the same way: running a notebook again gives the same numbers.
    this.ctx = { out: [], around, hold: false, worked: new Map(), seed, rng: () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }, tick: () => { if (++this.steps > this.limit) throw new ComputeError('This is taking too long, so it was stopped. Look for a loop that never ends.'); } };
  }
  run(src: string): Output[] {
    this.ctx.out = []; this.ctx.hold = false; this.steps = 0; this.depth = 0; let line = 1;
    try { for (const s of parse(src)) { line = s.line; if (s.k === 'func') this.funcs.set(s.name, s); } this.block(parse(src), this.vars, l => (line = l)); }
    catch (e: any) { if (!(e instanceof Leave)) this.ctx.out.push({ kind: 'error', line: e instanceof ComputeError && e.line ? e.line : line, text: e instanceof ComputeError ? e.message : e instanceof RangeError ? 'This needs more memory or depth than Compute has.' : `This could not be worked out. ${e?.message ?? ''}`.trim() }); }
    return this.ctx.out.map(trim);
  }
  private block(b: Stmt[], v: Scope, at: (line: number) => void) { for (const s of b) { this.ctx.tick(); at(s.line); this.stmt(s, v, at); } }
  private stmt(s: Stmt, v: Scope, at: (line: number) => void): void {
    switch (s.k) {
      case 'func': return;
      case 'break': case 'continue': case 'return': throw new Leave(s.k);
      case 'if': for (const [c, b] of s.arms) if (!c || truth(this.one(c, v))) return this.block(b, v, at); return;
      case 'while': while (truth(this.one(s.e, v))) if (this.pass(s.body, v, at)) return; return;
      case 'for': { const m = mat(this.one(s.e, v), 'A for loop'); for (let j = 0; j < m.c; j++) { v.set(s.name, new Mat(m.r, 1, m.d.slice(j * m.r, j * m.r + m.r))); if (this.pass(s.body, v, at)) return; } return; }
      case 'expr': {
        // “hold on”, “axis equal”, “format long”: words with no brackets.
        const r = this.many(s.e, v, 0); if (!r.length || s.quiet) { if (r.length && s.e.k !== 'id') v.set('ans', r[0]); return; }
        const name = s.e.k === 'id' ? s.e.name : 'ans'; if (name === 'ans') v.set('ans', r[0]); this.say(name, r[0]); return;
      }
      case 'set': {
        const r = s.to.length === 1 ? [this.one(s.e, v)] : this.many(s.e, v, s.to.length);
        if (r.length < s.to.length && s.to.slice(r.length).some(t => t.k !== 'skip')) throw new ComputeError(`This gives ${r.length} answer${r.length === 1 ? '' : 's'}, not ${s.to.length}.`, s.line);
        s.to.forEach((t, i) => { if (t.k === 'skip') return; const name = this.put(t, r[i], v); if (!s.quiet) this.say(name, v.get(name)!); }); return;
      }
    }
  }
  /** One turn of a loop. True means stop looping. */
  private pass(b: Stmt[], v: Scope, at: (line: number) => void) { this.ctx.tick(); try { this.block(b, v, at); } catch (e) { if (!(e instanceof Leave) || e.how === 'return') throw e; return e.how === 'break'; } return false; }
  private say(name: string, x: Value) { if (this.ctx.out.length > 200) throw new ComputeError('That is a lot of printing. Add ; at the end of a line to keep it quiet.'); const w = typeof x === 'string' ? this.ctx.worked.get(x) : undefined; this.ctx.out.push({ kind: 'value', name, text: show(x), ...(w ? { worked: w } : {}), ...(x instanceof Mat && x.n > 1 && x.r <= 200 && x.c <= 12 ? { table: Array.from({ length: x.r }, (_, i) => Array.from({ length: x.c }, (_, j) => x.at(i, j))) } : {}) }); }

  private one(e: Expr, v: Scope, end?: number): Value { const r = this.many(e, v, 1, end); if (!r.length) throw new ComputeError('This does not give a value.', e.line); return r[0]; }
  private many(e: Expr, v: Scope, nout: number, end?: number): Value[] {
    this.ctx.tick();
    try { return this.work(e, v, nout, end); } catch (x) { if (x instanceof ComputeError && !x.line) x.line = e.line; throw x; }
  }
  private work(e: Expr, v: Scope, nout: number, end?: number): Value[] {
    switch (e.k) {
      case 'num': return [Mat.of(e.n)];
      case 'str': return [e.s];
      case 'end': if (end === undefined) throw new ComputeError('“end” only works inside an index, like x(end).', e.line); return [Mat.of(end)];
      case 'all': case 'skip': throw new ComputeError('This is not expected here.', e.line);
      case 'id': { const x = v.get(e.name); return x !== undefined ? [x] : this.call(e.name, [], nout, {}, e.line); }
      case 'ref': { const n = e.name; return [new Fn(`@${n}`, (a, k) => { const x = v.get(n); return x instanceof Fn ? x.call(a, k) : this.call(n, a, k, {}, e.line); })]; }
      case 'fn': { const own: Scope = new Map(v); return [new Fn(`@(${e.params.join(', ')}) …`, (a, k) => { const s: Scope = new Map(own); e.params.forEach((p, i) => { if (a[i] !== undefined) s.set(p, a[i]); }); return this.deeper(() => this.many(e.body, s, k)); })]; }
      case 'un': { const a = mat(this.one(e.a, v, end)); if (e.op === '~') { const o = a.map(x => (x ? 0 : 1)); o.logic = true; return [o]; } return [e.op === '-' ? a.map(x => -x) : a]; }
      case 'tr': return [mat(this.one(e.a, v, end)).t()];
      case 'range': { const a = num(this.one(e.a, v, end), 'A range'), b = num(this.one(e.b, v, end), 'A range'), st = e.step ? num(this.one(e.step, v, end), 'A step') : 1, n = st === 0 ? 0 : Math.max(0, Math.floor((b - a) / st * (1 + 1e-15) + 1e-10) + 1); if (!Number.isFinite(n)) throw new ComputeError('A range needs finite ends.', e.line); const m = make(1, n); for (let i = 0; i < n; i++) m.d[i] = a + i * st; return [m]; }
      case 'mat': return [this.join(e.rows.map(r => r.map(x => this.one(x, v, end))))];
      case 'bin': return [this.op(e, v, end)];
      case 'dot': { const a = this.one(e.a, v, end); if (!(a instanceof Rec)) throw new ComputeError('Only records have named parts.', e.line); const x = a.f.get(e.field); if (x === undefined) throw new ComputeError(`There is no part called “${e.field}”. It has: ${[...a.f.keys()].join(', ')}.`, e.line); return [x]; }
      case 'call': {
        const f = e.f; const have = f.k === 'id' ? v.get(f.name) : this.one(f, v, end);
        if (have === undefined) { const n = (f as { name: string }).name; return this.call(n, e.args.map(x => this.one(x, v, end)), nout, Object.fromEntries(e.named.map(([k, x]) => [k, this.one(x, v, end)])), e.line); }
        if (have instanceof Fn) return have.call(e.args.map(x => this.one(x, v, end)), nout);
        if (have instanceof Rec) throw new ComputeError('A record can’t be indexed. Pick a part of it, like name.part.', e.line);
        return [this.pick(typeof have === 'string' ? mat(have) : have, this.index(e.args, v, typeof have === 'string' ? mat(have) : have), typeof have === 'string')];
      }
    }
  }
  private deeper<T>(f: () => T): T { if (++this.depth > 400) throw new ComputeError('These functions call each other too many times.'); try { return f(); } finally { this.depth--; } }
  private call(name: string, a: Value[], nout: number, named: Record<string, Value>, line: number): Value[] {
    const own = this.funcs.get(name);
    if (own) return this.deeper(() => { const s: Scope = new Map(); if (a.length > own.params.length) throw new ComputeError(`${name} takes ${own.params.length} input${own.params.length === 1 ? '' : 's'}.`, line); own.params.forEach((p, i) => { if (a[i] !== undefined) s.set(p, a[i]); }); try { this.block(own.body, s, () => {}); } catch (e) { if (!(e instanceof Leave) || e.how !== 'return') throw e; } return own.outs.slice(0, Math.max(1, nout)).map(o => { const x = s.get(o); if (x === undefined) throw new ComputeError(`${name} ended without setting “${o}”.`, line); return x; }); });
    const c = Object.hasOwn(CONST, name.toLowerCase()) ? CONST[name.toLowerCase()] : undefined; if (c !== undefined && !a.length) return [Mat.of(c)];
    const f = Object.hasOwn(LIB, name) ? LIB[name] : Object.hasOwn(LIB, name.toLowerCase()) && name === name.toUpperCase() ? LIB[name.toLowerCase()] : undefined;
    if (f) { if (a.length === 0 && name in NEEDS) throw new ComputeError(`${name} needs something to work on, like ${name}(x).`, line); const r = f(this.ctx, a, nout, named); return r === undefined ? [] : Array.isArray(r) ? r : [r as Value]; }
    if (hasSheetFn(name)) return [callSheet(this.ctx, name, a)];
    const near = [...this.vars.keys(), ...this.funcs.keys(), ...functionNames()].map(n => [n, distance(n.toLowerCase(), name.toLowerCase())] as const).filter(x => x[1] <= (name.length > 4 ? 2 : 1)).sort((x, y) => x[1] - y[1])[0];
    throw new ComputeError(`“${name}” has no value yet.${near ? ` Did you mean “${near[0]}”?` : ''}`, line);
  }
  private op(e: Extract<Expr, { k: 'bin' }>, v: Scope, end?: number): Value {
    if (e.op === '&&') return Mat.bool(truth(this.one(e.a, v, end)) && truth(this.one(e.b, v, end))); if (e.op === '||') return Mat.bool(truth(this.one(e.a, v, end)) || truth(this.one(e.b, v, end)));
    const l = this.one(e.a, v, end), r = this.one(e.b, v, end);
    // Two single numbers, the common case inside loops and equations: no tables, no helpers.
    if (l instanceof Mat && r instanceof Mat && l.d.length === 1 && r.d.length === 1) { const x = l.d[0], y = r.d[0]; switch (e.op) { case '+': return Mat.of(x + y); case '-': return Mat.of(x - y); case '*': case '.*': return Mat.of(x * y); case './': return Mat.of(x / y); case '/': return Mat.of(x / y); case '^': case '.^': return Mat.of(pow(x, y)); case '<': return Mat.bool(x < y); case '>': return Mat.bool(x > y); case '<=': return Mat.bool(x <= y); case '>=': return Mat.bool(x >= y); case '==': return Mat.bool(x === y); case '~=': return Mat.bool(x !== y); } } // One letter against a word asks about each letter, as in sum(word == 'A').
    if (typeof l === 'string' && typeof r === 'string' && (l.length === 1) === (r.length === 1)) { if (e.op === '+') return l + r; if (e.op === '==') return Mat.bool(l === r); if (e.op === '~=') return Mat.bool(l !== r); }
    if (e.op === '+' && (typeof l === 'string' || typeof r === 'string')) return show(l) + show(r);
    const a = mat(l), b = mat(r), z = (f: (x: number, y: number) => number) => zip(a, b, f, e.op);
    switch (e.op) {
      case '+': return z((x, y) => x + y); case '-': return z((x, y) => x - y); case '.*': return z((x, y) => x * y); case './': return z((x, y) => x / y); case '.\\': return z((x, y) => y / x); case '*': return times(a, b);
      case '/': return b.n === 1 ? z((x, y) => x / y) : solve(b.t(), a.t()).t(); case '\\': return solve(a, b);
      case '.^': return z(pow); case '^': { if (a.n === 1 && b.n === 1) return z(pow); const n = num(b, 'A matrix power'); if (a.r !== a.c || n % 1 || n < 0) throw new ComputeError(`For each number separately, use .^ instead of ^.`, e.line); let o = Mat.of(1), p = a, k = n; if (!n) return LIB.eye(this.ctx, [Mat.of(a.r)], 1, {}) as Mat; for (; k; k >>= 1) { if (k & 1) o = times(o, p); p = times(p, p); } return o; }
      default: { const f = cmp[e.op], o = z((x, y) => (f(x, y) ? 1 : 0)); o.logic = true; return o; }
    }
  }
  private join(rows: Value[][]): Value {
    // Lines of text under each other make one text of several lines, as a block diagram is written.
    if (rows.length > 1 && rows.every(r => r.length === 1 && typeof r[0] === 'string')) return rows.map(r => r[0]).join('\n');
    if (rows.length === 1 && rows[0].some(x => typeof x === 'string') ) return rows[0].map(x => (typeof x === 'string' ? x : show(x))).join('');
    const parts = rows.map(r => { const ms = r.map(x => mat(x, 'A table')).filter(m => m.n); if (!ms.length) return new Mat(0, 0); if (ms.some(m => m.r !== ms[0].r)) throw new ComputeError(`These don’t fit side by side: ${ms.map(size).join(' and ')}.`); const o = make(ms[0].r, ms.reduce((s, m) => s + m.c, 0)); let k = 0; for (const m of ms) { o.d.set(m.d, k); k += m.n; } return o; }).filter(m => m.n);
    if (!parts.length) return new Mat(0, 0); if (parts.length === 1) return parts[0]; if (parts.some(p => p.c !== parts[0].c)) throw new ComputeError(`The rows have different lengths: ${parts.map(p => p.c).join(', ')}.`);
    const o = make(parts.reduce((s, p) => s + p.r, 0), parts[0].c); let r0 = 0; for (const p of parts) { for (let j = 0; j < p.c; j++) for (let i = 0; i < p.r; i++) o.d[j * o.r + r0 + i] = p.at(i, j); r0 += p.r; } return o;
  }
  private index(args: Expr[], v: Scope, m: Mat): (number[] | null)[] {
    if (args.length > 2) throw new ComputeError('Tables here have rows and columns only: use up to two numbers.'); const lens = args.length === 1 ? [m.n] : [m.r, m.c];
    return args.map((a, i) => { if (a.k === 'all') return null; const x = mat(this.one(a, v, lens[i]), 'An index'); if (x.logic) return [...x.d.keys()].filter(k => x.d[k]).map(k => k); return [...x.d].map(k => { if (!(k >= 1) || k % 1) throw new ComputeError(`Counting starts at 1, so ${show(Mat.of(k))} is not a place in this table.`); return k - 1; }); });
  }
  private pick(m: Mat, ix: (number[] | null)[], text: boolean): Value {
    const bad = (k: number, n: number) => { throw new ComputeError(`Place ${k + 1} is past the end: there ${n === 1 ? 'is' : 'are'} ${n}.`); }; let o: Mat;
    if (!ix.length) return m;
    if (ix.length === 1) { const a = ix[0]; if (!a) return new Mat(m.n, 1, m.d.slice()); const col = m.c === 1 && m.r !== 1; o = col ? make(a.length, 1) : make(1, a.length); a.forEach((k, i) => { if (k >= m.n) bad(k, m.n); o.d[i] = m.d[k]; }); if (m.r > 1 && m.c > 1) o = new Mat(o.n, 1, o.d); }
    else { const R = ix[0] ?? Array.from({ length: m.r }, (_, i) => i), C = ix[1] ?? Array.from({ length: m.c }, (_, i) => i); o = make(R.length, C.length); C.forEach((j, q) => { if (j >= m.c) bad(j, m.c); R.forEach((i, p) => { if (i >= m.r) bad(i, m.r); o.d[q * o.r + p] = m.at(i, j); }); }); }
    o.logic = m.logic; return text ? String.fromCodePoint(...o.d) : o;
  }
  /** Assign to a name, a part of a table, or a part of a record. Returns the name that changed. */
  private put(t: Expr, x: Value, v: Scope): string {
    if (t.k === 'id') { v.set(t.name, x); return t.name; }
    if (t.k === 'dot') { const cur = this.peek(t.a, v); if (cur !== undefined && !(cur instanceof Rec)) throw new ComputeError('Only records have named parts.', t.line); const r = new Rec(new Map((cur as Rec | undefined)?.f)); r.f.set(t.field, x); return this.put(t.a, r, v); }
    if (t.k !== 'call') throw new ComputeError('The left side of “=” must be a name.', t.line);
    const cur = this.peek(t.f, v) ?? new Mat(0, 0); if (!(cur instanceof Mat)) throw new ComputeError('Only tables of numbers can be changed in place.', t.line); const ix = this.index(t.args, v, cur), y = mat(x); let r = cur.r, c = cur.c;
    const top = (a: number[] | null, n: number) => (a ? a.reduce((s, k) => Math.max(s, k + 1), 0) : n);
    if (ix.length === 1) { const need = top(ix[0], cur.n); if (need > cur.n) { if (cur.r > 1 && cur.c > 1) throw new ComputeError('Use a row and a column to add to a table.', t.line); if (cur.c === 1 && cur.r > 1) r = need; else { r = 1; c = need; } } } else { r = Math.max(r, top(ix[0], ix[0] ? r : Math.max(r, y.n === 1 ? 1 : y.r === 1 || y.c === 1 ? (r || y.n) : y.r))); c = Math.max(c, top(ix[1], ix[1] ? c : Math.max(c, y.n === 1 ? 1 : c || y.n))); }
    const o = make(r, c); if (r === cur.r && c === cur.c) o.d.set(cur.d); else for (let j = 0; j < cur.c; j++) for (let i = 0; i < cur.r; i++) o.d[j * r + i] = cur.at(i, j);
    if (ix.length === 1 && y.n === 0 && ix[0]) { const gone = new Set(ix[0]), left = [...cur.d].filter((_, i) => !gone.has(i)); return this.put(t.f, cur.c === 1 && cur.r > 1 ? Mat.col(left) : Mat.row(left), v); }
    const spots: number[] = []; if (ix.length === 1) spots.push(...(ix[0] ?? Array.from({ length: o.n }, (_, i) => i))); else for (const j of ix[1] ?? Array.from({ length: c }, (_, i) => i)) for (const i of ix[0] ?? Array.from({ length: r }, (_, k) => k)) spots.push(j * r + i);
    if (y.n !== 1 && y.n !== spots.length) throw new ComputeError(`There ${spots.length === 1 ? 'is 1 place' : `are ${spots.length} places`} to fill, but ${y.n} numbers.`, t.line); spots.forEach((k, i) => (o.d[k] = y.n === 1 ? y.d[0] : y.d[i])); return this.put(t.f, o, v);
  }
  private peek(t: Expr, v: Scope): Value | undefined { if (t.k === 'id') return v.get(t.name); if (t.k === 'dot') { const a = this.peek(t.a, v); return a instanceof Rec ? a.f.get(t.field) : undefined; } return this.one(t, v); }
}
const NEEDS: Record<string, 1> = Object.fromEntries('abs sqrt exp log sin cos tan sum mean median max min sort plot bar scatter histogram det inv eig disp fprintf integral fzero ode45 polyfit data sheet simulate simplify factor solve integrate limit taylor tonumber tofunction diagram'.split(' ').map(k => [k, 1 as const]));
const pow = (x: number, y: number) => { const r = x ** y; if (Number.isNaN(r) && !Number.isNaN(x) && !Number.isNaN(y)) throw new ComputeError('A negative number to that power is not a real number. Compute works with real numbers.'); return r; };
function distance(a: string, b: string): number { let p = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; } return p[b.length]; }
/** Keep what a document stores small: long lines are thinned for drawing, never for the maths. */
function trim(o: Output): Output {
  if (o.kind === 'plot') return { ...o, lines: o.lines.map(l => { const n = l.x.length, k = 800; if (n <= k) return l; const keep = new Set<number>([0, n - 1]); for (let b = 0; b < k / 2; b++) { const from = Math.floor(b * n / (k / 2)), to = Math.floor((b + 1) * n / (k / 2)); let lo = from, hi = from; for (let i = from; i < to; i++) { if (l.y[i] < l.y[lo]) lo = i; if (l.y[i] > l.y[hi]) hi = i; } keep.add(lo); keep.add(hi); } const ix = [...keep].sort((a, b) => a - b); return { ...l, x: ix.map(i => l.x[i]), y: ix.map(i => l.y[i]) }; }) };
  if (o.kind === 'text' && o.text.length > 20_000) return { ...o, text: `${o.text.slice(0, 20_000)}\n…` }; return o;
}
/** Names of live readings a cell asks for, so they can be fetched before it runs. */
const named = (src: string, f: string) => [...new Set([...src.replace(/%.*$/gm, "").matchAll(new RegExp(`\\b${f}\\(\\s*(["'])(.+?)\\1`, "g"))].map(m => m[2]))];
export const dataNames = (src: string) => named(src, "data");
export const sheetNames = (src: string) => named(src, "sheet");
