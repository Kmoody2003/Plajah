// zakatCore — the zakat calculator a masjid puts on its page, and the zakat al-fitr total for a household.
// Common majority rule: 2.5% of zakatable wealth held for a lunar year, when it is at or above the nisab.
// Nisab = 85 g of gold or 595 g of silver at today's price; the masjid picks the basis and keeps the prices
// current (no live price feed: a stale price is shown with its date). Schools differ on details (jewelry,
// retirement accounts, debts), so the calculator shows its assumptions and says to ask the imam.

export const GOLD_NISAB_GRAMS = 85;
export const SILVER_NISAB_GRAMS = 595;
export const ZAKAT_RATE = 0.025;

export interface ZakatAssets {
  cash?: number;              // cash at home + bank balances
  gold?: number;              // value of gold you hold for saving
  silver?: number;
  investments?: number;       // stocks, funds, crypto held as investments (market value)
  retirement?: number;        // accessible amount after taxes/penalties, if included
  businessInventory?: number; // goods for sale, at sale value
  receivables?: number;       // money owed to you that you expect back
  rentalIncomeHeld?: number;  // saved rental income (the property itself isn't zakatable)
  other?: number;
}
export interface ZakatDebts {
  dueNow?: number;            // debts due now / this year (bills, credit cards, the next 12 months of a loan)
}
export interface NisabPrices { goldPerGram?: number; silverPerGram?: number }

export const ZAKAT_ASSET_LABELS: Record<keyof ZakatAssets, string> = {
  cash: 'Cash and bank balances',
  gold: 'Gold (value)',
  silver: 'Silver (value)',
  investments: 'Stocks, funds and other investments',
  retirement: 'Retirement savings you can access (after tax and penalty)',
  businessInventory: 'Business goods for sale',
  receivables: 'Money owed to you that you expect back',
  rentalIncomeHeld: 'Saved rental income',
  other: 'Other zakatable wealth',
};

const n = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0);
export const round2 = (x: number): number => Math.round((x + Number.EPSILON) * 100) / 100;

export function nisabValue(basis: 'silver' | 'gold', prices: NisabPrices): number | null {
  const p = basis === 'gold' ? n(prices.goldPerGram) : n(prices.silverPerGram);
  if (!p) return null;
  return round2(p * (basis === 'gold' ? GOLD_NISAB_GRAMS : SILVER_NISAB_GRAMS));
}

export interface ZakatResult {
  totalAssets: number;
  debts: number;
  zakatable: number;
  nisab: number | null;
  basis: 'silver' | 'gold';
  meetsNisab: boolean | null; // null when the nisab price isn't set
  zakatDue: number;
}

export function calculateZakat(assets: ZakatAssets, debts: ZakatDebts, basis: 'silver' | 'gold', prices: NisabPrices): ZakatResult {
  const totalAssets = round2((Object.keys(ZAKAT_ASSET_LABELS) as (keyof ZakatAssets)[]).reduce((s, k) => s + n(assets[k]), 0));
  const d = round2(n(debts.dueNow));
  const zakatable = round2(Math.max(0, totalAssets - d));
  const nisab = nisabValue(basis, prices);
  const meetsNisab = nisab === null ? null : zakatable >= nisab;
  // Without a nisab price we still show 2.5% so the giver isn't blocked; the UI flags the missing threshold.
  const zakatDue = meetsNisab === false ? 0 : round2(zakatable * ZAKAT_RATE);
  return { totalAssets, debts: d, zakatable, nisab, basis, meetsNisab, zakatDue };
}

/** Zakat al-fitr for a household: people × the masjid's per-person amount. */
export const zakatAlFitr = (people: number, perPerson: number): number => round2(Math.max(0, Math.floor(people)) * n(perPerson));

/** Prices older than this many days get a "check the price" flag. */
export const PRICE_STALE_DAYS = 14;
export const pricesAreStale = (updatedAt: number | undefined, now = Date.now()): boolean => !updatedAt || now - updatedAt > PRICE_STALE_DAYS * 86400000;
