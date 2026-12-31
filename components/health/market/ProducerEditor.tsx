// Self-serve producer studio for Plajah Local Market.
// Supports produce farms, butchers, dairies/creameries, fresh seafood fisheries,
// plant nurseries (fresh herbs & spices), and honey/ferments pantry makers.

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Megaphone, Plus, ShieldCheck, Store, Trash2 } from 'lucide-react';
import type { MarketApi, MyProducerResponse } from '../../../services/market/client';
import {
  FULFILLMENT_MODES,
  MARKET_LIMITS,
  MARKET_SAFETY_STATEMENT,
  PRODUCER_CATEGORIES,
  PRODUCER_CERTIFICATIONS,
  cleanStringList,
  emptyProducerDraft,
  parseProducerDraft,
  type FulfillmentMode,
  type PickupShed,
  type ProducerCategory,
  type ProducerDraft,
  type SubscriptionPlanSummary,
} from '../../../services/market/types';
import { card, chip, ghost, muted, primary } from '../hub/ui';

const field = 'w-full min-h-[44px] rounded-2xl border border-white/15 bg-black/40 px-4 py-2.5 text-sm text-white placeholder:text-[#8E8C9E] focus:outline-none focus:border-[#D40055]';
const label = 'block space-y-1.5 text-xs font-semibold text-[#DAD8E6]';
const section = `${card} p-5 space-y-4`;

const HOST_KIND_OPTIONS: Array<{ id: NonNullable<PickupShed['hostKind']>; label: string }> = [
  { id: 'public_market', label: 'Public market shed' },
  { id: 'farm_stand', label: 'Farm stand / nursery / storefront' },
  { id: 'elevate_org', label: 'Church / Elevate community hub' },
  { id: 'trainer_hub', label: 'Gym / Trainer pickup hub' },
  { id: 'dock_shop', label: 'Dockside / fishery / butcher counter' },
];

interface Props {
  api: MarketApi;
  onOpenAdCreator?: () => void;
  onSaved?: () => void;
}

