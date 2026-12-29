// Forensic checks on a raw data table. They look for patterns that real measurements almost never have:
// a column that a seeded random generator reproduces, one column that is another in disguise, copied blocks,
// and final digits that are far from even. Every finding carries innocent explanations, because a pattern is
// a question for the author, not an accusation. Pure code; the table never leaves the machine.
import { GENERATORS, type GeneratorKind } from './generators';
import { pChi } from './statCheck';

export interface Column { name: string; values: number[]; rows: number[]; decimals: number }
export type Strength = 'strong' | 'look';
export interface DataFinding {
  kind: 'generator' | 'linear-copy' | 'partial-copy' | 'repeated-block' | 'digits';
  strength: Strength;
  columns: string[];
  title: string;
  detail: string;
  /** Rough odds of this appearing by luck, counting everything we tried. */
  chance: number | null;
  innocent: string;
  /** Spreadsheet rows (1 = first data row) that show the pattern. */
  rows?: [number, number];
}
export interface DataReport { columns: { name: string; n: number; note: string }[]; findings: DataFinding[]; seedsTried: number; generators: string[] }

// ── Table parsing ────────────────────────────────────────────────────────────
function splitLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (quoted && line[i + 1] === '"') { cur += '"'; i++; } else quoted = !quoted; }
    else if (c === sep && !quoted) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out.map(s => s.trim());
}
const NUMERIC = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;
const decimalsOf = (s: string) => {
  const m = /^[-+]?\d*\.?(\d*)(?:e([-+]?\d+))?$/i.exec(s);
  return m ? Math.max(0, m[1].length * (s.includes('.') ? 1 : 0) - Number(m[2] || 0)) : 0;
};

export function parseTable(text: string): Column[] {
  const lines = text.replace(/\r/g, '').split('\n').filter(l => l.trim());
  if (!lines.length) return [];
  const sep = ['\t', ',', ';'].map(s => [s, splitLine(lines[0], s).length] as const).sort((a, b) => b[1] - a[1])[0];
  const rows = lines.map(l => splitLine(l, sep[1] > 1 ? sep[0] : ','));
  return tableFromRows(rows);
}
export function tableFromRows(rows: string[][]): Column[] {
  if (!rows.length) return [];
  const header = rows[0].some(c => c && !NUMERIC.test(c));
  const body = header ? rows.slice(1) : rows;
  const width = Math.max(...rows.map(r => r.length));
  const cols: Column[] = [];
  for (let c = 0; c < width; c++) {
    const col: Column = { name: (header && rows[0][c]) || `Column ${c + 1}`, values: [], rows: [], decimals: 0 };
    let filled = 0;
    body.forEach((r, i) => {
      const s = r[c] ?? '';
      if (!s || /^(na|nan|null|-)$/i.test(s)) return;
      filled++;
      if (!NUMERIC.test(s)) return;
      col.values.push(Number(s)); col.rows.push(i + 1); col.decimals = Math.max(col.decimals, decimalsOf(s));
    });
    if (col.values.length >= 4 && col.values.length >= filled * 0.8) cols.push(col);
  }
  return cols;
}

// ── Helpers ──────────────────────────────────────────────────────────────────
const range = (v: ArrayLike<number>, a = 0, b = v.length) => {
  let lo = Infinity, hi = -Infinity, li = a, hiI = a;
  for (let i = a; i < b; i++) { if (v[i] < lo) { lo = v[i]; li = i; } if (v[i] > hi) { hi = v[i]; hiI = i; } }
  return { span: hi - lo, lo: li, hi: hiI };
};
const half = (c: Column) => 0.5 * 10 ** -c.decimals;
/** Rounding slack for a value: the printed half-unit plus floating point noise. */
const slack = (c: Column, span: number) => 3 * half(c) + 1e-9 * span + 1e-12;
const isCounter = (v: number[]) => v.length > 3 && v.every((x, i) => i < 2 || Math.abs((x - v[i - 1]) - (v[1] - v[0])) < 1e-9);
const odds = (p: number) => (p < 1e-15 ? 'less than 1 in a quadrillion' : p < 1e-3 ? `about 1 in ${Number((1 / p).toPrecision(1)).toLocaleString('en-US')}` : 'not negligible');

// ── 1. Generator replay ──────────────────────────────────────────────────────
export const COMMON_SEEDS = [0, 1, 42, 123, 1234, 12345, 123456, 2020, 2021, 2022, 2023, 2024, 2025, 2026, 1337, 31415, 8675309, 20250101];
const MAX_P = 1e-6;

interface Window { col: Column; start: number; len: number; tol: number; lo: number; hi: number; stride: number[] }

