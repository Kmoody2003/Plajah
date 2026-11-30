// Giving links — the ways a church already takes gifts outside Plajah (Subsplash, Cash App), shown on its Give page.
// Gifts go straight to the church's own account on that service; Plajah never touches the money.
// Dependency-light so the browser, server.ts and tests share one definition.

import { cleanCashApp, cashAppUrl } from './evite/eviteCore';

export interface GivingLinks {
  /** The church's Subsplash Giving page, e.g. https://subsplash.com/u/-ABC123/give */
  subsplash?: string;
  /** Cash App $Cashtag, stored with the leading $. */
  cashApp?: string;
}

const SUBSPLASH_HOST = /(^|\.)subsplash\.com$|^subspla\.sh$/i;

/** Accepts what an admin would paste ("subsplash.com/u/-ABC/give", a full https link) and keeps only an https Subsplash URL. */
export function cleanSubsplashUrl(v: unknown): string | undefined {
  let s = typeof v === 'string' ? v.trim().slice(0, 300) : '';
  if (!s) return undefined;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return undefined;
    if (!SUBSPLASH_HOST.test(u.hostname) || u.username || u.password) return undefined;
    u.protocol = 'https:';
    return u.toString();
  } catch { return undefined; }
}

export { cleanCashApp };

/** Clean a whole links object; returns undefined when nothing valid is left so the field can be removed. */
export function cleanGivingLinks(g: Partial<GivingLinks> | null | undefined): GivingLinks | undefined {
  const out: GivingLinks = {};
  const subsplash = cleanSubsplashUrl(g?.subsplash);
  const cashApp = cleanCashApp(g?.cashApp);
  if (subsplash) out.subsplash = subsplash;
  if (cashApp) out.cashApp = cashApp;
  return Object.keys(out).length ? out : undefined;
}

export const hasGivingLinks = (org: { givingLinks?: GivingLinks } | null | undefined): boolean =>
  !!(org?.givingLinks?.subsplash || org?.givingLinks?.cashApp);

/** Cash App link, with the amount prefilled when one is chosen (cash.app/$tag/25). */
export function cashAppGiveUrl(tag: string, amount?: number): string {
  const base = cashAppUrl(tag);
  return amount && amount >= 1 && Number.isFinite(amount) ? `${base}/${Math.round(amount * 100) / 100}` : base;
}
