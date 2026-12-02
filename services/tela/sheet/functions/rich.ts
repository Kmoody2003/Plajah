// rich functions — build and read typed numbers (rich.ts), and keep their type through the
// everyday aggregates.
//
//   =MONEY(12.5, "EUR")            €12.50         =MONEY.AMOUNT(A1)  =MONEY.CURRENCY(A1)
//   =QUANTITY(9.81, "m/s^2")       9.81 m/s^2     =UNIT.CONVERT(A1, "ft/s^2")  =UNIT.OF(A1)  =UNIT.VALUE(A1, ["km"])
//   =UNC(1.20, 0.05)               1.20 ± 0.05    =UNC.VALUE(A1)  =UNC.SIGMA(A1)
//
// SUM / AVERAGE / MIN / MAX return money, a quantity or an uncertain value when their inputs are
// of that kind (one currency, one dimension); plain numbers take the one pass they always did.

import { eachValue, toNum, toStr } from '../coerce';
import { Money, Quantity, Uncertain, minorDigits, parseUnit, KNOWN_CURRENCIES } from '../rich';
import { CellError, ERR, Rich, type Scalar, type Value, isErr } from '../values';
import type { Frame } from '../coerce';
import { def, define, getFn } from './registry';
import * as st from './statcore';
import { N, S, SC, omitted } from './helpers';

// ── Constructors / accessors ─────────────────────────────────────────────────

def('MONEY', 'financial', 2, 2, 'amount, currency', 'An exact amount of money in a currency ("USD", "EUR", "NGN"…).', (a, f) => {
  const amt = N(a[0], f); if (isErr(amt)) return amt;
  const cur = S(a[1], f); if (isErr(cur)) return cur;
  const c = cur.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(c)) return ERR.VALUE;
  return Money.of(amt, c);
}, { lift: 'all' });
def('MONEY.AMOUNT', 'financial', 1, 1, 'money', 'The amount of a money value as a plain number.', (a, f) => { const v = SC(a[0], f); return v instanceof Money ? v.num() : v instanceof CellError ? v : toNum(v); }, { lift: 'all' });
def('MONEY.CURRENCY', 'financial', 1, 1, 'money', 'The currency code of a money value.', (a, f) => { const v = SC(a[0], f); return v instanceof Money ? v.cur : v instanceof CellError ? v : ERR.VALUE; }, { lift: 'all' });

def('QUANTITY', 'engineering', 2, 2, 'value, unit', 'A value with a unit ("m/s^2", "kWh", "psi"). Units check and convert in arithmetic.', (a, f) => {
  const v = N(a[0], f); if (isErr(v)) return v;
  const u = S(a[1], f); if (isErr(u)) return u;
  const unit = parseUnit(u); if (!unit) return ERR.UNIT;
  return new Quantity(v, unit);
}, { lift: 'all' });
def('UNIT.CONVERT', 'engineering', 2, 2, 'quantity, to_unit', 'Converts a quantity to another unit of the same dimension.', (a, f) => {
  const q = SC(a[0], f); if (q instanceof CellError) return q;
  const u = S(a[1], f); if (isErr(u)) return u;
  const unit = parseUnit(u); if (!unit) return ERR.UNIT;
  if (!(q instanceof Quantity)) return unit.dimensionless ? toNum(q) : ERR.UNIT;
  return q.to(unit);
}, { lift: 'all' });
def('UNIT.OF', 'engineering', 1, 1, 'quantity', 'The unit of a quantity as text ("" for a plain number).', (a, f) => { const q = SC(a[0], f); return q instanceof Quantity ? q.unit.text() : q instanceof CellError ? q : ''; }, { lift: 'all' });
def('UNIT.VALUE', 'engineering', 1, 2, 'quantity, [unit]', 'The number in a quantity, optionally in another unit.', (a, f) => {
  const q = SC(a[0], f); if (q instanceof CellError) return q;
  if (!(q instanceof Quantity)) return toNum(q);
  if (omitted(a[1])) return q.value;
  const u = S(a[1], f); if (isErr(u)) return u;
  const unit = parseUnit(u); if (!unit) return ERR.UNIT;
  const c = q.to(unit); return c instanceof CellError ? c : c.value;
}, { lift: 'all' });

def('UNC', 'stat', 2, 2, 'value, uncertainty', 'A value with a standard uncertainty (value ± σ), propagated through arithmetic.', (a, f) => {
  const v = N(a[0], f); if (isErr(v)) return v;
  const s = N(a[1], f); if (isErr(s)) return s;
  if (s < 0) return ERR.NUM;
  return new Uncertain(v, s);
}, { lift: 'all' });
def('UNC.VALUE', 'stat', 1, 1, 'x', 'The value of an uncertain number.', (a, f) => { const v = SC(a[0], f); return v instanceof Uncertain ? v.value : v instanceof CellError ? v : toNum(v); }, { lift: 'all' });
def('UNC.SIGMA', 'stat', 1, 1, 'x', 'The standard uncertainty (σ) of an uncertain number (0 for an exact one).', (a, f) => { const v = SC(a[0], f); return v instanceof Uncertain ? v.sigma : v instanceof CellError ? v : (n => (isErr(n) ? n : 0))(toNum(v)); }, { lift: 'all' });

