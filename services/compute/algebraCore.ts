// Exact algebra, the ground floor: fractions of any size, expressions that tidy themselves, reading maths as people write it,
// printing it, and polynomials in several unknowns. Nothing here rounds. The operations people ask for are in algebra.ts.
import { ComputeError } from './parse';
export class AlgebraError extends ComputeError {}
export const no = (m: string): never => { throw new AlgebraError(m); };
/** Every heavy loop calls this, so nothing runs for ever. */
let until = Infinity, beats = 0; export const LONG = 'This takes too long to work out exactly.';
export function withLimit<T>(ms: number, f: () => T): T { const was = until; until = Math.min(was, Date.now() + ms); try { return f(); } finally { until = was; } }
const beat = () => { if ((++beats & 63) === 0 && Date.now() > until) no(LONG); };
/** Lets a deadline through where other failures only mean “try the next way”. */
/** The same, but gives up on its own after a while. */
export const soon = <T,>(ms: number, f: () => T): T | null => { const was = until; try { return withLimit(ms, f); } catch (e) { if ((e instanceof AlgebraError && Date.now() < was) || e instanceof RangeError) return null; throw e; } };
export const attempt = <T,>(f: () => T): T | null => { try { return f(); } catch (e) { if (e instanceof AlgebraError && e.message !== LONG) return null; if (e instanceof RangeError) return null; throw e; } };

// Fractions
export interface Q { n: bigint; d: bigint }
const babs = (x: bigint) => (x < 0n ? -x : x); export const bgcd = (a: bigint, b: bigint): bigint => { a = babs(a); b = babs(b); while (b) [a, b] = [b, a % b]; return a; };
export const q = (n: bigint | number, d: bigint | number = 1n): Q => { let N = BigInt(n), D = BigInt(d); if (!D) no('This divides by zero.'); if (D < 0n) { N = -N; D = -D; } const g = bgcd(N, D) || 1n; if (N.toString().length > 6000) no('These numbers grow too large to keep exactly.'); return { n: N / g, d: D / g }; };
export const Q0 = q(0), Q1 = q(1);
export const qa = (a: Q, b: Q) => q(a.n * b.d + b.n * a.d, a.d * b.d), qm = (a: Q, b: Q) => q(a.n * b.n, a.d * b.d), qn = (a: Q): Q => ({ n: -a.n, d: a.d }), qd = (a: Q, b: Q) => q(a.n * b.d, a.d * b.n), qc = (a: Q, b: Q) => { const s = a.n * b.d - b.n * a.d; return s < 0n ? -1 : s > 0n ? 1 : 0; };
export const qp = (a: Q, k: number): Q => { if (k < 0) return qp(qd(Q1, a), -k); if (k * Math.max(a.n.toString().length, a.d.toString().length) > 6000 && babs(a.n) + a.d > 2n) no('These numbers grow too large to keep exactly.'); return { n: a.n ** BigInt(k), d: a.d ** BigInt(k) }; };
export const qnum = (a: Q): number => { const x = Number(a.n), y = Number(a.d); if (Number.isFinite(x) && Number.isFinite(y)) return x / y; const s = BigInt(Math.max(a.n.toString(2).length, a.d.toString(2).length) - 1000); return Number(a.n >> s) / Number(a.d >> s); };
const whole = (a: Q) => a.d === 1n;
/** A number as typed: 0.1 is one tenth exactly. */
export const qread = (s: string): Q => { const m = /^(-?)(\d*)\.?(\d*)(?:[eE]([+-]?\d+))?$/.exec(s); if (!m || !(m[2] || m[3])) return no(`“${s}” is not a number.`); const e = Number(m[4] ?? 0) - m[3].length; if (Math.abs(e) > 2000) no('That number is too large.'); const n = BigInt(m[2] + m[3]) * (m[1] ? -1n : 1n); return e >= 0 ? q(n * 10n ** BigInt(e)) : q(n, 10n ** BigInt(-e)); };

