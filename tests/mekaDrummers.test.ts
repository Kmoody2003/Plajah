// MEKA drummers: every groove × drummer preset plays sanely; takes are deterministic for a seed and
// differ between seeds; timing stays within bounds of the swung grid; full fills land only at the
// end of every 4/8/16 bars and pickups only at four-bar ends; a crash follows each full fill (the
// loop wraps to bar 0); loops don't repeat verbatim; swing and per-drum lean move hits the right
// way; era kits load onto the drummer layout with sampler grit; applying a preset lands patterns in
// the Group. Pure — tsx --test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGrooveDoc } from '../services/melos/beats/grooveDoc';
import { MAX_HUMAN_MS, grooveBars, laneBars, performDrums, seedOf, swingPos, toPatterns, type Drummer } from '../services/melos/beats/drummers/performer';
import { DRUMMERS, GROOVES, STYLE_FAMILIES, drummerById, grooveById } from '../services/melos/beats/drummers/styles';
import { DRUMMER_PRESETS, applyDrummerPreset, drummerPresetById, drummerPreviewPattern, findDrummerPreset } from '../services/melos/beats/drummers/library';
import { ERA_KITS, applyEraKit, eraKitById } from '../services/melos/beats/drummers/eraKits';
import { DRUM_ROLES, ROLE_SLOT, drummerLayoutPads, resolveRolePads } from '../services/melos/beats/drummers/roles';

const BARS = 16;

test('library: every family has grooves and at least two drummers; ids unique; lanes well-formed', () => {
  for (const f of STYLE_FAMILIES) {
    assert.ok(GROOVES.some((g) => g.family === f.id), `grooves for ${f.id}`);
    assert.ok(DRUMMERS.filter((d) => d.family === f.id).length >= 2, `drummers for ${f.id}`);
  }
  assert.equal(new Set(GROOVES.map((g) => g.id)).size, GROOVES.length);
  assert.equal(new Set(DRUMMERS.map((d) => d.id)).size, DRUMMERS.length);
  assert.equal(new Set(DRUMMER_PRESETS.map((p) => p.id)).size, DRUMMER_PRESETS.length);
  for (const g of GROOVES) {
    assert.ok(g.tempo[0] <= g.bpm && g.bpm <= g.tempo[1], `${g.id} bpm in range`);
    assert.ok(eraKitById(g.kit), `${g.id} kit ${g.kit}`);
    for (const [role, lane] of Object.entries(g.lanes)) {
      assert.ok((DRUM_ROLES as string[]).includes(role), `${g.id} role ${role}`);
      assert.match(lane!.replace(/[\s|]/g, ''), /^[.xXgofrqtT]+$/, `${g.id}.${role} characters`);
      assert.equal(lane!.replace(/[\s|]/g, '').length % 16, 0, `${g.id}.${role} whole bars`);
    }
    assert.ok(DRUMMER_PRESETS.some((p) => p.groove.id === g.id), `${g.id} has a drummer`);
  }
  for (const d of DRUMMERS) for (const gid of d.grooves) assert.ok(grooveById(gid), `${d.id} → ${gid}`);
  // Original names only: no artist or drum-machine brand names in the library.
  const text = JSON.stringify({ GROOVES, DRUMMERS, ERA_KITS, STYLE_FAMILIES }).toLowerCase();
  for (const banned of ['roland', 'linn', 'akai', 'e-mu', 'emu sp', 'tr-808', 'tr-909', 'mpc', 'sp-1200', 'amen', 'funky drummer', 'apache', 'think break', 'dilla', 'questlove', 'stubblefield']) {
    assert.ok(!text.includes(banned), `no "${banned}" in presets`);
  }
});

test('every preset performs sanely for 16 bars', () => {
  for (const p of DRUMMER_PRESETS) {
    const perf = performDrums({ groove: p.groove, drummer: p.drummer, bars: BARS, seed: seedOf(p.id) });
    assert.equal(perf.barInfo.length, BARS);
    assert.ok(perf.hits.length >= BARS * 3, `${p.id} plays`);
    for (const h of perf.hits) {
      assert.ok(h.vel >= 1 && h.vel <= 127, `${p.id} vel ${h.vel}`);
      assert.ok(h.pos >= 0 && h.pos < BARS * 16 + 1, `${p.id} pos ${h.pos}`);
      assert.ok(Number.isFinite(h.pos));
    }
    const pats = toPatterns(perf, drummerLayoutPads(0), p.name, () => 'x');
    assert.equal(pats.length, 4);
    for (const pat of pats) {
      assert.equal(pat.length, 64);
      for (const row of Object.values(pat.steps)) for (const [k, s] of Object.entries(row)) {
        assert.ok(Number(k) >= 0 && Number(k) < 64);
        assert.ok(s.micro === undefined || Math.abs(s.micro) <= 0.5, `${p.id} micro ${s.micro}`);
      }
    }
  }
});

