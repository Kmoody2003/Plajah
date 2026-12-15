import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ARP_ORDERS } from '../services/melos/arp';
import { FACTORY_PRESETS as ONDA_PRESETS } from '../services/melos/instruments/onda/presets';
import { serializePatch as serializeOndaPatch } from '../services/melos/instruments/onda/patch';
import { WAVETABLES as ONDA_TABLES } from '../services/melos/instruments/onda/wavetables';
import { VOLTA_PRESETS, VOLTA_CATEGORY_ORDER } from '../services/melos/instruments/volta/presets';
import { newVoltaPatch, serializeVoltaPatch, deserializeVoltaPatch } from '../services/melos/instruments/volta/patch';
import { AURA_PRESETS, AURA_CATEGORY_ORDER } from '../services/melos/instruments/aura/presets';
import { A as AURA_A } from '../services/melos/instruments/aura/params';
import { BAJO_PRESETS } from '../services/melos/instruments/bajo/presets';
import { G as BAJO_G } from '../services/melos/instruments/bajo/params';
import { newBajoPatch, serializeBajoPatch, deserializeBajoPatch } from '../services/melos/instruments/bajo/patch';
import { VELA_PRESETS } from '../services/melos/instruments/vela/presets';
import { CANTUS_PRESETS, ISON_PRESETS, PNEUMA_PRESETS } from '../services/melos/instruments/vela/suite';
import { ARCO_PRESETS, CORNU_PRESETS, AULOS_PRESETS } from '../services/melos/instruments/orchestra/presets';
import { LYRA_PRESETS } from '../services/melos/instruments/lyra/presets';
import { SOMA_PRESETS } from '../services/melos/instruments/soma/presets';
import { SOMA_PRESET_DRUM } from '../services/melos/instruments/soma/drumKnowledge';
import { TONOS_PRESETS } from '../services/melos/instruments/tonos/presets';
import { applyPresetToDoc, listPresets } from '../services/melos/beats/presetHub';
import { makeInstrumentTrack } from '../services/melos/beats/instrumentFactory';
import { newGrooveDoc, type InstrumentType } from '../services/melos/beats/grooveDoc';
import { applyNoteFx, newNoteFxDevice, resolveChain, trackChain } from '../services/melos/beats/noteFx';
import { CHORDS, PROGRESSIONS, chordFamily } from '../services/melos/theory';
import { chordSymbol, parseChordSymbol } from '../services/melos/beats/chordAssist';
import { untaggedProgressionIds, progressionsByGenre } from '../services/melos/progressionRepo';
import {
  AUDITION_ENGINES,
  AUDITION_VIBES,
  auditionEngineCounts,
  buildAuditionTrack,
  expandAuditionChord,
  filterAuditionPresets,
  getAuditionCatalog,
} from '../services/melos/beats/presetAuditionCatalog';
import {
  MIDI_EMOTIONS,
  MIDI_ERAS,
  MIDI_GENRES,
  MIDI_PRESETS,
  filterMidiPresets,
  midiPresetChordSymbols,
  midiPresetFacets,
  renderMidiPresetNotes,
  renderMidiPresetToClip,
} from '../services/melos/midiPresets';

const VALID_ARP_ORDERS = new Set(ARP_ORDERS.map((o) => o.id));

function assertFirestoreSafe(val: unknown, path: string): void {
  assert.notEqual(val, undefined, `undefined at ${path}`);
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) {
      assert.ok(!Array.isArray(val[i]), `nested array at ${path}[${i}]`);
      assertFirestoreSafe(val[i], `${path}[${i}]`);
    }
  } else if (val && typeof val === 'object') {
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      assertFirestoreSafe(v, `${path}.${k}`);
    }
  }
}

