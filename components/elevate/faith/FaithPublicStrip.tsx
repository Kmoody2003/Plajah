// FaithPublicStrip — the tradition-specific band at the top of an org's public page:
//  - masjid: today's prayer + iqamah times (full-screen TV view on tap);
//  - synagogue: Hebrew date, this week's candle lighting / havdalah, next holiday, and the memorial board.
import React, { useEffect, useMemo, useState } from 'react';
import { Flame } from 'lucide-react';
import type { Organization } from '../../../types';
import { traditionOf } from '../../../services/faithTraditions';
import { formatHebrewDate, hebrewFromIso, nextYahrzeit, upcomingJewishHolidays } from '../../../services/hebrewCalendar';
import { fmtMinutes, solarEventMinutes, tzOffsetHours, zonedNow } from '../../../services/prayerTimes';
import { listPublicYahrzeits, type YahrzeitRecord } from '../../../services/faithService';
import { PrayerTimesStrip, PrayerTimesScreen } from './PrayerTimesBoard';
import { FaithPattern } from './FaithTemplateGallery';

const isoOf = (d: Date) => d.toISOString().slice(0, 10);

const ShabbatTimes: React.FC<{ org: Organization }> = ({ org }) => {
  const p = org.faithSettings?.prayer;
  return useMemo(() => {
    if (p?.lat === undefined || p?.lng === undefined) return null;
    const tz = p.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    const z = zonedNow(tz);
    const base = new Date(Date.UTC(z.year, z.month - 1, z.day));
    const toFri = (5 - z.weekday + 7) % 7;
    const fri = new Date(base.getTime() + toFri * 86400000), sat = new Date(fri.getTime() + 86400000);
    const d = (x: Date) => ({ year: x.getUTCFullYear(), month: x.getUTCMonth() + 1, day: x.getUTCDate() });
    const off = tzOffsetHours(tz, new Date(fri.getTime() + 12 * 3600000));
    const candles = solarEventMinutes(d(fri), { lat: p.lat!, lng: p.lng!, tzOffset: off }, 0.833) - 18;
    const havdalah = solarEventMinutes(d(sat), { lat: p.lat!, lng: p.lng!, tzOffset: off }, 8.5);
    return <p className="text-[12px] text-white/70">Candle lighting Fri {fmtMinutes(candles)} · Havdalah Sat {fmtMinutes(havdalah)}</p>;
  }, [p?.lat, p?.lng, p?.timeZone]);
};

const FaithPublicStrip: React.FC<{ org: Organization }> = ({ org }) => {
  const t = traditionOf(org);
  const [screen, setScreen] = useState(false);
  const [board, setBoard] = useState<{ r: YahrzeitRecord; iso: string }[]>([]);
  const today = isoOf(new Date());
  useEffect(() => {
    if (t?.key !== 'jewish') return;
    const week = isoOf(new Date(Date.now() + 7 * 86400000));
    listPublicYahrzeits(org.id).then(rs => setBoard(rs.map(r => ({ r, iso: nextYahrzeit(r.deathDate, today, { afterSunset: r.afterSunset, adarCustom: r.adarCustom }).iso })).filter(x => x.iso <= week).sort((a, b) => a.iso.localeCompare(b.iso)))).catch(() => {});
  }, [org.id, t?.key, today]);
  if (!t) return null;
  if (t.key === 'muslim') return <>{<PrayerTimesStrip org={org} onOpenScreen={() => setScreen(true)} />}{screen && <PrayerTimesScreen org={org} onClose={() => setScreen(false)} />}</>;
  if (t.key !== 'jewish') return null;
  const next = upcomingJewishHolidays(today, 1)[0];
  return (
    <section className="relative overflow-hidden rounded-3xl border border-white/10 p-5" style={{ background: `linear-gradient(135deg, ${t.design.surface}, ${t.design.bg})` }} aria-label="This week">
      <FaithPattern d={t.design} id="fps-jewish" opacity={0.12} />
      <div className="relative grid md:grid-cols-2 gap-4">
        <div>
          <p className="text-[10px] font-black uppercase tracking-widest text-white/50">Today</p>
          <p className="text-lg font-black text-white" style={{ fontFamily: 'Outfit, sans-serif' }}>{formatHebrewDate(hebrewFromIso(today))}</p>
          <ShabbatTimes org={org} />
          {next && <p className="text-[12px] text-white/55 mt-1">Next: {next.name}, {new Date(next.iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} (begins the evening before)</p>}
        </div>
        {board.length > 0 && (
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-white/50 flex items-center gap-1.5"><Flame size={11} style={{ color: t.design.accent2 }} /> We remember this week</p>
            <ul className="mt-1.5 space-y-0.5">{board.slice(0, 8).map(({ r, iso }) => <li key={r.id} className="text-[13px] text-white/85">{r.deceasedName}{r.hebrewName ? <span className="text-white/45"> · {r.hebrewName}</span> : null}<span className="text-white/40 text-[11px]"> · {new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' })}</span></li>)}</ul>
          </div>
        )}
      </div>
    </section>
  );
};

export default FaithPublicStrip;
