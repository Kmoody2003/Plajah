import test from 'node:test';
import assert from 'node:assert/strict';
import { FAITH_TRADITIONS, contrastRatio, guessTradition, traditionMinistries, traditionFunds, roleTitleFor, faithVocab } from '../services/faithTraditions';
import { defaultMinistries, ensureChurchMusicAndEducationDepartments } from '../services/elevateTemplates';
import { isoFromHebrew, hebrewFromIso, nextYahrzeit, formatHebrewDate, jewishHolidays, TISHRI, NISAN, KISLEV, ADARII, MARHESHVAN, hebrewDeathDate } from '../services/hebrewCalendar';
import { computePrayerTimes, hijriFromGregorian, iqamahMinutes, nextPrayer, tzOffsetHours, isShabbatOrNow, PRAYER_ORDER } from '../services/prayerTimes';
import { calculateZakat, zakatAlFitr, nisabValue } from '../services/zakatCore';
import { duesStatus, installments, suggestedDues, duesYearRange, duesYearOf, duesRollup, DEFAULT_PLANS, type DuesAssignment } from '../services/duesCore';

test('every tradition has its own words, a finance department, a default fund and a readable palette', () => {
  const keys = new Set<string>();
  for (const t of FAITH_TRADITIONS) {
    assert.ok(!keys.has(t.key)); keys.add(t.key);
    assert.ok(t.funds.length >= 1, t.key);
    if (t.key === 'catholic' || t.key === 'orthodox') {
      assert.ok(t.departments.some(d => d.templateKey === 'finance'), `${t.key} finance`);
      assert.equal(t.orgType, 'CHURCH');
    } else if (t.key !== 'christian') {
      assert.ok(t.departments.some(d => d.templateKey === 'finance'), `${t.key} finance`);
      assert.equal(t.orgType, 'RELIGIOUS');
      // No church words leak into another tradition's template.
      const text = JSON.stringify([t.departments, t.vocab, Object.values(t.roleTitles)]);
      assert.ok(!/Christian Education|Worship Team|Deacon|bPastorb|Sermon Studio/i.test(text), `${t.key} has church words`);
    }
    for (const b of t.giveButtons) assert.ok(t.funds.some(f => f.name === b.fund), `${t.key}: ${b.fund}`);
    assert.ok(contrastRatio(t.design.ink, t.design.bg) >= 7, `${t.key} ink`);
    assert.ok(contrastRatio(t.design.accent, t.design.bg) >= 3, `${t.key} accent ${contrastRatio(t.design.accent, t.design.bg).toFixed(2)}`);
  }
});

test('zakat and other restricted funds stay restricted', () => {
  const m = traditionFunds('muslim');
  assert.equal(m.find(f => f.name === 'Zakat')?.restricted, true);
  assert.equal(m.find(f => f.name === 'Zakat al-Fitr')?.restricted, true);
  assert.ok(m.every(f => f.id.startsWith('fund_')));
  assert.equal(traditionFunds('jain').find(f => /Dev Dravya/.test(f.name))?.restricted, true);
});

test('a masjid no longer gets the church template; churches keep theirs', () => {
  const mosque = defaultMinistries('RELIGIOUS', 'muslim');
  assert.ok(mosque.some(m => m.name === 'Weekend Islamic School'));
  assert.ok(!mosque.some(m => /Christian|Worship|Deacon/.test(m.name)));
  const church = defaultMinistries('CHURCH');
  assert.ok(church.some(m => m.name === 'Christian Education'));
  // The church music/education top-up must not touch a synagogue.
  const shul = { id: 'x', orgType: 'RELIGIOUS' as const, ministries: traditionMinistries('jewish', () => Math.random().toString(36).slice(2)) || [], faithSettings: { tradition: 'jewish' as const } };
  assert.equal(ensureChurchMusicAndEducationDepartments(shul).length, shul.ministries.length);
});

test('older orgs are guessed from their label; role titles and words follow the tradition', () => {
  assert.equal(guessTradition({ orgType: 'RELIGIOUS', orgKindLabel: 'Mosque' }), 'muslim');
  assert.equal(guessTradition({ orgType: 'RELIGIOUS', name: 'Temple Beth El' }), 'jewish');
  assert.equal(guessTradition({ orgType: 'RELIGIOUS', name: 'Guru Nanak Gurdwara' }), 'sikh');
  assert.equal(guessTradition({ orgType: 'CHURCH', name: 'Anything' }), 'christian');
  assert.equal(guessTradition({ orgType: 'NONPROFIT', name: 'Food Bank' }), undefined);
  const masjid = { orgType: 'RELIGIOUS' as const, faithSettings: { tradition: 'muslim' } };
  assert.equal(roleTitleFor('SENIOR_PASTOR', 'Senior Pastor', masjid), 'Imam');
  assert.equal(roleTitleFor('TREASURER', 'Treasurer', masjid), 'Treasurer');
  assert.equal(faithVocab(masjid).school, 'Weekend Islamic School');
});

