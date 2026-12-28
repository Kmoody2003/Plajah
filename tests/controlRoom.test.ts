import test from 'node:test';
import assert from 'node:assert/strict';
import { count, effectText, fillFor, headline, lastId, firstId, needs, programmes, span, logText, type Entry, type State } from '../services/playout/controlRoom';
import { buildRundown, comingAirings, keepAired, PLAYOUT_EPOCH, type Rundown } from '../services/fast/playoutRundown';

const T = 1_800_000_000_000, M = 60_000;
const e = (id: string | null, title: string, a: number, b: number | null, x: Partial<Entry> = {}): Entry => ({ key: `${id ?? 'gap'}@${a}`, since: T + a * M, from: T + a * M, to: b == null ? null : T + b * M, late: 0, ...(id ? { id, title, check: 'ok' as const } : {}), ...x });
const p = { up: true, ready: true, good: true, beat: 5, heals: 0 };
const st = (list: Entry[], x: Partial<State> = {}): State => ({ now: T + 5 * M, name: 'C', rev: 0, hz: 60, showing: 'item', front: 0, players: [p, p], watchdog: true, restarts: 0, sound: true, peak: 0.2, list, edits: [], undo: null, settled: true, filler: 'ok', broken: null, ends: null, log: [], ...x });
const film = [e('a0', 'White Zombie', 0, 25), e(null, '', 25, 27, { why: 'break' }), e('a1', 'White Zombie', 27, 50), e(null, '', 50, 90, { why: 'no file', planned: 'The Housemaid' }), e('b', 'Nosferatu', 90, 180)];

test('a film with its breaks is one programme, and a hole is not a break', () => {
  const ps = programmes(film); assert.deepEqual(ps.map((x) => `${x.kind} ${x.title} ${(x.since - T) / M}-${(x.to - T) / M}`), ['programme White Zombie 0-50', 'hole The Housemaid 50-90', 'programme Nosferatu 90-180']);
  assert.equal(firstId(ps[0]), 'a0'); assert.equal(lastId(ps[0]), 'a1');
  assert.equal(programmes([e('a', 'X', 0, 5), e('n', 'News', 5, 6, { extra: true }), e('a', 'X', 6, 10)]).length, 3);
});
test('the top line says by when, and only what matters', () => {
  assert.equal(headline(st(film)).tone, 'act'); assert.match(headline(st(film)).sub, /Housemaid has no file on the playout disk.*Filler covers 40 min/);
  const clean = st([film[0], film[1], film[2], e('b', 'Nosferatu', 50, 180)]); assert.deepEqual(needs(clean), []); assert.equal(headline(clean).text, 'Nothing needs you'); assert.match(headline(clean).sub, /3 h|2 h 55 min/);
  // A player restarting is no reason to call anybody.
  const one = st(clean.list, { players: [p, { ...p, up: false }] }); assert.equal(needs(one)[0].level, 'watch'); assert.equal(headline(one).tone, 'good');
  assert.equal(headline(st(film, { players: [{ ...p, up: false }, { ...p, ready: false }] })).tone, 'now');
  // Not checked yet is not the same as fine.
  assert.match(headline(st([e('b', 'Nosferatu', 0, 180, { check: 'waiting' })])).sub, /Still checking 1/);
});
test('held, missing, short, and running out are all found', () => {
  assert.equal(needs(st([e('a', 'X', 0, 4), e(null, '', 4, null, { held: true })]))[0].title, 'The channel is held');
  assert.match(needs(st([e('a', 'X', 0, 9), e('b', 'Y', 9, 20, { check: 'missing' })]))[0].title, /Y is missing/);
  assert.match(needs(st([e('a', 'X', 0, 9), e('b', 'Y', 9, 20, { check: 'short', short: 300 })]))[0].title, /Y ends 5 min early/);
  assert.equal(needs(st([e('a', 'X', 0, 60)], { ends: T + 60 * M })).at(-1)?.key, 'ends');
});
test('buttons say what they do', () => {
  const base = { rev: 1, at: T, next: null, late: 0, early: 0, back: null, gone: [], filler: [] };
  assert.equal(effectText({ ...base, do: 'go', title: '', then: film[4], early: 40 * M, filler: [{ since: T, to: T + 10 * M, held: false }] }).startsWith('Nosferatu starts 40 min early. Filler covers 10 min from'), true);
  assert.match(effectText({ ...base, do: 'insert', title: 'News', then: null, late: 5 * M, back: T }), /up to 5 min late and is back on time by/);
  assert.match(effectText({ ...base, do: 'insert', title: 'A and 1 more', then: null }), /A and 1 more go in\. Nothing else moves/);
  assert.match(effectText({ ...base, do: 'hold', title: '', then: null, filler: [{ since: T, to: null, held: true }] }, 'X'), /When X ends at .*filler plays until you let it go on/);
});
test('a hole is filled closely, with nothing that is on today', () => {
  const m = (id: string, min: number, check: any = 'ok') => ({ id, title: id, seconds: min * 60, check, thumb: null });
  assert.deepEqual(fillFor(100 * M, [m('long', 120), m('today', 100), m('bad', 100, 'broken'), m('a', 70), m('b', 30), m('c', 95)], new Set(['today'])).map((x) => x.id), ['a', 'b']);
  assert.deepEqual(fillFor(5 * M, [m('a', 70)], new Set()), []);
});
test('times read well', () => { assert.equal(count(3_727_000), '1:02:07'); assert.equal(count(61_000), '1:01'); assert.equal(count(-5), '0:00'); assert.equal(span(8_100_000), '2 h 15 min'); assert.equal(span(45_000), '45 s'); });
test('the log is for people', () => { assert.equal(logText({ utc_ms: 0, by: 'x', ev: 'on', key: 'fill#0' })?.text, 'Filler on air'); assert.equal(logText({ utc_ms: 0, by: 'x', ev: 'rundown' }), null); assert.equal(logText({ utc_ms: 0, by: 'l', ev: 'operator', do: 'go', title: 'Nosferatu', who: 'Ana' })?.text, 'Ana: Skipped to Nosferatu'); });
test('a rewritten list keeps the past while an operator change counts from it', () => {
  const r = (ats: number[], tag: string): Rundown => ({ rate: [50, 1], begins: PLAYOUT_EPOCH, repeat: false, filler: null, items: ats.map((at) => ({ id: `${tag}${at}`, title: '', path: '', start: 0, frames: 50, at })) });
  assert.deepEqual(keepAired(r([0, 10, 20, 30, 40], 'o'), r([20, 30, 40, 50], 'n'), 15, 32).map((i) => i.id), ['o10', 'o20', 'o30', 'n40', 'n50']);
  assert.equal(keepAired({ ...r([0], 'o'), begins: 1 }, r([20], 'n'), 0, 30).length, 1);
});

