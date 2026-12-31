// The one door through which a real business can enter Apex (docs/APEX_REAL_BUSINESSES_PLAN.md).
//
// The server decides who may see real businesses: only an account it knows is an adult's (services/apexPlaces/core.ts audienceOf).
// Everybody else, and every failure (signed out, slow, offline, a reply that isn't right), gets an empty list, and the street keeps its
// invented shops. Nothing else in the game may ask for real businesses, so nothing else has to know about ages.
import type { PublicPlace } from '../../../../services/apexPlaces/core';

export type RealPlace = PublicPlace;
export interface AccessDeps { token: () => Promise<string | null>; fetch?: typeof fetch; timeoutMs?: number }

const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
function read(v: unknown): RealPlace | null {
  const p = v as Partial<RealPlace> | null;
  if (!p || !text(p.slot, 40) || !text(p.name, 60) || !p.name || !text(p.pageId, 128) || !text(p.sign, 40) || !text(p.awning, 40)) return null;
  if (p.kind !== 'business' && p.kind !== 'organization') return null;
  const productIds = Array.isArray(p.productIds) ? p.productIds.filter((x): x is string => text(x, 128)).slice(0, 6) : [];
  return { slot: p.slot, kind: p.kind, pageId: p.pageId, name: p.name, sign: p.sign, awning: p.awning, logoUrl: text(p.logoUrl, 2008) && p.logoUrl.startsWith('https://') ? p.logoUrl : '', productIds };
}

/** Real businesses this player may see, by storefront. Never throws and never waits longer than timeoutMs. */
export async function realPlaces(d: AccessDeps): Promise<Map<string, RealPlace>> {
  const out = new Map<string, RealPlace>(), stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((ok) => { timer = setTimeout(() => { stop.abort(); ok(null); }, d.timeoutMs ?? 6000); });
  const ask = async (): Promise<unknown> => {
    const token = await d.token();
    if (!token) return null;                                        // signed out: don't even ask
    const res = await (d.fetch ?? fetch)('/api/apex/places', { headers: { Authorization: `Bearer ${token}` }, signal: stop.signal });
    return res.ok ? res.json() : null;
  };
  try {
    const body = (await Promise.race([ask(), late])) as { places?: unknown } | null;
    if (Array.isArray(body?.places)) for (const v of body.places) { const p = read(v); if (p) out.set(p.slot, p); }
  } catch { /* the invented shops stay */ }
  clearTimeout(timer);
  return out;
}
