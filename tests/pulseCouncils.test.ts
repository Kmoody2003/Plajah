// Pulse 8.3: the listening room (review loop), the booth (DJ council), the gallery (VJ + artist
// councils) and NoteField packing. Pure: tsx --test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planSet } from '../services/pulse/schedule';
import { composePulseTrack, generatePulseTrack } from '../services/pulse/trackGenerator';
import { reviewSong, REVIEW_BAR } from '../services/pulse/composer/review';
import { boothEnergyAt, conveneBooth, DJ_COUNCIL, JOURNEYS } from '../services/pulse/djCouncil';
import { cueAt, designShow } from '../services/pulse/vjCouncil';
import { fifthsPos, packFrame, PRESET_EVENTS } from '../services/visual/notefield/score';
import { noteFieldFromPulse } from '../services/visual/notefield/fromPulse';

const HOUR = Date.UTC(2026, 11, 5, 21);

test('the listening room reviews every song, keeps only better rewrites, and is deterministic', () => {
  const set = planSet(HOUR);
  for (const plan of set.tracks.slice(0, 4)) {
    const a = generatePulseTrack(plan);
    const b = generatePulseTrack(plan);
    assert.ok(a.review, 'reviewed');
    assert.equal(a.review!.total, b.review!.total, 'same song, same review');
    assert.deepEqual(a.notes.length, b.notes.length);
    const base = reviewSong(composePulseTrack(plan));
    assert.ok(a.review!.total >= base.total, 'a revision never airs a worse song');
    for (const n of a.review!.notes) assert.ok(n.score < REVIEW_BAR && n.says.length > 10);
    if (a.review!.revisions.some((r) => r.kept)) assert.match(a.creditsLine, /^Revised by /);
  }
  assert.equal(generatePulseTrack(set.tracks[0], { review: false }).review, undefined);
});

test('the booth designs the hour: a lead DJ, a journey, an arc inside the daypart, a role per track', () => {
  const set = planSet(HOUR);
  const { booth } = set;
  assert.ok(DJ_COUNCIL.some((d) => d.id === booth.lead.id));
  assert.ok(JOURNEYS[booth.journey.id]);
  assert.ok(booth.liner.startsWith(booth.journey.name));
  assert.equal(booth.support.length, 2);
  for (const t of set.tracks) {
    assert.ok(t.targetEnergy >= booth.band[0] - 1e-9 && t.targetEnergy <= booth.band[1] + 1e-9);
    assert.ok(t.role && t.chapter);
  }
  assert.equal(set.tracks[0].role, 'opener');
  assert.equal(set.tracks[set.tracks.length - 1].role, 'closer');
  assert.deepEqual(planSet(HOUR).booth, booth, 'every screen gets the same booth');
  assert.ok(Math.abs(set.totalSec - 3600) < 0.05, 'still exactly an hour');
  // Different hours get different designs over a day.
  const leads = new Set(Array.from({ length: 24 }, (_, h) => conveneBooth(h * 977, set.daypart).lead.id));
  assert.ok(leads.size >= 3);
  assert.ok(boothEnergyAt(booth, 0) >= booth.band[0]);
});

test('the gallery writes one cue per section, on purpose, and low power is all NoteField', () => {
  const set = planSet(HOUR);
  const track = generatePulseTrack(set.tracks[1], { deviceSeed: 7, enableUniqueSection: true });
  const show = designShow(track, { role: set.tracks[1].role });
  assert.equal(show.cues.length, track.sections.length);
  track.sections.forEach((s, i) => {
    const c = show.cues[i];
    assert.equal(c.startBeat, s.startBar * 4);
    assert.ok(c.intent.length > 10);
    if (s.section === 'drop') assert.equal(c.arrive, 'cut', 'drops cut on the downbeat');
    if (s.isUnique) assert.ok(c.source === 'notefield' || (c.source === 'pulse-scene' && c.scene === s.scene), 'the only-yours section is its notes or its own (hypnotic) scene');
    if (s.section === 'build' && i > 0) assert.equal(c.source, show.cues[i - 1].source, 'builds stay on one source');
  });
  const low = designShow(track, { lowPower: true });
  assert.ok(low.cues.every((c) => c.source === 'notefield'));
  assert.deepEqual(low.cues.map((c) => c.intent), show.cues.map((c) => c.intent), 'same show, cheaper source');
  assert.equal(cueAt(show, track.sections[2].startBar * 4 + 1), show.cues[2]);
});

test('NoteField packs what is sounding, placed on the circle of fifths', () => {
  assert.equal(fifthsPos(0, 0), 0);
  assert.equal(fifthsPos(7, 0), 1, 'the fifth sits next to the tonic');
  assert.equal(fifthsPos(5, 0), 11, 'and so does the fourth, on the other side');
  const set = planSet(HOUR);
  const track = generatePulseTrack(set.tracks[0]);
  const score = noteFieldFromPulse(track);
  assert.equal(noteFieldFromPulse(track), score, 'cached per song');
  const drop = track.sections.find((s) => s.section === 'drop')!;
  const f = packFrame(score, drop.startBar * 4 + 2.0, 'high');
  assert.ok(f.count > 0 && f.count <= PRESET_EVENTS.high);
  assert.ok(f.chordCount >= 1);
  for (let i = 0; i < f.count; i++) {
    assert.ok(f.events[i * 4] >= 0 && f.events[i * 4] < 1);
    assert.ok(f.events[i * 4 + 2] > 0 && f.events[i * 4 + 2] <= 1);
  }
  assert.equal(f.sectionKind, 3);
  assert.ok(packFrame(score, drop.startBar * 4 + 2.0, 'low').count <= PRESET_EVENTS.low);
});

