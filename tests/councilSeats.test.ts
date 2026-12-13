// The composer council hands its parts to the Session Band: the style picks who plays each role,
// at their seat for that style, and the take lands on that player's track. Pure — tsx --test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGrooveDoc } from '../services/melos/beats/grooveDoc';
import { councilGenre, councilSeat } from '../services/melos/beats/council/councilSeats';
import { COUNCIL_INSTRUMENTS, PART_ROLES, buildComposeContext } from '../services/melos/beats/council/composeContext';
import { applyComposition, validateComposition } from '../services/melos/beats/council/composeCouncil';
import { playerById } from '../services/melos/beats/band/roster';
import { createSeatTrack } from '../components/melos/beats/band/bandSeats';
import { GENRES } from '../services/melos/beats/band/styles';

test('the style comes from the producer’s words, else the band’s last genre', () => {
  assert.equal(councilGenre('a slinky neo-soul groove'), 'neosoul');
  assert.equal(councilGenre('greasy funk bass under the verse'), 'funk');
  assert.equal(councilGenre('big film score swell'), 'cinematic');
  assert.equal(councilGenre('something gentle', 'jazz'), 'jazz');
  assert.equal(councilGenre('something gentle'), null);
});

test('every role in every style seats a real player on a council instrument', () => {
  for (const g of GENRES.map((x) => x.id)) {
    for (const role of PART_ROLES) {
      for (const sung of [false, true]) {
        const s = councilSeat(role, g, sung);
        if (!s) continue;
        assert.ok(playerById(s.player), `${g}/${role}`);
        assert.ok((COUNCIL_INSTRUMENTS as readonly string[]).includes(s.instrument), `${g}/${role}: ${s.instrument}`);
      }
    }
  }
  assert.equal(councilSeat('bass', null, false), null, 'no style → the council keeps its own sounds');
  assert.equal(councilSeat('melody', 'jazz', true), null, 'a sung melody stays with the council voice');
});

test('who plays what: funk bass on GRAVIS, film pad on ARCO, gospel comping on the organ', () => {
  assert.deepEqual(councilSeat('bass', 'funk', false), { player: 'dwayne', genre: 'funk', instrument: 'gravis' });
  assert.equal(councilSeat('pad', 'cinematic', false)!.instrument, 'arco');
  assert.equal(councilSeat('harmony', 'gospel', false)!.instrument, 'clavis');
  assert.equal(councilSeat('harmony', 'rock', false)!.instrument, 'fulgur');
});

test('a council take lands on the band player’s seat track', () => {
  const doc = newGrooveDoc('u', 'Council seats');
  doc.bpm = 100;
  const ctx = buildComposeContext(doc, { description: 'funk bass', startBeats: 0, endBeats: 16, targets: [{ role: 'bass' }] });
  const seat = councilSeat('bass', 'funk', false)!;
  const comp = validateComposition({
    brief: '', lyricReading: '', critique: '',
    parts: [{ target: 'new:0', name: 'Bass', role: 'bass', instrument: 'bajo', intent: '', seat, notes: [{ start: 0, length: 1, pitch: 36, velocity: 100 }, { start: 2, length: 1, pitch: 43, velocity: 90 }] }],
  }, ctx);
  assert.equal(comp.parts[0].instrument, 'gravis', 'the seat decides the engine');
  let n = 0;
  const ids = applyComposition(doc, ctx, comp, {
    uid: () => `u${n++}`, takeLabel: 'A',
    createTrack: (d, instrument, name, after, part) => {
      assert.ok(part?.seat);
      return createSeatTrack(d, playerById(part!.seat!.player)!, part!.seat!.genre, name, after);
    },
  });
  const t = doc.arrangement.find((x) => x.id === ids[0])!;
  assert.equal(t.instrument?.type, 'gravis');
  assert.ok(t.instrument?.presetName);
  assert.equal(t.color, playerById('dwayne')!.color);
  assert.equal(t.clips[0].notes?.length, 2);
});