test('ONDA production preset bank: 100+ unique patches, valid tables, Arp & Gated sections, Firestore-safe', () => {
  assert.ok(ONDA_PRESETS.length >= 100, `expected >= 100 ONDA presets, got ${ONDA_PRESETS.length}`);
  const validTables = new Set(ONDA_TABLES.map((t) => t.id));
  const names = new Set<string>();
  let arpCount = 0;
  let gatedCategoryCount = 0;
  let hardGateCount = 0;

  for (const p of ONDA_PRESETS) {
    assert.ok(!names.has(p.name), `duplicate ONDA preset name "${p.name}"`);
    names.add(p.name);
    for (const t of p.tables) {
      if (t) assert.ok(validTables.has(t), `${p.name} invalid wavetable "${t}"`);
    }
    for (const [k, v] of Object.entries(p.params)) {
      assert.ok(Number.isFinite(Number(k)) && Number.isFinite(v), `${p.name} non-finite param ${k}=${v}`);
    }
    if (p.arp?.enabled) {
      arpCount++;
      assert.ok(VALID_ARP_ORDERS.has(p.arp.order!), `${p.name} invalid arp order ${p.arp.order}`);
      assert.ok((p.arp.rate ?? 0) >= 1, `${p.name} arp rate must be steps/beat >= 1`);
    }
    if (p.category === 'Gated') {
      gatedCategoryCount++;
      assert.ok((p.motions?.length ?? 0) >= 1 || Boolean(p.gate), `${p.name} Gated preset must define DSP motions or NoteFX gate`);
    }
    if (p.gate) {
      hardGateCount++;
      assert.ok(p.gate.rate >= 1, `${p.name} gate rate must be steps/beat >= 1`);
      assert.ok(!p.gate.pattern.includes('.'), `${p.name} gate pattern must use '-' (not '.') for rests`);
      assert.ok(p.gate.pattern.includes('-'), `${p.name} gate pattern should have rhythmic rests`);
    }
    assertFirestoreSafe(serializeOndaPatch(p), `onda:${p.name}`);
  }
  assert.ok(arpCount >= 12, `expected >= 12 ONDA Arp presets, got ${arpCount}`);
  assert.ok(gatedCategoryCount >= 12, `expected >= 12 ONDA Gated presets, got ${gatedCategoryCount}`);
  assert.ok(hardGateCount >= 6, `expected >= 6 ONDA NoteFX hard-gated presets, got ${hardGateCount}`);
});

test('VOLTA production preset bank: 65+ circuit patches across all 11 categories including Arp, Gated, FX & Discovered by Pulse', () => {
  assert.ok(VOLTA_PRESETS.length >= 65, `expected >= 65 VOLTA presets, got ${VOLTA_PRESETS.length}`);
  assert.equal(VOLTA_CATEGORY_ORDER.length, 11);
  const ids = new Set<string>();
  const names = new Set<string>();
  let arpCount = 0;
  let gateCount = 0;

  for (const p of VOLTA_PRESETS) {
    assert.ok(!ids.has(p.id), `duplicate VOLTA id ${p.id}`);
    assert.ok(!names.has(p.name), `duplicate VOLTA name ${p.name}`);
    ids.add(p.id);
    names.add(p.name);
    const patch = newVoltaPatch(p);
    const ser = serializeVoltaPatch(patch);
    assertFirestoreSafe(ser, `volta:${p.id}`);
    const back = deserializeVoltaPatch(ser);
    assert.ok(back && back.presetId === p.id, `VOLTA roundtrip failed for ${p.id}`);
    if (p.arp?.enabled) {
      arpCount++;
      assert.ok(VALID_ARP_ORDERS.has(p.arp.order!), `${p.id} invalid arp order ${p.arp.order}`);
      assert.ok((p.arp.rate ?? 0) >= 1, `${p.id} arp rate must be >= 1`);
    }
    if (p.gate) {
      gateCount++;
      assert.ok(p.gate.rate >= 1, `${p.id} gate rate must be >= 1`);
      assert.ok(!p.gate.pattern.includes('.'), `${p.id} gate pattern must use '-' not '.'`);
      assert.ok(p.gate.pattern.includes('-'), `${p.id} gate pattern should contain '-' rests`);
    }
  }
  assert.ok(arpCount >= 8, `expected >= 8 VOLTA Arp presets, got ${arpCount}`);
  assert.ok(gateCount >= 8, `expected >= 8 VOLTA Gated presets, got ${gateCount}`);
  for (const cat of VOLTA_CATEGORY_ORDER) {
    assert.ok(VOLTA_PRESETS.some((p) => p.category === cat), `empty VOLTA category ${cat}`);
  }
});

