// rich — typed numbers for the sheet engine: Money, Quantity (units) and Uncertain (± σ).
//
// Money keeps an exact integer count of minor units (cents, yen, fils) plus an ISO 4217 code,
// so =A1*3 on $0.10 is exactly $0.30 and a total never drifts by a cent. Mixing currencies
// without a rate is #CURRENCY!; a plain number joins the money's currency (=A1+10 adds $10).
//
// Quantity is a value in a unit ("9.81 m/s^2"). Units carry SI dimensions, so adding metres to
// seconds is #UNIT!, multiplying combines units, and adding feet to metres converts. A result
// with no dimensions left becomes a plain number.
//
// Uncertain is a value with a standard uncertainty ("1.20 ± 0.05"), propagated to first order
// for independent inputs (the GUM rules): sums add σ in quadrature, products add relative σ in
// quadrature, powers scale relative σ by the exponent.
//
// Every other function sees the plain number (Rich.num()), so nothing that predates these types
// breaks; SUM / AVERAGE / MIN / MAX keep the type when the inputs agree (functions/rich.ts).

import { CellError, ERR, Rich, registerRichReviver, type Scalar, type StoredRich } from './values';

// ── Currencies ───────────────────────────────────────────────────────────────

const ZERO_DIGIT = new Set(['JPY', 'KRW', 'VND', 'CLP', 'ISK', 'UGX', 'XAF', 'XOF', 'PYG', 'RWF', 'KMF', 'GNF', 'VUV', 'XPF', 'BIF', 'DJF']);
const THREE_DIGIT = new Set(['BHD', 'KWD', 'OMR', 'JOD', 'TND', 'IQD', 'LYD']);
const SYMBOLS: Record<string, string> = {
  USD: '$', EUR: '€', GBP: '£', JPY: '¥', CNY: 'CN¥', INR: '₹', KRW: '₩', NGN: '₦', GHS: 'GH₵', KES: 'KSh', ZAR: 'R',
  BRL: 'R$', CAD: 'CA$', AUD: 'A$', NZD: 'NZ$', MXN: 'MX$', CHF: 'CHF ', HKD: 'HK$', SGD: 'S$', PHP: '₱', ILS: '₪',
  TRY: '₺', UAH: '₴', PLN: 'zł ', SEK: 'kr ', NOK: 'kr ', DKK: 'kr ', RUB: '₽', THB: '฿', VND: '₫', EGP: 'E£', JMD: 'J$', HTG: 'G ',
};
/** Codes accepted when typing "12.50 EUR" (a typo shouldn't silently become money). */
export const KNOWN_CURRENCIES = new Set([
  ...Object.keys(SYMBOLS), ...ZERO_DIGIT, ...THREE_DIGIT,
  'AED', 'SAR', 'QAR', 'PKR', 'BDT', 'LKR', 'NPR', 'IDR', 'MYR', 'TWD', 'COP', 'PEN', 'ARS', 'UYU', 'BOB', 'DOP', 'TTD', 'BBD', 'BSD',
  'XCD', 'ETB', 'TZS', 'ZMW', 'MAD', 'DZD', 'CZK', 'HUF', 'RON', 'BGN', 'RSD', 'ISK', 'GEL', 'AMD', 'KZT', 'UZS', 'MNT', 'LBP', 'SDG', 'CDF',
]);
export const minorDigits = (cur: string) => (ZERO_DIGIT.has(cur) ? 0 : THREE_DIGIT.has(cur) ? 3 : 2);
const scale = (cur: string) => 10 ** minorDigits(cur);

/** Round half away from zero (Excel's ROUND), after trimming binary noise. */
function roundMinor(x: number): number {
  const t = Number(x.toPrecision(15));
  return Math.sign(t) * Math.round(Math.abs(t));
}