const files = (x: Partial<NonNullable<State['files']>> = {}): State['files'] => ({ at: T + 5 * M, disk: { used: 4e9, limit: 1e10, free: 1e11, files: 3 }, rate: 1e8, moving: null, queue: [], no_room: [], clear: [], clearing: false, hold: null, ahead_hours: 36, keep_hours: 168, ...x });
test('a film on its way needs nobody, until it will not make it', () => {
  const list = [e('a', 'X', 0, 60), e('b', 'Y', 60, 120, { check: 'coming' })]; const q = { id: 'b', title: 'Y', airs: T + 60 * M, size: 1e9, ready: T + 20 * M };
  const fine = st(list, { files: files({ queue: [q] }) }); assert.deepEqual(needs(fine), []); assert.match(headline(fine).sub, /One programme is still on the way from storage/);
  const late = needs(st(list, { files: files({ queue: [{ ...q, ready: T + 70 * M }] }) })); assert.equal(late[0].level, 'act'); assert.match(late[0].title, /Y arrives too late/); assert.equal(late[0].about?.title, 'Y');
  assert.match(needs(st(list, { files: files({ queue: [{ ...q, why: 'it is not in storage' }] }) }))[0].title, /Y cannot be brought in/);
  assert.match(needs(st(list, { files: files({ no_room: [q] }) }))[0].title, /no room for Y/);
  assert.match(needs(st(list, { files: { ...files()!, broken: 'The playout disk cannot be reached' } }))[0].title, /not being brought in/);
  // Something somebody asked for, with no time on air, is never late.
  assert.deepEqual(needs(st(list, { files: files({ queue: [{ ...q, airs: null }] }) })), []);
});
test('the mover hears of every airing for days ahead, breaks and unknown films aside', () => {
  const day = Date.UTC(2026, 11, 27); const slot = (id: string, videoId: string, n: number) => ({ id, type: 'VIDEO', order: n, videoId, videoUrl: `https://x/${videoId}.mp4`, videoTitle: videoId, videoDurationSeconds: 3600 });
  const s: any = { slots: [slot('1', 'a', 0), { id: 'ad', type: 'AD_BREAK', order: 1, adDurationSeconds: 120 }, slot('2', 'nope', 2), slot('3', 'b', 3)], timezone: 'UTC', midnightAnchored: true };
  const c = comingAirings(s, day, day + 3 * 86_400_000, (_, x) => (x.videoId === 'nope' ? null : x.videoId!));
  assert.ok(c.length >= 6); assert.deepEqual([...new Set(c.map((x) => x[0]))].sort(), ['a', 'b']); assert.ok(c.every((x, i) => !i || x[1] >= c[i - 1][1])); assert.ok(c.at(-1)![1] > day + 2 * 86_400_000);
  // And the rundown can name a file that is not here yet.
  assert.equal(buildRundown(s, { fromMs: day, hours: 1, file: () => ({ path: 'D:/air/a.mp4', seconds: 3600 }) }).rundown.items[0].path, 'D:/air/a.mp4');
});