test('AURA & BAJO expanded banks: dedicated Arp, Gated, EDM, Hip-Hop, R&B, Cinematic, FX & Discovered by Pulse banks', () => {
  assert.ok(AURA_PRESETS.length >= 130);
  assert.equal(AURA_CATEGORY_ORDER.length, 14);
  for (const p of AURA_PRESETS) {
    for (const [k, v] of Object.entries(p.params)) {
      assert.ok(Number.isFinite(Number(k)) && Number.isFinite(v), `AURA ${p.id} invalid param key/val ${k}=${v}`);
    }
  }
  for (const p of SOMA_PRESETS) {
    for (const [k, v] of Object.entries(p.params)) {
      assert.ok(Number.isFinite(Number(k)) && Number.isFinite(v), `SOMA ${p.id} invalid param key/val ${k}=${v}`);
    }
  }
  const auraArps = AURA_PRESETS.filter((p) => p.category === 'arpSeq');
  const auraGates = AURA_PRESETS.filter((p) => p.category === 'gatedPulse');
  assert.ok(auraArps.length >= 10 && auraArps.every((p) => p.arp?.enabled), 'all AURA arpSeq presets must enable arp');
  assert.ok(auraGates.length >= 10 && auraGates.every((p) => p.params[AURA_A.GATE_ON] === 1), 'all AURA gatedPulse presets must enable A.GATE_ON');

  assert.ok(BAJO_PRESETS.length >= 100, `expected >= 100 BAJO presets, got ${BAJO_PRESETS.length}`);
  const bajoIds = new Set<string>();
  let bajoGated = 0;
  let bajoArp = 0;
  for (const p of BAJO_PRESETS) {
    assert.ok(!bajoIds.has(p.id), `duplicate BAJO id ${p.id}`);
    bajoIds.add(p.id);
    const ser = serializeBajoPatch(newBajoPatch(p));
    assertFirestoreSafe(ser, `bajo:${p.id}`);
    assert.ok(deserializeBajoPatch(ser), `BAJO deserialize failed for ${p.id}`);
    if (p.genre === 'Gated') {
      bajoGated++;
      assert.equal(p.params[BAJO_G.ENABLE], 1, `${p.id} must enable Ghost Gate`);
      assert.equal(p.grid?.length, 4, `${p.id} must have 4-band Ghost Gate grid`);
    }
    if (p.arp?.enabled) {
      bajoArp++;
      assert.ok(VALID_ARP_ORDERS.has(p.arp.order!), `${p.id} invalid arp order ${p.arp.order}`);
      assert.ok((p.arp.rate ?? 0) >= 1, `${p.id} arp rate must be >= 1`);
    }
  }
  assert.ok(bajoGated >= 8, `expected >= 8 BAJO Gated presets, got ${bajoGated}`);
  assert.ok(bajoArp >= 8, `expected >= 8 BAJO Arp presets, got ${bajoArp}`);
});

test('VELA suite, Orchestra (ARCO/CORNU/AULOS), LYRA, SOMA & TONOS all expanded cleanly', () => {
  assert.ok(VELA_PRESETS.length >= 40, `VELA count ${VELA_PRESETS.length}`);
  assert.ok(CANTUS_PRESETS.length >= 16, `CANTUS count ${CANTUS_PRESETS.length}`);
  assert.ok(ISON_PRESETS.length >= 15, `ISON count ${ISON_PRESETS.length}`);
  assert.ok(PNEUMA_PRESETS.length >= 15, `PNEUMA count ${PNEUMA_PRESETS.length}`);
  for (const p of [...VELA_PRESETS, ...CANTUS_PRESETS, ...ISON_PRESETS, ...PNEUMA_PRESETS]) {
    if (p.arp?.enabled) {
      assert.ok(VALID_ARP_ORDERS.has(p.arp.order!), `${p.id} invalid arp order`);
      assert.ok((p.arp.rate ?? 0) >= 1, `${p.id} invalid arp rate`);
    }
    if (p.gate) {
      assert.ok(p.gate.rate >= 1 && !p.gate.pattern.includes('.') && p.gate.pattern.includes('-'), `${p.id} invalid gate`);
    }
  }
  assert.ok(ARCO_PRESETS.length >= 16, `ARCO count ${ARCO_PRESETS.length}`);
  assert.ok(CORNU_PRESETS.length >= 16, `CORNU count ${CORNU_PRESETS.length}`);
  assert.ok(AULOS_PRESETS.length >= 16, `AULOS count ${AULOS_PRESETS.length}`);
  assert.ok(LYRA_PRESETS.length >= 150, `LYRA count ${LYRA_PRESETS.length}`);
  assert.ok(SOMA_PRESETS.length >= 70, `SOMA count ${SOMA_PRESETS.length}`);
  assert.ok(TONOS_PRESETS.length >= 210, `TONOS count ${TONOS_PRESETS.length}`);
  for (const s of SOMA_PRESETS) {
    assert.ok(SOMA_PRESET_DRUM[s.id], `SOMA preset ${s.id} missing from SOMA_PRESET_DRUM`);
  }
});