test('deterministic for a seed; another seed is another take', () => {
  for (const p of DRUMMER_PRESETS.slice(0, 30)) {
    const a = performDrums({ groove: p.groove, drummer: p.drummer, bars: 8, seed: 42 });
    const b = performDrums({ groove: p.groove, drummer: p.drummer, bars: 8, seed: 42 });
    assert.deepEqual(a, b, `${p.id} same seed`);
    const c = performDrums({ groove: p.groove, drummer: p.drummer, bars: 8, seed: 43 });
    assert.notDeepEqual(a.hits, c.hits, `${p.id} new seed`);
  }
});

test('timing offsets stay within bounds of the swung grid', () => {
  for (const p of DRUMMER_PRESETS) {
    const bpm = p.tempo[0];
    const stepMs = 60000 / bpm / 4;
    const perf = performDrums({ groove: p.groove, drummer: p.drummer, bars: 8, bpm, seed: seedOf(p.id + 'timing') });
    for (const h of perf.hits) {
      const offMs = (h.pos - h.swung) * stepMs;
      // pos is clamped at 0 for the very first hit of the loop, so only the upper bound is exact there.
      if (h.swung > 0.5) assert.ok(Math.abs(offMs) <= MAX_HUMAN_MS + 0.5, `${p.id} off ${offMs.toFixed(1)} ms`);
      // Swing never moves a hit more than half a beat.
      assert.ok(Math.abs(h.swung - h.grid) <= 2, `${p.id} swing ${h.swung - h.grid}`);
    }
  }
});

test('a machine drummer with no push, lean or scatter lands exactly on the swung grid', () => {
  const machine: Drummer = { ...drummerById('ozzie')!, feel: { swing: 50, swingGrid: 16, pushMs: 0, jitterMs: 0 } };
  const perf = performDrums({ groove: grooveById('hh-electro')!, drummer: machine, bars: 4, seed: 7 });
  for (const h of perf.hits) assert.ok(Math.abs(h.pos - h.grid) < 1e-3, `${h.role} ${h.pos} vs ${h.grid}`);
});

test('swing: 50 is straight, 66.7 puts the offbeat 16th on the triplet, 8th swing moves the and', () => {
  assert.equal(swingPos(1, 50, 16), 1);
  assert.ok(Math.abs(swingPos(1, 66.667, 16) - 4 / 3) < 1e-3);
  assert.equal(swingPos(0, 75, 16), 0);
  assert.equal(swingPos(4, 75, 16), 4);
  assert.ok(Math.abs(swingPos(2, 66.667, 8) - 8 / 3) < 1e-3);
  assert.ok(swingPos(3, 60, 8) > 3 && swingPos(3, 60, 8) < 4);
});

test('per-drum lean: the neo-soul snare drags and the kick rushes', () => {
  const ayo = drummerById('ayo')!;
  const perf = performDrums({ groove: grooveById('neo-lean')!, drummer: ayo, bars: 16, seed: 99, fillEvery: 0 });
  const stepMs = 60000 / perf.bpm / 4;
  const mean = (role: string) => {
    const hs = perf.hits.filter((h) => h.role === role && h.part === 'groove' && h.swung > 0.5);
    return hs.reduce((s, h) => s + (h.pos - h.swung) * stepMs, 0) / hs.length;
  };
  assert.ok(mean('snare') - mean('kick') > 25, `snare ${mean('snare').toFixed(1)} vs kick ${mean('kick').toFixed(1)}`);
});

