// FaithToolsHub — Manage › Faith Tools. What a non-Christian (or any) faith community needs that a church stack
// doesn't have: its own template, prayer + iqamah times and a masjid TV screen, zakat settings, the yahrzeit list,
// Shabbat mode and the holiday calendar. Tabs appear per tradition (services/faithTraditions › tools).
import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Calculator, Check, Clock, Download, Flame, Loader2, MapPin, MonitorPlay, Plus, Printer, Trash2, Upload } from 'lucide-react';
import type { Organization, Ministry } from '../../../types';
import { traditionByKey, traditionFunds, traditionMinistries, traditionOf, type FaithTraditionKey } from '../../../services/faithTraditions';
import { saveFaithSettings, listYahrzeits, saveYahrzeit, deleteYahrzeit, parseYahrzeitCsv, type YahrzeitRecord } from '../../../services/faithService';
import { updateOrganization } from '../../../services/organizationService';
import { CALC_METHODS, formatHijri, hijriFromGregorian, fixedFromHijri } from '../../../services/prayerTimes';
import { formatHebrewDate, hebrewFromIso, nextYahrzeit, hebrewDeathDate, upcomingJewishHolidays, isoFromFixed } from '../../../services/hebrewCalendar';
import FaithTemplateGallery, { FaithTemplatePreview } from './FaithTemplateGallery';
import { PrayerTimesStrip, PrayerTimesScreen } from './PrayerTimesBoard';
import ZakatCalculator from './ZakatCalculator';
import { LiturgyPanel, MemorialsPanel, IntentionsPanel, LiturgyToday } from './LiturgyPanels';

const field = 'w-full bg-black/40 border border-white/10 rounded-2xl px-4 py-3 text-sm text-white outline-none focus:border-[#FF8C00]/60 transition-all placeholder:text-white/25';
const lbl = 'text-[9px] font-black uppercase tracking-widest text-white/40 mb-1.5 block';
const panel = 'ev-panel p-5 rounded-[2rem] bg-white/[0.03] border border-white/10';
const btn = 'px-4 py-2.5 rounded-full bg-white text-black text-[10px] font-black uppercase tracking-widest disabled:opacity-30 inline-flex items-center gap-1.5';
const ghost = 'px-4 py-2.5 rounded-full bg-white/[0.06] border border-white/10 text-white/75 text-[10px] font-black uppercase tracking-widest disabled:opacity-30 inline-flex items-center gap-1.5';
const today = () => new Date().toISOString().slice(0, 10);

type Tab = 'today' | 'tradition' | 'prayer' | 'zakat' | 'yahrzeit' | 'shabbat' | 'liturgy' | 'memorials' | 'intentions';

interface Props { org: Organization; onOrgChange: (o: Organization) => void; canManage: boolean; canFinance: boolean; canPeople: boolean }