/** Smallest run of rows for which a chance match across every trial is still very unlikely. */
function windowFor(col: Column, start: number, trials: number, strides: number[]): Window | null {
  for (let len = 6; len <= Math.min(60, col.values.length - start); len++) {
    const r = range(col.values, start, start + len);
    if (!r.span) continue;
    const tol = slack(col, r.span);
    if (trials * 2 * Math.min(1, 4 * tol / r.span) ** (len - 2) < MAX_P) return { col, start, len, tol, lo: r.lo, hi: r.hi, stride: strides };
  }
  return null;
}

/** Does x = a + b·z hold on every row of the window, for some a and b? Anchored on the widest pair, so slack stays small. */
function fits(w: Window, z: Float64Array, off: number, stride: number): { a: number; b: number } | null {
  const x = w.col.values, s = w.start;
  const zi = z[off + (w.lo - s) * stride], zj = z[off + (w.hi - s) * stride];
  if (zi === zj) return null;
  const b = (x[w.hi] - x[w.lo]) / (zj - zi), a = x[w.lo] - b * zi;
  for (let k = 0; k < w.len; k++) if (Math.abs(a + b * z[off + k * stride] - x[s + k]) > w.tol) return null;
  return { a, b };
}

export interface ReplayOptions { maxSeed?: number; maxOffset?: number; onProgress?: (done: number) => void; generators?: GeneratorKind[] }

export function findGenerators(cols: Column[], o: ReplayOptions = {}): { findings: DataFinding[]; tested: Map<string, boolean>; seeds: number } {
  const maxSeed = o.maxSeed ?? 1000, maxOffset = o.maxOffset ?? 400, gens = o.generators ?? GENERATORS;
  const seeds = [...new Set([...COMMON_SEEDS, ...Array.from({ length: maxSeed + 1 }, (_, i) => i)])];
  const strides = cols.length > 1 ? [1, cols.length] : [1];
  const trials = seeds.length * gens.length * maxOffset * strides.length * cols.length * 2;
  const tested = new Map<string, boolean>();
  const windows: Window[] = [];
  for (const col of cols) {
    const usable = !isCounter(col.values);
    const first = usable ? windowFor(col, 0, trials, strides) : null;
    tested.set(col.name, !!first);
    if (first) windows.push(first);
    const mid = Math.floor(col.values.length / 2);
    const second = first && mid >= first.len ? windowFor(col, mid, trials, strides) : null;
    if (second) windows.push(second);
  }
  const findings: DataFinding[] = [];
  const hit = new Set<Window>();
  if (windows.length) {
    const need = maxOffset + Math.max(...windows.map(w => w.len * Math.max(...w.stride)));
    const total = seeds.length * gens.length;
    let done = 0;
    for (const g of gens) for (const seed of seeds) {
      if (++done % 500 === 0) o.onProgress?.(done / total);
      const z = g.draw(seed, need);
      for (const w of windows) {
        if (hit.has(w)) continue;
        for (const st of w.stride) {
          let m: { a: number; b: number } | null = null, off = 0;
          for (; off < maxOffset; off++) if ((m = fits(w, z, off, st))) break;
          if (!m) continue;
          hit.add(w);
          // Follow the match down the column to see how many rows the generator explains.
          const n = w.col.values.length - w.start, long = g.draw(seed, off + n * st + 1);
          let run = w.len;
          while (run < n && Math.abs(m.a + m.b * long[off + run * st] - w.col.values[w.start + run]) <= w.tol * 2) run++;
          for (const other of windows) if (other.col === w.col && other.start > w.start && other.start < w.start + run) hit.add(other);
          const r = range(w.col.values, w.start, w.start + run);
          const chance = Math.min(1, trials * Math.min(1, 4 * w.tol / r.span) ** (run - 2));
          findings.push({
            kind: 'generator', strength: 'strong', columns: [w.col.name], chance,
            rows: [w.col.rows[w.start], w.col.rows[w.start + run - 1]],
            title: `${w.col.name}: ${run} values in a row match a random generator`,
            detail: `${g.label.replace('{s}', String(seed))} gives these exact values once scaled (centre ${fmt(m.a)}, spread ${fmt(Math.abs(m.b))}${off ? `, starting at draw ${off + 1}` : ''}). Odds by luck: ${odds(chance)}.`,
            innocent: 'The file may be simulated, example or placeholder data that was labelled as measurements by mistake, or the analysis script may have written its test data over the real file. Ask for the raw instrument files.',
          });
          break;
        }
      }
      if (hit.size === windows.length) break;
    }
  }
  return { findings, tested, seeds: seeds.length };
}
const fmt = (v: number) => String(Number(v.toPrecision(4)));

