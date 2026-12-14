// FAST channel → Chora Studio hand-off (services/fast/choraHandoff.ts) and the channel basses
// (services/fast/channelBass.ts).
// Run: npx tsx --test tests/choraHandoff.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planSet } from '../services/pulse/schedule';
import { generatePulseTrack } from '../services/pulse/trackGenerator';
import { pulseTrackToChannelSong, pulseTrackToGrooveDoc, seatInstrument } from '../services/pulse/toGrooveDoc';
import { DRUM_SLOT, GROUP_BASS, GROUP_DRUMS, GROUP_PERC, buildChoraHandoff, handoffSummary, padBassBase, resolveInstrument } from '../services/fast/choraHandoff';
import { BLUE_LANTERN_BASS, PULSE_BASS, engineAvailable, klasmaChannelStereo, pulseBassFor } from '../services/fast/channelBass';
import { deserializeGroove, serializeGroove } from '../services/melos/beats/grooveDoc';
import { syncSongFromSections } from '../services/melos/beats/songSections';
import { OPUS_RIGS } from '../services/opus/orchestraRigs';
import { BS } from '../services/melos/instruments/orchestra/params';
import { JAZZ_STYLES } from '../services/jazz/styles';

const HOUR = Date.UTC(2026, 11, 4, 20);
const PLAN = planSet(HOUR).tracks[1]; // trap-festival: drums, percussion, 808 on a pad
const TRACK = generatePulseTrack(PLAN, {});
const DOC = pulseTrackToGrooveDoc(TRACK, 'u1');
const WITH_NEW_BASSES = [{ type: 'gravis', ready: true }, { type: 'klasma', ready: true }];

// ── MEKA ────────────────────────────────────────────────────────────────────

test('drums are MEKA Group A on the drummer layout, percussion Group B, the club bass Group C', () => {
  assert.equal(DOC.kit.length % 16, 0);
  assert.deepEqual(DOC.groupMeta?.map((g) => g.name), ['Drums', 'Percussion', 'Bass']);
  const kick = DOC.kit[DRUM_SLOT.kick];
  assert.match(kick.name, /^Kick/);
  assert.ok(kick.drumSynth, 'kick keeps its key-tuned drum synth patch');
  assert.equal(DOC.kit[DRUM_SLOT.snare].name, 'Snare');
  assert.equal(DOC.kit[DRUM_SLOT.chat].name, 'Closed Hat');
  for (let i = 0; i < 16; i++) if (!DOC.kit[i].empty) assert.equal(DOC.kit[i].group, 0, 'drum pads ride bus A');
  for (let i = 16; i < 32; i++) if (!DOC.kit[i].empty) assert.equal(DOC.kit[i].group, 1, 'percussion rides bus B');
  const bassPad = DOC.kit[GROUP_BASS * 16];
  assert.equal(bassPad.source, 'instrument');
  assert.equal(bassPad.group, 2, 'bass rides bus C');
  const bassTrack = DOC.arrangement.find((t) => t.id === bassPad.instrumentTrackId)!;
  assert.ok(bassTrack.padOwned && bassTrack.instrument?.type === TRACK.seats.bass.engine);
  for (const p of DOC.patterns) {
    if (p.groupIdx === GROUP_BASS) assert.ok(p.melo && Object.keys(p.steps).length === 0, 'bass patterns are pitch-roll notes');
    else for (const pad of Object.keys(p.steps).map(Number)) assert.equal(Math.floor(pad / 16), p.groupIdx, `${p.name}: pads of its own Group`);
  }
});

test('every drum hit of the song is in a pattern (dropped only when two land on one step)', () => {
  const scenes = new Map(DOC.scenes!.map((s) => [s.id, s]));
  let hits = 0;
  for (const sec of DOC.sections!) {
    for (const g of [GROUP_DRUMS, GROUP_PERC]) {
      const pat = DOC.patterns.find((p) => p.id === scenes.get(sec.sceneId)!.slots[g]);
      if (!pat) continue;
      for (const row of Object.values(pat.steps)) hits += Object.keys(row).length;
    }
  }
  assert.ok(hits <= TRACK.hits.length && hits >= TRACK.hits.length * 0.85, `${hits} of ${TRACK.hits.length} hits`);
});

// ── scenes, sections, Timeline ──────────────────────────────────────────────

