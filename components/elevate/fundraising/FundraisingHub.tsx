// FundraisingHub — Manage › Money › Fundraising. Campaigns with peer-to-peer pages, the silent auction and raffles.
// Finance roles create and run them; supporters start their own pages from the public campaign. Every payment is a
// gift to the org's own Stripe account (no platform-held money).
import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Gavel, Loader2, Megaphone, Plus, ShieldAlert, Ticket, Trophy } from 'lucide-react';
import type { Organization } from '../../../types';
import { leaderboards, progressOf, isAuctionClosed, type AuctionItem, type FundraiserPage, type Raffle, type RaffleEntry } from '../../../services/fundraisingCore';
import { listFundraisers, saveFundraiser, fundraiserLink, listAuctionItems, saveAuctionItem, closeAuctionItem, listRaffles, createRaffle, listRaffleEntries, addStaffEntry, runDraw } from '../../../services/fundraisingService';
import { uploadFile } from '../../../services/backendService';

const field = 'w-full bg-black/40 border border-white/10 rounded-2xl px-4 py-3 text-sm text-white outline-none focus:border-[#FF8C00]/60 placeholder:text-white/25';
const lbl = 'text-[9px] font-black uppercase tracking-widest text-white/40 mb-1.5 block';
const panel = 'p-5 rounded-[2rem] bg-white/[0.03] border border-white/10';
const btn = 'px-4 py-2.5 rounded-full bg-white text-black text-[10px] font-black uppercase tracking-widest disabled:opacity-30 inline-flex items-center gap-1.5';
const ghost = 'px-4 py-2.5 rounded-full bg-white/[0.06] border border-white/10 text-white/75 text-[10px] font-black uppercase tracking-widest disabled:opacity-30 inline-flex items-center gap-1.5';
const usd = (x: number) => `$${Math.round(x).toLocaleString('en-US')}`;
const toMs = (local: string) => (local ? new Date(local).getTime() : 0);
const toLocal = (ms: number) => { const d = new Date(ms - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };

type Tab = 'campaigns' | 'auction' | 'raffles';

const FundraisingHub: React.FC<{ org: Organization; canManage: boolean }> = ({ org, canManage }) => {
  const [tab, setTab] = useState<Tab>('campaigns');
  return (
    <div className="space-y-5">
      <div className="flex gap-1.5">
        {([['campaigns', 'Campaigns & peer-to-peer', Megaphone], ['auction', 'Silent auction', Gavel], ['raffles', 'Raffles', Ticket]] as const).map(([k, l, I]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-4 py-2 rounded-full text-[10px] font-black uppercase tracking-widest border inline-flex items-center gap-1.5 ${tab === k ? 'bg-white text-black border-white' : 'bg-white/5 border-white/10 text-white/55'}`}><I size={12} />{l}</button>
        ))}
      </div>
      {tab === 'campaigns' && <Campaigns org={org} canManage={canManage} />}
      {tab === 'auction' && <Auction org={org} canManage={canManage} />}
      {tab === 'raffles' && <Raffles org={org} canManage={canManage} />}
    </div>
  );
};

// ── Campaigns ──
const Campaigns: React.FC<{ org: Organization; canManage: boolean }> = ({ org, canManage }) => {
  const [pages, setPages] = useState<FundraiserPage[] | null>(null);
  const [draft, setDraft] = useState({ title: '', story: '', goal: '10000', fundName: (org.givingFunds || [])[0]?.name || 'General', endsAt: '', allowPersonal: true });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const load = () => listFundraisers(org.id).then(setPages).catch(() => setPages([]));
  useEffect(() => { load(); }, [org.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const create = async () => {
    setBusy(true); setMsg('');
    try { await saveFundraiser({ orgId: org.id, kind: 'CAMPAIGN', title: draft.title, story: draft.story, goal: Number(draft.goal), fundName: draft.fundName, endsAt: draft.endsAt || undefined, allowPersonal: draft.allowPersonal, ownerName: org.name }); setDraft({ ...draft, title: '', story: '' }); await load(); setMsg('Campaign is live on your page.'); }
    catch (e: any) { setMsg(e?.message || 'Could not create it.'); }
    setBusy(false);
  };
  if (!pages) return <div className="flex justify-center py-12"><Loader2 className="animate-spin text-white/30" /></div>;
  const campaigns = pages.filter(p => p.kind === 'CAMPAIGN');
  return (
    <div className="space-y-4">
      {campaigns.map(c => {
        const lb = leaderboards(pages, c.id);
        return (
          <div key={c.id} className={panel}>
            <div className="flex items-start gap-3 flex-wrap">
              <div className="flex-1 min-w-0"><p className="text-lg font-black text-white">{c.title}</p><p className="text-[11px] text-white/45">{c.fundName} · {c.allowPersonal ? 'supporters can start pages' : 'no personal pages'}{c.endsAt ? ` · ends ${c.endsAt}` : ''} · {c.status.toLowerCase()}</p></div>
              <button onClick={() => navigator.clipboard?.writeText(fundraiserLink(org.id, c.id))} className={ghost}><Copy size={12} /> Link</button>
              {canManage && <button onClick={async () => { await saveFundraiser({ ...c, status: c.status === 'ACTIVE' ? 'ENDED' : 'ACTIVE' }); load(); }} className={ghost}>{c.status === 'ACTIVE' ? 'End' : 'Reopen'}</button>}
            </div>
            <div className="h-2 rounded-full bg-white/10 mt-3 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.max(2, progressOf({ raised: lb.total, goal: c.goal }) * 100)}%`, background: 'linear-gradient(90deg,#6B0099,#D40055,#FF8C00)' }} /></div>
            <p className="text-sm mt-2 text-white/70"><b className="text-white">{usd(lb.total)}</b> of {usd(c.goal)} · {lb.gifts} gifts · {lb.people.length} personal pages · {lb.teams.length} teams</p>
            {lb.people.length > 0 && <div className="mt-3 grid sm:grid-cols-2 gap-1.5">{lb.people.slice(0, 6).map((p, i) => <div key={p.id} className="flex items-center gap-2 text-[12px] px-3 py-1.5 rounded-xl bg-white/[0.04]"><Trophy size={11} className={i < 3 ? 'text-amber-300' : 'text-white/30'} /><span className="flex-1 truncate text-white/80">{p.name}</span><span className="tabular-nums text-white/60">{usd(p.raised)}</span></div>)}</div>}
          </div>
        );
      })}
      {canManage && (
        <div className={`${panel} space-y-3`}>
          <p className="text-sm font-black text-white flex items-center gap-2"><Plus size={14} /> New campaign</p>
          <input value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder="e.g. Walk for Warmth 2027" className={field} />
          <textarea value={draft.story} onChange={e => setDraft({ ...draft, story: e.target.value })} rows={3} placeholder="What the money does, in a few sentences" className={`${field} resize-none`} />
          <div className="grid sm:grid-cols-3 gap-3">
            <div><label className={lbl}>Goal ($)</label><input value={draft.goal} onChange={e => setDraft({ ...draft, goal: e.target.value.replace(/[^0-9]/g, '') })} className={field} /></div>
            <div><label className={lbl}>Fund</label><select value={draft.fundName} onChange={e => setDraft({ ...draft, fundName: e.target.value })} className={field}>{(org.givingFunds || [{ name: 'General' } as any]).map((f: any) => <option key={f.name}>{f.name}</option>)}</select></div>
            <div><label className={lbl}>Ends (optional)</label><input type="date" value={draft.endsAt} onChange={e => setDraft({ ...draft, endsAt: e.target.value })} className={field} /></div>
          </div>
          <label className="flex items-center gap-2 text-[12px] text-white/70"><input type="checkbox" checked={draft.allowPersonal} onChange={e => setDraft({ ...draft, allowPersonal: e.target.checked })} /> Let supporters start their own pages and teams (peer-to-peer)</label>
          <button onClick={create} disabled={busy || !draft.title.trim()} className={btn}>{busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Launch campaign</button>
          {msg && <p className="text-[11px] text-white/60">{msg}</p>}
        </div>
      )}
    </div>
  );
};

