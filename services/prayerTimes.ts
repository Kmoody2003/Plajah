// prayerTimes — Islamic prayer times, iqamah, Hijri dates and sundown/nightfall for Shabbat mode.
// Solar position from the standard low-precision formulas (US Naval Observatory almanac approximation, the same
// math PrayTimes.org uses); accurate to about a minute at mid latitudes. Pure: times come back as minutes after
// local midnight for a given UTC offset, so it runs the same in the browser, on the server and in tests.

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const fix = (a: number, b: number) => { const x = a - b * Math.floor(a / b); return x < 0 ? x + b : x; };
const sin = (d: number) => Math.sin(rad(d)), cos = (d: number) => Math.cos(rad(d)), tan = (d: number) => Math.tan(rad(d));
const arcsin = (x: number) => deg(Math.asin(x)), arccos = (x: number) => deg(Math.acos(x)), arctan2 = (y: number, x: number) => deg(Math.atan2(y, x));
const arccot = (x: number) => deg(Math.atan(1 / x));

export type PrayerKey = 'fajr' | 'sunrise' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';
export const PRAYER_ORDER: PrayerKey[] = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
export const PRAYER_LABEL: Record<PrayerKey, string> = { fajr: 'Fajr', sunrise: 'Sunrise', dhuhr: 'Dhuhr', asr: 'Asr', maghrib: 'Maghrib', isha: 'Isha' };

export interface CalcMethod { key: string; label: string; fajr: number; isha: number | { minutes: number }; maghrib?: number | { minutes: number } }
export const CALC_METHODS: CalcMethod[] = [
  { key: 'ISNA', label: 'Islamic Society of North America (15°/15°)', fajr: 15, isha: 15 },
  { key: 'MWL', label: 'Muslim World League (18°/17°)', fajr: 18, isha: 17 },
  { key: 'Egypt', label: 'Egyptian General Authority (19.5°/17.5°)', fajr: 19.5, isha: 17.5 },
  { key: 'Makkah', label: 'Umm al-Qura, Makkah (18.5°, Isha 90 min)', fajr: 18.5, isha: { minutes: 90 } },
  { key: 'Karachi', label: 'University of Islamic Sciences, Karachi (18°/18°)', fajr: 18, isha: 18 },
  { key: 'Tehran', label: 'Institute of Geophysics, Tehran (17.7°/14°)', fajr: 17.7, isha: 14, maghrib: 4.5 },
  { key: 'Jafari', label: 'Shia Ithna Ashari, Qum (16°/14°)', fajr: 16, isha: 14, maghrib: 4 },
  { key: 'Moonsighting', label: 'Moonsighting Committee (18°/18°)', fajr: 18, isha: 18 },
];
export const methodByKey = (k?: string): CalcMethod => CALC_METHODS.find(m => m.key === k) || CALC_METHODS[0];

export interface PrayerOptions {
  lat: number; lng: number;
  /** Hours from UTC on that date (e.g. -5 for EST, -4 for EDT). Use tzOffsetHours() for an IANA zone. */
  tzOffset: number;
  method?: string;
  asr?: 'standard' | 'hanafi';
  /** Above ~48° latitude Fajr/Isha may not exist; the angle-based rule caps them to a share of the night. */
  highLatitude?: 'angleBased' | 'none';
}

/** Julian day at 0h UT for a calendar date. */
function julian(year: number, month: number, day: number): number {
  if (month <= 2) { year -= 1; month += 12; }
  const A = Math.floor(year / 100), B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (year + 4716)) + Math.floor(30.6001 * (month + 1)) + day + B - 1524.5;
}
function sunPosition(jd: number): { decl: number; eqt: number } {
  const D = jd - 2451545.0;
  const g = fix(357.529 + 0.98560028 * D, 360);
  const q = fix(280.459 + 0.98564736 * D, 360);
  const L = fix(q + 1.915 * sin(g) + 0.020 * sin(2 * g), 360);
  const e = 23.439 - 0.00000036 * D;
  const RA = arctan2(cos(e) * sin(L), cos(L)) / 15;
  return { decl: arcsin(sin(e) * sin(L)), eqt: q / 15 - fix(RA, 24) };
}