// Expressions. Built with add, mul, pow and fun they are always tidy; parse also gives them exactly as typed.
export type E = { k: string } & ({ t: 'n'; q: Q } | { t: 'v'; v: string } | { t: '+' | '*'; a: E[] } | { t: '^'; b: E; x: E } | { t: 'f'; f: string; a: E });
export const N = (n: bigint | number | Q, d: bigint | number = 1): E => { const x = typeof n === 'object' ? n : q(n, d); return { t: 'n', q: x, k: `${x.n}/${x.d}` }; };
export const V = (v: string): E => ({ t: 'v', v, k: v }), rawSum = (a: E[]): E => (a.length === 1 ? a[0] : { t: '+', a, k: `(+ ${a.map(x => x.k).join(' ')})` }), rawMul = (a: E[]): E => (a.length === 1 ? a[0] : { t: '*', a, k: `(* ${a.map(x => x.k).join(' ')})` }), rawPow = (b: E, x: E): E => ({ t: '^', b, x, k: `(^ ${b.k} ${x.k})` }), rawFun = (f: string, a: E): E => ({ t: 'f', f, a, k: `(${f} ${a.k})` });
export const ZERO = N(0), ONE = N(1), TWO = N(2), NEG = N(-1), HALF = N(1, 2), PI = V('pi'), EUL = V('e');
/** A stand-in for “a tiny amount above zero”, used by limits. */
export const TINY = '§';
export const isN = (e: E): e is E & { t: 'n' } => e.t === 'n', is0 = (e: E) => e.t === 'n' && !e.q.n, is1 = (e: E) => e.t === 'n' && e.q.n === 1n && e.q.d === 1n, isInt = (e: E) => e.t === 'n' && whole(e.q);
const byKey = (a: E, b: E) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0);
export const coef = (e: E): [Q, E] => (e.t === 'n' ? [e.q, ONE] : e.t === '*' && e.a[0].t === 'n' ? [e.a[0].q, rawMul(e.a.slice(1))] : [Q1, e]);
export const neg = (e: E): E => mul(NEG, e), sub = (a: E, b: E) => add(a, neg(b)), div = (a: E, b: E) => (is0(b) ? no('This divides by zero.') : mul(a, pow(b, NEG))), sqrt = (e: E) => pow(e, HALF), exp = (e: E) => pow(EUL, e), ln = (e: E) => fun('ln', e);
export function add(...xs: E[]): E {
  beat(); const m = new Map<string, [Q, E]>(), put = (e: E) => { if (e.t === '+') return e.a.forEach(put); const [c, r] = coef(e), h = m.get(r.k); m.set(r.k, h ? [qa(h[0], c), r] : [c, r]); }; xs.forEach(put);
  const o: E[] = []; for (const [c, r] of m.values()) if (c.n) o.push(is1(r) ? N(c) : c.n === 1n && c.d === 1n ? r : r.t === '*' ? rawMul([N(c), ...r.a]) : rawMul([N(c), r])); return o.length ? rawSum(o.sort(byKey)) : ZERO;
}
export function mul(...xs: E[]): E {
  beat(); let c = Q1; const m = new Map<string, [E, E[]]>(), roots = new Map<bigint, Q>(), o: E[] = [];
  const put = (e: E): void => {
    if (e.t === 'n') { c = qm(c, e.q); return; } if (e.t === '*') return e.a.forEach(put);
    if (e.t === '^' && e.b.t === 'n' && e.x.t === 'n' && e.b.q.n > 0n) { for (const [p, k] of primes(e.b.q.n)) roots.set(p, qa(roots.get(p) ?? Q0, qm(q(k), e.x.q))); for (const [p, k] of primes(e.b.q.d)) roots.set(p, qa(roots.get(p) ?? Q0, qm(q(-k), e.x.q))); return; }
    const [b, x] = e.t === '^' ? [e.b, e.x] : [e, ONE], h = m.get(b.k); if (h) h[1].push(x); else m.set(b.k, [b, [x]]);
  }; xs.forEach(put); if (!c.n) return ZERO;
  let again = false; for (const [b, x] of m.values()) { if (x.length === 1) { o.push(is1(x[0]) ? b : rawPow(b, x[0])); continue; } const r = pow(b, add(...x)); if (r.t === 'n' || r.t === '*' || (r.t === '^' && r.b.k !== b.k)) again = true; o.push(r); }
  if (roots.size) { const g = new Map<string, [Q, bigint]>(); for (const [p, k] of roots) { const w = k.n >= 0n ? k.n / k.d : -((-k.n + k.d - 1n) / k.d), f = qa(k, q(-w)); c = qm(c, qp(q(p), Number(w))); if (f.n) { const key = `${f.n}/${f.d}`, h = g.get(key); g.set(key, [f, (h?.[1] ?? 1n) * p]); } } for (const [f, n] of g.values()) o.push(rawPow(N(n), N(f))); }
  if (again) return mul(N(c), ...o); if (!o.length) return N(c); if (o.length === 1 && o[0].t === '+') return c.n === 1n && c.d === 1n ? o[0] : add(...o[0].a.map(t => mul(N(c), t))); o.sort(byKey); if (!(c.n === 1n && c.d === 1n)) o.unshift(N(c)); return rawMul(o);
}
const PR = new Map<bigint, [bigint, number][]>();
/** Prime factors. What is left after trying small ones is kept as one piece, which is still exact. */
export function primes(n: bigint): [bigint, number][] {
  const had = PR.get(n); if (had) return had; const o: [bigint, number][] = []; let m = n; const go = (p: bigint) => { let k = 0; while (m % p === 0n) { m /= p; k++; } if (k) o.push([p, k]); };
  go(2n); go(3n); for (let p = 5n; p * p <= m && p < 60000n; p += 6n) { go(p); go(p + 2n); } if (m > 1n) { let done = false; for (const k of [2, 3, 5]) { const r = iroot(m, k); if (r !== null) { o.push([r, k]); done = true; break; } } if (!done) o.push([m, 1]); } if (PR.size > 4000) PR.clear(); PR.set(n, o); return o;
}
export function iroot(n: bigint, k: number): bigint | null { if (n < 0n) { const r = k % 2 ? iroot(-n, k) : null; return r === null ? null : -r; } if (n < 2n) return n; const K = BigInt(k); let x = 1n << BigInt(Math.ceil(n.toString(2).length / k) + 1); for (;;) { const y = ((K - 1n) * x + n / x ** (K - 1n)) / K; if (y >= x) break; x = y; } return x ** K === n ? x : null; }
export const isPos = (e: E): boolean => { switch (e.t) { case 'n': return e.q.n > 0n; case 'v': return e.v === 'pi' || e.v === 'e' || e.v === TINY; case '*': return e.a.every(isPos); case '^': return isPos(e.b); case 'f': if (e.f === 'cosh') return true; break; case '+': if (e.a.every(isPos)) return true; } if (vars(e).length) return false; const [v, r] = evalE(e); return v > 10 * r; };
export const isNon = (e: E): boolean => isPos(e) || (e.t === 'f' && e.f === 'abs') || (e.t === '^' && e.x.t === 'n' && (e.x.q.n % 2n === 0n || e.x.q.d % 2n === 0n)) || ((e.t === '*' || e.t === '+') && e.a.every(isNon)) || (e.t === 'n' && !e.q.n);
export function pow(b: E, x: E): E {
  beat(); if (is0(x)) return is0(b) ? no('Zero to the power zero has no agreed value.') : ONE; if (is1(x)) return b; if (is1(b)) return ONE;
  if (b.t === 'n') {
    const B = b.q; if (!B.n) return x.t === 'n' ? (x.q.n > 0n ? ZERO : no('This divides by zero.')) : rawPow(b, x);
    if (x.t === 'n') {
      if (whole(x.q)) { if (babs(x.q.n) > 20000n) no('That power is too large to write out.'); return N(qp(B, Number(x.q.n))); }
      if (B.n < 0n) { if (x.q.d % 2n === 0n) no('This needs the square root of a negative number, which is not a real number.'); const r = pow(N(qn(B)), x); return x.q.n % 2n ? neg(r) : r; }
      return mul(rawPow(b, x));
    }
    if (B.n > 0n) { if (B.n === 1n) return pow(N(B.d), neg(x)); const f = primes(B.n); if (whole(B)) { const g = f.reduce((s, [, k]) => bgcd(s, BigInt(k)), 0n); if (g > 1n) return pow(N(f.reduce((s, [p, k]) => s * p ** (BigInt(k) / g), 1n)), mul(N(g), x)); } }
  }
  if (b.k === 'e') { const out: E[] = [], rest: E[] = []; for (const t of x.t === '+' ? x.a : [x]) { const f = t.t === '*' ? t.a : [t], l = f.filter(y => y.t === 'f' && y.f === 'ln'); if (l.length === 1) { const a = (l[0] as E & { a: E }).a as E, r = mul(...f.filter(y => y !== l[0])); if (r.t === 'n' || isPos(a)) { out.push(pow(a, r)); continue; } } rest.push(t); } if (out.length) return mul(...out, pow(b, add(...rest))); }
  if (b.t === '^') { if (isInt(x) || isPos(b.b)) return pow(b.b, mul(b.x, x)); if (b.x.t === 'n' && x.t === 'n') { const y = qm(b.x.q, x.q); if (b.x.q.n % 2n === 0n) return y.n % 2n === 0n ? pow(b.b, N(y)) : pow(fun('abs', b.b), N(y)); return pow(b.b, N(y)); } }
  if (b.t === 'f' && b.f === 'abs' && x.t === 'n' && x.q.n % 2n === 0n) return pow(b.a, x);
  if (b.t === '*' && x.t === 'n') {
    if (x.q.d % 2n) return mul(...b.a.map(y => pow(y, x))); const out: E[] = [], keep: E[] = []; for (const y of b.a) { if (y.t === 'n' && y.q.n < 0n) { if (y.q.n !== -1n || y.q.d !== 1n) out.push(pow(N(qn(y.q)), x)); keep.push(NEG); } else if (isNon(y)) out.push(pow(y, x)); else keep.push(y); }
    if (out.length) return mul(...out, pow(mul(...keep), x)); return rawPow(b, x);
  }
  if (b.t === '*' && b.a[0].t === 'n' && isPos(b.a[0])) return mul(pow(b.a[0], x), pow(rawMul(b.a.slice(1)), x));
  if (b.t === '+' && x.t === 'n' && !whole(x.q)) { const c = b.a.reduce<Q>((s, t) => { const y = coef(t)[0]; return { n: bgcd(s.n, y.n), d: s.d * y.d / bgcd(s.d, y.d) }; }, { n: 0n, d: 1n }), k = Number(x.q.d); let s = Q1; for (const [p, m] of primes(c.n)) s = qm(s, q(p ** BigInt(Math.floor(m / k)))); for (const [p, m] of primes(c.d)) s = qm(s, q(1n, p ** BigInt(Math.ceil(m / k)))); if (s.n !== 1n || s.d !== 1n) return mul(pow(N(s), N(x.q.n)), rawPow(add(...b.a.map(t => mul(N(qp(s, -k)), t))), x)); }
  return rawPow(b, x);
}
/** The number r when e is r times pi. */
const turns = (e: E): Q | null => { if (is0(e)) return Q0; const [c, r] = coef(e); return r.k === 'pi' ? c : null; };
const r2 = () => sqrt(TWO), r3 = () => sqrt(N(3)), r6 = () => sqrt(N(6));
const SIN: Record<string, () => E> = { '0/1': () => ZERO, '1/6': () => HALF, '1/4': () => mul(HALF, r2()), '1/3': () => mul(HALF, r3()), '1/2': () => ONE, '1/12': () => mul(N(1, 4), sub(r6(), r2())), '5/12': () => mul(N(1, 4), add(r6(), r2())) };
const ASIN: [string, Q][] = Object.entries(SIN).map(([k, f]) => { const [a, b] = k.split('/'); return [f().k, q(BigInt(a), BigInt(b))]; });
function sinTurn(r: Q): E { let t = q(((r.n % (2n * r.d)) + 2n * r.d) % (2n * r.d), r.d), s = 1; if (qc(t, Q1) >= 0) { t = qa(t, q(-1)); s = -1; } if (qc(t, q(1, 2)) > 0) t = qa(Q1, qn(t)); const f = SIN[`${t.n}/${t.d}`], e = f ? f() : rawFun('sin', mul(N(t), PI)); return s < 0 ? neg(e) : e; }
const lead = (e: E): Q => (e.t === '+' ? coef(ranked(e.a)[0])[0] : coef(e)[0]);
export function fun(f: string, a: E): E {
  beat(); const odd = () => lead(a).n < 0n, r = turns(a);
  switch (f) {
    case 'exp': return exp(a);
    case 'ln': { if (is1(a)) return ZERO; if (a.k === 'e') return ONE; if (a.t === 'n') { if (a.q.n <= 0n) no(a.q.n ? 'The log of a negative number is not a real number.' : 'The log of zero has no value.'); if (a.q.d !== 1n) return sub(ln(N(a.q.n)), ln(N(a.q.d))); const g = primes(a.q.n).reduce((s, [, k]) => bgcd(s, BigInt(k)), 0n); if (g > 1n) return mul(N(g), rawFun('ln', N(primes(a.q.n).reduce((s, [p, k]) => s * p ** (BigInt(k) / g), 1n)))); }
      if (a.t === '^' && isPos(a.b)) return mul(a.x, ln(a.b)); if (a.t === '*') { const p = a.a.filter(isPos); if (p.length === a.a.length || p.some(y => y.t === '^' && y.b.k === 'e')) { const take = p.length === a.a.length ? p : p.filter(y => y.t === '^' && y.b.k === 'e'), rest = a.a.filter(y => !take.includes(y)); return add(...take.map(ln), ...(rest.length ? [ln(mul(...rest))] : [])); } } break; }
    case 'abs': { if (a.t === 'n') return a.q.n < 0n ? N(qn(a.q)) : a; if (isNon(a)) return a; if (!vars(a).length) { const [v, w] = evalE(a); if (v < -10 * w) return neg(a); if (v > 10 * w) return a; } if (a.t === '*') return mul(...a.a.map(y => fun('abs', y))); if (a.t === '^' && a.x.t === 'n') return pow(fun('abs', a.b), a.x); if (odd()) return rawFun('abs', neg(a)); break; }
    case 'sin': case 'cos': {
      if (r) return sinTurn(f === 'cos' ? qa(r, q(1, 2)) : r); if (odd()) { const y = fun(f, neg(a)); return f === 'sin' ? neg(y) : y; }
      if (a.t === '+') { const t = a.a.find(y => { const z = turns(y); return z && (z.d === 1n || z.d === 2n); }); if (t) { const k = turns(t)!, u = add(...a.a.filter(y => y !== t)), m = Number((((k.n * (2n / k.d)) % 4n) + 4n) % 4n); return f === 'sin' ? [() => fun('sin', u), () => fun('cos', u), () => neg(fun('sin', u)), () => neg(fun('cos', u))][m]() : [() => fun('cos', u), () => neg(fun('sin', u)), () => neg(fun('cos', u)), () => fun('sin', u)][m](); } }
      if (a.t === 'f') { if (a.f === (f === 'sin' ? 'asin' : 'acos')) return a.a; if (a.f === (f === 'sin' ? 'acos' : 'asin')) return sqrt(sub(ONE, pow(a.a, TWO))); if (a.f === 'atan') return mul(f === 'sin' ? a.a : ONE, pow(add(ONE, pow(a.a, TWO)), N(-1, 2))); } break;
    }
    case 'tan': { if (r) { let t = q(((r.n % r.d) + r.d) % r.d, r.d), m = false; if (qc(t, q(1, 2)) > 0) { t = qa(Q1, qn(t)); m = true; } if (t.d === 2n) no('The tangent has no value there.'); const k = `${t.n}/${t.d}`, v = k === '1/12' ? sub(TWO, r3()) : k === '5/12' ? add(TWO, r3()) : SIN[k] ? div(sinTurn(t), sinTurn(qa(t, q(1, 2)))) : rawFun('tan', mul(N(t), PI)); return m ? neg(v) : v; } if (odd()) return neg(fun('tan', neg(a))); if (a.t === 'f' && a.f === 'atan') return a.a; break; }
    case 'asin': case 'acos': { const m = lead(a).n < 0n, p = m ? neg(a) : a, h = ASIN.find(([k]) => k === p.k); if (h) { const s = mul(N(m ? qn(h[1]) : h[1]), PI); return f === 'asin' ? s : sub(mul(HALF, PI), s); } if (!vars(a).length && Math.abs(evalE(a)[0]) > 1 + 1e-12) no('Sine and cosine never go past 1, so this has no real value.'); if (m && f === 'asin') return neg(fun('asin', p)); break; }
    case 'atan': { if (is0(a)) return ZERO; if (odd()) return neg(fun('atan', neg(a))); if (is1(a)) return mul(N(1, 4), PI); if (a.k === r3().k) return mul(N(1, 3), PI); if (a.k === mul(N(1, 3), r3()).k) return mul(N(1, 6), PI); break; }
    case 'sinh': case 'tanh': if (is0(a)) return ZERO; if (odd()) return neg(fun(f, neg(a))); break;
    case 'cosh': if (is0(a)) return ONE; if (odd()) return fun(f, neg(a)); break;
  }
  return rawFun(f, a);
}
/** The tidy form of something exactly as typed. */
export const canon = (e: E): E => { switch (e.t) { case 'n': case 'v': return e; case '+': return add(...e.a.map(canon)); case '*': return mul(...e.a.map(canon)); case '^': return pow(canon(e.b), canon(e.x)); case 'f': return fun(e.f, canon(e.a)); } };
export const map = (e: E, f: (x: E) => E): E => { switch (e.t) { case 'n': case 'v': return e; case '+': return add(...e.a.map(f)); case '*': return mul(...e.a.map(f)); case '^': return pow(f(e.b), f(e.x)); case 'f': return fun(e.f, f(e.a)); } };
export const put = (e: E, key: string, by: E): E => (e.k === key ? by : e.t === 'n' || e.t === 'v' ? e : map(e, x => put(x, key, by)));
export const kids = (e: E): E[] => (e.t === '+' || e.t === '*' ? e.a : e.t === '^' ? [e.b, e.x] : e.t === 'f' ? [e.a] : []);
export const has = (e: E, key: string): boolean => e.k === key || kids(e).some(x => has(x, key)), some = (e: E, f: (x: E) => boolean): boolean => f(e) || kids(e).some(x => some(x, f)), count = (e: E): number => 1 + kids(e).reduce((s, x) => s + count(x), 0);
export const vars = (e: E, into = new Set<string>()): string[] => { if (e.t === 'v') { if (e.v !== 'pi' && e.v !== 'e' && e.v !== TINY) into.add(e.v); } else for (const x of kids(e)) vars(x, into); return [...into].sort(); };

