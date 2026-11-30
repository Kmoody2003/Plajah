import test from 'node:test';
import assert from 'node:assert/strict';
import { FAITH_TRADITIONS, guessTradition, traditionFunds, isChristianFamily } from '../services/faithTraditions';
import { defaultMinistries, ensureChurchMusicAndEducationDepartments } from '../services/elevateTemplates';
import { westernEaster, orthodoxPascha, julianToGregorian, gregorianToJulian, catholicYear, catholicSeason, orthodoxYear, orthodoxGreatFeasts, orthodoxFastOn, firstSundayOfAdvent, usEpiphany, baptismOfTheLord } from '../services/liturgicalCalendar';
import { memorialsFor, memorialsInRange, nearestWeekday, addYears } from '../services/memorialsCore';
import { validateSchedule, openMasses, bulletinLine, commemorationList, type MassSlot, type MassIntention } from '../services/massIntentionsCore';
import { notationsFor, certificateFor, canReadRegister, applyNotation, type RegisterEntry } from '../services/sacramentsCore';

test('Catholic and Orthodox templates are church templates with their own departments and funds', () => {
  for (const k of ['catholic', 'orthodox'] as const) {
    const t = FAITH_TRADITIONS.find(x => x.key === k)!;
    assert.equal(t.orgType, 'CHURCH');
    assert.ok(isChristianFamily(k));
    const depts = defaultMinistries('CHURCH', k);
    assert.ok(depts.length >= 10, `${k} departments`);
    assert.ok(!depts.some(d => /Worship Team|Band/.test(d.name)), `${k} has no worship band seeds`);
    const topped = ensureChurchMusicAndEducationDepartments({ id: 'x', orgType: 'CHURCH', ministries: depts, faithSettings: { tradition: k } } as any);
    assert.ok(!topped.some(d => /Worship Teams/.test(d.name)));
  }
  assert.equal(traditionFunds('catholic').find(f => f.name === 'Mass Intentions')?.restricted, true);
  assert.equal(traditionFunds('orthodox').find(f => f.name === 'Metropolis Commitment')?.restricted, true);
  // Plain churches keep the original church seeds.
  assert.ok(defaultMinistries('CHURCH', 'christian').some(m => m.name === 'Christian Education'));
});

test('older orgs are recognised as Catholic or Orthodox; Orthodox Jewish stays Jewish', () => {
  assert.equal(guessTradition({ orgType: 'CHURCH', name: 'St. Mary Catholic Church' }), 'catholic');
  assert.equal(guessTradition({ orgType: 'CHURCH', name: 'Basilica of Ste. Anne' }), 'catholic');
  assert.equal(guessTradition({ orgType: 'CHURCH', name: 'St. Nicholas Greek Orthodox Church' }), 'orthodox');
  assert.equal(guessTradition({ orgType: 'CHURCH', name: 'Dormition of the Theotokos' }), 'orthodox');
  assert.equal(guessTradition({ orgType: 'CHURCH', name: 'Grace Fellowship' }), 'christian');
  assert.equal(guessTradition({ orgType: 'RELIGIOUS', name: 'Congregation Beth Israel', denomination: 'Orthodox' }), 'jewish');
  assert.equal(guessTradition({ orgType: 'RELIGIOUS', name: 'Young Israel', denomination: 'Orthodox Jewish' }), 'jewish');
});

test('Easter, Pascha and Julian dates', () => {
  assert.deepEqual([2024, 2025, 2026, 2027, 2028].map(westernEaster), ['2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28', '2028-04-16']);
  assert.deepEqual([2024, 2025, 2026, 2027, 2028].map(orthodoxPascha), ['2024-05-05', '2025-04-20', '2026-04-12', '2027-05-02', '2028-04-16']);
  assert.equal(julianToGregorian(2026, 12, 25), '2027-01-07');
  assert.equal(gregorianToJulian('2027-01-19'), '2027-01-06');
  assert.equal(julianToGregorian(2100, 3, 1), '2100-03-15'); // the gap grows to 14 days after Feb 2100
});

test('Catholic year: Advent, Epiphany, holy days and the US obligation rule', () => {
  assert.equal(firstSundayOfAdvent(2026), '2026-11-29');
  assert.equal(usEpiphany(2026), '2026-01-04');
  assert.equal(baptismOfTheLord(2026), '2026-01-11');
  assert.equal(baptismOfTheLord(2024), '2024-01-08'); // Epiphany on Jan 7 → Monday
  const y26 = catholicYear(2026);
  const get = (k: string, y = y26) => y.find(o => o.key === k)!;
  assert.equal(get('ash-wednesday').iso, '2026-02-18');
  assert.equal(get('assumption').obligation, false); // Saturday
  assert.equal(get('mary-mother-of-god').obligation, true); // Thursday
  assert.equal(get('ascension').iso, '2026-05-17'); // moved to Sunday by default
  assert.equal(catholicYear(2026, { ascensionThursday: true }).find(o => o.key === 'ascension')!.iso, '2026-05-14');
  const ic24 = get('immaculate-conception', catholicYear(2024));
  assert.equal(ic24.iso, '2024-12-09');
  assert.equal(ic24.obligation, undefined);
  assert.equal(get('christ-the-king').iso, '2026-11-22');
  assert.equal(catholicSeason('2026-11-30').season, 'advent');
  assert.equal(catholicSeason('2026-03-15').color, 'rose'); // Laetare
  assert.equal(catholicSeason('2026-04-03').season, 'triduum');
  assert.equal(catholicSeason('2026-05-24').color, 'red'); // Pentecost
  assert.equal(catholicSeason('2026-12-31').season, 'christmas');
});

