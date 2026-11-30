// ChurchGive — the giving experience for a church (Part 3, Phase 2).
//
// Pick a fund, an amount, one-time or recurring, and give via Stripe. A QR code
// encodes the church's give link so it can be shown on a screen / bulletin and
// scanned to give. Falls back to the church's external giving link if set.

import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Gift, Loader2, Repeat, QrCode, Check, ExternalLink, Calculator, Moon } from 'lucide-react';
import type { Organization, GivingFund } from '../types';
import { auth } from '../services/backendService';
import { startChurchDonation } from '../services/stripeService';
import { shareOrigin } from '../services/deepLinkService';
import { grossUpDollars } from '../services/giftFees';
import { orgOffersFeeCover, orgCanReceiveGiving } from '../services/orgFinanceCore';
import { cashAppGiveUrl, hasGivingLinks } from '../services/givingLinks';
import { AdaptiveGrid, TYPE } from '../src/lib/designSystem';
import { traditionOf } from '../services/faithTraditions';
import { isShabbatOrNow } from '../services/prayerTimes';
import ZakatCalculator from './elevate/faith/ZakatCalculator';

const PRESETS = [10, 25, 50, 100, 250];

const ChurchGive: React.FC<{ org: Organization; onClose: () => void; fundGiven?: Record<string, number> }> = ({ org, onClose, fundGiven = {} }) => {
  const funds: GivingFund[] = org.givingFunds && org.givingFunds.length ? org.givingFunds : [{ id: 'general', name: 'General' }];
  const [fundId, setFundId] = useState(funds[0].id);
  const [amount, setAmount] = useState<number>(50);
  const [custom, setCustom] = useState('');
  const [recurring, setRecurring] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showQr, setShowQr] = useState(false);
  // Donor covers the processing fee by default so 100% of the gift reaches the ministry (only on connected-payout orgs).
  const feeCoverOffered = orgOffersFeeCover(org);
  const [coverFees, setCoverFees] = useState(true);
  // Faith traditions: quick fund buttons (Give zakat, Pay dues, Sponsor langar…), the zakat calculator,
  // Shabbat mode (give button rests Friday sundown → Saturday nightfall) and members-only funds (Bahá'í).
  const tradition = traditionOf(org);
  const [zakatOpen, setZakatOpen] = useState(false);
  const [memberOk, setMemberOk] = useState(false);
  const fs = org.faithSettings;
  const shabbat = !!fs?.shabbatMode && fs.prayer?.lat !== undefined && fs.prayer?.lng !== undefined && isShabbatOrNow({ lat: fs.prayer.lat!, lng: fs.prayer.lng!, timeZone: fs.prayer.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone });
  const quickFunds = (tradition?.giveButtons || []).map(b => ({ ...b, f: funds.find(x => x.name === b.fund) })).filter(b => b.f);
  const membersOnly = !!(tradition?.givingMembersOnly || fs?.membersOnlyGiving);
  const hasZakat = tradition?.tools.includes('zakat') && funds.some(f => f.name === 'Zakat');

  // Plajah giving (Stripe or the church's own link). When a church only uses Subsplash / Cash App, those become the whole page.
  const links = org.givingLinks || {};
  const showLinks = hasGivingLinks(org);
  const showNative = orgCanReceiveGiving(org) || !!org.givingUrl || !showLinks;

  const fund = funds.find(f => f.id === fundId) || funds[0];
  const finalAmount = custom ? Number(custom) : amount;
  const feeMath = feeCoverOffered && coverFees && finalAmount >= 1 ? grossUpDollars(finalAmount) : null;
  const giveLink = `${shareOrigin()}/?org=${org.id}&give=1`;
  const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=8&data=${encodeURIComponent(org.givingUrl || giveLink)}`;

  const give = async () => {
    if (!finalAmount || finalAmount < 1) return;
    if (org.givingUrl) { window.open(org.givingUrl, '_blank', 'noopener'); return; }
    setBusy(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) { setBusy(false); alert('Please sign in to give.'); return; }
      await startChurchDonation({ churchId: org.id, churchName: org.name, amount: finalAmount, fund: fund.name, recurring, coverFees: feeCoverOffered ? coverFees : false, userIdToken: token });
    } catch (e: any) { setBusy(false); alert(e?.message || 'Could not start giving.'); }
  };

  return (
    <div className="min-h-full p-4 sm:p-6 lg:p-12 max-w-lg mx-auto">
      <button onClick={onClose} className={`tap flex items-center gap-2 text-white/40 hover:text-white ${TYPE.labelMd} font-black uppercase tracking-widest mb-8`}><ArrowLeft size={14} /> Back</button>

      <div className="flex items-center gap-3 mb-8">
        <div className="p-3 bg-small-orange/15 rounded-2xl"><Gift className="text-small-orange" size={24} /></div>
        <div>
          <h1 className="text-2xl font-black uppercase tracking-tight text-white leading-none">Give to {org.name}</h1>
          <p className={`${TYPE.labelMd} font-bold text-white/40 uppercase tracking-widest mt-1`}>{showNative ? 'Secure giving via Stripe' : 'Choose how to give'}</p>
        </div>
      </div>

      {shabbat && (
        <div className="mb-6 p-5 rounded-3xl bg-white/[0.04] border border-white/10 text-center">
          <Moon className="mx-auto text-amber-200 mb-2" size={22} />
          <p className="text-sm font-black text-white">Shabbat Shalom</p>
          <p className="text-[12px] text-white/55 mt-1">Online giving rests for Shabbat at {org.name}. Please come back after havdalah.</p>
        </div>
      )}
      {!shabbat && showNative && (<>
      {quickFunds.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-5">
          {quickFunds.map(b => <button key={b.label} onClick={() => setFundId(b.f!.id)} className={`px-3.5 py-2 rounded-full text-[11px] font-black border transition-all ${fundId === b.f!.id ? 'bg-white text-black border-white' : 'bg-white/5 border-white/15 text-white/75'}`}>{b.label}</button>)}
          {hasZakat && <button onClick={() => setZakatOpen(true)} className="px-3.5 py-2 rounded-full text-[11px] font-black border bg-emerald-400/10 border-emerald-400/30 text-emerald-200 inline-flex items-center gap-1.5"><Calculator size={12} /> Zakat calculator</button>}
        </div>
      )}
      {fund.restricted && <p className="text-[11px] text-white/45 -mt-3 mb-4">{fund.name} is kept in its own restricted fund and used only for its purpose.</p>}
      {/* Fund */}
      {funds.length > 1 && (
        <div className="mb-6">
          <label className={`${TYPE.labelLg} font-black uppercase tracking-widest text-white/40 mb-2 block`}>Fund</label>
          <div className="grid grid-cols-2 gap-2">
            {funds.map(f => (
              <button key={f.id} onClick={() => setFundId(f.id)}
                className={`px-4 py-3 rounded-2xl border text-left transition-all ${fundId === f.id ? 'bg-white text-black border-white' : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10'}`}>
                <span className="type-body-sm font-black uppercase tracking-widest">{f.name}</span>
                {typeof f.goal === 'number' && f.goal > 0 && (
                  <div className="mt-1.5 h-1 rounded-full bg-black/20 overflow-hidden"><div className="h-full bg-small-orange" style={{ width: `${Math.min(100, (((f.raised || 0) + (fundGiven[f.name] || 0)) / f.goal) * 100)}%` }} /></div>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Amount */}
      <label className={`${TYPE.labelLg} font-black uppercase tracking-widest text-white/40 mb-2 block`}>Amount</label>
      <AdaptiveGrid phone={2} tablet={3} desktop={3} gap="0.5rem" className="mb-3">
        {PRESETS.map(p => (
          <button key={p} onClick={() => { setAmount(p); setCustom(''); }}
            className={`py-3 rounded-2xl border text-sm font-black transition-all ${!custom && amount === p ? 'bg-small-orange text-black border-small-orange' : 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10'}`}>
            ${p}
          </button>
        ))}
        <input value={custom} onChange={e => setCustom(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="Other"
          className="py-3 px-3 rounded-2xl bg-white/5 border border-white/10 text-sm font-black text-white text-center outline-none focus:border-small-orange/50" />
      </AdaptiveGrid>

      {/* Frequency */}
      <button onClick={() => setRecurring(r => !r)} className={`w-full flex items-center justify-center gap-2 py-3 rounded-2xl border mb-6 transition-all ${recurring ? 'bg-small-orange/15 border-small-orange/40 text-small-orange' : 'bg-white/5 border-white/10 text-white/50'}`}>
        <Repeat size={14} /> <span className={`${TYPE.labelMd} font-black uppercase tracking-widest`}>{recurring ? 'Monthly recurring gift' : 'Give monthly'}</span>
        {recurring && <Check size={14} />}
      </button>

      {feeCoverOffered && (
        <button type="button" onClick={() => setCoverFees(c => !c)} aria-pressed={coverFees}
          className={`w-full flex items-start gap-3 text-left p-4 rounded-2xl border mb-6 -mt-2 transition-all ${coverFees ? 'bg-small-orange/10 border-small-orange/40' : 'bg-white/5 border-white/10'}`}>
          <span className={`mt-0.5 w-5 h-5 shrink-0 rounded-md border grid place-items-center ${coverFees ? 'bg-small-orange border-small-orange text-black' : 'border-white/30'}`}>{coverFees && <Check size={13} />}</span>
          <span className="min-w-0">
            <span className="block text-sm font-bold text-white">Cover the processing fee{feeMath ? ` (+$${feeMath.fee.toFixed(2)})` : ''}</span>
            <span className="block text-[11px] text-white/45 mt-0.5 leading-snug">So 100% of your ${finalAmount || 0} gift goes to {org.name}{feeMath ? `. You'll be charged $${feeMath.total.toFixed(2)}${recurring ? ' each month' : ''}.` : '.'}</span>
          </span>
        </button>
      )}

      {membersOnly && (
        <label className="flex items-start gap-2 text-[12px] text-white/70 mb-4"><input type="checkbox" checked={memberOk} onChange={e => setMemberOk(e.target.checked)} className="mt-0.5" /> {tradition?.key === 'bahai' ? 'I am a member of the Bahá’í Faith. (Bahá’í Funds accept contributions only from members.)' : 'I am a member of this community.'}</label>
      )}
      <button onClick={give} disabled={busy || !finalAmount || finalAmount < 1 || (membersOnly && !memberOk)}
        className="w-full py-4 bg-small-orange text-black rounded-full font-black text-sm uppercase tracking-widest hover:brightness-110 disabled:opacity-30 flex items-center justify-center gap-2">
        {busy ? <><Loader2 size={18} className="animate-spin" /> Redirecting…</> : <><Gift size={18} /> Give ${(feeMath ? feeMath.total.toFixed(2) : (finalAmount || 0))}{recurring ? '/mo' : ''}</>}
      </button>
      </>)}

      {zakatOpen && <ZakatCalculator org={org} onClose={() => setZakatOpen(false)} onGive={(amt, fundName) => { const f = funds.find(x => x.name === fundName); if (f) setFundId(f.id); setCustom(String(amt)); setRecurring(false); setZakatOpen(false); }} />}

      {/* Other ways to give — straight to the church's own Subsplash / Cash App */}
      {!shabbat && showLinks && (
        <div className={showNative ? 'mt-8' : ''}>
          {showNative && <p className={`${TYPE.labelLg} font-black uppercase tracking-widest text-white/40 mb-2 text-center`}>Or give the way you already do</p>}
          <div className="grid gap-2">
            {links.subsplash && (
              <a href={links.subsplash} target="_blank" rel="noopener noreferrer"
                className="w-full flex items-center justify-between gap-3 px-5 py-4 rounded-2xl bg-white/5 border border-white/10 hover:bg-white/10 transition-all">
                <span className="text-left"><span className="block text-sm font-black text-white">Give with Subsplash</span><span className="block text-[11px] text-white/45">Opens {org.name}'s Subsplash giving page</span></span>
                <ExternalLink size={16} className="text-white/40 shrink-0" />
              </a>
            )}
            {links.cashApp && (
              <a href={cashAppGiveUrl(links.cashApp, showNative && finalAmount >= 1 ? finalAmount : undefined)} target="_blank" rel="noopener noreferrer"
                className="w-full flex items-center justify-between gap-3 px-5 py-4 rounded-2xl bg-[#00D632]/10 border border-[#00D632]/30 hover:bg-[#00D632]/20 transition-all">
                <span className="text-left"><span className="block text-sm font-black text-white">Give with Cash App</span><span className="block text-[11px] text-white/45">{links.cashApp}{showNative && finalAmount >= 1 ? ` · $${finalAmount}` : ''}</span></span>
                <ExternalLink size={16} className="text-white/40 shrink-0" />
              </a>
            )}
          </div>
          <p className="text-[11px] text-white/30 text-center mt-2 leading-snug">Your gift goes straight to {org.name}. Put your name in the note so it lands on your giving record.</p>
        </div>
      )}

      {/* QR — scan to give */}
      <button onClick={() => setShowQr(q => !q)} className={`tap mt-6 w-full flex items-center justify-center gap-2 ${TYPE.labelMd} font-black uppercase tracking-widest text-white/40 hover:text-white`}><QrCode size={13} /> {showQr ? 'Hide' : 'Show'} scan-to-give code</button>
      {showQr && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mt-4 flex flex-col items-center gap-3 p-4 sm:p-6 bg-white rounded-3xl">
          <img src={qrSrc} alt="Scan to give" width={200} height={200} className="rounded-xl" />
          <p className={`${TYPE.labelMd} font-black uppercase tracking-widest text-black/50`}>Scan to give to {org.name}</p>
        </motion.div>
      )}

      <p className={`${TYPE.labelMd} text-white/25 text-center mt-6 leading-relaxed`}>{showNative ? 'Payments are processed securely by Stripe. ' : ''}{org.givingUrl ? "Opens this church's giving page." : ''}</p>
    </div>
  );
};

export default ChurchGive;