// ── Type-keeping aggregates ──────────────────────────────────────────────────

type Agg = 'sum' | 'avg' | 'min' | 'max';

/** One pass with SUM/collectNums' rules (direct args coerce, range text/bools skipped), keeping rich values. */
function collect(args: Value[], f: Frame): { nums: number[]; rich: Rich[] } | CellError {
  const nums: number[] = []; const rich: Rich[] = [];
  let err: CellError | null = null;
  eachValue(args, f, (v, direct) => {
    if (typeof v === 'number') { nums.push(v); return; }
    if (v === null) return;
    if (v instanceof Rich) { rich.push(v); return; }
    if (v instanceof CellError) { err = v; return false; }
    if (direct) { const n = toNum(v); if (isErr(n)) { err = n; return false; } nums.push(n); }
  });
  return err ?? { nums, rich };
}

function plain(kind: Agg, nums: number[]): Scalar {
  if (kind === 'sum') { let s = 0; for (const x of nums) s += x; return s; }
  if (kind === 'avg') return nums.length ? st.mean(nums) : ERR.DIV0; // same summation as the original AVERAGE
  if (!nums.length) return 0;
  let m = nums[0]; for (const x of nums) if (kind === 'min' ? x < m : x > m) m = x; return m;
}

function aggregate(kind: Agg, args: Value[], f: Frame): Scalar {
  const c = collect(args, f); if (c instanceof CellError) return c;
  const { nums, rich } = c;
  if (!rich.length) return plain(kind, nums);
  const k = rich[0].kind;
  if (rich.some(r => r.kind !== k)) return ERR.VALUE;
  const count = nums.length + rich.length;

  if (k === 'money') {
    const ms = rich as Money[]; const cur = ms[0].cur;
    if (ms.some(m => m.cur !== cur)) return ERR.CURRENCY;
    const sc = 10 ** minorDigits(cur);
    const all = [...ms.map(m => m.minor), ...nums.map(n => Math.round(n * sc))];
    if (kind === 'sum') { const t = all.reduce((s, x) => s + x, 0); return Number.isSafeInteger(t) ? new Money(t, cur) : ERR.NUM; }
    if (kind === 'avg') return Money.of(all.reduce((s, x) => s + x, 0) / all.length / sc, cur);
    const pick = all.reduce((m, x) => (kind === 'min' ? (x < m ? x : m) : (x > m ? x : m)));
    return new Money(pick, cur);
  }

  if (k === 'qty') {
    if (nums.length) return ERR.UNIT;
    const qs = rich as Quantity[]; const u = qs[0].unit;
    if (qs.some(q => !q.unit.sameDims(u))) return ERR.UNIT;
    if (kind === 'min' || kind === 'max') return qs.reduce((m, q) => (kind === 'min' ? (q.si() < m.si() ? q : m) : (q.si() > m.si() ? q : m)));
    if (qs.some(q => q.unit.offset) && qs.some(q => q.unit.text() !== u.text())) return ERR.UNIT;
    const total = qs.reduce((s, q) => s + (q.unit.offset ? q.value : q.value * q.unit.factor / u.factor), 0);
    return new Quantity(kind === 'sum' ? total : total / count, u);
  }

  // Uncertain: independent inputs; plain numbers are exact.
  const us = rich as Uncertain[];
  if (kind === 'min' || kind === 'max') {
    const items: Uncertain[] = [...us, ...nums.map(n => new Uncertain(n, 0))];
    return items.reduce((m, x) => (kind === 'min' ? (x.value < m.value ? x : m) : (x.value > m.value ? x : m)));
  }
  const v = us.reduce((s, x) => s + x.value, 0) + nums.reduce((s, x) => s + x, 0);
  const s2 = Math.sqrt(us.reduce((s, x) => s + x.sigma * x.sigma, 0));
  return kind === 'sum' ? new Uncertain(v, s2) : new Uncertain(v / count, s2 / count);
}

for (const [name, kind] of [['SUM', 'sum'], ['AVERAGE', 'avg'], ['MIN', 'min'], ['MAX', 'max']] as const) {
  const d = getFn(name);
  if (d) define({ ...d, fn: (a, f) => aggregate(kind, a, f) });
}

void toStr; void KNOWN_CURRENCIES;