test('a personal copy makes the same review decision as the shared song', () => {
  const set = planSet(HOUR);
  for (const plan of set.tracks.slice(0, 4)) {
    const shared = generatePulseTrack(plan);
    const mine = generatePulseTrack(plan, { deviceSeed: 12345, enableUniqueSection: true });
    assert.deepEqual(mine.review!.revision, shared.review!.revision, 'same rewrite on every screen');
    assert.equal(mine.review!.total, shared.review!.total, 'the room scored the shared song');
  }
});

test('the booth shapes each song: breathers drop the hats and dares, peaks push the drops', async () => {
  const { applyBoothRole } = await import('../services/pulse/djCouncil');
  const sec = (section: string, e: number) => ({ section, energy: [e, e] as [number, number], phrases: [{ layers: { hats: 'on' as unknown, lead: 'on' as unknown } }] });
  const g = () => ({ form: [sec('intro', 0.4), sec('drop', 0.9), sec('breakdown', 0.5), sec('drop', 0.9), sec('outro', 0.4)] });
  const peak = applyBoothRole(g(), 'peak', 1).grammar.form;
  const breather = applyBoothRole(g(), 'breather', 0.3);
  assert.ok(peak[3].energy[1] > breather.grammar.form[3].energy[1], 'the peak plays its drops harder');
  assert.equal(peak[3].phrases[0].layers.lead, 'octave', 'the hook goes up an octave at the peak');
  assert.equal(breather.grammar.form[2].phrases[0].layers.hats, 'off', 'the breather drops the hats');
  assert.ok(breather.changes.length > 0, 'the booth says what it changed');
  assert.deepEqual(applyBoothRole(g(), undefined, 0.5).grammar, g(), 'a song the booth did not place is untouched');
  const set = planSet(HOUR);
  const br = set.tracks.find((t) => t.role === 'breather');
  if (br) assert.equal(generatePulseTrack(br).character?.dares?.length ?? 0, 0, 'a breather takes no dares');
});

test('library cues name a real mood set; screens without WebGL2 or with low power never get one', async () => {
  const { LIBRARY_MOODS } = await import('../services/visual/notefield/library');
  const set = planSet(HOUR);
  let seen = 0;
  for (const plan of set.tracks) {
    const t = generatePulseTrack(plan);
    const show = designShow(t, { role: plan.role, library: true });
    for (const c of show.cues) {
      if (c.source !== 'library') continue;
      seen++;
      assert.ok((LIBRARY_MOODS[c.library!.mood] as readonly string[]).includes(c.library!.set));
      assert.match(c.intent, /From the library/);
    }
    for (const c of designShow(t, { role: plan.role, library: false }).cues) assert.notEqual(c.source, 'library');
    for (const c of designShow(t, { role: plan.role, lowPower: true }).cues) assert.equal(c.source, 'notefield');
    const uniq = show.cues.filter((c, i) => t.sections[i]?.isUnique);
    for (const c of uniq) assert.equal(c.source, 'notefield', 'the only-yours part is always NoteField');
  }
  assert.ok(seen > 0, 'the gallery reaches for the library some of the time');
});

test('the score spectrum puts kicks in the sub and notes at their pitch', async () => {
  const { scoreSpectrum, SPEC_BINS } = await import('../services/visual/notefield/scoreSpectrum');
  const score = { notes: [{ beat: 0, len: 2, midi: 69, vel: 1, layer: 'lead' }], hits: [{ beat: 1, kind: 'kick', vel: 1 }] } as never;
  const s = scoreSpectrum(score, 1.02);
  assert.equal(s.bytes.length, SPEC_BINS * 2);
  const a440 = Math.round(440 / (22050 / SPEC_BINS));
  assert.ok(s.bytes[a440] > 100, 'A440 lights its bin');
  assert.ok(s.bytes[1] > 100 && s.bass > 0.1, 'kick fills the sub');
  assert.ok(s.bytes[300] < 20, 'no hats, quiet air');
  const silent = scoreSpectrum(score, 40);
  assert.equal(silent.level, 0);
});

test('taste features include the booth, gallery and review buckets, and the trends roll up', async () => {
  const { songFeatures, tasteTrends } = await import('../services/pulse/taste');
  const set = planSet(HOUR);
  const t = generatePulseTrack(set.tracks[0]);
  const f = songFeatures(t, { booth: set.booth });
  for (const p of ['dj:', 'journey:', 'vj:', 'artist:', 'review:']) assert.ok(f.some((k: string) => k.startsWith(p)), p);
  for (const k of f) assert.match(k, /^[a-z]+:[A-Za-z0-9-]{1,40}$/);
  assert.ok(typeof tasteTrends === 'function');
});
