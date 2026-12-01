// components/store/PlajahPlansStore.tsx — the Plans section of the Plajah Store: every plan, storage add-on, credit
// pack and top-up Plajah sells, priced from services/payments/planCatalog.ts and described from the real plan tables
// (services/payments/planStoreCopy.ts). Checkout always goes through a confirm sheet that says exactly what renews.
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Loader2, Minus, Plus, Sparkles, X, Building2, Search, CreditCard, Heart } from 'lucide-react';
import { storeSections, creditPackCards, yearlySaving, bytesLabel, type PlanCard } from '../../services/payments/planStoreCopy';
import { formatCents, catalogItem, type Interval } from '../../services/payments/planCatalog';
import { splitEvenly } from '../../services/payments/saleFees';
import { supportable, supportFromUrl, SUPPORT_EVENT, SUPPORT_PARAM } from '../../services/payments/plusSupport';
import { planStore, cardOnSale, type MyPlans, type OnSale, type SalePeriod } from '../../services/payments/planStoreClient';
import SaveButton from './SaveButton';
import { MAX_EXTRA_LOCATIONS, DISTRICT_MIN_STUDENTS, MAX_TOPUP_TB } from '../../services/payments/planGrants';
import type { Organization, UserProfile } from '../../types';

export interface PlajahPlansStoreProps {
  currentUserId?: string;
  /** Injected so labs can run without Firebase. */
  loadOrgs?: (uid: string) => Promise<Pick<Organization, 'id' | 'name'>[]>;
  searchCreators?: (q: string) => Promise<Pick<UserProfile, 'uid' | 'displayName' | 'photoURL'>[]>;
  client?: typeof planStore;
}

// Theme tokens (styles/theme-system.css) so the page follows dark, light and custom themes.
const glass: React.CSSProperties = { background: 'var(--pj-surface, rgba(255,255,255,.04))', border: '1px solid var(--pj-edge, rgba(255,255,255,.09))', backdropFilter: 'blur(16px) saturate(180%)' };
const onBrand: React.CSSProperties = { background: 'var(--pj-grad-brand)', boxShadow: 'var(--pj-glow-brand)', color: '#fff' };
const eyebrow = 'text-[10px] font-bold uppercase tracking-[0.4em] text-[color:var(--pj-accent-ink,var(--pj-orange))]';
const display: React.CSSProperties = { fontFamily: 'Outfit, Inter, sans-serif' };
const PLUS_SKU_BY_PLAN: Record<string, string> = { spark: 'spark', glow: 'glow', nova: 'nova', all_access: 'all_access', studio_max: 'studio_max' };
const TIER_PLAN: Record<number, string> = { 1: 'spark', 2: 'glow', 3: 'nova' };

/** Which billing period a card is sold in: one-time, yearly only (district), or the Monthly/Yearly toggle. */
const periodOf = (c: PlanCard): SalePeriod =>
  c.oneTimeCents !== undefined ? 'once' : c.kind === 'district' ? 'yearOnly' : (c.kind === 'storage_addon' || !c.yearlyCents) ? 'monthOnly' : 'recurring';

function priceLabel(c: PlanCard, interval: Interval): { main: string; per: string } {
  if (c.oneTimeCents !== undefined) return { main: formatCents(c.oneTimeCents), per: c.unit ? `per ${c.unit}` : 'one time' };
  if (c.kind === 'district') return { main: formatCents(c.yearlyCents || 0), per: 'per student / year' };
  if (interval === 'year' && c.yearlyCents) return { main: formatCents(c.yearlyCents), per: '/ year' };
  return { main: formatCents(c.monthlyCents || 0), per: '/ month' };
}

