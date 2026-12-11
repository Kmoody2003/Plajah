// Hardware pad controllers hit MEKA's pads with no setup. Pure — tsx --test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGrooveDoc } from '../services/melos/beats/grooveDoc';
import { makeInstrumentTrack } from '../services/melos/beats/instrumentFactory';
import { mapMidiEvent } from '../services/melos/midiMap';
import { resolveMidiRouting } from '../services/melos/midiRouting';
import { padIndexForNote, padInGroup, padLayoutFor } from '../services/melos/padControllers';
import type { BeatsMidiEvent } from '../services/melos/midiInput';

const hit = (deviceName: string, note: number, channel = 0, on = true): BeatsMidiEvent => ({
  kind: on ? 'noteon' : 'noteoff', channel, note, velocity: on ? 100 : 0, deviceName, deviceType: 'generic',
});

test('pad controllers are recognised by the name they report', () => {
  for (const name of ['Maschine MK3', 'Maschine Mikro MK3', 'Maschine Plus', 'MPD218', 'MPK mini 3', 'Arturia BeatStep', 'nanoPAD2', 'Launchkey MK3 49 LKMK3 DAW Out', 'ATOM', 'LPD8'])
    assert.equal(padLayoutFor(name), 'pads16', name);
  assert.equal(padLayoutFor('Ableton Push 2'), 'grid8');
  assert.equal(padLayoutFor('Launchpad X LPX MIDI'), 'grid10');
  for (const name of ['Komplete Kontrol S61', 'Keystation 49', 'MIDI device', 'Digital Keyboard'])
    assert.equal(padLayoutFor(name), null, name);
  // Maschine Studio and Jam keep their own premaps.
  assert.equal(padLayoutFor('Maschine Studio', 'maschine_studio'), null);
});

test('pad numbering: bottom-left is pad 1, rows go up', () => {
  assert.equal(padIndexForNote('pads16', 36), 0);
  assert.equal(padIndexForNote('pads16', 51), 15);
  assert.equal(padIndexForNote('pads16', 60), 0);
  assert.equal(padIndexForNote('pads16', 52), -1);
  // 8×8 grid from 36: second row starts at 44.
  assert.equal(padIndexForNote('grid8', 36), 0);
  assert.equal(padIndexForNote('grid8', 44), 4);
  assert.equal(padIndexForNote('grid8', 40), -1);   // column 5 of the bottom row
  // Programmer numbering: row 1 col 1 = 11, row 4 col 4 = 44.
  assert.equal(padIndexForNote('grid10', 11), 0);
  assert.equal(padIndexForNote('grid10', 21), 4);
  assert.equal(padIndexForNote('grid10', 15), -1);
});

test('MEKA: a pad controller hits pads even when an instrument pad is selected', () => {
  const doc = newGrooveDoc('u', 'pads');
  const inst = makeInstrumentTrack('tonos', doc.arrangement.length);
  inst.padOwned = true;
  doc.arrangement.push(inst);
  doc.kit[3] = { ...doc.kit[3], source: 'instrument', instrumentTrackId: inst.id };
  const r = resolveMidiRouting({ doc, view: 'machine', selectedPad: 3, openInstrumentId: null });
  assert.equal(r.instrumentArmed, true);
  // Maschine MK3 pad 1 (either default template) → MEKA pad 1.
  assert.deepEqual(mapMidiEvent(hit('Maschine MK3', 36), r.instrumentArmed, r.gridPlaysKeys), { kind: 'pad', pad: 0, velocity: 100 });
  assert.deepEqual(mapMidiEvent(hit('Maschine MK3', 75), r.instrumentArmed, r.gridPlaysKeys), { kind: 'pad', pad: 15, velocity: 100 });
  assert.deepEqual(mapMidiEvent(hit('Maschine MK3', 36, 0, false), r.instrumentArmed, r.gridPlaysKeys), { kind: 'padOff', pad: 0 });
  // A plain keyboard still plays the selected instrument.
  assert.deepEqual(mapMidiEvent(hit('Keystation 49', 36), r.instrumentArmed, r.gridPlaysKeys), { kind: 'note', note: 36, velocity: 100 });
  // Anything on the drum channel is pads.
  assert.deepEqual(mapMidiEvent(hit('USB MIDI', 38, 9), r.instrumentArmed, r.gridPlaysKeys), { kind: 'pad', pad: 2, velocity: 100 });
});

test('Glass keeps pads on pads; Timeline plays the armed instrument from the pads', () => {
  const doc = newGrooveDoc('u', 'pads');
  const tl = makeInstrumentTrack('tonos', doc.arrangement.length);
  tl.armed = true;
  doc.arrangement.push(tl);
  const glass = resolveMidiRouting({ doc, view: 'glass', selectedPad: 0, openInstrumentId: null });
  assert.deepEqual(mapMidiEvent(hit('MPD218', 37), glass.instrumentArmed, glass.gridPlaysKeys), { kind: 'pad', pad: 1, velocity: 100 });
  const timeline = resolveMidiRouting({ doc, view: 'timeline', selectedPad: 0, openInstrumentId: null });
  assert.deepEqual(mapMidiEvent(hit('MPD218', 37), timeline.instrumentArmed, timeline.gridPlaysKeys), { kind: 'note', note: 37, velocity: 100 });
});

test('hardware pads follow the Group you are on', () => {
  assert.equal(padInGroup(0, 5, 16), 0);
  assert.equal(padInGroup(0, 17, 32), 16);
  assert.equal(padInGroup(15, 40, 48), 47);
  assert.equal(padInGroup(3, 20, 18), 3); // Group B has no pad 20 → Group A
});