test('fills land at the end of every 4, 8 and 16 bars; pickups only at four-bar ends', () => {
  for (const every of [4, 8, 16] as const) {
    for (const p of DRUMMER_PRESETS) {
      const perf = performDrums({ groove: p.groove, drummer: p.drummer, bars: 32, seed: seedOf(p.id + every), fillEvery: every });
      perf.barInfo.forEach((b, i) => {
        assert.equal(b.fill === 'full', (i + 1) % every === 0, `${p.id} every ${every} bar ${i}`);
        if (b.fill === 'pickup') assert.equal((i + 1) % 4, 0, `${p.id} pickup bar ${i}`);
      });
      for (const h of perf.hits) {
        const bar = Math.floor(h.grid / 16);
        if (h.part === 'fill') assert.equal(perf.barInfo[bar].fill, 'full', `${p.id} fill note in bar ${bar}`);
        if (h.part === 'pickup') assert.equal(perf.barInfo[bar].fill, 'pickup');
      }
      for (let i = 0; i < 32; i++) {
        if (perf.barInfo[i].fill !== 'full') continue;
        const from = 16 - p.drummer.fills.beats * 4;
        assert.ok(perf.hits.some((h) => h.part === 'fill' && h.grid >= i * 16 + from - 0.2 && h.grid < (i + 1) * 16), `${p.id} fill notes in bar ${i}`);
        // The groove makes room: no groove hits inside the fill window.
        assert.ok(!perf.hits.some((h) => (h.part === 'groove' || h.part === 'ghost') && h.grid >= i * 16 + from && h.grid < (i + 1) * 16), `${p.id} fill window clear in bar ${i}`);
      }
    }
  }
});

test('crash on the downbeat after every full fill, wrapping to bar 0', () => {
  for (const p of DRUMMER_PRESETS.filter((x) => x.drummer.fills.crash)) {
    const perf = performDrums({ groove: p.groove, drummer: p.drummer, bars: 16, seed: seedOf(p.id + 'crash'), fillEvery: 8 });
    for (let bar = 0; bar < 16; bar++) {
      const prev = perf.barInfo[(bar + 15) % 16];
      const hasCrash = perf.hits.some((h) => h.role === 'crash' && h.part === 'crash' && h.grid === bar * 16);
      assert.equal(hasCrash, prev.fill === 'full', `${p.id} crash bar ${bar}`);
      assert.equal(perf.barInfo[bar].crash, prev.fill === 'full');
    }
  }
  // A drummer who doesn't crash, doesn't.
  const nova = DRUMMER_PRESETS.find((x) => x.drummer.id === 'nova')!;
  const perf = performDrums({ groove: nova.groove, drummer: nova.drummer, bars: 8, seed: 1 });
  assert.ok(!perf.hits.some((h) => h.part === 'crash'));
});

test('loops don\'t repeat verbatim: groove bars vary in notes, not only in feel', () => {
  for (const p of DRUMMER_PRESETS) {
    const perf = performDrums({ groove: p.groove, drummer: p.drummer, bars: 16, seed: seedOf(p.id + 'vary'), fillEvery: 0 });
    const gb = grooveBars(p.groove);
    const shape = (bar: number) => perf.hits.filter((h) => Math.floor(h.grid / 16) === bar).map((h) => `${h.role}@${(h.grid - bar * 16).toFixed(2)}`).sort().join(' ');
    const velShape = (bar: number) => perf.hits.filter((h) => Math.floor(h.grid / 16) === bar).map((h) => h.vel).join(' ');
    const shapes = new Set<string>();
    for (let bar = gb; bar < 16; bar += gb) shapes.add(shape(bar));
    // Machine-steady drummers may keep the notes; everyone else changes something.
    const steady = p.drummer.vary.kick + p.drummer.vary.hats + p.drummer.vary.drop + p.drummer.touch.ghosts + p.drummer.hats.openness + p.drummer.hats.rolls < 0.2;
    if (!steady) assert.ok(shapes.size > 1, `${p.id} bars all identical`);
    if (p.drummer.touch.velJitter > 0) assert.notEqual(velShape(gb), velShape(gb * 2), `${p.id} velocities identical`);
  }
});