// ── Silent auction ──
const Auction: React.FC<{ org: Organization; canManage: boolean }> = ({ org, canManage }) => {
  const [items, setItems] = useState<AuctionItem[] | null>(null);
  const start = Date.now();
  const [d, setD] = useState({ title: '', description: '', donorCredit: '', fairMarketValue: '', startingBid: '', minIncrement: '5', opensAt: toLocal(start), closesAt: toLocal(start + 7 * 86400000) });
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const load = () => listAuctionItems(org.id).then(setItems).catch(() => setItems([]));
  useEffect(() => { load(); }, [org.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = async () => {
    setBusy(true); setMsg('');
    try {
      const photoUrl = photo ? await uploadFile(`uploads/organizations/${org.id}/auction_${Date.now()}.${photo.name.split('.').pop() || 'jpg'}`, photo) : undefined;
      await saveAuctionItem({ orgId: org.id, title: d.title, description: d.description, donorCredit: d.donorCredit || undefined, photoUrl, fairMarketValue: Number(d.fairMarketValue) || 0, startingBid: Number(d.startingBid), minIncrement: Number(d.minIncrement), opensAt: toMs(d.opensAt), closesAt: toMs(d.closesAt) });
      setD({ ...d, title: '', description: '', donorCredit: '', fairMarketValue: '', startingBid: '' }); setPhoto(null); await load();
    } catch (e: any) { setMsg(e?.message || 'Could not add the item.'); }
    setBusy(false);
  };
  if (!items) return <div className="flex justify-center py-12"><Loader2 className="animate-spin text-white/30" /></div>;
  const now = Date.now();
  const totals = items.reduce((s, i) => ({ bids: s.bids + (i.bidCount ? i.highBid : 0), paid: s.paid + (i.status === 'PAID' ? i.highBid : 0) }), { bids: 0, paid: 0 });
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <div className={panel}><p className={lbl}>Items</p><p className="text-2xl font-black text-white">{items.length}</p></div>
        <div className={panel}><p className={lbl}>Top bids</p><p className="text-2xl font-black text-white">{usd(totals.bids)}</p></div>
        <div className={panel}><p className={lbl}>Paid</p><p className="text-2xl font-black text-white">{usd(totals.paid)}</p></div>
      </div>
      <div className="space-y-1.5">
        {items.map(i => (
          <div key={i.id} className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-white/[0.035] text-xs">
            {i.photoUrl && <img src={i.photoUrl} alt="" className="w-10 h-10 rounded-xl object-cover" />}
            <div className="flex-1 min-w-0"><p className="font-bold text-white truncate">{i.title}</p><p className="text-[10px] text-white/45">value {usd(i.fairMarketValue)} · closes {new Date(i.closesAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</p></div>
            <div className="text-right"><p className="font-black text-white tabular-nums">{i.bidCount ? usd(i.highBid) : '—'}</p><p className="text-[10px] text-white/45">{i.bidCount} bids{i.highBidderName ? ` · ${i.highBidderName}` : ''}</p></div>
            <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${i.status === 'PAID' ? 'bg-emerald-400/15 text-emerald-300' : isAuctionClosed(i, now) ? 'bg-amber-400/15 text-amber-300' : 'bg-white/[0.06] text-white/55'}`}>{i.status === 'PAID' ? 'paid' : isAuctionClosed(i, now) ? 'awaiting payment' : 'open'}</span>
            {canManage && i.status === 'OPEN' && !isAuctionClosed(i, now) && <button onClick={async () => { if (confirm('Close bidding on this item now?')) { await closeAuctionItem(i.id); load(); } }} className="text-[9px] font-black uppercase text-white/40 hover:text-white">Close</button>}
          </div>
        ))}
      </div>
      {canManage && (
        <div className={`${panel} space-y-3`}>
          <p className="text-sm font-black text-white flex items-center gap-2"><Plus size={14} /> Add an item</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <input value={d.title} onChange={e => setD({ ...d, title: e.target.value })} placeholder="Item title" className={field} />
            <input value={d.donorCredit} onChange={e => setD({ ...d, donorCredit: e.target.value })} placeholder="Donated by (optional)" className={field} />
          </div>
          <textarea value={d.description} onChange={e => setD({ ...d, description: e.target.value })} rows={2} placeholder="Description" className={`${field} resize-none`} />
          <div className="grid grid-cols-3 gap-3">
            <div><label className={lbl}>Fair market value</label><input value={d.fairMarketValue} onChange={e => setD({ ...d, fairMarketValue: e.target.value })} className={field} inputMode="decimal" /></div>
            <div><label className={lbl}>Starting bid</label><input value={d.startingBid} onChange={e => setD({ ...d, startingBid: e.target.value })} className={field} inputMode="decimal" /></div>
            <div><label className={lbl}>Bid increment</label><input value={d.minIncrement} onChange={e => setD({ ...d, minIncrement: e.target.value })} className={field} inputMode="decimal" /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className={lbl}>Bidding opens</label><input type="datetime-local" value={d.opensAt} onChange={e => setD({ ...d, opensAt: e.target.value })} className={field} /></div>
            <div><label className={lbl}>Bidding closes</label><input type="datetime-local" value={d.closesAt} onChange={e => setD({ ...d, closesAt: e.target.value })} className={field} /></div>
          </div>
          <label className={`${ghost} cursor-pointer`}>{photo ? photo.name : 'Add a photo'}<input type="file" accept="image/*" className="hidden" onChange={e => setPhoto(e.target.files?.[0] || null)} /></label>
          <p className="text-[10px] text-white/40">The fair market value goes on the winner's receipt: only what they pay above it is tax-deductible. A bid in the last 2 minutes extends the close by 2 minutes, so no one wins by sniping.</p>
          <button onClick={add} disabled={busy || !d.title.trim()} className={btn}>{busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Add item</button>
          {msg && <p className="text-[11px] text-red-300">{msg}</p>}
        </div>
      )}
    </div>
  );
};

// ── Raffles ──
const Raffles: React.FC<{ org: Organization; canManage: boolean }> = ({ org, canManage }) => {
  const [list, setList] = useState<Raffle[] | null>(null);
  const [sel, setSel] = useState<Raffle | null>(null);
  const [entries, setEntries] = useState<RaffleEntry[]>([]);
  const [d, setD] = useState({ title: '', prize: '', b1: '10', b6: '50', close: toLocal(Date.now() + 14 * 86400000), draw: toLocal(Date.now() + 14 * 86400000 + 3600000), licNo: '', licState: '', online: false, attest: false, winners: '1' });
  const [staff, setStaff] = useState({ name: '', tickets: '1' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const load = () => listRaffles(org.id).then(setList).catch(() => setList([]));
  useEffect(() => { load(); }, [org.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (sel && canManage) listRaffleEntries(sel.id, org.id).then(setEntries).catch(() => setEntries([])); }, [sel?.id, canManage, org.id]);
  const create = async () => {
    if (!d.attest) { setMsg('Confirm you hold a raffle licence where you operate.'); return; }
    setBusy(true); setMsg('');
    try {
      const bundles = [{ tickets: 1, price: Number(d.b1) }, ...(Number(d.b6) > 0 ? [{ tickets: 6, price: Number(d.b6) }] : [])];
      await createRaffle({ orgId: org.id, title: d.title, prize: d.prize, bundles, salesCloseAt: toMs(d.close), drawAt: toMs(d.draw), licence: { number: d.licNo, state: d.licState }, onlineSales: d.online, winnerCount: Number(d.winners) || 1, photoUrl: undefined });
      setD({ ...d, title: '', prize: '' }); await load(); setMsg('Raffle created. The draw seed is sealed; its fingerprint is public.');
    } catch (e: any) { setMsg(e?.message || 'Could not create the raffle.'); }
    setBusy(false);
  };
  const ticketsTotal = useMemo(() => entries.reduce((s, e) => s + e.tickets, 0), [entries]);
  if (!list) return <div className="flex justify-center py-12"><Loader2 className="animate-spin text-white/30" /></div>;
  return (
    <div className="space-y-4">
      <div className="flex gap-2 items-start text-[11px] text-amber-200 bg-amber-400/10 border border-amber-400/25 rounded-2xl p-3"><ShieldAlert size={14} className="shrink-0 mt-0.5" /><p>Raffles are regulated as gambling in most US states: a licence is usually required, who may sell tickets is limited, and some states don't allow online sales. Online card sales may also need your payment processor's approval. Check your state's rules before selling.</p></div>
      {list.map(r => (
        <div key={r.id} className={panel}>
          <div className="flex items-start gap-3 flex-wrap">
            <div className="flex-1 min-w-0"><p className="text-lg font-black text-white">{r.title}</p><p className="text-[11px] text-white/45">Prize: {r.prize} · {r.ticketsSold} tickets · licence {r.licence.number} ({r.licence.state}) · {r.status.toLowerCase()}</p><p className="text-[10px] text-white/30 mt-1 break-all">Seed fingerprint: {r.seedHash}</p></div>
            <button onClick={() => setSel(sel?.id === r.id ? null : r)} className={ghost}>{sel?.id === r.id ? 'Hide' : 'Manage'}</button>
          </div>
          {sel?.id === r.id && canManage && (
            <div className="mt-4 space-y-3">
              {r.status === 'SELLING' && (
                <div className="flex gap-2 flex-wrap items-end">
                  <div><label className={lbl}>In-person sale: name</label><input value={staff.name} onChange={e => setStaff({ ...staff, name: e.target.value })} className={field} /></div>
                  <div><label className={lbl}>Tickets</label><input value={staff.tickets} onChange={e => setStaff({ ...staff, tickets: e.target.value.replace(/[^0-9]/g, '') })} className={`${field} w-24`} /></div>
                  <button onClick={async () => { try { await addStaffEntry(r, staff.name, Number(staff.tickets)); setStaff({ name: '', tickets: '1' }); setEntries(await listRaffleEntries(r.id, org.id)); load(); } catch (e: any) { alert(e.message); } }} className={btn}>Record sale</button>
                </div>
              )}
              <p className="text-[11px] text-white/55">{entries.length} entries · {ticketsTotal} tickets</p>
              {r.status !== 'DRAWN' && Date.now() >= r.salesCloseAt && <button disabled={busy} onClick={async () => { if (!confirm('Run the draw now? This closes sales and publishes the winners.')) return; setBusy(true); try { const done = await runDraw(r); setSel(done); load(); } catch (e: any) { alert(e.message); } setBusy(false); }} className={btn}>{busy ? <Loader2 size={12} className="animate-spin" /> : <Trophy size={12} />} Run the draw</button>}
              {r.status !== 'DRAWN' && Date.now() < r.salesCloseAt && <p className="text-[10px] text-white/40">The draw button appears when sales close ({new Date(r.salesCloseAt).toLocaleString()}).</p>}
              {r.winners?.map(w => <p key={w.place} className="text-sm text-white"><Trophy size={12} className="inline mr-1 text-amber-300" />#{w.place} {w.name} · ticket {w.ticket}</p>)}
            </div>
          )}
        </div>
      ))}
      {canManage && (
        <div className={`${panel} space-y-3`}>
          <p className="text-sm font-black text-white flex items-center gap-2"><Plus size={14} /> New raffle</p>
          <div className="grid sm:grid-cols-2 gap-3"><input value={d.title} onChange={e => setD({ ...d, title: e.target.value })} placeholder="Raffle name" className={field} /><input value={d.prize} onChange={e => setD({ ...d, prize: e.target.value })} placeholder="Prize" className={field} /></div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div><label className={lbl}>1 ticket ($)</label><input value={d.b1} onChange={e => setD({ ...d, b1: e.target.value })} className={field} /></div>
            <div><label className={lbl}>6 tickets ($, optional)</label><input value={d.b6} onChange={e => setD({ ...d, b6: e.target.value })} className={field} /></div>
            <div><label className={lbl}>Winners</label><input value={d.winners} onChange={e => setD({ ...d, winners: e.target.value.replace(/[^0-9]/g, '') })} className={field} /></div>
          </div>
          <div className="grid grid-cols-2 gap-3"><div><label className={lbl}>Sales close</label><input type="datetime-local" value={d.close} onChange={e => setD({ ...d, close: e.target.value })} className={field} /></div><div><label className={lbl}>Draw</label><input type="datetime-local" value={d.draw} onChange={e => setD({ ...d, draw: e.target.value })} className={field} /></div></div>
          <div className="grid grid-cols-2 gap-3"><input value={d.licNo} onChange={e => setD({ ...d, licNo: e.target.value })} placeholder="Raffle licence number" className={field} /><input value={d.licState} onChange={e => setD({ ...d, licState: e.target.value })} placeholder="State (e.g. MI)" className={field} /></div>
          <label className="flex items-start gap-2 text-[12px] text-white/70"><input type="checkbox" checked={d.attest} onChange={e => setD({ ...d, attest: e.target.checked })} className="mt-0.5" /> We hold this raffle licence and will follow our state's raffle rules.</label>
          <label className="flex items-start gap-2 text-[12px] text-white/70"><input type="checkbox" checked={d.online} onChange={e => setD({ ...d, online: e.target.checked })} className="mt-0.5" /> Sell tickets online too (only if our state allows it and our payment processor has approved raffle sales).</label>
          <button onClick={create} disabled={busy || !d.title.trim() || !d.prize.trim()} className={btn}>{busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Create raffle</button>
          {msg && <p className="text-[11px] text-white/60">{msg}</p>}
        </div>
      )}
    </div>
  );
};

export default FundraisingHub;