/** A decimal value and how far off it may be, so that checks know what a difference means. Not a number where it has no real value. */
export function evalE(e: E, at: Record<string, number> = {}): [number, number] {
  const U = 2.3e-16; switch (e.t) {
    case 'n': { const v = qnum(e.q); return [v, Math.abs(v) * U]; } case 'v': { const v = e.v === 'pi' ? Math.PI : e.v === 'e' ? Math.E : at[e.v] ?? NaN; return [v, Math.abs(v) * (e.v in at ? 0 : U)]; }
    case '+': { let s = 0, r = 0; for (const x of e.a) { const [v, w] = evalE(x, at); s += v; r += w + Math.abs(v) * U; } return [s, r]; }
    case '*': { let s = 1, r = 0; for (const x of e.a) { const [v, w] = evalE(x, at); r = Math.abs(s) * w + Math.abs(v) * r + w * r; s *= v; r += Math.abs(s) * U; } return [s, r]; }
    case '^': { const [b, rb] = evalE(e.b, at), [x, rx] = evalE(e.x, at); if (e.x.t === 'n') { const p = e.x.q; if (p.n < 0n && Math.abs(b) <= 10 * rb + 1e-300) return [NaN, NaN]; if (Math.abs(b) <= 10 * rb) { if (p.n > 0n) return [Math.abs(b) ** x * (b < 0 && whole(p) && p.n % 2n ? -1 : 1), (11 * rb) ** x]; } if (b < 0 && !whole(p)) { if (p.d % 2n === 0n) return [NaN, NaN]; const v = Math.abs(b) ** x * (p.n % 2n ? -1 : 1); return [v, Math.abs(v) * (Math.abs(x) * rb / Math.abs(b) + 4 * U)]; } const v = b ** x; return [v, Math.abs(v) * (Math.abs(x) * (b ? rb / Math.abs(b) : 0) + 4 * U)]; }
      if (b <= 0) return b === 0 && x > 0 ? [0, 0] : [NaN, NaN]; const v = b ** x; return [v, Math.abs(v) * (Math.abs(x) * rb / b + Math.abs(Math.log(b)) * rx + (1 + Math.abs(x * Math.log(b))) * 4 * U)]; }
    case 'f': { const [a, r] = evalE(e.a, at), o = (v: number, slope: number): [number, number] => [v, Math.abs(slope) * r + Math.abs(v) * 4 * U]; switch (e.f) {
      case 'sin': return o(Math.sin(a), 1); case 'cos': return o(Math.cos(a), 1); case 'tan': { const c = Math.cos(a); return Math.abs(c) <= 10 * r + 1e-15 ? [NaN, NaN] : o(Math.tan(a), 1 / (c * c)); } case 'ln': return a <= 10 * r ? [NaN, NaN] : o(Math.log(a), 1 / a); case 'abs': return o(Math.abs(a), 1);
      case 'asin': case 'acos': { const c = Math.abs(a) > 1 && Math.abs(a) - 1 <= 10 * r + 1e-15 ? Math.sign(a) : a; return o(e.f === 'asin' ? Math.asin(c) : Math.acos(c), 1 / Math.sqrt(Math.max(1 - c * c, 1e-16))); } case 'atan': return o(Math.atan(a), 1); case 'sinh': return o(Math.sinh(a), Math.cosh(a)); case 'cosh': return o(Math.cosh(a), Math.sinh(a)); case 'tanh': return o(Math.tanh(a), 1); } return [NaN, NaN]; }
  }
}
export const near = (e: E): number => evalE(e)[0];
export const SPOTS = [0.7316, 1.2893, 2.6142, -0.6371, -1.8427, 3.9107, 0.2718, -3.1234, 7.3019, 0.0513, 5.4771, -7.219, 0.9417, 1.9553, 13.137, 0.4129];
export const spot = (vs: string[], i: number) => Object.fromEntries(vs.map((v, j) => [v, SPOTS[(i + j * 5 + (j * j) % 3) % SPOTS.length] * (i >= SPOTS.length ? 0.37 : 1)]));
export const agree = (a: [number, number], b: [number, number], rel = 1e-9) => Math.abs(a[0] - b[0]) <= 1e3 * (a[1] + b[1]) + rel * Math.max(Math.abs(a[0]), Math.abs(b[0]));
/** Do two forms have the same value wherever both have one? Tried at many places; false when there was nowhere to try. */
export function same(a: E, b: E, strict = false): boolean {
  const vs = [...new Set([...vars(a), ...vars(b)])]; if (!vs.length) { const x = evalE(a), y = evalE(b); return Number.isFinite(x[0]) && Number.isFinite(y[0]) && agree(x, y); }
  let good = 0; for (let i = 0; i < 2 * SPOTS.length; i++) { const at = spot(vs, i), x = evalE(a, at), y = evalE(b, at); if (!Number.isFinite(x[0])) continue; if (!Number.isFinite(y[0])) { if (strict) return false; continue; } if (x[1] > 1e-4 * Math.abs(x[0]) + 1e-9 || y[1] > 1e-4 * Math.abs(y[0]) + 1e-9) continue; if (!agree(x, y)) return false; good++; } return good >= 3;
}

