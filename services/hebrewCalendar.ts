// hebrewCalendar — Gregorian ⇄ Hebrew dates and yahrzeit anniversaries, computed (no tables, no network).
// Arithmetic from Reingold & Dershowitz, "Calendrical Calculations": fixed day numbers (R.D.), molad-based
// new year with the four postponement rules. Months use the book's numbering: Nisan = 1 … Adar = 12,
// Adar II = 13; the year starts at Tishri = 7.

export const NISAN = 1, IYYAR = 2, SIVAN = 3, TAMMUZ = 4, AV = 5, ELUL = 6, TISHRI = 7, MARHESHVAN = 8, KISLEV = 9, TEVET = 10, SHEVAT = 11, ADAR = 12, ADARII = 13;

const HEBREW_EPOCH = -1373427; // R.D. of Tishri 1, A.M. 1
const UNIX_EPOCH_RD = 719163;  // R.D. of 1970-01-01

export interface HebrewDate { year: number; month: number; day: number }
export interface GregorianDate { year: number; month: number; day: number } // month 1-12

export const isHebrewLeapYear = (y: number): boolean => ((7 * y + 1) % 19 + 19) % 19 < 7;
export const lastMonthOfHebrewYear = (y: number): number => (isHebrewLeapYear(y) ? ADARII : ADAR);

function elapsedDays(y: number): number {
  const monthsElapsed = Math.floor((235 * y - 234) / 19);
  const partsElapsed = 12084 + 13753 * monthsElapsed;
  const days = 29 * monthsElapsed + Math.floor(partsElapsed / 25920);
  return ((3 * (days + 1)) % 7 + 7) % 7 < 3 ? days + 1 : days;
}
function yearLengthCorrection(y: number): number {
  const ny0 = elapsedDays(y - 1), ny1 = elapsedDays(y), ny2 = elapsedDays(y + 1);
  if (ny2 - ny1 === 356) return 2;
  if (ny1 - ny0 === 382) return 1;
  return 0;
}
const newYearCache = new Map<number, number>();
export function hebrewNewYear(y: number): number {
  let v = newYearCache.get(y);
  if (v === undefined) { v = HEBREW_EPOCH + elapsedDays(y) + yearLengthCorrection(y); newYearCache.set(y, v); }
  return v;
}
export const daysInHebrewYear = (y: number): number => hebrewNewYear(y + 1) - hebrewNewYear(y);
export const isLongMarheshvan = (y: number): boolean => [355, 385].includes(daysInHebrewYear(y));
export const isShortKislev = (y: number): boolean => [353, 383].includes(daysInHebrewYear(y));

export function lastDayOfHebrewMonth(y: number, m: number): number {
  if ([IYYAR, TAMMUZ, ELUL, TEVET, ADARII].includes(m)) return 29;
  if (m === ADAR && !isHebrewLeapYear(y)) return 29;
  if (m === MARHESHVAN && !isLongMarheshvan(y)) return 29;
  if (m === KISLEV && isShortKislev(y)) return 29;
  return 30;
}

export function fixedFromHebrew({ year: y, month: m, day: d }: HebrewDate): number {
  let days = hebrewNewYear(y) + d - 1;
  if (m < TISHRI) {
    for (let mm = TISHRI; mm <= lastMonthOfHebrewYear(y); mm++) days += lastDayOfHebrewMonth(y, mm);
    for (let mm = NISAN; mm < m; mm++) days += lastDayOfHebrewMonth(y, mm);
  } else {
    for (let mm = TISHRI; mm < m; mm++) days += lastDayOfHebrewMonth(y, mm);
  }
  return days;
}

export function hebrewFromFixed(date: number): HebrewDate {
  const approx = Math.floor((date - HEBREW_EPOCH) / (35975351 / 98496)) + 1;
  let year = approx - 1;
  while (hebrewNewYear(year + 1) <= date) year++;
  let month = date < fixedFromHebrew({ year, month: NISAN, day: 1 }) ? TISHRI : NISAN;
  while (date > fixedFromHebrew({ year, month, day: lastDayOfHebrewMonth(year, month) })) month++;
  return { year, month, day: date - fixedFromHebrew({ year, month, day: 1 }) + 1 };
}