export const ProducerEditor: React.FC<Props> = ({ api, onOpenAdCreator, onSaved }) => {
  const [loaded, setLoaded] = useState(false);
  const [statusInfo, setStatusInfo] = useState<MyProducerResponse | null>(null);
  const [draft, setDraft] = useState<ProducerDraft>(emptyProducerDraft);
  const [offeringsText, setOfferingsText] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ bad?: boolean; text: string } | null>(null);

  const hydrate = useCallback((res: MyProducerResponse) => {
    setStatusInfo(res);
    if (res.producer) {
      const parsed = parseProducerDraft(res.producer);
      setDraft(parsed);
      setOfferingsText(parsed.offerings.join(', '));
    } else {
      setDraft(emptyProducerDraft());
      setOfferingsText('');
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    let live = true;
    api.myProducer()
      .then(res => { if (live) hydrate(res); })
      .catch(e => {
        if (!live) return;
        setNote({ bad: true, text: e instanceof Error ? e.message : 'Could not load your listing.' });
        setLoaded(true);
      });
    return () => { live = false; };
  }, [api, hydrate]);

  const set = <K extends keyof ProducerDraft>(key: K, value: ProducerDraft[K]) =>
    setDraft(d => ({ ...d, [key]: value }));

  const toggleCategory = (id: ProducerCategory) => {
    setDraft(d => {
      if (d.categories.includes(id)) return { ...d, categories: d.categories.filter(c => c !== id) };
      if (d.categories.length >= MARKET_LIMITS.categories) return d;
      return { ...d, categories: [...d.categories, id] };
    });
  };

  const toggleMode = (id: FulfillmentMode) => {
    setDraft(d => {
      const next = d.modes.includes(id) ? d.modes.filter(m => m !== id) : [...d.modes, id];
      const sub: SubscriptionPlanSummary | null = next.includes('subscription')
        ? (d.subscription ?? { title: '', cadence: 'weekly', priceHint: '', summary: '' })
        : null;
      return { ...d, modes: next, subscription: sub };
    });
  };

  const toggleCert = (cert: string) => {
    setDraft(d => {
      if (d.certifications.includes(cert)) return { ...d, certifications: d.certifications.filter(c => c !== cert) };
      if (d.certifications.length >= MARKET_LIMITS.certifications) return d;
      return { ...d, certifications: [...d.certifications, cert] };
    });
  };

  const updateShed = (idx: number, patch: Partial<PickupShed>) => {
    set('pickupSheds', draft.pickupSheds.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const updateSub = (patch: Partial<SubscriptionPlanSummary>) => {
    const base: SubscriptionPlanSummary = draft.subscription ?? { title: '', cadence: 'weekly', priceHint: '', summary: '' };
    set('subscription', { ...base, ...patch });
  };

  const buildPayload = (listed: boolean): ProducerDraft => ({
    ...draft,
    offerings: cleanStringList(offeringsText, MARKET_LIMITS.offerings, MARKET_LIMITS.offeringLen),
    listed,
  });

  const save = async (listed: boolean) => {
    setBusy(true);
    setNote(null);
    try {
      const res = await api.saveProducer(buildPayload(listed));
      hydrate(res);
      onSaved?.();
      if (listed && !res.listed) {
        setNote({ bad: true, text: 'Saved as draft. Complete the remaining items below to publish in the directory.' });
      } else {
        setNote({ text: res.listed ? 'Published! Households, restaurants, and orgs can now find you in Local Market.' : 'Draft saved. Only you can see it.' });
      }
    } catch (e) {
      setNote({ bad: true, text: e instanceof Error ? e.message : 'Could not save listing.' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setNote(null);
    try {
      await api.deleteProducer();
      hydrate({ producer: null, missing: [], listed: false });
      onSaved?.();
      setNote({ text: 'Your listing has been removed from Local Market.' });
    } catch (e) {
      setNote({ bad: true, text: e instanceof Error ? e.message : 'Could not remove listing.' });
    } finally {
      setBusy(false);
    }
  };

  if (!loaded) return <p role="status" className={`text-sm ${muted}`}>Loading your producer profile…</p>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={`text-sm ${muted}`}>
          {statusInfo?.listed
            ? 'Your listing is live in Plajah Local Market and eligible for recipe & herb ingredient matches.'
            : 'Draft mode — complete the fields below and confirm food-safety terms to go live.'}
        </p>
        {statusInfo?.listed && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3 py-1 text-xs font-semibold text-emerald-300">
            <Check size={13} /> Live in directory
          </span>
        )}
      </div>

      {/* Identity & categories */}
      <section className={section}>
        <h3 className="text-lg font-semibold text-white">About your farm, butcher, dairy, fishery, or nursery</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={label}>
            Business or farm name
            <input className={field} value={draft.name} maxLength={MARKET_LIMITS.name} placeholder="Gratiot Valley Greens" onChange={e => set('name', e.target.value)} />
          </label>
          <label className={label}>
            Short tagline
            <input className={field} value={draft.tagline} maxLength={MARKET_LIMITS.tagline} placeholder="Heirloom produce, fresh herbs & Saturday market drops" onChange={e => set('tagline', e.target.value)} />
          </label>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-[#DAD8E6]">Categories (choose up to {MARKET_LIMITS.categories})</legend>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {PRODUCER_CATEGORIES.map(c => {
              const on = draft.categories.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleCategory(c.id)}
                  className={`p-3 rounded-2xl border text-left transition-colors ${on ? 'border-white bg-white/10 text-white' : 'border-white/12 bg-black/30 text-[#DAD8E6] hover:border-white/30'}`}
                >
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: c.accent }} />
                    <span className="text-sm font-semibold">{c.label}</span>
                  </div>
                  <p className={`text-[11px] mt-1 leading-snug ${muted}`}>{c.desc}</p>
                </button>
              );
            })}
          </div>
        </fieldset>

        <label className={label}>
          What you grow, cut, catch, or craft (comma-separated — powers recipe &amp; herb matching)
          <textarea
            className={`${field} min-h-[84px]`}
            value={offeringsText}
            placeholder="heirloom tomatoes, leafy greens, holy basil, turmeric, ginger, grass-fed beef, whole milk, lake whitefish, raw honey"
            onChange={e => setOfferingsText(e.target.value)}
          />
        </label>

        <label className={label}>
          Story, growing/sourcing practices &amp; ordering notes
          <textarea className={`${field} min-h-[100px]`} value={draft.about} maxLength={MARKET_LIMITS.about} onChange={e => set('about', e.target.value)} />
        </label>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className={label}>City <input className={field} value={draft.city} maxLength={MARKET_LIMITS.city} placeholder="Detroit" onChange={e => set('city', e.target.value)} /></label>
          <label className={label}>State / Region <input className={field} value={draft.region} maxLength={MARKET_LIMITS.region} placeholder="MI" onChange={e => set('region', e.target.value)} /></label>
          <label className={label}>Country <input className={field} value={draft.country} maxLength={MARKET_LIMITS.country} placeholder="US" onChange={e => set('country', e.target.value)} /></label>
        </div>
      </section>

      {/* Ways to buy + Pickup sheds */}
      <section className={section}>
        <h3 className="text-lg font-semibold text-white">Pickup drops, subscriptions &amp; wholesale</h3>
        <div className="grid gap-2 sm:grid-cols-3">
          {FULFILLMENT_MODES.map(m => {
            const on = draft.modes.includes(m.id);
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={on}
                onClick={() => toggleMode(m.id)}
                className={`p-3 rounded-2xl border text-left transition-colors ${on ? 'border-white bg-white/10 text-white' : 'border-white/12 bg-black/30 text-[#DAD8E6] hover:border-white/30'}`}
              >
                <p className="text-sm font-semibold">{m.label}</p>
                <p className={`text-[11px] mt-1 leading-snug ${muted}`}>{m.desc}</p>
              </button>
            );
          })}
        </div>

        {/* Pickup sheds */}
        <div className="space-y-3 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[#DAD8E6]">Pickup sheds &amp; weekly drop windows</p>
              <p className={`text-xs ${muted}`}>List your market shed, farm stand, dock, or partner Elevate church / Trainer hub.</p>
            </div>
            {draft.pickupSheds.length < MARKET_LIMITS.sheds && (
              <button
                type="button"
                className={ghost}
                onClick={() => set('pickupSheds', [...draft.pickupSheds, { name: '', window: '', area: '', hostKind: 'public_market' }])}
              >
                <Plus size={14} /> Add pickup shed
              </button>
            )}
          </div>
          {draft.pickupSheds.map((shed, idx) => (
            <div key={idx} className="rounded-2xl border border-white/10 bg-black/30 p-3 space-y-2">
              <div className="grid gap-2 sm:grid-cols-3">
                <input className={field} value={shed.name} placeholder="City Market Shed 3" aria-label={`Pickup shed ${idx + 1} name`} onChange={e => updateShed(idx, { name: e.target.value })} />
                <input className={field} value={shed.window} placeholder="Sat 7:00–11:30 AM" aria-label={`Pickup shed ${idx + 1} window`} onChange={e => updateShed(idx, { window: e.target.value })} />
                <input className={field} value={shed.area} placeholder="Neighborhood or cross-streets" aria-label={`Pickup shed ${idx + 1} area`} onChange={e => updateShed(idx, { area: e.target.value })} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={shed.hostKind || 'public_market'}
                  aria-label={`Pickup shed ${idx + 1} type`}
                  onChange={e => updateShed(idx, { hostKind: e.target.value as PickupShed['hostKind'] })}
                  className="h-10 rounded-full border border-white/15 bg-[#0B0B10] px-4 text-xs text-white"
                >
                  {HOST_KIND_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                </select>
                <button
                  type="button"
                  aria-label={`Remove pickup shed ${idx + 1}`}
                  onClick={() => set('pickupSheds', draft.pickupSheds.filter((_, j) => j !== idx))}
                  className={`${ghost} ml-auto !h-10`}
                >
                  <Trash2 size={14} /> Remove
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Optional subscription / CSA summary */}
        {draft.modes.includes('subscription') && (
          <div className="rounded-2xl border border-emerald-400/20 bg-emerald-950/15 p-4 space-y-3">
            <p className="text-sm font-semibold text-emerald-200">Farm Plan / Subscription (CSA) details</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <input className={field} value={draft.subscription?.title ?? ''} placeholder="Saturday Harvest Share" aria-label="Subscription title" onChange={e => updateSub({ title: e.target.value })} />
              <select
                value={draft.subscription?.cadence ?? 'weekly'}
                aria-label="Subscription cadence"
                onChange={e => updateSub({ cadence: e.target.value as SubscriptionPlanSummary['cadence'] })}
                className={field}
              >
                <option value="weekly">Weekly</option>
                <option value="biweekly">Every 2 weeks</option>
                <option value="monthly">Monthly</option>
                <option value="seasonal">Seasonal share</option>
              </select>
              <input className={field} value={draft.subscription?.priceHint ?? ''} placeholder="$34 / week" aria-label="Subscription price hint" onChange={e => updateSub({ priceHint: e.target.value })} />
            </div>
            <input className={field} value={draft.subscription?.summary ?? ''} placeholder="What members get in each box or share" aria-label="Subscription summary" onChange={e => updateSub({ summary: e.target.value })} />
          </div>
        )}

        {/* EBT & Certifications */}
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" aria-pressed={draft.acceptsEbt} className={chip(draft.acceptsEbt)} onClick={() => setDraft(d => ({ ...d, acceptsEbt: !d.acceptsEbt, acceptsDoubleUp: !d.acceptsEbt ? d.acceptsDoubleUp : false }))}>
            Accepts SNAP / EBT at pickup
          </button>
          {draft.acceptsEbt && (
            <button type="button" aria-pressed={draft.acceptsDoubleUp} className={chip(draft.acceptsDoubleUp)} onClick={() => set('acceptsDoubleUp', !draft.acceptsDoubleUp)}>
              Double Up Food Bucks
            </button>
          )}
        </div>

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-[#DAD8E6]">Licenses &amp; practices (stated by you, not inspected by Plajah)</legend>
          <div className="flex flex-wrap gap-2">
            {PRODUCER_CERTIFICATIONS.map(cert => (
              <button key={cert} type="button" aria-pressed={draft.certifications.includes(cert)} className={chip(draft.certifications.includes(cert))} onClick={() => toggleCert(cert)}>
                {cert}
              </button>
            ))}
          </div>
        </fieldset>
      </section>

      {/* Direct checkout, Plajah Store & Cross-Plajah Advertising */}
      <section className={section}>
        <h3 className="text-lg font-semibold text-white">Direct ordering &amp; Plajah spotlight</h3>
        <p className={`text-xs ${muted}`}>
          Plajah never holds your money. Link your existing Plajah Store (Stripe Connect direct — 0% Plajah fee with Plajah+, 5% standard; supports live booth Kiosk mode + online pickup) or link your own order page.
        </p>

        <div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={draft.usePlajahStore} className={chip(draft.usePlajahStore)} onClick={() => set('usePlajahStore', !draft.usePlajahStore)}>
            <span className="inline-flex items-center gap-1.5"><Store size={14} /> Link my Plajah Store</span>
          </button>
          <button type="button" aria-pressed={draft.promoteAcrossPlajah} className={chip(draft.promoteAcrossPlajah)} onClick={() => set('promoteAcrossPlajah', !draft.promoteAcrossPlajah)}>
            <span className="inline-flex items-center gap-1.5"><Megaphone size={14} /> Ready to advertise across Plajah</span>
          </button>
        </div>

        {draft.promoteAcrossPlajah && (
          <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-amber-100 leading-relaxed flex-1 min-w-[14rem]">
              Once listed, choose <strong>Local Farm / Market</strong> inside Plajah Ad Creator to run a local billboard ad across feeds &amp; channels pointing straight to your drop schedule.
            </p>
            {onOpenAdCreator && (
              <button type="button" className={ghost} onClick={onOpenAdCreator}>
                <Megaphone size={14} /> Open Ad Creator
              </button>
            )}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className={label}>Order-ahead link (https://) <input className={field} value={draft.orderUrl} placeholder="https://..." onChange={e => set('orderUrl', e.target.value)} /></label>
          <label className={label}>Subscription / CSA link (https://) <input className={field} value={draft.subscriptionUrl} placeholder="https://..." onChange={e => set('subscriptionUrl', e.target.value)} /></label>
          <label className={label}>Website (https://) <input className={field} value={draft.website} placeholder="https://..." onChange={e => set('website', e.target.value)} /></label>
          <label className={label}>Public contact (email or phone) <input className={field} value={draft.contact} placeholder="orders@yourfarm.com" onChange={e => set('contact', e.target.value)} /></label>
        </div>
      </section>

      {/* Safety & compliance */}
      <section className={section}>
        <label className="flex items-start gap-3 text-xs text-[#E4E2EE] leading-relaxed cursor-pointer">
          <input
            type="checkbox"
            checked={draft.safetyAck}
            onChange={e => set('safetyAck', e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded accent-[#D40055]"
          />
          <span><strong className="text-white inline-flex items-center gap-1"><ShieldCheck size={14} className="text-[#06D6A0]" /> Producer statement:</strong> {MARKET_SAFETY_STATEMENT}</span>
        </label>

        {statusInfo && statusInfo.missing.length > 0 && (
          <div className="rounded-2xl border border-amber-300/30 bg-amber-300/10 p-3.5 space-y-1 text-xs text-amber-100">
            <p className="font-semibold">Needed before publishing:</p>
            <ul className="list-disc pl-5 space-y-0.5">
              {statusInfo.missing.map(m => <li key={m}>{m}</li>)}
            </ul>
          </div>
        )}

        {note && (
          <p role="status" className={`text-sm ${note.bad ? 'text-rose-300' : 'text-emerald-300'}`}>{note.text}</p>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <button type="button" disabled={busy} className={primary} onClick={() => void save(true)}>
            {busy ? 'Saving…' : statusInfo?.listed ? 'Update live listing' : 'Publish to Local Market'}
          </button>
          <button type="button" disabled={busy} className={ghost} onClick={() => void save(false)}>
            Save private draft
          </button>
          {statusInfo?.producer && (
            <button type="button" disabled={busy} className={`${ghost} ml-auto text-rose-200 hover:border-rose-400/50`} onClick={() => void remove()}>
              <Trash2 size={14} /> Remove listing
            </button>
          )}
        </div>
      </section>
    </div>
  );
};

export default ProducerEditor;
