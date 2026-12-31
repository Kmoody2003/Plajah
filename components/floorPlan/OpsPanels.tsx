/**
 * Live and Vendors panels.
 *  Live    — headcount, meals and arrivals fed from the host's Plajah Evite and ticketed event; apply or auto-sync
 *            the plan to the seat target; send guests to Seating.
 *  Vendors — the shared vendor book (music-artist vendors + this plan's + discovery), and quote requests
 *            prefilled from the live materials list, sent with Plajah Drive Send or email.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Radio, RefreshCw, Link2, Users, Send, Mail, Copy, Search, Plus, Star, Globe, Phone, Loader2 } from 'lucide-react';
import { computeLiveMetrics, eventFacts, guestsFromFeed, needsResync, type EviteSnapshot, type LiveMetrics, type TicketSnapshot } from '../../services/floorPlan/liveFeed';
import { fetchEviteSnapshot, fetchTicketSnapshot, listSources, type SourceOption } from '../../services/floorPlan/liveFeedClient';
import { ARTIST_BOOK_KEY, artistBookVendors, buildQuoteRequest, categoriesNeeded, mailtoFor, quoteRequestCsv, quoteRequestHtml, quoteRequestText, VENDOR_CATEGORY_LABEL, type PlanVendor, type VendorCategory } from '../../services/floorPlan/vendors';
import { planFingerprintOf } from '../../services/floorPlan/integrity';
import { planToSvg } from '../../services/floorPlan/export';
import { autoLayout } from '../../services/floorPlan/layout';
import type { FloorPlan } from '../../services/floorPlan/model';
import type { Guest } from '../../services/floorPlan/seating';
import { Btn, Empty, Field, Section, Stat, Toggle, inputCls } from './ui';

// ── Live ─────────────────────────────────────────────────────────────────────────────────────────────────────

export function LivePanel({ plan, onChange, signedIn, onGuests }: { plan: FloorPlan; onChange: (p: FloorPlan, label?: string) => void; signedIn: boolean; onGuests: (g: Guest[]) => void }) {
  const links = plan.links || {};
  const [sources, setSources] = useState<SourceOption[] | null>(null);
  const [evite, setEvite] = useState<EviteSnapshot | null>(null);
  const [tickets, setTickets] = useState<TicketSnapshot | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');

  const refresh = useCallback(async () => {
    if (!links.eviteId && !links.eventId) return;
    setBusy(true); setErr('');
    try {
      const [e, t] = await Promise.all([links.eviteId ? fetchEviteSnapshot(links.eviteId) : null, links.eventId ? fetchTicketSnapshot(links.eventId) : null]);
      setEvite(e); setTickets(t);
    } catch (x: any) { setErr(x?.message || String(x)); } finally { setBusy(false); }
  }, [links.eviteId, links.eventId]);

  useEffect(() => { if (signedIn && !sources) listSources().then(setSources).catch(e => setErr(e.message)); }, [signedIn, sources]);
  useEffect(() => { void refresh(); const t = setInterval(() => void refresh(), 60_000); return () => clearInterval(t); }, [refresh]);

  const m: LiveMetrics | null = useMemo(() => (evite || tickets ? computeLiveMetrics(plan, evite, tickets) : null), [plan, evite, tickets]);
  const applyTarget = useCallback((label: string) => {
    if (!m) return;
    const next = autoLayout({ ...plan, brief: { ...plan.brief, guestCount: m.seatTarget } }).plan;
    onChange({ ...next, links: { ...links, facts: { ...(links.facts || { title: plan.brief.title }), ...(eventFacts(evite, tickets) || {}) } } }, label);
  }, [m, plan, links, evite, tickets, onChange]);

  // Auto-sync: follow the feed when the drift is real; locked and hand-placed items stay where they are.
  useEffect(() => { if (links.autoSync && m && needsResync(m, plan)) applyTarget('Live sync'); }, [links.autoSync, m?.seatTarget]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!signedIn) return <Empty>Sign in to link this floor plan to your Plajah invitation and ticketed event — headcount, meal counts and arrivals then flow in live.</Empty>;
  const setLink = (patch: Partial<NonNullable<FloorPlan['links']>>) => onChange({ ...plan, links: { ...links, ...patch } }, 'Link source');

  return (
    <div className="space-y-4">
      <Section title="Sources" right={<button type="button" aria-label="Refresh" onClick={() => void refresh()} className="text-white/45 hover:text-white">{busy ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}</button>}>
        <Field label="Invitation (RSVPs)">
          <select className={inputCls} value={links.eviteId || ''} onChange={e => setLink({ eviteId: e.target.value || undefined })}>
            <option value="">Not linked</option>{(sources || []).filter(s => s.kind === 'evite').map(s => <option key={s.id} value={s.id}>{s.title} — {s.detail}</option>)}
          </select>
        </Field>
        <Field label="Ticketed event (sales & check-in)">
          <select className={inputCls} value={links.eventId || ''} onChange={e => setLink({ eventId: e.target.value || undefined })}>
            <option value="">Not linked</option>{(sources || []).filter(s => s.kind === 'event').map(s => <option key={s.id} value={s.id}>{s.title} — {s.detail}</option>)}
          </select>
        </Field>
        {sources && !sources.length && <p className="text-[10px] text-white/40">No invitations or ticketed events on your account yet.</p>}
      </Section>
      {m ? (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Confirmed" value={m.confirmed} />
            <Stat label="Maybe" value={m.maybes} />
            <Stat label="Tickets" value={m.ticketCapacity ? `${m.ticketsSold}/${m.ticketCapacity}` : m.ticketsSold} />
            <Stat label="Expected" value={m.expected} />
            <Stat label="Seat target" value={m.seatTarget} />
            <Stat label="Seats on plan" value={m.seatsOnPlan} tone={m.seatDelta >= 0 ? 'good' : 'bad'} />
          </div>
          <p className={`text-[11px] ${m.seatDelta < 0 ? 'text-red-300' : m.seatDelta > Math.max(10, m.seatTarget * 0.1) ? 'text-amber-300' : 'text-emerald-300'}`}>
            {m.seatDelta < 0 ? `${-m.seatDelta} seats short of the expected turnout.` : m.seatDelta > Math.max(10, m.seatTarget * 0.1) ? `${m.seatDelta} more seats than expected — empty tables read as low turnout.` : 'Seating matches the expected turnout.'}
            {' '}Expected = yes × 88% + maybe × 50% × 88% + tickets × 95% (planner no-show rules), plus a small buffer.
          </p>
          {m.checkedIn > 0 && <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-2.5 text-[12px] text-sky-200"><Radio size={12} className="mr-1 inline" />{m.checkedIn} checked in · room {m.roomFillPct}% full</div>}
          <div className="flex flex-wrap gap-2">
            <Btn kind="primary" disabled={m.seatTarget === plan.brief.guestCount} onClick={() => applyTarget('Apply live headcount')}><Link2 size={12} /> Plan for {m.seatTarget}</Btn>
            <Btn onClick={() => { onGuests(guestsFromFeed(evite, tickets)); }}><Users size={12} /> Seat these guests</Btn>
          </div>
          <Toggle label="Auto-sync the plan to the feed" on={!!links.autoSync} onChange={v => setLink({ autoSync: v })} />
          {Object.keys(m.meals).length > 0 && <Section title="Meals (from RSVPs)"><div className="flex flex-wrap gap-1.5">{Object.entries(m.meals).map(([k, n]) => <span key={k} className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] text-white/80">{n} {k}</span>)}</div></Section>}
          {Object.keys(m.dietary).length > 0 && <Section title="Dietary"><div className="flex flex-wrap gap-1.5">{Object.entries(m.dietary).map(([k, n]) => <span key={k} className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-200">{n} {k}</span>)}</div></Section>}
          {m.byTier.length > 0 && <Section title="Tickets by tier"><ul className="space-y-1 text-[11px] text-white/70">{m.byTier.map(t => <li key={t.name} className="flex justify-between"><span>{t.name}</span><span>{t.sold}/{t.quantity}</span></li>)}</ul></Section>}
          <p className="text-[10px] text-white/35">Refreshes every minute. {m.sources.join(' + ')}.</p>
        </>
      ) : (links.eviteId || links.eventId) ? <p className="text-[11px] text-white/50">{busy ? 'Loading…' : 'No data yet.'}</p> : <Empty>Link the invitation and/or ticketed event above. RSVPs (with kids and +1s), maybes, ticket sales and check-ins become the seat target, meal counts and live room fill.</Empty>}
      {err && <p role="alert" className="text-[11px] text-red-300">{err}</p>}
    </div>
  );
}

// ── Vendors & quote requests ───────────────────────────────────────────────────────────────────────────────────

export function VendorsPanel({ plan, onChange, signedIn }: { plan: FloorPlan; onChange: (p: FloorPlan, label?: string) => void; signedIn: boolean }) {
  const needed = useMemo(() => categoriesNeeded(plan), [plan]);
  const [cat, setCat] = useState<VendorCategory>(needed[0]?.category || 'RENTALS');
  const book = useMemo(() => { try { return artistBookVendors(localStorage.getItem(ARTIST_BOOK_KEY)); } catch { return []; } }, []);
  const [found, setFound] = useState<PlanVendor[]>([]);
  const [near, setNear] = useState(plan.links?.facts?.address || plan.links?.facts?.venueName || '');
  const [busy, setBusy] = useState(''); const [err, setErr] = useState(''); const [note, setNote] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [draft, setDraft] = useState({ name: '', email: '' });
  const saved = plan.vendors || [];
  const all = [...saved, ...book.filter(b => !saved.some(s => s.id === b.id)), ...found.filter(f => !saved.some(s => s.id === f.id))].filter(v => v.category === cat);
  const facts = { title: plan.brief.title, ...(plan.links?.facts || {}) };
  const q = useMemo(() => buildQuoteRequest(plan, cat, facts), [plan, cat]); // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = all.filter(v => picked.includes(v.id));
  const run = async (label: string, fn: () => Promise<void>) => { setBusy(label); setErr(''); setNote(''); try { await fn(); } catch (e: any) { setErr(e?.message || String(e)); } finally { setBusy(''); } };
  const keep = (v: PlanVendor) => { if (!saved.some(s => s.id === v.id)) onChange({ ...plan, vendors: [...saved, v] }, 'Save vendor'); };
  const record = (vs: PlanVendor[], via: 'DRIVE_SEND' | 'EMAIL' | 'COPY', shareUrl?: string) => onChange({
    ...plan, vendors: [...saved, ...vs.filter(v => !saved.some(s => s.id === v.id))],
    quoteRequests: [...(plan.quoteRequests || []), ...vs.map(v => ({ id: `rfq_${Date.now().toString(36)}_${v.id}`, vendorId: v.id, vendorName: v.name, category: cat, sentAt: Date.now(), via, fingerprint: planFingerprintOf(plan), lines: q.lines.length, shareUrl }))],
  }, 'Quote request');

  return (
    <div className="space-y-4">
      <Section title="What to quote">
        <div className="flex flex-wrap gap-1">{needed.map(n => <button key={n.category} type="button" onClick={() => { setCat(n.category); setPicked([]); }} className={`rounded-full px-2 py-1 text-[10px] font-bold ${cat === n.category ? 'bg-[#FF8C00] text-black' : 'bg-white/[0.06] text-white/60'}`}>{VENDOR_CATEGORY_LABEL[n.category]} · {n.lines}</button>)}</div>
        <p className="text-[10px] text-white/40">Line items come from the live materials list, so a request always matches the current plan (#{planFingerprintOf(plan)}).</p>
      </Section>

      <Section title={`${VENDOR_CATEGORY_LABEL[cat]} vendors`}>
        {all.length ? (
          <ul className="space-y-1.5">{all.map(v => (
            <li key={v.id} className="flex items-start gap-2 rounded-lg border border-white/[0.07] bg-white/[0.03] p-2">
              <input type="checkbox" aria-label={`Request a quote from ${v.name}`} checked={picked.includes(v.id)} onChange={e => setPicked(p => (e.target.checked ? [...p, v.id] : p.filter(x => x !== v.id)))} className="mt-0.5" />
              <div className="flex-1 text-[11px]">
                <div className="font-semibold text-white/90">{v.name} <span className="font-normal text-white/35">· {v.source === 'ARTIST_BOOK' ? 'your vendor book' : v.source === 'DISCOVERY' ? 'Google Maps' : 'saved'}</span></div>
                <div className="flex flex-wrap gap-x-2 text-white/50">{v.rating ? <span><Star size={9} className="inline" /> {v.rating}</span> : null}{v.phone && <span><Phone size={9} className="inline" /> {v.phone}</span>}{v.website && <a href={v.website} target="_blank" rel="noreferrer" className="hover:underline"><Globe size={9} className="inline" /> site</a>}{v.address && <span>{v.address}</span>}</div>
                {!v.email && <input className={`${inputCls} mt-1`} placeholder="Add an email for quote requests" onBlur={e => { const email = e.target.value.trim(); if (/^\S+@\S+\.\S+$/.test(email)) onChange({ ...plan, vendors: [...saved.filter(s => s.id !== v.id), { ...v, email }] }, 'Vendor email'); }} />}
              </div>
              {v.source !== 'PLAN' && !saved.some(s => s.id === v.id) && <button type="button" title="Save to this plan" aria-label={`Save ${v.name}`} onClick={() => keep(v)} className="text-white/40 hover:text-white"><Plus size={12} /></button>}
            </li>
          ))}</ul>
        ) : <Empty>No {VENDOR_CATEGORY_LABEL[cat].toLowerCase()} vendors yet. Add one, search near the venue, or add them in the artist Vendors tab — it's the same book.</Empty>}
        <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5">
          <input className={inputCls} placeholder="Vendor name" value={draft.name} onChange={e => setDraft(d => ({ ...d, name: e.target.value }))} />
          <input className={inputCls} placeholder="Email" value={draft.email} onChange={e => setDraft(d => ({ ...d, email: e.target.value }))} />
          <Btn disabled={!draft.name.trim()} onClick={() => { keep({ id: `pv_${Date.now().toString(36)}`, name: draft.name.trim(), email: draft.email.trim() || undefined, category: cat, source: 'PLAN' }); setDraft({ name: '', email: '' }); }}><Plus size={12} /></Btn>
        </div>
        {signedIn && <div className="grid grid-cols-[1fr_auto] gap-1.5">
          <input className={inputCls} placeholder="Venue city or address" value={near} onChange={e => setNear(e.target.value)} />
          <Btn disabled={!near.trim() || !!busy} onClick={() => run('Searching…', async () => {
            const { auth } = await import('../../services/firebase');
            const token = await auth.currentUser?.getIdToken();
            const r = await fetch('/api/floor-plan/vendors/search', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ category: cat, near }) });
            const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Search failed.');
            setFound(j.vendors || []); if (!j.vendors?.length) setNote('No matches — try a broader area.');
          })}><Search size={12} /> Find nearby</Btn>
        </div>}
      </Section>

      <Section title="Quote request (prefilled)">
        <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg border border-white/10 bg-black/30 p-2 text-[10px] leading-relaxed text-white/70">{quoteRequestText(q, chosen.length === 1 ? chosen[0].name : undefined)}</pre>
        <div className="flex flex-wrap gap-2">
          {signedIn && <Btn kind="primary" disabled={!chosen.some(v => v.email) || !!busy} onClick={() => run('Sending…', async () => {
            const [{ auth }, { createTransfersApi }] = await Promise.all([import('../../services/firebase'), import('../../services/drive/transfersClient')]);
            const api = createTransfersApi(async () => (await auth.currentUser?.getIdToken()) || null);
            const base = `${plan.brief.title.replace(/[^\w-]+/g, '_')}_${cat.toLowerCase()}`;
            const files = [
              new File([quoteRequestHtml(q)], `${base}_quote_request.html`, { type: 'text/html' }),
              new File([quoteRequestCsv(q)], `${base}_items.csv`, { type: 'text/csv' }),
              new File([planToSvg(plan, { width: 2000 })], `${base}_floor_plan.svg`, { type: 'image/svg+xml' }),
            ];
            const to = chosen.filter(v => v.email);
            const r = await api.sendFiles({ files, title: q.subject, message: quoteRequestText(q), recipients: to.map(v => v.email!), days: 30 });
            record(to, 'DRIVE_SEND', r.shareUrl);
            setNote(`Sent to ${to.map(v => v.name).join(', ')} with the quote sheet, item CSV and floor plan (link valid 30 days).`);
          })}><Send size={12} /> Send with Plajah Send</Btn>}
          {chosen.length === 1 && chosen[0].email && <a className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.06] px-2.5 py-1.5 text-[11px] font-bold text-white/85 hover:bg-white/[0.12]" href={mailtoFor(q, chosen[0]) || '#'} onClick={() => record([chosen[0]], 'EMAIL')}><Mail size={12} /> Email</a>}
          <Btn onClick={() => { void navigator.clipboard?.writeText(quoteRequestText(q)); if (chosen.length) record(chosen, 'COPY'); setNote('Copied — paste into the vendor\'s inquiry form.'); }}><Copy size={12} /> Copy</Btn>
        </div>
      </Section>

      {(plan.quoteRequests || []).length > 0 && (
        <Section title="Sent">
          <ul className="space-y-1 text-[11px] text-white/65">{(plan.quoteRequests || []).slice().reverse().slice(0, 20).map(r => (
            <li key={r.id} className="flex justify-between gap-2"><span>{r.vendorName} · {VENDOR_CATEGORY_LABEL[r.category]}</span><span className={r.fingerprint === planFingerprintOf(plan) ? 'text-white/35' : 'text-amber-300'} title={r.fingerprint === planFingerprintOf(plan) ? 'Matches the current plan' : 'The plan changed since this request — re-send'}>{new Date(r.sentAt).toLocaleDateString()}{r.fingerprint === planFingerprintOf(plan) ? '' : ' · plan changed'}</span></li>
          ))}</ul>
        </Section>
      )}
      {busy && <p className="flex items-center gap-2 text-[11px] text-white/60"><Loader2 size={12} className="animate-spin" /> {busy}</p>}
      {note && <p className="text-[11px] text-emerald-300">{note}</p>}
      {err && <p role="alert" className="text-[11px] text-red-300">{err}</p>}
    </div>
  );
}
