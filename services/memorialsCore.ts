// memorialsCore — memorial dates after a death, for Orthodox (mnemosyna) and Catholic (anniversary Mass) parishes.
//
// Orthodox: 3rd, 9th and 40th day, 6 months, 1 year, then yearly. Days are counted with the day of repose as
// day 1 (so the 40th day is 39 days later), the common parish practice. Memorials are not served from Lazarus
// Saturday through Thomas Sunday; dates landing there are flagged for the priest to choose (often Radonitsa).
// Catholic: Month's Mind (30th day), first anniversary, then yearly.
// A parish setting can move memorials from the 40th day on to the nearest Saturday or Sunday.
// Pure functions; same shape as the yahrzeit engine in services/hebrewCalendar.

import { addDays, daysBetween, isoOf, orthodoxPascha, weekday, type ISO } from './liturgicalCalendar';

export type MemorialTradition = 'orthodox' | 'catholic';
export type MemorialDay = 'exact' | 'saturday' | 'sunday';
export interface Memorial { key: string; label: string; iso: ISO; exact: ISO; note?: string }

const ymd = (iso: ISO) => iso.split('-').map(Number) as [number, number, number];

/** Same month and day `n` years later (Feb 29 → Feb 28 in common years). */
export function addYears(iso: ISO, n: number): ISO {
  const [y, m, d] = ymd(iso);
  const yy = y + n;
  const leap = (yy % 4 === 0 && yy % 100 !== 0) || yy % 400 === 0;
  return isoOf(yy, m, m === 2 && d === 29 && !leap ? 28 : d);
}
export function addMonths(iso: ISO, n: number): ISO {
  const [y, m, d] = ymd(iso);
  const total = (m - 1) + n, yy = y + Math.floor(total / 12), mm = (total % 12) + 1;
  const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  return isoOf(yy, mm, Math.min(d, last));
}

/** Nearest Saturday or Sunday (ties go forward). */
export function nearestWeekday(iso: ISO, target: 0 | 6): ISO {
  const wd = weekday(iso);
  const fwd = (target - wd + 7) % 7, back = (wd - target + 7) % 7;
  return fwd <= back ? addDays(iso, fwd) : addDays(iso, -back);
}

function holyAndBrightWeek(iso: ISO): boolean {
  const P = orthodoxPascha(ymd(iso)[0]);
  const off = daysBetween(P, iso);
  return off >= -8 && off <= 7;
}

/** Memorials for a date of repose, up to `years` yearly memorials. */
export function memorialsFor(reposeIso: ISO, tradition: MemorialTradition, opts: { day?: MemorialDay; years?: number } = {}): Memorial[] {
  const years = opts.years ?? 3;
  const raw: { key: string; label: string; exact: ISO; movable: boolean }[] = tradition === 'orthodox'
    ? [
      { key: 'd3', label: 'Third day', exact: addDays(reposeIso, 2), movable: false },
      { key: 'd9', label: 'Ninth day', exact: addDays(reposeIso, 8), movable: false },
      { key: 'd40', label: 'Fortieth day', exact: addDays(reposeIso, 39), movable: true },
      { key: 'm6', label: 'Six months', exact: addMonths(reposeIso, 6), movable: true },
      ...Array.from({ length: years }, (_, i) => ({ key: `y${i + 1}`, label: i === 0 ? 'One year' : `${i + 1} years`, exact: addYears(reposeIso, i + 1), movable: true })),
    ]
    : [
      { key: 'd30', label: 'Month\'s Mind (30th day)', exact: addDays(reposeIso, 29), movable: true },
      ...Array.from({ length: years }, (_, i) => ({ key: `y${i + 1}`, label: i === 0 ? 'First anniversary' : `${i + 1}th anniversary`.replace('2th', '2nd').replace('3th', '3rd'), exact: addYears(reposeIso, i + 1), movable: true })),
    ];
  return raw.map(r => {
    let iso = r.exact;
    if (r.movable && opts.day === 'saturday') iso = nearestWeekday(iso, 6);
    if (r.movable && opts.day === 'sunday') iso = nearestWeekday(iso, 0);
    const m: Memorial = { key: r.key, label: r.label, iso, exact: r.exact };
    if (tradition === 'orthodox' && holyAndBrightWeek(iso)) m.note = 'Falls in Holy Week or Bright Week, when memorials are not served. The priest will set the day (often Radonitsa or after Thomas Sunday).';
    return m;
  });
}

/** Memorials falling in [fromIso, toIso] across many people, for the bulletin and the priest's list. */
export function memorialsInRange(people: { id: string; name: string; reposeIso: ISO }[], tradition: MemorialTradition, fromIso: ISO, toIso: ISO, opts: { day?: MemorialDay } = {}): (Memorial & { personId: string; name: string })[] {
  const out: (Memorial & { personId: string; name: string })[] = [];
  for (const p of people) {
    const yrs = Math.max(1, ymd(toIso)[0] - ymd(p.reposeIso)[0] + 1);
    for (const m of memorialsFor(p.reposeIso, tradition, { day: opts.day, years: yrs })) if (m.iso >= fromIso && m.iso <= toIso) out.push({ ...m, personId: p.id, name: p.name });
  }
  return out.sort((a, b) => a.iso.localeCompare(b.iso) || a.name.localeCompare(b.name));
}
