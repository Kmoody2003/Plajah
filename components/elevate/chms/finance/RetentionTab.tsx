// RetentionTab — Giver Care (congregations) / Donor Retention (nonprofits). The hallmark view: how many givers
// you kept, where the money went, who needs a touch today, and a one-tap way to do it. Engine:
// services/donorRetentionCore (pure, tested). Pastors get the same moves with no amounts (Care view).
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Check, ChevronDown, HeartHandshake, Info, Loader2, Repeat, Send, Sparkles, UserRound, Users } from 'lucide-react';
import { analyzeRetention, giftsFromLedger, pastoralMoves, addDaysIso, FEP_BENCHMARK, SEGMENT_LABEL, type Move, type RetentionReport, type Segment } from '../../../../services/donorRetentionCore';
import { fetchRecentAttendance, markMoveDone, openCareIds, sendMoveToCare, touchesFromFlags } from '../../../../services/giverCareService';
import { isFaithOrg } from '../../../../services/elevateTemplates';
import { todayStr } from '../../../../services/chmsFinanceReports';
import type { CareFlag } from '../../../../services/chmsFinance';
import { card, type TabProps } from './shared';

const G = { violet: '#8B5CF6', magenta: '#D40055', orange: '#FF8C00', green: '#34d399', red: '#f87171', ink: '#ffffff' };
const pct = (x: number | null | undefined) => (x === null || x === undefined ? '—' : `${Math.round(x * 100)}%`);
const usd = (x: number) => `$${Math.round(x).toLocaleString('en-US')}`;

/** Big ring: this year's retention, last year's as a faint arc, and the FEP benchmark tick (nonprofits). */
const Ring: React.FC<{ value: number | null; prior: number | null; bench?: number; label: string }> = ({ value, prior, bench, label }) => {
  const R = 78, C = 2 * Math.PI * R;
  const v = value ?? 0, p = prior ?? 0;
  const tick = (x: number) => { const a = -Math.PI / 2 + 2 * Math.PI * x; return { x1: 100 + (R - 14) * Math.cos(a), y1: 100 + (R - 14) * Math.sin(a), x2: 100 + (R + 14) * Math.cos(a), y2: 100 + (R + 14) * Math.sin(a) }; };
  return (
    <svg viewBox="0 0 200 200" className="w-[180px] h-[180px] shrink-0" role="img" aria-label={`${label}: ${pct(value)}`}>
      <defs>
        <linearGradient id="rt-ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor={G.violet} /><stop offset="55%" stopColor={G.magenta} /><stop offset="100%" stopColor={G.orange} /></linearGradient>
      </defs>
      <circle cx="100" cy="100" r={R} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="16" />
      {prior !== null && <circle cx="100" cy="100" r={R + 12} fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="3" strokeDasharray={`${p * 2 * Math.PI * (R + 12)} 9999`} transform="rotate(-90 100 100)" strokeLinecap="round" />}
      <circle cx="100" cy="100" r={R} fill="none" stroke="url(#rt-ring)" strokeWidth="16" strokeDasharray={`${v * C} ${C}`} transform="rotate(-90 100 100)" strokeLinecap="round" style={{ transition: 'stroke-dasharray 900ms cubic-bezier(.2,.8,.2,1)' }} />
      {bench !== undefined && <line {...tick(bench)} stroke="#fff" strokeOpacity="0.55" strokeWidth="2" />}
      <text x="100" y="98" textAnchor="middle" fill="#fff" fontSize="40" fontWeight="900" fontFamily="Outfit, sans-serif">{pct(value)}</text>
      <text x="100" y="122" textAnchor="middle" fill="rgba(255,255,255,0.5)" fontSize="11" fontWeight="700" letterSpacing="1.5">{label.toUpperCase()}</text>
    </svg>
  );
};