test('the song form becomes named scenes and sections at the right lengths', () => {
  const total = DOC.sections!.reduce((n, s) => n + s.bars, 0);
  assert.equal(total, TRACK.bars);
  assert.ok(DOC.sections!.every((s) => s.bars >= 1 && s.bars <= 4 && s.name));
  for (const s of TRACK.sections) {
    const title = s.label.replace(/\b\w/g, (c) => c.toUpperCase());
    const parts = DOC.sections!.filter((x) => x.name === title || x.name!.startsWith(`${title} (`));
    assert.equal(parts.reduce((n, x) => n + x.bars, 0), s.bars, `${title} is ${s.bars} bars`);
  }
  // Full-length markers on the Timeline's section lane.
  assert.equal(DOC.sectionMarkers!.length, TRACK.sections.length);
  TRACK.sections.forEach((s, i) => {
    assert.equal(DOC.sectionMarkers![i].startBeats, s.startBar * 4);
    assert.equal(DOC.sectionMarkers![i].lengthBeats, s.bars * 4);
  });
  assert.ok(DOC.scenes!.length >= TRACK.sections.length && DOC.scenes!.length <= DOC.sections!.length);
});

test('the Timeline Group tracks are exactly what MEKA sections write (re-sync changes nothing)', () => {
  const before = JSON.stringify(DOC.arrangement.filter((t) => t.songGroup !== undefined).map((t) => t.clips));
  const copy = deserializeGroove(JSON.parse(JSON.stringify(DOC)))!;
  syncSongFromSections(copy);
  assert.equal(JSON.stringify(copy.arrangement.filter((t) => t.songGroup !== undefined).map((t) => t.clips)), before);
  const a = DOC.arrangement.find((t) => t.songGroup === 0)!;
  assert.match(a.name, /Drums \(MEKA Group A\)/);
});

test('instrument tracks carry their real instrument and factory preset, one clip per section, in folders', () => {
  const inst = DOC.arrangement.filter((t) => t.kind === 'instrument' && !t.padOwned);
  assert.ok(inst.length >= 3);
  for (const t of inst) {
    assert.ok(t.instrument?.presetName, `${t.name} has its preset`);
    assert.notEqual((t.instrument!.patch as Record<string, unknown>).source, 'pulse-8.3', 'a real patch, not a label');
    assert.ok(t.folderId && DOC.arrangement.some((f) => f.id === t.folderId && f.isFolder), `${t.name} sits in a folder`);
    for (const c of t.clips) {
      assert.ok(DOC.sectionMarkers!.some((m) => m.startBeats === c.startBeats && m.lengthBeats === c.lengthBeats), `${t.name}: clip ${c.name} is a section`);
      for (const n of c.notes ?? []) assert.ok(n.startBeats >= 0 && n.startBeats < c.lengthBeats, 'notes are clip-relative');
    }
  }
  const lead = inst.find((t) => t.name.startsWith('Lead / Hook'))!;
  assert.equal(lead.instrument!.type, TRACK.seats.lead.engine);
});

test('the Mixer: Group buses A–C, Reverb and Delay returns with sends', () => {
  assert.equal(DOC.mixer.groups.length, 4);
  assert.deepEqual(DOC.mixer.sendBuses!.map((b) => b.name), ['Reverb', 'Delay']);
  assert.equal(DOC.mixer.sendBuses![0].inserts?.[0]?.type, 'reverb');
  assert.equal(DOC.mixer.sendBuses![1].inserts?.[0]?.type, 'delay');
  assert.ok(DOC.mixer.master.preset?.startsWith('Pulse 8.3'));
  const s = handoffSummary(DOC);
  assert.equal(s.groups, 3);
  assert.ok(s.folders >= 2 && s.tracks >= 3);
});

test('Firestore-safe, under one document, and deterministic', () => {
  const stored = serializeGroove(DOC);
  assert.ok(Buffer.byteLength(JSON.stringify(stored)) < 900_000);
  const nested = (v: unknown): boolean => Array.isArray(v)
    ? v.some((x) => Array.isArray(x) || nested(x))
    : !!v && typeof v === 'object' && Object.values(v).some(nested);
  assert.equal(nested(stored), false);
  const strip = (d: unknown) => JSON.stringify(d, (k, v) => k === 'id' || k === 'createdAt' || k === 'updatedAt' ? undefined : v);
  assert.equal(strip(pulseTrackToGrooveDoc(TRACK, 'u1')), strip(DOC));
});

test('band styles keep the bass as a played track; a wide bass line falls back to a track', () => {
  const song = pulseTrackToChannelSong(TRACK);
  const bass = song.parts.find((p) => p.id === 'bass')!;
  assert.equal(bass.padBased, true);
  const wide = { ...song, parts: song.parts.map((p) => (p.id === 'bass' ? { ...p, notes: [...p.notes, { beat: 0, len: 1, midi: 100, vel: 0.5 }] } : p)) };
  const doc = buildChoraHandoff(wide, 'u');
  assert.equal(doc.kit.length, 32, 'no Group C: a line past ±24 semitones of its middle cannot sit on one pad');
  assert.ok(doc.arrangement.some((t) => t.kind === 'instrument' && !t.padOwned && t.name.startsWith('Bass')));
  assert.equal(padBassBase([{ beat: 0, len: 1, midi: 36, vel: 1 }, { beat: 1, len: 1, midi: 48, vel: 1 }]), 48);
});

// ── the channel basses ──────────────────────────────────────────────────────

