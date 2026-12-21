import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MUSIC_VENUES, channelNow, jazzClubAt, opusHallAt, venueStatus, seatUrl } from '../src/musicVenues/venues';
import { concertHallForTimestamp } from '../../../services/opus/concertVenues';
import { JAZZ_STYLES, stopAt } from '../../../services/jazz/styles';

const H = 3_600_000;
const T0 = Date.UTC(2026, 11, 21, 18, 7, 0);

test('at least four Opus halls and the four Blue Lantern rooms are on the map', () => {
  assert.ok(MUSIC_VENUES.filter((v) => v.channel === 'opus').length >= 4);
  assert.deepEqual(MUSIC_VENUES.filter((v) => v.channel === 'blue-lantern').map((v) => v.clubId).sort(), ['blue-cellar', 'crescent-dance-hall', 'marquee-theatre', 'starlight-ballroom']);
  assert.equal(new Set(MUSIC_VENUES.map((v) => v.id)).size, MUSIC_VENUES.length);
});

test('the Opus hall on air matches the channel\'s own rotation for every hour of a day', () => {
  for (let k = 0; k < 24; k++) {
    const ms = T0 + k * H;
    assert.equal(opusHallAt(ms), concertHallForTimestamp(ms).hall.id);
  }
});

test('the Blue Lantern room on air is the current stop\'s room', () => {
  for (let m = 0; m < 24 * 60; m += 7) {
    const ms = T0 + m * 60_000, d = new Date(ms);
    assert.equal(jazzClubAt(ms), JAZZ_STYLES[stopAt(d.getUTCMinutes(), d.getUTCHours())].venue);
  }
});

test('exactly one Blue Lantern room is live at any time, and every Opus hall on the map goes live within 12 hours', () => {
  for (let m = 0; m < 26 * 60; m += 5) {
    const ms = T0 + m * 60_000;
    assert.equal(MUSIC_VENUES.filter((v) => v.channel === 'blue-lantern' && venueStatus(v, ms).live).length, 1);
    assert.ok(MUSIC_VENUES.filter((v) => v.channel === 'opus' && venueStatus(v, ms).live).length <= 1);
  }
  for (const v of MUSIC_VENUES.filter((x) => x.channel === 'opus')) {
    const s = venueStatus(v, T0);
    assert.ok(s.live || (s.nextMs !== null && s.nextMs - T0 <= 12 * H), v.id);
    if (s.nextMs !== null) assert.ok(venueStatus(v, s.nextMs + 1000).live, v.id + ' is live at its next start');
  }
});

test('a dark room\'s next start is when it is next live, and a live room\'s end is when it stops', () => {
  for (const v of MUSIC_VENUES.filter((x) => x.channel === 'blue-lantern')) {
    for (let m = 0; m < 3 * 60; m += 11) {
      const ms = T0 + m * 60_000, s = venueStatus(v, ms);
      if (s.live) { assert.ok(s.untilMs! > ms); assert.equal(venueStatus(v, s.untilMs! + 1).live, false); }
      else { assert.ok(s.nextMs! > ms); assert.equal(venueStatus(v, s.nextMs! + 1).live, true); assert.equal(venueStatus(v, s.nextMs! - 1).live, false); }
    }
  }
});

test('channelNow names the room the TV is airing from', () => {
  const o = channelNow('opus', T0), j = channelNow('blue-lantern', T0);
  assert.equal(o.roomName, concertHallForTimestamp(T0).hall.name);
  assert.ok(j.venue && j.venue.clubId === jazzClubAt(T0));
  assert.equal(seatUrl('', MUSIC_VENUES[0]), '/?venueTv=opus&venue=orchestra-hall');
});