test('Hebrew calendar matches known holiday dates', () => {
  assert.equal(isoFromHebrew({ year: 5785, month: TISHRI, day: 1 }), '2024-10-03');  // Rosh Hashanah 5785
  assert.equal(isoFromHebrew({ year: 5786, month: TISHRI, day: 10 }), '2025-10-02'); // Yom Kippur 5786
  assert.equal(isoFromHebrew({ year: 5785, month: NISAN, day: 15 }), '2025-04-13');  // Pesach 5785
  assert.equal(isoFromHebrew({ year: 5785, month: KISLEV, day: 25 }), '2024-12-26'); // Chanukah (first candle the evening before)
  assert.equal(isoFromHebrew({ year: 5784, month: ADARII, day: 14 }), '2024-03-24'); // Purim in a leap year
  assert.equal(formatHebrewDate(hebrewFromIso('2026-11-30')), '20 Kislev 5787');
  const h = jewishHolidays(5787);
  assert.equal(h.find(x => x.key === 'rosh-hashanah')?.iso, '2026-09-12');
  assert.equal(h.find(x => x.key === 'pesach')?.iso, '2027-04-22');
  for (let rd = 0; rd < 4000; rd += 37) { const iso = new Date(Date.UTC(2000, 0, 1) + rd * 86400000).toISOString().slice(0, 10); assert.equal(isoFromHebrew(hebrewFromIso(iso)), iso); }
});

test('yahrzeit: same Hebrew date each year, sundown, and Adar in a leap year', () => {
  // Died 10 Mar 2020 = 14 Adar 5780 (not leap). 5787 is a leap year → Adar I by default, Adar II if the family keeps it.
  const a1 = nextYahrzeit('2020-03-10', '2026-11-30');
  assert.equal(a1.iso, '2027-02-21');
  assert.equal(a1.beginsEveningOf, '2027-02-20');
  assert.equal(nextYahrzeit('2020-03-10', '2026-11-30', { adarCustom: 'adar2' }).iso, '2027-03-23');
  // A death after sundown belongs to the next Hebrew day.
  assert.deepEqual(hebrewDeathDate('2020-03-09', true), hebrewDeathDate('2020-03-10'));
  // Every yahrzeit lands on the same Hebrew month/day when that day exists.
  const y = nextYahrzeit('2015-06-01', '2026-01-01');
  assert.equal(y.hebrew.day, hebrewFromIso('2015-06-01').day);
  assert.equal(y.hebrew.month, hebrewFromIso('2015-06-01').month);
  // 30 Cheshvan rolls correctly in a year with a short Cheshvan.
  const d = { year: 5784, month: MARHESHVAN, day: 30 };
  const iso = isoFromHebrew(d);
  assert.ok(nextYahrzeit(iso, '2025-01-01').iso >= '2025-01-01');
});

test('prayer times: in order, Hanafi Asr later, iqamah rules, next prayer', () => {
  const tz = tzOffsetHours('America/Detroit', new Date('2026-11-30T17:00:00Z'));
  assert.equal(tz, -5);
  const t = computePrayerTimes({ year: 2026, month: 11, day: 30 }, { lat: 42.3314, lng: -83.0458, tzOffset: tz, method: 'ISNA' });
  for (let i = 1; i < PRAYER_ORDER.length; i++) assert.ok(t[PRAYER_ORDER[i]] > t[PRAYER_ORDER[i - 1]], PRAYER_ORDER[i]);
  assert.ok(Math.abs(t.dhuhr - (12 * 60 + 22)) <= 3, `dhuhr ${t.dhuhr}`);       // solar noon in Detroit, late Nov ≈ 12:21
  assert.ok(Math.abs(t.maghrib - (17 * 60 + 1)) <= 4, `maghrib ${t.maghrib}`);  // sunset ≈ 5:01 PM
  const h = computePrayerTimes({ year: 2026, month: 11, day: 30 }, { lat: 42.3314, lng: -83.0458, tzOffset: tz, asr: 'hanafi' });
  assert.ok(h.asr > t.asr);
  assert.equal(iqamahMinutes(t.fajr, '+20'), t.fajr + 20);
  assert.equal(iqamahMinutes(t.dhuhr, '13:30'), 13 * 60 + 30);
  assert.equal(nextPrayer(t, t.asr - 1).key, 'asr');
  assert.deepEqual(nextPrayer(t, 23 * 60).tomorrow, true);
  // High latitude summer: Fajr/Isha still exist (angle-based cap).
  const oslo = computePrayerTimes({ year: 2026, month: 6, day: 21 }, { lat: 59.91, lng: 10.75, tzOffset: 2, method: 'MWL' });
  assert.ok(Number.isFinite(oslo.fajr) && Number.isFinite(oslo.isha));
});

