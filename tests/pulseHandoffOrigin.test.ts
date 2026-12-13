// A Pulse song handed to Chora keeps who made it: the Session Band guest's track is their band seat,
// and the project carries the council room as `channelOrigin` (Project view strip, composer council).
// Run: npx tsx --test tests/pulseHandoffOrigin.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planSet } from '../services/pulse/schedule';
import { generatePulseTrack, type PulseTrack } from '../services/pulse/trackGenerator';
import { pulseTrackToGrooveDoc } from '../services/pulse/toGrooveDoc';
import { buildPulseRemixProject } from '../services/pulse/remix';
import { buildComposeContext, originLine } from '../services/melos/beats/council/composeContext';
import { deserializeGroove, serializeGroove } from '../services/melos/beats/grooveDoc';
import { playerById } from '../services/melos/beats/band/roster';

const HOUR = Date.UTC(2026, 11, 4, 20);
const SET = planSet(HOUR);

/** The first song in the set (or the next hours) with a melodic Session Band guest. */
function findGuestSong(): { track: PulseTrack; hourMs: number; index: number } {
  for (let h = 0; h < 6; h++) {
    const hourMs = HOUR + h * 3_600_000;
    const plans = planSet(hourMs).tracks;
    for (let i = 0; i < plans.length; i++) {
      const track = generatePulseTrack(plans[i], {});
      if (track.guests?.some((g) => g.kind === 'melodic') && track.notes.some((n) => n.seat === 'guest')) return { track, hourMs, index: i };
    }
  }
  throw new Error('no song with a melodic guest in six hours of sets');
}

const GUEST = findGuestSong();

test('the melodic guest plays their own band seat in the project', () => {
  const doc = pulseTrackToGrooveDoc(GUEST.track, 'u1');
  const g = GUEST.track.guests.find((x) => x.kind === 'melodic')!;
  const seatTrackId = doc.band?.seats[g.id];
  assert.ok(seatTrackId, `doc.band.seats has ${g.id}`);
  const t = doc.arrangement.find((x) => x.id === seatTrackId)!;
  assert.ok(t, 'the seat points at a real track');
  assert.match(t.name, /^Guest — /);
  assert.ok(t.name.includes(g.name), `${t.name} names ${g.name}`);
  assert.equal(t.color, playerById(g.id)!.color);
  assert.ok(t.clips.length > 0, 'the guest part has its notes');
  assert.ok(doc.band!.genre, 'the band genre the guest played in');
});

test('the project carries the council room and the guests', () => {
  const doc = pulseTrackToGrooveDoc(GUEST.track, 'u1');
  const o = doc.channelOrigin!;
  assert.equal(o.channel, '8.3');
  assert.equal(o.title, GUEST.track.title);
  assert.equal(o.styleId, GUEST.track.style.id);
  assert.deepEqual(o.guests?.map((g) => g.id), GUEST.track.guests.map((g) => g.id));
  if (GUEST.track.council.lead) assert.equal(o.producer?.name, GUEST.track.council.lead.name);
  assert.ok((o.council ?? []).length > 0, 'the room is listed');
  const w = (o.council ?? []).map((s) => s.weight);
  assert.deepEqual(w, [...w].sort((a, b) => b - a), 'heaviest vote first');
  // Survives a save and a load.
  const back = deserializeGroove(serializeGroove(doc))!;
  assert.deepEqual(back.channelOrigin, o);
  assert.deepEqual(back.band, doc.band);
});

test('a song with no guest has no band seats but still knows where it came from', () => {
  const plain = SET.tracks.map((p) => generatePulseTrack(p, {})).find((t) => !t.guests?.some((g) => g.kind === 'melodic'));
  if (!plain) return; // every song in the hour had a guest: nothing to check
  const doc = pulseTrackToGrooveDoc(plain, 'u1');
  assert.equal(doc.band, undefined);
  assert.equal(doc.channelOrigin?.title, plain.title);
});

test('a remix claim stamps the airing on the origin', () => {
  const plan = planSet(GUEST.hourMs).tracks[GUEST.index];
  const { doc, origin } = buildPulseRemixProject({ hourMs: GUEST.hourMs, index: GUEST.index }, plan, 'u1', GUEST.hourMs + 60_000);
  assert.equal(doc.channelOrigin?.hourMs, GUEST.hourMs);
  assert.equal(doc.channelOrigin?.index, GUEST.index);
  assert.equal(doc.channelOrigin?.playedAtMs, origin.playedAtMs);
  assert.equal(doc.channelOrigin?.claimedAtMs, GUEST.hourMs + 60_000);
  assert.ok(doc.channelOrigin?.council?.length);
});

test('the composer council is told where the song came from', () => {
  const doc = pulseTrackToGrooveDoc(GUEST.track, 'u1');
  const ctx = buildComposeContext(doc, { description: 'a counter-melody for the hook', startBeats: 0, endBeats: 16, targets: [] });
  assert.equal(ctx.song.origin, originLine(doc.channelOrigin));
  assert.match(ctx.song.origin!, /^A remix of ".+" from Pulse 8\.3/);
  const g = GUEST.track.guests.find((x) => x.kind === 'melodic')!;
  assert.match(ctx.song.origin!, new RegExp(`${g.name} on `));
  assert.equal(originLine(undefined), undefined);
});