test('Orthodox year: great feasts on new and old calendar, Apostles fast can vanish', () => {
  const neu = orthodoxGreatFeasts(2027, 'new');
  const old = orthodoxGreatFeasts(2027, 'old');
  assert.equal(neu.length, 13); // 12 great feasts + Pascha
  assert.equal(old.length, 13);
  assert.equal(neu.find(o => o.key === 'nativity')!.iso, '2027-12-25');
  assert.equal(old.find(o => o.key === 'nativity')!.iso, '2027-01-07');
  assert.equal(old.find(o => o.key === 'pascha')!.iso, neu.find(o => o.key === 'pascha')!.iso);
  // 2040: Pascha May 6 + 57 days = Jul 2, after Jun 28, so no Apostles' Fast on the New Calendar.
  assert.ok(!orthodoxYear(2040, 'new').some(o => o.key === 'apostles-fast'));
  assert.ok(orthodoxYear(2040, 'old').some(o => o.key === 'apostles-fast'));
  assert.ok(orthodoxYear(2026, 'new').some(o => o.key === 'apostles-fast'));
});

test('Orthodox fasting defaults', () => {
  assert.equal(orthodoxFastOn('2026-04-15').level, 'none'); // Bright Week
  assert.equal(orthodoxFastOn('2026-03-04').level, 'strict'); // Lenten Wednesday
  assert.equal(orthodoxFastOn('2026-03-07').level, 'wineOil'); // Lenten Saturday
  assert.equal(orthodoxFastOn('2026-04-10').level, 'strict'); // Holy Friday
  assert.equal(orthodoxFastOn('2026-03-25').level, 'fish'); // Annunciation in Lent
  assert.equal(orthodoxFastOn('2026-12-24').level, 'strict');
  assert.equal(orthodoxFastOn('2026-12-24', 'old').reason, 'Nativity Fast'); // Dec 11 on the church calendar
  assert.equal(orthodoxFastOn('2026-12-30').level, 'none');
  assert.equal(orthodoxFastOn('2026-10-07').level, 'strict'); // ordinary Wednesday
  assert.equal(orthodoxFastOn('2026-10-08').level, 'none'); // ordinary Thursday
  assert.equal(orthodoxFastOn('2026-02-25').level, 'strict'); // first Wednesday of Lent (Clean Monday Feb 23)
  assert.equal(orthodoxFastOn('2026-02-18').level, 'dairy'); // Cheesefare week
  assert.equal(orthodoxFastOn('2026-08-06').level, 'fish'); // Transfiguration
});

test('memorials: 3rd/9th/40th day counting, weekend moves, Bright Week flag', () => {
  const m = memorialsFor('2026-01-10', 'orthodox', { years: 2 });
  assert.deepEqual(m.map(x => x.iso), ['2026-01-12', '2026-01-18', '2026-02-18', '2026-07-10', '2027-01-10', '2028-01-10']);
  const sun = memorialsFor('2026-01-10', 'orthodox', { day: 'sunday', years: 1 });
  assert.equal(sun[0].iso, '2026-01-12'); // 3rd day never moves
  assert.equal(sun[2].iso, '2026-02-15'); // 40th day Wed Feb 18 → nearest Sunday Feb 15
  assert.equal(nearestWeekday('2026-02-18', 6), '2026-02-21');
  const bright = memorialsFor('2025-03-05', 'orthodox', { years: 1 }); // 40th day Apr 13 2025 = Palm Sunday
  assert.ok(bright.find(x => x.key === 'd40')!.note);
  assert.equal(addYears('2024-02-29', 1), '2025-02-28');
  assert.equal(memorialsFor('2026-01-10', 'catholic', { years: 1 })[0].iso, '2026-02-08');
  const range = memorialsInRange([{ id: 'a', name: 'Anna', reposeIso: '2025-12-01' }, { id: 'b', name: 'Basil', reposeIso: '2020-01-15' }], 'orthodox', '2026-01-01', '2026-01-31');
  assert.deepEqual(range.map(r => `${r.name}:${r.key}`), ['Anna:d40', 'Basil:y6']);
});

