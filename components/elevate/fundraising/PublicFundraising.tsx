// PublicFundraising — the org page's fundraising section: campaigns with peer-to-peer pages and leaderboards,
// the silent auction (live bids) and raffles (licence shown, verifiable draw). Every payment goes straight to
// the org's own Stripe account through the normal give flow with an attribution.
import React, { useEffect, useMemo, useState } from 'react';
import { Gavel, Heart, Loader2, Share2, ShieldCheck, Ticket, Trophy, Users, X } from 'lucide-react';
import type { Organization } from '../../../types';
import { auth } from '../../../services/firebase';
import { leaderboards, nextMinimumBid, progressOf, shareText, isAuctionClosed, ticketsForAmount, type AuctionItem, type FundraiserPage, type FundraiserGift, type Raffle } from '../../../services/fundraisingCore';
import { listFundraisers, recentGifts, saveFundraiser, startAttributedGift, fundraiserLink, watchAuctionItems, placeBid, listRaffles, sha256Hex } from '../../../services/fundraisingService';
import { drawWinners } from '../../../services/fundraisingCore';

const usd = (x: number) => `$${Math.round(x).toLocaleString('en-US')}`;
const accentOf = (org: Organization) => org.accentColor || '#D40055';

const Bar: React.FC<{ v: number; color: string }> = ({ v, color }) => (
  <div className="h-2 rounded-full bg-white/10 overflow-hidden"><div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.max(2, v * 100)}%`, background: `linear-gradient(90deg, ${color}, #FF8C00)` }} /></div>
);

const GiveSheet: React.FC<{ org: Organization; title: string; attribution: string; fund?: string; fixed?: number; presets?: number[]; note?: string; onClose: () => void }> = ({ org, title, attribution, fund, fixed, presets = [25, 50, 100, 250], note, onClose }) => {
  const [amount, setAmount] = useState(fixed ? String(fixed) : '50');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    const n = Number(amount);
    if (!(n >= 1)) { setErr('Enter at least $1.'); return; }
    if (!auth.currentUser) { setErr('Sign in to continue.'); return; }
    setBusy(true); setErr('');
    try { await startAttributedGift({ org, amount: n, attribution, fund, message }); } catch (e: any) { setErr(e?.message || 'Could not start checkout.'); setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-[300] bg-black/70 flex items-end sm:items-center justify-center p-3" onClick={onClose}>
      <div className="w-full max-w-sm rounded-3xl bg-[#0b0b10] border border-white/10 p-5 text-white" onClick={e => e.stopPropagation()}>
        <div className="flex items-start gap-2 mb-3"><p className="font-black flex-1">{title}</p><button onClick={onClose} className="text-white/40" aria-label="Close"><X size={18} /></button></div>
        {!fixed && <div className="grid grid-cols-4 gap-2 mb-2">{presets.map(p => <button key={p} onClick={() => setAmount(String(p))} className={`py-2 rounded-xl text-sm font-black ${Number(amount) === p ? 'bg-white text-black' : 'bg-white/[0.06]'}`}>${p}</button>)}</div>}
        <input value={amount} onChange={e => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} disabled={!!fixed} inputMode="decimal" className="w-full bg-black/40 border border-white/10 rounded-2xl px-4 py-3 text-lg font-black tabular-nums" />
        {!fixed && <input value={message} onChange={e => setMessage(e.target.value.slice(0, 280))} placeholder="Add a message (optional)" className="mt-2 w-full bg-black/40 border border-white/10 rounded-2xl px-4 py-2.5 text-sm" />}
        {note && <p className="text-[11px] text-white/50 mt-2">{note}</p>}
        <button onClick={go} disabled={busy} className="mt-4 w-full py-3.5 rounded-full font-black text-xs uppercase tracking-widest text-white disabled:opacity-40" style={{ background: 'linear-gradient(90deg,#6B0099,#D40055)' }}>{busy ? <Loader2 size={14} className="animate-spin inline" /> : `Continue to secure checkout`}</button>
        {err && <p className="text-[11px] text-red-300 mt-2">{err}</p>}
        <p className="text-[10px] text-white/35 mt-2 text-center">Paid straight to {org.name}. Plajah never holds the money.</p>
      </div>
    </div>
  );
};