test('ghost notes are soft; accents are louder than plain hits', () => {
  const pell = DRUMMER_PRESETS.find((x) => x.id === 'funk-16:pell')!;
  const perf = performDrums({ groove: pell.groove, drummer: pell.drummer, bars: 16, seed: 5, fillEvery: 0 });
  const ghosts = perf.hits.filter((h) => h.part === 'ghost');
  assert.ok(ghosts.length > 16, 'a ghost-note talker plays ghosts');
  assert.ok(ghosts.every((h) => h.vel <= pell.drummer.touch.ghostVel[1]));
  const backbeat = perf.hits.filter((h) => h.role === 'snare' && h.part === 'groove');
  assert.ok(Math.min(...backbeat.map((h) => h.vel)) > Math.max(...ghosts.map((h) => h.vel)));
});

test('trap hands roll: 32nds and triplets show up in the hats', () => {
  const p = drummerPresetById('hh-trap:nova')!;
  const perf = performDrums({ groove: p.groove, drummer: p.drummer, bars: 8, seed: 11 });
  const offGrid = perf.hits.filter((h) => h.role === 'chat' && Math.abs(h.grid - Math.round(h.grid)) > 0.1);
  assert.ok(offGrid.length > 10, `rolls: ${offGrid.length}`);
  const pats = toPatterns(perf, drummerLayoutPads(0), 'trap', () => 'id');
  assert.ok(pats.some((pt) => pt.melo?.[ROLE_SLOT.chat]), 'roll notes beyond one per 16th go to the note lane');
});

test('lane parsing: spaces and bars', () => {
  assert.deepEqual(laneBars('x... x... x... x... | X... .... .... ....'), ['x...x...x...x...', 'X...............']);
  assert.deepEqual(laneBars('x...'), ['x...............']);
});

test('roles map onto the starter kit, an era kit and a recorded-style kit by name', () => {
  const doc = newGrooveDoc('Test', 'u');
  const starter = resolveRolePads(doc, 0);
  assert.equal(starter.kick, 0);
  assert.equal(starter.snare, 4);
  assert.equal(starter.chat, 8);
  assert.equal(starter.ohat, 9);
  assert.equal(starter.clap, 5);
  assert.notEqual(starter.crash, 14, 'the FX pad is no crash');
  for (const r of DRUM_ROLES) assert.ok(starter[r] !== undefined, `starter kit plays ${r}`);

  applyEraKit(doc, 1, eraKitById('era-sp12')!);
  const era = resolveRolePads(doc, 1);
  for (const r of DRUM_ROLES) assert.equal(era[r], 16 + ROLE_SLOT[r], `era layout ${r}`);

  // A recorded-kit-shaped Group: different slots, real drum names.
  const names = ['Kick', 'Kick Soft', 'Snare', 'Rimshot', 'Closed Hat', 'Foot Hat', 'Half Hat', 'Open Hat', 'Tom Hi', 'Floor Tom', 'Floor Tom 2', 'Crash', 'Ride', 'Ride Bell', 'Crash 2', 'Snare Brush'];
  names.forEach((n, i) => Object.assign(doc.kit[i], { name: n, empty: false }));
  const rec = resolveRolePads(doc, 0);
  assert.equal(rec.kick, 0); assert.equal(rec.kick2, 1); assert.equal(rec.snare, 2); assert.equal(rec.snare2, 3);
  assert.equal(rec.chat, 4); assert.equal(rec.phat, 5); assert.equal(rec.ohat, 7); assert.equal(rec.tomHi, 8);
  assert.equal(rec.tomLow, 9); assert.equal(rec.crash, 11); assert.equal(rec.ride, 12);
});

test('era kits: drum-machine and sampler characters on the drummer layout', () => {
  assert.ok(ERA_KITS.some((k) => k.character === 'machine') && ERA_KITS.some((k) => k.character === 'sampler'));
  const doc = newGrooveDoc('Test', 'u');
  for (const kit of ERA_KITS) {
    applyEraKit(doc, 0, kit);
    for (const r of DRUM_ROLES) {
      const pad = doc.kit[ROLE_SLOT[r]];
      assert.equal(pad.source, 'synth', `${kit.id} ${r}`);
      assert.ok(pad.drumSynth, `${kit.id} ${r} drum synth`);
      const crush = pad.inserts?.find((f) => f.type === 'bitcrush');
      if (kit.grit) {
        assert.ok(crush && crush.params.bits <= 14, `${kit.id} grit`);
        assert.equal(pad.filter.type, 'lowpass');
      } else assert.ok(!crush, `${kit.id} clean`);
    }
    assert.equal(doc.kit[ROLE_SLOT.chat].choke, doc.kit[ROLE_SLOT.ohat].choke);
  }
  const sp = eraKitById('era-sp12')!;
  assert.ok(sp.grit!.bits === 12 && sp.grit!.semis < 0, '12-bit and pitched down');
});

