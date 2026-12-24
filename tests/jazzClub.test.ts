// Blue Lantern's rooms and who is on camera: npx tsx --test tests/jazzClub.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { CLUB_EMITTERS, CLUB_LM, buildClubKit, type ClubMat } from '../services/jazz/club/clubKit';
import { CLUB_VENUES } from '../services/jazz/club/clubVenues';
import { AT_REST, ON_CAMERA, TuneParts } from '../services/jazz/club/clubParts';
import type { OpusNoteEvent } from '../services/opus/types';

const rooms = Object.values(CLUB_VENUES);

for (const spec of rooms) {
  const kit = buildClubKit(spec), names = Object.keys(kit.mats) as ClubMat[];
  test(`${spec.id}: every triangle faces the way its normal says, and nothing is broken`, () => {
    for (const n of names) {
      const k = kit.mats[n];
      for (const v of k.pos) assert.ok(Number.isFinite(v), `${n} position`);
      for (const v of k.nor) assert.ok(Number.isFinite(v), `${n} normal`);
      assert.equal(k.pos.length / 3, k.luv.length / 2); assert.equal(k.pos.length / 3, k.uv.length / 2);
      for (let i = 0; i < k.idx.length; i += 3) {
        const p = [0, 1, 2].map((j) => k.pos.slice(k.idx[i + j] * 3, k.idx[i + j] * 3 + 3)), u = p[1].map((v, a) => v - p[0][a]), w = p[2].map((v, a) => v - p[0][a]);
        const c = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], q = k.idx[i] * 3;
        if (Math.hypot(...c) < 1e-9) continue;
        assert.ok(c[0] * k.nor[q] + c[1] * k.nor[q + 1] + c[2] * k.nor[q + 2] > 0, `${n} triangle ${i / 3}`);
      }
    }
  });
  test(`${spec.id}: the room is closed and stays inside its walls`, () => {
    const b = kit.layout.bounds;
    for (const n of names) { const p = kit.mats[n].pos; for (let i = 0; i < p.length; i += 3) assert.ok(Math.abs(p[i]) <= b.xHalf + 1e-3 && p[i + 1] >= -1e-3 && p[i + 1] <= b.height + 1e-3 && p[i + 2] >= b.zBack - 1e-3 && p[i + 2] <= b.zFront + 1e-3, `${n} at ${p.slice(i, i + 3)}`); }
    assert.ok(Math.abs(kit.layout.entrance.x) < b.xHalf - 1 && kit.layout.entrance.z < b.zFront, 'the street doors open into the room');
  });
  test(`${spec.id}: the light map fits, and lit surfaces take none of it`, () => {
    assert.ok(kit.rows <= CLUB_LM, `${kit.rows} rows`);
    for (const n of names) { const l = kit.mats[n].luv, em = CLUB_EMITTERS.includes(n); for (let i = 0; i < l.length; i += 2) assert.ok(em ? l[i] === 0 : l[i] > 0 && l[i] < 1 && l[i + 1] > 0 && l[i + 1] * CLUB_LM < kit.rows, `${n} light-map place`); }
  });
  test(`${spec.id}: the light was baked from this geometry (tools/club: export, bake, pack)`, { skip: !existsSync(new URL(`../public/venues/blue-lantern/${spec.id}/room.json`, import.meta.url)) }, () => {
    const j = JSON.parse(readFileSync(new URL(`../public/venues/blue-lantern/${spec.id}/room.json`, import.meta.url), 'utf8'));
    assert.equal(kit.hash, j.hash); assert.ok(kit.rows <= j.rows);
  });
  test(`${spec.id}: the house has somewhere to sit and room to walk`, () => {
    const L = kit.layout;
    assert.ok(L.chairs.length >= 12 && L.patrons.length >= 6);
    for (const t of L.tableSpots) assert.ok(Math.hypot(t[0] - L.entrance.x, t[2] - L.entrance.z) > 1, 'no table in the doorway');
  });
}

test('a player is on camera only while they have a part, and rests between parts', () => {
  const ev = (rig: string, at: number, holdSec: number): OpusNoteEvent => ({ at, rig, note: 60, velocity: 0.5, holdSec, role: 'melody', movementIndex: 0 } as unknown as OpusNoteEvent);
  // a trumpet plays bars at 0-4 s and from 20 s; the piano plays throughout
  const events = [ev('jzTrumpet', 0, 1), ev('jzTrumpet', 1, 3), ev('jzTrumpet', 20, 2), ...Array.from({ length: 30 }, (_, i) => ev('jzPiano', i, 0.9))];
  const p = new TuneParts(events), tp = 'jzTrumpet' as never, pn = 'jzPiano' as never;
  const onCam = (rig: never, t: number): boolean => p.sounds(rig, t - ON_CAMERA.back, t + ON_CAMERA.ahead), rests = (rig: never, t: number): boolean => !p.sounds(rig, t - AT_REST.back, t + AT_REST.ahead);
  assert.ok(onCam(tp, 2) && !rests(tp, 2), 'while playing');
  assert.ok(!onCam(tp, 8) && rests(tp, 8), 'laying out: no close shot, horn down');
  assert.ok(!onCam(tp, 12) && onCam(tp, 17) && !rests(tp, 18.5), 'the horn is up and the camera may come just before the entry');
  for (let t = 0; t < 29; t += 0.5) assert.ok(onCam(pn, t) && !rests(pn, t), 'the pianist never rests here');
  assert.equal(p.onsets(pn, 4, 8.5), 5); assert.equal(p.onsets('jzBass' as never, 0, 99), 0); assert.ok(!p.sounds('jzBass' as never, 0, 99));
});

test('waiting for an entry: knows how long until a chair plays next, so the horn comes up before the note', () => {
  {
    const ev = (rig: string, at: number, holdSec = 0.5) => ({ at, rig, note: 60, velocity: 0.6, holdSec, role: 'melody', movementIndex: 0 }) as never;
    const parts = new TuneParts([ev('jzTrumpet', 10), ev('jzTrumpet', 20), ev('jzTenor', 1)]);
    assert.ok(Math.abs(parts.nextIn('jzTrumpet' as never, 8.5) - 1.5) < 1e-9);
    assert.ok(Math.abs(parts.nextIn('jzTrumpet' as never, 10.2) - 9.8) < 1e-9);
    assert.equal(parts.nextIn('jzTrumpet' as never, 20.1), Infinity);
    assert.equal(parts.nextIn('jzBass' as never, 0), Infinity);
    // laid out between the two notes, and no longer "at rest" once the next one is within the pick-up time
    const resting = (t: number) => !parts.sounds('jzTrumpet' as never, t - AT_REST.back, t + AT_REST.ahead);
    assert.equal(resting(15), true);
    assert.equal(resting(20 - AT_REST.ahead + 0.1), false);
  }
});
