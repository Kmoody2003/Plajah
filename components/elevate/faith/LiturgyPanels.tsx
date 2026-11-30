// LiturgyPanels — Faith Tools panels for Catholic and Orthodox parishes: liturgical year (seasons, holy days,
// Orthodox feasts and fasting), memorial dates, and the Mass intention / commemoration planner.
// Engines: services/liturgicalCalendar, memorialsCore, massIntentionsCore (pure, tested in tests/parishTools).
import React, { useMemo, useState } from 'react';
import { AlertTriangle, CalendarDays, Check, Loader2, Plus, Trash2 } from 'lucide-react';
import type { Organization } from '../../../types';
import { traditionOf } from '../../../services/faithTraditions';
import { saveFaithSettings } from '../../../services/faithService';
import { catholicSeason, churchDateOf, orthodoxFastOn, upcoming, FAST_LABEL, type FastLevel, type OrthodoxCalendar } from '../../../services/liturgicalCalendar';
import { memorialsFor, type MemorialDay } from '../../../services/memorialsCore';
import { validateSchedule, bulletinLine, type MassIntention, type MassSlot } from '../../../services/massIntentionsCore';

const field = 'w-full bg-black/40 border border-white/10 rounded-2xl px-4 py-3 text-sm text-white outline-none focus:border-[#FF8C00]/60 transition-all placeholder:text-white/25';
const lbl = 'text-[9px] font-black uppercase tracking-widest text-white/40 mb-1.5 block';
const panel = 'ev-panel p-5 rounded-[2rem] bg-white/[0.03] border border-white/10';
const ghost = 'px-4 py-2.5 rounded-full bg-white/[0.06] border border-white/10 text-white/75 text-[10px] font-black uppercase tracking-widest disabled:opacity-30 inline-flex items-center gap-1.5';
const today = () => new Date().toISOString().slice(0, 10);
const shortDate = (iso: string, year = false) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) });

const COLOR_SWATCH: Record<string, string> = { violet: '#7c3aed', white: '#f5f5f4', green: '#16a34a', red: '#dc2626', rose: '#f472b6' };
const FAST_TONE: Record<FastLevel, string> = { none: 'text-emerald-300', dairy: 'text-sky-300', fish: 'text-sky-300', wineOil: 'text-amber-300', strict: 'text-rose-300' };

const calOf = (org: Organization): OrthodoxCalendar => org.faithSettings?.orthodoxCalendar || 'new';

