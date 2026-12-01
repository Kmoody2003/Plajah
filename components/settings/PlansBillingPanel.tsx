// components/settings/PlansBillingPanel.tsx — Settings → Money → Plans & billing.
// One place for what someone pays Plajah for: Plajah+, storage add-ons, Film, the org plans they bill,
// downloads top-ups and AI credits, with renew / end dates and Manage or cancel (Stripe billing portal).
// Plus a short purchase history and their wishlist count, linking into the store.
import React, { useEffect, useState } from 'react';
import { CreditCard, Loader2, Sparkles, HardDrive, Building2, Coins, Download, ArrowRight, Heart, Receipt, ShoppingCart } from 'lucide-react';
import { planStore, type MyPlans, type StoreSub, type Res } from '../../services/payments/planStoreClient';
import { catalogItem } from '../../services/payments/planCatalog';
import { bytesLabel, creditsInOutputs } from '../../services/payments/planStoreCopy';
import { useShopper } from '../../services/store/shopperClient';
import PurchaseHistory from '../store/PurchaseHistory';

const glass: React.CSSProperties = { background: 'var(--pj-surface)', border: '1px solid var(--pj-edge)', backdropFilter: 'blur(var(--pj-glass-blur, 18px)) saturate(160%)' };
const onBrand: React.CSSProperties = { background: 'var(--pj-grad-brand)', boxShadow: 'var(--pj-glow-brand)', color: '#fff' };
const soft: React.CSSProperties = { background: 'var(--pj-surface-2)', border: '1px solid var(--pj-edge)', color: 'var(--pj-text)' };
const display: React.CSSProperties = { fontFamily: 'Outfit, Inter, sans-serif' };
const eyebrow: React.CSSProperties = { color: 'var(--pj-accent-ink, var(--pj-orange))' };
const PLUS_SKU: Record<string, string> = { spark: 'spark', glow: 'glow', nova: 'nova', all_access: 'all_access', studio_max: 'studio_max' };
const TIER_SKU: Record<number, string> = { 1: 'spark', 2: 'glow', 3: 'nova' };

export interface EntityPlus { active: boolean; status: string; cancelAtPeriodEnd: boolean; currentPeriodEnd: number | null }
export interface BillingClient {
  mine: (orgId?: string) => Promise<Res<MyPlans>>;
  portal: (orgId?: string) => Promise<Res<{ url: string }>>;
  plusPortal: () => Promise<Res<{ url: string }>>;
  entityPlus: (orgId: string) => Promise<Res<EntityPlus>>;
  entityPortal: (orgId: string) => Promise<Res<{ url: string }>>;
  credits: () => Promise<Res<{ available: number; monthly: number; bonus: number; pack: number; plan: string }>>;
}

async function authed<T>(method: string, url: string): Promise<Res<T>> {
  try {
    const { auth } = await import('../../services/firebase');
    const token = await auth.currentUser?.getIdToken().catch(() => null);
    if (!token) return { ok: false, error: 'Sign in.', status: 401 };
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: method === 'POST' ? '{}' : undefined });
    const json: any = await res.json().catch(() => ({}));
    return res.ok ? { ok: true, ...(json as T) } : { ok: false, error: json?.error || `Request failed (${res.status})`, status: res.status };
  } catch { return { ok: false, error: 'Connection lost. Try again.', status: 0 }; }
}
const go = (r: Res<{ url: string }>) => { if (r.ok && r.url) window.location.href = r.url; return r; };

export const liveBilling: BillingClient = {
  mine: planStore.mine,
  portal: planStore.portal,
  plusPortal: planStore.plusPortal,
  entityPlus: id => authed<EntityPlus>('GET', `/api/plus/entity/${encodeURIComponent(id)}`),
  entityPortal: async id => go(await authed<{ url: string }>('POST', `/api/plus/entity/${encodeURIComponent(id)}/portal`)),
  credits: () => authed('GET', '/api/gen-cloud/balance'),
};

const when = (ms: number | null | undefined) => (ms ? new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '');
const subName = (s: StoreSub) => s.lines.map(l => `${catalogItem(l.sku)?.name || l.sku}${l.quantity > 1 ? ` × ${l.quantity}` : ''}`).join(' + ');
const renewLine = (s: { cancelAtPeriodEnd: boolean; currentPeriodEnd: number | null; interval?: string | null; status?: string }) =>
  `${s.interval === 'year' ? 'Yearly' : s.interval === 'month' ? 'Monthly' : ''}${s.interval ? ' · ' : ''}${s.status === 'past_due' ? 'Payment failed, update your card · ' : ''}${s.cancelAtPeriodEnd ? 'Ends' : 'Renews'} ${when(s.currentPeriodEnd)}`;

