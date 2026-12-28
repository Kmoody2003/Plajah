import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createFastAdsRouter, type AdStore } from '../routes/fastAds';
import { createSignOffice, createTelaSignRouter, memorySignStore } from '../routes/telaSign';
import { affidavitText, paged } from '../services/fast/adPapers';
import { signedHtml } from '../services/tela/sign/signedPaper';
import { RULES, airFrom, breaksOf, emptyBook, plan, progress, spotsIn, startOf, verdict, NO_AIR, type Air, type Book, type Line, type Order, type Placed } from '../services/fast/adSales';
import { affidavitHtml, csv, invoiceHtml, sums } from '../services/fast/adMoney';
import { verifyChain } from '../services/books/ledger';
import { trialBalance } from '../services/books/statements';
import { booksOf } from '../services/film/posting';
import { planBreak } from '../services/fast/breakPlan';

const TZ = 'America/New_York', NOW = Date.UTC(2026, 10, 30, 17), H = 3_600_000; // noon in New York
/** A day of half-hour shows, each followed by two minutes of adverts. */
const slots = Array.from({ length: 90 }, (_, i) => (i % 2 ? { id: `b${i}`, type: 'AD_BREAK', order: i, adDurationSeconds: 120 } : { id: `s${i}`, type: 'VIDEO', order: i, videoId: `v${i}`, videoUrl: `https://x/${i}.mp4`, videoTitle: `Show ${i / 2 + 1}`, videoDurationSeconds: 1800 }));
const sched: any = { userId: 'ch1', timezone: TZ, midnightAnchored: true, slots, lastUpdated: 1, channelName: 'Test TV' };
const line = (o: Partial<Line> = {}): Line => ({ id: 'l1', spots: ['s1'], n: 4, per: 'day', days: [0, 1, 2, 3, 4, 5, 6], from: 0, to: 86_400, cents: 2500, ...o });
const order = (o: Partial<Order> = {}): Order => ({ id: 'o1', no: '1001', who: 'a1', name: 'Winter', state: 'on', first: '2026-12-01', last: '2026-12-14', lines: [line()], terms: 30, ...o });
const book = (o: Partial<Book> = {}): Book => ({ ...emptyBook(), advertisers: [{ id: 'a1', name: 'Motor City Cars', kind: 'Cars' }, { id: 'a2', name: 'Lake Autos', kind: 'Cars' }, { id: 'a3', name: 'Rye & Co', kind: 'Alcohol' }], spots: [{ id: 's1', who: 'a1', title: 'Winter 30', sec: 30, url: 'https://x/w.mp4' }, { id: 's2', who: 'a2', title: 'Lake 30', sec: 30, url: 'https://x/l.mp4' }, { id: 's3', who: 'a3', title: 'Rye 15', sec: 15, url: 'https://x/r.mp4' }], orders: [order()], ...o });
const maker = () => { let n = 1; return () => (n++).toString(36); };
const go = (b: Book, had: Placed[] = [], air: Air = NO_AIR, now = NOW, s = sched, id = maker()) => plan(b, had, breaksOf(s, now - 13 * H, now + 45 * 24 * H), air, now, TZ, id);