test('presetHub lists all 14 engines and applies/clears Arp & Gate NoteFX cleanly', () => {
  const engines: InstrumentType[] = [
    'onda', 'bajo', 'volta', 'aura', 'vela', 'cantus', 'ison', 'pneuma',
    'arco', 'cornu', 'aulos', 'lyra', 'soma', 'tonos',
  ];
  for (const eng of engines) {
    const list = listPresets(eng);
    assert.ok(list.length >= 15, `listPresets(${eng}) should have >= 15 entries, got ${list.length}`);
  }

  // Test VOLTA arp preset -> VOLTA gated preset -> VOLTA plain preset preserves user NoteFX
  const doc = newGrooveDoc('test');
  const track = makeInstrumentTrack('volta', 0);
  const userEcho = newNoteFxDevice('echo');
  track.instrument!.noteFx = [userEcho];
  doc.arrangement.push(track);

  assert.equal(applyPresetToDoc(doc, track.id, 'volta-arp-trance-euphoria'), true);
  assert.equal((track.instrument!.arp as { enabled?: boolean }).enabled, true);
  const arpChain = trackChain(track);
  assert.ok(arpChain?.arp?.enabled, 'trackChain must resolve enabled arp');
  const arpNotes = applyNoteFx(
    [{ key: 60, vel: 100, beat: 0, len: 2, src: 0 }, { key: 64, vel: 100, beat: 0, len: 2, src: 1 }, { key: 67, vel: 100, beat: 0, len: 2, src: 2 }],
    { pitch: [], arp: arpChain!.arp, rhythm: [] },
    { to: 2, key: null, seed: 1 },
  );
  assert.ok(arpNotes.length >= 6, `Arp preset should produce arpeggiated notes, got ${arpNotes.length}`);

  assert.equal(applyPresetToDoc(doc, track.id, 'volta-gate-ibiza-trance'), true);
  assert.equal((track.instrument!.arp as { enabled?: boolean }).enabled, false, 'switching away from Arp preset must disable preset arp');
  assert.ok(track.instrument!.noteFx?.some((d) => d.id === 'preset_gate' && d.kind === 'gate'), 'Gated preset must install preset_gate');
  assert.ok(track.instrument!.noteFx?.some((d) => d.id === userEcho.id), 'User NoteFX device must be preserved');
  // Run just the preset_gate on a 4-beat sustained note: pattern 'x-xx-xx-x-xx-x-x' has 10 'x' and 6 '-'
  const gateChain = resolveChain({ noteFx: track.instrument!.noteFx!.filter((d) => d.id === 'preset_gate') });
  assert.ok(gateChain, 'preset_gate chain must resolve');
  const gatedNotes = applyNoteFx([{ key: 60, vel: 100, beat: 0, len: 4, src: 0 }], gateChain!, { to: 4, key: null, seed: 1 });
  assert.equal(gatedNotes.length, 10, `expected 10 gated hits from 'x-xx-xx-x-xx-x-x', got ${gatedNotes.length}`);

  assert.equal(applyPresetToDoc(doc, track.id, 'volta-model-d-bass'), true);
  assert.ok(!track.instrument!.noteFx?.some((d) => d.id === 'preset_gate'), 'Plain preset must remove preset_gate');
  assert.ok(track.instrument!.noteFx?.some((d) => d.id === userEcho.id), 'User NoteFX device must still be preserved');

  // Verify orchestral presetHub application works too
  const arcoTrack = makeInstrumentTrack('arco', 1);
  doc.arrangement.push(arcoTrack);
  assert.equal(applyPresetToDoc(doc, arcoTrack.id, 'arco-trailer-marcato'), true);
  assert.equal(arcoTrack.name, 'Epic Trailer Marcato Strings');
});