class Calc {
  private jdate: number;
  constructor(private o: PrayerOptions, date: { year: number; month: number; day: number }) {
    this.jdate = julian(date.year, date.month, date.day) - o.lng / (15 * 24);
  }
  midDay(t: number) { return fix(12 - sunPosition(this.jdate + t).eqt, 24); }
  /** Hour (local solar, before tz shift) when the sun is `angle` degrees below the horizon. NaN when it never gets there. */
  sunAngleTime(angle: number, t: number, ccw = false) {
    const decl = sunPosition(this.jdate + t).decl;
    const noon = this.midDay(t);
    const x = (-sin(angle) - sin(decl) * sin(this.o.lat)) / (cos(decl) * cos(this.o.lat));
    if (x < -1 || x > 1) return NaN;
    const T = arccos(x) / 15;
    return noon + (ccw ? -T : T);
  }
  asrTime(factor: number, t: number) {
    const decl = sunPosition(this.jdate + t).decl;
    return this.sunAngleTime(-arccot(factor + tan(Math.abs(this.o.lat - decl))), t);
  }
}

export type PrayerTimes = Record<PrayerKey, number>; // minutes after local midnight (NaN = doesn't occur)

export function computePrayerTimes(date: { year: number; month: number; day: number }, o: PrayerOptions): PrayerTimes {
  const m = methodByKey(o.method);
  const c = new Calc(o, date);
  // Two passes: first with a rough guess of each time, then refined with the time found.
  let t: Record<PrayerKey, number> = { fajr: 5, sunrise: 6, dhuhr: 12, asr: 13, maghrib: 18, isha: 18 };
  for (let pass = 0; pass < 2; pass++) {
    const p = (k: PrayerKey) => t[k] / 24;
    t = {
      fajr: c.sunAngleTime(m.fajr, p('fajr'), true),
      sunrise: c.sunAngleTime(0.833, p('sunrise'), true),
      dhuhr: c.midDay(p('dhuhr')),
      asr: c.asrTime(o.asr === 'hanafi' ? 2 : 1, p('asr')),
      maghrib: typeof m.maghrib === 'number' ? c.sunAngleTime(m.maghrib, p('maghrib')) : c.sunAngleTime(0.833, p('maghrib')),
      isha: typeof m.isha === 'number' ? c.sunAngleTime(m.isha, p('isha')) : NaN,
    };
    if (typeof m.isha !== 'number') t.isha = t.maghrib + m.isha.minutes / 60;
    if (m.maghrib && typeof m.maghrib !== 'number') t.maghrib = c.sunAngleTime(0.833, p('maghrib')) + m.maghrib.minutes / 60;
  }
  // High latitudes: cap Fajr/Isha to angle/60 of the night (the common "angle-based" rule).
  if ((o.highLatitude ?? 'angleBased') === 'angleBased') {
    const sunset = c.sunAngleTime(0.833, t.maghrib / 24);
    const night = 24 - (sunset - t.sunrise);
    const fajrMax = (m.fajr / 60) * night;
    if (!Number.isFinite(t.fajr) || t.sunrise - t.fajr > fajrMax) t.fajr = t.sunrise - fajrMax;
    if (typeof m.isha === 'number') {
      const ishaMax = (m.isha / 60) * night;
      if (!Number.isFinite(t.isha) || t.isha - sunset > ishaMax) t.isha = sunset + ishaMax;
    }
  }
  const shift = o.tzOffset - o.lng / 15;
  const out = {} as PrayerTimes;
  for (const k of PRAYER_ORDER) out[k] = Number.isFinite(t[k]) ? Math.round(fix(t[k] + shift, 24) * 60) : NaN;
  out.dhuhr += 1; // a minute past the zenith, the usual safety margin
  return out;
}

/** Minutes after midnight when the sun is `angle`° below the horizon (0.833 = sunset), evening if !morning. */
export function solarEventMinutes(date: { year: number; month: number; day: number }, o: Pick<PrayerOptions, 'lat' | 'lng' | 'tzOffset'>, angle: number, morning = false): number {
  const c = new Calc(o as PrayerOptions, date);
  let h = morning ? 6 : 18;
  for (let i = 0; i < 2; i++) h = c.sunAngleTime(angle, h / 24, morning);
  return Number.isFinite(h) ? Math.round(fix(h + o.tzOffset - o.lng / 15, 24) * 60) : NaN;
}