// Printing. Text can be typed straight back in.
const deg = (e: E): number => { switch (e.t) { case 'v': return e.v === 'pi' || e.v === 'e' ? 0 : 1; case '*': return e.a.reduce((s, x) => s + deg(x), 0); case '^': return e.x.t === 'n' ? deg(e.b) * qnum(e.x.q) : 0; case '+': return Math.max(...e.a.map(deg)); } return 0; };
const words = (e: E) => vars(e).join(''), size = (e: E): number => (e.t === 'f' ? 1 : e.t === '*' ? e.a.reduce((t, x) => t + size(x), 0) : e.t === '^' ? (e.x.t === 'n' ? size(e.b) * qnum(e.x.q) : 1) : 0), ranked = (a: E[]) => a.map(x => ({ x, d: deg(x), w: words(x), z: size(x) })).sort((p, r) => r.d - p.d || (p.w ? 0 : 1) - (r.w ? 0 : 1) || (p.w < r.w ? -1 : p.w > r.w ? 1 : 0) || r.z - p.z || -byKey(coef(p.x)[1], coef(r.x)[1])).map(p => p.x), order = (a: E[]) => { const o = ranked(a); return o.length === 2 && coef(o[0])[0].n < 0n && coef(o[1])[0].n > 0n ? [o[1], o[0]] : o; };
const rank = (e: E) => (e.t === 'n' ? 0 : e.t === '^' && e.b.t === 'n' && e.x.t === 'n' ? 1 : !vars(e).length && e.t !== 'f' && e.t !== '+' ? 2 : e.t === 'v' || (e.t === '^' && e.b.t === 'v' && e.x.t === 'n') ? 3 : e.t === '+' || (e.t === '^' && e.b.t === '+') ? 4 : e.t === 'f' ? 5 : 6);
/** Top and bottom of a product, as it is written on paper. */
export function overUnder(e: E, typed = false): [E[], E[]] {
  const up: E[] = [], dn: E[] = [], go = (x: E, flip: boolean): void => { if (x.t === '*') return x.a.forEach(y => go(y, flip)); if (x.t === '^' && lowNeg(x.x)) return go(x.x.t === 'n' && x.x.q.n === -1n && x.x.q.d === 1n ? x.b : rawPow(x.b, negate(x.x)), !flip); if (x.t === 'n' && !typed) { const { n, d } = x.q; if (n !== 1n) (flip ? dn : up).push(N(n)); if (d !== 1n) (flip ? up : dn).push(N(d)); return; } (flip ? dn : up).push(x); };
  go(e, false); if (typed && up.length > 1 && is1(up[0]) && dn.length) up.shift(); if (!typed) { up.sort((a, b) => rank(a) - rank(b) || byKey(a.t === '^' ? a.b : a, b.t === '^' ? b.b : b)); dn.sort((a, b) => rank(a) - rank(b) || byKey(a.t === '^' ? a.b : a, b.t === '^' ? b.b : b)); } return [up, dn];
}
const lowNeg = (x: E): boolean => (x.t === 'n' ? x.q.n < 0n : x.t === '*' && x.a[0].t === 'n' && x.a[0].q.n < 0n), negate = (x: E): E => (x.t === 'n' ? N(qn(x.q)) : x.t === '*' && x.a[0].t === 'n' ? (x.a[0].q.n === -1n && x.a[0].q.d === 1n ? rawMul(x.a.slice(1)) : rawMul([N(qn(x.a[0].q)), ...x.a.slice(1)])) : x);
type How = { typed?: boolean; up?: boolean };
const terms = (e: E & { a: E[] }, h: How) => (h.typed ? e.a : h.up ? order(e.a).reverse() : order(e.a));
const minus = (x: E): [boolean, E] => (lowNeg(x) ? [true, negate(x)] : [false, x]);
export function text(e: E, h: How = {}): string {
  const T = (x: E) => text(x, h), par = (x: E) => `(${T(x)})`; switch (e.t) {
    case 'n': return e.q.d === 1n ? String(e.q.n) : `${e.q.n}/${e.q.d}`; case 'v': return e.v;
    case '+': return terms(e, h).map((x, i) => { const [m, y] = minus(x); return (i ? (m ? ' - ' : ' + ') : m ? '-' : '') + (y.t === '+' ? par(y) : T(y)); }).join('');
    case '*': { const [m, y] = minus(e); if (m) return `-${y.t === '+' ? par(y) : T(y)}`; const [u, d] = overUnder(e, h.typed), row = (a: E[]) => a.reduce((s, x) => { const w = x.t === '+' || (x.t === 'n' && (x.q.n < 0n || x.q.d !== 1n)) ? par(x) : T(x); if (!s) return w; return s + (/^\(/.test(w) && !/[a-z]$/i.test(s) ? '' : /^[a-z]/i.test(w) && /(^|[^a-z_\d^])\d+$/i.test(s) ? '' : '*') + w; }, '');
      const top = row(u) || '1'; if (!d.length) return top; const simple = d.length === 1 && d[0].t !== '+' && !(d[0].t === 'n' && d[0].q.d !== 1n); return `${top}/${simple ? T(d[0]) : (d.length === 1 ? par(d[0]) : `(${row(d)})`)}`; }
    case '^': { const x = e.x; if (x.t === 'n' && x.q.n === 1n && x.q.d === 2n) return `sqrt(${T(e.b)})`; if (x.t === 'n' && x.q.n === 1n && x.q.d === 3n) return `cbrt(${T(e.b)})`; if (!h.typed && x.t === 'n' && x.q.n < 0n) return `1/${((y: E) => (y.t === '^' || y.t === 'v' || y.t === 'f' || (y.t === 'n' && y.q.d === 1n) ? T(y) : par(y)))(is1(negate(x)) ? e.b : rawPow(e.b, negate(x)))}`; const b = e.b.t === 'v' || (e.b.t === 'n' && e.b.q.n >= 0n && e.b.q.d === 1n) || (e.b.t === 'f') ? T(e.b) : par(e.b); return `${b}^${x.t === 'v' || (x.t === 'n' && x.q.d === 1n && x.q.n >= 0n) ? T(x) : par(x)}`; }
    case 'f': return `${e.f}(${T(e.a)})`;
  }
}
const GREEK = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega Gamma Delta Theta Lambda Xi Sigma Phi Psi Omega'.split(' ');
export const nameTex = (v: string): string => { const m = /^([A-Za-z]+?)_?(\d+|_[a-zA-Z0-9]+)?$/.exec(v), [a, s] = m ? [m[1], m[2]?.replace(/^_/, '')] : [v, '']; const b = GREEK.includes(a) ? `\\${a} ` : a.length > 1 ? `\\text{${a}}` : a; return s ? `${b}_{${s}}` : b; };
export function tex(e: E, h: How = {}): string {
  const T = (x: E) => tex(x, h), par = (x: E) => `\\left(${T(x)}\\right)`; switch (e.t) {
    case 'n': return e.q.d === 1n ? String(e.q.n) : `${e.q.n < 0n ? '-' : ''}\\frac{${babs(e.q.n)}}{${e.q.d}}`; case 'v': return nameTex(e.v);
    case '+': return terms(e, h).map((x, i) => { const [m, y] = minus(x); return (i ? (m ? ' - ' : ' + ') : m ? '-' : '') + (y.t === '+' ? par(y) : T(y)); }).join('');
    case '*': { const [m, y] = minus(e); if (m) return `-${y.t === '+' ? par(y) : T(y)}`; const [u, d] = overUnder(e, h.typed), row = (a: E[]) => (a.length === 1 ? T(a[0]) : a.reduce((s, x) => { const w = x.t === '+' || (x.t === 'n' && x.q.n < 0n) ? par(x) : T(x); return s ? s + (/^(\d|\\frac)/.test(w) ? ' \\cdot ' : ' ') + w : w; }, '')); return d.length ? `\\frac{${row(u) || '1'}}{${row(d)}}` : row(u); }
    case '^': { const x = e.x; if (x.t === 'n' && x.q.n === 1n && x.q.d !== 1n) return `\\sqrt${x.q.d === 2n ? '' : `[${x.q.d}]`}{${T(e.b)}}`; if (!h.typed && lowNeg(x)) return `\\frac{1}{${T(is1(negate(x)) ? e.b : rawPow(e.b, negate(x)))}}`; if (e.b.t === 'f' && e.b.f !== 'abs' && x.t === 'n' && x.q.d === 1n && x.q.n > 0n) return `${NAME(e.b.f)}^{${T(x)}}\\left(${T(e.b.a)}\\right)`; const b = e.b.t === 'v' || (e.b.t === 'n' && e.b.q.n >= 0n && e.b.q.d === 1n) || (e.b.t === 'f' && e.b.f === 'abs') ? T(e.b) : par(e.b); return `${b}^{${T(x)}}`; }
    case 'f': return e.f === 'abs' ? `\\left|${T(e.a)}\\right|` : `${NAME(e.f)}\\left(${T(e.a)}\\right)`;
  }
}
const NAME = (f: string) => (f === 'asin' ? '\\arcsin' : f === 'acos' ? '\\arccos' : f === 'atan' ? '\\arctan' : `\\${f}`);

// Reading what people write by hand: 2x, 3(x+1), x², √2, sin x, |x|, sin^2 x.
const FUN = 'arcsin arccos arctan asin acos atan sinh cosh tanh sin cos tan sec csc cot exp log ln sqrt cbrt root abs'.split(' ');
const SUP: Record<string, string> = Object.fromEntries([...'⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁽⁾ⁿˣ'].map((c, i) => [c, '0123456789+-()nx'[i]]));
type Tok = { t: 'n' | 'v' | 'f' | 'op'; s: string };
function lex(src: string): Tok[] {
  const s = src.replace(/[−–]/g, '-').replace(/[×·∙⋅]/g, '*').replace(/÷/g, '/').replace(/\*\*/g, '^').replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁽⁾ⁿˣ]+/g, m => `^(${[...m].map(c => SUP[c]).join('')})`).replace(/½/g, '(1/2)').replace(/¼/g, '(1/4)').replace(/¾/g, '(3/4)').replace(/[{[]/g, '(').replace(/[}\]]/g, ')').replace(/π/g, ' pi ').replace(/∞/g, ' inf ').replace(/θ/g, ' theta ').replace(/α/g, ' alpha ').replace(/β/g, ' beta ').replace(/λ/g, ' lambda ').replace(/μ/g, ' mu ').replace(/ω/g, ' omega ').replace(/φ/g, ' phi ').replace(/<=|=</g, '≤').replace(/>=|=>/g, '≥').replace(/<>/g, '≠');
  const o: Tok[] = []; let i = 0; const name = (w: string) => { if (FUN.includes(w)) o.push({ t: 'f', s: w }); else o.push({ t: 'v', s: w }); };
  while (i < s.length) {
    const c = s[i], r = s.slice(i); if (/\s/.test(c)) { i++; continue; } let m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+(?![\da-zA-Z(]))?/.exec(r); if (m) { o.push({ t: 'n', s: m[0] }); i += m[0].length; continue; }
    if ((m = /^log_?(\d+)/.exec(r))) { o.push({ t: 'f', s: `log${m[1]}` }); i += m[0].length; continue; }
    if ((m = /^[A-Za-z]+/.exec(r))) { const w = m[0], sf = /^(_[A-Za-z0-9]+|\d+)/.exec(r.slice(w.length)); i += w.length; const parts: string[] = [], known = (x: string) => FUN.includes(x) || GREEK.includes(x) || x === 'inf' || x === 'infinity' || x === 'Inf'; const k = /^([a-zA-Z]{0,2}?)(arcsin|arccos|arctan|asin|acos|atan|sinh|cosh|tanh|sin|cos|tan|sec|csc|cot|exp|log|ln|sqrt|cbrt|abs|pi)([a-zA-Z]{0,2})$/.exec(w);
      if (w.length === 1 || known(w)) parts.push(w); else if (k) parts.push(...k[1], k[2], ...k[3]); else if (w.length <= 3) parts.push(...w); else parts.push(w); if (sf && !FUN.includes(parts.at(-1)!)) { parts[parts.length - 1] += sf[0]; i += sf[0].length; } parts.forEach(name); continue; }
    if (c === '√' || c === '∛') { o.push({ t: 'f', s: c === '√' ? 'sqrt' : 'cbrt' }); i++; continue; }
    if (!'+-*/^()|=,;!<>≤≥≠'.includes(c)) no(`I can’t read “${c}” here.`); o.push({ t: 'op', s: c }); i++;
  } return o;
}
/** One expression, exactly as typed. canon tidies it. */
function reader(T: Tok[]): E {
  let p = 0, bars = 0; const at = (s: string) => T[p]?.t === 'op' && T[p].s === s, eat = (s: string) => at(s) && !!++p, close = () => { if (!eat(')')) no(T[p] ? `Expected “)” before “${T[p].s}”.` : 'A closing “)” is missing.'); };
  const starts = () => { const t = T[p]; return !!t && (t.t !== 'op' || t.s === '(' || (t.s === '|' && !bars)); };
  const sum = (): E => { const a = [term()]; for (;;) { if (eat('+')) a.push(term()); else if (eat('-')) { const t = term(); a.push(t.t === 'n' && t.q.n > 0n ? N(qn(t.q)) : rawMul([NEG, t])); } else return rawSum(a); } };
  const term = (): E => { const a = [unary()]; for (;;) { if (eat('*')) a.push(unary()); else if (eat('/')) { const d = unary(); if (is0(d)) no('This divides by zero.'); a.push(rawPow(d, NEG)); } else if (starts()) { if (T[p].t === 'n' && T[p - 1].t === 'n') no(`There is nothing between ${T[p - 1].s} and ${T[p].s}.`); a.push(power()); } else return rawMul(a); } };
  const unary = (): E => { if (eat('-')) { const u = unary(); return u.t === 'n' && u.q.n > 0n ? N(qn(u.q)) : rawMul([NEG, u]); } if (eat('+')) return unary(); return power(); };
  const raise = (): E => { if (eat('-')) { const u = raise(); return u.t === 'n' ? N(qn(u.q)) : rawMul([NEG, u]); } if (eat('+')) return raise(); return power(); };
  const power = (): E => { let b = first(); while (eat('!')) { if (b.t !== 'n' || !whole(b.q) || b.q.n < 0n || b.q.n > 1000n) no('A factorial needs a whole number up to 1000.'); let r = 1n; for (let i = 2n; i <= (b as E & { q: Q }).q.n; i++) r *= i; b = N(r); } if (!eat('^')) return b; const x = raise(), c = x.t !== 'n' && !some(x, y => y.t === 'v') ? attempt(() => canon(x)) : null; return rawPow(b, c && isN(c) ? c : x); };
  const first = (): E => { const t = T[p++]; if (!t) return no('Something is missing at the end.'); if (t.t === 'n') return N(qread(t.s)); if (t.t === 'v') return /^(inf|infinity|Inf)$/.test(t.s) ? no('Infinity can only be used as the place a limit goes to, or as the end of an area.') : V(t.s); if (t.t === 'f') return call(t.s);
    if (t.s === '(') { const was = bars; bars = 0; const e = sum(); bars = was; close(); return e; } if (t.s === '|') { bars++; const e = sum(); bars--; if (!eat('|')) no('A closing “|” is missing.'); return rawFun('abs', e); } return no(t.s === ')' ? 'There is a “)” with nothing to close, or something is missing before it.' : t.s === '=' ? 'Only one “=” fits in an equation.' : `Something is missing before “${t.s}”.`); };
  const call = (f: string): E => { let up: E | null = null; if (eat('^')) up = raise(); if (!T[p]) no(`${f} needs something to work on, like ${f}(x).`); let a: E, second: E | null = null;
    if (eat('(')) { const was = bars; bars = 0; a = sum(); if (eat(',')) second = sum(); bars = was; close(); } else { const parts: E[] = [eat('-') ? rawMul([NEG, power()]) : power()]; if (f !== 'sqrt' && f !== 'cbrt') while (T[p] && (T[p].t === 'v' || T[p].t === 'n')) parts.push(power()); a = rawMul(parts); }
    if (second && f !== 'log' && f !== 'root') no(`${f} takes one input.`); const inv = up && up.t === 'n' && up.q.n === -1n && up.q.d === 1n && ['sin', 'cos', 'tan'].includes(f), e = make(inv ? `a${f}` : f, a, second); return up && !inv ? rawPow(e, up) : e; };
  const make = (f: string, a: E, b: E | null): E => { if (/^log\d/.test(f)) return rawMul([rawFun('ln', a), rawPow(rawFun('ln', N(BigInt(f.slice(3)))), NEG)]); switch (f) { case 'sqrt': return rawPow(a, HALF); case 'cbrt': return rawPow(a, N(1, 3)); case 'root': return b ? rawPow(a, b.t === 'n' ? N(qd(Q1, b.q)) : rawPow(b, NEG)) : rawPow(a, HALF); case 'exp': return rawPow(EUL, a); case 'log': case 'ln': return b ? rawMul([rawFun('ln', a), rawPow(rawFun('ln', b), NEG)]) : rawFun('ln', a);  case 'sec': return rawPow(rawFun('cos', a), NEG); case 'csc': return rawPow(rawFun('sin', a), NEG); case 'cot': return rawMul([rawFun('cos', a), rawPow(rawFun('sin', a), NEG)]); case 'arcsin': case 'arccos': case 'arctan': return rawFun(`a${f.slice(3)}`, a); } return rawFun(f, a); };
  if (!T.length) no('Type some maths first.'); const e = sum(); if (p < T.length) no(T[p].s === ')' ? 'There is a “)” with nothing to close.' : T[p].s === '=' ? 'This has an “=”, so use Solve.' : '<>≤≥≠'.includes(T[p].s) ? 'This is an inequality, so use Solve.' : `“${T[p].s}” is not expected here.`); return e;
}
const splitAt = (T: Tok[], ...by: string[]): Tok[][] => { const o: Tok[][] = [[]]; let d = 0; for (const t of T) { if (t.t === 'op') { if (t.s === '(') d++; if (t.s === ')') d--; if (!d && by.includes(t.s)) { o.push([]); continue; } } o.at(-1)!.push(t); } return o; };
export const read = (s: string): E => reader(lex(s));
export type Sign = '=' | '<' | '>' | '≤' | '≥' | '≠';
export interface Relation { l: E; r: E; op: Sign }
export const UNEVEN = /[<>≤≥≠]/;
/** Inequalities: sets joined by “or”, each a list that must all hold. 1 < x < 5 is read as two. */
export function readRelations(s: string): Relation[][] {
  const signs = ['=', '<', '>', '≤', '≥', '≠']; return s.replace(/\n/g, ',').replace(/==/g, '=').split(/\bor\b/).map(w => { const o = splitAt(lex(w.replace(/\band\b/g, ',')), ',', ';').filter(t => t.length).flatMap(t => { const h = splitAt(t, ...signs), ops: Sign[] = []; let d = 0; for (const y of t) if (y.t === 'op') { if (y.s === '(') d++; if (y.s === ')') d--; if (!d && signs.includes(y.s)) ops.push(y.s as Sign); } if (!ops.length) no('One part of this has no “<”, “>” or “=” in it.'); if (h.some(y => !y.length)) no(`One side of the “${ops[0]}” is empty.`); const e = h.map(reader); return ops.map((op, i): Relation => ({ l: e[i], r: e[i + 1], op })); }); return o.length ? o : no('Something is missing next to “or”.'); });
}
/** One or more equations. Something with no “=” is taken to equal zero. */
export function readEquations(s: string): { l: E; r: E; typed: boolean }[] {
  return splitAt(lex(s.replace(/\band\b/g, ',').replace(/\n/g, ',').replace(/==/g, '=')), ',', ';').filter(t => t.length).map(t => { const h = splitAt(t, '='); if (h.length > 2) no('Only one “=” fits in an equation.'); if (h.some(x => !x.length)) no('One side of the “=” is empty.'); return { l: reader(h[0]), r: h[1] ? reader(h[1]) : ZERO, typed: h.length === 2 }; });
}