export const fixedFromGregorian = ({ year, month, day }: GregorianDate): number => Math.floor(Date.UTC(year, month - 1, day) / 86400000) + UNIX_EPOCH_RD;
export function gregorianFromFixed(rd: number): GregorianDate {
  const dt = new Date((rd - UNIX_EPOCH_RD) * 86400000);
  return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
}
export const isoFromFixed = (rd: number): string => { const g = gregorianFromFixed(rd); return `${g.year}-${String(g.month).padStart(2, '0')}-${String(g.day).padStart(2, '0')}`; };
export const fixedFromIso = (iso: string): number => { const [y, m, d] = iso.split('-').map(Number); return fixedFromGregorian({ year: y, month: m, day: d }); };

export const hebrewFromIso = (iso: string): HebrewDate => hebrewFromFixed(fixedFromIso(iso));
export const isoFromHebrew = (h: HebrewDate): string => isoFromFixed(fixedFromHebrew(h));

const MONTH_NAMES: Record<number, string> = { 1: 'Nisan', 2: 'Iyar', 3: 'Sivan', 4: 'Tammuz', 5: 'Av', 6: 'Elul', 7: 'Tishrei', 8: 'Cheshvan', 9: 'Kislev', 10: 'Tevet', 11: 'Shevat', 12: 'Adar', 13: 'Adar II' };
export function hebrewMonthName(y: number, m: number): string {
  if (m === ADAR && isHebrewLeapYear(y)) return 'Adar I';
  return MONTH_NAMES[m] || '';
}
export const formatHebrewDate = (h: HebrewDate): string => `${h.day} ${hebrewMonthName(h.year, h.month)} ${h.year}`;

/** Which Adar a family keeps when the death was in (plain) Adar and the anniversary year is a leap year. */
export type AdarCustom = 'adar1' | 'adar2';

/**
 * The yahrzeit (Gregorian day) in Hebrew year `hYear` for a death on `death` (Hebrew date).
 * Rules (Calendrical Calculations, plus a family custom for Adar in a leap year):
 *  - 30 Cheshvan with a short Cheshvan the year after the death → the day before 1 Kislev;
 *  - 30 Kislev with a short Kislev the year after the death → the day before 1 Tevet;
 *  - died in Adar II → the last Adar of the anniversary year;
 *  - 30 Adar (in a leap year's Adar I) when the anniversary year is not leap → 30 Shevat;
 *  - died in plain Adar (non-leap year) and the anniversary year is leap → Adar I by default, or Adar II.
 * The yahrzeit begins at sundown the evening before the returned day.
 */
export function yahrzeitFixed(death: HebrewDate, hYear: number, adarCustom: AdarCustom = 'adar1'): number {
  const { year: y0, month: m0, day: d0 } = death;
  if (m0 === MARHESHVAN && d0 === 30 && !isLongMarheshvan(y0 + 1)) return fixedFromHebrew({ year: hYear, month: KISLEV, day: 1 }) - 1;
  if (m0 === KISLEV && d0 === 30 && isShortKislev(y0 + 1)) return fixedFromHebrew({ year: hYear, month: TEVET, day: 1 }) - 1;
  if (m0 === ADARII) return fixedFromHebrew({ year: hYear, month: lastMonthOfHebrewYear(hYear), day: d0 });
  if (m0 === ADAR && d0 === 30 && !isHebrewLeapYear(hYear)) return fixedFromHebrew({ year: hYear, month: SHEVAT, day: 30 });
  if (m0 === ADAR && !isHebrewLeapYear(y0) && isHebrewLeapYear(hYear) && adarCustom === 'adar2') return fixedFromHebrew({ year: hYear, month: ADARII, day: d0 });
  // A day that doesn't exist this year (30 Cheshvan / 30 Kislev in a short month) rolls to the next day.
  const last = lastDayOfHebrewMonth(hYear, m0);
  if (d0 > last) return fixedFromHebrew({ year: hYear, month: m0, day: last }) + 1;
  return fixedFromHebrew({ year: hYear, month: m0, day: d0 });
}