// ── 2. One column hiding inside another ──────────────────────────────────────
export function findCopies(cols: Column[]): DataFinding[] {
  const out: DataFinding[] = [];
  const pairs = cols.length * (cols.length - 1) / 2;
  for (let i = 0; i < cols.length; i++) for (let j = i + 1; j < cols.length; j++) {
    const a = cols[i], b = cols[j];
    if (isCounter(a.values) || isCounter(b.values)) continue;
    const at = new Map(b.rows.map((r, k) => [r, b.values[k]]));
    const rows = a.rows.filter(r => at.has(r));
    if (rows.length < 8) continue;
    const xm = new Map(a.rows.map((r, k) => [r, a.values[k]]));
    const x = rows.map(r => xm.get(r)!), y = rows.map(r => at.get(r)!);
    const rx = range(x), ry = range(y);
    if (!rx.span || !ry.span) continue;
    const distinct = Math.min(new Set(x).size, new Set(y).size);
    if (distinct < 6) continue;

    // The whole column is a rescaled or shifted copy.
    const slope = (y[rx.hi] - y[rx.lo]) / (x[rx.hi] - x[rx.lo]), base = y[rx.lo] - slope * x[rx.lo];
    const tol = 3 * half(b) + 3 * Math.abs(slope) * half(a) + 1e-9 * ry.span;
    const pAll = pairs * Math.min(1, 4 * tol / ry.span) ** (Math.min(distinct, rows.length) - 2);
    if (slope && pAll < MAX_P && x.every((v, k) => Math.abs(base + slope * v - y[k]) <= tol)) {
      const same = Math.abs(slope - 1) < 1e-9 && Math.abs(base) <= tol;
      out.push({
        kind: 'linear-copy', strength: 'look', columns: [a.name, b.name], chance: pAll,
        title: same ? `${a.name} and ${b.name} are identical` : `${b.name} is ${a.name} rescaled`,
        detail: same ? `All ${rows.length} shared rows hold the same value.` : `All ${rows.length} rows follow ${b.name} = ${fmt(slope)} × ${a.name} ${base < 0 ? '−' : '+'} ${fmt(Math.abs(base))}, to the last printed digit.`,
        innocent: 'Often fine: a unit conversion, a normalised column or a percentage. It matters only if the two are presented as separate measurements.',
      });
      continue;
    }

    // A run of rows share one exact difference or ratio, the rest were changed.
    for (const mode of ['difference', 'ratio'] as const) {
      const groups = new Map<string, number>();
      const digits = Math.max(a.decimals, b.decimals);
      const key = (k: number) => (mode === 'difference' ? (y[k] - x[k]).toFixed(digits) : x[k] ? (y[k] / x[k]).toPrecision(5) : '');
      if (mode === 'ratio' && digits < 3 && ry.span / half(b) < 2e4) continue; // too coarse for exact ratios to mean anything
      const seen = new Set<string>();
      rows.forEach((_, k) => { const g = key(k), pt = `${x[k]}|${y[k]}`; if (g && !seen.has(pt)) { seen.add(pt); groups.set(g, (groups.get(g) || 0) + 1); } });
      const [g, count] = [...groups].sort((p, q) => q[1] - p[1])[0] ?? ['', 0];
      const n = seen.size, cell = Math.min(1, 4 * 10 ** -digits / Math.min(rx.span, ry.span));
      const expected = mode === 'difference' ? cell : 1e-3;
      // Union bound over which rows and which value could have matched.
      const lp = Math.log(pairs * 2 * n) + lnChoose(n, count) + (count - 1) * Math.log(expected);
      if (count < 6 || count < n * 0.3 || lp > Math.log(MAX_P)) continue;
      const what = mode === 'difference' ? (Number(g) === 0 ? 'hold exactly the same value' : `differ by exactly ${Number(g)}`) : `have exactly the same ratio, ${Number(g)}`;
      out.push({
        kind: 'partial-copy', strength: 'strong', columns: [a.name, b.name], chance: Math.exp(lp),
        title: `${count} of ${n} rows match between ${a.name} and ${b.name}`,
        detail: `${count} rows ${what}, while the others do not. Odds by luck: ${odds(Math.exp(lp))}.`,
        innocent: 'Shared controls, values carried forward for missing visits, or a paste slip can do this. The author should say which rows were measured separately.',
      });
      break;
    }
  }
  return out;
}
const lnChoose = (n: number, k: number) => { let s = 0; for (let i = 1; i <= k; i++) s += Math.log((n - k + i) / i); return s; };