test('expanded Rock/Metal/Nu-Metal/Cinema/Jazz chords & diatonic progressions round-trip cleanly', () => {
  assert.ok(CHORDS.length >= 100, `expected >= 100 chords, got ${CHORDS.length}`);
  assert.ok(CHORDS.filter((c) => chordFamily(c) === 'rock-metal').length >= 30);
  assert.ok(CHORDS.filter((c) => chordFamily(c) === 'cinematic-jazz').length >= 15);
  for (const c of CHORDS) {
    const sym = chordSymbol(2, c.id);
    const parsed = parseChordSymbol(sym);
    assert.ok(parsed, `failed to parse ${sym} (${c.id})`);
    assert.equal(parsed!.rootPc, 2, `wrong rootPc for ${sym}`);
    assert.deepEqual(CHORDS.find((x) => x.id === parsed!.chordId)!.intervals, c.intervals, `interval mismatch for ${sym}`);
  }
  assert.ok(PROGRESSIONS.length >= 55, `expected >= 55 diatonic progressions, got ${PROGRESSIONS.length}`);
  assert.deepEqual(untaggedProgressionIds(), [], 'every diatonic progression must be tagged in progressionRepo');
  assert.ok(progressionsByGenre('numetal').length >= 5);
  assert.ok(progressionsByGenre('metal').length >= 8);
  assert.ok(progressionsByGenre('rock').length >= 12);
});

test('MIDI Scoring & Rock/Metal/Nu-Metal Preset Library: 135+ presets across all genres, emotions, styles & eras', () => {
  assert.ok(MIDI_PRESETS.length >= 135, `expected >= 135 MIDI presets, got ${MIDI_PRESETS.length}`);
  const chordIds = new Set(CHORDS.map((c) => c.id));
  const ids = new Set<string>();
  const names = new Set<string>();

  for (const preset of MIDI_PRESETS) {
    assert.ok(!ids.has(preset.id), `duplicate MIDI preset id ${preset.id}`);
    assert.ok(!names.has(preset.name), `duplicate MIDI preset name ${preset.name}`);
    ids.add(preset.id);
    names.add(preset.name);
    assert.ok(preset.emotions.length >= 1, `${preset.id} needs emotions`);
    assert.ok(preset.steps.length >= 3, `${preset.id} needs >= 3 chord steps`);
    for (const step of preset.steps) {
      assert.ok(chordIds.has(step.chordId), `${preset.id} references unknown chordId "${step.chordId}"`);
      assert.ok(step.beats > 0, `${preset.id} step beats must be > 0`);
    }

    const symbols = midiPresetChordSymbols(preset, 4);
    assert.equal(symbols.length, preset.steps.length);

    // Styled rhythm mode + block chord mode both produce valid MIDI notes
    const styled = renderMidiPresetNotes(preset.id, 2);
    const blocked = renderMidiPresetToClip(preset.id, 9, { blockMode: true, startBeats: 8 });
    assert.ok(styled && styled.notes.length >= preset.steps.length && styled.lengthBeats > 0, `styled render failed for ${preset.id}`);
    assert.ok(blocked && blocked.clip.notes!.length >= preset.steps.length && blocked.clip.startBeats === 8, `block render failed for ${preset.id}`);
    for (const n of [...styled!.notes, ...blocked!.clip.notes!]) {
      assert.ok(n.key >= 0 && n.key <= 127 && Number.isInteger(n.key), `invalid MIDI key ${n.key} in ${preset.id}`);
      assert.ok(n.vel >= 1 && n.vel <= 127, `invalid velocity ${n.vel} in ${preset.id}`);
      assert.ok(Number.isFinite(n.startBeats) && n.startBeats >= 0 && n.lengthBeats > 0, `invalid timing in ${preset.id}`);
    }
  }

  const facets = midiPresetFacets();
  assert.equal(facets.genres.length, MIDI_GENRES.length, 'every MidiGenre must have presets');
  assert.equal(facets.emotions.length, MIDI_EMOTIONS.length, 'every MidiEmotion must have presets');
  assert.equal(facets.eras.length, MIDI_ERAS.length, 'every MidiEra must have presets');
  assert.ok(filterMidiPresets({ genre: 'numetal' }).length >= 20, 'Nu-Metal needs >= 20 progressions');
  assert.ok(filterMidiPresets({ genre: 'metal' }).length >= 20, 'Metal needs >= 20 progressions');
  assert.ok(filterMidiPresets({ genre: 'rock' }).length >= 20, 'Rock needs >= 20 progressions');
  assert.ok(filterMidiPresets({ genre: 'cinema' }).length >= 20, 'Cinema needs >= 20 progressions');
  assert.ok(filterMidiPresets({ genre: 'jazz' }).length >= 18, 'Jazz needs >= 18 progressions');
  assert.ok(filterMidiPresets({ genre: 'blues' }).length >= 12, 'Blues needs >= 12 progressions');
  assert.ok(filterMidiPresets({ genre: 'numetal', emotion: 'aggressive' }).length >= 8);
  assert.ok(filterMidiPresets({ query: 'deftones' }).length >= 2);
});

