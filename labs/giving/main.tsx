// Giving lab: Giver Care / Donor Retention on generated example data, plus the faith template gallery, a masjid
// prayer strip and the zakat calculator. Example data only; Firestore calls fail quietly here (no sign-in).
//   npx vite --config giving-lab.vite.config.mjs -> http://127.0.0.1:3266/giving-lab.html  (?view=faith for the faith tools, ?view=parish for Catholic/Orthodox)
import React, { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import RetentionTab from '../../components/elevate/chms/finance/RetentionTab';
import FaithTemplateGallery from '../../components/elevate/faith/FaithTemplateGallery';
import { PrayerTimesStrip } from '../../components/elevate/faith/PrayerTimesBoard';
import ZakatCalculator from '../../components/elevate/faith/ZakatCalculator';
import { LiturgyPanel, MemorialsPanel, IntentionsPanel, LiturgyToday } from '../../components/elevate/faith/LiturgyPanels';
import { indexPeople } from '../../services/chmsFinanceReports';
import type { Organization, ChmsPerson, ChmsHousehold } from '../../types';
import type { FaithTraditionKey } from '../../services/faithTraditions';

// Deterministic random so screenshots are stable.
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const DAY = 86400000, NOW = Date.UTC(2026, 10, 30);
const FIRST = ['Grace', 'Marcus', 'Aisha', 'David', 'Ruth', 'Omar', 'Lena', 'James', 'Naomi', 'Tariq', 'Esther', 'Caleb', 'Priya', 'Samuel', 'Leah', 'Yusuf', 'Hannah', 'Isaac', 'Mia', 'Elijah'];
const LAST = ['Johnson', 'Williams', 'Cohen', 'Rahman', 'Brown', 'Davis', 'Patel', 'Moore', 'Taylor', 'Thomas', 'Jackson', 'White', 'Harris', 'Martin', 'Lewis', 'Walker', 'Young', 'King', 'Wright', 'Scott'];

function makeData() {
  const households: ChmsHousehold[] = [], people: ChmsPerson[] = [], ledger: any[] = [];
  for (let i = 0; i < 160; i++) {
    const hid = `h${i}`, last = LAST[i % LAST.length];
    households.push({ id: hid, orgId: 'lab', name: `The ${last} family${i >= 20 ? ` ${Math.floor(i / 20)}` : ''}`.replace(/ 0$/, '') } as any);
    const pid = `p${i}`;
    people.push({ id: pid, orgId: 'lab', householdId: hid, firstName: FIRST[i % FIRST.length], lastName: last, status: 'MEMBER', ministryIds: rnd() < 0.3 ? ['m1'] : [] } as any);
    const kind = rnd();
    const amount = Math.round((25 + rnd() * 200) / 5) * 5;
    const startDays = kind < 0.12 ? Math.floor(rnd() * 80) : 200 + Math.floor(rnd() * 900);
    const monthly = rnd() < 0.3;
    const stopsAt = kind > 0.82 ? 300 + Math.floor(rnd() * 300) : kind > 0.72 ? 80 + Math.floor(rnd() * 60) : 0;
    for (let d = startDays; d >= stopsAt; d -= monthly ? 30 : 14 + Math.floor(rnd() * 40)) {
      if (!monthly && rnd() < 0.2) continue;
      ledger.push({ id: `g${ledger.length}`, orgId: 'lab', personId: pid, householdId: hid, fundId: 'f1', fundName: 'General', amount: amount * (d < 365 && kind > 0.6 && kind < 0.66 ? 1.6 : 1), date: iso(NOW - d * DAY), method: 'ONLINE', status: 'POSTED', deductible: true, enteredBy: 'lab', createdAt: 0, origin: 'LEDGER', ...(monthly ? { stripeSubscriptionId: `sub_${i}` } : {}) });
      if (kind < 0.12) break; // first-time givers: one gift
    }
  }
  return { households, people, ledger };
}

const baseOrg = (orgType: Organization['orgType'], tradition?: FaithTraditionKey): Organization => ({
  id: 'lab', orgType, name: orgType === 'NONPROFIT' ? 'Eastside Food Partners' : tradition === 'muslim' ? 'Masjid An-Nur' : 'Grace Chapel', about: '', creatorId: 'lab', admins: ['lab'], createdAt: 0, updatedAt: 0,
  givingFunds: [{ id: 'f1', name: 'General' }, { id: 'fz', name: 'Zakat', restricted: true }, { id: 'ff', name: 'Zakat al-Fitr', restricted: true }],
  faithSettings: { tradition, prayer: { lat: 42.3314, lng: -83.0458, timeZone: 'America/Detroit', method: 'ISNA', iqamah: { fajr: '+20', dhuhr: '13:30', asr: '+10', maghrib: '+5', isha: '+10' }, jumuah: ['1:15 PM', '2:30 PM'] }, zakat: { nisabBasis: 'silver', silverPerGram: 1.05, goldPerGram: 98, fitrPerPerson: 15, pricesUpdatedAt: Date.now() } },
} as Organization);

const Lab: React.FC = () => {
  const view = new URLSearchParams(location.search).get('view') || 'retention';
  const [mode, setMode] = useState<'faith' | 'nonprofit'>('faith');
  const [pick, setPick] = useState<FaithTraditionKey>('muslim');
  const [zakat, setZakat] = useState(false);
  const data = useMemo(makeData, []);
  const org = baseOrg(mode === 'faith' ? 'CHURCH' : 'NONPROFIT', mode === 'faith' ? 'christian' : undefined);
  const snap: any = { ledger: data.ledger, people: data.people, households: data.households, idx: indexPeople(data.people, data.households), careFlags: [], contributions: [], batches: [], pledges: [], donations: [], meta: [], transfers: [], payouts: [], recurring: [], statementLogs: [], stripePayouts: [], payoutLines: [], usersById: {}, loadedAt: 0, errors: [], onlineMerged: 0, onlineDuplicates: 0 };
  return (
    <div className="min-h-screen text-white p-4 md:p-8 max-w-[1280px] mx-auto">
      {view === 'parish' ? <ParishView /> : view === 'retention' ? (
        <>
          <div className="flex gap-2 mb-5">{(['faith', 'nonprofit'] as const).map(m => <button key={m} onClick={() => setMode(m)} className={`px-4 py-2 rounded-full text-[11px] font-black uppercase tracking-widest ${mode === m ? 'bg-white text-black' : 'bg-white/10'}`}>{m === 'faith' ? 'Church (Giver Care)' : 'Nonprofit (Donor Retention)'}</button>)}</div>
          <RetentionTab key={mode} org={org} snap={snap} reload={async () => {}} canManage setOrg={() => {}} uid="lab" />
        </>
      ) : (
        <div className="space-y-8">
          <PrayerTimesStrip org={baseOrg('RELIGIOUS', 'muslim')} />
          <button onClick={() => setZakat(true)} className="px-4 py-2 rounded-full bg-emerald-400 text-black text-[11px] font-black uppercase">Open zakat calculator</button>
          {zakat && <ZakatCalculator org={baseOrg('RELIGIOUS', 'muslim')} onClose={() => setZakat(false)} onGive={() => setZakat(false)} />}
          <FaithTemplateGallery value={pick} onPick={setPick} include="all" />
        </div>
      )}
    </div>
  );
};

const ParishView: React.FC = () => {
  const [trad, setTrad] = useState<'catholic' | 'orthodox'>('orthodox');
  const [org, setOrg] = useState<Organization>(() => ({ ...baseOrg('CHURCH', 'orthodox'), name: 'St. Nicholas Orthodox Church', faithSettings: { tradition: 'orthodox', orthodoxCalendar: 'new' } } as Organization));
  const switchTo = (k: 'catholic' | 'orthodox') => { setTrad(k); setOrg(o => ({ ...o, name: k === 'catholic' ? 'St. Hedwig Parish' : 'St. Nicholas Orthodox Church', faithSettings: { tradition: k } } as Organization)); };
  // Saving goes to Firestore in the app; here it only updates local state.
  const onOrgChange = (o: Organization) => setOrg(o);
  const local = { ...org, id: 'lab-local' } as Organization;
  const set = (patch: any) => setOrg(o => ({ ...o, faithSettings: { ...(o.faithSettings || {}), ...patch } } as Organization));
  return (
    <div className="space-y-6">
      <div className="flex gap-2">{(['orthodox', 'catholic'] as const).map(k => <button key={k} onClick={() => switchTo(k)} className={`px-4 py-2 rounded-full text-[11px] font-black uppercase tracking-widest ${trad === k ? 'bg-white text-black' : 'bg-white/10'}`}>{k}</button>)}
        {trad === 'orthodox' && <button onClick={() => set({ orthodoxCalendar: org.faithSettings?.orthodoxCalendar === 'old' ? 'new' : 'old' })} className="px-4 py-2 rounded-full text-[11px] font-black uppercase tracking-widest bg-white/10">Calendar: {org.faithSettings?.orthodoxCalendar || 'new'}</button>}
      </div>
      <div className="ev-panel p-5 rounded-[2rem] bg-white/[0.03] border border-white/10"><p className="text-xl font-black">{org.name}</p><LiturgyToday org={local} /></div>
      <LiturgyPanel org={local} onOrgChange={onOrgChange} canEdit={false} />
      <MemorialsPanel org={local} onOrgChange={onOrgChange} canEdit={false} />
      <IntentionsPanel org={local} />
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<Lab />);
