// Arithmetic checks on reported statistics. A p-value is fully determined by its test statistic and degrees of
// freedom, so it can be recomputed (the statcheck idea); a mean of whole numbers can only take certain values
// for a given sample size (the GRIM test). An inconsistency is usually a typo. It is never proof of anything more.

// ── Distribution tails ───────────────────────────────────────────────────────
function lnGamma(x: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x, s = 1.000000000190015;
  const t = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  for (const k of c) s += k / ++y;
  return -t + Math.log(2.5066282746310005 * s / x);
}
function betaInc(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  const cf = (p: number, q: number, z: number) => {
    const tiny = 1e-300;
    let c = 1, d = 1 - (p + q) * z / (p + 1);
    if (Math.abs(d) < tiny) d = tiny;
    d = 1 / d;
    let h = d;
    for (let m = 1; m <= 500; m++) {
      let k = m * (q - m) * z / ((p + 2 * m - 1) * (p + 2 * m));
      d = 1 / (Math.abs(1 + k * d) < tiny ? tiny : 1 + k * d); c = Math.abs(1 + k / c) < tiny ? tiny : 1 + k / c; h *= d * c;
      k = -(p + m) * (p + q + m) * z / ((p + 2 * m) * (p + 2 * m + 1));
      d = 1 / (Math.abs(1 + k * d) < tiny ? tiny : 1 + k * d); c = Math.abs(1 + k / c) < tiny ? tiny : 1 + k / c;
      const del = d * c; h *= del;
      if (Math.abs(del - 1) < 1e-12) break;
    }
    return h;
  };
  return x < (a + 1) / (a + b + 2) ? front * cf(a, b, x) / a : 1 - front * cf(b, a, 1 - x) / b;
}
function gammaQ(a: number, x: number): number {
  if (x <= 0) return 1;
  const g = Math.exp(-x + a * Math.log(x) - lnGamma(a));
  if (x < a + 1) {
    let ap = a, sum = 1 / a, del = sum;
    for (let i = 0; i < 1000; i++) { del *= x / ++ap; sum += del; if (del < sum * 1e-13) break; }
    return 1 - sum * g;
  }
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 1000; i++) {
    const an = -i * (i - a);
    b += 2; d = 1 / (an * d + b || 1e-300); c = b + an / c || 1e-300;
    const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-13) break;
  }
  return g * h;
}
/** Two-tailed p for t; upper tail for F and chi-square; two-tailed for z. */
export const pT = (t: number, df: number) => betaInc(df / 2, 0.5, df / (df + t * t));
export const pF = (f: number, d1: number, d2: number) => (f <= 0 ? 1 : betaInc(d2 / 2, d1 / 2, d2 / (d2 + d1 * f)));
export const pChi = (x: number, df: number) => gammaQ(df / 2, x / 2);
export const pZ = (z: number) => gammaQ(0.5, z * z / 2);
export const pR = (r: number, df: number) => (Math.abs(r) >= 1 ? 0 : pT(r * Math.sqrt(df / (1 - r * r)), df));

// ── Reported results in text ─────────────────────────────────────────────────
export type StatVerdict = 'consistent' | 'one-tailed' | 'inconsistent' | 'changes-conclusion';
export interface StatResult { raw: string; test: string; reported: string; computed: number; low: number; high: number; verdict: StatVerdict }

const NUM = '[-−–]?\\s*\\d*\\.?\\d+(?:e[-+]?\\d+)?';
const P = `p\\s*(<=|>=|[=<>≤≥])\\s*(\\d*\\.\\d+(?:\\s*[x×]\\s*10\\s*\\^?\\s*[-−–]\\s*\\d+|e[-−–]\\d+)?)`;
const RE = new RegExp(`(?:\\b(t|r|F|z)|(χ2|χ²|χ\\^2|chi2|chi-?squared?|X2|X²))\\s*(?:\\(\\s*(\\d+(?:\\.\\d+)?)\\s*(?:,\\s*(?:N\\s*=\\s*)?(\\d+(?:\\.\\d+)?))?\\s*\\))?\\s*=\\s*(${NUM})\\s*[,;]?\\s*\\(?\\s*${P}`, 'gi');

const num = (s: string) => Number(s.replace(/\s/g, '').replace(/[−–]/g, '-').replace(/[x×]10\^?/, 'e'));
const decimals = (s: string) => (/\.(\d+)/.exec(s)?.[1].length ?? 0);

/** Half a unit in the last printed digit of a p-value, including scientific notation. */
function pHalf(s: string): number {
  const exp = /(?:10\s*\^?\s*|e)([-−–]\s*\d+)/i.exec(s);
  return 0.5 * 10 ** (-decimals(s) + (exp ? num(exp[1]) : 0));
}

export function checkStatistics(text: string): StatResult[] {
  const out: StatResult[] = [];
  for (const m of text.replace(/\s+/g, ' ').matchAll(RE)) {
    const kind = m[2] ? 'chi' : m[1] === 'F' || m[1] === 'f' ? 'F' : m[1].toLowerCase();
    const a = m[3] ? Number(m[3]) : NaN, b = m[4] ? Number(m[4]) : NaN;
    const value = Math.abs(num(m[5])), h = 0.5 * 10 ** -decimals(m[5]);
    const p = (v: number): number =>
      kind === 't' ? pT(v, a) : kind === 'r' ? pR(Math.min(v, 1), a) : kind === 'F' ? pF(v, a, b) : kind === 'chi' ? pChi(v, a) : pZ(v);
    if (kind === 'F' ? !(a > 0 && b > 0) : kind !== 'z' && !(a > 0)) continue;
    const computed = p(value);
    if (!Number.isFinite(computed)) continue;
    const high = p(Math.max(0, value - h)), low = p(value + h);
    const op = m[6].replace('<=', '≤').replace('>=', '≥'), rep = num(m[7]), ph = pHalf(m[7]);
    const fits = (scale: number) => {
      const lo = low * scale, hi = high * scale;
      if (op === '=') return hi >= rep - ph - 1e-12 && lo <= rep + ph + 1e-12;
      return op === '<' || op === '≤' ? lo <= rep : hi >= rep;
    };
    const reportedSig = op === '=' ? rep <= 0.05 : (op === '<' || op === '≤') ? (rep <= 0.05 ? true : null) : (rep >= 0.05 ? false : null);
    const verdict: StatVerdict = fits(1) ? 'consistent'
      : (kind === 't' || kind === 'z' || kind === 'r') && fits(0.5) ? 'one-tailed'
        : reportedSig !== null && (reportedSig ? low > 0.05 : high < 0.05) ? 'changes-conclusion' : 'inconsistent';
    out.push({ raw: m[0].trim(), test: kind === 'chi' ? 'χ²' : kind, reported: `p ${op} ${m[7]}`, computed, low, high, verdict });
  }
  return out;
}

export interface GrimResult { possible: boolean; testable: boolean; nearest: [number, number] }
/** Can this mean come from `n` whole-number answers (averaged over `items` questions)? */
export function grim(mean: string, n: number, items = 1): GrimResult {
  const d = decimals(mean), m = Number(mean), cells = n * items;
  if (!(cells > 0) || !Number.isFinite(m)) return { possible: true, testable: false, nearest: [NaN, NaN] };
  const h = 0.5 * 10 ** -d + 1e-9;
  const lo = Math.floor(m * cells + 1e-9) / cells, hi = Math.ceil(m * cells - 1e-9) / cells;
  return { possible: Math.abs(lo - m) <= h || Math.abs(hi - m) <= h, testable: cells < 10 ** d, nearest: [lo, hi] };
}