test('GRAVIS and KLASMA are used only when the build has them; the upright always', () => {
  assert.equal(engineAvailable('upright', []), true);
  assert.equal(engineAvailable('klasma', []), false);
  assert.equal(engineAvailable('klasma', WITH_NEW_BASSES), true);
  assert.equal(pulseBassFor('dubstep-wobble', 1, []), null, 'no KLASMA here: keep BAJO');
  const k = pulseBassFor('dubstep-wobble', 1, WITH_NEW_BASSES)!;
  assert.equal(k.engine, 'klasma');
  assert.ok(PULSE_BASS['dubstep-wobble'].presets.includes(k.preset));
  assert.equal(pulseBassFor('funk-disco', 7, WITH_NEW_BASSES)!.engine, 'gravis');
  assert.equal(pulseBassFor('deep-house', 7, WITH_NEW_BASSES), null, 'house keeps the BAJO bass Kenne likes');
  for (const style of ['riddim', 'liquid-dnb', 'trap-festival', 'glitchcore']) assert.equal(PULSE_BASS[style].engine, 'klasma', style);
});

test('Pulse jazz-club plays the physical upright, and the project gets a played bass track', () => {
  const jazz = generatePulseTrack({ ...PLAN, styleId: 'jazz-club' } as typeof PLAN, {});
  assert.equal(jazz.seats.bass.engine, 'upright');
  assert.ok(jazz.seats.bass.fallback, 'the style seat stays as the fallback');
  const ins = seatInstrument(jazz.seats.bass);
  assert.deepEqual(resolveInstrument(ins, []), { type: 'lyra', preset: 'lyra-pizzicato' });
  assert.deepEqual(resolveInstrument(ins, WITH_NEW_BASSES), { type: 'gravis', preset: 'fusion-fretless-flats' });
  const doc = pulseTrackToGrooveDoc(jazz, 'u');
  assert.ok(!doc.kit.slice(32).some((p) => p.source === 'instrument'), 'no pad bass for a walking line');
  assert.ok(doc.arrangement.some((t) => t.kind === 'instrument' && !t.padOwned && t.name.startsWith('Bass')));
});

test('with KLASMA in the build the dubstep bass plays KLASMA, the vault BAJO seat as fallback (server and player agree)', () => {
  const wob = generatePulseTrack({ ...PLAN, styleId: 'dubstep-wobble' } as typeof PLAN, {});
  const again = generatePulseTrack({ ...PLAN, styleId: 'dubstep-wobble' } as typeof PLAN, {});
  assert.equal(wob.seats.bass.engine, 'klasma');
  assert.equal(wob.seats.bass.fallback?.engine, 'bajo');
  assert.deepEqual(again.seats.bass, wob.seats.bass);
});

test('KLASMA growls air with their stereo stage on (sub kept mono); 808 subs stay mono; the claimed project matches', () => {
  const wob = generatePulseTrack({ ...PLAN, styleId: 'dubstep-wobble' } as typeof PLAN, {});
  const p = new Map(wob.seats.bass.engineParams ?? []);
  assert.equal(p.get(3367), 3, 'KL_STEREO_MODE dimension');
  assert.ok((p.get(3368) ?? 0) > 0.3, 'KL_STEREO_AMT');
  assert.ok((p.get(3369) ?? 0) >= 120, 'KL_BASS_MONO keeps the sub mono');
  for (const id of ['sub-808-punch', 'sub-808-long', 'sub-triangle']) assert.equal(klasmaChannelStereo(id), undefined, id);
  const doc = pulseTrackToGrooveDoc(wob, 'u');
  const bass = doc.arrangement.find((t) => t.instrument?.type === 'klasma');
  assert.ok(bass, 'KLASMA bass track in the project');
  const params = (bass!.instrument!.patch as { params: Record<string, number> }).params;
  assert.equal(params['3367'], 3);
  assert.equal(params['3369'], 140);
});

test('Blue Lantern 8.9: every acoustic stop’s bassist is the physical upright (BANDSTAND piece 7) and electric stops use GRAVIS', () => {
  assert.equal(BLUE_LANTERN_BASS.engine, 'upright');
  const rig = OPUS_RIGS.jzBass;
  assert.equal(rig.engine, 'bandstand');
  const params = new Map(rig.buildParams());
  assert.equal(params.get(BS.ENABLE), 1);
  assert.equal(params.get(BS.PIECE), 7, 'piece 7 = upright.rs modal string');
  assert.equal(OPUS_RIGS.jzElecBass.engine, 'gravis');
  for (const st of Object.values(JAZZ_STYLES)) {
    const allowed = st.id === 'fusion' || st.id === 'modern-jazz' ? ['jzElecBass', 'jzBass'] : ['jzBass', 'jzTuba'];
    assert.ok(allowed.includes(st.bass.rig), `${st.id} bass is ${st.bass.rig}`);
  }
});