test('every promised spot gets a break, spread over days and hours, and asking again changes nothing', () => {
  const b = book(), p = go(b); assert.equal(p.placed.length, 56); assert.equal(spotsIn(b.orders[0].lines[0], b.orders[0]), 56); assert.deepEqual(p.short, []);
  const by = new Map<string, number[]>(); for (const x of p.placed) { const d = new Date(x.brk - 5 * H).toISOString().slice(0, 10); by.set(d, [...(by.get(d) ?? []), x.brk]); }
  assert.equal(by.size, 14); for (const l of by.values()) { assert.equal(l.length, 4); l.sort(); for (let i = 1; i < 4; i++) assert.ok(l[i] - l[i - 1] >= RULES.same * 60_000); }
  assert.ok(new Set(p.placed.map((x) => (x.brk - 5 * H) % (24 * H))).size > 12, 'not the same breaks every day'); assert.deepEqual(go(b, p.placed).placed, p.placed);
});
test('rivals, one advertiser twice, late kinds and full breaks', () => {
  const b = book({ orders: [order({ lines: [line({ n: 20 })] }), order({ id: 'o2', no: '1002', who: 'a2', lines: [line({ id: 'l2', spots: ['s2'], n: 20 })] }), order({ id: 'o3', no: '1003', who: 'a3', lines: [line({ id: 'l3', spots: ['s3'], n: 3 })] })] });
  const p = go(b); const who = (x: Placed) => b.orders.find((o) => o.id === x.order)!.who; assert.ok(p.placed.length > 500);
  for (const x of p.placed) for (const y of p.placed) if (x.id < y.id) { const gap = Math.abs(x.brk - y.brk) / 60_000; if (who(x) === who(y)) assert.ok(gap >= RULES.same); else if (who(x) !== 'a3' && who(y) !== 'a3') assert.ok(gap >= RULES.rival); }
  for (const x of p.placed.filter((y) => who(y) === 'a3')) { const h = new Date(x.brk - 5 * H).getUTCHours(); assert.ok(h >= 22 || h < 5, String(h)); }
  const per = new Map<number, Placed[]>(); for (const x of p.placed) per.set(x.brk, [...(per.get(x.brk) ?? []), x]); for (const l of per.values()) { assert.ok(l.reduce((n, x) => n + x.sec, 0) <= 110); let t = 0; for (const x of l.sort((a, c) => a.at - c.at)) { assert.equal(x.at, t); t += x.sec; } }
  const over = go(book({ orders: [order({ last: '2026-12-01', lines: [line({ n: 100 })] })] })); assert.equal(over.short[0].why, 'same'); assert.equal(over.short[0].n + over.placed.length, 100);
});
test('a changed schedule, order or spot moves only what has to move, and never what is about to air', () => {
  const b = book({ orders: [order({ first: '2026-11-30' })] }), p = go(b); const soon = p.placed[0]; const now = soon.brk - 5 * 60_000; const id = (() => { let n = 5000; return () => (n++).toString(36); })();
  const less = go(book({ orders: [order({ first: '2026-11-30', lines: [line({ n: 2 })] })] }), p.placed, NO_AIR, now, sched, id); assert.ok(less.placed.some((x) => x.id === soon.id)); assert.ok(less.placed.every((x) => p.placed.some((y) => y.id === x.id && y.brk === x.brk)));
  const gone = go({ ...b, orders: [{ ...b.orders[0], state: 'stopped' }] }, p.placed, NO_AIR, now, sched, id); assert.deepEqual(gone.placed.map((x) => x.id), [soon.id]);
  const fewer = { ...sched, slots: slots.filter((s) => s.id !== 'b41') }; const q = go(b, p.placed, NO_AIR, NOW, fewer, id); const all = new Set(breaksOf(fewer, NOW, NOW + 45 * 24 * H).map((x) => x.at)); assert.ok(q.placed.every((x) => all.has(x.brk))); assert.equal(q.placed.length, p.placed.length);
});
test('a week and a whole order are promises of their own', () => {
  const w = order({ first: '2026-12-01', last: '2026-12-10', lines: [line({ n: 7, per: 'week' })] }); assert.equal(spotsIn(w.lines[0], w), 10); assert.equal(go(book({ orders: [w] })).placed.length, 10);
  const long = order({ first: '2026-12-01', last: '2027-05-29', lines: [line({ n: 180, per: 'order' })] }); const p = go(book({ orders: [long] })); assert.ok(p.placed.length >= 44 && p.placed.length <= 46, String(p.placed.length)); assert.deepEqual(p.short, []);
});
test('what did not air is found, gets one new place in the same hours, and is not promised twice', () => {
  const b = book({ orders: [order({ last: '2026-12-03', lines: [line({ from: 18 * 3600, to: 23 * 3600 })] })] }), p = go(b); const now = Date.UTC(2026, 11, 2, 17); const past = p.placed.filter((x) => x.brk < now); assert.equal(past.length, 4);
  const air: Air = { cover: [[NOW, now]], aired: { [past[0].id]: [startOf(past[0]), 30], [past[1].id]: [startOf(past[1]), 12], [past[2].id]: [startOf(past[2]), 29.4] } }; assert.deepEqual(past.map((x) => verdict(x, air, {}, now)), ['aired', 'short', 'aired', 'missed']);
  const id = (() => { let n = 900; return () => (n++).toString(36); })(); const q = go(b, p.placed, air, now, sched, id); const made = q.placed.filter((x) => x.for); assert.deepEqual(made.map((x) => x.for).sort(), [past[1].id, past[3].id].sort()); assert.deepEqual(q.owed, []);
  for (const x of made) { const h = new Date(x.brk - 5 * H).getUTCHours(); assert.ok(h >= 18 && h < 23); } assert.deepEqual(go(b, q.placed, air, now, sched, id).placed, q.placed);
  // The new one fails too: one more, not two.
  const later = made[0].brk + 2 * H; const again = go(b, q.placed, { cover: [[NOW, later]], aired: Object.fromEntries(q.placed.filter((x) => x.brk < later && x.id !== made[0].id && !past.includes(x)).map((x) => [x.id, [startOf(x), 30] as [number, number]]).concat(Object.entries(air.aired) as any)) }, later, sched, id); assert.equal(again.placed.filter((x) => x.for === made[0].for && x.brk > later).length, 1);
  const ask = { ...b, rules: { ...RULES, again: 'ask' as const } }; const r = go(ask, p.placed, air, now, sched, id); assert.equal(r.owed.length, 2); assert.equal(r.placed.filter((x) => x.for).length, 0);
  assert.equal(go({ ...ask, settled: { [past[1].id]: { how: 'again', at: 0 }, [past[3].id]: { how: 'waived', at: 0 } } }, p.placed, air, now, sched, id).placed.filter((x) => x.for).length, 1);
  assert.equal(progress(b.orders[0], q.placed, air, {}, now).made, 0); assert.equal(verdict(past[3], NO_AIR, {}, now), 'unknown'); assert.equal(verdict(past[3], air, { [past[3].id]: { how: 'aired', at: 0 } }, now), 'missed', 'a person cannot overrule the log');
});
test('the as-run log: two players, a handover, a frozen picture and a crash', () => {
  const l = (o: any) => JSON.stringify(o), k = (n: string) => `b1/ad-${n}@100#0`; const on = (by: string, t: number, key: string, front: boolean) => l({ by, ev: 'on', key, front, utc_ms: t }), off = (by: string, t: number, key: string, front: boolean) => l({ by, ev: 'off', key, front, utc_ms: t }); const A = 'player0:1', B = 'player1:2';
  const both = (t: number, key: string, prev?: string) => [...(prev ? [off(A, t, prev, true), off(B, t, prev, false)] : []), on(A, t, key, true), on(B, t, key, false)];
  assert.deepEqual(airFrom([[...both(1000, k('a')), ...both(31_000, k('b'), k('a')), ...both(61_000, 'fill#0', k('b')), '{"by":"play']]).aired, { a: [1000, 30], b: [31_000, 30] });
  // The front one gets worse half-way: the other takes over, and the spot is whole.
  assert.deepEqual(airFrom([[...both(1000, k('a')), l({ by: A, ev: 'handover', why: 'the other player is in better shape', utc_ms: 11_000 }), off(A, 31_000, k('a'), false), off(B, 31_000, k('a'), true)]]).aired.a, [1000, 30]);
  // Its picture stood still for four seconds before that.
  assert.ok(Math.abs(airFrom([[...both(1000, k('a')), l({ by: A, ev: 'fault', front: true, why: 'no new picture', utc_ms: 7500 }), l({ by: A, ev: 'handover', why: 'the other player is in better shape', utc_ms: 11_000 }), off(B, 31_000, k('a'), true)]]).aired.a[1] - 26) < 0.2);
  // It crashes: the other one is on screen a quarter of a second later.
  assert.ok(airFrom([[...both(1000, k('a')), l({ by: B, ev: 'handover', why: 'the front player went quiet', utc_ms: 11_000 }), l({ by: 'watchdog', ev: 'fault', player: 0, front: 1, why: 'player gone', utc_ms: 11_100 }), on('player0:9', 12_000, k('a'), false), off(B, 31_000, k('a'), true), off('player0:9', 31_000, k('a'), false)]]).aired.a[1] >= 29.7);
  // Both gone for ten seconds: twenty are left.
  const gone = airFrom([[...both(1000, k('a')), l({ by: 'watchdog', ev: 'stopped', utc_ms: 11_000 }), l({ by: 'watchdog', ev: 'watchdog', utc_ms: 21_000 }), ...both(21_000, k('a')), ...both(31_000, 'fill#0', k('a'))]]).aired.a; assert.deepEqual(gone, [1000, 20]);
});