// Polynomials in several unknowns, with fractions in front: a list of powers against a number.
export type P = Map<string, [number[], Q]>;
export const pc = (n: number, c: Q): P => { const e = Array(n).fill(0); return c.n ? new Map([[e.join(), [e, c]]]) : new Map(); }, px = (n: number, i: number, k = 1): P => { const e = Array(n).fill(0); e[i] = k; return new Map([[e.join(), [e, Q1]]]); };
export const padd = (a: P, b: P, s: Q = Q1): P => { const o = new Map(a); for (const [k, [e, c]] of b) { const h = o.get(k), v = h ? qa(h[1], qm(c, s)) : qm(c, s); if (v.n) o.set(k, [e, v]); else o.delete(k); } return o; };
export const pmul = (a: P, b: P): P => { const o: P = new Map(); if (a.size * b.size > 400_000) no('This has too many terms to work out exactly.'); for (const [x, c] of a.values()) for (const [y, d] of b.values()) { beat(); const e = x.map((v, i) => v + y[i]), k = e.join(), h = o.get(k), v = h ? qa(h[1], qm(c, d)) : qm(c, d); if (v.n) o.set(k, [e, v]); else o.delete(k); } return o; };
export const pscale = (a: P, c: Q): P => (c.n ? new Map([...a].map(([k, [e, d]]) => [k, [e, qm(c, d)]])) : new Map()), ppow = (a: P, k: number): P => { if (k > 400) no('That power is too large to expand.'); let o = pc([...a.values()][0]?.[0].length ?? 0, Q1), b = a; for (; k; k >>= 1) { if (k & 1) o = pmul(o, b); if (k > 1) b = pmul(b, b); } return o; };
const lex_ = (a: number[], b: number[]) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
export const ptop = (a: P): [number[], Q] => { let m: [number[], Q] | null = null; for (const t of a.values()) if (!m || lex_(t[0], m[0]) > 0) m = t; return m!; };
/** a divided by b when it goes in exactly, otherwise null. */
export function pdiv(a: P, b: P): P | null { if (!b.size) return no('This divides by zero.'); const [be, bc] = ptop(b); let r = new Map(a); const o: P = new Map(); while (r.size) { beat(); const [e, c] = ptop(r), d = e.map((v, i) => v - be[i]); if (d.some(v => v < 0)) return null; const t: P = new Map([[d.join(), [d, qd(c, bc)]]]); o.set(d.join(), [d, qd(c, bc)]); r = padd(r, pmul(t, b), q(-1)); } return o; }
export const pdeg = (a: P, i: number) => { let d = a.size ? 0 : -1; for (const [e] of a.values()) d = Math.max(d, e[i]); return d; };
/** Coefficients by power of one unknown, lowest first. */
export const pcoefs = (a: P, i: number): P[] => { const o: P[] = Array.from({ length: pdeg(a, i) + 1 }, () => new Map()); for (const [e, c] of a.values()) { const f = [...e]; f[i] = 0; o[e[i]].set(f.join(), [f, c]); } return o; };
export const puses = (a: P): number[] => { const s = new Set<number>(); for (const [e] of a.values()) e.forEach((v, i) => v && s.add(i)); return [...s].sort((x, y) => x - y); };
export const pconst = (a: P): Q | null => (!a.size ? Q0 : a.size === 1 && [...a.values()][0][0].every(v => !v) ? [...a.values()][0][1] : null);
/** Whole-number coefficients with nothing in common, and a positive front one. Gives what was taken out too. */
export function pprim(a: P): [Q, P] { if (!a.size) return [Q1, a]; let g = 0n, l = 1n; for (const [, c] of a.values()) { g = bgcd(g, c.n); l = l * c.d / bgcd(l, c.d); } let c = q(g, l); if (ptop(a)[1].n < 0n) c = qn(c); return [c, pscale(a, qd(Q1, c))]; }
export function pgcd(a: P, b: P): P {
  if (!a.size) return pprim(b)[1]; if (!b.size) return pprim(a)[1]; const n = [...a.values()][0][0].length, u = [...new Set([...puses(a), ...puses(b)])]; if (pconst(a) || pconst(b) || !u.length) return pc(n, Q1); const i = u.find(v => pdeg(a, v) > 0 && pdeg(b, v) > 0);
  if (i === undefined) { const v = u.find(w => pdeg(a, w) > 0); return v === undefined ? pc(n, Q1) : pgcd(pcoefs(a, v).filter(x => x.size).reduce((s, x) => pgcd(s, x)), b); }
  const cont = (p: P) => pcoefs(p, i).filter(x => x.size).reduce((s, x) => pgcd(s, x)), ca = cont(a), cb = cont(b); let x = pprim(pdiv(a, ca)!)[1], y = pprim(pdiv(b, cb)!)[1]; if (pdeg(x, i) < pdeg(y, i)) [x, y] = [y, x];
  while (y.size && pdeg(y, i) > 0) { let r = x; const d = pdeg(y, i), l = pcoefs(y, i)[d]; while (r.size && pdeg(r, i) >= d) { const k = pdeg(r, i), t = pmul(pcoefs(r, i)[k], px(n, i, k - d)); r = padd(pmul(r, l), pmul(t, y), q(-1)); } x = y; y = r.size ? pprim(pdiv(r, cont(r))!)[1] : r; } return pprim(pmul(pgcd(ca, cb), y.size ? pc(n, Q1) : x))[1];
}
export const pd = (a: P, i: number): P => { const o: P = new Map(); for (const [e, c] of a.values()) if (e[i]) { const f = [...e]; f[i]--; o.set(f.join(), [f, qm(c, q(e[i]))]); } return o; };