export const fmtMinutes = (min: number, h12 = true): string => {
  if (!Number.isFinite(min)) return '—';
  const h = Math.floor(min / 60) % 24, m = Math.round(min % 60);
  if (!h12) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
export const parseHHMM = (s?: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec((s || '').trim());
  if (!m) return null;
  const h = +m[1], mm = +m[2];
  return h < 24 && mm < 60 ? h * 60 + mm : null;
};

/** Iqamah rule: "+15" (minutes after the adhan) or a fixed "HH:MM". */
export function iqamahMinutes(adhan: number, rule?: string): number | null {
  if (!rule || !Number.isFinite(adhan)) return null;
  const off = /^\+(\d{1,3})$/.exec(rule.trim());
  if (off) return adhan + Number(off[1]);
  return parseHHMM(rule);
}

/** The next prayer (excluding sunrise) at or after `nowMin`; wraps to tomorrow's Fajr. */
export function nextPrayer(times: PrayerTimes, nowMin: number): { key: PrayerKey; at: number; tomorrow: boolean } {
  for (const k of ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as PrayerKey[]) if (times[k] >= nowMin) return { key: k, at: times[k], tomorrow: false };
  return { key: 'fajr', at: times.fajr, tomorrow: true };
}

/** UTC offset (hours) of an IANA time zone on a given date (handles daylight saving). Browser + Node 18+. */
export function tzOffsetHours(timeZone: string, date: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(date);
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000) / 60;
}

/** Today's date + minute in a time zone. */
export function zonedNow(timeZone: string, now: Date = new Date()): { year: number; month: number; day: number; weekday: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' }).formatToParts(now);
  const get = (t: string) => parts.find(p => p.type === t)?.value || '';
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { year: +get('year'), month: +get('month'), day: +get('day'), weekday: wd, minutes: +get('hour') * 60 + +get('minute') };
}

// ── Shabbat mode: Friday sundown → Saturday nightfall (sun 8.5° below the horizon, ~3 stars) ──
export function isShabbatOrNow(o: { lat: number; lng: number; timeZone: string }, now: Date = new Date()): boolean {
  const z = zonedNow(o.timeZone, now);
  if (z.weekday !== 5 && z.weekday !== 6) return false;
  const tz = tzOffsetHours(o.timeZone, now);
  const day = { year: z.year, month: z.month, day: z.day };
  if (z.weekday === 5) { const sunset = solarEventMinutes(day, { lat: o.lat, lng: o.lng, tzOffset: tz }, 0.833); return Number.isFinite(sunset) && z.minutes >= sunset - 18; } // candle lighting
  const nightfall = solarEventMinutes(day, { lat: o.lat, lng: o.lng, tzOffset: tz }, 8.5);
  return !Number.isFinite(nightfall) || z.minutes < nightfall;
}

// ── Hijri (tabular Islamic calendar, with a ±2 day adjustment for local moon sighting) ──
const ISLAMIC_EPOCH = 227015; // R.D. of 1 Muharram 1 AH (Julian 16 July 622)
const UNIX_EPOCH_RD = 719163;
export const HIJRI_MONTHS = ['Muharram', 'Safar', 'Rabi al-Awwal', 'Rabi al-Thani', 'Jumada al-Ula', 'Jumada al-Akhirah', 'Rajab', 'Shaban', 'Ramadan', 'Shawwal', 'Dhu al-Qadah', 'Dhu al-Hijjah'];
export interface HijriDate { year: number; month: number; day: number }
export const fixedFromHijri = ({ year, month, day }: HijriDate): number =>
  ISLAMIC_EPOCH - 1 + (year - 1) * 354 + Math.floor((3 + 11 * year) / 30) + 29 * (month - 1) + Math.floor(month / 2) + day;
export function hijriFromFixed(rd: number): HijriDate {
  const year = Math.floor((30 * (rd - ISLAMIC_EPOCH) + 10646) / 10631);
  const prior = rd - fixedFromHijri({ year, month: 1, day: 1 });
  const month = Math.floor((11 * prior + 330) / 325);
  return { year, month, day: rd - fixedFromHijri({ year, month, day: 1 }) + 1 };
}
const rdOf = (d: { year: number; month: number; day: number }) => Math.floor(Date.UTC(d.year, d.month - 1, d.day) / 86400000) + UNIX_EPOCH_RD;
export const hijriFromGregorian = (d: { year: number; month: number; day: number }, adjust = 0): HijriDate => hijriFromFixed(rdOf(d) + Math.max(-2, Math.min(2, adjust)));
export const formatHijri = (h: HijriDate): string => `${h.day} ${HIJRI_MONTHS[h.month - 1]} ${h.year} AH`;
export const isRamadan = (h: HijriDate) => h.month === 9;
