// PrayerTimesBoard — today's adhan + iqamah times for a masjid. Three sizes:
//  - <PrayerTimesStrip>  : the org page strip (next prayer highlighted, Hijri date);
//  - <PrayerTimesScreen> : full-screen display for the masjid TV (clock, countdown, Jumu'ah, Ramadan iftar);
//  - usePrayerDay()      : the shared hook (recomputes each minute, in the masjid's own time zone).
import React, { useEffect, useMemo, useState } from 'react';
import { Maximize2, Moon, X } from 'lucide-react';
import type { Organization } from '../../../types';
import {
  computePrayerTimes, fmtMinutes, formatHijri, hijriFromGregorian, iqamahMinutes, isRamadan, nextPrayer, tzOffsetHours, zonedNow,
  PRAYER_LABEL, type PrayerKey, type PrayerTimes,
} from '../../../services/prayerTimes';
import { traditionOf } from '../../../services/faithTraditions';

export interface PrayerDay { ready: boolean; times?: PrayerTimes; iqamah: Partial<Record<PrayerKey, number | null>>; nowMin: number; next?: ReturnType<typeof nextPrayer>; hijri?: string; ramadan: boolean; weekday: number; tz: string }

export function usePrayerDay(org: Pick<Organization, 'faithSettings'>): PrayerDay {
  const p = org.faithSettings?.prayer;
  const tz = p?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [tick, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick(x => x + 1), 30000); return () => clearInterval(t); }, []);
  return useMemo(() => {
    const now = new Date();
    const z = zonedNow(tz, now);
    if (p?.lat === undefined || p?.lng === undefined) return { ready: false, iqamah: {}, nowMin: z.minutes, ramadan: false, weekday: z.weekday, tz };
    const day = { year: z.year, month: z.month, day: z.day };
    const times = computePrayerTimes(day, { lat: p.lat, lng: p.lng, tzOffset: tzOffsetHours(tz, now), method: p.method, asr: p.asr });
    const iq: PrayerDay['iqamah'] = {};
    for (const k of ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const) iq[k] = iqamahMinutes(times[k], p.iqamah?.[k]);
    const h = hijriFromGregorian(day, p.hijriAdjust || 0);
    return { ready: true, times, iqamah: iq, nowMin: z.minutes, next: nextPrayer(times, z.minutes), hijri: formatHijri(h), ramadan: isRamadan(h), weekday: z.weekday, tz };
  }, [p?.lat, p?.lng, p?.method, p?.asr, p?.hijriAdjust, JSON.stringify(p?.iqamah), tz, tick]); // eslint-disable-line react-hooks/exhaustive-deps
}

const KEYS: PrayerKey[] = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];