/** Growth-in-giving waterfall: last year → lost, gave less, gave more, new, came back → this year. */
const Waterfall: React.FC<{ r: RetentionReport; faith: boolean }> = ({ r, faith }) => {
  const w = r.waterfall;
  const steps = [
    { k: 'Last 12 mo before', v: w.prior, kind: 'total' as const },
    { k: faith ? 'Stepped away' : 'Lost donors', v: -w.lost, kind: 'delta' as const },
    { k: 'Gave less', v: -w.downgrades, kind: 'delta' as const },
    { k: 'Gave more', v: w.upgrades, kind: 'delta' as const },
    { k: faith ? 'New givers' : 'New donors', v: w.newGivers, kind: 'delta' as const },
    { k: 'Came back', v: w.recaptured, kind: 'delta' as const },
    { k: 'Last 12 months', v: w.current, kind: 'total' as const },
  ];
  let run = 0; const bars = steps.map(s => { if (s.kind === 'total') { run = s.v; return { ...s, from: 0, to: s.v }; } const from = run; run += s.v; return { ...s, from, to: run }; });
  const max = Math.max(1, ...bars.map(b => Math.max(b.from, b.to)));
  const H = 170, bw = 100 / bars.length;
  return (
    <div>
      <svg viewBox={`0 0 100 ${H / 2.2}`} preserveAspectRatio="none" className="w-full h-[170px]" role="img" aria-label="Growth in giving">
        {bars.map((b, i) => {
          const y1 = (1 - Math.max(b.from, b.to) / max) * (H / 2.2 - 6) + 3, y2 = (1 - Math.min(b.from, b.to) / max) * (H / 2.2 - 6) + 3;
          const fill = b.kind === 'total' ? 'url(#rt-total)' : b.v >= 0 ? G.green : G.red;
          return <rect key={b.k} x={i * bw + bw * 0.18} width={bw * 0.64} y={y1} height={Math.max(0.6, y2 - y1)} rx="1.2" fill={fill} opacity={b.kind === 'total' ? 1 : 0.85} />;
        })}
        <defs><linearGradient id="rt-total" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={G.magenta} /><stop offset="100%" stopColor={G.violet} /></linearGradient></defs>
      </svg>
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}>
        {bars.map(b => (
          <div key={b.k} className="text-center">
            <p className={`text-[11px] font-black tabular-nums ${b.kind === 'total' ? 'text-white' : b.v >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>{b.kind === 'delta' && b.v > 0 ? '+' : b.kind === 'delta' && b.v < 0 ? '−' : ''}{usd(Math.abs(b.v))}</p>
            <p className="text-[9px] text-white/45 leading-tight mt-0.5">{b.k}</p>
          </div>
        ))}
      </div>
    </div>
  );
};

/** Cohort heatmap: of the givers who started in a year, the share giving in each year after. */
const Cohorts: React.FC<{ r: RetentionReport }> = ({ r }) => {
  const maxK = Math.max(1, ...r.cohorts.map(c => c.pct.length));
  const curYear = Number(r.asOf.slice(0, 4));
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[11px] border-separate" style={{ borderSpacing: 3 }}>
        <thead><tr><th className="text-left text-white/40 font-black uppercase tracking-widest text-[9px] pr-2">First gift</th><th className="text-white/40 font-black text-[9px]">Givers</th>{Array.from({ length: maxK }, (_, k) => <th key={k} className="text-white/40 font-black text-[9px]">{k === 0 ? 'Year 1' : `+${k}`}</th>)}</tr></thead>
        <tbody>
          {r.cohorts.filter(c => c.size).map(c => (
            <tr key={c.year}>
              <td className="text-white/80 font-bold pr-2">{c.year}</td>
              <td className="text-white/50 text-center tabular-nums">{c.size}</td>
              {Array.from({ length: maxK }, (_, k) => {
                const v = c.pct[k];
                if (v === undefined || v === null) return <td key={k} />;
                const partial = c.year + k === curYear && k > 0;
                return <td key={k} className="text-center rounded-lg py-1.5 font-black tabular-nums" title={partial ? 'This year so far' : undefined}
                  style={{ background: `color-mix(in srgb, ${G.magenta} ${Math.round(v * 85)}%, rgba(255,255,255,0.04))`, color: v > 0.45 ? '#fff' : 'rgba(255,255,255,0.75)', outline: partial ? '1px dashed rgba(255,255,255,0.3)' : undefined }}>{Math.round(v * 100)}%</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[9px] text-white/35 mt-1">Dashed cells are this year so far.</p>
    </div>
  );
};

const OWNER_LABEL = { care: 'Care team', finance: 'Finance', development: 'Development' } as const;

const MoveCard: React.FC<{ m: Move; careView: boolean; withCare: boolean; busy: boolean; onDone: () => void; onSend: () => void; onOpen?: () => void }> = ({ m, careView, withCare, busy, onDone, onSend, onOpen }) => (
  <div className="relative rounded-3xl p-4 border border-white/10 bg-gradient-to-br from-white/[0.06] to-white/[0.015] hover:border-white/20 transition-all">
    <div className="absolute left-0 top-4 bottom-4 w-1 rounded-r-full" style={{ background: m.urgency >= 0.85 ? G.magenta : m.urgency >= 0.5 ? G.orange : G.violet }} />
    <div className="flex items-start gap-3 pl-2">
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={onOpen} disabled={!onOpen} className="text-sm font-black text-white text-left hover:underline disabled:no-underline">{m.title}</button>
          <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest bg-white/[0.06] text-white/55 border border-white/10">{OWNER_LABEL[m.owner]}</span>
          {m.dueBy && <span className="text-[10px] text-amber-300/90 font-bold">by {m.dueBy.slice(5).replace('-', '/')}</span>}
        </div>
        <p className="text-[12px] text-white/65 mt-1">{m.why}</p>
        <p className="text-[11px] text-white/45 mt-1"><Sparkles size={10} className="inline -mt-0.5 mr-1 text-fuchsia-300" />{m.how}</p>
      </div>
      {!careView && m.valueAtStake > 0 && <div className="text-right shrink-0"><p className="text-[9px] font-black uppercase tracking-widest text-white/35">At stake</p><p className="text-sm font-black text-white tabular-nums">{usd(m.valueAtStake)}<span className="text-white/35 text-[10px]">/yr</span></p></div>}
    </div>
    <div className="flex gap-2 mt-3 pl-2">
      <button onClick={onDone} disabled={busy || !m.personId} className="px-3.5 py-2 rounded-full bg-white text-black text-[10px] font-black uppercase tracking-widest disabled:opacity-30 inline-flex items-center gap-1.5"><Check size={12} /> Done</button>
      {!careView && m.pastoral && (
        <button onClick={onSend} disabled={busy || withCare || !m.personId} className="px-3.5 py-2 rounded-full bg-white/[0.06] border border-white/10 text-white/75 text-[10px] font-black uppercase tracking-widest disabled:opacity-40 inline-flex items-center gap-1.5">
          {withCare ? <><HeartHandshake size={12} /> With care team</> : <><Send size={12} /> Send to care team</>}
        </button>
      )}
      {!m.personId && <span className="text-[10px] text-white/35 self-center">Imported by name only. Link a person record to track this.</span>}
    </div>
  </div>
);

const RetentionTab: React.FC<TabProps> = ({ org, snap, canManage, onOpenPerson }) => {
  const faith = isFaithOrg(org.orgType);
  const mode = faith ? 'faith' : 'nonprofit';
  const [unit, setUnit] = useState<'household' | 'person'>('household');
  const [careView, setCareView] = useState(!canManage);
  const [attendance, setAttendance] = useState<Awaited<ReturnType<typeof fetchRecentAttendance>> | null>(null);
  const [flags, setFlags] = useState<CareFlag[]>(snap.careFlags);
  const [seg, setSeg] = useState<Segment | 'ALL'>('ALL');
  const [busyId, setBusyId] = useState('');
  const [showHow, setShowHow] = useState(false);
  const [limit, setLimit] = useState(12);
  const asOf = todayStr();

  useEffect(() => { let live = true; fetchRecentAttendance(org.id, addDaysIso(asOf, -120)).then(a => { if (live) setAttendance(a); }); return () => { live = false; }; }, [org.id, asOf]);
  useEffect(() => setFlags(snap.careFlags), [snap.careFlags]);

  const report = useMemo(() => {
    if (!attendance) return null;
    const people = snap.people.filter(p => !p.archived).map(p => ({ id: p.id, householdId: p.householdId, name: snap.idx.nameOf(p.id), status: p.status, linkedUid: p.linkedUid }));
    const householdNames = Object.fromEntries(snap.households.map(h => [h.id, h.name]));
    return analyzeRetention({
      gifts: giftsFromLedger(snap.ledger), asOf, unit, mode, people, householdNames, attendance,
      engagedPersonIds: snap.people.filter(p => (p.ministryIds || []).length > 0).map(p => p.id),
      touches: touchesFromFlags(flags),
    });
  }, [attendance, snap, unit, mode, flags, asOf]);

  if (!report) return <div className="flex justify-center py-16"><Loader2 className="animate-spin text-white/30" size={22} /></div>;
  if (!report.profiles.length) return <div className={`${card} p-8 text-center`}><p className="text-sm text-white/70">No giving history yet.</p><p className="text-xs text-white/40 mt-1">Import past gifts (Setup › Import) or connect Stripe, and {faith ? 'Giver Care' : 'Donor Retention'} fills in by itself.</p></div>;

  const words = faith ? { title: 'Giver Care', retention: 'Givers kept', one: 'giver', many: 'givers' } : { title: 'Donor Retention', retention: 'Donor retention', one: 'donor', many: 'donors' };
  const careOpen = openCareIds(flags);
  const moves = (careView ? pastoralMoves(report.moves) : report.moves).filter(m => seg === 'ALL' || report.profiles.find(p => p.key === m.key)?.segment === seg);
  const segs = (Object.keys(report.segments) as Segment[]).filter(s => report.segments[s] > 0 && s !== 'LOST');
  const trend = report.retention !== null && report.priorRetention !== null ? report.retention - report.priorRetention : null;

  const act = async (m: Move, kind: 'done' | 'send') => {
    setBusyId(m.id);
    try {
      if (kind === 'send') { await sendMoveToCare(org, m); setFlags(f => [...f, { id: `${m.kind}_${m.personId}`, orgId: org.id, personId: m.personId!, personName: m.name, kind: m.kind, status: 'OPEN', month: asOf.slice(0, 7), createdAt: Date.now() }]); }
      else { const f = await markMoveDone(org, m, flags); if (f) setFlags(fs => [...fs.filter(x => x.id !== f.id), f]); }
    } catch (e: any) { alert(e?.message || 'Could not save that.'); }
    setBusyId('');
  };

  return (
    <div className="space-y-5">
      {/* Hero */}
      <div className="relative overflow-hidden rounded-[2rem] border border-white/10 p-6 md:p-7" style={{ background: 'radial-gradient(120% 140% at 0% 0%, rgba(139,92,246,0.22), transparent 55%), radial-gradient(90% 120% at 100% 0%, rgba(212,0,85,0.18), transparent 60%), #07040c' }}>
        <div className="flex flex-col md:flex-row md:items-center gap-6">
          <Ring value={report.retention} prior={report.priorRetention} bench={faith ? undefined : FEP_BENCHMARK.retention} label={words.retention} />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-2xl md:text-3xl font-black text-white" style={{ fontFamily: 'Outfit, sans-serif' }}>{words.title}</h2>
              {trend !== null && <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black ${trend >= 0 ? 'bg-emerald-400/15 text-emerald-300' : 'bg-red-400/15 text-red-300'}`}>{trend >= 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}{Math.abs(Math.round(trend * 100))} pts vs last year</span>}
            </div>
            <div className="mt-3 space-y-1.5">{report.story.map((s, i) => <p key={i} className={`text-[13px] ${i === 0 ? 'text-white' : 'text-white/65'}`}>{careView ? s.replace(/\s*\(\$[\d,]+ a year\)/, '').replace(/Giving (grew|fell) \$[\d,]+:.*$/, '') : s}</p>)}</div>
            <div className="flex items-center gap-2 mt-4 flex-wrap">
              <div className="inline-flex p-1 rounded-full bg-white/[0.06] border border-white/10">
                {(['household', 'person'] as const).map(u => <button key={u} onClick={() => setUnit(u)} className={`px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest inline-flex items-center gap-1.5 ${unit === u ? 'bg-white text-black' : 'text-white/55'}`}>{u === 'household' ? <Users size={11} /> : <UserRound size={11} />}{u === 'household' ? 'Households' : 'People'}</button>)}
              </div>
              {canManage && <button onClick={() => setCareView(v => !v)} className={`px-3 py-2 rounded-full text-[10px] font-black uppercase tracking-widest border inline-flex items-center gap-1.5 ${careView ? 'bg-fuchsia-500/20 border-fuchsia-400/40 text-fuchsia-200' : 'bg-white/[0.06] border-white/10 text-white/60'}`}><HeartHandshake size={11} />{careView ? 'Care view: no amounts' : 'Preview the care view'}</button>}
            </div>
          </div>
        </div>
        {!faith && <p className="text-[10px] text-white/35 mt-4">White tick: {Math.round(FEP_BENCHMARK.retention * 100)}% average retention, {FEP_BENCHMARK.label}. Faint ring: your rate a year ago.</p>}
        {faith && <p className="text-[10px] text-white/35 mt-4">There's no published retention benchmark for congregations, so you're compared with yourself a year ago (faint ring).</p>}
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { l: faith ? 'New givers kept' : 'New-donor retention', v: pct(report.newRetention), s: faith ? 'gave again the next year' : `avg ≈ ${Math.round(FEP_BENCHMARK.newRetention * 100)}%` },
          { l: 'Second gift in 90 days', v: pct(report.secondGift.rate), s: report.secondGift.medianDays !== null ? `median ${Math.round(report.secondGift.medianDays)} days` : `${report.secondGift.eligible} first-timers` },
          { l: 'Came back', v: String(report.givers.recaptured), s: `${pct(report.recaptureRate)} of lapsed` },
          { l: faith ? 'Giving monthly' : 'Monthly donors', v: String(report.recurring.active), s: careView ? `${pct(report.recurring.share)} of ${words.many}` : `${usd(report.recurring.monthly)}/mo · ${report.recurring.missed} missed` },
          { l: 'Need a touch now', v: String(report.atRisk.givers), s: careView ? 'check-ins waiting' : `${usd(report.atRisk.value)}/yr at stake`, hot: report.atRisk.givers > 0 },
        ].map(k => (
          <div key={k.l} className={`${card} p-4 ${k.hot ? 'ring-1 ring-fuchsia-400/30' : ''}`}>
            <p className="text-[9px] font-black uppercase tracking-widest text-white/40">{k.l}</p>
            <p className="text-2xl font-black text-white mt-1 tabular-nums" style={{ fontFamily: 'Outfit, sans-serif' }}>{k.v}</p>
            <p className="text-[10px] text-white/40 mt-0.5">{k.s}</p>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-5 gap-4">
        {/* Moves */}
        <div className="lg:col-span-3 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-[10px] font-black uppercase tracking-widest text-fuchsia-300">Today's moves · {moves.length}</h3>
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
              <button onClick={() => setSeg('ALL')} className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold border ${seg === 'ALL' ? 'bg-white text-black border-white' : 'border-white/10 text-white/55'}`}>All</button>
              {segs.map(s => <button key={s} onClick={() => setSeg(s)} className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold border ${seg === s ? 'bg-white text-black border-white' : 'border-white/10 text-white/55'}`}>{SEGMENT_LABEL[mode][s]} · {report.segments[s]}</button>)}
            </div>
          </div>
          {moves.length === 0 ? <div className={`${card} p-6 text-center text-xs text-white/45`}>Nothing waiting here. Done moves stay quiet for 60 days.</div> : moves.slice(0, limit).map(m => (
            <MoveCard key={m.id} m={m} careView={careView} withCare={careOpen.has(`${m.kind}:p:${m.personId}`)} busy={busyId === m.id}
              onDone={() => act(m, 'done')} onSend={() => act(m, 'send')} onOpen={m.personId && onOpenPerson ? () => onOpenPerson(m.personId!) : undefined} />
          ))}
          {moves.length > limit && <button onClick={() => setLimit(l => l + 12)} className="w-full py-3 rounded-full bg-white/[0.04] border border-white/10 text-[10px] font-black uppercase tracking-widest text-white/60 inline-flex items-center justify-center gap-1.5"><ChevronDown size={12} /> Show more</button>}
        </div>

        {/* Charts */}
        <div className="lg:col-span-2 space-y-4">
          {!careView && (
            <div className={`${card} p-5`}>
              <h3 className="text-[10px] font-black uppercase tracking-widest text-white/50 mb-3">Where the money went</h3>
              <Waterfall r={report} faith={faith} />
            </div>
          )}
          <div className={`${card} p-5`}>
            <h3 className="text-[10px] font-black uppercase tracking-widest text-white/50 mb-3">Do new {words.many} stay?</h3>
            <Cohorts r={report} />
          </div>
          <div className={`${card} p-5`}>
            <h3 className="text-[10px] font-black uppercase tracking-widest text-white/50 mb-3">{report.calendar.year} so far</h3>
            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="rounded-2xl bg-white/[0.04] p-3"><p className="text-xl font-black text-white">{report.calendar.lybunt}</p><p className="text-[10px] text-white/45">gave in {report.calendar.year - 1}, not yet this year{!careView && report.calendar.lybuntValue ? ` (${usd(report.calendar.lybuntValue)})` : ''}</p></div>
              <div className="rounded-2xl bg-white/[0.04] p-3"><p className="text-xl font-black text-white">{report.calendar.sybunt}</p><p className="text-[10px] text-white/45">gave in an earlier year, not since</p></div>
            </div>
            <p className="text-[9px] text-white/30 mt-2">{faith ? 'Fundraisers call these LYBUNT and SYBUNT.' : 'LYBUNT and SYBUNT.'}</p>
          </div>
          <div className={`${card} p-5`}>
            <h3 className="text-[10px] font-black uppercase tracking-widest text-white/50 mb-3 flex items-center gap-1.5"><Repeat size={11} /> Signals behind the moves</h3>
            <ul className="space-y-1.5 text-[11px] text-white/60">
              <li>· Giving from your ledger, imports and Stripe, matched to {unit === 'household' ? 'households' : 'people'}.</li>
              <li>· {attendance && attendance.length ? `${attendance.length.toLocaleString()} check-ins from the last 4 months` : 'Attendance (shown to people staff; none loaded for this view)'}.</li>
              <li>· Serving and groups from People › Ministries.</li>
              <li>· Done moves stay quiet for 60 days.</li>
            </ul>
          </div>
        </div>
      </div>

      <div className={`${card} p-5`}>
        <button onClick={() => setShowHow(v => !v)} className="w-full flex items-center gap-2 text-left"><Info size={13} className="text-white/40" /><span className="text-[11px] font-black uppercase tracking-widest text-white/50 flex-1">How these numbers are worked out</span><ChevronDown size={14} className={`text-white/40 transition-transform ${showHow ? 'rotate-180' : ''}`} /></button>
        {showHow && (
          <div className="mt-3 grid md:grid-cols-2 gap-3 text-[11px] text-white/60">
            <p><b className="text-white/80">Retention</b> = {words.many} who gave in the 12 months before last year's window and again in the last 12 months, divided by everyone who gave in that earlier window. Rolling 12-month windows ending today ({report.asOf}).</p>
            <p><b className="text-white/80">New-{words.one} retention</b> is the same rate for people whose first-ever gift was in the earlier window. <b className="text-white/80">Came back</b> = gave now, not in the earlier window, but some time before it.</p>
            <p><b className="text-white/80">Where the money went</b>: last year's total, minus what left with {words.many} who stopped, minus decreases, plus increases, new {words.many} and returning {words.many}, equals this year's total. It always adds up.</p>
            <p><b className="text-white/80">Need a touch</b>: a {words.one} whose gap since their last gift is 1.75× their usual rhythm, a monthly gift that hasn't arrived for 40 days{faith ? ', or someone who came weekly and hasn\'t been in four weeks' : ''}. Anonymous gifts are left out.</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default RetentionTab;