function groupDigits(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export class Money extends Rich {
  readonly kind = 'money' as const;
  /** Exact amount in minor units (cents). */
  constructor(readonly minor: number, readonly cur: string) { super(); }
  static of(amount: number, cur: string): Money | CellError {
    const c = cur.toUpperCase();
    const m = roundMinor(amount * scale(c));
    return Number.isSafeInteger(m) ? new Money(m, c) : ERR.NUM;
  }
  num() { return this.minor / scale(this.cur); }
  text() {
    const d = minorDigits(this.cur);
    const abs = Math.abs(this.minor);
    const s = scale(this.cur);
    const int = Math.floor(abs / s), frac = abs % s;
    const body = groupDigits(String(int)) + (d ? '.' + String(frac).padStart(d, '0') : '');
    const sym = SYMBOLS[this.cur];
    const signed = this.minor < 0 ? '-' : '';
    return sym ? `${signed}${sym}${body}` : `${signed}${body} ${this.cur}`;
  }
  stored(): StoredRich { return { $: 'money', a: this.minor, c: this.cur }; }
}

// ── Units ────────────────────────────────────────────────────────────────────

/** Exponents of the SI base dimensions: m, kg, s, A, K, mol, cd. */
type Dims = [number, number, number, number, number, number, number];
const D = (m = 0, kg = 0, s = 0, A = 0, K = 0, mol = 0, cd = 0): Dims => [m, kg, s, A, K, mol, cd];
interface UnitDef { f: number; d: Dims; prefix?: boolean; offset?: number }

const BASE: Record<string, UnitDef> = {
  // SI base (g so that kg is k+g)
  m: { f: 1, d: D(1), prefix: true }, g: { f: 1e-3, d: D(0, 1), prefix: true }, s: { f: 1, d: D(0, 0, 1), prefix: true },
  A: { f: 1, d: D(0, 0, 0, 1), prefix: true }, K: { f: 1, d: D(0, 0, 0, 0, 1), prefix: true }, mol: { f: 1, d: D(0, 0, 0, 0, 0, 1), prefix: true },
  cd: { f: 1, d: D(0, 0, 0, 0, 0, 0, 1), prefix: true },
  // SI derived
  N: { f: 1, d: D(1, 1, -2), prefix: true }, J: { f: 1, d: D(2, 1, -2), prefix: true }, W: { f: 1, d: D(2, 1, -3), prefix: true },
  Pa: { f: 1, d: D(-1, 1, -2), prefix: true }, Hz: { f: 1, d: D(0, 0, -1), prefix: true }, C: { f: 1, d: D(0, 0, 1, 1), prefix: true },
  V: { f: 1, d: D(2, 1, -3, -1), prefix: true }, ohm: { f: 1, d: D(2, 1, -3, -2), prefix: true }, 'Ω': { f: 1, d: D(2, 1, -3, -2), prefix: true },
  F: { f: 1, d: D(-2, -1, 4, 2), prefix: true }, H: { f: 1, d: D(2, 1, -2, -2), prefix: true }, T: { f: 1, d: D(0, 1, -2, -1), prefix: true },
  Wb: { f: 1, d: D(2, 1, -2, -1), prefix: true }, S: { f: 1, d: D(-2, -1, 3, 2), prefix: true }, lm: { f: 1, d: D(0, 0, 0, 0, 0, 0, 1) },
  lx: { f: 1, d: D(-2, 0, 0, 0, 0, 0, 1) }, Gy: { f: 1, d: D(2, 0, -2), prefix: true }, Sv: { f: 1, d: D(2, 0, -2), prefix: true },
  kat: { f: 1, d: D(0, 0, -1, 0, 0, 1) },
  // Accepted with SI
  L: { f: 1e-3, d: D(3), prefix: true }, l: { f: 1e-3, d: D(3), prefix: true }, t: { f: 1000, d: D(0, 1) },
  min: { f: 60, d: D(0, 0, 1) }, h: { f: 3600, d: D(0, 0, 1) }, hr: { f: 3600, d: D(0, 0, 1) }, d: { f: 86400, d: D(0, 0, 1) },
  day: { f: 86400, d: D(0, 0, 1) }, wk: { f: 604800, d: D(0, 0, 1) }, yr: { f: 31557600, d: D(0, 0, 1) },
  eV: { f: 1.602176634e-19, d: D(2, 1, -2), prefix: true }, Wh: { f: 3600, d: D(2, 1, -3 + 1), prefix: true },
  bar: { f: 1e5, d: D(-1, 1, -2), prefix: true }, atm: { f: 101325, d: D(-1, 1, -2) }, mmHg: { f: 133.322387415, d: D(-1, 1, -2) },
  ha: { f: 1e4, d: D(2) }, Da: { f: 1.66053906660e-27, d: D(0, 1), prefix: true }, u: { f: 1.66053906660e-27, d: D(0, 1) },
  au: { f: 149597870700, d: D(1) }, ly: { f: 9.4607304725808e15, d: D(1) }, pc: { f: 3.0856775814913673e16, d: D(1), prefix: true },
  rad: { f: 1, d: D() }, deg: { f: Math.PI / 180, d: D() }, '°': { f: Math.PI / 180, d: D() }, sr: { f: 1, d: D() },
  cal: { f: 4.184, d: D(2, 1, -2), prefix: true }, Cal: { f: 4184, d: D(2, 1, -2) },
  // US customary / imperial
  in: { f: 0.0254, d: D(1) }, ft: { f: 0.3048, d: D(1) }, yd: { f: 0.9144, d: D(1) }, mi: { f: 1609.344, d: D(1) }, nmi: { f: 1852, d: D(1) },
  lb: { f: 0.45359237, d: D(0, 1) }, oz: { f: 0.028349523125, d: D(0, 1) }, ton: { f: 907.18474, d: D(0, 1) }, st: { f: 6.35029318, d: D(0, 1) },
  lbf: { f: 4.4482216152605, d: D(1, 1, -2) }, psi: { f: 6894.757293168, d: D(-1, 1, -2) }, hp: { f: 745.69987158227, d: D(2, 1, -3) },
  gal: { f: 3.785411784e-3, d: D(3) }, qt: { f: 9.46352946e-4, d: D(3) }, pt: { f: 4.73176473e-4, d: D(3) }, cup: { f: 2.365882365e-4, d: D(3) },
  floz: { f: 2.95735295625e-5, d: D(3) }, tbsp: { f: 1.478676478125e-5, d: D(3) }, tsp: { f: 4.92892159375e-6, d: D(3) },
  acre: { f: 4046.8564224, d: D(2) }, mph: { f: 0.44704, d: D(1, 0, -1) }, kn: { f: 1852 / 3600, d: D(1, 0, -1) }, BTU: { f: 1055.05585262, d: D(2, 1, -2) },
  // Information
  bit: { f: 1, d: D(), prefix: true }, B: { f: 8, d: D(), prefix: true },
  // Temperatures with an offset: conversion only (degC → K adds 273.15).
  degC: { f: 1, d: D(0, 0, 0, 0, 1), offset: 273.15 }, '°C': { f: 1, d: D(0, 0, 0, 0, 1), offset: 273.15 },
  degF: { f: 5 / 9, d: D(0, 0, 0, 0, 1), offset: 459.67 * 5 / 9 }, '°F': { f: 5 / 9, d: D(0, 0, 0, 0, 1), offset: 459.67 * 5 / 9 },
};
// Wh was written oddly above for clarity of the -3+1; keep the table honest:
BASE.Wh = { f: 3600, d: D(2, 1, -2), prefix: true };

const PREFIX: Record<string, number> = {
  Y: 1e24, Z: 1e21, E: 1e18, P: 1e15, T: 1e12, G: 1e9, M: 1e6, k: 1e3, h: 1e2, da: 1e1,
  d: 1e-1, c: 1e-2, m: 1e-3, u: 1e-6, 'µ': 1e-6, 'μ': 1e-6, n: 1e-9, p: 1e-12, f: 1e-15, a: 1e-18, z: 1e-21, y: 1e-24,
  Ki: 1024, Mi: 1024 ** 2, Gi: 1024 ** 3, Ti: 1024 ** 4,
};

function lookupSymbol(sym: string): UnitDef | null {
  if (BASE[sym]) return BASE[sym];
  for (const p of Object.keys(PREFIX).sort((a, b) => b.length - a.length)) {
    if (!sym.startsWith(p) || sym.length === p.length) continue;
    const u = BASE[sym.slice(p.length)];
    if (u?.prefix) return { f: PREFIX[p] * u.f, d: u.d };
  }
  return null;
}

/** A unit expression as symbol → exponent ("kg*m/s^2" → {kg:1, m:1, s:-2}). */
export class Unit {
  constructor(readonly terms: [string, number][], readonly factor: number, readonly dims: Dims, readonly offset = 0) {}
  get dimensionless() { return this.dims.every(x => x === 0); }
  sameDims(o: Unit) { return this.dims.every((x, i) => x === o.dims[i]); }
  text(): string {
    const num = this.terms.filter(([, e]) => e > 0), den = this.terms.filter(([, e]) => e < 0);
    const t = (s: string, e: number) => (e === 1 ? s : `${s}^${e}`);
    const n = num.map(([s, e]) => t(s, e)).join('*') || (den.length ? '1' : '');
    if (!den.length) return n;
    const d = den.map(([s, e]) => t(s, -e));
    return `${n}/${d.length > 1 ? d.join('/') : d[0]}`;
  }
  static fromTerms(terms: [string, number][]): Unit | null {
    let f = 1; const d: Dims = D(); let offset = 0;
    const clean = terms.filter(([, e]) => e !== 0);
    for (const [sym, e] of clean) {
      const u = lookupSymbol(sym); if (!u) return null;
      if (u.offset) { if (clean.length !== 1 || e !== 1) return null; offset = u.offset; }
      f *= u.f ** e;
      for (let i = 0; i < 7; i++) d[i] += u.d[i] * e;
    }
    return new Unit(clean, f, d, offset);
  }
  mul(o: Unit, sign = 1): Unit | null {
    if (this.offset || o.offset) return null;
    const m = new Map(this.terms);
    for (const [s, e] of o.terms) m.set(s, (m.get(s) ?? 0) + sign * e);
    return Unit.fromTerms([...m]);
  }
  pow(n: number): Unit | null {
    if (this.offset) return null;
    const terms: [string, number][] = this.terms.map(([s, e]) => [s, e * n]);
    if (terms.some(([, e]) => !Number.isInteger(Math.round(e * 1e9) / 1e9) || Math.abs(e - Math.round(e)) > 1e-9)) return null;
    return Unit.fromTerms(terms.map(([s, e]) => [s, Math.round(e)]));
  }
}

const unitCache = new Map<string, Unit | null>();
const SUP: Record<string, string> = { '²': '^2', '³': '^3', '¹': '^1', '⁴': '^4', '⁻': '^-' };

/** Parse "m/s^2", "kg*m^2/s^2", "N·m", "km/h", "µF", "°C". Null when any symbol is unknown. */
export function parseUnit(text: string): Unit | null {
  const key = text.trim();
  if (unitCache.has(key)) return unitCache.get(key)!;
  let s = key.replace(/[²³¹⁴]/g, ch => SUP[ch]).replace(/⁻\^?/g, '^-').replace(/[·⋅×]/g, '*').replace(/\s*\*\s*/g, '*').replace(/\s*\/\s*/g, '/');
  if (!s || s.length > 60) { unitCache.set(key, null); return null; }
  s = s.replace(/\s+/g, '*');
  const terms = new Map<string, number>();
  const parts = s.split('/');
  let ok = true;
  parts.forEach((part, pi) => {
    if (!part) { ok = false; return; }
    for (const piece of part.split('*')) {
      if (!piece) { ok = false; return; }
      if (pi > 0 && piece === '1') continue;
      if (pi === 0 && piece === '1' && parts.length > 1) continue;
      const m = /^([A-Za-zµμΩ°]+)(?:\^(-?\d+))?$/.exec(piece);
      if (!m || !lookupSymbol(m[1])) { ok = false; return; }
      const e = (m[2] ? Number(m[2]) : 1) * (pi > 0 ? -1 : 1);
      terms.set(m[1], (terms.get(m[1]) ?? 0) + e);
    }
  });
  const u = ok && terms.size ? Unit.fromTerms([...terms]) : null;
  unitCache.set(key, u);
  return u;
}

export class Quantity extends Rich {
  readonly kind = 'qty' as const;
  constructor(readonly value: number, readonly unit: Unit) { super(); }
  num() { return this.value; }
  /** Value in SI base units (absolute temperatures include the offset). */
  si() { return this.value * this.unit.factor + this.unit.offset; }
  text() { return `${fmtNum(this.value)} ${this.unit.text()}`; }
  stored(): StoredRich { return { $: 'qty', v: this.value, u: this.unit.text() }; }
  to(u: Unit): Quantity | CellError {
    if (!this.unit.sameDims(u)) return ERR.UNIT;
    return new Quantity((this.si() - u.offset) / u.factor, u);
  }
}

/** A quantity, or a plain number when no dimensions remain (m/m, s*Hz). */
function quantityOrNumber(value: number, u: Unit): Scalar {
  if (!Number.isFinite(value)) return ERR.NUM;
  if (u.dimensionless && !u.terms.some(([s]) => ['rad', 'deg', '°', 'sr', 'bit', 'B'].includes(s.replace(/^(da|[YZEPTGMkhdcmuµμnpfazy]|Ki|Mi|Gi|Ti)/, '')))) return value * u.factor;
  return new Quantity(value, u);
}

// ── Uncertainty ──────────────────────────────────────────────────────────────

export class Uncertain extends Rich {
  readonly kind = 'unc' as const;
  constructor(readonly value: number, readonly sigma: number) { super(); }
  num() { return this.value; }
  text() {
    const s = Math.abs(this.sigma);
    if (!s || !Number.isFinite(s)) return `${fmtNum(this.value)} ± ${fmtNum(s)}`;
    // Two significant figures of σ; the value to the same decimal place.
    const place = Math.floor(Math.log10(s)) - 1;
    const dec = Math.max(0, -place);
    const r = (x: number) => (dec > 0 ? x.toFixed(Math.min(dec, 15)) : String(Math.round(x / 10 ** place) * 10 ** place));
    return `${r(this.value)} ± ${r(s)}`;
  }
  stored(): StoredRich { return { $: 'unc', v: this.value, s: this.sigma }; }
}

function fmtNum(x: number): string {
  if (!Number.isFinite(x)) return String(x);
  if (x !== 0 && (Math.abs(x) >= 1e15 || Math.abs(x) < 1e-6)) return x.toExponential(6).replace(/\.?0+e/, 'e');
  return String(Number(x.toPrecision(12)));
}

// ── Operators ────────────────────────────────────────────────────────────────

type Num = number;
const unc = (v: Num, s: Num): Scalar => (Number.isFinite(v) && Number.isFinite(s) ? new Uncertain(v, Math.abs(s)) : ERR.NUM);

/**
 * Arithmetic with at least one rich operand. `toNum` turns the other operand into a number
 * (blank → 0, "3" → 3, TRUE → 1) or an error.
 */
export function richBinary(op: string, x: Scalar, y: Scalar, toNum: (v: Scalar) => number | CellError): Scalar {
  if (x instanceof CellError) return x;
  if (y instanceof CellError) return y;
  const X = x instanceof Rich ? x : null, Y = y instanceof Rich ? y : null;
  if (X && Y && X.kind !== Y.kind) return ERR.VALUE;
  const kind = (X ?? Y)!.kind;
  if (kind === 'money') return moneyBin(op, x, y, toNum);
  if (kind === 'qty') return qtyBin(op, x, y, toNum);
  return uncBin(op, x, y, toNum);
}

function moneyBin(op: string, x: Scalar, y: Scalar, toNum: (v: Scalar) => number | CellError): Scalar {
  const mx = x instanceof Money ? x : null, my = y instanceof Money ? y : null;
  if (mx && my && mx.cur !== my.cur && (op === '+' || op === '-' || op === '/')) return ERR.CURRENCY;
  const cur = (mx ?? my)!.cur;
  const k = scale(cur);
  const num = (v: Scalar, m: Money | null) => (m ? m.minor / k : toNum(v));
  const a = num(x, mx), b = num(y, my);
  if (a instanceof CellError) return a;
  if (b instanceof CellError) return b;
  switch (op) {
    case '+': return mx && my ? safeMoney(mx.minor + my.minor, cur) : Money.of(a + b, cur);
    case '-': return mx && my ? safeMoney(mx.minor - my.minor, cur) : Money.of(a - b, cur);
    case '*': return mx && my ? ERR.VALUE : Money.of(a * b, cur);
    case '/':
      if (b === 0) return ERR.DIV0;
      if (mx && my) return a / b;          // ratio of two amounts is a plain number
      if (!mx) return ERR.VALUE;           // 10 / $2 has no meaning
      return Money.of(a / b, cur);
    default: return ERR.VALUE;
  }
}
const safeMoney = (minor: number, cur: string): Scalar => (Number.isSafeInteger(minor) ? new Money(minor, cur) : ERR.NUM);

function qtyBin(op: string, x: Scalar, y: Scalar, toNum: (v: Scalar) => number | CellError): Scalar {
  const qx = x instanceof Quantity ? x : null, qy = y instanceof Quantity ? y : null;
  if (op === '+' || op === '-') {
    if (!qx || !qy) {
      // A bare number only adds to a dimensionless quantity.
      return ERR.UNIT;
    }
    if (!qx.unit.sameDims(qy.unit)) return ERR.UNIT;
    if (qx.unit.offset || qy.unit.offset) {
      if (qx.unit.text() !== qy.unit.text()) return ERR.UNIT;
      return new Quantity(op === '+' ? qx.value + qy.value : qx.value - qy.value, qx.unit);
    }
    const yv = qy.value * qy.unit.factor / qx.unit.factor;
    const v = op === '+' ? qx.value + yv : qx.value - yv;
    return Number.isFinite(v) ? new Quantity(v, qx.unit) : ERR.NUM;
  }
  if (op === '*' || op === '/') {
    if (qx && qy) {
      const u = qx.unit.mul(qy.unit, op === '*' ? 1 : -1); if (!u) return ERR.UNIT;
      if (op === '/' && qy.value === 0) return ERR.DIV0;
      // Same symbols cancel exactly; different symbols of one dimension (km/m) leave a factor.
      return quantityOrNumber(op === '*' ? qx.value * qy.value : qx.value / qy.value, u);
    }
    const n = toNum(qx ? y : x); if (n instanceof CellError) return n;
    const q = (qx ?? qy)!;
    if (q.unit.offset) return ERR.UNIT;
    if (op === '*') return new Quantity(q.value * n, q.unit);
    if (qx) return n === 0 ? ERR.DIV0 : new Quantity(q.value / n, q.unit);
    const u = Unit.fromTerms(q.unit.terms.map(([s, e]) => [s, -e])); if (!u) return ERR.UNIT;
    return q.value === 0 ? ERR.DIV0 : new Quantity(n / q.value, u);
  }
  if (op === '^') {
    if (!qx || qy) return ERR.UNIT;
    const n = toNum(y); if (n instanceof CellError) return n;
    const u = qx.unit.pow(n); if (!u) return ERR.UNIT;
    return quantityOrNumber(qx.value ** n, u);
  }
  return ERR.VALUE;
}

function uncBin(op: string, x: Scalar, y: Scalar, toNum: (v: Scalar) => number | CellError): Scalar {
  const ux = x instanceof Uncertain ? x : null, uy = y instanceof Uncertain ? y : null;
  const a = ux ? ux.value : toNum(x), b = uy ? uy.value : toNum(y);
  if (a instanceof CellError) return a;
  if (b instanceof CellError) return b;
  const sa = ux?.sigma ?? 0, sb = uy?.sigma ?? 0;
  switch (op) {
    case '+': return unc(a + b, Math.hypot(sa, sb));
    case '-': return unc(a - b, Math.hypot(sa, sb));
    case '*': return unc(a * b, Math.hypot(sa * b, sb * a));
    case '/': if (b === 0) return ERR.DIV0; return unc(a / b, Math.hypot(sa / b, (sb * a) / (b * b)));
    case '^': {
      if (uy) {
        if (a <= 0) return ERR.NUM;
        const r = a ** b;
        return unc(r, Math.hypot(sa * b * a ** (b - 1), sb * r * Math.log(a)));
      }
      return unc(a ** b, Math.abs(b * a ** (b - 1)) * sa);
    }
    default: return ERR.VALUE;
  }
}

export function richNegate(v: Rich): Scalar {
  if (v instanceof Money) return new Money(-v.minor, v.cur);
  if (v instanceof Quantity) return v.unit.offset ? ERR.UNIT : new Quantity(-v.value, v.unit);
  if (v instanceof Uncertain) return new Uncertain(-v.value, v.sigma);
  return ERR.VALUE;
}

/** Order two rich values of one kind (money of one currency, quantities of one dimension). */
export function richCompare(a: Rich, b: Rich): number | null {
  if (a instanceof Money && b instanceof Money) return a.cur === b.cur ? Math.sign(a.minor - b.minor) : null;
  if (a instanceof Quantity && b instanceof Quantity) {
    if (!a.unit.sameDims(b.unit)) return null;
    const x = Number(a.si().toPrecision(15)), y = Number(b.si().toPrecision(15));
    return x < y ? -1 : x > y ? 1 : 0;
  }
  if (a instanceof Uncertain && b instanceof Uncertain) return Math.sign(a.value - b.value);
  return null;
}

// ── Text input ───────────────────────────────────────────────────────────────

const NUM = String.raw`[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?(?:[eE][-+]?\d+)?`;
const RE_MONEY_A = new RegExp(String.raw`^([A-Z]{3})\s*(${NUM})$`);
const RE_MONEY_B = new RegExp(String.raw`^(${NUM})\s*([A-Z]{3})$`);
const RE_UNC = new RegExp(String.raw`^(${NUM})\s*(?:±|\+/-|\+-)\s*(${NUM})$`);
const RE_QTY = new RegExp(String.raw`^(${NUM})\s*([A-Za-zµμΩ°][A-Za-z0-9µμΩ°^·*/²³⁻\s-]*)$`);
const n = (s: string) => Number(s.replace(/,/g, ''));
const isNum = (s: string) => /\d/.test(s) && Number.isFinite(n(s));

/**
 * What a typed entry means when it is a rich value: "12.50 USD", "EUR 9", "1.20 ± 0.05",
 * "9.81 m/s^2", "5 km". Anything else (including "5 apples") returns null.
 */
export function parseRichInput(raw: string): Rich | null {
  const s = raw.trim();
  if (!s || s.length > 80) return null;
  let m: RegExpExecArray | null;
  if ((m = RE_MONEY_A.exec(s)) && KNOWN_CURRENCIES.has(m[1]) && isNum(m[2])) { const v = Money.of(n(m[2]), m[1]); return v instanceof Money ? v : null; }
  if ((m = RE_MONEY_B.exec(s)) && KNOWN_CURRENCIES.has(m[2]) && isNum(m[1])) { const v = Money.of(n(m[1]), m[2]); return v instanceof Money ? v : null; }
  if ((m = RE_UNC.exec(s)) && isNum(m[1]) && isNum(m[2])) return new Uncertain(n(m[1]), Math.abs(n(m[2])));
  if ((m = RE_QTY.exec(s)) && isNum(m[1])) {
    const u = parseUnit(m[2]);
    if (u) return new Quantity(n(m[1]), u);
  }
  return null;
}

// ── Storage ──────────────────────────────────────────────────────────────────

export function richFromStored(o: StoredRich): Rich | null {
  switch (o.$) {
    case 'money': return Number.isSafeInteger(o.a) && typeof o.c === 'string' ? new Money(o.a, o.c.toUpperCase()) : null;
    case 'qty': { const u = parseUnit(o.u); return u && Number.isFinite(o.v) ? new Quantity(o.v, u) : null; }
    case 'unc': return Number.isFinite(o.v) && Number.isFinite(o.s) ? new Uncertain(o.v, Math.abs(o.s)) : null;
    default: return null;
  }
}
registerRichReviver(richFromStored);
