// schedules — depreciation, loan amortization and operating-lease schedules. Amounts are minor
// units (whole cents); each schedule's rounding lands in its last period so totals are exact.

export type DeprMethod = 'SL' | 'DDB' | 'SYD' | 'MACRS';
export interface DeprRow { year: number; expense: number; accumulated: number; bookValue: number }

/**
 * MACRS GDS percentages, half-year convention (IRS Publication 946, Table A-1). Public domain.
 * Recovery periods 3, 5, 7, 10, 15 and 20 years. Salvage value is ignored under MACRS.
 */
export const MACRS_HALF_YEAR: Record<number, number[]> = {
  3: [33.33, 44.45, 14.81, 7.41],
  5: [20.0, 32.0, 19.2, 11.52, 11.52, 5.76],
  7: [14.29, 24.49, 17.49, 12.49, 8.93, 8.92, 8.93, 4.46],
  10: [10.0, 18.0, 14.4, 11.52, 9.22, 7.37, 6.55, 6.55, 6.56, 6.55, 3.28],
  15: [5.0, 9.5, 8.55, 7.7, 6.93, 6.23, 5.9, 5.9, 5.91, 5.9, 5.91, 5.9, 5.91, 5.9, 5.91, 2.95],
  20: [3.75, 7.219, 6.677, 6.177, 5.713, 5.285, 4.888, 4.522, 4.462, 4.461, 4.462, 4.461, 4.462, 4.461, 4.462, 4.461, 4.462, 4.461, 4.462, 4.461, 2.231],
};

/** Depreciation by year. `cost` and `salvage` in minor units; `life` in years. */
export function depreciation(cost: number, salvage: number, life: number, method: DeprMethod = 'SL'): DeprRow[] | string {
  if (!(cost > 0) || salvage < 0 || salvage > cost) return 'Cost must be positive and salvage between 0 and cost.';
  if (method === 'MACRS') {
    const pct = MACRS_HALF_YEAR[life];
    if (!pct) return `MACRS recovery periods are ${Object.keys(MACRS_HALF_YEAR).join(', ')} years.`;
    return finish(cost, 0, pct.map(p => cost * p / 100));
  }
  if (!(life >= 1) || !Number.isInteger(life)) return 'Life must be a whole number of years.';
  const base = cost - salvage;
  const raw: number[] = [];
  if (method === 'SL') for (let y = 0; y < life; y++) raw.push(base / life);
  else if (method === 'SYD') { const s = (life * (life + 1)) / 2; for (let y = 0; y < life; y++) raw.push(base * (life - y) / s); }
  else {
    // Double-declining balance, switching to straight-line when that is larger (as VDB does).
    let bv = cost;
    for (let y = 0; y < life; y++) {
      const ddb = bv * 2 / life;
      const sl = (bv - salvage) / (life - y);
      const d = Math.min(Math.max(ddb, sl), bv - salvage);
      raw.push(d); bv -= d;
    }
  }
  return finish(cost, salvage, raw);
}

function finish(cost: number, salvage: number, raw: number[]): DeprRow[] {
  const total = cost - salvage;
  let acc = 0;
  return raw.map((r, i) => {
    const expense = i === raw.length - 1 ? total - acc : Math.round(r);
    acc += expense;
    return { year: i + 1, expense, accumulated: acc, bookValue: cost - acc };
  });
}

// ── Loans ────────────────────────────────────────────────────────────────────

export interface AmortRow { period: number; payment: number; interest: number; principal: number; balance: number }

/** Level-payment loan schedule. `principal` in minor units, `annualRate` as a fraction (0.065). */
export function amortization(principal: number, annualRate: number, periods: number, perYear = 12): AmortRow[] | string {
  if (!(principal > 0) || !(periods >= 1) || !Number.isInteger(periods) || annualRate < 0 || !(perYear >= 1)) return 'Enter a positive principal, a whole number of periods and a rate of 0 or more.';
  const i = annualRate / perYear;
  const pay = i === 0 ? principal / periods : (principal * i) / (1 - (1 + i) ** -periods);
  const rows: AmortRow[] = [];
  let bal = principal;
  for (let p = 1; p <= periods; p++) {
    const interest = Math.round(bal * i);
    let payment = Math.round(pay);
    let prin = payment - interest;
    if (p === periods) { prin = bal; payment = prin + interest; }
    bal -= prin;
    rows.push({ period: p, payment, interest, principal: prin, balance: bal });
  }
  return rows;
}

// ── Operating lease (ASC 842 / single straight-line cost) ────────────────────

export interface LeaseRow { period: number; payment: number; interest: number; liability: number; expense: number; rouAmortization: number; rouAsset: number }

/**
 * Operating lease with level payments in arrears: the liability starts at the present value of the
 * payments, the right-of-use asset equals it, and the lease cost is straight-line.
 */
export function operatingLease(payment: number, periods: number, annualRate: number, perYear = 12): { liability: number; rows: LeaseRow[] } | string {
  if (!(payment > 0) || !(periods >= 1) || !Number.isInteger(periods) || annualRate < 0) return 'Enter a positive payment, a whole number of periods and a rate of 0 or more.';
  const i = annualRate / perYear;
  const pv = Math.round(i === 0 ? payment * periods : payment * (1 - (1 + i) ** -periods) / i);
  const straight = payment; // total cost (payments) spread evenly
  let liab = pv, rou = pv;
  const rows: LeaseRow[] = [];
  for (let p = 1; p <= periods; p++) {
    let interest = Math.round(liab * i);
    if (p === periods) interest = payment - liab;
    liab = liab + interest - payment;
    let rouAm = straight - interest;
    if (p === periods) rouAm = rou;
    rou -= rouAm;
    rows.push({ period: p, payment, interest, liability: liab, expense: straight, rouAmortization: rouAm, rouAsset: rou });
  }
  return { liability: pv, rows };
}