test('applying a preset loads the kit, writes 4-bar patterns into the Group and sets the tempo', () => {
  const doc = newGrooveDoc('Test', 'u');
  doc.swing = 0.3;
  const p = drummerPresetById('dnb-rolling:kade')!;
  const res = applyDrummerPreset(doc, p, { bank: 1, seed: 3, kit: 'era', setTempo: true });
  assert.equal(res.kitLoaded, 'Chop Sampler');
  assert.equal(res.patternIds.length, 2, '8-bar phrase = two patterns');
  assert.equal(doc.bpm, 174);
  assert.equal(doc.swing, 0);
  for (const id of res.patternIds) {
    const pat = doc.patterns.find((x) => x.id === id)!;
    assert.equal(pat.groupIdx, 1);
    for (const pad of Object.keys(pat.steps).map(Number)) assert.ok(pad >= 16 && pad < 32, `pad ${pad} in Group B`);
  }
  // Tempo is clamped to the style's range.
  const t = applyDrummerPreset(doc, drummerPresetById('hh-trap:nova')!, { bank: 0, seed: 1, kit: 'keep', setTempo: true, bpm: 300, bars: 4 });
  assert.equal(doc.bpm, 160);
  assert.equal(t.kitLoaded, null);
  assert.equal(t.patternIds.length, 1);
});

test('search and previews', () => {
  assert.equal(findDrummerPreset('trap nova')?.id, 'hh-trap:nova');
  assert.equal(findDrummerPreset('neo lean')?.groove.id, 'neo-lean');
  assert.ok(findDrummerPreset('jungle')?.groove.family === 'dnb');
  for (const p of DRUMMER_PRESETS) assert.equal(drummerPreviewPattern(p).length, 16);
});

test('drum synth presets: every engine has some, ids unique, pads own their patch', async () => {
  const { DRUM_ENGINES, DRUM_SYNTH_PRESETS, drumSynthPresetsFor, presetPatch, presetOfPatch } = await import('../services/melos/beats/drumSynthPresets');
  for (const e of DRUM_ENGINES) assert.ok(drumSynthPresetsFor(e).length >= 2, `${e} has presets`);
  assert.equal(new Set(DRUM_SYNTH_PRESETS.map((p) => p.id)).size, DRUM_SYNTH_PRESETS.length);
  assert.equal(new Set(DRUM_SYNTH_PRESETS.map((p) => p.name)).size, DRUM_SYNTH_PRESETS.length);
  const p = DRUM_SYNTH_PRESETS[0];
  const a = presetPatch(p);
  a.params.tune = 999;
  assert.notEqual(p.patch.params.tune, 999, 'copy, not shared');
  assert.equal(presetOfPatch(a)?.id, p.id);
  for (const x of DRUM_SYNTH_PRESETS) assert.ok(!/\b(roland|akai|mpc|linn|emu|e-mu|oberheim|tr-?\d)/i.test(x.name), x.name);
});

// ── Arrange bridges: variations + fills before changes ───────────────────────────────────────
import { fillsBeforeChanges, makeVariation } from '../services/melos/beats/arrangeBridges';
import { addScene, addSection } from '../services/melos/beats/songSections';

test('variation: same Group, keeps the backbone, leaves the source alone', () => {
  const doc = newGrooveDoc('u', 'Test');
  const src = doc.patterns[0];
  const kick = doc.kit.findIndex((k) => /kick/i.test(k.name));
  const snare = doc.kit.findIndex((k) => /snare/i.test(k.name));
  const hat = doc.kit.findIndex((k) => /closed hat/i.test(k.name));
  src.steps = { [kick]: { 0: { v: 120 }, 6: { v: 100 }, 8: { v: 110 } }, [snare]: { 4: { v: 110 }, 12: { v: 110 } }, [hat]: Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i * 2, { v: 90 }])) };
  const before = JSON.stringify(src.steps);
  const v = makeVariation(doc, src.id, 'vary')!;
  assert.ok(v);
  assert.equal(JSON.stringify(src.steps), before, 'source untouched');
  assert.equal(doc.patterns[1].id, v.id, 'inserted right after the source');
  assert.equal(v.groupIdx, src.groupIdx);
  assert.equal(v.name, `${src.name} · var`);
  assert.ok(v.steps[kick][0] && v.steps[kick][8], 'downbeat kicks stay');
  assert.ok(v.steps[snare][4] && v.steps[snare][12], 'backbeats stay');
  assert.notEqual(JSON.stringify(v.steps), before, 'something changed');
  const v2 = makeVariation(doc, src.id, 'copy')!;
  assert.equal(v2.name, `${src.name} · var 2`);
  assert.equal(JSON.stringify(v2.steps), before, 'copy is exact');
});