/** One-line "today" for the Today panel; with `upcomingOnly`, the next observances. */
export const LiturgyToday: React.FC<{ org: Organization; upcomingOnly?: boolean }> = ({ org, upcomingOnly }) => {
  const t = traditionOf(org);
  const d = today();
  const orth = t?.key === 'orthodox';
  const list = useMemo(() => upcoming(d, 6, orth ? 'orthodox' : 'catholic', { calendar: calOf(org), ascensionThursday: org.faithSettings?.ascensionThursday }), [d, orth, org.faithSettings?.orthodoxCalendar, org.faithSettings?.ascensionThursday]);
  if (upcomingOnly) return (
    <ul className="space-y-1.5">{list.map(o => <li key={o.key + o.iso} className="flex justify-between gap-3 text-sm"><span className="text-white">{o.name}{o.obligation ? <span className="ml-1.5 text-[9px] font-black uppercase tracking-widest text-amber-300">Obligation</span> : null}</span><span className="text-white/50 tabular-nums shrink-0">{shortDate(o.iso)}</span></li>)}</ul>
  );
  if (orth) {
    const f = orthodoxFastOn(d, calOf(org));
    const cd = churchDateOf(d, calOf(org));
    return (
      <div className="mt-1 space-y-1">
        {calOf(org) === 'old' && <p className="text-sm text-white/70">Church date (Old Calendar): {new Date(cd.iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}</p>}
        <p className={`text-sm ${FAST_TONE[f.level]}`}>{FAST_LABEL[f.level]} · {f.reason}</p>
      </div>
    );
  }
  const s = catholicSeason(d);
  return <p className="text-sm text-white/70 mt-1 flex items-center gap-2"><span className="w-3 h-3 rounded-full border border-white/20" style={{ background: COLOR_SWATCH[s.color] }} />{s.label} · {s.color}</p>;
};

export const LiturgyPanel: React.FC<{ org: Organization; onOrgChange: (o: Organization) => void; canEdit: boolean }> = ({ org, onOrgChange, canEdit }) => {
  const t = traditionOf(org);
  const orth = t?.key === 'orthodox';
  const [busy, setBusy] = useState(false);
  const d = today();
  const year = Number(d.slice(0, 4));
  const list = useMemo(() => upcoming(d, 18, orth ? 'orthodox' : 'catholic', { calendar: calOf(org), ascensionThursday: org.faithSettings?.ascensionThursday }), [d, orth, org.faithSettings?.orthodoxCalendar, org.faithSettings?.ascensionThursday]);
  const week = useMemo(() => Array.from({ length: 14 }, (_, i) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + i); const iso = x.toISOString().slice(0, 10); return { iso, fast: orthodoxFastOn(iso, calOf(org)) }; }), [d, org.faithSettings?.orthodoxCalendar]);
  const save = async (patch: Parameters<typeof saveFaithSettings>[1]) => { setBusy(true); try { onOrgChange(await saveFaithSettings(org, patch)); } finally { setBusy(false); } };
  return (
    <div className="grid md:grid-cols-2 gap-4">
      <div className={panel}>
        <p className={lbl}><CalendarDays size={10} className="inline mr-1" />Coming up · {year}</p>
        <ul className="space-y-2">{list.map(o => (
          <li key={o.key + o.iso} className="flex justify-between gap-3 text-sm">
            <span className="text-white min-w-0">{o.name}{o.obligation ? <span className="ml-1.5 text-[9px] font-black uppercase tracking-widest text-amber-300">Obligation</span> : null}{o.note ? <span className="block text-[11px] text-white/40">{o.note}</span> : null}</span>
            <span className="text-white/50 tabular-nums shrink-0">{shortDate(o.iso)}</span>
          </li>))}
        </ul>
      </div>
      <div className="space-y-4">
        {orth ? (
          <div className={panel}>
            <p className={lbl}>Fasting · next two weeks</p>
            <ul className="space-y-1.5">{week.map(w => <li key={w.iso} className="flex justify-between gap-3 text-sm"><span className="text-white/70 tabular-nums">{shortDate(w.iso)}</span><span className={`${FAST_TONE[w.fast.level]} text-right`}>{FAST_LABEL[w.fast.level]}<span className="block text-[10px] text-white/35">{w.fast.reason}</span></span></li>)}</ul>
            <p className="text-[10px] text-white/35 mt-3">Common Greek and Slavic practice. Follow your priest's guidance; local practice varies.</p>
          </div>
        ) : (
          <div className={panel}>
            <p className={lbl}>Today</p>
            <LiturgyToday org={org} />
            <p className="text-[11px] text-white/45 mt-3">Holy days follow the US rules: Jan 1, Aug 15 and Nov 1 are not days of obligation when they fall on a Saturday or Monday.</p>
          </div>
        )}
        {canEdit && (
          <div className={panel}>
            <p className={lbl}>Parish settings</p>
            {orth ? (
              <div className="flex flex-wrap gap-2">
                {(['new', 'old'] as const).map(c => <button key={c} disabled={busy} onClick={() => save({ orthodoxCalendar: c })} className={`${ghost} ${calOf(org) === c ? '!bg-white !text-black' : ''}`}>{calOf(org) === c && <Check size={12} />}{c === 'new' ? 'New Calendar' : 'Old Calendar'}</button>)}
                <p className="w-full text-[11px] text-white/45">New Calendar keeps fixed feasts on civil dates. Old Calendar keeps them 13 days later (Nativity on January 7). Pascha is the same for both.</p>
              </div>
            ) : (
              <label className="flex items-center gap-3 text-sm text-white/75 cursor-pointer">
                <input type="checkbox" id="ascension-thursday" disabled={busy} checked={!!org.faithSettings?.ascensionThursday} onChange={e => save({ ascensionThursday: e.target.checked })} />
                Ascension on Thursday (Boston, Hartford, New York, Omaha, Philadelphia provinces)
              </label>
            )}
            {busy && <Loader2 size={12} className="animate-spin text-white/50 mt-2" />}
          </div>
        )}
        <p className="text-[10px] text-white/30 px-2">Daily readings link out for now; the lectionary text needs a licence before it can be shown here.</p>
      </div>
    </div>
  );
};