/** One campaign or personal page, as a modal (also the target of ?fundraiser=<id>). */
export const FundraiserView: React.FC<{ org: Organization; page: FundraiserPage; all: FundraiserPage[]; onClose: () => void; onChanged: () => void | Promise<void>; onOpenPage?: (id: string) => void }> = ({ org, page, all, onClose, onChanged, onOpenPage }) => {
  const campaignId = page.kind === 'CAMPAIGN' ? page.id : page.campaignId!;
  const campaign = all.find(p => p.id === campaignId) || page;
  const lb = useMemo(() => leaderboards(all, campaignId), [all, campaignId]);
  const [gifts, setGifts] = useState<FundraiserGift[]>([]);
  const [give, setGive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [draft, setDraft] = useState({ title: '', story: '', goal: '500' });
  const [err, setErr] = useState('');
  const accent = accentOf(org);
  useEffect(() => { recentGifts(page.kind === 'CAMPAIGN' ? campaignId : page.id, page.kind === 'CAMPAIGN' ? 'campaignId' : 'pageId', 12).then(setGifts).catch(() => {}); }, [page.id, campaignId, page.kind]);
  const raised = page.kind === 'CAMPAIGN' ? lb.total : page.raised;
  const share = async () => {
    const url = fundraiserLink(org.id, page.id), text = shareText(page, org.name);
    if (navigator.share) await navigator.share({ title: page.title, text, url }).catch(() => {}); else { await navigator.clipboard?.writeText(`${text} ${url}`); alert('Link copied.'); }
  };
  const start = async () => {
    if (!auth.currentUser) { setErr('Sign in to start a page.'); return; }
    try {
      const p = await saveFundraiser({ orgId: org.id, kind: 'PERSONAL', campaignId, title: draft.title, story: draft.story, goal: Number(draft.goal), fundName: campaign.fundName });
      setStarting(false); await onChanged(); onOpenPage?.(p.id); window.history.replaceState(null, '', `/org/${org.id}?fundraiser=${p.id}`);
    } catch (e: any) { setErr(e?.message || 'Could not create your page.'); }
  };
  return (
    <div className="fixed inset-0 z-[280] bg-black/75 flex items-end sm:items-center justify-center p-3" onClick={onClose}>
      <div className="w-full max-w-2xl max-h-[94dvh] overflow-y-auto rounded-[2rem] bg-[#09070d] border border-white/10 text-white" onClick={e => e.stopPropagation()}>
        <div className="relative h-40 rounded-t-[2rem] overflow-hidden" style={{ background: page.coverUrl ? `url(${page.coverUrl}) center/cover` : `radial-gradient(120% 120% at 0% 0%, ${accent}, #1a0b24 60%)` }}>
          <button onClick={onClose} className="absolute top-3 right-3 p-2 rounded-full bg-black/40 text-white" aria-label="Close"><X size={16} /></button>
        </div>
        <div className="p-5 md:p-6 space-y-5">
          <div>
            {page.kind !== 'CAMPAIGN' && <p className="text-[10px] font-black uppercase tracking-widest text-white/45">{page.ownerName} is raising for {campaign.title}</p>}
            <h2 className="text-2xl font-black" style={{ fontFamily: 'Outfit, sans-serif' }}>{page.title}</h2>
            <div className="mt-3"><Bar v={progressOf({ raised, goal: page.goal })} color={accent} /></div>
            <p className="text-sm mt-2"><b className="text-xl font-black">{usd(raised)}</b> <span className="text-white/50">of {usd(page.goal)} · {page.kind === 'CAMPAIGN' ? lb.gifts : page.giftCount} gifts</span></p>
          </div>
          <div className="flex gap-2 flex-wrap">
            <button onClick={() => setGive(true)} className="px-6 py-3 rounded-full font-black text-xs uppercase tracking-widest text-white inline-flex items-center gap-2" style={{ background: 'linear-gradient(90deg,#6B0099,#D40055)' }}><Heart size={14} /> Give</button>
            <button onClick={share} className="px-5 py-3 rounded-full bg-white/[0.06] border border-white/10 font-black text-xs uppercase tracking-widest inline-flex items-center gap-2"><Share2 size={14} /> Share</button>
            {campaign.allowPersonal && campaign.status === 'ACTIVE' && <button onClick={() => setStarting(true)} className="px-5 py-3 rounded-full bg-white/[0.06] border border-white/10 font-black text-xs uppercase tracking-widest inline-flex items-center gap-2"><Users size={14} /> Start your own page</button>}
          </div>
          {page.story && <p className="text-sm text-white/75 whitespace-pre-line">{page.story}</p>}
          {starting && (
            <div className="rounded-3xl bg-white/[0.04] border border-white/10 p-4 space-y-2">
              <p className="text-sm font-black">Your page for {campaign.title}</p>
              <input value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder="e.g. Maya's 5K for the food pantry" className="w-full bg-black/40 border border-white/10 rounded-2xl px-4 py-2.5 text-sm" />
              <textarea value={draft.story} onChange={e => setDraft({ ...draft, story: e.target.value })} placeholder="Why this matters to you" rows={3} className="w-full bg-black/40 border border-white/10 rounded-2xl px-4 py-2.5 text-sm resize-none" />
              <div className="flex gap-2"><input value={draft.goal} onChange={e => setDraft({ ...draft, goal: e.target.value.replace(/[^0-9]/g, '') })} className="w-32 bg-black/40 border border-white/10 rounded-2xl px-4 py-2.5 text-sm" /><button onClick={start} className="px-5 rounded-full bg-white text-black text-[10px] font-black uppercase tracking-widest">Create my page</button></div>
              {err && <p className="text-[11px] text-red-300">{err}</p>}
            </div>
          )}
          {(lb.people.length > 0 || lb.teams.length > 0) && (
            <div className="grid md:grid-cols-2 gap-4">
              {lb.teams.length > 0 && <Board title="Top teams" rows={lb.teams} />}
              {lb.people.length > 0 && <Board title="Top fundraisers" rows={lb.people} />}
            </div>
          )}
          {gifts.length > 0 && (
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-white/45 mb-2">Recent gifts</p>
              <div className="space-y-1.5">{gifts.map(g => <div key={g.id} className="flex gap-3 text-[13px] px-3 py-2 rounded-xl bg-white/[0.04]"><span className="font-bold">{g.name}</span><span className="flex-1 text-white/55 truncate">{g.message}</span>{g.amount !== undefined && <span className="tabular-nums text-white/70">{usd(g.amount)}</span>}</div>)}</div>
            </div>
          )}
        </div>
      </div>
      {give && <GiveSheet org={org} title={`Give to ${page.title}`} attribution={`fundraiser:${page.id}`} fund={campaign.fundName} onClose={() => setGive(false)} />}
    </div>
  );
};

const Board: React.FC<{ title: string; rows: { id: string; name: string; raised: number; members?: number }[] }> = ({ title, rows }) => (
  <div className="rounded-3xl bg-white/[0.035] border border-white/10 p-4">
    <p className="text-[10px] font-black uppercase tracking-widest text-white/45 mb-2 flex items-center gap-1.5"><Trophy size={11} /> {title}</p>
    {rows.slice(0, 5).map((r, i) => <div key={r.id} className="flex items-center gap-2 text-[13px] py-1"><span className="w-5 text-white/40 tabular-nums">{i + 1}</span><span className="flex-1 font-bold truncate">{r.name}{r.members ? <span className="text-white/40 font-normal"> · {r.members}</span> : null}</span><span className="tabular-nums">{usd(r.raised)}</span></div>)}
  </div>
);

const AuctionCard: React.FC<{ org: Organization; item: AuctionItem; now: number }> = ({ org, item, now }) => {
  const [bid, setBid] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [pay, setPay] = useState(false);
  const uid = auth.currentUser?.uid;
  const closed = isAuctionClosed(item, now);
  const min = nextMinimumBid(item);
  const left = item.closesAt - now;
  const iWin = closed && item.highBidderUid === uid && item.status !== 'PAID';
  const place = async () => {
    if (!uid) { setMsg('Sign in to bid.'); return; }
    setBusy(true); setMsg('');
    try { await placeBid(item.id, Number(bid || min)); setBid(''); setMsg('You have the top bid.'); } catch (e: any) { setMsg(e?.message || 'Bid failed.'); }
    setBusy(false);
  };
  return (
    <div className="rounded-3xl bg-white/[0.035] border border-white/10 overflow-hidden flex flex-col">
      {item.photoUrl && <img src={item.photoUrl} alt="" className="h-36 w-full object-cover" />}
      <div className="p-4 flex-1 flex flex-col">
        <p className="font-black text-white">{item.title}</p>
        {item.donorCredit && <p className="text-[10px] text-white/45">Given by {item.donorCredit}</p>}
        <p className="text-[12px] text-white/60 mt-1 line-clamp-3">{item.description}</p>
        <div className="mt-auto pt-3">
          <p className="text-sm"><b className="text-lg font-black tabular-nums">{item.bidCount ? usd(item.highBid) : usd(item.startingBid)}</b> <span className="text-white/45">{item.bidCount ? `${item.bidCount} bids · ${item.highBidderUid === uid ? 'you lead' : `led by ${item.highBidderName}`}` : 'starting bid'}</span></p>
          <p className="text-[10px] text-white/40">{closed ? (item.status === 'PAID' ? 'Sold' : 'Bidding closed') : left < 3600000 ? `Closes in ${Math.max(1, Math.ceil(left / 60000))} min` : `Closes ${new Date(item.closesAt).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`} · value {usd(item.fairMarketValue)}</p>
          {!closed && <div className="flex gap-2 mt-2"><input value={bid} onChange={e => setBid(e.target.value.replace(/[^0-9.]/g, ''))} placeholder={`$${min}`} inputMode="decimal" className="w-24 bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-sm tabular-nums" /><button onClick={place} disabled={busy} className="flex-1 rounded-xl bg-white text-black text-[10px] font-black uppercase tracking-widest inline-flex items-center justify-center gap-1.5"><Gavel size={12} /> Bid</button></div>}
          {iWin && <button onClick={() => setPay(true)} className="mt-2 w-full py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest text-white" style={{ background: 'linear-gradient(90deg,#6B0099,#D40055)' }}>You won · pay {usd(item.highBid)}</button>}
          {msg && <p className="text-[11px] text-white/60 mt-1.5">{msg}</p>}
        </div>
      </div>
      {pay && <GiveSheet org={org} title={`Pay for ${item.title}`} attribution={`auction:${item.id}`} fixed={item.highBid} note={`Your receipt shows ${usd(Math.max(0, item.highBid - item.fairMarketValue))} as tax-deductible: what you paid above the item's value of ${usd(item.fairMarketValue)}.`} onClose={() => setPay(false)} />}
    </div>
  );
};

const RaffleCard: React.FC<{ org: Organization; r: Raffle; now: number }> = ({ org, r, now }) => {
  const [buy, setBuy] = useState(false);
  const [verify, setVerify] = useState<string>('');
  const open = r.status === 'SELLING' && now < r.salesCloseAt;
  const check = async () => {
    if (!r.seed || !(r as any).drawList) return;
    setVerify('Checking…');
    const okHash = (await sha256Hex(r.seed)) === r.seedHash;
    const entries = ((r as any).drawList as { id: string; tickets: number; createdAt: number }[]).map(e => ({ ...e, raffleId: r.id, orgId: r.orgId, name: e.id, source: 'ONLINE' as const }));
    const w = await drawWinners(entries, r.seed, r.winnerCount, sha256Hex);
    const same = JSON.stringify(w.map(x => x.ticket)) === JSON.stringify((r.winners || []).map(x => x.ticket));
    setVerify(okHash && same ? 'Verified: the seed matches the hash published before the draw, and re-running the draw gives the same tickets.' : 'Could not verify this draw. Contact the organization.');
  };
  return (
    <div className="rounded-3xl bg-white/[0.035] border border-white/10 p-4">
      <div className="flex items-start gap-3">
        {r.photoUrl ? <img src={r.photoUrl} alt="" className="w-16 h-16 rounded-2xl object-cover" /> : <div className="w-16 h-16 rounded-2xl bg-white/[0.06] grid place-items-center"><Ticket size={22} className="text-white/50" /></div>}
        <div className="flex-1 min-w-0">
          <p className="font-black text-white">{r.title}</p>
          <p className="text-[12px] text-white/65">Prize: {r.prize}</p>
          <p className="text-[10px] text-white/40 mt-0.5">{r.ticketsSold} tickets sold · draw {new Date(r.drawAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · licence {r.licence.number} ({r.licence.state})</p>
        </div>
      </div>
      {open && <div className="flex gap-2 mt-3 flex-wrap">{r.bundles.map(b => <span key={b.tickets} className="px-2.5 py-1 rounded-full bg-white/[0.06] text-[11px] font-bold">{b.tickets} for {usd(b.price)}</span>)}</div>}
      {open && r.onlineSales && <button onClick={() => setBuy(true)} className="mt-3 w-full py-2.5 rounded-xl bg-white text-black text-[10px] font-black uppercase tracking-widest">Buy tickets</button>}
      {open && !r.onlineSales && <p className="text-[11px] text-white/50 mt-3">Tickets are sold in person.</p>}
      {r.status === 'DRAWN' && (
        <div className="mt-3 space-y-1">
          {(r.winners || []).map(w => <p key={w.place} className="text-[13px]"><Trophy size={12} className="inline -mt-0.5 mr-1 text-amber-300" />#{w.place}: <b>{w.name}</b> <span className="text-white/45">ticket {w.ticket}</span></p>)}
          <button onClick={check} className="text-[10px] font-black uppercase tracking-widest text-sky-300 inline-flex items-center gap-1 mt-1"><ShieldCheck size={11} /> Verify this draw</button>
          {verify && <p className="text-[11px] text-white/60">{verify}</p>}
        </div>
      )}
      {buy && <GiveSheet org={org} title={`Tickets: ${r.title}`} attribution={`raffle:${r.id}`} presets={r.bundles.map(b => b.price).slice(0, 4)} note={`You'll get the most tickets your amount buys (${r.bundles.map(b => `${b.tickets} for ${usd(b.price)}`).join(', ')}). Raffle tickets aren't tax-deductible.`} onClose={() => setBuy(false)} />}
    </div>
  );
};

/** The org page section. Renders nothing when the org has no active fundraising. */
const PublicFundraising: React.FC<{ org: Organization; openId?: string | null }> = ({ org, openId }) => {
  const [pages, setPages] = useState<FundraiserPage[]>([]);
  const [items, setItems] = useState<AuctionItem[]>([]);
  const [raffles, setRaffles] = useState<Raffle[]>([]);
  const [open, setOpen] = useState<string | null>(openId || null);
  const [now, setNow] = useState(Date.now());
  const load = () => listFundraisers(org.id).then(setPages).catch(() => {});
  useEffect(() => { load(); listRaffles(org.id).then(setRaffles).catch(() => {}); const off = watchAuctionItems(org.id, setItems); const t = setInterval(() => setNow(Date.now()), 15000); return () => { off(); clearInterval(t); }; }, [org.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (openId) setOpen(openId); }, [openId]);
  const campaigns = pages.filter(p => p.kind === 'CAMPAIGN' && p.status === 'ACTIVE');
  const liveItems = items.filter(i => i.status !== 'WITHDRAWN' && (i.status === 'OPEN' || now - i.closesAt < 7 * 86400000));
  const liveRaffles = raffles.filter(r => r.status !== 'DRAFT' && (r.status !== 'DRAWN' || now - r.drawAt < 30 * 86400000));
  const openPage = pages.find(p => p.id === open);
  if (!campaigns.length && !liveItems.length && !liveRaffles.length && !openPage) return null;
  const accent = accentOf(org);
  return (
    <section className="space-y-4" aria-label="Fundraising">
      {campaigns.map(c => {
        const lb = leaderboards(pages, c.id);
        return (
          <button key={c.id} onClick={() => setOpen(c.id)} className="w-full text-left rounded-[2rem] border border-white/10 p-5 hover:border-white/25 transition-all" style={{ background: `radial-gradient(120% 140% at 0% 0%, ${accent}33, transparent 60%), rgba(255,255,255,0.03)` }}>
            <p className="text-[10px] font-black uppercase tracking-widest text-white/45">Fundraiser{c.endsAt ? ` · ends ${new Date(c.endsAt + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}</p>
            <p className="text-xl font-black text-white mt-0.5" style={{ fontFamily: 'Outfit, sans-serif' }}>{c.title}</p>
            <div className="mt-3"><Bar v={progressOf({ raised: lb.total, goal: c.goal })} color={accent} /></div>
            <p className="text-sm mt-2 text-white/70"><b className="text-white">{usd(lb.total)}</b> of {usd(c.goal)} · {lb.people.length} fundraisers{lb.teams.length ? ` · ${lb.teams.length} teams` : ''}</p>
          </button>
        );
      })}
      {liveItems.length > 0 && (
        <div>
          <p className="text-[10px] font-black uppercase tracking-widest text-white/45 mb-2 flex items-center gap-1.5"><Gavel size={11} /> Silent auction</p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">{liveItems.map(i => <AuctionCard key={i.id} org={org} item={i} now={now} />)}</div>
        </div>
      )}
      {liveRaffles.length > 0 && (
        <div>
          <p className="text-[10px] font-black uppercase tracking-widest text-white/45 mb-2 flex items-center gap-1.5"><Ticket size={11} /> Raffles</p>
          <div className="grid sm:grid-cols-2 gap-3">{liveRaffles.map(r => <RaffleCard key={r.id} org={org} r={r} now={now} />)}</div>
        </div>
      )}
      {openPage && <FundraiserView org={org} page={openPage} all={pages} onClose={() => { setOpen(null); const u = new URL(window.location.href); u.searchParams.delete('fundraiser'); window.history.replaceState(null, '', u.toString()); }} onChanged={load} onOpenPage={setOpen} />}
    </section>
  );
};

export default PublicFundraising;