test('fills before changes: one fill bar before each new scene, idempotent, Timeline in step', () => {
  const doc = newGrooveDoc('u', 'Test');
  const a = doc.patterns[0];
  const snare = doc.kit.findIndex((k) => /snare/i.test(k.name));
  a.steps = { [snare]: { 4: { v: 110 }, 12: { v: 110 } } };
  const verse = addScene(doc, { 0: a.id }, 'Verse');
  const hookPat = makeVariation(doc, a.id, 'copy')!;
  const hook = addScene(doc, { 0: hookPat.id }, 'Hook');
  addSection(doc, verse.id, 8); addSection(doc, hook.id, 8); addSection(doc, verse.id, 8);
  const placed = fillsBeforeChanges(doc);
  assert.equal(placed, 2);
  const secs = doc.sections!;
  assert.deepEqual(secs.map((s) => s.bars), [7, 1, 7, 1, 8], 'total length unchanged');
  const fillScene = doc.scenes!.find((s) => s.id === secs[1].sceneId)!;
  const fillPat = doc.patterns.find((p) => p.id === fillScene.slots[0])!;
  assert.ok(Object.keys(fillPat.steps[snare]).some((s) => Number(s) >= 12 && Number(s) !== 12), 'a fill was written');
  assert.equal(fillsBeforeChanges(doc), 0, 'running again adds nothing');
  const track = doc.arrangement.find((t) => t.songGroup === 0)!;
  assert.equal(track.clips.filter((c) => c.sectionId).length, 5, 'one clip per section on the Group track');
});

// ── Pattern → scene in one move ──────────────────────────────────────────────────────────────
import { assignToScene, duplicatePattern, newEmptyScene, scenesUsing } from '../services/melos/beats/arrangeBridges';
import { newGroupPattern } from '../services/melos/beats/songSections';

test('pattern to scene: new scene, assign per Group, duplicate, song follows', () => {
  const doc = newGrooveDoc('u', 'Test');
  const a1 = doc.patterns[0];
  const sc = newEmptyScene(doc);
  assert.equal(sc.name, 'Scene 1');
  assert.deepEqual(sc.slots, {});
  assignToScene(doc, sc.id, 0, a1.id);
  assert.equal(sc.slots[0], a1.id);
  // A pattern from another Group can't take Group A's slot.
  const b1 = newGroupPattern(doc, 1);
  assignToScene(doc, sc.id, 0, b1.id);
  assert.equal(sc.slots[0], a1.id);
  assignToScene(doc, sc.id, 1, b1.id);
  assert.deepEqual(scenesUsing(doc, b1.id).map((s) => s.id), [sc.id]);
  // Duplicate: right after, same Group, "copy" names, steps deep-copied.
  a1.steps = { 0: { 0: { v: 100 } } };
  const c = duplicatePattern(doc, a1.id)!;
  assert.equal(c.name, `${a1.name} copy`);
  assert.equal(doc.patterns[1].id, c.id);
  assert.equal(c.groupIdx ?? 0, a1.groupIdx ?? 0);
  c.steps[0][0].v = 50;
  assert.equal(a1.steps[0][0].v, 100);
  assert.equal(duplicatePattern(doc, a1.id)!.name, `${a1.name} copy 2`);
  // Silence a Group in the scene; the song's section clips follow the scene.
  addSection(doc, sc.id, 2);
  assignToScene(doc, sc.id, 1, null);
  assert.equal(sc.slots[1], null);
  const groupB = doc.arrangement.find((t) => t.songGroup === 1);
  assert.ok(!groupB || !groupB.clips.length, 'Group B has no clips once silent');
  assert.equal(newEmptyScene(doc).name, 'Scene 2');
});