interface Row { key: string; icon: React.ReactNode; title: string; detail: string; ending?: boolean; manage?: () => Promise<Res<any>> }

export default function PlansBillingPanel({ client = liveBilling, uid, loadOrgs, openStore }: {
  client?: BillingClient;
  uid?: string;
  /** Organizations the person belongs to (only those they can bill for show plans). */
  loadOrgs?: (uid: string) => Promise<{ id: string; name: string }[]>;
  /** Open the store: 'plans' | 'saved' | 'orders' | 'cart'. */
  openStore: (tab: 'plans' | 'saved' | 'orders' | 'cart') => void;
}) {
  const { doc } = useShopper();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [credits, setCredits] = useState<{ available: number; pack: number; monthly: number; bonus: number } | null>(null);
  const [topup, setTopup] = useState(0);
  const [creditsErr, setCreditsErr] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    let live = true;
    (async () => {
      const out: Row[] = [];
      const [mine, cr, orgs] = await Promise.all([client.mine(), client.credits(), loadOrgs && uid ? loadOrgs(uid).catch(() => []) : Promise.resolve([])]);
      if (mine.ok === false) { if (live) { setErr(mine.status === 401 ? 'Sign in to see your plans.' : mine.error); setRows([]); } return; }
      for (const p of mine.plus) {
        const sku = (p.planId && PLUS_SKU[p.planId]) || TIER_SKU[p.tier];
        out.push({ key: `plus`, icon: <Sparkles size={16} />, title: catalogItem(sku)?.name || 'Plajah+', detail: renewLine(p), ending: p.cancelAtPeriodEnd, manage: () => client.plusPortal() });
      }
      for (const s of mine.personal.subscriptions)
        out.push({ key: s.subscriptionId, icon: <HardDrive size={16} />, title: subName(s), detail: renewLine(s), ending: s.cancelAtPeriodEnd, manage: () => client.portal() });
      // Org plans: only for orgs this person can bill (the server checks; others come back with no org block).
      for (const o of orgs.slice(0, 8)) {
        const [m, ep] = await Promise.all([client.mine(o.id), client.entityPlus(o.id)]);
        if (m.ok && m.org) for (const s of m.org.subscriptions)
          out.push({ key: `${o.id}:${s.subscriptionId}`, icon: <Building2 size={16} />, title: `${o.name}: ${subName(s)}`, detail: renewLine(s), ending: s.cancelAtPeriodEnd, manage: () => client.portal(o.id) });
        if (ep.ok && ep.active)
          out.push({ key: `${o.id}:plus`, icon: <Building2 size={16} />, title: `${o.name}: Plajah+`, detail: renewLine({ ...ep, status: ep.status }), ending: ep.cancelAtPeriodEnd, manage: () => client.entityPortal(o.id) });
      }
      if (!live) return;
      setRows(out);
      setTopup(mine.downloadsTopupBytes || 0);
      if (cr.ok === true) setCredits(cr); else if (cr.status !== 401) setCreditsErr('Couldn’t load your balance right now. Refresh to try again.');
    })();
    return () => { live = false; };
  }, [client, loadOrgs, uid]);

  const manage = async (r: Row) => {
    setBusy(r.key); setErr('');
    const res = await r.manage!();
    if (res.ok === false) setErr(res.error);
    setBusy('');
  };
  const cartCount = doc.cart.reduce((t, l) => t + l.quantity, 0);

  return (
    <div className="space-y-6" style={{ color: 'var(--pj-text)' }}>
      <section className="rounded-[24px] p-5" style={glass} aria-labelledby="pb-plans">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[12rem]">
            <p id="pb-plans" className="text-[10px] font-bold uppercase tracking-[0.4em]" style={eyebrow}>Your plans</p>
            <p className="mt-1 text-xs" style={{ color: 'var(--pj-text-muted)' }}>Cancel any time from Manage. You keep everything until the end of the period you paid for.</p>
          </div>
          <button type="button" onClick={() => openStore('plans')} className="h-[38px] px-4 rounded-full text-xs font-bold inline-flex items-center gap-2" style={onBrand}>See plans <ArrowRight size={13} /></button>
        </div>
        {rows === null ? (
          <div className="py-8 grid place-items-center" style={{ color: 'var(--pj-text-faint)' }}><Loader2 size={18} className="animate-spin" /></div>
        ) : rows.length === 0 ? (
          <p className="mt-4 text-sm" style={{ color: 'var(--pj-text-muted)' }}>{err || 'You’re on the free plan. Nothing renews.'}</p>
        ) : (
          <ul className="mt-3 divide-y" style={{ borderColor: 'var(--pj-edge)' }}>
            {rows.map(r => (
              <li key={r.key} className="py-3 flex flex-wrap items-center gap-3" style={{ borderColor: 'var(--pj-edge)' }}>
                <span className="w-9 h-9 rounded-xl grid place-items-center shrink-0" style={{ background: 'var(--pj-surface-2)' }}>{r.icon}</span>
                <div className="flex-1 min-w-[10rem]">
                  <p className="text-sm font-bold">{r.title}</p>
                  <p className="text-xs" style={{ color: r.ending ? 'color-mix(in srgb, var(--pj-warning) 62%, var(--pj-text))' : 'var(--pj-text-faint)' }}>{r.detail}</p>
                </div>
                {r.manage && (
                  <button type="button" disabled={!!busy} onClick={() => manage(r)} className="h-[34px] px-4 rounded-full text-xs font-bold inline-flex items-center gap-2" style={soft}>
                    {busy === r.key ? <Loader2 size={12} className="animate-spin" /> : <CreditCard size={12} />} Manage or cancel
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {err && rows && rows.length > 0 && <p className="mt-2 text-xs" style={{ color: 'var(--pj-danger)' }}>{err}</p>}
      </section>

      <div className="grid gap-3 sm:grid-cols-2">
        <section className="rounded-[24px] p-5" style={glass} aria-label="AI credits">
          <div className="flex items-center gap-2"><Coins size={16} style={{ color: 'var(--pj-text-muted)' }} /><p className="text-[10px] font-bold uppercase tracking-[0.4em]" style={eyebrow}>AI credits</p></div>
          <p className="mt-2 text-3xl font-black tabular-nums" style={display}>{credits ? credits.available.toLocaleString() : creditsErr ? '?' : '0'}</p>
          <p className="text-xs" style={{ color: 'var(--pj-text-muted)' }}>{credits ? `${creditsInOutputs(credits.available).replace(/\.$/, '')}. Monthly ${credits.monthly.toLocaleString()} · packs ${credits.pack.toLocaleString()}${credits.bonus ? ` · bonus ${credits.bonus.toLocaleString()}` : ''}.` : creditsErr || 'No credits yet.'}</p>
          <button type="button" onClick={() => openStore('plans')} className="mt-3 h-[34px] px-4 rounded-full text-xs font-bold" style={soft}>Buy credits</button>
        </section>
        <section className="rounded-[24px] p-5" style={glass} aria-label="Send downloads">
          <div className="flex items-center gap-2"><Download size={16} style={{ color: 'var(--pj-text-muted)' }} /><p className="text-[10px] font-bold uppercase tracking-[0.4em]" style={eyebrow}>Send downloads</p></div>
          <p className="mt-2 text-3xl font-black" style={display}>{rows === null ? '…' : err ? '?' : topup ? `+${bytesLabel(topup)}` : 'None'}</p>
          <p className="text-xs" style={{ color: 'var(--pj-text-muted)' }}>Extra downloads bought this month. They don’t renew.</p>
          <button type="button" onClick={() => openStore('plans')} className="mt-3 h-[34px] px-4 rounded-full text-xs font-bold" style={soft}>Buy downloads</button>
        </section>
      </div>

      <div className="grid gap-3 grid-cols-2">
        <button type="button" onClick={() => openStore('saved')} className="rounded-[24px] p-4 text-left" style={glass}>
          <Heart size={16} style={{ color: '#ff4d8d' }} />
          <p className="mt-2 text-sm font-bold">Wishlist & lists</p>
          <p className="text-xs" style={{ color: 'var(--pj-text-faint)' }}>{doc.wishlist.length} saved · {doc.lists.length} list{doc.lists.length === 1 ? '' : 's'}</p>
        </button>
        <button type="button" onClick={() => openStore('cart')} className="rounded-[24px] p-4 text-left" style={glass}>
          <ShoppingCart size={16} style={{ color: 'var(--pj-text-muted)' }} />
          <p className="mt-2 text-sm font-bold">Cart</p>
          <p className="text-xs" style={{ color: 'var(--pj-text-faint)' }}>{cartCount} item{cartCount === 1 ? '' : 's'} across shops</p>
        </button>
      </div>

      <section aria-labelledby="pb-recent">
        <div className="flex items-center gap-2 mb-3">
          <Receipt size={16} style={{ color: 'var(--pj-text-muted)' }} />
          <p id="pb-recent" className="flex-1 text-[10px] font-bold uppercase tracking-[0.4em]" style={eyebrow}>Recent purchases</p>
          <button type="button" onClick={() => openStore('orders')} className="text-xs font-bold inline-flex items-center gap-1" style={{ color: 'var(--pj-link, var(--pj-text))' }}>All purchases <ArrowRight size={12} /></button>
        </div>
        <PurchaseHistory compact limit={5} />
      </section>
    </div>
  );
}