export default function PlajahPlansStore({ currentUserId, loadOrgs, searchCreators, client = planStore }: PlajahPlansStoreProps) {
  const sections = useMemo(() => storeSections(), []);
  const packs = useMemo(() => creditPackCards(), []);
  const [interval, setInterval] = useState<Interval>('month');
  const [orgs, setOrgs] = useState<Pick<Organization, 'id' | 'name'>[]>([]);
  const [orgId, setOrgId] = useState('');
  const [mine, setMine] = useState<MyPlans | null>(null);
  // Which plans can really be bought now at the shown price (live Stripe price exists and matches the catalog).
  const [onSale, setOnSale] = useState<OnSale | null>(null);
  useEffect(() => {
    let live = true;
    (client.onSale ? client.onSale() : Promise.resolve(null)).then(r => { if (live) setOnSale(r); });
    return () => { live = false; };
  }, [client]);
  const [picked, setPicked] = useState<PlanCard | { pack: (typeof packs)[number] } | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'info'; text: string } | null>(null);
  // "Support with Plajah+" from a creator page/shop (?support=<uid> or the event): that creator starts picked.
  const [supporting, setSupporting] = useState<{ uid: string; name: string } | null>(null);
  const [addRequest, setAddRequest] = useState<{ uid: string; name: string } | null>(null);
  useEffect(() => {
    const take = (uid: string | null) => {
      if (!uid) return;
      supportable(uid).then(r => {
        if (!r.ok) { setNotice({ kind: 'info', text: 'That creator can’t receive Plajah+ support yet.' }); return; }
        setSupporting({ uid, name: r.name || 'this creator' });
        setTimeout(() => document.getElementById('plans-plus')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
      });
    };
    take(supportFromUrl());
    const onEvent = (e: Event) => take(String((e as CustomEvent).detail?.uid || '') || null);
    window.addEventListener(SUPPORT_EVENT, onEvent);
    return () => window.removeEventListener(SUPPORT_EVENT, onEvent);
  }, []);
  const stopSupporting = () => {
    setSupporting(null);
    const q = new URLSearchParams(window.location.search);
    if (q.has(SUPPORT_PARAM)) { q.delete(SUPPORT_PARAM); window.history.replaceState(null, '', `${window.location.pathname}?${q}`); }
  };

  // Back from Stripe Checkout: say what happened, then clean the URL.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const result = q.get('checkout');
    if (!result) return;
    const name = catalogItem(q.get('sku'))?.name;
    setNotice(result === 'success'
      ? { kind: 'ok', text: `Thank you! ${name ? `${name} is` : 'Your purchase is'} being turned on. It shows under Your plans within a minute.` }
      : { kind: 'info', text: 'Checkout cancelled. Nothing was charged.' });
    q.delete('checkout'); q.delete('sku');
    window.history.replaceState(null, '', `${window.location.pathname}${q.toString() ? `?${q}` : ''}`);
  }, []);

  useEffect(() => {
    if (!currentUserId || !loadOrgs) return;
    loadOrgs(currentUserId).then(list => { setOrgs(list); if (list[0]) setOrgId(o => o || list[0].id); }).catch(() => setOrgs([]));
  }, [currentUserId, loadOrgs]);

  useEffect(() => {
    if (!currentUserId) { setMine(null); return; }
    let live = true;
    client.mine(orgId || undefined).then(r => { if (live && r.ok) setMine(r); });
    return () => { live = false; };
  }, [currentUserId, orgId, client]);

  const currentPlus = mine?.plus[0];
  const currentPlusSku = currentPlus ? (currentPlus.planId && PLUS_SKU_BY_PLAN[currentPlus.planId]) || TIER_PLAN[currentPlus.tier] : '';
  const isCurrent = (c: PlanCard) =>
    (c.kind === 'plus_plan' && c.sku === currentPlusSku) ||
    (c.kind === 'org_plan' && mine?.org?.planSku === c.sku) ||
    (c.kind === 'film' && !!mine?.personal.subscriptions.some(s => s.lines.some(l => l.sku === c.sku)));

  return (
    <div className="pb-16" style={{ color: 'var(--pj-text, #fff)' }}>
      {/* Hero */}
      <div className="rounded-[36px] p-6 sm:p-10 mb-8 relative overflow-hidden" style={{ ...glass, background: 'radial-gradient(120% 140% at 0% 0%, rgba(107,0,153,.35), transparent 60%), radial-gradient(100% 120% at 100% 100%, rgba(212,0,85,.22), transparent 55%), rgba(255,255,255,.03)' }}>
        <p className={eyebrow}>Plajah plans</p>
        <h1 className="mt-3 text-3xl sm:text-5xl font-black tracking-[-0.03em] leading-[1.02]" style={display}>Pick a plan. See exactly what you get.</h1>
        <p className="mt-3 max-w-2xl text-sm sm:text-base text-[color:var(--pj-text-muted)]">
          Every price is the full price. Storage, credits and downloads are listed in real numbers, with what credits actually make.
          Cancel any time from Manage billing. Go over your space and uploads pause — going over never deletes your files.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <div className="inline-flex p-1 rounded-full" style={glass} role="tablist" aria-label="Billing period">
            {(['month', 'year'] as const).map(i => (
              <button key={i} role="tab" aria-selected={interval === i} onClick={() => setInterval(i)}
                className="h-[34px] px-4 rounded-full text-xs font-bold transition-all"
                style={interval === i ? onBrand : { color: 'var(--pj-text-muted)' }}>
                {i === 'month' ? 'Monthly' : 'Yearly · 2 months free'}
              </button>
            ))}
          </div>
          {orgs.length > 0 && (
            <label className="inline-flex items-center gap-2 h-[42px] pl-4 pr-2 rounded-full text-xs" style={glass}>
              <Building2 size={14} className="text-[color:var(--pj-text-faint)]" />
              <span className="text-[color:var(--pj-text-faint)]">Organization</span>
              <span className="relative">
                <select value={orgId} onChange={e => setOrgId(e.target.value)} aria-label="Organization for org plans"
                  className="appearance-none bg-transparent font-bold pr-6 outline-none cursor-pointer">
                  {orgs.map(o => <option key={o.id} value={o.id} className="bg-black">{o.name}</option>)}
                </select>
                <ChevronDown size={12} className="absolute right-1 top-1/2 -translate-y-1/2 pointer-events-none text-[color:var(--pj-text-faint)]" />
              </span>
            </label>
          )}
        </div>
        <nav className="mt-6 flex gap-2 overflow-x-auto pb-1" aria-label="Plan sections">
          {sections.map(s => (
            <a key={s.id} href={`#plans-${s.id}`} className="shrink-0 h-[34px] px-4 inline-flex items-center rounded-full text-xs font-bold text-[color:var(--pj-text-muted)] hover:text-[color:var(--pj-text)]" style={glass}>{s.title}</a>
          ))}
        </nav>
      </div>

      {supporting && (
        <div role="status" className="mb-6 flex flex-wrap items-center gap-3 rounded-[24px] p-4 text-sm"
          style={{ ...glass, borderColor: 'rgba(212,0,85,.45)', background: 'var(--pj-magenta-soft, rgba(212,0,85,.12))' }}>
          <Heart size={18} className="shrink-0 text-[color:var(--pj-magenta,#D40055)]" />
          <span className="flex-1 min-w-[14rem]">
            {mine?.plus[0]?.subscriptionId
              ? <>Add <b>{supporting.name}</b> to the creators your Plajah+ backs.</>
              : <>Supporting <b>{supporting.name}</b>: pick a Plajah+ plan below and they get the creator share every month.</>}
          </span>
          {mine?.plus[0]?.subscriptionId && (
            <button onClick={() => setAddRequest(supporting)} className="h-[34px] px-4 rounded-full text-xs font-bold" style={onBrand}>Add {supporting.name}</button>
          )}
          <button onClick={stopSupporting} aria-label="Dismiss" className="text-[color:var(--pj-text-faint)] hover:text-[color:var(--pj-text)]"><X size={14} /></button>
        </div>
      )}

      {notice && (
        <div role="status" className="mb-6 flex items-start gap-3 rounded-[24px] p-4 text-sm"
          style={{ ...glass, borderColor: notice.kind === 'ok' ? 'rgba(6,214,160,.4)' : 'var(--pj-edge)' }}>
          {notice.kind === 'ok' ? <Check size={18} className="text-[color:var(--pj-success)] shrink-0" /> : <X size={18} className="text-[color:var(--pj-text-faint)] shrink-0" />}
          <span className="flex-1">{notice.text}</span>
          <button onClick={() => setNotice(null)} aria-label="Dismiss" className="text-[color:var(--pj-text-faint)] hover:text-[color:var(--pj-text)]"><X size={14} /></button>
        </div>
      )}

      {mine && <YourPlans mine={mine} orgId={orgId} orgName={orgs.find(o => o.id === orgId)?.name} client={client} searchCreators={searchCreators}
        addRequest={addRequest} onAddHandled={() => setAddRequest(null)}
        onCreatorsChanged={() => { stopSupporting(); client.mine(orgId || undefined).then(r => { if (r.ok) setMine(r); }); setNotice({ kind: 'ok', text: 'Your creators are updated. Your next payment supports them.' }); }} />}

      {sections.map(s => (
        <section key={s.id} id={`plans-${s.id}`} className="mb-12 scroll-mt-24">
          <p className={eyebrow}>{s.id === 'plus' ? 'For you' : s.id === 'org' ? 'For teams' : s.title}</p>
          <h2 className="mt-2 text-2xl sm:text-3xl font-black tracking-[-0.02em]" style={display}>{s.title}</h2>
          <p className="mt-1 mb-5 text-sm text-[color:var(--pj-text-muted)] max-w-2xl">{s.blurb}</p>
          <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
            {s.cards.map(c => (
              <PlanTile key={c.sku} card={c.comingSoon || cardOnSale(onSale, c.sku, interval, periodOf(c)) ? c : { ...c, comingSoon: true }} interval={interval} current={isCurrent(c)} featured={c.sku === 'all_access' || c.sku === 'org'}
                onPick={() => setPicked(c)} />
            ))}
            {s.id === 'credits' && packs.map(p => (
              <div key={p.id} className="rounded-[24px] p-5 flex flex-col" style={glass}>
                <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-[color:var(--pj-text-faint)]">Credit pack</p>
                <h3 className="mt-2 text-lg font-black" style={display}>{p.name}{p.bonusPct ? <span className="ml-2 text-xs font-bold text-[color:var(--pj-cyan)]">+{p.bonusPct}% bonus</span> : null}</h3>
                <p className="mt-1 text-2xl font-black" style={display}>{formatCents(p.priceCents)} <span className="text-xs font-bold text-[color:var(--pj-text-faint)]">one time</span></p>
                <p className="mt-3 text-[13px] text-[color:var(--pj-text-muted)] flex-1">{p.line} Lasts 12 months.</p>
                <div className="mt-4 flex items-center gap-2">
                  <button onClick={() => setPicked({ pack: p })} className="flex-1 h-[42px] rounded-full text-sm font-bold bg-[color:var(--pj-surface-2)] hover:bg-[color:var(--pj-surface-2)] transition-all">Buy credits</button>
                  <SaveButton item={{ kind: 'plan', refId: `pack_${p.id}`, title: `${p.name} credit pack`, sellerName: 'Plajah', priceCents: p.priceCents, href: '/?view=store&store=plans' }} />
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}

      <p className="text-xs text-[color:var(--pj-text-faint)] max-w-3xl">
        Prices in US dollars. Sales tax isn’t added. Card processing is handled by Stripe. When you pick a creator, their share of your plan goes to them.
        If you don’t pick one, that share stays with Plajah. Yearly plans are 10× the monthly price, and creators get 10 months of support.
      </p>

      {picked && (
        <ConfirmSheet picked={picked} interval={interval} onSale={onSale} orgs={orgs} orgId={orgId} setOrgId={setOrgId} supportCreator={supporting}
          signedIn={!!currentUserId} searchCreators={searchCreators} client={client} onClose={() => setPicked(null)} />
      )}
    </div>
  );
}

function PlanTile({ card: c, interval, current, featured, onPick }: { card: PlanCard; interval: Interval; current: boolean; featured: boolean; onPick: () => void }) {
  const price = priceLabel(c, interval);
  const saving = interval === 'year' ? yearlySaving(c) : 0;
  return (
    <div className="rounded-[24px] p-5 flex flex-col relative" style={{ ...glass, ...(featured ? { borderColor: 'rgba(212,0,85,.45)' } : {}), ...(c.comingSoon ? { opacity: 0.6 } : {}) }}>
      {(featured || current || c.comingSoon || c.badge) && (
        <span className="absolute top-4 right-4 text-[10px] font-bold uppercase tracking-[0.2em] px-2.5 py-1 rounded-full"
          style={current ? { background: 'var(--pj-success-soft)', color: 'var(--pj-success)' } : c.comingSoon ? { background: 'var(--pj-surface-2)', color: 'var(--pj-text-muted)' } : c.badge ? { background: 'var(--pj-orange-soft)', color: 'var(--pj-orange)' } : { background: 'var(--pj-magenta-soft)', color: '#ff7aa8' }}>
          {current ? 'Your plan' : c.comingSoon ? 'Coming soon' : c.badge || 'Popular'}
        </span>
      )}
      <h3 className="text-lg font-black pr-24 leading-tight" style={display}>{c.name}</h3>
      <p className="mt-1 text-[13px] text-[color:var(--pj-text-muted)]">{c.tagline}</p>
      <p className="mt-4 text-3xl font-black tracking-[-0.02em]" style={display}>
        {price.main} <span className="text-xs font-bold text-[color:var(--pj-text-faint)]">{price.per}</span>
      </p>
      {saving > 0 && <p className="text-xs font-bold text-[color:var(--pj-cyan)]">Save {formatCents(saving)} a year</p>}
      {c.notice && (
        <p className="mt-3 rounded-[12px] px-3 py-2 text-[12px] leading-snug text-[color:var(--pj-text-2)]" style={{ background: 'var(--pj-orange-soft)', border: '1px solid rgba(255,140,0,.3)' }}>{c.notice}</p>
      )}
      <ul className="mt-4 space-y-2 flex-1">
        {c.includes.map((line, i) => (
          <li key={i} className="flex gap-2 text-[13px] text-[color:var(--pj-text-2)]"><Check size={14} className="mt-0.5 shrink-0 text-[color:var(--pj-success)]" /><span>{line}</span></li>
        ))}
      </ul>
      <div className="mt-5 flex items-center gap-2">
        <button disabled={c.comingSoon || current} onClick={onPick}
          className="flex-1 h-[42px] rounded-full text-sm font-bold transition-all disabled:cursor-not-allowed"
          style={c.comingSoon || current ? { background: 'var(--pj-surface)', color: 'var(--pj-text-faint)' }
            : featured ? onBrand : { background: 'var(--pj-surface-2)' }}>
          {c.comingSoon ? 'Not available yet' : current ? 'Current plan' : c.kind === 'storage_addon' ? 'Add storage' : c.kind === 'downloads_topup' ? 'Buy downloads' : 'Choose'}
        </button>
        <SaveButton item={{ kind: 'plan', refId: c.sku, title: c.name, sellerName: 'Plajah', priceCents: c.monthlyCents ?? c.oneTimeCents ?? c.yearlyCents, href: '/?view=store&store=plans' }} />
      </div>
    </div>
  );
}

function YourPlans({ mine, orgId, orgName, client, searchCreators, onCreatorsChanged, addRequest, onAddHandled }: {
  mine: MyPlans; orgId: string; orgName?: string; client: typeof planStore;
  searchCreators?: PlajahPlansStoreProps['searchCreators']; onCreatorsChanged: () => void;
  addRequest?: { uid: string; name: string } | null; onAddHandled?: () => void;
}) {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [changing, setChanging] = useState(false);
  const [adding, setAdding] = useState<{ uid: string; name: string } | null>(null);
  useEffect(() => {
    if (!addRequest) return;
    setAdding(addRequest); setChanging(true); onAddHandled?.();
  }, [addRequest, onAddHandled]);
  const rows: { label: string; detail: string; manage?: () => Promise<any>; creators?: boolean }[] = [];
  const plus = mine.plus[0];
  const plusSku = plus ? (plus.planId && PLUS_SKU_BY_PLAN[plus.planId]) || TIER_PLAN[plus.tier] : '';
  if (plus) {
    const backs = plus.creators?.length ? ` · backs ${plus.creators.map(c => c.name).join(', ')}` : ' · no creator picked (share stays with Plajah)';
    rows.push({ label: catalogItem(plusSku)?.name || 'Plajah+', detail: `${plus.interval === 'year' ? 'Yearly' : 'Monthly'}${plus.cancelAtPeriodEnd ? ' · ends' : ' · renews'} ${plus.currentPeriodEnd ? new Date(plus.currentPeriodEnd).toLocaleDateString() : ''}${backs}`,
      manage: () => client.plusPortal(), creators: !!plus.subscriptionId && !plus.cancelAtPeriodEnd });
  }
  for (const s of mine.personal.subscriptions) {
    rows.push({ label: s.lines.map(l => catalogItem(l.sku)?.name).filter(Boolean).join(' + '), detail: `${s.cancelAtPeriodEnd ? 'Ends' : 'Renews'} ${s.currentPeriodEnd ? new Date(s.currentPeriodEnd).toLocaleDateString() : ''}`, manage: () => client.portal() });
  }
  if (mine.downloadsTopupBytes) rows.push({ label: 'Extra send downloads', detail: `+${bytesLabel(mine.downloadsTopupBytes)} this month` });
  for (const s of mine.org?.subscriptions || []) {
    rows.push({ label: `${orgName || 'Organization'}: ${s.lines.map(l => `${catalogItem(l.sku)?.name}${l.quantity > 1 ? ` × ${l.quantity}` : ''}`).join(' + ')}`,
      detail: `${s.cancelAtPeriodEnd ? 'Ends' : 'Renews'} ${s.currentPeriodEnd ? new Date(s.currentPeriodEnd).toLocaleDateString() : ''}`, manage: () => client.portal(orgId) });
  }
  if (!rows.length) return null;
  return (
    <div className="mb-10 rounded-[24px] p-5" style={glass}>
      <p className={eyebrow}>Your plans</p>
      <ul className="mt-3 divide-y divide-[color:var(--pj-edge)]">
        {rows.map((r, i) => (
          <li key={i} className="py-3 flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[12rem]"><p className="text-sm font-bold">{r.label}</p><p className="text-xs text-[color:var(--pj-text-faint)]">{r.detail}</p></div>
            {r.creators && (
              <button onClick={() => setChanging(true)} className="h-[34px] px-4 rounded-full text-xs font-bold bg-[color:var(--pj-surface-2)] inline-flex items-center gap-2">
                <Heart size={12} /> Change creators
              </button>
            )}
            {r.manage && (
              <button disabled={!!busy} onClick={async () => { setBusy(String(i)); setErr(''); const res = await r.manage!(); if (res && res.ok === false) setErr(res.error); setBusy(''); }}
                className="h-[34px] px-4 rounded-full text-xs font-bold bg-[color:var(--pj-surface-2)] hover:bg-[color:var(--pj-surface-2)] inline-flex items-center gap-2">
                {busy === String(i) ? <Loader2 size={12} className="animate-spin" /> : <CreditCard size={12} />} Manage billing
              </button>
            )}
          </li>
        ))}
      </ul>
      {err && <p className="mt-2 text-xs text-[color:var(--pj-danger)]">{err}</p>}
      {changing && plus?.subscriptionId && (
        <CreatorsSheet subscriptionId={plus.subscriptionId} current={plus.creators || []} add={adding} max={catalogItem(plusSku)?.maxCreators ?? 1}
          share={(catalogItem(plusSku)?.creatorCents || 0) * (plus.interval === 'year' ? 10 : 1)} perLabel={plus.interval === 'year' ? 'a year' : 'a month'}
          searchCreators={searchCreators} client={client} onClose={() => { setChanging(false); setAdding(null); }} onChanged={() => { setChanging(false); setAdding(null); onCreatorsChanged(); }} />
      )}
    </div>
  );
}

/** Change which creators a Plajah+ plan backs. The fee rule is stated before anything is charged. */
function CreatorsSheet({ subscriptionId, current, add, max, share, perLabel, searchCreators, client, onClose, onChanged }: {
  subscriptionId: string; current: { uid: string; name: string }[]; add?: { uid: string; name: string } | null; max: number; share: number; perLabel: string;
  searchCreators?: PlajahPlansStoreProps['searchCreators']; client: typeof planStore; onClose: () => void; onChanged: () => void;
}) {
  // A creator added from their page joins the list; on a full plan they replace the last spot (the fee notice says so).
  const [list, setList] = useState(() => {
    const base = current.slice(0, max);
    if (!add || base.some(c => c.uid === add.uid)) return base;
    return base.length < max ? [...base, add] : [...base.slice(0, max - 1), add];
  });
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Awaited<ReturnType<NonNullable<PlajahPlansStoreProps['searchCreators']>>>>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!searchCreators || q.trim().length < 2) { setFound([]); return; }
    const t = setTimeout(() => searchCreators(q.trim()).then(r => setFound(r.slice(0, 5))).catch(() => setFound([])), 250);
    return () => clearTimeout(t);
  }, [q, searchCreators]);
  const removing = current.filter(c => !list.some(x => x.uid === c.uid));
  const unchanged = !removing.length && list.length === current.length;
  const parts = list.length ? splitEvenly(share, list.length) : [];
  const save = async () => {
    setBusy(true); setErr('');
    const r = await client.changeCreators(subscriptionId, list.map(c => c.uid));
    if (r.ok === false) { setErr(r.error); setBusy(false); return; }
    if (!r.url) onChanged();   // a fee redirects to checkout; free changes are done
  };
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Change creators" onClick={e => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[90vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] p-6"
        style={{ background: 'color-mix(in srgb, var(--bg-color, #0e0a12) 97%, transparent)', color: 'var(--pj-text, #fff)', border: '1px solid var(--pj-edge)' }}>
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <p className={eyebrow}>Your Plajah+</p>
            <h2 className="mt-2 text-2xl font-black tracking-[-0.02em]" style={display}>Creators you support</h2>
            <p className="mt-1 text-sm text-[color:var(--pj-text-muted)]">{formatCents(share)} {perLabel}{max > 1 ? `, split evenly across up to ${max}` : ''}.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="w-[34px] h-[34px] rounded-full bg-[color:var(--pj-surface-2)] grid place-items-center"><X size={16} /></button>
        </div>
        <ul className="mt-4 space-y-1.5">
          {list.map((c, i) => (
            <li key={c.uid} className="flex items-center gap-2 text-sm rounded-[12px] px-3 py-2" style={glass}>
              <span className="font-bold truncate">{c.name}</span>
              <span className="ml-auto tabular-nums text-[color:var(--pj-text-muted)]">{formatCents(parts[i] || 0)}</span>
              <button onClick={() => setList(l => l.filter(x => x.uid !== c.uid))} aria-label={`Remove ${c.name}`} className="text-xs text-[color:var(--pj-text-faint)] hover:text-[color:var(--pj-text)]">Remove</button>
            </li>
          ))}
          {!list.length && <li className="text-xs text-[color:var(--pj-text-faint)]">No creators: your share stays with Plajah.</li>}
        </ul>
        {list.length < max && (
          <div className="mt-3">
            <div className="flex items-center gap-2 rounded-full px-3 h-[38px] bg-[color:var(--pj-surface)] border border-[color:var(--pj-edge)]">
              <Search size={14} className="text-[color:var(--pj-text-faint)]" />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Add a creator" aria-label="Add a creator" className="flex-1 bg-transparent text-sm outline-none" />
            </div>
            {found.length > 0 && (
              <ul className="mt-2 space-y-1">
                {found.map(u => (
                  <li key={u.uid}><button onClick={() => { setList(l => (l.some(x => x.uid === u.uid) ? l : [...l, { uid: u.uid, name: u.displayName || 'Creator' }].slice(0, max))); setQ(''); }}
                    className="w-full text-left px-3 py-2 rounded-[12px] hover:bg-[color:var(--pj-surface-2)] text-sm">{u.displayName}</button></li>
                ))}
              </ul>
            )}
          </div>
        )}
        <p className="mt-4 rounded-[16px] px-4 py-3 text-[13px] leading-snug" style={{ background: 'var(--pj-surface)', border: '1px solid var(--pj-edge)' }}>
          {removing.length
            ? <>Removing {removing.map(c => c.name).join(', ')} costs a one-time <b>$2.99</b> (free if they can no longer receive support). You’ll confirm it on Stripe.</>
            : 'Adding creators to an empty spot is free.'}
        </p>
        {err && <p className="mt-3 text-sm text-[color:var(--pj-danger)]" role="alert">{err}</p>}
        <button onClick={save} disabled={busy || unchanged} className="mt-4 w-full h-[50px] rounded-full font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50" style={onBrand}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Heart size={16} />}
          {removing.length ? 'Continue' : 'Save creators'}
        </button>
      </div>
    </div>,
    document.body,
  );
}