/** Every root of a polynomial, real and complex, as decimals. Coefficients lowest first. */
export function polyRoots(c0: number[]): [number, number][] {
  const c = [...c0]; while (c.length && !c.at(-1)) c.pop(); const n = c.length - 1; if (n < 1) return []; if (c.some(x => !Number.isFinite(x))) no('These numbers are too large for a decimal answer.'); const R = 1 + Math.max(...c.slice(0, -1).map((x, i) => Math.abs(x / c[n]) ** (1 / (n - i)))), z: [number, number][] = Array.from({ length: n }, (_, k) => [R * 0.7 * Math.cos(2 * Math.PI * k / n + 0.4), R * 0.7 * Math.sin(2 * Math.PI * k / n + 0.4)]);
  const cd = (a: [number, number], b: [number, number]): [number, number] => { const m = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / m, (a[1] * b[0] - a[0] * b[1]) / m]; };
  for (let it = 0; it < 400; it++) { let far = 0; for (let k = 0; k < n; k++) { let p: [number, number] = [c[n], 0], d: [number, number] = [0, 0]; const [x, y] = z[k]; for (let j = n - 1; j >= 0; j--) { d = [d[0] * x - d[1] * y + p[0], d[0] * y + d[1] * x + p[1]]; p = [p[0] * x - p[1] * y + c[j], p[0] * y + p[1] * x]; } if (!p[0] && !p[1]) continue; const w = cd(p, d); let s: [number, number] = [0, 0]; for (let j = 0; j < n; j++) if (j !== k) { const t = cd([1, 0], [x - z[j][0], y - z[j][1]]); s = [s[0] + t[0], s[1] + t[1]]; } const g = cd(w, [1 - (w[0] * s[0] - w[1] * s[1]), -(w[0] * s[1] + w[1] * s[0])]); if (!Number.isFinite(g[0] + g[1])) continue; z[k] = [x - g[0], y - g[1]]; far = Math.max(far, Math.hypot(...g) / (Math.hypot(x, y) + 1e-9)); } if (far < 1e-16) break; } return z;
}
/** Splits a polynomial with no repeated parts, in one unknown, into parts that split no further over the fractions. */
function splitUni(a: P, i: number): P[] {
  const n = [...a.values()][0][0].length; let rest = pprim(a)[1]; const out: P[] = [], zs = polyRoots(pcoefs(rest, i).map(x => qnum(pconst(x)!))), groups: [number, number][][] = [], used = new Set<number>();
  zs.forEach((z, k) => { if (used.has(k)) return; used.add(k); if (Math.abs(z[1]) < 1e-9 * (1 + Math.abs(z[0]))) { groups.push([[z[0], 0]]); return; } let b = -1, d = Infinity; zs.forEach((w, j) => { if (!used.has(j)) { const e = Math.hypot(w[0] - z[0], w[1] + z[1]); if (e < d) { d = e; b = j; } } }); if (b >= 0) used.add(b); groups.push([z, [z[0], -z[1]]]); });
  const build = (g: [number, number][][], lc: number): P | null => { let c = [lc]; for (const x of g) { const f = x.length === 1 ? [-x[0][0], 1] : [x[0][0] ** 2 + x[0][1] ** 2, -2 * x[0][0], 1], o = Array(c.length + f.length - 1).fill(0); c.forEach((u, j) => f.forEach((v, k) => (o[j + k] += u * v))); c = o; } const p: P = new Map(); for (let j = 0; j < c.length; j++) { const r = Math.round(c[j]); if (!Number.isSafeInteger(r) || Math.abs(r - c[j]) > 1e-4 * Math.max(1, Math.abs(r) * 1e-6)) return null; if (r) { const e = Array(n).fill(0); e[i] = j; p.set(e.join(), [e, q(r)]); } } return p; };
  let left = groups; if (left.length > 16) return [rest]; for (let size = 1; size * 2 <= left.length; ) { let hit = false; const pick = (from: number, chosen: number[]): boolean => { beat(); if (chosen.length === size) { const lc = Math.abs(qnum(ptop(rest)[1])), p = build(chosen.map(k => left[k]), lc); if (!p || pdeg(p, i) < 1) return false; const f = pprim(p)[1], d = pdiv(rest, f); if (!d) return false; out.push(f); rest = pprim(d)[1]; left = left.filter((_, k) => !chosen.includes(k)); return true; } for (let k = from; k < left.length; k++) if (pick(k + 1, [...chosen, k])) return true; return false; }; hit = pick(0, []); if (!hit) size++; }
  if (pdeg(rest, i) > 0) out.push(rest); return out;
}
/** The number in front and the parts, each with how often it appears. Multiplying them back gives exactly the same polynomial. */
export function pfactor(a: P): { c: Q; f: [P, number][] } {
  if (!a.size) return { c: Q0, f: [] }; const [c0, p0] = pprim(a), n = [...a.values()][0][0].length, f: [P, number][] = []; let p = p0;
  for (let i = 0; i < n; i++) { let k = Infinity; for (const [e] of p.values()) k = Math.min(k, e[i]); if (k > 0 && k < Infinity) { p = pdiv(p, px(n, i, k))!; f.push([px(n, i), k]); } }
  const go = (x: P, m: number): void => { const u = puses(x); if (!u.length) return; for (const i of u) if (u.length > 1) { const g = pcoefs(x, i).filter(y => y.size).reduce((s, y) => pgcd(s, y)); if (puses(g).length) { go(g, m); return go(pprim(pdiv(x, g)!)[1], m); } }
    const g = pgcd(x, pd(x, u[0])); if (puses(g).length) { // a part repeats: split into the ones that do and the rest
      go(pprim(pdiv(x, g)!)[1], m); return go(g, m); } (u.length === 1 ? (pdeg(x, u[0]) > 30 ? [x] : splitUni(x, u[0])) : splitMany(x, u)).forEach(y => f.push([y, m])); };
  go(p, 1); const m = new Map<string, [P, number]>(); for (const [y, k] of f) { const s = [...pprim(y)[1]].map(([e, [, c]]) => `${e}:${c.n}`).sort().join(' '), h = m.get(s); m.set(s, [pprim(y)[1], (h?.[1] ?? 0) + k]); }
  const parts = [...m.values()]; let back = pc(n, Q1); for (const [y, k] of parts) back = pmul(back, ppow(y, k)); const d = pdiv(a, back), c = d && pconst(d); return c ? { c, f: parts } : { c: c0, f: [[p0, 1]] };
}
/** Kronecker's way: turn several unknowns into powers of one, split that, and keep what divides exactly. */
function splitMany(a: P, u: number[]): P[] {
  const n = [...a.values()][0][0].length, tot = [...a.values()].map(([e]) => e.reduce((s, v) => s + v, 0)), last = u.at(-1)!;
  // Every term of one size, like x² - y²: one unknown can be set to 1 and put back afterwards.
  if (tot.every(t => t === tot[0])) { const flat: P = new Map(); for (const [e, c] of a.values()) { const x = [...e]; x[last] = 0; flat.set(x.join(), [x, c]); } return pfactor(flat).f.flatMap(([p, k]) => { const m = Math.max(...[...p.values()].map(([e]) => e.reduce((s, v) => s + v, 0))), o: P = new Map(); for (const [e, c] of p.values()) { const x = [...e]; x[last] = m - e.reduce((s, v) => s + v, 0); o.set(x.join(), [x, c]); } return Array<P>(k).fill(o); }); }
  const D = Math.max(...u.map(i => pdeg(a, i))) + 1, top = [...a.values()].reduce((s, [e]) => Math.max(s, u.reduce((t, i, j) => t + e[i] * D ** j, 0)), 0); if (top > 40) return [a];
  const down = (p: P): P => { const o: P = new Map(); for (const [e, c] of p.values()) { const k = u.reduce((t, i, j) => t + e[i] * D ** j, 0); o.set(String(k), [[k], c]); } return o; }, up = (p: P): P => { const o: P = new Map(); for (const [[k], c] of p.values()) { const e = Array(n).fill(0); let r = k; for (const i of u) { e[i] = r % D; r = Math.floor(r / D); } o.set(e.join(), [e, c]); } return o; };
  const { f } = pfactor(down(a)); let left = f.flatMap(([p, k]) => Array<P>(k).fill(p)), rest = a; const out: P[] = []; if (left.length > 14) return [a];
  for (let size = 1; size * 2 <= left.length; ) { const pick = (from: number, chosen: number[], prod: P): boolean => { beat(); if (chosen.length === size) { const p = pprim(up(prod))[1]; if (!puses(p).length) return false; const d = pdiv(rest, p); if (!d || !puses(d).length) return false; out.push(p); rest = pprim(d)[1]; left = left.filter((_, k) => !chosen.includes(k)); return true; } for (let k = from; k < left.length; k++) if (pick(k + 1, [...chosen, k], pmul(prod, left[k]))) return true; return false; }; if (!pick(0, [], pc(1, Q1))) size++; }
  if (puses(rest).length) out.push(rest); return out;
}