test('Preset Audition Gallery catalog: 1,000+ presets across all 14 engines, vibe filters, Chord Stamp & Arp/Gate audition tracks', () => {
  const catalog = getAuditionCatalog();
  assert.ok(catalog.length >= 1000, `expected >= 1000 audition presets, got ${catalog.length}`);
  const counts = auditionEngineCounts(catalog);
  assert.equal(counts.all, catalog.length);
  assert.ok(counts.synths >= 500, `expected >= 500 synth presets, got ${counts.synths}`);
  for (const eng of AUDITION_ENGINES) {
    assert.ok((counts[eng.id] ?? 0) >= 15, `engine ${eng.id} expected >= 15 presets, got ${counts[eng.id]}`);
  }
  const uids = new Set<string>();
  for (const item of catalog) {
    assert.ok(!uids.has(item.uid), `duplicate audition uid ${item.uid}`);
    uids.add(item.uid);
  }
  for (const vibe of AUDITION_VIBES) {
    const matched = filterAuditionPresets(catalog, { vibe: vibe.id });
    assert.ok(matched.length >= 15, `vibe ${vibe.id} should match >= 15 presets, got ${matched.length}`);
  }
  assert.ok(filterAuditionPresets(catalog, { engine: 'synths', vibe: 'arp' }).length >= 40);
  assert.ok(filterAuditionPresets(catalog, { engine: 'synths', vibe: 'gated' }).length >= 40);

  // Verify every single engine + Arp + Gated preset builds a valid audition track cleanly
  for (const eng of AUDITION_ENGINES) {
    const sample = catalog.find((p) => p.engine === eng.id)!;
    const track = buildAuditionTrack(sample);
    assert.equal(track.instrument?.type, eng.id);
    assert.equal(track.instrument?.presetName, sample.name, `presetName mismatch for ${sample.uid}`);
    assert.ok(track.instrument?.patch && Object.keys(track.instrument.patch).length > 0, `empty patch for ${sample.uid}`);
  }
  // Verify an Arp preset and a Gate preset both resolve live trackChain NoteFX for MIDI controller playback
  const arpItem = catalog.find((p) => p.engine === 'volta' && p.hasArp)!;
  const arpTrack = buildAuditionTrack(arpItem);
  assert.ok(trackChain(arpTrack)?.arp?.enabled, `expected active arp chain on ${arpItem.uid}`);

  const gateItem = catalog.find((p) => p.engine === 'volta' && p.hasGate)!;
  const gateTrack = buildAuditionTrack(gateItem);
  assert.ok(trackChain(gateTrack)?.rhythm.some((d) => d.kind === 'gate'), `expected active gate chain on ${gateItem.uid}`);

  // Verify One-Key Chord Stamp expands pitched synths and bypasses SOMA drums
  assert.deepEqual(expandAuditionChord(60, null, 'onda'), [60]);
  assert.deepEqual(expandAuditionChord(60, 'pow', 'volta'), [60, 67]);
  assert.deepEqual(expandAuditionChord(38, 'drop5', 'lyra'), [38, 45, 50, 57]);
  assert.deepEqual(expandAuditionChord(38, 'pow-b2', 'lyra'), [38, 39, 45]);
  assert.deepEqual(expandAuditionChord(60, 'jazz-so-what', 'aura'), [60, 65, 70, 75, 79]);
  assert.deepEqual(expandAuditionChord(48, 'pow', 'soma'), [48]);
});