function Stepper({ value, set, min, max, label, unit }: { value: number; set: (n: number) => void; min: number; max: number; label: string; unit: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-[16px] px-4 py-3" style={glass}>
      <span className="text-sm text-[color:var(--pj-text-2)]">{label}</span>
      <div className="flex items-center gap-2">
        <button aria-label={`Fewer ${unit}`} onClick={() => set(Math.max(min, value - 1))} className="w-[34px] h-[34px] rounded-full bg-[color:var(--pj-surface-2)] grid place-items-center"><Minus size={14} /></button>
        <input type="number" inputMode="numeric" aria-label={label} value={value} min={min} max={max}
          onChange={e => set(Math.min(max, Math.max(min, Math.floor(Number(e.target.value) || min))))}
          className="w-20 text-center bg-transparent font-bold outline-none" />
        <button aria-label={`More ${unit}`} onClick={() => set(Math.min(max, value + 1))} className="w-[34px] h-[34px] rounded-full bg-[color:var(--pj-surface-2)] grid place-items-center"><Plus size={14} /></button>
      </div>
    </div>
  );
}

function ConfirmSheet({ picked, interval: startInterval, onSale, orgs, orgId, setOrgId, signedIn, searchCreators, client, onClose, supportCreator }: {
  picked: PlanCard | { pack: { id: string; name: string; priceCents: number; line: string } };
  supportCreator?: { uid: string; name: string } | null;
  interval: Interval; onSale: OnSale | null; orgs: Pick<Organization, 'id' | 'name'>[]; orgId: string; setOrgId: (id: string) => void; signedIn: boolean;
  searchCreators?: PlajahPlansStoreProps['searchCreators']; client: typeof planStore; onClose: () => void;
}) {
  const [interval, setInterval] = useState<Interval>(startInterval);
  const [locations, setLocations] = useState(0);
  const [students, setStudents] = useState(DISTRICT_MIN_STUDENTS);
  const [tb, setTb] = useState(1);
  const [creatorQ, setCreatorQ] = useState('');
  const [creators, setCreators] = useState<Awaited<ReturnType<NonNullable<PlajahPlansStoreProps['searchCreators']>>>>([]);
  // Creators this member backs: the plan's creator share splits evenly across them (server: recordCreatorSale).
  const [backed, setBacked] = useState<{ uid: string; name: string }[]>(() => ('pack' in picked || picked.kind !== 'plus_plan' || !supportCreator ? [] : [supportCreator]));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!searchCreators || creatorQ.trim().length < 2) { setCreators([]); return; }
    const t = setTimeout(() => searchCreators(creatorQ.trim()).then(r => setCreators(r.slice(0, 5))).catch(() => setCreators([])), 250);
    return () => clearTimeout(t);
  }, [creatorQ, searchCreators]);

  const isPack = 'pack' in picked;
  const card = isPack ? null : picked;
  const recurring = !!card && card.oneTimeCents === undefined;
  const hasYearly = !!card?.yearlyCents && card.kind !== 'district' && card.kind !== 'storage_addon';
  const needsOrg = !!card?.forOrg && card.kind !== 'entity_plus';
  const locItem = card?.kind === 'org_plan' ? catalogItem(card.sku === 'business' ? 'business_location' : 'org_location') : undefined;
  const locCents = locItem?.prices.find(p => p.interval === interval)?.unitAmountCents || 0;

  let totalCents = 0, per = '';
  if (isPack) { totalCents = picked.pack.priceCents; per = 'one time'; }
  else if (card!.kind === 'district') { totalCents = (card!.yearlyCents || 0) * students; per = 'a year'; }
  else if (card!.kind === 'downloads_topup') { totalCents = (card!.oneTimeCents || 0) * tb; per = 'one time'; }
  else {
    const baseCents = interval === 'year' && hasYearly ? card!.yearlyCents! : card!.monthlyCents || 0;
    totalCents = baseCents + (card!.kind === 'org_plan' ? locCents * locations : 0);
    per = interval === 'year' && hasYearly ? 'a year' : 'a month';
  }
  const creatorShare = card?.kind === 'plus_plan' ? (card.creatorCents || 0) * (interval === 'year' ? 10 : 1) : 0;
  const maxCreators = card?.kind === 'plus_plan' ? catalogItem(card.sku)?.maxCreators ?? 1 : 0;
  const shares = backed.length ? splitEvenly(creatorShare, backed.length) : [];

  const go = async () => {
    setBusy(true); setErr('');
    let r: { ok: boolean; error?: string };
    if (isPack) r = await client.creditPack(picked.pack.id);
    else if (card!.kind === 'plus_plan') r = await client.plus({ sku: card!.sku, interval, creatorIds: backed.map(c => c.uid) });
    else if (card!.kind === 'entity_plus') r = await client.entityPlus(orgId || '', interval);
    else r = await client.checkout({
      sku: card!.sku, interval: hasYearly ? interval : card!.kind === 'district' ? 'year' : 'month',
      ...(needsOrg ? { orgId } : {}),
      ...(card!.kind === 'org_plan' ? { extraLocations: locations } : {}),
      ...(card!.kind === 'district' ? { quantity: students } : {}),
      ...(card!.kind === 'downloads_topup' ? { quantity: tb } : {}),
    });
    if (r.ok === false) { setErr(r.error || 'Could not start checkout.'); setBusy(false); }
  };

  // Switching Monthly/Yearly here can land on a period that isn't on sale yet.
  const notOnSale = !!card && (!!card.comingSoon || !cardOnSale(onSale, card.sku, interval, periodOf(card)));
  const blocked = !signedIn || notOnSale || (needsOrg && !orgId) || (card?.kind === 'entity_plus' && !orgId);
  // Portal to <body>: app containers use transforms, which would pin a fixed sheet to them instead of the screen.
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Confirm purchase" onClick={e => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] p-6"
        style={{ background: 'color-mix(in srgb, var(--bg-color, #0e0a12) 97%, transparent)', color: 'var(--pj-text, #fff)', border: '1px solid var(--pj-edge)', boxShadow: '0 30px 80px rgba(0,0,0,.45)' }}>
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <p className={eyebrow}>Review</p>
            <h2 className="mt-2 text-2xl font-black tracking-[-0.02em]" style={display}>{isPack ? `${picked.pack.name} credit pack` : card!.name}</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="w-[34px] h-[34px] rounded-full bg-[color:var(--pj-surface-2)] grid place-items-center"><X size={16} /></button>
        </div>

        <div className="mt-5 space-y-3">
          {hasYearly && (
            <div className="grid grid-cols-2 gap-2">
              {(['month', 'year'] as const).map(i => (
                <button key={i} onClick={() => setInterval(i)} className="h-[42px] rounded-full text-sm font-bold"
                  style={interval === i ? { background: 'var(--pj-surface-2)', border: '1px solid var(--pj-text-faint)' } : glass}>
                  {i === 'month' ? `Monthly ${formatCents(card!.monthlyCents || 0)}` : `Yearly ${formatCents(card!.yearlyCents || 0)}`}
                </button>
              ))}
            </div>
          )}

          {(needsOrg || card?.kind === 'entity_plus') && (
            orgs.length ? (
              <label className="flex items-center justify-between gap-3 rounded-[16px] px-4 py-3" style={glass}>
                <span className="text-sm text-[color:var(--pj-text-2)]">For</span>
                <select value={orgId} onChange={e => setOrgId(e.target.value)} className="bg-transparent font-bold outline-none text-right max-w-[60%]">
                  {orgs.map(o => <option key={o.id} value={o.id} className="bg-black">{o.name}</option>)}
                </select>
              </label>
            ) : (
              <p className="rounded-[16px] px-4 py-3 text-sm text-[color:var(--pj-text-muted)]" style={glass}>Create or join an organization in Elevate first. Its owner or finance team buys its plan.</p>
            )
          )}

          {card?.kind === 'org_plan' && <Stepper value={locations} set={setLocations} min={0} max={MAX_EXTRA_LOCATIONS} label={`Extra locations (${formatCents(locCents)} each)`} unit="locations" />}
          {card?.kind === 'district' && <Stepper value={students} set={setStudents} min={DISTRICT_MIN_STUDENTS} max={200000} label="Students" unit="students" />}
          {card?.kind === 'downloads_topup' && <Stepper value={tb} set={setTb} min={1} max={MAX_TOPUP_TB} label="Terabytes" unit="TB" />}

          {card?.kind === 'plus_plan' && (
            <div className="rounded-[16px] p-4" style={glass}>
              <p className="text-sm font-bold">
                {maxCreators > 1 ? `Creators you support (up to ${maxCreators})` : 'Creator you support'}{' '}
                <span className="text-[color:var(--pj-text-faint)] font-normal">({formatCents(creatorShare)} {interval === 'year' ? 'a year' : 'a month'}{maxCreators > 1 ? ', split evenly' : ''})</span>
              </p>
              {backed.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {backed.map((c, i) => (
                    <li key={c.uid} className="flex items-center justify-between gap-2 text-sm">
                      <span className="font-bold truncate">{c.name}</span>
                      <span className="ml-auto text-[color:var(--pj-text-muted)] tabular-nums">{formatCents(shares[i] || 0)}</span>
                      <button onClick={() => setBacked(p => p.filter(x => x.uid !== c.uid))} aria-label={`Remove ${c.name}`}
                        className="text-xs text-[color:var(--pj-text-faint)] hover:text-[color:var(--pj-text)]">Remove</button>
                    </li>
                  ))}
                </ul>
              )}
              {backed.length < maxCreators && (
                <>
                  <div className="mt-2 flex items-center gap-2 rounded-full px-3 h-[38px] bg-[color:var(--pj-surface)] border border-[color:var(--pj-edge)]">
                    <Search size={14} className="text-[color:var(--pj-text-faint)]" />
                    <input value={creatorQ} onChange={e => setCreatorQ(e.target.value)} placeholder="Search creators" aria-label="Search creators" className="flex-1 bg-transparent text-sm outline-none" />
                  </div>
                  {creators.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {creators.map(u => (
                        <li key={u.uid}><button onClick={() => { setBacked(p => (p.some(x => x.uid === u.uid) ? p : [...p, { uid: u.uid, name: u.displayName || 'Creator' }].slice(0, maxCreators))); setCreatorQ(''); }}
                          className="w-full text-left px-3 py-2 rounded-[12px] hover:bg-[color:var(--pj-surface-2)] text-sm flex items-center gap-2">
                          {u.photoURL ? <img src={u.photoURL} alt="" className="w-6 h-6 rounded-full object-cover" /> : <span className="w-6 h-6 rounded-full bg-[color:var(--pj-surface-2)]" />}
                          {u.displayName}
                        </button></li>
                      ))}
                    </ul>
                  )}
                  {backed.length === 0 && <p className="mt-2 text-xs text-[color:var(--pj-text-faint)]">No creator picked? Then this share stays with Plajah.</p>}
                </>
              )}
            </div>
          )}

          {card?.notice && (
            <p className="rounded-[16px] px-4 py-3 text-[13px] leading-snug text-[color:var(--pj-text-2)]" style={{ background: 'var(--pj-orange-soft)', border: '1px solid rgba(255,140,0,.3)' }}>
              <b>Early access.</b> {card.notice}
            </p>
          )}
          <ul className="space-y-1.5 pt-1">
            {(isPack ? [picked.pack.line, 'Credits last 12 months.'] : card!.includes).map((l, i) => (
              <li key={i} className="flex gap-2 text-[13px] text-[color:var(--pj-text-muted)]"><Check size={14} className="mt-0.5 shrink-0 text-[color:var(--pj-success)]" />{l}</li>
            ))}
          </ul>

          <div className="rounded-[16px] p-4 flex items-baseline justify-between" style={{ ...glass, borderColor: 'var(--pj-edge)' }}>
            <span className="text-sm text-[color:var(--pj-text-muted)]">{recurring ? 'You pay' : 'Total'}</span>
            <span className="text-2xl font-black" style={display}>{formatCents(totalCents)} <span className="text-xs font-bold text-[color:var(--pj-text-faint)]">{per}</span></span>
          </div>
          <p className="text-xs text-[color:var(--pj-text-faint)]">
            {recurring
              ? `Renews automatically ${per.replace('a ', 'every ')} until you cancel. Cancel any time from Manage billing; you keep the plan until the period ends.`
              : 'Charged once. Nothing renews.'}
            {card?.kind === 'plus_plan' && backed.length === 1 ? ` ${formatCents(creatorShare)} of each payment goes to ${backed[0].name}.` : ''}
            {card?.kind === 'plus_plan' && backed.length > 1 ? ` ${formatCents(creatorShare)} of each payment is split evenly between ${backed.map(c => c.name).join(', ')}.` : ''}
          </p>
        </div>

        {err && <p className="mt-3 text-sm text-[color:var(--pj-danger)]" role="alert">{err}</p>}
        <button onClick={go} disabled={busy || blocked}
          className="mt-5 w-full h-[50px] rounded-full font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
          style={onBrand}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
          {!signedIn ? 'Sign in to continue' : notOnSale ? `Not on sale yet${hasYearly ? ` — try ${interval === 'year' ? 'Monthly' : 'Yearly'}` : ''}` : 'Continue to secure checkout'}
        </button>
        <p className="mt-2 text-center text-[11px] text-[color:var(--pj-text-faint)]">Payment on Stripe’s secure page. You can review before paying.</p>
      </div>
    </div>,
    document.body,
  );
}