export const MemorialsPanel: React.FC<{ org: Organization; onOrgChange: (o: Organization) => void; canEdit: boolean }> = ({ org, onOrgChange, canEdit }) => {
  const t = traditionOf(org);
  const trad = t?.key === 'orthodox' ? 'orthodox' : 'catholic';
  const [name, setName] = useState('');
  const [repose, setRepose] = useState('');
  const [busy, setBusy] = useState(false);
  const day: MemorialDay = org.faithSettings?.memorialDay || 'exact';
  const rows = useMemo(() => (/^\d{4}-\d{2}-\d{2}$/.test(repose) ? memorialsFor(repose, trad, { day, years: 3 }) : []), [repose, trad, day]);
  return (
    <div className="grid md:grid-cols-2 gap-4">
      <div className={panel}>
        <p className={lbl}>{trad === 'orthodox' ? 'Memorial services (mnemosyna)' : 'Memorial Masses'}</p>
        <div className="grid grid-cols-2 gap-3 mb-4">
          <div><label className={lbl} htmlFor="mem-name">Name</label><input id="mem-name" className={field} value={name} onChange={e => setName(e.target.value)} placeholder="Servant of God …" /></div>
          <div><label className={lbl} htmlFor="mem-date">Date of repose</label><input id="mem-date" type="date" className={field} value={repose} onChange={e => setRepose(e.target.value)} /></div>
        </div>
        {rows.length ? (
          <ul className="space-y-2">{rows.map(r => (
            <li key={r.key} className="text-sm">
              <div className="flex justify-between gap-3"><span className="text-white">{r.label}{name ? <span className="text-white/45"> · {name}</span> : null}</span><span className="text-white/60 tabular-nums shrink-0">{shortDate(r.iso, true)}</span></div>
              {r.iso !== r.exact && <p className="text-[10px] text-white/35">Exact day {shortDate(r.exact)}; moved to the nearest {day}.</p>}
              {r.note && <p className="text-[11px] text-amber-300/80 flex gap-1.5 mt-0.5"><AlertTriangle size={11} className="shrink-0 mt-0.5" />{r.note}</p>}
            </li>))}
          </ul>
        ) : <p className="text-xs text-white/45">Enter a date of repose to see every memorial date.</p>}
      </div>
      <div className="space-y-4">
        {canEdit && (
          <div className={panel}>
            <p className={lbl}>Serve memorials on</p>
            <div className="flex flex-wrap gap-2">
              {(['exact', 'saturday', 'sunday'] as const).map(k => <button key={k} disabled={busy} onClick={async () => { setBusy(true); try { onOrgChange(await saveFaithSettings(org, { memorialDay: k })); } finally { setBusy(false); } }} className={`${ghost} ${day === k ? '!bg-white !text-black' : ''}`}>{day === k && <Check size={12} />}{k === 'exact' ? 'The exact day' : `Nearest ${k}`}</button>)}
            </div>
            <p className="text-[11px] text-white/45 mt-2">{trad === 'orthodox' ? 'The 3rd and 9th days always stay on the exact day. Days count from the day of repose as day 1.' : 'Applies from the Month\'s Mind on.'}</p>
          </div>
        )}
        <p className="text-[10px] text-white/30 px-2">Saved memorial lists for the bulletin and the priest arrive with the parish office build.</p>
      </div>
    </div>
  );
};

