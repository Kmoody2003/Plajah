import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrangeVesperSong } from '../services/singer/vesperSession';
import { PULSE_SONGS } from '../services/singer/pulseSongs';
import { PULSE_SONG_MUSIC } from '../services/singer/pulseSongMusic';
import { VESPER } from '../services/singer/voices';
import { playerForRole } from '../services/melos/beats/band/roster';

test('Vesper sessions retain the recorded charts and cast the Chora rhythm section', () => {
  const combos = new Set<string>();
  for (const song of PULSE_SONGS.filter(s => s.approved)) {
    const t = arrangeVesperSong(song.id, 1);
    const m = PULSE_SONG_MUSIC[song.id];
    assert.equal(t.title, song.title);
    assert.equal(t.bpm, m.bpm);
    assert.equal(t.keyPc, m.keyPc);
    assert.equal(t.vocalist?.voice, VESPER.voices[m.voice].id);
    assert.ok(t.vocal.some(v => v.section === 'chorus'));
    assert.ok(t.session);
    for (const role of ['drums','percussion','bass'] as const)
      assert.equal(t.session[role].id, playerForRole(role).id);
    combos.add(t.session.drums.persona + '/' + t.session.bass.persona);
  }
  assert.ok(combos.size >= 4);
});

import { accompanySinger } from '../services/singer/accompanySinger';
import type { PulseTrack } from '../services/pulse/trackGenerator';

test('the accompaniment releases a sustained rub, preserves the bass and answers in the gap', () => {
  const t = {
    bpm: 120, vocal: [{ bar: 2, bars: 4, stemStartSec: 10, stemDurSec: 8, section: 'verse' }],
    notes: [
      { seat: 'bass', beat: 8, midi: 37, len: 3, vel: 0.9 },
      { seat: 'keys', beat: 8, midi: 61, len: 3, vel: 0.8 },
      { seat: 'pad', beat: 8, midi: 61, len: 1, vel: 0.8 },
      { seat: 'harmony', beat: 9.5, midi: 79, len: 0.25, vel: 0.8 },
      { seat: 'harmony', beat: 12.5, midi: 79, len: 0.25, vel: 0.8 },
    ],
  } as unknown as PulseTrack;
  accompanySinger(t, [{t: 10.5, dur: 1, midi: 62}]);
  assert.deepEqual(t.notes.map(n => n.beat), [8,8,12.5]);
  assert.equal(t.notes[0].len, 3);
  assert.ok(t.notes[1].len < 1);
  assert.equal(t.notes[2].vel, 0.8);
});

import { findPreset } from '../services/melos/instruments/onda/presets';
import { VOLTA_PRESETS } from '../services/melos/instruments/volta/presets';
import { CLAVIS_PRESETS } from '../services/melos/instruments/clavis/presets';
import { voiceVesperSession } from '../services/singer/vesperVoicing';

test('Neon Prayer uses real voiced presets, leaving the score and rhythm section intact', () => {
  const t = arrangeVesperSong('ps-neon-prayer', 17, 'vyra-melodic');
  const {harmony, pad, lead, keys} = t.seats;
  for (const s of [harmony, pad]) assert.ok(findPreset(s.preset));
  assert.ok(CLAVIS_PRESETS.some(p => p.id === keys.preset));
  assert.ok(VOLTA_PRESETS.some(p => p.id === lead.preset));
  assert.equal(lead.preset, 'volta-blade-runner-cs80');
  assert.equal(pad.preset, 'Pulse Velvet Noir Strings');
  for (const s of [harmony, pad, lead, keys]) {
    assert.ok(!s.fx?.some(f => f.type === 'exciter' || f.type === 'gater'));
    assert.ok(t.creditsLine.includes(s.credit));
    assert.ok(s.engineParams?.every(([id,value]) => Number.isFinite(id) && Number.isFinite(value)) ?? true);
  }
  // Give the soloist short notes instead. The new sound must follow the part.
  for (const n of t.notes) if (n.seat === 'lead') n.len = 0.15;
  const before = JSON.stringify([t.notes,t.hits,t.seats.bass,t.seats.guest]);
  voiceVesperSession(t);
  assert.equal(t.seats.lead.preset, 'volta-prog-house-pluck');
  assert.equal(JSON.stringify([t.notes,t.hits,t.seats.bass,t.seats.guest]), before);
});
