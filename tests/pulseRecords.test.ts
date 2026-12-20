// Pulse 8.3 records: real songs between generative songs, the render windows for Studio prints.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { planSet, pulseRecordsFrom, setPulseRecordsFrom } from '../services/pulse/schedule';
import { allRecords, pickRecord, recordHostLine, RECORD_SHARE } from '../services/pulse/repertoire';
import { songWindow } from '../services/pulse/remix';

const H = 3_600_000;
const CUT = pulseRecordsFrom();

describe('Pulse 8.3 — records in the hour', () => {
  it('leaves hours before the cutover exactly as they were (saved songs keep their hour + index)', () => {
    for (let h = 1; h <= 6; h++) assert.equal(planSet(CUT - h * H).tracks.some((t) => t.record), false);
  });

  it('fills every hour to 3600 s with records near the 40 % share, never two in a row, closing on a generative song', () => {
    for (let h = 0; h < 48; h++) {
      const set = planSet(CUT + h * H);
      assert.ok(Math.abs(set.totalSec - 3600) < 0.5, `hour ${h} sums to ${set.totalSec}`);
      const recSec = set.tracks.filter((t) => t.record).reduce((a, t) => a + t.durationSec, 0);
      assert.ok(recSec / 3600 > 0.28 && recSec / 3600 <= RECORD_SHARE + 0.06, `hour ${h} record share ${(recSec / 3600).toFixed(2)}`);
      set.tracks.forEach((t, i) => { if (t.record) assert.ok(!set.tracks[i + 1]?.record, `hour ${h}: two records in a row`); });
      assert.ok(!set.tracks[set.tracks.length - 1].record, `hour ${h} must close on a generative song`);
      set.tracks.forEach((t, i) => assert.equal(t.index, i));
    }
  });

  it('never repeats a record, or a take of the same song, within an hour or in the next hour', () => {
    let prev = new Set<string>();
    for (let h = 0; h < 48; h++) {
      const recs = planSet(CUT + h * H).tracks.flatMap((t) => (t.record ? [t.record] : []));
      const fams = recs.map((r) => r.family);
      assert.equal(new Set(fams).size, fams.length, `hour ${h} repeats a song`);
      for (const f of fams) assert.ok(!prev.has(f), `hour ${h} repeats ${f} from the hour before`);
      prev = new Set(fams);
    }
  });

  it('is the same schedule on every device (pure function of the hour)', () => {
    const a = planSet(CUT + 5 * H).tracks.map((t) => t.record?.id ?? t.seed);
    const b = planSet(CUT + 5 * H + 1234).tracks.map((t) => t.record?.id ?? t.seed);
    assert.deepEqual(a, b);
  });

  it('a record slot is not a Pulse song: no remix or vote window', () => {
    const set = planSet(CUT + 2 * H);
    const i = set.tracks.findIndex((t) => t.record);
    assert.ok(i >= 0);
    assert.equal(songWindow(CUT + 2 * H, i), null);
    const g = set.tracks.findIndex((t) => !t.record);
    assert.ok(songWindow(CUT + 2 * H, g));
  });

  it('can turn records off (tests and labs)', () => {
    setPulseRecordsFrom(null);
    try {
      assert.equal(planSet(CUT + 3 * H).tracks.some((t) => t.record), false);
    } finally {
      setPulseRecordsFrom(CUT);
    }
  });
});

describe('Pulse 8.3 — the repertoire', () => {
  it('holds the game soundtracks as Plajah Chora exclusives with real lengths', () => {
    const recs = allRecords();
    assert.ok(recs.length >= 40);
    for (const r of recs) {
      assert.ok(r.exclusive && (r.source === 'apex' || r.source === 'vesselbound'));
      assert.ok(r.url.startsWith('/games/'));
      assert.ok(r.durationSec > 60 && r.energy >= 0.33 && r.energy <= 1);
    }
  });

  it('picks a record that fits the energy, skips what is used, and respects the time left', () => {
    const pool = allRecords();
    const base = { pool, dateKey: '2026-12-21', daySlot: 3, bpmBand: [120, 130] as [number, number], avoid: new Set<string>(), maxSec: 400 };
    const hot = pickRecord({ ...base, targetEnergy: 0.85 })!;
    const calm = pickRecord({ ...base, targetEnergy: 0.4 })!;
    assert.ok(hot.energy > calm.energy, `${hot.title} ${hot.energy} vs ${calm.title} ${calm.energy}`);
    const again = pickRecord({ ...base, targetEnergy: 0.85, avoid: new Set([hot.id, hot.family]) })!;
    assert.notEqual(again.family, hot.family);
    assert.equal(pickRecord({ ...base, targetEnergy: 0.6, maxSec: 50 }), null);
  });

  it("the host's line is facts only: title, game, and the exclusive", () => {
    const r = allRecords().find((x) => x.source === 'apex')!;
    const before = recordHostLine(r, 'up-next', 'VYRA');
    const after = recordHostLine(r, 'just-heard', 'Nova Sinclair');
    for (const l of [before, after]) {
      assert.ok(l.includes(r.title) && l.includes('Plajah Motorsport Apex') && l.includes('Plajah Chora exclusive'));
    }
  });
});