const FaithToolsHub: React.FC<Props> = ({ org, onOrgChange, canManage, canFinance, canPeople }) => {
  const t = traditionOf(org);
  const tools = new Set(t?.tools || []);
  const tabs: { k: Tab; l: string; show: boolean }[] = [
    { k: 'today', l: 'Today', show: true },
    { k: 'tradition', l: 'Tradition & template', show: canManage },
    { k: 'prayer', l: 'Prayer times', show: tools.has('prayerTimes') },
    { k: 'zakat', l: 'Zakat', show: tools.has('zakat') },
    { k: 'yahrzeit', l: 'Yahrzeit', show: tools.has('yahrzeit') && canPeople },
    { k: 'shabbat', l: 'Shabbat mode', show: tools.has('shabbatMode') && canManage },
    { k: 'liturgy', l: 'Liturgical year', show: tools.has('liturgicalYear') || tools.has('orthodoxCalendar') },
    { k: 'memorials', l: 'Memorials', show: tools.has('memorials') },
    { k: 'intentions', l: t?.key === 'orthodox' ? 'Commemorations' : 'Mass intentions', show: tools.has('massIntentions') },
  ];
  const [tab, setTab] = useState<Tab>('today');
  return (
    <div className="space-y-5">
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
        {tabs.filter(x => x.show).map(x => <button key={x.k} onClick={() => setTab(x.k)} className={`shrink-0 px-4 py-2 rounded-full text-[10px] font-black uppercase tracking-widest border ${tab === x.k ? 'bg-white text-black border-white' : 'bg-white/5 border-white/10 text-white/55'}`}>{x.l}</button>)}
      </div>
      {tab === 'today' && <TodayPanel org={org} />}
      {tab === 'tradition' && canManage && <TraditionPanel org={org} onOrgChange={onOrgChange} />}
      {tab === 'prayer' && <PrayerPanel org={org} onOrgChange={onOrgChange} canEdit={canManage} />}
      {tab === 'zakat' && <ZakatPanel org={org} onOrgChange={onOrgChange} canEdit={canFinance || canManage} />}
      {tab === 'yahrzeit' && <YahrzeitPanel org={org} />}
      {tab === 'shabbat' && <ShabbatPanel org={org} onOrgChange={onOrgChange} />}
      {tab === 'liturgy' && <LiturgyPanel org={org} onOrgChange={onOrgChange} canEdit={canManage} />}
      {tab === 'memorials' && <MemorialsPanel org={org} onOrgChange={onOrgChange} canEdit={canManage} />}
      {tab === 'intentions' && <IntentionsPanel org={org} />}
    </div>
  );
};