/** Planner that checks a week's Mass intentions against the stipend rules. Not saved yet (parish office build). */
export const IntentionsPanel: React.FC<{ org: Organization }> = ({ org }) => {
  const orth = traditionOf(org)?.key === 'orthodox';
  const stipend = org.faithSettings?.massStipendCents ?? 1000;
  const d = today();
  const [slots, setSlots] = useState<MassSlot[]>(() => [
    { id: 's1', iso: d, time: '08:00', celebrantId: 'pastor' },
    { id: 's2', iso: d, time: '12:10', celebrantId: 'pastor' },
  ]);
  const [list, setList] = useState<MassIntention[]>([]);
  const [forName, setForName] = useState('');
  const [by, setBy] = useState('');
  const [slotId, setSlotId] = useState('s1');
  const [deceased, setDeceased] = useState(true);
  const [paid, setPaid] = useState(true);
  const check = useMemo(() => validateSchedule(slots, list, { stipendCents: stipend }), [slots, list, stipend]);
  if (orth) return (
    <div className={panel}>
      <p className={lbl}>Commemoration lists</p>
      <p className="text-sm text-white/70">Names for the living and the departed, read at the Proskomedia and the litanies. Families will add names from the parish page with an optional offering to the Memorial Offerings fund.</p>
      <p className="text-[11px] text-white/40 mt-3">Arrives with the parish office build this week.</p>
    </div>
  );
  const add = () => { if (!forName.trim()) return; setList(l => [...l, { id: Math.random().toString(36).slice(2, 8), slotId, forName: forName.trim(), requestedBy: by.trim(), deceased, stipendCents: paid ? stipend : 0 }]); setForName(''); };
  return (
    <div className="grid md:grid-cols-2 gap-4">
      <div className={panel}>
        <p className={lbl}>Plan intentions</p>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><label className={lbl} htmlFor="int-for">For</label><input id="int-for" className={field} value={forName} onChange={e => setForName(e.target.value)} placeholder="Mary Kowalski" /></div>
          <div className="col-span-2"><label className={lbl} htmlFor="int-by">Requested by</label><input id="int-by" className={field} value={by} onChange={e => setBy(e.target.value)} placeholder="the Kowalski family" /></div>
          <div><label className={lbl} htmlFor="int-slot">Mass</label><select id="int-slot" className={field} value={slotId} onChange={e => setSlotId(e.target.value)}>{slots.map(s => <option key={s.id} value={s.id}>{shortDate(s.iso)} {s.time}{s.collective ? ' (collective)' : ''}</option>)}</select></div>
          <div className="flex flex-col justify-end gap-2 text-sm text-white/70">
            <label className="flex items-center gap-2"><input type="checkbox" id="int-deceased" checked={deceased} onChange={e => setDeceased(e.target.checked)} />Deceased</label>
            <label className="flex items-center gap-2"><input type="checkbox" id="int-paid" checked={paid} onChange={e => setPaid(e.target.checked)} />Stipend ${(stipend / 100).toFixed(0)}</label>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 mt-4">
          <button onClick={add} className={ghost}><Plus size={12} />Add intention</button>
          <button onClick={() => setSlots(s => s.map(x => x.id === slotId ? { ...x, collective: !x.collective } : x))} className={ghost}>Toggle collective</button>
        </div>
        <p className="text-[10px] text-white/35 mt-3">Planner preview: not saved yet. Saving, the request form on the parish page and bulletin export arrive with the parish office build. Stipends go straight to the restricted Mass Intentions fund.</p>
      </div>
      <div className="space-y-4">
        <div className={panel}>
          <p className={lbl}>Bulletin</p>
          <ul className="space-y-1.5 text-sm text-white/80">{slots.map(s => <li key={s.id}>{bulletinLine(s, list.filter(i => i.slotId === s.id))}</li>)}</ul>
          {list.length > 0 && <ul className="mt-3 space-y-1">{list.map(i => <li key={i.id} className="flex justify-between text-[11px] text-white/45"><span>{i.forName}</span><button aria-label={`Remove ${i.forName}`} onClick={() => setList(l => l.filter(x => x.id !== i.id))}><Trash2 size={11} /></button></li>)}</ul>}
        </div>
        <div className={panel}>
          <p className={lbl}>Rules check</p>
          {check.issues.length === 0 ? <p className="text-sm text-emerald-300 flex items-center gap-1.5"><Check size={13} />Every Mass follows the stipend rules.</p>
            : <ul className="space-y-1.5">{check.issues.map((x, i) => <li key={i} className="text-sm text-amber-300 flex gap-1.5"><AlertTriangle size={13} className="shrink-0 mt-0.5" />{x.message}</li>)}</ul>}
          {check.forward.length > 0 && <p className="text-[11px] text-white/50 mt-2">To forward to the diocese: ${(check.forward.reduce((t, f) => t + f.cents, 0) / 100).toFixed(2)} ({check.forward.map(f => f.reason === 'bination' ? 'second Mass the same day' : 'collective Mass').join(', ')}).</p>}
        </div>
      </div>
    </div>
  );
};