// ── 3. Copied blocks ─────────────────────────────────────────────────────────
export function findBlocks(cols: Column[]): DataFinding[] {
  const out: DataFinding[] = [];
  const LEN = 5;
  const total = cols.reduce((n, c) => n + c.values.length, 0);
  for (let ci = 0; ci < cols.length; ci++) for (let cj = ci; cj < cols.length; cj++) {
    const a = cols[ci], b = cols[cj];
    if (isCounter(a.values) || isCounter(b.values)) continue;
    const index = new Map<string, number>();
    for (let i = 0; i + LEN <= a.values.length; i++) { const k = a.values.slice(i, i + LEN).join('|'); if (!index.has(k)) index.set(k, i); }
    let best = { len: 0, i: 0, j: 0 };
    for (let j = 0; j + LEN <= b.values.length; j++) {
      const i = index.get(b.values.slice(j, j + LEN).join('|'));
      if (i === undefined || (ci === cj && j - i < LEN)) continue;
      if (ci !== cj && a.rows[i] === b.rows[j]) continue; // same rows: findCopies covers it
      let len = LEN;
      while (i + len < a.values.length && j + len < b.values.length && (ci !== cj || i + len < j) && a.values[i + len] === b.values[j + len]) len++;
      if (new Set(b.values.slice(j, j + len)).size >= LEN && len > best.len) best = { len, i, j };
    }
    if (!best.len) continue;
    const freq = new Map<number, number>();
    b.values.forEach(v => freq.set(v, (freq.get(v) || 0) + 1));
    let lp = 2 * Math.log(total);
    for (let k = 0; k < best.len; k++) lp += Math.log(Math.max(freq.get(b.values[best.j + k])! - 1, 1) / b.values.length);
    if (lp > Math.log(MAX_P)) continue;
    const at = (c: Column, s: number) => `rows ${c.rows[s]}–${c.rows[s + best.len - 1]}`;
    out.push({
      kind: 'repeated-block', strength: 'strong', columns: ci === cj ? [a.name] : [a.name, b.name], chance: Math.exp(lp),
      rows: [b.rows[best.j], b.rows[best.j + best.len - 1]],
      title: `${best.len} values repeat in the same order`,
      detail: `${a.name} ${at(a, best.i)} are the same as ${b.name} ${at(b, best.j)}. Odds by luck: ${odds(Math.exp(lp))}.`,
      innocent: 'Most often a copy and paste slip, or repeated measurements of the same samples listed twice.',
    });
  }
  return out;
}

// ── 4. Last digits ───────────────────────────────────────────────────────────
export function findDigits(cols: Column[]): DataFinding[] {
  const out: DataFinding[] = [];
  for (const c of cols) {
    // Needs many values that vary over several hundred steps of the last digit, or the digit isn't expected to be even.
    if (c.values.length < 100 || c.decimals > 9 || range(c.values).span / (2 * half(c)) < 300) continue;
    const counts = new Array(10).fill(0);
    c.values.forEach(v => counts[Math.round(Math.abs(v) * 10 ** c.decimals) % 10]++);
    const e = c.values.length / 10, chi = counts.reduce((s, k) => s + (k - e) ** 2 / e, 0);
    const p = Math.min(1, pChi(chi, 9) * cols.length);
    if (p > 1e-5) continue;
    const top = counts.map((k, d) => [d, k] as const).sort((x, y) => y[1] - x[1])[0];
    out.push({
      kind: 'digits', strength: 'look', columns: [c.name], chance: p,
      title: `${c.name}: uneven last digits`,
      detail: `Final digits of fine measurements are normally spread evenly. Here ${top[0]} ends ${Math.round(top[1] / c.values.length * 100)}% of values (10% expected).`,
      innocent: 'Instruments that step by 2 or 5, people rounding when they read a dial, and unit conversions all cause this.',
    });
  }
  return out;
}

export function checkTable(cols: Column[], o: ReplayOptions = {}): DataReport {
  const g = findGenerators(cols, o);
  return {
    columns: cols.map(c => ({ name: c.name, n: c.values.length, note: isCounter(c.values) ? 'Looks like a row counter, skipped' : g.tested.get(c.name) ? 'Checked' : 'Too few or too coarse values for the generator check' })),
    findings: [...g.findings, ...findCopies(cols), ...findBlocks(cols), ...findDigits(cols)].sort((a, b) => Number(a.strength === 'look') - Number(b.strength === 'look')),
    seedsTried: g.seeds, generators: (o.generators ?? GENERATORS).map(x => x.id),
  };
}