// Any expression as one polynomial over another. Whatever is not a polynomial (sin x, √2, e^x) is given a letter of its own.
export interface Ratio { n: P; d: P; g: E[]; /** what to replace a power of a letter with */ rule: ({ k: number; by: P } | null)[] }
export function toRatio(e: E, trig = false): Ratio {
  const kern = new Map<string, { b: E; r: E | null; l: bigint }>(), hold = (b: E, r: E | null, d: bigint) => { const k = `${b.k}^${r?.k ?? ''}`, h = kern.get(k); if (h) h.l = h.l * d / bgcd(h.l, d); else kern.set(k, { b, r, l: d }); };
  /** a power as (base, what multiplies it in the exponent, how many) */
  const parts = (b: E, x: E): [E, E | null, Q][] => { if (x.t === 'n') { if (b.t === 'n') return [...primes(babs(b.q.n)).map(([p, k]): [E, null, Q] => [N(p), null, qm(q(k), x.q)]), ...primes(b.q.d).map(([p, k]): [E, null, Q] => [N(p), null, qm(q(-k), x.q)])]; return [[b, null, x.q]]; } const X = spread(x); return (X.t === '+' ? X.a : [X]).flatMap(t => { const [c, r] = coef(t); if (is1(r)) return parts(b, N(c)); return b.t === 'n' && b.q.n > 0n ? [...primes(b.q.n).map(([p, k]): [E, E, Q] => [N(p), r, qm(q(k), c)]), ...primes(b.q.d).map(([p, k]): [E, E, Q] => [N(p), r, qm(q(-k), c)])] : [[b, r, c] as [E, E, Q]]; }); };
  const scan = (x: E): void => { switch (x.t) { case 'n': return; case 'f': if (x.f === 'abs') scan(x.a); return hold(x, null, 1n); case 'v': return hold(x, null, 1n); case '+': case '*': return x.a.forEach(scan); case '^': if (isInt(x.x)) return scan(x.b); for (const [b, r, c] of parts(x.b, x.x)) { if (!r && b.t === 'n' && whole(c)) continue; if (!r && (b.t === '+' || b.t === '*')) { if (whole(c)) { scan(b); continue; } scan(b); } hold(b, r, c.d); } } }; scan(e);
  const inOrder = [...kern].sort(([, a], [, b]) => (a.b.t === 'v' && !a.r ? 0 : 1) - (b.b.t === 'v' && !b.r ? 0 : 1) || byKey(a.b, b.b)), ks = inOrder.map(x => x[1]), n = ks.length, idx = new Map(inOrder.map((x, i) => [x[0], i])), g = ks.map(k => pow(k.b, mul(k.r ?? ONE, N(1n, k.l)))), rule: Ratio['rule'] = Array(n).fill(null), one = pc(n, Q1);
  const cut = (p: P): P => { for (let i = 0; i < n; i++) { const r = rule[i]; if (!r || pdeg(p, i) < r.k) continue; while (pdeg(p, i) >= r.k) { let o: P = new Map(); for (const [k, [x, c]] of p) { const m = Math.floor(x[i] / r.k); if (!m) { o = padd(o, new Map([[k, [x, c]]])); continue; } const y = [...x]; y[i] -= m * r.k; o = padd(o, pmul(new Map([[y.join(), [y, c]]]), ppow(r.by, m))); } p = o; } i = -1; } return p; };
  type R = [P, P]; const times = (a: R, b: R): R => [cut(pmul(a[0], b[0])), cut(pmul(a[1], b[1]))], low = (a: R): R => { if (!a[0].size) return [a[0], one]; const c = pconst(a[1]); if (c) return [pscale(a[0], qd(Q1, c)), one]; const h = pgcd(a[0], a[1]); let [x, y] = puses(h).length ? [pdiv(a[0], h)!, pdiv(a[1], h)!] : a; const [k, z] = pprim(y); return [pscale(x, qd(Q1, k)), z]; }, plus = (a: R, b: R): R => { if (a[1] === b[1]) return [cut(padd(a[0], b[0])), a[1]]; const h = pgcd(a[1], b[1]), u = pdiv(b[1], h)!, v = pdiv(a[1], h)!; return low([cut(padd(pmul(a[0], u), pmul(b[0], v))), cut(pmul(a[1], u))]); };
  const flip = (a: R): R => (a[0].size ? [a[1], a[0]] : no('This divides by zero.')), power = (a: R, k: number): R => { if (k < 0) return power(flip(a), -k); if (k > 400) no('That power is too large to expand.'); let o: R = [one, one], b = a; for (; k; k >>= 1) { if (k & 1) o = times(o, b); if (k > 1) b = times(b, b); } return o; };
  const go = (x: E): R => { switch (x.t) { case 'n': return [pc(n, x.q), one]; case 'v': case 'f': { const i = idx.get(`${x.k}^`)!; return [px(n, i, Number(ks[i].l)), one]; } case '+': return x.a.map(go).reduce(plus); case '*': return low(x.a.map(go).reduce(times)); case '^': { if (isInt(x.x)) return power(go(x.b), Number((x.x as E & { q: Q }).q.n)); let o: R = [one, one]; for (const [b, r, c] of parts(x.b, x.x)) { if (!r && b.t === 'n' && whole(c)) { o = times(o, [pc(n, qp(b.q, Number(c.n))), one]); continue; } if (!r && (b.t === '+' || b.t === '*') && whole(c)) { o = times(o, power(go(b), Number(c.n))); continue; } const i = idx.get(`${b.k}^${r?.k ?? ''}`)!; o = times(o, power([px(n, i), one], Number(c.n * ks[i].l / c.d))); } return low(o); } } };
  ks.forEach((k, i) => { if (k.r) return; if (k.b.t === 'n') rule[i] = { k: Number(k.l), by: pc(n, k.b.q) }; });
  ks.forEach((k, i) => { if (!k.r && (k.b.t === '+' || k.b.t === '*' || (k.b.t === 'f' && k.b.f === 'abs' && k.l === 1n))) { const [a, b] = k.b.t === 'f' ? power(go(k.b.a), 2) : go(k.b), c = pconst(b); if (c) rule[i] = { k: k.b.t === 'f' ? 2 : Number(k.l), by: pscale(a, qd(Q1, c)) }; } else if (trig && !k.r && k.b.t === 'f' && k.b.f === 'sin' && k.l === 1n) { const j = idx.get(`${rawFun('cos', k.b.a).k}^`); if (j !== undefined && ks[j].l === 1n) rule[i] = { k: 2, by: padd(one, px(n, j, 2), q(-1)) }; } });
  let [a, b] = low(go(e)); // no plain roots left underneath
  for (let i = 0; i < n; i++) { const r = rule[i], k = ks[i]; if (!r || k.b.t !== 'n' || r.k !== 2 || pdeg(b, i) < 1) continue; const [u, v] = pcoefs(b, i), w = padd(u, pmul(v, px(n, i)), q(-1)); if (!w.size) continue; [a, b] = low([cut(pmul(a, w)), cut(pmul(b, w))]); }
  return { n: a, d: b, g, rule };
}
export const fromP = (p: P, g: E[]): E => add(...[...p.values()].map(([e, c]) => mul(N(c), ...e.map((k, i) => (k ? pow(g[i], N(k)) : ONE)))));
/** Multiplies everything out. */
export function spread(e: E): E {
  switch (e.t) { case 'n': case 'v': return e; case '+': return add(...e.a.map(spread)); case 'f': return fun(e.f, spread(e.a));
    case '*': { let o: E[] = [ONE]; for (const x of e.a.map(spread)) { const y = x.t === '+' ? x.a : [x]; if (o.length * y.length > 5000) no('This has too many terms to write out.'); o = o.flatMap(u => y.map(v => mul(u, v))); if (o.length > 40) { const s = add(...o); o = s.t === '+' ? s.a : [s]; } } const s = add(...o); return s.t === '+' && s.a.some(t => t.t === '*' && t.a.some(z => z.t === '+')) && s.k !== e.k ? spread(s) : s; }
    case '^': { const b = spread(e.b), x = spread(e.x); if (b.t === '+' && x.t === 'n' && whole(x.q) && x.q.n !== 0n && babs(x.q.n) <= 200n) { const k = Number(babs(x.q.n)); let o: E = ONE; const r = attempt(() => { const t = toRatio(b); return pconst(t.d) ? fromP(ppow(pscale(t.n, qd(Q1, pconst(t.d)!)), k), t.g) : null; }); if (r) o = r; else for (let i = 0; i < k; i++) o = spread(rawMul([o, b])); return x.q.n > 0n ? o : pow(o, NEG); } return pow(b, x); }
  }
}
export function diffE(e: E, x: string): E {
  if (!has(e, x)) return ZERO; switch (e.t) { case 'n': return ZERO; case 'v': return ONE; case '+': return add(...e.a.map(y => diffE(y, x))); case '*': return add(...e.a.map((y, i) => mul(diffE(y, x), ...e.a.filter((_, j) => j !== i))));
    case '^': if (!has(e.x, x)) return mul(e.x, pow(e.b, sub(e.x, ONE)), diffE(e.b, x)); if (!has(e.b, x)) return mul(e, ln(e.b), diffE(e.x, x)); return mul(e, add(mul(diffE(e.x, x), ln(e.b)), mul(e.x, diffE(e.b, x), pow(e.b, NEG))));
    case 'f': return mul(slope(e.f, e.a), diffE(e.a, x)); }
}
export const slope = (f: string, a: E): E => { switch (f) { case 'sin': return fun('cos', a); case 'cos': return neg(fun('sin', a)); case 'tan': return pow(fun('cos', a), N(-2)); case 'ln': return pow(a, NEG); case 'abs': return div(a, fun('abs', a)); case 'asin': return pow(sub(ONE, pow(a, TWO)), N(-1, 2)); case 'acos': return neg(pow(sub(ONE, pow(a, TWO)), N(-1, 2))); case 'atan': return pow(add(ONE, pow(a, TWO)), NEG); case 'sinh': return fun('cosh', a); case 'cosh': return fun('sinh', a); case 'tanh': return pow(fun('cosh', a), N(-2)); } return no(`I don’t know how ${f} changes.`); };
