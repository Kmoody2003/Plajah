// The Blue Lantern booths: every room has one, nothing stands in it, you can get to it, and the band can be seen from it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CLUB_VENUES } from '../services/jazz/club/clubVenues';
import { buildClubKit } from '../services/jazz/club/clubKit';

for (const spec of Object.values(CLUB_VENUES)) test(`${spec.id}: booths`, () => {
  const L = buildClubKit(spec).layout, B = L.bounds; assert.ok(L.booths.length >= 1, 'a booth to sit in');
  for (const [i, b] of L.booths.entries()) {
    assert.ok(Math.abs(b.x) + b.r <= B.xHalf && b.z + b.r <= B.zFront, 'inside the walls');
    if (!b.box) {
      for (const t of L.tableSpots) assert.ok(Math.hypot(t[0] - b.x, t[2] - b.z) > b.r + 0.1 + 0.36, `clear of the table at ${t[0].toFixed(1)}, ${t[2].toFixed(1)}`);
      for (const c of L.chairs) assert.ok(Math.hypot(c.x - b.x, c.z - b.z) > b.r + 0.1 + 0.1, `clear of the chair at ${c.x.toFixed(1)}, ${c.z.toFixed(1)}`);
      if (L.dance) assert.ok(Math.abs(b.x) - b.r > L.dance.xHalf || b.z - b.r > L.dance.z1, 'off the dance floor');
      if (L.barCentre) assert.ok(b.x - b.r > L.barCentre[0] + 0.9, 'clear of the bar');
      assert.ok(Math.hypot(b.x - L.entrance.x, b.z - L.entrance.z) > b.r + 0.9, 'clear of the doors');
      for (const o of L.booths.slice(i + 1)) assert.ok(Math.hypot(o.x - b.x, o.z - b.z) > o.r + b.r + 0.4, 'a way through between booths');
    } else assert.ok(b.y > 2.6 && B.height - b.y > 2.4, 'head room under the box and in it');
    // where you stand to take it is on the floor and out of the furniture
    assert.ok(Math.abs(b.stand.x) < B.xHalf - 0.38 && b.stand.z > 0.38 && b.stand.z < B.zFront - 0.38);
    for (const t of L.tableSpots) assert.ok(Math.hypot(t[0] - b.stand.x, t[2] - b.stand.z) > 0.72 - 1e-6 || Math.hypot(b.stand.x - b.x, b.stand.z - b.z) < b.r + 1.6);
    // the band is in front of the guest, through the open side of the horseshoe
    const to = Math.atan2(-spec.bandD * 0.4 - b.eye[2], -b.eye[0]), off = Math.abs(Math.atan2(Math.sin(to - b.face), Math.cos(to - b.face)));
    assert.ok(off < 0.45, `the band is ${(off * 57.3).toFixed(0)} degrees off the way the booth opens`);
  }
});