// ── Today ──
const TodayPanel: React.FC<{ org: Organization }> = ({ org }) => {
  const t = traditionOf(org);
  const d = today();
  const [y, m, dd] = d.split('-').map(Number);
  const hijri = hijriFromGregorian({ year: y, month: m, day: dd }, org.faithSettings?.prayer?.hijriAdjust || 0);
  const islamicDays = useMemo(() => {
    const yr = hijri.year;
    const mk = (label: string, month: number, day: number, yy = yr) => ({ label, iso: isoFromFixed(fixedFromHijri({ year: yy, month, day })) });
    return [mk('Ramadan begins', 9, 1), mk('Eid al-Fitr', 10, 1), mk('Day of Arafah', 12, 9), mk('Eid al-Adha', 12, 10), mk('Islamic New Year', 1, 1, yr + 1), mk('Ramadan begins', 9, 1, yr + 1)].filter(x => x.iso >= d).slice(0, 4);
  }, [hijri.year, d]);
  return (
    <div className="grid md:grid-cols-2 gap-4">
      <div className={panel}>
        <p className={lbl}>Today</p>
        <p className="text-2xl font-black text-white" style={{ fontFamily: 'Outfit, sans-serif' }}>{new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
        {t?.key === 'jewish' && <p className="text-sm text-white/70 mt-1">{formatHebrewDate(hebrewFromIso(d))}</p>}
        {t?.key === 'muslim' && <p className="text-sm text-white/70 mt-1">{formatHijri(hijri)}</p>}
        {(t?.key === 'catholic' || t?.key === 'orthodox') && <LiturgyToday org={org} />}
        {t && <p className="text-[11px] text-white/45 mt-3">Template: {t.label}</p>}
      </div>
      <div className={panel}>
        <p className={lbl}><CalendarDays size={10} className="inline mr-1" />Coming up</p>
        {t?.key === 'jewish' && <ul className="space-y-1.5">{upcomingJewishHolidays(d, 6).map(h => <li key={h.key + h.iso} className="flex justify-between text-sm"><span className="text-white">{h.name}</span><span className="text-white/50 tabular-nums">{new Date(h.iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}{h.days > 1 ? ` · ${h.days} days` : ''}</span></li>)}</ul>}
        {t?.key === 'muslim' && <><ul className="space-y-1.5">{islamicDays.map(h => <li key={h.label + h.iso} className="flex justify-between text-sm"><span className="text-white">{h.label}</span><span className="text-white/50 tabular-nums">≈ {new Date(h.iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span></li>)}</ul><p className="text-[10px] text-white/35 mt-2">Calculated dates. Your community's moon sighting decides; adjust the Hijri offset in Prayer times.</p></>}
        {(t?.key === 'catholic' || t?.key === 'orthodox') && <LiturgyToday org={org} upcomingOnly />}
        {t && t.key !== 'jewish' && t.key !== 'muslim' && t.key !== 'catholic' && t.key !== 'orthodox' && <p className="text-xs text-white/50">Add your festivals and holy days to the Calendar. Plajah computes Hebrew and Hijri dates; lunisolar calendars like the Hindu panchang are set by your priests, so they're entered by hand.</p>}
      </div>
      {t?.key === 'muslim' && <div className="md:col-span-2"><PrayerTimesStrip org={org} /></div>}
    </div>
  );
};

// ── Tradition ──
const TraditionPanel: React.FC<{ org: Organization; onOrgChange: (o: Organization) => void }> = ({ org, onOrgChange }) => {
  const cur = traditionOf(org);
  const [pick, setPick] = useState<FaithTraditionKey | undefined>(cur?.key);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const t = traditionByKey(pick);
  const existingNames = new Set((org.ministries || []).map(m => m.name.toLowerCase()));
  const existingFunds = new Set((org.givingFunds || []).map(f => f.name.toLowerCase()));
  const newDepts: Ministry[] = (pick && traditionMinistries(pick, () => Math.random().toString(36).slice(2, 10)) || []).filter(m => !existingNames.has(m.name.toLowerCase()));
  const newFunds = (pick ? traditionFunds(pick) : []).filter(f => !existingFunds.has(f.name.toLowerCase()));
  const apply = async (withDepts: boolean, withFunds: boolean) => {
    if (!pick) return;
    setBusy(true); setMsg('');
    try {
      let o = await saveFaithSettings(org, { tradition: pick });
      const patch: Partial<Organization> = {};
      if (withDepts && newDepts.length) patch.ministries = [...(org.ministries || []), ...newDepts.map((m, i) => ({ ...m, order: (org.ministries || []).length + i }))];
      if (withFunds && newFunds.length) patch.givingFunds = [...(org.givingFunds || []), ...newFunds];
      if (Object.keys(patch).length) { await updateOrganization(org.id, patch); o = { ...o, ...patch }; }
      onOrgChange(o);
      setMsg('Saved. Nothing existing was removed or renamed.');
    } catch (e: any) { setMsg(e?.message || 'Could not save.'); }
    setBusy(false);
  };
  return (
    <div className="space-y-5">
      <FaithTemplateGallery value={pick} onPick={setPick} name={org.name} include={org.orgType === 'CHURCH' ? 'christianFamily' : 'nonChristian'} />
      {t && (
        <div className={`${panel} grid md:grid-cols-[auto,1fr] gap-6 items-start`}>
          <FaithTemplatePreview t={t} name={org.name} />
          <div className="space-y-3">
            <p className="text-lg font-black text-white">{t.label}</p>
            <p className="text-xs text-white/55">Leader title: <b className="text-white/80">{t.vocab.leader}</b> · {t.vocab.departments}: <b className="text-white/80">{t.departments.length || 'church set'}</b> · School: <b className="text-white/80">{t.vocab.school}</b></p>
            {t.notes?.map(n => <p key={n} className="text-[11px] text-white/50">· {n}</p>)}
            <div className="text-[11px] text-white/60"><b className="text-white/80">{newDepts.length}</b> departments and <b className="text-white/80">{newFunds.length}</b> funds would be added{newFunds.some(f => f.restricted) ? ' (restricted funds stay restricted)' : ''}. Existing ones are kept as they are.</div>
            <div className="flex gap-2 flex-wrap">
              <button disabled={busy} onClick={() => apply(true, true)} className={btn}>{busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Use this template</button>
              <button disabled={busy} onClick={() => apply(false, false)} className={ghost}>Only switch the words</button>
            </div>
            {msg && <p className="text-[11px] text-emerald-300">{msg}</p>}
          </div>
        </div>
      )}
    </div>
  );
};

// ── Prayer times ──
const PrayerPanel: React.FC<{ org: Organization; onOrgChange: (o: Organization) => void; canEdit: boolean }> = ({ org, onOrgChange, canEdit }) => {
  const p = org.faithSettings?.prayer || {};
  const [lat, setLat] = useState(p.lat?.toString() || '');
  const [lng, setLng] = useState(p.lng?.toString() || '');
  const [tz, setTz] = useState(p.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [method, setMethod] = useState(p.method || 'ISNA');
  const [asr, setAsr] = useState<'standard' | 'hanafi'>(p.asr || 'standard');
  const [iq, setIq] = useState<Record<string, string>>({ fajr: '+20', dhuhr: '+15', asr: '+10', maghrib: '+5', isha: '+10', ...(p.iqamah || {}) });
  const [jumuah, setJumuah] = useState((p.jumuah || []).join(', '));
  const [adj, setAdj] = useState(p.hijriAdjust || 0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [screen, setScreen] = useState(false);
  const locate = () => navigator.geolocation?.getCurrentPosition(pos => { setLat(pos.coords.latitude.toFixed(4)); setLng(pos.coords.longitude.toFixed(4)); }, () => setMsg('Location not available; type the coordinates.'));
  const save = async () => {
    const la = Number(lat), ln = Number(lng);
    if (!(Math.abs(la) <= 90 && Math.abs(ln) <= 180) || lat === '' || lng === '') { setMsg('Enter a valid latitude and longitude.'); return; }
    const bad = Object.entries(iq).find(([, v]) => v && !/^\+\d{1,3}$/.test(v) && !/^\d{1,2}:\d{2}$/.test(v));
    if (bad) { setMsg(`Iqamah for ${bad[0]}: use +minutes (like +15) or a time (like 13:30).`); return; }
    setBusy(true); setMsg('');
    try {
      onOrgChange(await saveFaithSettings(org, { prayer: { lat: la, lng: ln, timeZone: tz, method, asr, iqamah: iq, jumuah: jumuah.split(',').map(s => s.trim()).filter(Boolean), hijriAdjust: adj } }));
      setMsg('Saved. The page strip and TV screen update within a minute.');
    } catch (e: any) { setMsg(e?.message || 'Could not save.'); }
    setBusy(false);
  };
  const tvLink = `${window.location.origin}/org/${org.id}?screen=prayer`;
  return (
    <div className="space-y-5">
      <PrayerTimesStrip org={org} onOpenScreen={() => setScreen(true)} />
      {screen && <PrayerTimesScreen org={org} onClose={() => setScreen(false)} />}
      <div className={panel}>
        <div className="flex items-center justify-between gap-2 mb-4 flex-wrap">
          <p className="text-sm font-black text-white flex items-center gap-2"><MonitorPlay size={14} /> Masjid TV screen</p>
          <div className="flex gap-2"><button onClick={() => setScreen(true)} className={ghost}>Open full screen</button><button onClick={() => navigator.clipboard?.writeText(tvLink)} className={ghost}>Copy TV link</button></div>
        </div>
        <p className="text-[11px] text-white/50">Open the TV link on any smart TV or a small PC by the musalla. It shows the clock, today's adhan and iqamah, a countdown to the next prayer, Jumu'ah on Fridays and suhoor/iftar in Ramadan.</p>
      </div>
      <div className={`${panel} space-y-4`}>
        <p className="text-sm font-black text-white flex items-center gap-2"><Clock size={14} /> Calculation</p>
        <div className="grid sm:grid-cols-3 gap-3">
          <div><label className={lbl}>Latitude</label><input value={lat} onChange={e => setLat(e.target.value)} disabled={!canEdit} className={field} placeholder="42.3314" /></div>
          <div><label className={lbl}>Longitude</label><input value={lng} onChange={e => setLng(e.target.value)} disabled={!canEdit} className={field} placeholder="-83.0458" /></div>
          <div><label className={lbl}>Time zone</label><input value={tz} onChange={e => setTz(e.target.value)} disabled={!canEdit} className={field} /></div>
        </div>
        {canEdit && <button onClick={locate} className={ghost}><MapPin size={12} /> Use this device's location</button>}
        <div className="grid sm:grid-cols-2 gap-3">
          <div><label className={lbl}>Method</label><select value={method} onChange={e => setMethod(e.target.value)} disabled={!canEdit} className={field}>{CALC_METHODS.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}</select></div>
          <div><label className={lbl}>Asr</label><select value={asr} onChange={e => setAsr(e.target.value as any)} disabled={!canEdit} className={field}><option value="standard">Standard (Shafi'i, Maliki, Hanbali)</option><option value="hanafi">Hanafi</option></select></div>
        </div>
        <div>
          <label className={lbl}>Iqamah (+minutes after adhan, or a fixed time like 13:30)</label>
          <div className="grid grid-cols-5 gap-2">{(['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const).map(k => <div key={k}><p className="text-[10px] text-white/50 mb-1 capitalize">{k}</p><input value={iq[k] || ''} onChange={e => setIq(x => ({ ...x, [k]: e.target.value }))} disabled={!canEdit} className={field} /></div>)}</div>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div><label className={lbl}>Jumu'ah khutbah times</label><input value={jumuah} onChange={e => setJumuah(e.target.value)} disabled={!canEdit} className={field} placeholder="1:15 PM, 2:30 PM" /></div>
          <div><label className={lbl}>Hijri date adjustment (moon sighting)</label><select value={adj} onChange={e => setAdj(Number(e.target.value))} disabled={!canEdit} className={field}>{[-2, -1, 0, 1, 2].map(v => <option key={v} value={v}>{v > 0 ? `+${v}` : v} day{Math.abs(v) === 1 ? '' : 's'}</option>)}</select></div>
        </div>
        {canEdit && <button onClick={save} disabled={busy} className={btn}>{busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Save prayer times</button>}
        {msg && <p className="text-[11px] text-white/60">{msg}</p>}
      </div>
    </div>
  );
};

// ── Zakat ──
const ZakatPanel: React.FC<{ org: Organization; onOrgChange: (o: Organization) => void; canEdit: boolean }> = ({ org, onOrgChange, canEdit }) => {
  const z = org.faithSettings?.zakat || {};
  const [basis, setBasis] = useState<'silver' | 'gold'>(z.nisabBasis || 'silver');
  const [gold, setGold] = useState(z.goldPerGram?.toString() || '');
  const [silver, setSilver] = useState(z.silverPerGram?.toString() || '');
  const [fitr, setFitr] = useState(z.fitrPerPerson?.toString() || '');
  const [preview, setPreview] = useState(false);
  const [msg, setMsg] = useState('');
  const hasZakatFund = (org.givingFunds || []).some(f => f.name === 'Zakat');
  const save = async () => {
    const n = (s: string) => (s.trim() === '' ? undefined : Number(s));
    try { onOrgChange(await saveFaithSettings(org, { zakat: { nisabBasis: basis, goldPerGram: n(gold), silverPerGram: n(silver), fitrPerPerson: n(fitr), pricesUpdatedAt: Date.now() } })); setMsg('Saved.'); }
    catch (e: any) { setMsg(e?.message || 'Could not save.'); }
  };
  return (
    <div className="space-y-4">
      {!hasZakatFund && <p className="text-[11px] text-amber-300">There's no fund named "Zakat" yet. Use Tradition & template to add the masjid funds (zakat stays restricted).</p>}
      <div className={`${panel} space-y-4`}>
        <p className="text-sm font-black text-white flex items-center gap-2"><Calculator size={14} /> Nisab and prices</p>
        <div className="grid sm:grid-cols-4 gap-3">
          <div><label className={lbl}>Nisab basis</label><select value={basis} onChange={e => setBasis(e.target.value as any)} disabled={!canEdit} className={field}><option value="silver">Silver (595 g)</option><option value="gold">Gold (85 g)</option></select></div>
          <div><label className={lbl}>Gold $ / gram</label><input value={gold} onChange={e => setGold(e.target.value)} disabled={!canEdit} className={field} inputMode="decimal" /></div>
          <div><label className={lbl}>Silver $ / gram</label><input value={silver} onChange={e => setSilver(e.target.value)} disabled={!canEdit} className={field} inputMode="decimal" /></div>
          <div><label className={lbl}>Zakat al-Fitr / person</label><input value={fitr} onChange={e => setFitr(e.target.value)} disabled={!canEdit} className={field} inputMode="decimal" /></div>
        </div>
        <p className="text-[10px] text-white/40">Plajah doesn't pull live metal prices. Update them before Ramadan and whenever they move; the calculator flags prices older than 14 days.</p>
        <div className="flex gap-2">{canEdit && <button onClick={save} className={btn}><Check size={12} /> Save</button>}<button onClick={() => setPreview(true)} className={ghost}>Preview calculator</button></div>
        {msg && <p className="text-[11px] text-emerald-300">{msg}</p>}
      </div>
      {preview && <ZakatCalculator org={org} onClose={() => setPreview(false)} onGive={() => setPreview(false)} />}
    </div>
  );
};

// ── Yahrzeit ──
const YahrzeitPanel: React.FC<{ org: Organization }> = ({ org }) => {
  const [rows, setRows] = useState<YahrzeitRecord[] | null>(null);
  const [draft, setDraft] = useState({ deceasedName: '', hebrewName: '', deathDate: '', afterSunset: false, relation: '', mournerNames: '', public: false, adarCustom: 'adar1' as 'adar1' | 'adar2' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [range, setRange] = useState(30);
  const load = () => listYahrzeits(org.id).then(setRows).catch(() => setRows([]));
  useEffect(() => { load(); }, [org.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const d = today();
  const upcoming = useMemo(() => (rows || []).map(r => ({ r, y: nextYahrzeit(r.deathDate, d, { afterSunset: r.afterSunset, adarCustom: r.adarCustom }) })).sort((a, b) => a.y.iso.localeCompare(b.y.iso)), [rows, d]);
  const limitIso = new Date(Date.now() + range * 86400000).toISOString().slice(0, 10);
  const soon = upcoming.filter(x => x.y.iso <= limitIso);
  const add = async () => {
    if (!draft.deceasedName.trim() || !draft.deathDate) { setMsg('Enter a name and the date of death.'); return; }
    setBusy(true); setMsg('');
    try { await saveYahrzeit({ orgId: org.id, ...draft, deceasedName: draft.deceasedName.trim() }); setDraft({ ...draft, deceasedName: '', hebrewName: '', deathDate: '', relation: '', mournerNames: '' }); await load(); }
    catch (e: any) { setMsg(e?.message || 'Could not save.'); }
    setBusy(false);
  };
  const importCsv = async (f: File) => {
    const { rows: parsed, skipped } = parseYahrzeitCsv(await f.text());
    setBusy(true);
    for (const r of parsed) await saveYahrzeit({ orgId: org.id, ...r }).catch(() => {});
    await load(); setBusy(false);
    setMsg(`Imported ${parsed.length}${skipped ? `, skipped ${skipped} without a name or date` : ''}.`);
  };
  const printList = () => {
    const w = window.open('', '_blank'); if (!w) return;
    const items = soon.map(x => `<tr><td>${esc(x.r.deceasedName)}${x.r.hebrewName ? `<br><small>${esc(x.r.hebrewName)}</small>` : ''}</td><td>${esc(x.r.relation || x.r.mournerNames || '')}</td><td>${formatHebrewDate(x.y.hebrew)}</td><td>${new Date(x.y.iso + 'T12:00:00').toDateString()}</td></tr>`).join('');
    w.document.write(`<html><head><title>Yahrzeit list</title><style>body{font-family:Georgia,serif;padding:32px}table{width:100%;border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #ddd;text-align:left}</style></head><body><h2>${esc(org.name)}: Yahrzeits, next ${range} days</h2><table><tr><th>Name</th><th>Remembered by</th><th>Hebrew date</th><th>Date</th></tr>${items}</table></body></html>`);
    w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
  };
  if (!rows) return <div className="flex justify-center py-12"><Loader2 className="animate-spin text-white/30" /></div>;
  const hd = draft.deathDate ? hebrewDeathDate(draft.deathDate, draft.afterSunset) : null;
  return (
    <div className="space-y-5">
      <div className={panel}>
        <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
          <p className="text-sm font-black text-white flex items-center gap-2"><Flame size={14} className="text-amber-300" /> Coming up</p>
          <div className="flex gap-2 items-center">
            <select value={range} onChange={e => setRange(Number(e.target.value))} className="bg-black/40 border border-white/10 rounded-full px-3 py-2 text-[11px] text-white"><option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option></select>
            <button onClick={printList} disabled={!soon.length} className={ghost}><Printer size={12} /> Print reading list</button>
          </div>
        </div>
        {soon.length === 0 ? <p className="text-xs text-white/45">No yahrzeits in the next {range} days.</p> : (
          <div className="space-y-1.5">{soon.map(({ r, y }) => (
            <div key={r.id} className="flex items-center gap-3 px-3 py-2.5 rounded-2xl bg-white/[0.04]">
              <div className="flex-1 min-w-0"><p className="text-sm font-bold text-white truncate">{r.deceasedName}{r.hebrewName && <span className="text-white/45 font-normal"> · {r.hebrewName}</span>}</p><p className="text-[11px] text-white/45 truncate">{r.relation || r.mournerNames || ''}</p></div>
              <div className="text-right shrink-0"><p className="text-[12px] text-white tabular-nums">{new Date(y.iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</p><p className="text-[10px] text-white/45">{formatHebrewDate(y.hebrew)} · from sundown {new Date(y.beginsEveningOf + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' })}</p></div>
            </div>
          ))}</div>
        )}
      </div>
      <div className={`${panel} space-y-3`}>
        <p className="text-sm font-black text-white flex items-center gap-2"><Plus size={14} /> Add a name</p>
        <div className="grid sm:grid-cols-2 gap-3">
          <div><label className={lbl}>Name of the deceased</label><input value={draft.deceasedName} onChange={e => setDraft({ ...draft, deceasedName: e.target.value })} className={field} /></div>
          <div><label className={lbl}>Hebrew name (optional)</label><input value={draft.hebrewName} onChange={e => setDraft({ ...draft, hebrewName: e.target.value })} className={field} dir="auto" /></div>
          <div><label className={lbl}>Date of death</label><input type="date" value={draft.deathDate} onChange={e => setDraft({ ...draft, deathDate: e.target.value })} className={field} /></div>
          <div><label className={lbl}>Remembered by</label><input value={draft.mournerNames} onChange={e => setDraft({ ...draft, mournerNames: e.target.value })} className={field} placeholder="Rachel Cohen (daughter)" /></div>
        </div>
        <div className="flex flex-wrap gap-4 text-[12px] text-white/70">
          <label className="flex items-center gap-2"><input type="checkbox" checked={draft.afterSunset} onChange={e => setDraft({ ...draft, afterSunset: e.target.checked })} /> Died after sundown</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={draft.public} onChange={e => setDraft({ ...draft, public: e.target.checked })} /> Show on the memorial board</label>
          <label className="flex items-center gap-2">Adar in a leap year: <select value={draft.adarCustom} onChange={e => setDraft({ ...draft, adarCustom: e.target.value as any })} className="bg-black/40 border border-white/10 rounded-lg px-2 py-1"><option value="adar1">Adar I</option><option value="adar2">Adar II</option></select></label>
        </div>
        {hd && <p className="text-[11px] text-white/55">Hebrew date of death: <b className="text-white/80">{formatHebrewDate(hd)}</b></p>}
        <div className="flex gap-2 flex-wrap">
          <button onClick={add} disabled={busy} className={btn}>{busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Save</button>
          <label className={`${ghost} cursor-pointer`}><Upload size={12} /> Import CSV<input type="file" accept=".csv,text/csv" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) importCsv(f); }} /></label>
        </div>
        <p className="text-[10px] text-white/35">CSV columns: name, date of death, and optionally Hebrew name, relation and mourners. Works with ShulCloud, Chaverim and spreadsheet exports.</p>
        {msg && <p className="text-[11px] text-white/60">{msg}</p>}
      </div>
      <div className={panel}>
        <p className="text-sm font-black text-white mb-3">All names · {rows.length}</p>
        <div className="space-y-1 max-h-[360px] overflow-y-auto">{upcoming.map(({ r, y }) => (
          <div key={r.id} className="flex items-center gap-3 text-[12px] px-2 py-1.5 rounded-xl hover:bg-white/[0.03]">
            <span className="flex-1 text-white/80 truncate">{r.deceasedName}</span>
            <span className="text-white/45 tabular-nums">{y.iso}</span>
            <button title={r.public ? 'On the memorial board' : 'Private'} onClick={async () => { await saveYahrzeit({ ...r, public: !r.public }); load(); }} className={`text-[9px] font-black uppercase tracking-widest ${r.public ? 'text-amber-300' : 'text-white/30'}`}>{r.public ? 'Board' : 'Private'}</button>
            <button onClick={async () => { if (confirm(`Remove ${r.deceasedName} from the list?`)) { await deleteYahrzeit(r.id); load(); } }} className="text-white/30 hover:text-red-400" aria-label="Remove"><Trash2 size={13} /></button>
          </div>
        ))}</div>
        <button onClick={() => { const csv = ['Name,Hebrew name,Date of death,After sunset,Remembered by,Next yahrzeit', ...upcoming.map(({ r, y }) => [r.deceasedName, r.hebrewName || '', r.deathDate, r.afterSunset ? 'yes' : '', r.mournerNames || '', y.iso].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))].join('\r\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'yahrzeits.csv'; a.click(); }} className={`${ghost} mt-3`}><Download size={12} /> Export CSV</button>
      </div>
    </div>
  );
};
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

// ── Shabbat mode ──
const ShabbatPanel: React.FC<{ org: Organization; onOrgChange: (o: Organization) => void }> = ({ org, onOrgChange }) => {
  const on = !!org.faithSettings?.shabbatMode;
  const hasLoc = org.faithSettings?.prayer?.lat !== undefined;
  const [lat, setLat] = useState(org.faithSettings?.prayer?.lat?.toString() || '');
  const [lng, setLng] = useState(org.faithSettings?.prayer?.lng?.toString() || '');
  const [msg, setMsg] = useState('');
  const save = async (shabbatMode: boolean) => {
    const la = Number(lat), ln = Number(lng);
    if (shabbatMode && (lat === '' || lng === '' || !(Math.abs(la) <= 90 && Math.abs(ln) <= 180))) { setMsg('Enter your location so sundown can be worked out.'); return; }
    const prayer = { ...(org.faithSettings?.prayer || {}), lat: la, lng: ln, timeZone: org.faithSettings?.prayer?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone };
    onOrgChange(await saveFaithSettings(org, { shabbatMode, prayer }));
    setMsg(shabbatMode ? 'On. Online giving rests from 18 minutes before Friday sundown to Saturday nightfall.' : 'Off.');
  };
  return (
    <div className={`${panel} space-y-3`}>
      <p className="text-sm font-black text-white">Shabbat mode</p>
      <p className="text-[12px] text-white/60">When on, the give button on your page is replaced with a short note from candle lighting on Friday until nightfall on Saturday (sun 8.5° below the horizon), worked out for your location each week. Holidays aren't paused automatically yet.</p>
      {!hasLoc && <div className="grid grid-cols-2 gap-3"><input value={lat} onChange={e => setLat(e.target.value)} className={field} placeholder="Latitude" /><input value={lng} onChange={e => setLng(e.target.value)} className={field} placeholder="Longitude" /></div>}
      <button onClick={() => save(!on)} className={on ? ghost : btn}>{on ? 'Turn off' : 'Turn on Shabbat mode'}</button>
      {msg && <p className="text-[11px] text-white/60">{msg}</p>}
    </div>
  );
};

export default FaithToolsHub;