const key = 'Bearer plf_k';
async function desk(f: (ask: (m: string, p: string, body?: any, h?: any) => Promise<{ s: number; j: any }>, t: { now: number; bills: Map<string, any>; db: Map<string, { text: string; v: string; owner: string }>; down: boolean; mails: any[]; secret: string; signs: ReturnType<typeof memorySignStore>; noMail: boolean }) => Promise<void>) {
  const db = new Map<string, { text: string; v: string; owner: string }>(); let v = 1; const t = { now: NOW, bills: new Map<string, any>(), db, down: false, mails: [] as any[], secret: 'test', signs: memorySignStore(), noMail: false }; const pass = (_q: any, _s: any, n: any) => n(); const k = (c: string, i: string) => `${c}/${i}`;
  const store: AdStore = { get: async (c, i) => { if (t.down) throw new Error('down'); return db.get(k(c, i)) ?? null; }, list: async (c, o) => [...db].filter(([x, y]) => x.startsWith(`${c}/`) && y.owner === o).map(([x, y]) => ({ id: x.split('/')[1], ...y })), commit: async (w) => { for (const x of w) { const h = db.get(k(x.coll, x.id)); if (x.was === null ? !!h : x.was !== undefined && h?.v !== x.was) return false; } for (const x of w) db.set(k(x.coll, x.id), { text: x.text, owner: x.owner, v: String(v++) }); return true; } };
  const sg = { store: t.signs, secret: () => t.secret, origin: () => 'https://plajah.test', now: () => t.now }; const app = express(); const ads = createFastAdsRouter({ sign: createSignOffice(sg), origin: sg.origin, mail: async (to, m) => { if (t.noMail) return false; t.mails.push({ to, ...m }); return true; }, limiter: pass, authMiddleware: (q: any, s: any, n: any) => { q.uid = q.headers['x-uid']; return q.uid ? n() : s.status(401).json({}); }, isAdmin: async (q) => q.uid === 'boss', store, schedule: async () => sched, keyOk: async (o, a) => o === 'ch1' && a === key, billing: async (i) => t.bills.get(i) ?? null, now: () => t.now }); app.use(ads.router); app.use(createTelaSignRouter({ ...sg, authMiddleware: pass, optionalUid: async (q) => q.headers['x-uid'] ?? null, onMove: ads.onMove }));
  const s = app.listen(0, '127.0.0.1'); await new Promise((r) => s.once('listening', r)); const at = `http://127.0.0.1:${(s.address() as any).port}/api/fast/`;
  try { await f(async (method, p, body, h = { 'x-uid': 'ch1' }) => { const r = await fetch(p.startsWith('/') ? at.replace('/api/fast/', p) : at + p, { method, headers: { ...h, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, j: await r.json() }; }, t); } finally { s.close(); s.closeAllConnections(); }
}
test('from an order to a paid invoice, with the proof and the books', () => desk(async (ask, t) => {
  assert.equal((await ask('GET', 'ch1/ads', undefined, { 'x-uid': 'other' })).s, 403); assert.equal((await ask('GET', 'ch1/ads/log', undefined, {})).s, 403); assert.equal((await ask('GET', 'ch1/ads', undefined, { 'x-uid': 'boss' })).s, 200);
  const b = book({ orders: [order({ first: '2026-12-01', last: '2026-12-02', agency: { name: 'Big Agency', pct: 15 }, tax: 6 })] }); let d = (await ask('GET', 'ch1/ads')).j; assert.equal(d.rev, 0);
  const saved = await ask('PUT', 'ch1/ads/book', { rev: 0, book: b }); assert.equal(saved.s, 200, JSON.stringify(saved.j)); d = saved.j; assert.equal(d.placed.length, 8); assert.equal((await ask('PUT', 'ch1/ads/book', { rev: 0, book: b })).s, 409);
  t.now = Date.UTC(2026, 11, 1, 5); const log = (await ask('GET', 'ch1/ads/log', undefined, { authorization: key })).j; assert.equal(log.placed.length, 8); assert.equal(log.spots.s1.url, 'https://x/w.mp4'); assert.ok(!JSON.stringify(log).includes('2500'));
  // Everything airs but one, which gets a new place; that one airs too.
  const send = (l: any[], cover: number[][]) => ask('POST', 'ch1/ads/log', { cover, aired: Object.fromEntries(l.map((x: any) => [x[0], [x[2] + x[3] * 1000, 30]])) }, { authorization: key }); const miss = log.placed[2];
  t.now = Date.UTC(2026, 11, 2, 6); assert.equal((await send(log.placed.filter((x: any) => x !== miss && x[2] < t.now), [[NOW, t.now]])).s, 200);
  d = (await ask('GET', 'ch1/ads')).j; const made = d.placed.find((x: any) => x.for === miss[0]); assert.ok(made, 'a new place'); assert.equal(d.placed.length, 9); assert.equal((await ask('POST', 'ch1/ads/invoices', { order: 'o1', period: '2026-12' })).s, 400);
  t.now = made.brk + 26 * H; const l2 = (await ask('GET', 'ch1/ads')).j.placed; await send(l2.filter((x: any) => x.id !== miss[0]).map((x: any) => [x.id, x.spot, x.brk, x.at, x.sec]), [[NOW, t.now]]);
  const two = await Promise.all([1, 2].map(() => ask('POST', 'ch1/ads/invoices', { order: 'o1', period: '2026-12' }))); assert.equal(two.filter((x) => x.s === 200).length, 1, JSON.stringify(two.map((x) => x.j.error)));
  d = (await ask('GET', 'ch1/ads')).j; assert.equal(d.invoices.length, 1); const i = d.invoices[0]; assert.equal(i.runs.length, 8); assert.equal(i.gross, 20_000); assert.equal(i.agency.cents, 3000); assert.equal(i.tax, 1020); assert.equal(i.total, 18_020); assert.ok(!i.runs.some((r: any) => r[0] === miss[0]));
  const pay = (o: any) => ask('POST', `ch1/ads/invoices/${i.id}`, { do: 'pay', ...o }); assert.equal((await pay({ cents: 18_021 })).s, 400); assert.equal((await pay({ cents: 8020, how: 'check', ref: '77', id: 'pay_same1' })).s, 200); assert.equal((await pay({ cents: 8020, how: 'check', ref: '77', id: 'pay_same1' })).j.invoices[0].paid, 8020);
  assert.equal((await ask('POST', `ch1/ads/invoices/${i.id}`, { do: 'void' })).s, 409);
  assert.equal((await ask('POST', `ch1/ads/invoices/${i.id}`, { do: 'billing', billing: 'B1' })).s, 409, 'partly paid'); assert.equal((await pay({ cents: 10_000, how: 'bank transfer' })).s, 200); d = (await ask('GET', 'ch1/ads')).j; assert.equal(d.invoices[0].state, 'paid'); assert.equal(d.entries.length, 3);
  const books = () => booksOf('Test TV', d.ledger, d.entries); assert.equal(verifyChain(books()).ok, true); assert.equal(trialBalance(books()).balanced, true);
  // A bounced check opens it again; then it is written off.
  d = (await ask('POST', `ch1/ads/invoices/${i.id}`, { do: 'back', payment: 'pay_same1' })).j; assert.equal(d.invoices[0].state, 'open'); assert.equal(d.invoices[0].paid, 10_000);
  assert.equal((await ask('POST', 'ch1/ads/close', { through: '2026-12-01' })).s, 200); d = (await ask('POST', `ch1/ads/invoices/${i.id}`, { do: 'lost' })).j; assert.equal(d.invoices[0].state, 'lost'); assert.equal(verifyChain(books()).ok, true); assert.equal(trialBalance(books()).balanced, true);
  assert.equal((await ask('PUT', 'ch1/ads/book', { rev: d.rev, book: { ...d.book, orders: [] } })).s, 400, 'an order that aired stays');
  t.down = true; const no = await ask('PUT', 'ch1/ads/book', { rev: d.rev, book: d.book }); assert.equal(no.s, 503); assert.ok(d.placed.length);
}));
test('a void invoice frees its spots for a new one, and unproven spots wait for a person', () => desk(async (ask, t) => {
  let d = (await ask('PUT', 'ch1/ads/book', { rev: 0, book: book({ orders: [order({ last: '2026-12-01' })] }) })).j; t.now = Date.UTC(2026, 11, 3, 17); d = (await ask('GET', 'ch1/ads')).j; assert.equal((await ask('POST', 'ch1/ads/invoices', { order: 'o1', period: '2026-12' })).s, 400);
  const ids = d.placed.map((p: any) => p.id); d = (await ask('PUT', 'ch1/ads/book', { rev: d.rev, book: { ...d.book, settled: Object.fromEntries(ids.map((x: string, n: number) => [x, { how: n ? 'aired' : 'waived' }])) } })).j; assert.equal(d.book.settled[ids[1]].by, 'ch1');
  d = (await ask('POST', 'ch1/ads/invoices', { order: 'o1', period: '2026-12' })).j; assert.equal(d.invoices[0].total, 7500); assert.equal((await ask('POST', 'ch1/ads/invoices', { order: 'o1', period: '2026-12' })).s, 400);
  await ask('POST', `ch1/ads/invoices/${d.invoices[0].id}`, { do: 'void' }); d = (await ask('POST', 'ch1/ads/invoices', { order: 'o1', period: '2026-12' })).j; assert.deepEqual(d.invoices.map((i: any) => i.no).sort(), ['0001', '0002']); assert.equal(verifyChain(booksOf('x', d.ledger, d.entries)).ok, true); assert.match(affidavitHtml(d.invoices[0], undefined, 'Test TV', TZ), /confirmed by the station by hand/);
}));
test('an invoice paid online is written down once, and cannot be settled a second way', () => desk(async (ask, t) => {
  let d = (await ask('PUT', 'ch1/ads/book', { rev: 0, book: book({ orders: [order({ last: '2026-12-01' })] }) })).j; t.now = Date.UTC(2026, 11, 3, 17); await ask('POST', 'ch1/ads/log', { cover: [[NOW, t.now]], aired: Object.fromEntries(d.placed.map((p: any) => [p.id, [p.brk + p.at * 1000, 30]])) }, { authorization: key });
  d = (await ask('POST', 'ch1/ads/invoices', { order: 'o1', period: '2026-12' })).j; const at = `ch1/ads/invoices/${d.made}`; assert.equal(d.invoices[0].total, 10_000);
  t.bills.set('B2', { entityKey: 'USER:zz', total: 100 }); assert.equal((await ask('POST', at, { do: 'billing', billing: 'B2' })).s, 400); t.bills.set('B1', { entityKey: 'USER:ch1', total: 100, amountPaid: 0, status: 'OPEN' }); assert.equal((await ask('POST', at, { do: 'billing', billing: 'B1' })).s, 200);
  for (const x of [{ do: 'pay', cents: 10_000 }, { do: 'void' }, { do: 'lost' }]) assert.equal((await ask('POST', at, x)).s, 409); t.bills.get('B1').amountPaid = 40; await Promise.all([1, 2, 3].map(() => ask('GET', 'ch1/ads'))); d = (await ask('GET', 'ch1/ads')).j; assert.equal(d.invoices[0].paid, 4000); assert.equal(d.entries.length, 2);
  Object.assign(t.bills.get('B1'), { amountPaid: 100, status: 'PAID' }); d = (await ask('GET', 'ch1/ads')).j; assert.equal(d.invoices[0].state, 'paid'); assert.equal(d.entries.length, 3); assert.equal(verifyChain(booksOf('x', d.ledger, d.entries)).ok, true);
}));
test('players see the sold spots and nothing about who paid what', () => desk(async (ask, t) => {
  const d = (await ask('PUT', 'ch1/ads/book', { rev: 0, book: book({ orders: [order({ first: '2026-11-30', lines: [line({ n: 12 })] })] }) })).j; const r = (await ask('GET', 'ch1/ads/air', undefined, {})).j; const n = Object.keys(r.breaks); assert.ok(n.length); assert.ok(d.placed.some((p: any) => String(p.brk) === n[0])); assert.ok(!/2500|Motor/.test(JSON.stringify(r))); void t;
  const seg = planBreak({ totalSec: 120, hasUpNext: true, spots: [{ url: 'p', title: 'Promo', durSec: 20 }], sold: [{ url: 'a', title: 'A', durSec: 30 }, { url: 'b', title: 'B', durSec: 30 }], rng: () => 0.3 }); assert.deepEqual(seg.filter((s) => s.kind === 'spot').map((s) => s.url).slice(0, 2), ['a', 'b']); assert.equal(seg.reduce((a, s) => a + s.durSec, 0), 120);
}));
test('paper: totals add up, names cannot break the page, a spreadsheet cannot be made to run anything', () => {
  assert.deepEqual(sums({ agency: { name: '', pct: 15 }, tax: 6 }, 333), { agency: 50, net: 283, tax: 17, total: 300 }); assert.ok(csv([['=1+1', 'a"b']]).includes(`'=1+1,"a""b"`));
  const i: any = { no: '1', orderNo: '9', who: '<script>x</script>', name: 'n', period: '2026-12', date: '2026-12-31', due: '2027-01-30', lines: [], runs: [], total: 0, paid: 0, gross: 0, tax: 0 }; assert.ok(!invoiceHtml(i, undefined, 'S').includes('<script>'));
});

test('the playout computer tells about a spot that never came as soon as its time has gone by', async () => {
  const { createServer } = await import('node:http'); const { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, rmSync } = await import('node:fs'); const { join } = await import('node:path'); const { tmpdir } = await import('node:os'); const { Ads } = await import('../tools/playout/ads');
  const dir = mkdtempSync(join(tmpdir(), 'ads-')); const got: any[] = []; mkdirSync(join(dir, 'asrun'));
  const web = createServer((q, s) => { let b = ''; q.on('data', (x) => (b += x)); q.on('end', () => { got.push(JSON.parse(b)); s.setHeader('content-type', 'application/json').end('{"ok":true}'); }); }).listen(0, '127.0.0.1'); await new Promise((r) => web.once('listening', r));
  try {
    const t0 = Date.parse('2027-03-03T15:00:00Z'), log = join(dir, 'asrun', '2027-03-03.jsonl'); const line = (ms: number, key: string, ev = 'on') => appendFileSync(log, `${JSON.stringify({ by: 'player0:1', ev, front: true, key, utc_ms: t0 + ms })}\n`);
    writeFileSync(join(dir, 'ads.json'), JSON.stringify({ at: t0, spots: {}, placed: [['a', 's', t0 + 600_000, 0, 30]] }));
    const ads = new Ads(dir, (n, b) => { writeFileSync(join(dir, n), b); return true; }, 'x.plf_test', `http://127.0.0.1:${(web.address() as any).port}`);
    line(0, 'film@1#0'); await ads.tell(t0 + 40_000); assert.equal(got.length, 1);
    line(300_000, 'film2@2#0'); await ads.tell(t0 + 340_000); assert.equal(got.length, 1, 'nothing new, nothing sent');
    line(660_000, 'film3@3#0'); await ads.tell(t0 + 700_000); assert.equal(got.length, 2, 'its time is over and it did not come'); assert.deepEqual(got[1].aired, {}); assert.ok(got[1].cover[0][1] >= t0 + 630_000);
    line(700_000, 'film4@4#0'); await ads.tell(t0 + 740_000); assert.equal(got.length, 2, 'said once');
  } finally { web.close(); web.closeAllConnections(); rmSync(dir, { recursive: true, force: true }); }
});

test('the site reads a channel’s schedule whole: the short way loses what is inside a slot, and with it every break', async () => {
  const { readFileSync } = await import('node:fs'); const s = readFileSync(new URL('../server.ts', import.meta.url), 'utf8');
  assert.match(s, /scheduleFor = async [^\n]*firestoreGetDeep\('fast_channel_schedules'/); assert.doesNotMatch(s, /firestoreRead\('fast_channel_schedules'/);
});

/** What a signer's browser does with the link. */
const signer = (ask: any, url: string, h: any = {}) => { const q = new URL(url).searchParams; const at = `/api/tela/sign/envelopes/${q.get('env')}`, who = { s: q.get('s'), t: q.get('t') }; return {
  view: () => ask('GET', `${at}/signer?s=${who.s}&t=${who.t}`, undefined, h), act: (what: string, b: any = {}) => ask('POST', `${at}/${what}`, { ...who, ...b }, h),
  sign: async () => { await ask('POST', `${at}/consent`, who, h); await ask('POST', `${at}/field`, { ...who, fieldId: 'sign', value: { method: 'typed', data: 'Dana Reed' } }, h); return ask('POST', `${at}/finish`, who, h); } }; };

test('an order is signed online: by link, once, and a change afterwards shows', () => desk(async (ask, t) => {
  const b = book({ seller: { name: 'Test TV', email: 'ads@test.tv' }, orders: [order({ state: 'draft', name: 'Divorce lawyers: last will' })] }); let d = (await ask('PUT', 'ch1/ads/book', { rev: 0, book: b })).j; const say = (o: any, h?: any) => ask('POST', 'ch1/ads/sign', { kind: 'order', ref: 'o1', name: 'Dana Reed', title: 'Owner', email: 'Dana@Example.com', do: 'send', ...o }, h);
  assert.equal((await say({}, { 'x-uid': 'other' })).s, 403); assert.equal((await say({ email: 'x' })).s, 400); assert.equal((await say({ ref: 'nope' })).s, 404); t.secret = ''; assert.equal((await say({})).s, 503); assert.equal((await ask('GET', 'ch1/ads')).j.signing, false); t.secret = 'test';
  const both = await Promise.all([say({}), say({})]); assert.equal(both.filter((x) => x.s === 200).length, 1, JSON.stringify(both.map((x) => x.j.error))); assert.equal(t.mails.length, 1); assert.equal(t.mails[0].to, 'dana@example.com'); assert.ok(!('link' in both.find((x) => x.s === 200)!.j), 'the station does not get the link when the email left');
  const p = signer(ask, t.mails[0].ctaUrl); const seen = (await p.view()).j; assert.match(seen.body.text, /4 a day, every day, any time/); assert.match(seen.body.text, /Total if every spot airs: \$1,400\.00/); assert.match(seen.body.text, /Signed for Motor City Cars by Dana Reed, Owner/); assert.equal((await p.act('finish')).s, 409);
  d = (await ask('GET', 'ch1/ads')).j; assert.equal(d.signs[0].state, 'sent'); assert.ok(d.signs[0].opened); assert.equal(d.signs[0].changed, false); assert.equal((await say({})).s, 409); assert.equal((await say({ do: 'again' })).s, 429); assert.equal((await ask('GET', 'ch1/ads/signed/order/o1')).s, 404);
  assert.equal((await p.sign()).j.status, 'completed'); await new Promise((r) => setTimeout(r, 60)); assert.deepEqual(t.mails.slice(1).map((m) => m.to), ['dana@example.com', 'ads@test.tv']);
  d = (await ask('GET', 'ch1/ads')).j; assert.equal(d.signs[0].state, 'signed'); assert.equal((await say({})).s, 409); const copy = (await ask('GET', 'ch1/ads/signed/order/o1')).j; assert.equal(copy.text, seen.body.text); assert.equal(copy.marks[0].mark.data, 'Dana Reed'); assert.equal((await ask('GET', `/api/tela/sign/verify/${copy.finalHash}`)).j.auditIntact, true);
  // Another price: what was signed stays, and it can be asked for again.
  d = (await ask('PUT', 'ch1/ads/book', { rev: d.rev, book: { ...d.book, orders: [{ ...d.book.orders[0], state: 'on', lines: [line({ cents: 3000 })] }] } })).j; assert.equal(d.signs[0].changed, true); d = (await say({})).j; assert.equal(d.signs[0].state, 'sent'); assert.equal(d.signs[0].old.length, 1);
  // Stopped while it is out: the link stops working.
  const two = signer(ask, t.mails[t.mails.length - 1].ctaUrl); d = (await ask('PUT', 'ch1/ads/book', { rev: d.rev, book: { ...d.book, orders: [{ ...d.book.orders[0], state: 'stopped' }] } })).j; assert.equal(d.signs[0].state, 'stopped'); assert.equal((await two.sign()).s, 409);
}));

test('an affidavit is signed from the station’s own account, declined with a reason, and gone with a void invoice', () => desk(async (ask, t) => {
  const b = book({ orders: [order({ first: '2026-12-01', last: '2026-12-02' })] }); await ask('PUT', 'ch1/ads/book', { rev: 0, book: b }); t.now = Date.UTC(2026, 11, 3, 18); let d = (await ask('GET', 'ch1/ads')).j;
  await ask('POST', 'ch1/ads/log', { cover: [[NOW, t.now]], aired: Object.fromEntries(d.placed.map((x: any) => [x.id, [startOf(x), 30]])) }, { authorization: key }); d = (await ask('POST', 'ch1/ads/invoices', { order: 'o1', period: '2026-12' })).j; let i = d.invoices[0]; assert.ok(i, JSON.stringify(d.error));
  const say = (o: any, h?: any) => ask('POST', 'ch1/ads/sign', { kind: 'affidavit', ref: i.id, name: 'Dana Reed', title: 'Manager', email: 'me@test.tv', do: 'send', ...o }, h);
  t.noMail = true; d = (await say({})).j; assert.equal(d.mailed, false); assert.ok(d.link); const p = signer(ask, d.link); assert.equal((await p.act('decline', { reason: 'Wrong day' })).s, 200); await new Promise((r) => setTimeout(r, 40)); d = (await ask('GET', 'ch1/ads')).j; assert.equal(d.signs[0].state, 'declined'); assert.equal(d.signs[0].why, 'Wrong day');
  // Void while it is out: nobody can sign for an invoice that is gone. The next invoice for the same airings gets its own.
  const out = (await say({})).j; d = (await ask('POST', `ch1/ads/invoices/${i.id}`, { do: 'void' })).j; assert.equal(d.signs.find((x: any) => x.ref === i.id).state, 'stopped'); assert.equal((await signer(ask, out.link).sign()).s, 409); assert.equal((await say({})).s, 409);
  d = (await ask('POST', 'ch1/ads/invoices', { order: 'o1', period: '2026-12' })).j; i = d.invoices.find((x: any) => x.state === 'open');
  d = (await say({ here: true })).j; assert.ok(d.link); assert.equal((await signer(ask, d.link, { 'x-uid': 'other' }).view()).s, 401, 'only the account it is for'); assert.equal((await say({ do: 'again' }, { 'x-uid': 'boss' })).s, 403);
  const me = signer(ask, d.link, { 'x-uid': 'ch1' }); const text = (await me.view()).j.body.text; assert.equal((text.match(/Winter 30, 30\.0 s/g) ?? []).length, 8); assert.match(text, /Signed for Test TV by Dana Reed, Manager/);
  assert.equal((await me.sign()).j.status, 'completed'); assert.equal((await say({})).s, 409); const copy = (await ask('GET', `ch1/ads/signed/affidavit/${i.id}`)).j; assert.equal(copy.text, text);
  const id = [...t.signs.rows].find(([, x]) => JSON.parse(x).status === 'completed')![0]; const e = JSON.parse(t.signs.rows.get(id)!); e.body.text = e.body.text.replace('30.0', '60.0'); t.signs.rows.set(id, JSON.stringify(e)); assert.equal((await ask('GET', `ch1/ads/signed/affidavit/${i.id}`)).s, 409, 'a copy somebody changed is not handed out');
  // Tela Sign's own door: an envelope somebody else makes with this reference changes nothing here.
  const f = (await ask('POST', '/api/tela/sign/envelopes', { title: 'x', docText: 'x', ref: `ads:ch1~affidavit~${i.id}`, signers: [{ id: 'signer', name: 'M', email: 'm@x.co' }], fields: [{ id: 'sign', signerId: 'signer', type: 'signature', page: 1, x: 1, y: 1, w: 9, h: 9 }] })).s; assert.ok([201, 500].includes(f)); assert.equal((await ask('GET', 'ch1/ads')).j.signs.find((x: any) => x.ref === i.id).state, 'signed');
}));

test('a long affidavit is parted into pages, every airing once, and its signed paper is safe to print', () => {
  const runs = Array.from({ length: 252 }, (_, n) => [`p${n}`, Date.UTC(2026, 11, 1, 5) + n * H, 30, `Winter sale number ${n}`, 'CKTN0001H', n % 9 ? 0 : 1]) as any; const text = affidavitText({ no: '0001', who: '<b>x</b>', name: 'Winter', orderNo: '1001', runs } as any, { name: 'Test TV' }, 'x', TZ, { name: 'Dana', email: 'd@x.co' });
  const pages = text.split('\f'); for (const p of pages) assert.ok(p.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 58)), 0) <= 22, p); assert.ok(pages.at(-1)!.split('\n').length <= 15); for (let n = 0; n < 252; n++) assert.equal(text.split(`Winter sale number ${n},`).length, 2); assert.match(text, /Times marked \*/); assert.equal(paged(['a'], ['b']), 'a\nb');
  const h = signedHtml({ text, title: 't', docHash: 'h', origin: 'https://x', marks: [{ name: '<i>', at: 1, mark: { method: 'drawn', data: 'M0 0"/><script>', at: 1 } }] }); assert.ok(!/<b>x|<script>|<i>/.test(h));
});