export interface YahrzeitDate { iso: string; hebrew: HebrewDate; beginsEveningOf: string }

/** The next yahrzeit on or after `fromIso` for a death given as a Gregorian date. `afterSunset` = died after sundown. */
export function nextYahrzeit(deathIso: string, fromIso: string, opts: { afterSunset?: boolean; adarCustom?: AdarCustom } = {}): YahrzeitDate {
  const deathRd = fixedFromIso(deathIso) + (opts.afterSunset ? 1 : 0);
  const death = hebrewFromFixed(deathRd);
  const from = fixedFromIso(fromIso);
  const startYear = Math.max(death.year + 1, hebrewFromFixed(from).year);
  for (let y = startYear; y < startYear + 3; y++) {
    const rd = yahrzeitFixed(death, y, opts.adarCustom);
    if (rd >= from) return { iso: isoFromFixed(rd), hebrew: hebrewFromFixed(rd), beginsEveningOf: isoFromFixed(rd - 1) };
  }
  const rd = yahrzeitFixed(death, startYear + 3, opts.adarCustom);
  return { iso: isoFromFixed(rd), hebrew: hebrewFromFixed(rd), beginsEveningOf: isoFromFixed(rd - 1) };
}

/** Hebrew date of a death, accounting for sundown (a death after sunset belongs to the next Hebrew day). */
export const hebrewDeathDate = (deathIso: string, afterSunset = false): HebrewDate => hebrewFromFixed(fixedFromIso(deathIso) + (afterSunset ? 1 : 0));

// ── Major holidays (diaspora dates), for the calendar strip ─────────────────────
export interface JewishHoliday { key: string; name: string; iso: string; hebrew: HebrewDate; days: number }
export function jewishHolidays(hYear: number): JewishHoliday[] {
  const h = (key: string, name: string, month: number, day: number, days = 1): JewishHoliday => {
    const rd = fixedFromHebrew({ year: hYear, month, day });
    return { key, name, iso: isoFromFixed(rd), hebrew: { year: hYear, month, day }, days };
  };
  const purimMonth = lastMonthOfHebrewYear(hYear);
  const list = [
    h('rosh-hashanah', 'Rosh Hashanah', TISHRI, 1, 2),
    h('yom-kippur', 'Yom Kippur', TISHRI, 10),
    h('sukkot', 'Sukkot', TISHRI, 15, 7),
    h('shemini-atzeret', 'Shemini Atzeret', TISHRI, 22),
    h('simchat-torah', 'Simchat Torah', TISHRI, 23),
    h('chanukah', 'Chanukah', KISLEV, 25, 8),
    h('tu-bishvat', 'Tu BiShvat', SHEVAT, 15),
    h('purim', 'Purim', purimMonth, 14),
    h('pesach', 'Pesach', NISAN, 15, 8),
    h('yom-hashoah', 'Yom HaShoah', NISAN, 27),
    h('shavuot', 'Shavuot', SIVAN, 6, 2),
    h('tisha-bav', 'Tisha B\'Av', AV, 9),
  ];
  return list.sort((a, b) => a.iso.localeCompare(b.iso));
}

/** Holidays from `fromIso` forward, across the Hebrew year boundary. */
export function upcomingJewishHolidays(fromIso: string, count = 6): JewishHoliday[] {
  const y = hebrewFromIso(fromIso).year;
  return [...jewishHolidays(y), ...jewishHolidays(y + 1)].filter(x => x.iso >= fromIso).slice(0, count);
}