test('Hijri dates and Shabbat mode', () => {
  const r = hijriFromGregorian({ year: 2025, month: 3, day: 1 });
  assert.deepEqual([r.month, r.day, r.year], [9, 1, 1446]); // 1 Ramadan 1446
  assert.equal(hijriFromGregorian({ year: 2025, month: 3, day: 1 }, 1).day, 2);
  const det = { lat: 42.33, lng: -83.05, timeZone: 'America/Detroit' };
  assert.equal(isShabbatOrNow(det, new Date('2026-12-05T15:00:00Z')), true);  // Saturday morning
  assert.equal(isShabbatOrNow(det, new Date('2026-12-02T15:00:00Z')), false); // Wednesday
  assert.equal(isShabbatOrNow(det, new Date('2026-12-04T15:00:00Z')), false); // Friday morning
  assert.equal(isShabbatOrNow(det, new Date('2026-12-05T01:00:00Z')), true);  // Friday 8 PM
  assert.equal(isShabbatOrNow(det, new Date('2026-12-06T02:00:00Z')), false); // Saturday 9 PM, after nightfall
});

test('zakat: nisab, debts, 2.5%, and no zakat below the nisab', () => {
  assert.equal(nisabValue('silver', { silverPerGram: 1 }), 595);
  assert.equal(nisabValue('gold', {}), null);
  const r = calculateZakat({ cash: 10000, gold: 2000, investments: 8000 }, { dueNow: 4000 }, 'silver', { silverPerGram: 1 });
  assert.equal(r.zakatable, 16000);
  assert.equal(r.zakatDue, 400);
  const low = calculateZakat({ cash: 500 }, {}, 'silver', { silverPerGram: 1 });
  assert.equal(low.meetsNisab, false); assert.equal(low.zakatDue, 0);
  const noPrice = calculateZakat({ cash: 1000 }, {}, 'gold', {});
  assert.equal(noPrice.meetsNisab, null); assert.equal(noPrice.zakatDue, 25);
  assert.equal(calculateZakat({ cash: -50 } as any, {}, 'silver', { silverPerGram: 1 }).totalAssets, 0);
  assert.equal(zakatAlFitr(5, 15), 75);
});

test('dues: fair share, installments sum exactly, balances from the dues fund only', () => {
  const plan = DEFAULT_PLANS.synagogue;
  assert.equal(suggestedDues(plan, { income: 100000 }), 1500);
  assert.equal(suggestedDues(plan, { income: 10000 }), 360);   // floor
  assert.equal(suggestedDues(plan, { income: 900000 }), 5400); // cap
  assert.deepEqual(duesYearRange(2026, 7), { from: '2026-07-01', to: '2027-06-30', label: '2026–27' });
  assert.equal(duesYearOf('2027-03-01', 7), 2026);
  const a: DuesAssignment = { id: 'd1', orgId: 'o', householdId: 'h1', name: 'Cohen', duesYear: 2026, model: 'FAIR_SHARE', amount: 1000, addOns: [{ key: 'security', label: 'Security', amount: 180 }], schedule: 'QUARTERLY', status: 'ACTIVE', createdAt: 0, updatedAt: 0 };
  const inst = installments(a, 7);
  assert.equal(inst.length, 4);
  assert.equal(Math.round(inst.reduce((s, i) => s + i.amount, 0) * 100), 118000);
  assert.deepEqual(inst.map(i => i.due), ['2026-07-01', '2026-10-01', '2027-01-01', '2027-04-01']);
  const gifts = [
    { householdId: 'h1', fundName: 'Annual Dues', amount: 295, date: '2026-07-05' },
    { householdId: 'h1', fundName: 'General Fund', amount: 500, date: '2026-08-01' },      // not dues
    { householdId: 'h1', fundName: 'Annual Dues', amount: 295, date: '2026-06-01' },       // last dues year
    { householdId: 'h1', fundName: 'Annual Dues', amount: 295, date: '2026-10-02', status: 'VOID' },
  ];
  const s = duesStatus(a, gifts, plan, '2026-11-30');
  assert.equal(s.paid, 295); assert.equal(s.dueToDate, 590); assert.equal(s.pastDue, 295); assert.equal(s.state, 'PAST_DUE');
  assert.equal(s.nextDue?.n, 2);
  const roll = duesRollup([{ a, s }]);
  assert.equal(roll.outstanding, 885); assert.equal(roll.pastDueHouseholds, 1);
  assert.equal(duesStatus({ ...a, status: 'WAIVED' }, gifts, plan, '2026-11-30').state, 'WAIVED');
});
