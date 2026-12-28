import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HORROR_CLASSICS_ADS as ADS, HORROR_CLASSICS_CHANNEL_ID as CH, HORROR_CLASSICS_PD_POOL as POOL, HORROR_CLASSICS_TIMEZONE as TZ, HORROR_CLASSICS_WITHDRAWN as GONE } from '../data/horrorClassicsChannel';
import { filmClearanceFor } from '../data/filmRights';
import { addDays, airedSec, airingTimes, daySeconds, decideWinnerAmong, layoutDay, reservedSecFor, scheduleRoundId, weekdayOf, withoutFilms, zonedDateKey, type VoteAwareSlot, type VoteOption } from '../services/fast/voteSchedule';
import { runFastVoteTick } from '../routes/fastVote';

const film = (videoId: string, durationSec: number, extra = {}): VoteOption => ({ videoId, title: videoId, videoUrl: `https://x/${videoId}.m3u8`, durationSec, ...extra });
const OLD = [...POOL, film('Horror_Express', 5286.86), film('TheGhoul', 4127.33), film('kofa-the-housemaid-1960', 6664.49, { commercialFree: true })];
const has = (d: VoteAwareSlot[]) => d.some(s => GONE.has(s.videoId ?? ''));
const starts = (d: VoteAwareSlot[]) => { let t = 0; return new Map(d.map(s => { const at = t; t += daySeconds([s]); return [s.id, at]; })); };
const START = 21 * 3600;
const oldDay = (dateKey: string, roundId: string, airing: VoteOption, pending: boolean) => layoutDay({ dateKey, channelId: CH, pool: OLD, ads: ADS, minFillSec: 0, vote: { roundId, startSec: START, reservedSec: reservedSecFor(OLD.slice(-4), ADS), airing, pending } });

test('every film in the pool may air in the US', () => {
  assert.equal(POOL.length, 10);
  for (const p of POOL) { assert.ok(!GONE.has(p.videoId)); assert.ok(['CLEAR', 'CAUTION'].includes(filmClearanceFor({ identifier: p.videoId, year: p.year }).level), p.videoId); }
});

test('days already laid out lose the films and nothing else moves', () => {
  let hit = 0;
  for (let n = 0; n < 60; n++) for (const pending of [true, false]) {
    const key = addDays('2026-12-27', n), day = oldDay(key, 'r', OLD[OLD.length - 1 - (n % 3)], pending);
    if (has(day)) hit++;
    const next = withoutFilms(day, GONE, POOL, ADS, key);
    assert.ok(!has(next), key); assert.equal(daySeconds(next), 86400);
    const was = starts(day), now = starts(next);
    for (const [id, at] of now) if (was.has(id) && !id.startsWith('vote_')) assert.equal(at, was.get(id), id);
    const first = next.find(s => s.voteRoundId === 'r')!; assert.equal(now.get(first.id), START, 'the vote still starts at 9 PM');
    assert.ok(next.some(s => s.voteRoundId === 'r' && s.type === 'PUBLIC_DOMAIN'));
    if (!pending) assert.ok(!next.some(s => s.voteRoundId === 'r' && s.bugLabel === 'FAN PICK'));
    assert.equal(new Set(next.map(s => s.id)).size, next.length, 'ids stay unique');
  }
  assert.equal(hit, 120);
});

test('a withdrawn film cannot win', () => {
  const o = ['a', 'Horror_Express', 'b'].map(id => ({ label: id, programme: film(id, 100) }));
  assert.equal(decideWinnerAmong(o, [1, 9, 3], [], 's', GONE)!.winnerIdx, 2);
  for (let i = 0; i < 40; i++) assert.notEqual(decideWinnerAmong(o, [0, 0, 0], [], `s${i}`, GONE)!.winnerIdx, 1);
  assert.equal(decideWinnerAmong(o.slice(1, 2), [4], [], 's', GONE), null);
});

test('the server clears a saved week and an open vote in one pass, then leaves them alone', async () => {
  const now = Date.now(), today = zonedDateKey(now, TZ), db: Record<string, any> = {};
  const weeklySlots: any = {}, weeklyBuiltFor: any = {};
  for (let i = 0; i < 7; i++) { const k = addDays(today, i), wd = String(weekdayOf(k)); weeklySlots[wd] = oldDay(k, scheduleRoundId(CH, 'nightly_9pm', k), OLD[OLD.length - 1], true); weeklyBuiltFor[wd] = k; }
  db[`fast_channel_schedules/${CH}`] = { weeklySlots, weeklyBuiltFor, layoutVersion: 3 };
  const k = addDays(today, 1), id = scheduleRoundId(CH, 'nightly_9pm', k), choices = [OLD[0], ...OLD.slice(-3)];
  const times = airingTimes({ id: 'nightly_9pm', localTime: '21:00', cutoffMinutes: 60, opensHoursBefore: 23 } as any, k, TZ);
  db[`livePolls/${id}`] = { roomId: 'halloween_vault', kind: 'SCHEDULE', options: choices.map(c => ({ label: c.title, programme: c })), counts: { 1: 5 }, status: 'OPEN', active: true, closesAtMs: times.closesAtMs, schedule: { channelId: CH, slotId: 'nightly_9pm', date: k, timezone: TZ, reservedSec: reservedSecFor(choices, ADS), ...times } };
  let writes = 0;
  const deps: any = {
    read: async (c: string, i: string) => structuredClone(db[`${c}/${i}`] ?? null),
    patch: async (c: string, i: string, f: any) => { if (c === 'fast_channel_schedules') writes++; db[`${c}/${i}`] = { ...db[`${c}/${i}`], ...structuredClone(f) }; return true; },
    createOnce: async (c: string, i: string, d: any) => (db[`${c}/${i}`] ? 'exists' : (db[`${c}/${i}`] = structuredClone(d), 'created')),
    query: async () => [], firestoreAuthHeaders: async () => ({}),
  };
  await runFastVoteTick(deps, { force: true });
  const saved = db[`fast_channel_schedules/${CH}`];
  for (const d of [saved.slots, ...Object.values(saved.weeklySlots)] as VoteAwareSlot[][]) { assert.ok(!has(d)); assert.equal(daySeconds(d), 86400); }
  assert.equal(writes, 1);
  await runFastVoteTick(deps, { force: true });
  assert.ok(writes <= 2); const w = writes;
  await runFastVoteTick(deps, { force: true }); assert.equal(writes, w, 'settles');
  assert.ok(airedSec(POOL[0], ADS) > 0);
});
