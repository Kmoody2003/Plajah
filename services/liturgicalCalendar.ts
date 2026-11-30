// liturgicalCalendar — Catholic (US) and Orthodox liturgical years, pure functions on ISO dates ("YYYY-MM-DD").
//
// Catholic: Gregorian Easter, seasons and colours, US holy days of obligation (with the Saturday/Monday rule).
// Orthodox: Pascha by the Julian computus, the Paschal cycle, the 12 Great Feasts and the four fasts, for New
// (Revised Julian, fixed feasts on civil dates) and Old (Julian, fixed feasts 13 days later in 1900–2099) calendar
// parishes. The Paschal cycle is the same for both. Fasting follows common Greek/Slavic practice; parishes vary,
// so every result is a default the priest can override.
// No Firebase, safe for browser, server and tests.

export type ISO = string;

// ── date helpers (UTC noon so DST never shifts a day) ──
const toDate = (iso: ISO) => new Date(iso + 'T12:00:00Z');
const fmt = (d: Date): ISO => d.toISOString().slice(0, 10);
export const addDays = (iso: ISO, n: number): ISO => { const d = toDate(iso); d.setUTCDate(d.getUTCDate() + n); return fmt(d); };
export const weekday = (iso: ISO): number => toDate(iso).getUTCDay(); // 0 = Sunday
export const isoOf = (y: number, m: number, d: number): ISO => `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const ymd = (iso: ISO) => iso.split('-').map(Number) as [number, number, number];
export const daysBetween = (a: ISO, b: ISO): number => Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86400000);

// ── Julian ↔ Gregorian via Julian Day Number ──
function jdnFromGregorian(y: number, m: number, d: number): number {
  const a = Math.floor((14 - m) / 12), yy = y + 4800 - a, mm = m + 12 * a - 3;
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
}
function jdnFromJulian(y: number, m: number, d: number): number {
  const a = Math.floor((14 - m) / 12), yy = y + 4800 - a, mm = m + 12 * a - 3;
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - 32083;
}
function gregorianFromJdn(j: number): ISO {
  const a = j + 32044, b = Math.floor((4 * a + 3) / 146097), c = a - Math.floor(146097 * b / 4);
  const d = Math.floor((4 * c + 3) / 1461), e = c - Math.floor(1461 * d / 4), m = Math.floor((5 * e + 2) / 153);
  return isoOf(100 * b + d - 4800 + Math.floor(m / 10), m + 3 - 12 * Math.floor(m / 10), e - Math.floor((153 * m + 2) / 5) + 1);
}
function julianFromJdn(j: number): ISO {
  const c = j + 32082, d = Math.floor((4 * c + 3) / 1461), e = c - Math.floor(1461 * d / 4), m = Math.floor((5 * e + 2) / 153);
  return isoOf(d - 4800 + Math.floor(m / 10), m + 3 - 12 * Math.floor(m / 10), e - Math.floor((153 * m + 2) / 5) + 1);
}
/** A Julian-calendar date (church date on the Old Calendar) as the civil Gregorian date. */
export const julianToGregorian = (y: number, m: number, d: number): ISO => gregorianFromJdn(jdnFromJulian(y, m, d));
/** A civil Gregorian date as the Julian-calendar date. */
export const gregorianToJulian = (iso: ISO): ISO => { const [y, m, d] = ymd(iso); return julianFromJdn(jdnFromGregorian(y, m, d)); };

// ── Easter ──
/** Western Easter (Gregorian computus, anonymous algorithm). */
export function westernEaster(year: number): ISO {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return isoOf(year, month, day);
}
/** Orthodox Pascha on the civil (Gregorian) calendar (Julian computus, Meeus). */
export function orthodoxPascha(year: number): ISO {
  const a = year % 4, b = year % 7, c = year % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31), day = ((d + e + 114) % 31) + 1;
  return julianToGregorian(year, month, day);
}

// ═════════════════════════════ Catholic (US) ═════════════════════════════

export type CatholicSeason = 'advent' | 'christmas' | 'ordinary' | 'lent' | 'triduum' | 'easter';
export type LiturgicalColor = 'violet' | 'white' | 'green' | 'red' | 'rose';
export interface Observance { key: string; name: string; iso: ISO; obligation?: boolean; rank?: 'solemnity' | 'feast' | 'season' | 'memorial'; note?: string }

/** First Sunday of Advent: the Sunday from Nov 27 to Dec 3. */
export function firstSundayOfAdvent(year: number): ISO {
  let iso = isoOf(year, 11, 27);
  while (weekday(iso) !== 0) iso = addDays(iso, 1);
  return iso;
}
/** US Epiphany: the Sunday from Jan 2 to Jan 8. */
export function usEpiphany(year: number): ISO {
  let iso = isoOf(year, 1, 2);
  while (weekday(iso) !== 0) iso = addDays(iso, 1);
  return iso;
}
/** Baptism of the Lord: Sunday after Epiphany, or the Monday after when Epiphany is Jan 7 or 8. */
export function baptismOfTheLord(year: number): ISO {
  const ep = usEpiphany(year);
  return ymd(ep)[2] >= 7 ? addDays(ep, 1) : addDays(ep, 7);
}

/** Moveable and fixed observances for a civil year (Jan–Dec). */
export function catholicYear(year: number, opts: { ascensionThursday?: boolean } = {}): Observance[] {
  const E = westernEaster(year);
  const out: Observance[] = [];
  const add = (key: string, name: string, iso: ISO, extra: Partial<Observance> = {}) => out.push({ key, name, iso, ...extra });
  // Holy days with the US rule: Jan 1, Aug 15 and Nov 1 are not obligatory when they fall on a Saturday or Monday.
  const hd = (key: string, name: string, iso: ISO, abrogable: boolean) => {
    const wd = weekday(iso);
    const lifted = abrogable && (wd === 6 || wd === 1);
    add(key, name, iso, { rank: 'solemnity', obligation: !lifted, ...(lifted ? { note: 'Not a day of obligation this year (falls on a Saturday or Monday).' } : {}) });
  };
  hd('mary-mother-of-god', 'Mary, the Holy Mother of God', isoOf(year, 1, 1), true);
  add('epiphany', 'The Epiphany of the Lord', usEpiphany(year), { rank: 'solemnity' });
  add('baptism-of-the-lord', 'The Baptism of the Lord', baptismOfTheLord(year), { rank: 'feast' });
  add('ash-wednesday', 'Ash Wednesday', addDays(E, -46), { rank: 'season', note: 'Day of fasting and abstinence.' });
  add('st-joseph', 'Saint Joseph, Spouse of the Blessed Virgin Mary', isoOf(year, 3, 19), { rank: 'solemnity' });
  add('annunciation', 'The Annunciation of the Lord', isoOf(year, 3, 25), { rank: 'solemnity', note: 'Moved when it falls in Holy Week or the Easter Octave.' });
  add('palm-sunday', 'Palm Sunday of the Passion of the Lord', addDays(E, -7), { rank: 'season' });
  add('holy-thursday', 'Holy Thursday', addDays(E, -3), { rank: 'season' });
  add('good-friday', 'Good Friday', addDays(E, -2), { rank: 'season', note: 'Day of fasting and abstinence.' });
  add('easter-vigil', 'The Easter Vigil', addDays(E, -1), { rank: 'season' });
  add('easter', 'Easter Sunday of the Resurrection of the Lord', E, { rank: 'solemnity' });
  add('divine-mercy', 'Divine Mercy Sunday', addDays(E, 7), { rank: 'season' });
  if (opts.ascensionThursday) add('ascension', 'The Ascension of the Lord', addDays(E, 39), { rank: 'solemnity', obligation: true });
  else add('ascension', 'The Ascension of the Lord', addDays(E, 42), { rank: 'solemnity', note: 'Moved to the Seventh Sunday of Easter in most US provinces.' });
  add('pentecost', 'Pentecost Sunday', addDays(E, 49), { rank: 'solemnity' });
  add('trinity', 'The Most Holy Trinity', addDays(E, 56), { rank: 'solemnity' });
  add('corpus-christi', 'The Most Holy Body and Blood of Christ', addDays(E, 63), { rank: 'solemnity' });
  add('sacred-heart', 'The Most Sacred Heart of Jesus', addDays(E, 68), { rank: 'solemnity' });
  add('sts-peter-paul', 'Saints Peter and Paul, Apostles', isoOf(year, 6, 29), { rank: 'solemnity' });
  hd('assumption', 'The Assumption of the Blessed Virgin Mary', isoOf(year, 8, 15), true);
  hd('all-saints', 'All Saints', isoOf(year, 11, 1), true);
  add('all-souls', 'All Souls', isoOf(year, 11, 2), { rank: 'memorial' });
  const A1 = firstSundayOfAdvent(year);
  add('christ-the-king', 'Our Lord Jesus Christ, King of the Universe', addDays(A1, -7), { rank: 'solemnity' });
  add('advent-1', 'First Sunday of Advent', A1, { rank: 'season' });
  // Immaculate Conception: on a Sunday it moves to Monday Dec 9 and the obligation does not transfer (USCCB).
  const ic = isoOf(year, 12, 8);
  if (weekday(ic) === 0) add('immaculate-conception', 'The Immaculate Conception of the Blessed Virgin Mary', addDays(ic, 1), { rank: 'solemnity', note: 'Moved from Sunday; not a day of obligation this year.' });
  else add('immaculate-conception', 'The Immaculate Conception of the Blessed Virgin Mary', ic, { rank: 'solemnity', obligation: true });
  add('christmas', 'The Nativity of the Lord (Christmas)', isoOf(year, 12, 25), { rank: 'solemnity', obligation: true });
  const xmasWd = weekday(isoOf(year, 12, 25));
  add('holy-family', 'The Holy Family of Jesus, Mary and Joseph', xmasWd === 0 ? isoOf(year, 12, 30) : addDays(isoOf(year, 12, 25), 7 - xmasWd), { rank: 'feast' });
  return out.sort((a, b) => a.iso.localeCompare(b.iso));
}

/** Season and colour for a date. */
export function catholicSeason(iso: ISO): { season: CatholicSeason; color: LiturgicalColor; label: string } {
  const [y] = ymd(iso);
  const E = westernEaster(y), ash = addDays(E, -46), holyThu = addDays(E, -3), pent = addDays(E, 49);
  const A1 = firstSundayOfAdvent(y), bapt = baptismOfTheLord(y);
  let season: CatholicSeason;
  if (iso <= bapt) season = 'christmas';
  else if (iso < ash) season = 'ordinary';
  else if (iso < holyThu) season = 'lent';
  else if (iso < E) season = 'triduum';
  else if (iso <= pent) season = 'easter';
  else if (iso < A1) season = 'ordinary';
  else if (iso < isoOf(y, 12, 25)) season = 'advent';
  else season = 'christmas';
  let color: LiturgicalColor = season === 'advent' || season === 'lent' ? 'violet' : season === 'ordinary' ? 'green' : season === 'triduum' ? 'red' : 'white';
  if (iso === addDays(A1, 14) || iso === addDays(E, -21)) color = 'rose'; // Gaudete, Laetare
  if (iso === pent) color = 'red';
  const label = { advent: 'Advent', christmas: 'Christmas Time', ordinary: 'Ordinary Time', lent: 'Lent', triduum: 'Sacred Paschal Triduum', easter: 'Easter Time' }[season];
  return { season, color, label };
}

// ═════════════════════════════ Orthodox ═════════════════════════════

export type OrthodoxCalendar = 'new' | 'old';
export type FastLevel = 'none' | 'dairy' | 'fish' | 'wineOil' | 'strict';
export const FAST_LABEL: Record<FastLevel, string> = {
  none: 'Fast-free', dairy: 'No meat (dairy, eggs and fish allowed)', fish: 'Fish, wine and oil allowed', wineOil: 'Wine and oil allowed', strict: 'Strict fast',
};

/** Fixed feasts by church date (month, day). */
const FIXED_GREAT_FEASTS: { key: string; name: string; m: number; d: number }[] = [
  { key: 'nativity-theotokos', name: 'Nativity of the Theotokos', m: 9, d: 8 },
  { key: 'exaltation-cross', name: 'Exaltation of the Holy Cross', m: 9, d: 14 },
  { key: 'entry-theotokos', name: 'Entry of the Theotokos into the Temple', m: 11, d: 21 },
  { key: 'nativity', name: 'Nativity of Christ', m: 12, d: 25 },
  { key: 'theophany', name: 'Theophany', m: 1, d: 6 },
  { key: 'meeting', name: 'Meeting of the Lord in the Temple', m: 2, d: 2 },
  { key: 'annunciation', name: 'Annunciation', m: 3, d: 25 },
  { key: 'transfiguration', name: 'Transfiguration', m: 8, d: 6 },
  { key: 'dormition', name: 'Dormition of the Theotokos', m: 8, d: 15 },
];

/** Civil date of a fixed church date in civil year `year`. */
export function civilOfChurchDate(year: number, m: number, d: number, cal: OrthodoxCalendar): ISO {
  return cal === 'old' ? julianToGregorian(year, m, d) : isoOf(year, m, d);
}
/** Church date (month, day) for a civil date. */
export function churchDateOf(iso: ISO, cal: OrthodoxCalendar): { m: number; d: number; iso: ISO } {
  const c = cal === 'old' ? gregorianToJulian(iso) : iso;
  const [, m, d] = ymd(c);
  return { m, d, iso: c };
}

/** Feasts, fasts and memorial Saturdays for a civil year (Jan–Dec). */
export function orthodoxYear(year: number, cal: OrthodoxCalendar = 'new'): Observance[] {
  const P = orthodoxPascha(year);
  const out: Observance[] = [];
  const add = (key: string, name: string, iso: ISO, extra: Partial<Observance> = {}) => out.push({ key, name, iso, ...extra });
  add('triodion', 'Sunday of the Publican and the Pharisee (Triodion begins)', addDays(P, -70), { rank: 'season' });
  add('soul-saturday-meatfare', 'Saturday of Souls (before Meatfare)', addDays(P, -57), { rank: 'memorial' });
  add('meatfare', 'Meatfare Sunday', addDays(P, -56), { rank: 'season' });
  add('forgiveness-sunday', 'Forgiveness (Cheesefare) Sunday', addDays(P, -49), { rank: 'season' });
  add('clean-monday', 'Clean Monday: Great Lent begins', addDays(P, -48), { rank: 'season' });
  for (const [n, k] of [[-36, 2], [-29, 3], [-22, 4]] as const) add(`soul-saturday-lent-${k}`, `Saturday of Souls (${k === 2 ? '2nd' : k === 3 ? '3rd' : '4th'} Saturday of Lent)`, addDays(P, n), { rank: 'memorial' });
  add('lazarus-saturday', 'Lazarus Saturday', addDays(P, -8), { rank: 'season' });
  add('palm-sunday', 'Entry into Jerusalem (Palm Sunday)', addDays(P, -7), { rank: 'feast' });
  add('holy-friday', 'Holy and Great Friday', addDays(P, -2), { rank: 'season' });
  add('pascha', 'Holy Pascha', P, { rank: 'solemnity' });
  add('thomas-sunday', 'Thomas Sunday', addDays(P, 7), { rank: 'season' });
  add('mid-pentecost', 'Mid-Pentecost', addDays(P, 24), { rank: 'season' });
  add('ascension', 'Ascension', addDays(P, 39), { rank: 'feast' });
  add('soul-saturday-pentecost', 'Saturday of Souls (before Pentecost)', addDays(P, 48), { rank: 'memorial' });
  add('pentecost', 'Pentecost', addDays(P, 49), { rank: 'feast' });
  add('all-saints', 'Sunday of All Saints', addDays(P, 56), { rank: 'season' });
  const apStart = addDays(P, 57), apEnd = civilOfChurchDate(year, 6, 28, cal);
  if (apStart <= apEnd) add('apostles-fast', 'Apostles\' Fast begins', apStart, { rank: 'season', note: `Until ${apEnd}.` });
  add('sts-peter-paul', 'Holy Apostles Peter and Paul', civilOfChurchDate(year, 6, 29, cal), { rank: 'feast' });
  add('dormition-fast', 'Dormition Fast begins', civilOfChurchDate(year, 8, 1, cal), { rank: 'season', note: 'Until the eve of the Dormition.' });
  add('nativity-fast', 'Nativity Fast begins', civilOfChurchDate(year, 11, 15, cal), { rank: 'season', note: 'Until Christmas Eve.' });
  // Fixed great feasts. On the Old Calendar, Nativity (Dec 25) lands on Jan 7 of the next civil year,
  // so collect church dates from the previous and this church year and keep those in this civil year.
  for (const f of FIXED_GREAT_FEASTS) for (const y of [year - 1, year]) {
    const iso = civilOfChurchDate(y, f.m, f.d, cal);
    if (iso.startsWith(`${year}-`)) add(f.key, f.name, iso, { rank: 'feast' });
  }
  return out.sort((a, b) => a.iso.localeCompare(b.iso));
}

/** The 12 Great Feasts (+ Pascha) in a civil year. */
export const orthodoxGreatFeasts = (year: number, cal: OrthodoxCalendar = 'new'): Observance[] =>
  orthodoxYear(year, cal).filter(o => (o.rank === 'feast' && o.key !== 'sts-peter-paul') || o.key === 'pascha');

const md = (m: number, d: number) => m * 100 + d;

/** Default fasting rule for a civil date. */
export function orthodoxFastOn(iso: ISO, cal: OrthodoxCalendar = 'new'): { level: FastLevel; reason: string } {
  const [y] = ymd(iso);
  const P = orthodoxPascha(y);
  const off = daysBetween(P, iso);
  const wd = weekday(iso);
  const cd = churchDateOf(iso, cal);
  const c = md(cd.m, cd.d);
  const weekend = wd === 0 || wd === 6;
  const wedFri = wd === 3 || wd === 5;
  const greatFeast = FIXED_GREAT_FEASTS.find(f => f.m === cd.m && f.d === cd.d);

  // Fast-free periods.
  if (off >= 0 && off <= 6) return { level: 'none', reason: 'Bright Week' };
  if (off >= 50 && off <= 56) return { level: 'none', reason: 'Week after Pentecost' };
  if (off >= -69 && off <= -63) return { level: 'none', reason: 'Week of the Publican and the Pharisee' };
  if (c >= md(12, 25) || c <= md(1, 4)) return { level: 'none', reason: 'Christmas to Theophany Eve' };
  if (off >= -55 && off <= -49) return { level: 'dairy', reason: 'Cheesefare Week' };

  // Great Lent and Holy Week.
  if (off >= -48 && off <= -1) {
    if (off === -2 || off === -1) return { level: 'strict', reason: off === -2 ? 'Holy Friday' : 'Holy Saturday' };
    if (cd.m === 3 && cd.d === 25) return { level: 'fish', reason: 'Annunciation in Lent' };
    if (off === -7) return { level: 'fish', reason: 'Palm Sunday' };
    if (off === -8) return { level: 'wineOil', reason: 'Lazarus Saturday (fish roe allowed)' };
    return { level: weekend ? 'wineOil' : 'strict', reason: 'Great Lent' };
  }

  // Single strict days.
  if (c === md(1, 5)) return { level: weekend ? 'wineOil' : 'strict', reason: 'Eve of Theophany' };
  if (c === md(8, 29)) return { level: weekend ? 'wineOil' : 'strict', reason: 'Beheading of St John the Baptist' };
  if (c === md(9, 14)) return { level: weekend ? 'wineOil' : 'strict', reason: 'Exaltation of the Cross' };

  // Apostles' Fast.
  const apStart = addDays(P, 57), apEnd = civilOfChurchDate(y, 6, 28, cal);
  if (iso >= apStart && iso <= apEnd) return { level: wedFri ? 'wineOil' : 'fish', reason: 'Apostles\' Fast' };

  // Dormition Fast.
  if (c >= md(8, 1) && c <= md(8, 14)) {
    if (c === md(8, 6)) return { level: 'fish', reason: 'Transfiguration in the Dormition Fast' };
    return { level: weekend ? 'wineOil' : 'strict', reason: 'Dormition Fast' };
  }

  // Nativity Fast.
  if (c >= md(11, 15) && c <= md(12, 24)) {
    if (c === md(12, 24)) return { level: 'strict', reason: 'Christmas Eve' };
    if (c === md(11, 21)) return { level: 'fish', reason: 'Entry of the Theotokos' };
    if (c >= md(12, 20)) return { level: weekend ? 'wineOil' : 'strict', reason: 'Forefeast of the Nativity' };
    return { level: wedFri ? 'wineOil' : 'fish', reason: 'Nativity Fast' };
  }

  // Wednesdays and Fridays, relaxed to fish on a great feast.
  if (wedFri) {
    if (greatFeast || off === 39) return { level: 'fish', reason: `${greatFeast?.name || 'Ascension'} on a fast day` };
    return { level: 'strict', reason: wd === 3 ? 'Wednesday' : 'Friday' };
  }
  return { level: 'none', reason: 'No fast' };
}

/** Next observances on or after a date (merges this year and next). */
export function upcoming(iso: ISO, n: number, tradition: 'catholic' | 'orthodox', opts: { calendar?: OrthodoxCalendar; ascensionThursday?: boolean } = {}): Observance[] {
  const [y] = ymd(iso);
  const list = tradition === 'catholic'
    ? [...catholicYear(y, opts), ...catholicYear(y + 1, opts)]
    : [...orthodoxYear(y, opts.calendar), ...orthodoxYear(y + 1, opts.calendar)];
  return list.filter(o => o.iso >= iso).slice(0, n);
}
