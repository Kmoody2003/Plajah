// Dating: radiocarbon calibration on the published curves, dates in a known order, tree rings, and calendars.
// Years are "years before 1950" (cal BP), as laboratories report them, until text is written for people.
import { ComputeError } from './parse';

export interface Curve { from: number; to: number; at: (year: number) => [age: number, error: number] }
const CURVES = new Map<string, Curve>();
export const NEEDS_CURVES = /\b(calibrate|dateorder|ringdate|sumdates|curveage)\s*\(/;
/** The curves are large, so they load only when a cell uses them. The caller brings the file, so a build that keeps them off leaves it out. */
export async function loadCurves(file: () => Promise<typeof import('./curves')>) {
  if (CURVES.size) return; const c = await file();
  for (const k of ['northern', 'southern', 'marine'] as const) {
    const { spans, ages, errs } = c[k], a: number[] = [], e: number[] = []; let s = 0;
    for (const x of ages.split(' ')) { const z = parseInt(x, 36); s += z % 2 ? -(z + 1) / 2 : z / 2; a.push(s); }
    for (const x of errs.split(' ')) { const [v, n] = x.split('*'); for (let i = n ? parseInt(n, 36) : 1; i > 0; i--) e.push(parseInt(v, 36)); }
    const start: number[] = []; let i0 = 0; for (const [, , n] of spans) { start.push(i0); i0 += n; }
    CURVES.set(k, { from: 0, to: 55000, at: y => { let j = spans.length - 1; while (j > 0 && y < spans[j][0]) j--; const [f, st, n] = spans[j], u = (y - f) / st, i = Math.min(n - 1, Math.floor(u)), w = u - i, k0 = start[j] + i; return [a[k0] + (a[k0 + 1] - a[k0]) * w, e[k0] + (e[k0 + 1] - e[k0]) * w]; } });
  }
}
export function curve(name = 'northern'): Curve {
  const n = name.trim().toLowerCase(), k = n.startsWith('north') ? 'northern' : n.startsWith('south') ? 'southern' : /^(marine|the sea|sea)$/.test(n) ? 'marine' : n, c = CURVES.get(k); if (c) return c;
  throw new ComputeError(CURVES.size ? `There is no curve called “${name}”. Use northern, southern or marine.` : 'The calibration curves are not loaded. Run the cell again.');
}
export interface Spread { years: Float64Array; p: Float64Array }
const check = (age: number, err: number) => { if (!(err > 0)) throw new ComputeError('The error must be more than 0 years.'); if (!Number.isFinite(age)) throw new ComputeError('The age must be a number.'); };
/** How well each year on the curve explains the measurement (not yet a probability). */
function fit(c: Curve, age: number, err: number, y: number) { const [m, s] = c.at(y), v = err * err + s * s; return Math.exp(-((age - m) ** 2) / (2 * v)) / Math.sqrt(v); }
function reach(c: Curve, age: number, err: number): [number, number] {
  let lo = Infinity, hi = -Infinity; for (let y = c.from; y <= c.to; y += 5) { const [m, s] = c.at(y); if (Math.abs(m - age) <= 5 * Math.hypot(err, s)) { if (y < lo) lo = y; hi = y; } }
  const top = c.at(c.to); if (age - 2 * Math.hypot(err, top[1]) > top[0]) throw new ComputeError('This is older than the curve reaches (55,000 years).');
  if (lo === Infinity) throw new ComputeError('This is younger than 1950 on this curve. Carbon from nuclear tests needs a different curve.'); return [Math.max(c.from, lo - 5), Math.min(c.to, hi + 5)];
}
const even = (s: Spread): Spread => { let t = 0; for (const x of s.p) t += x; if (!(t > 0)) throw new ComputeError('No year fits these dates together. Check the ages and their order.'); const st = s.years.length > 1 ? s.years[1] - s.years[0] : 1; return { years: s.years, p: s.p.map(x => x / t / st) }; };
const grid = (lo: number, hi: number) => { const st = hi - lo > 12000 ? 5 : 1; return Float64Array.from({ length: Math.floor((hi - lo) / st) + 1 }, (_, i) => lo + i * st); };
export function calibrate(age: number, err: number, where?: string): Spread { check(age, err); const c = curve(where), years = grid(...reach(c, age, err)); return even({ years, p: years.map(y => fit(c, age, err, y)) }); }
const window = (c: Curve, ages: number[], errs: number[]) => { const r = ages.map((a, i) => { check(a, errs[i]); return reach(c, a, errs[i]); }); return grid(Math.min(...r.map(x => x[0])), Math.max(...r.map(x => x[1]))); };
export function sumDates(ages: number[], errs: number[], where?: string): Spread { const c = curve(where), years = window(c, ages, errs), p = new Float64Array(years.length); ages.forEach((a, i) => { const q = even({ years, p: years.map(y => fit(c, a, errs[i], y)) }).p; q.forEach((x, k) => (p[k] += x / ages.length)); }); return { years, p }; }
/** Dates known to run from oldest to youngest. Exact: every ordered combination of years counts once. */
export function inOrder(ages: number[], errs: number[], where?: string): Spread[] {
  const c = curve(where), years = window(c, ages, errs), n = years.length, L = ages.map((a, i) => years.map(y => fit(c, a, errs[i], y)));
  const norm = (x: Float64Array) => { const m = x.reduce((s, v) => Math.max(s, v), 0); if (!(m > 0)) throw new ComputeError('These dates can’t be in this order. Check which is oldest.'); return x.map(v => v / m); };
  // older[i]: the ways the dates before i fit above each year. younger[i]: the same for the dates after it.
  const older: Float64Array[] = [new Float64Array(n).fill(1)], younger: Float64Array[] = []; younger[ages.length - 1] = new Float64Array(n).fill(1);
  for (let i = 1; i < ages.length; i++) { const o = new Float64Array(n); let s = 0; for (let k = n - 1; k >= 0; k--) { o[k] = s; s += L[i - 1][k] * older[i - 1][k]; } older[i] = norm(o); }
  for (let i = ages.length - 2; i >= 0; i--) { const o = new Float64Array(n); let s = 0; for (let k = 0; k < n; k++) { o[k] = s; s += L[i + 1][k] * younger[i + 1][k]; } younger[i] = norm(o); }
  return L.map((l, i) => even({ years, p: l.map((x, k) => x * older[i][k] * younger[i][k]) }));
}
/** Samples from one piece of wood: ringsBefore says how many rings each lies inside the last one. Gives the year of the last ring. */
export function ringDate(ages: number[], errs: number[], ringsBefore: number[], where?: string): Spread {
  const c = curve(where), all = window(c, ages, errs), top = c.to - Math.max(...ringsBefore), lo = Math.max(0, all[0] - Math.max(...ringsBefore)), years = Float64Array.from({ length: Math.max(1, Math.min(top, all[all.length - 1]) - lo + 1) }, (_, i) => lo + i);
  const log = years.map(y => { let s = 0; ages.forEach((a, i) => { const [m, e] = c.at(y + ringsBefore[i]), v = errs[i] ** 2 + e * e; s -= (a - m) ** 2 / (2 * v) + Math.log(v) / 2; }); return s; }), m = log.reduce((s, v) => Math.max(s, v), -Infinity);
  const p = log.map(x => Math.exp(x - m)); let a = 0, b = p.length - 1; while (a < b && p[a] < 1e-7) a++; while (b > a && p[b] < 1e-7) b--; return even({ years: years.slice(a, b + 1), p: p.slice(a, b + 1) });
}
/** The shortest set of years holding this share of the chance: [older, younger, share] for each piece, oldest first. */
export function ranges(s: Spread, percent: number): [number, number, number][] {
  if (!(percent > 0 && percent < 100)) throw new ComputeError('The share must be between 0 and 100 percent.'); const o = [...s.p.keys()].sort((a, b) => s.p[b] - s.p[a]), tot = s.p.reduce((x, y) => x + y, 0); let got = 0; const keep = new Uint8Array(o.length);
  for (const i of o) { if (got >= tot * percent / 100 - 1e-12) break; keep[i] = 1; got += s.p[i]; }
  const out: [number, number, number][] = []; for (let i = 0; i < keep.length; i++) if (keep[i]) { let j = i, q = 0; while (j < keep.length && keep[j]) q += s.p[j++]; out.push([s.years[j - 1], s.years[i], 100 * q / tot]); i = j; } return out.reverse();
}
export const middle = (s: Spread) => { const tot = s.p.reduce((x, y) => x + y, 0); let c = 0; for (let i = 0; i < s.p.length; i++) { const n = c + s.p[i]; if (n >= tot / 2) return s.years[i]; c = n; } return NaN; };
/** 2949 years before 1950 is 1000 BCE: there is no year 0. */
export const yearName = (bp: number) => { const y = Math.round(1950 - bp); return y > 0 ? `${y} CE` : `${1 - y} BCE`; };
export function rangeText(s: Spread, percent: number): string {
  return ranges(s, percent).map(([a, b, q]) => { const [m, n] = [yearName(a), yearName(b)], same = m.split(' ')[1] === n.split(' ')[1]; return `${m === n ? m : `${same ? m.split(' ')[0] : m} to ${n}`}  (${q < 10 ? q.toFixed(1) : Math.round(q)}%)`; }).join('\n');
}

/** Slides a ring pattern along a dated one. Widths are compared with their neighbours, as laboratories do. */
export function crossDate(sample: ArrayLike<number>, master: ArrayLike<number>): { start: number; r: number; t: number; all: number[] } {
  const z = (w: ArrayLike<number>) => Array.from(w, (x, i) => { let s = 0, n = 0; for (let k = Math.max(0, i - 2); k <= Math.min(w.length - 1, i + 2); k++) { if (!(w[k] > 0)) throw new ComputeError('Ring widths must be more than 0.'); s += w[k]; n++; } return Math.log(100 * x * n / s); });
  const a = z(sample), b = z(master); if (a.length < 10) throw new ComputeError('Use at least 10 rings. Laboratories want 50 or more.'); if (b.length < a.length) throw new ComputeError('The dated pattern must be longer than the sample.');
  const all: number[] = []; let best = { start: 0, r: -1, t: 0 };
  for (let o = 0; o + a.length <= b.length; o++) { const y = b.slice(o, o + a.length), n = a.length, ma = a.reduce((s, v) => s + v, 0) / n, mb = y.reduce((s, v) => s + v, 0) / n; let ab = 0, aa = 0, bb = 0; for (let i = 0; i < n; i++) { ab += (a[i] - ma) * (y[i] - mb); aa += (a[i] - ma) ** 2; bb += (y[i] - mb) ** 2; } const r = ab / Math.sqrt(aa * bb), t = r * Math.sqrt((n - 2) / Math.max(1e-12, 1 - r * r)); all.push(t); if (r > best.r) best = { start: o + 1, r, t }; }
  return { ...best, all };
}

// ── Calendars. Days are counted as Julian day numbers. Year 0 is 1 BCE, -1 is 2 BCE. ──
export function dayNumber(y: number, m: number, d: number, cal = 'gregorian'): number {
  const k = cal.toLowerCase(); if (m < 1 || m > 12 || d < 1 || d > 31) throw new ComputeError('Use a month from 1 to 12 and a day from 1 to 31.');
  if (k.startsWith('isl')) return d + Math.ceil(29.5 * (m - 1)) + (y - 1) * 354 + Math.floor((3 + 11 * y) / 30) + 1948439;
  const a = Math.floor((14 - m) / 12), Y = y + 4800 - a, M = m + 12 * a - 3, base = d + Math.floor((153 * M + 2) / 5) + 365 * Y + Math.floor(Y / 4);
  if (k.startsWith('jul')) return base - 32083; if (k.startsWith('gre')) return base - Math.floor(Y / 100) + Math.floor(Y / 400) - 32045; throw new ComputeError('Use “gregorian”, “julian” or “islamic”.');
}
export function fromDay(j: number, cal = 'gregorian'): [number, number, number] {
  const k = cal.toLowerCase(), J = Math.floor(j); if (k.startsWith('isl')) { const y = Math.floor((30 * (J - 1948440) + 10646) / 10631), m = Math.min(12, Math.ceil((J - 29 - dayNumber(y, 1, 1, 'islamic')) / 29.5) + 1); return [y, m, J - dayNumber(y, m, 1, 'islamic') + 1]; }
  let c = J + 32082, b = 0; if (k.startsWith('gre')) { const a = J + 32044; b = Math.floor((4 * a + 3) / 146097); c = a - Math.floor(146097 * b / 4); } else if (!k.startsWith('jul')) throw new ComputeError('Use “gregorian”, “julian” or “islamic”.');
  const d = Math.floor((4 * c + 3) / 1461), e = c - Math.floor(1461 * d / 4), m = Math.floor((5 * e + 2) / 153); return [100 * b + d - 4800 + Math.floor(m / 10), m + 3 - 12 * Math.floor(m / 10), e - Math.floor((153 * m + 2) / 5) + 1];
}
const MONTHS = 'January February March April May June July August September October November December'.split(' ');
export const longCount = (j: number) => { let n = Math.floor(j) - 584283; if (n < 0) return 'before the count begins'; const o: number[] = []; for (const u of [144000, 7200, 360, 20, 1]) { o.push(Math.floor(n / u)); n %= u; } return o.join('.'); };
export function manyCalendars(j: number): string {
  const say = ([y, m, d]: [number, number, number]) => `${d} ${MONTHS[m - 1]} ${y > 0 ? y : `${1 - y} BCE`}`, week = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][((Math.floor(j) % 7) + 7) % 7];
  const at = new Date((Math.floor(j) - 2440588) * 86400000), intl = (c: string) => { try { return new Intl.DateTimeFormat(`en-u-ca-${c}`, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(at).replace(/ ?(ERA\d|AH|AP)\b/, ''); } catch { return 'not available here'; } };
  return ([['Weekday', week], ['Gregorian', say(fromDay(j))], ['Julian', say(fromDay(j, 'julian'))], ['Hebrew', intl('hebrew')], ['Islamic (tabular)', intl('islamic-civil')], ['Persian', intl('persian')], ['Ethiopic', intl('ethiopic')], ['Coptic', intl('coptic')], ['Maya long count', longCount(j)], ['Julian day number', String(Math.floor(j))]] as const).map(([a, b]) => `${a.padEnd(19)}${b}`).join('\n');
}