export const PrayerTimesStrip: React.FC<{ org: Organization; onOpenScreen?: () => void }> = ({ org, onOpenScreen }) => {
  const d = usePrayerDay(org);
  const design = traditionOf(org)?.design;
  if (!d.ready || !d.times) return null;
  const isFriday = d.weekday === 5;
  return (
    <section className="rounded-3xl border border-white/10 p-4 md:p-5" style={{ background: design ? `linear-gradient(135deg, ${design.surface}, ${design.bg})` : undefined }} aria-label="Prayer times today">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div><p className="text-[10px] font-black uppercase tracking-widest text-white/50">Prayer times today</p><p className="text-[11px] text-white/60">{d.hijri}{d.ramadan && ' · Ramadan Mubarak'}</p></div>
        {onOpenScreen && <button onClick={onOpenScreen} className="p-2 rounded-full bg-white/5 border border-white/10 text-white/60 hover:text-white" title="Full screen"><Maximize2 size={14} /></button>}
      </div>
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
        {KEYS.map(k => {
          const isNext = d.next?.key === k && !d.next.tomorrow;
          const label = k === 'dhuhr' && isFriday ? 'Jumu\'ah' : PRAYER_LABEL[k];
          return (
            <div key={k} className={`rounded-2xl px-2 py-2.5 text-center border ${isNext ? 'border-white/60 bg-white/10' : 'border-white/[0.06] bg-black/20'}`}>
              <p className={`text-[9px] font-black uppercase tracking-widest ${isNext ? 'text-white' : 'text-white/45'}`}>{label}</p>
              <p className="text-sm font-black text-white tabular-nums mt-0.5">{fmtMinutes(d.times![k])}</p>
              {k !== 'sunrise' && d.iqamah[k] != null && <p className="text-[10px] tabular-nums" style={{ color: design?.accent2 }}>Iqamah {fmtMinutes(d.iqamah[k]!)}</p>}
            </div>
          );
        })}
      </div>
      {isFriday && (org.faithSettings?.prayer?.jumuah || []).length > 0 && <p className="text-[11px] text-white/60 mt-3">Jumu'ah khutbah: {(org.faithSettings!.prayer!.jumuah || []).join(' · ')}</p>}
    </section>
  );
};

export const PrayerTimesScreen: React.FC<{ org: Organization; onClose: () => void }> = ({ org, onClose }) => {
  const d = usePrayerDay(org);
  const design = traditionOf(org)?.design || { bg: '#03140f', surface: '#0a2219', accent: '#18b37e', accent2: '#e6c36a' } as any;
  const [clock, setClock] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setClock(new Date()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { document.documentElement.requestFullscreen?.().catch(() => {}); return () => { if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); }; }, []);
  const time = clock.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: d.tz });
  const until = d.next ? ((d.next.tomorrow ? d.next.at + 1440 : d.next.at) - d.nowMin) : null;
  return (
    <div className="fixed inset-0 z-[400] flex flex-col p-[4vh] text-white" style={{ background: `radial-gradient(120% 90% at 50% 0%, ${design.surface}, ${design.bg})` }}>
      <button onClick={onClose} className="absolute top-4 right-4 p-2 rounded-full bg-white/5 text-white/40 hover:text-white" aria-label="Close"><X size={18} /></button>
      <div className="flex items-end justify-between gap-6">
        <div>
          <p className="font-black leading-none" style={{ fontSize: '4.2vw', fontFamily: 'Outfit, sans-serif' }}>{org.name}</p>
          <p className="opacity-70 mt-2" style={{ fontSize: '1.6vw' }}>{d.hijri}{d.ramadan && <span style={{ color: design.accent2 }}> · <Moon className="inline -mt-1" size={20} /> Ramadan</span>}</p>
        </div>
        <div className="text-right">
          <p className="font-black tabular-nums leading-none" style={{ fontSize: '5vw' }}>{time}</p>
          {d.next && until !== null && <p className="mt-2" style={{ fontSize: '1.6vw', color: design.accent2 }}>{PRAYER_LABEL[d.next.key]} in {Math.floor(until / 60) ? `${Math.floor(until / 60)} h ` : ''}{until % 60} min</p>}
        </div>
      </div>
      {!d.ready ? <p className="m-auto opacity-60" style={{ fontSize: '2vw' }}>Set the masjid's location in Faith Tools › Prayer times.</p> : (
        <div className="flex-1 grid grid-cols-6 gap-[1.2vw] mt-[5vh]">
          {KEYS.map(k => {
            const isNext = d.next?.key === k && !d.next.tomorrow;
            return (
              <div key={k} className="rounded-[2vw] flex flex-col items-center justify-center border" style={{ background: isNext ? design.accent : 'rgba(255,255,255,0.04)', color: isNext ? '#000' : '#fff', borderColor: isNext ? design.accent : 'rgba(255,255,255,0.08)' }}>
                <p className="font-black uppercase tracking-widest" style={{ fontSize: '1.5vw' }}>{k === 'dhuhr' && d.weekday === 5 ? 'Jumu\'ah' : PRAYER_LABEL[k]}</p>
                <p className="font-black tabular-nums mt-[1vh]" style={{ fontSize: '3.6vw', fontFamily: 'Outfit, sans-serif' }}>{fmtMinutes(d.times![k]).replace(/ (AM|PM)/, '')}</p>
                {k !== 'sunrise' && d.iqamah[k] != null && <p className="mt-[1vh] font-bold" style={{ fontSize: '1.5vw', opacity: 0.85 }}>Iqamah {fmtMinutes(d.iqamah[k]!).replace(/ (AM|PM)/, '')}</p>}
              </div>
            );
          })}
        </div>
      )}
      {d.ramadan && d.times && <p className="text-center mt-[3vh] font-black" style={{ fontSize: '2vw' }}>Suhoor ends {fmtMinutes(d.times.fajr)} · Iftar {fmtMinutes(d.times.maghrib)}</p>}
    </div>
  );
};