test('Mass intentions: one stipend per Mass, collective rules, bination forwarding', () => {
  const slots: MassSlot[] = [
    { id: 'a', iso: '2026-12-01', time: '08:00', celebrantId: 'fr' },
    { id: 'b', iso: '2026-12-01', time: '12:10', celebrantId: 'fr' },
    { id: 'c', iso: '2026-12-02', time: '08:00', celebrantId: 'fr', collective: true },
  ];
  const i = (id: string, slotId: string, cents: number, extra: Partial<MassIntention> = {}): MassIntention => ({ id, slotId, forName: id, requestedBy: 'family', deceased: true, stipendCents: cents, ...extra });
  let r = validateSchedule(slots, [i('1', 'a', 1000), i('2', 'a', 1000)], { stipendCents: 1000 });
  assert.equal(r.issues[0].code, 'one-stipend');
  r = validateSchedule(slots, [i('1', 'a', 1000), i('2', 'b', 1000)], { stipendCents: 1000 });
  assert.equal(r.issues.length, 0);
  assert.deepEqual(r.forward, [{ celebrantId: 'fr', iso: '2026-12-01', cents: 1000, reason: 'bination' }]);
  assert.equal(r.keptCents.fr, 1000);
  r = validateSchedule(slots, [i('1', 'c', 1000, { collectiveConsent: true }), i('2', 'c', 1500)], { stipendCents: 1000 });
  assert.equal(r.issues[0].code, 'collective-consent');
  assert.deepEqual(r.forward, [{ celebrantId: 'fr', iso: '2026-12-02', cents: 1500, reason: 'collective' }]);
  // Three collective Masses in one week is one too many.
  const many: MassSlot[] = ['2026-11-30', '2026-12-02', '2026-12-04'].map((iso, k) => ({ id: `m${k}`, iso, time: '07:00', celebrantId: 'fr', collective: true }));
  assert.ok(validateSchedule(many, [], { stipendCents: 1000 }).issues.some(x => x.code === 'collective-limit'));
  // Christmas: a priest may keep three.
  const xmas: MassSlot[] = ['00:00', '08:00', '10:00'].map((time, k) => ({ id: `x${k}`, iso: '2026-12-25', time, celebrantId: 'fr' }));
  assert.equal(validateSchedule(xmas, xmas.map((s, k) => i(`x${k}`, s.id, 1000)), { stipendCents: 1000 }).forward.length, 0);
  assert.deepEqual(openMasses(slots, [i('1', 'a', 1000)], '2026-12-01').map(s => s.id), ['b', 'c']);
  assert.equal(bulletinLine(slots[0], [i('Mary Kowalski', 'a', 1000, { requestedBy: 'the Kowalski family' })]), 'Tue 8:00 AM — † Mary Kowalski (req. by the Kowalski family)');
  assert.deepEqual(commemorationList([{ name: 'John', living: true }, { name: 'Anna', living: false, until: '2026-01-01' }, { name: 'Basil', living: false }], '2026-06-01'), { living: ['John'], departed: ['Basil'] });
});

test('sacramental register: notations go to the baptism parish, certificates keep secrets', () => {
  const home = { id: 'p1', name: 'St. Hedwig', city: 'Detroit' };
  const there = { id: 'p2', name: 'Holy Family', city: 'Novi' };
  const marriage: RegisterEntry = { id: 'm1', tradition: 'catholic', kind: 'marriage', personName: 'Anna Nowak', date: '2026-06-20', parish: there, book: '7', page: '44', number: '12', baptismParish: home, spouse: { name: 'Luke Hart' } };
  const n = notationsFor(marriage);
  assert.equal(n.length, 2);
  assert.equal(n[0].toParish?.id, 'p1');
  assert.match(n[0].text, /Married Luke Hart on 2026-06-20 at Holy Family, Novi \(Book 7, p\. 44, no\. 12\)/);
  assert.equal(n[0].canon, 'c. 1122');
  assert.equal(n[1].missingBaptismParish, true);
  assert.equal(notationsFor({ ...marriage, kind: 'baptism' }).length, 0);
  assert.equal(notationsFor({ ...marriage, tradition: 'orthodox', kind: 'chrismation' })[0].canon, undefined);

  const bapt: RegisterEntry = { id: 'b1', tradition: 'catholic', kind: 'baptism', personName: 'Anna Nowak', date: '1998-05-03', parish: home, parents: ['Jan Nowak', 'Eva Nowak'], sponsors: ['Piotr Nowak'], confidential: { adopted: true, birthParents: ['Hidden Person'] } };
  const withNotes = applyNotation(applyNotation(bapt, n[0], '2026-07-01', 'Holy Family'), { forPersonName: 'Anna Nowak', text: 'Declaration of nullity of marriage, decree 55 dated 2030-01-01.' }, '2030-02-01');
  const school = certificateFor(withNotes, 'school', '2030-03-01');
  assert.ok(!JSON.stringify(school).includes('Hidden Person'));
  assert.equal(school.notations.length, 0);
  const forMarriage = certificateFor(withNotes, 'marriage', '2030-03-01');
  assert.equal(forMarriage.notations.length, 2);
  assert.equal(forMarriage.validUntil, '2030-09-01');
  assert.equal(certificateFor(withNotes, 'general', '2030-03-01').notations.length, 1); // nullity left off
  assert.ok(canReadRegister('parishOffice', 'confidential'));
  assert.ok(!canReadRegister('deacon', 'confidential'));
  assert.ok(!canReadRegister('member', 'entry'));
  assert.throws(() => applyNotation(marriage, n[0], '2026-07-01'));
});
