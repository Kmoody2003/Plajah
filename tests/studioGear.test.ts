// The Studio Collection + recording chains: the catalog has every studio device, the TS mic/source
// tables match the Rust ones, every placement and every Engineer Council chain builds valid
// devices for every source, swapping chains keeps the user's own devices, the strip's mic slot
// is off until asked for, instrument names map to sensible sources, and no real maker, product
// or person's name leaks into anything a user sees.
//   npx tsx --test tests/studioGear.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deviceByType, newInstance, type FxInstance } from '../services/melos/beats/fx/devices';
import { STUDIO_DEVICES } from '../services/melos/beats/fx/studioGear';
import { MIC_MODELS, MIC_SOURCES, MIC_PATTERNS } from '../services/melos/beats/fx/micModels';
import { applyChain, buildChain, chainChoices, currentChain, defaultMic, markInModel, sourceForInstrument } from '../services/melos/beats/fx/recordingChains';
import { inModelMicEntries, inModelMicSource, MF } from '../services/melos/beats/fx/inModelMic';
import { applyPresetRecording, applyRecordingTemplate, chainForPreset, chainOwner, chainToSave, recordingSource, restoreSavedChain, RECORDING_TEMPLATES } from '../services/melos/beats/fx/presetRecording';
import type { ArrangeTrack } from '../services/melos/beats/grooveDoc';
import { ENGINEER_SEATS } from '../services/melos/council/engineerCouncil';

const rust = readFileSync('rust/plajah-fx/src/studio.rs', 'utf8');

test('every studio device is in the catalog and in the Studio category', () => {
  for (const d of STUDIO_DEVICES) {
    const desc = deviceByType(d.type);
    assert.ok(desc, d.type);
    assert.equal(desc!.category, 'studio');
    assert.ok(newInstance(d.type));
  }
});

test('mic, pattern and source tables have the Rust lengths', () => {
  assert.equal(MIC_MODELS.length, +rust.match(/const MICS: \[MicDef; (\d+)\]/)![1]);
  assert.equal(MIC_SOURCES.length, +rust.match(/const SOURCES: \[Src; (\d+)\]/)![1]);
  assert.equal(MIC_PATTERNS.length, +rust.match(/const PATTERNS: \[f64; (\d+)\]/)![1]);
});

test('every source × every chain builds devices whose params stay inside their knobs', () => {
  for (let s = 0; s < MIC_SOURCES.length; s++) {
    const choices = chainChoices(s);
    assert.equal(choices.length, 4 + ENGINEER_SEATS.length);
    for (const c of choices) {
      const chain = buildChain(c.id, s);
      assert.ok(chain.length >= 1, `${c.id} on ${MIC_SOURCES[s].name}`);
      assert.equal(chain[0].type, 'micsim', 'the mic leads the chain');
      for (const inst of chain) {
        const d = deviceByType(inst.type)!;
        for (const p of d.params) {
          const v = inst.params[p.key];
          assert.ok(Number.isFinite(v), `${c.id} ${inst.type}.${p.key}`);
          assert.ok(v >= p.min - 1e-9 && v <= p.max + 1e-9, `${c.id} on ${MIC_SOURCES[s].name}: ${inst.type}.${p.key}=${v} outside ${p.min}..${p.max}`);
        }
      }
    }
  }
});

test('ten engineers, one per specialty, each chain different', () => {
  assert.equal(ENGINEER_SEATS.length, 10);
  assert.equal(new Set(ENGINEER_SEATS.map((s) => s.specialty)).size, 10);
  const sigs = new Set(ENGINEER_SEATS.map((s) => JSON.stringify(buildChain(`seat:${s.id}`, 1).map((i) => [i.type, i.params]))));
  assert.equal(sigs.size, 10);
});

test('switching chains swaps the chain and keeps your own devices', () => {
  const mine = newInstance('delay')!;
  let ins: FxInstance[] = [mine];
  ins = applyChain(ins, 'seat:mae-halloran', 17);
  assert.equal(currentChain(ins), 'seat:mae-halloran');
  assert.ok(ins.some((i) => i.type === 'tapedeck'));
  ins = applyChain(ins, 'seat:ilse-marchetti', 17);
  assert.ok(!ins.some((i) => i.type === 'tapedeck'), 'the old chain left');
  assert.ok(ins.some((i) => i.id === mine.id), 'your delay stayed');
  assert.equal(ins[ins.length - 1].id, mine.id);
});

test('the strip mic is a single plain mic', () => {
  const m = defaultMic(5);
  assert.equal(m.length, 1);
  assert.equal(m[0].type, 'micsim');
  assert.equal(m[0].params.source, 5);
});

test('instrument names map to sources', () => {
  assert.equal(MIC_SOURCES[sourceForInstrument('lyra', 'Concert Violin')].name, 'Violin / viola');
  assert.equal(MIC_SOURCES[sourceForInstrument('kera', 'Upright Piano')].name, 'Upright piano');
  assert.equal(MIC_SOURCES[sourceForInstrument('lyra', 'Upright Bass')].name, 'Upright bass');
  assert.equal(MIC_SOURCES[sourceForInstrument('tonos', 'Oud')].name.startsWith('World plucked'), true);
  assert.equal(MIC_SOURCES[sourceForInstrument('lyra', 'Tenor Sax')].name, 'Saxophone');
  assert.equal(sourceForInstrument('onda', 'Glass Pad'), 0);
});

test('nothing a user sees names a real maker, product or engineer', () => {
  const banned = /neumann|shure|sennheiser|akg|royer|\brca\b|electro.?voice|\bcoles\b|studer|ampex|\bneve\b|\bapi\b|\bssl\b|urei|universal audio|teletronix|pultec|fairchild|telefunken|\bu47\b|\bu67\b|\bu87\b|sm57|sm7|md421|re20|c12|km84|1176|la-?2a|1073|2500|a800/i;
  const visible = [
    ...STUDIO_DEVICES.flatMap((d) => [d.label, d.blurb, ...d.params.map((p) => p.label)]),
    ...MIC_MODELS.flatMap((m) => [m.name, m.lineage, m.uses]),
    ...MIC_SOURCES.flatMap((s) => [s.name, ...s.places]),
    ...ENGINEER_SEATS.flatMap((s) => [s.name, s.title, s.philosophy, s.voice, ...s.habits, ...s.avoids]),
    ...MIC_SOURCES.flatMap((_, i) => chainChoices(i).flatMap((c) => [c.label, c.note])),
  ];
  for (const t of visible) assert.ok(!banned.test(t), `brand/model name in: ${t}`);
});

// ── In-model mics: the strip mic drives the instrument's own mic geometry ─────────────────────
test('instruments with a mic geometry map to the source whose placements they use', () => {
  const lyra = (model: string, variant = 0) => ({ type: 'lyra', patch: { model, params: { 1902: variant } } });
  const name = (i: ReturnType<typeof lyra>) => MIC_SOURCES[inModelMicSource(i)!].name;
  assert.equal(name(lyra('guitar')), 'Acoustic guitar (steel)');
  assert.equal(name(lyra('guitar', 1)), 'Nylon guitar');
  assert.equal(inModelMicSource(lyra('guitar', 2)), null, 'electric guitar goes through its amp, not a mic geometry');
  assert.equal(name(lyra('piano')), 'Grand piano');
  assert.equal(name(lyra('violin')), 'Violin / viola');
  assert.equal(name(lyra('sax')), 'Saxophone');
  assert.equal(name(lyra('trumpet')), 'Trumpet / flugelhorn');
  assert.equal(inModelMicSource(lyra('tine')), null);
  assert.equal(inModelMicSource({ type: 'onda', patch: {} }), null);
  assert.equal(inModelMicSource(undefined), null);
});

test('pianos, drums and the orchestra place their own mics too', () => {
  const src = (type: string, patch: Record<string, unknown>) => {
    const i = inModelMicSource({ type, patch });
    return i === null ? null : MIC_SOURCES[i].name;
  };
  assert.equal(src('clavis', { params: { 2601: 0, 2602: 0 } }), 'Grand piano');
  assert.equal(src('clavis', { params: { 2601: 0, 2602: 6 } }), 'Upright piano');
  assert.equal(src('clavis', { params: { 2601: 1 } }), null, 'organs speak through their own pipes and speakers');
  assert.equal(src('soma', { params: {} }), 'Hand drums');
  assert.equal(src('arco', { instrument: 0, params: {} }), 'Violin / viola');
  assert.equal(src('arco', { instrument: 2, params: {} }), 'Cello');
  assert.equal(src('arco', { instrument: 3, params: {} }), 'Upright bass');
  assert.equal(src('cornu', { instrument: 4, params: {} }), 'Trumpet / flugelhorn');
  assert.equal(src('cornu', { instrument: 5, params: {} }), 'Trombone / horn / tuba');
  assert.equal(src('aulos', { instrument: 10, params: {} }), 'Saxophone');
  assert.equal(src('aulos', { instrument: 7, params: {} }), 'Flute / woodwinds');
});

test('in-model mic params come from the strip mic, and switch off without it', () => {
  const inst = { type: 'lyra', patch: { model: 'guitar', params: {} } };
  const chain = markInModel(buildChain('place:1', 1));
  const mic = chain.find((f) => f.type === 'micsim')!;
  assert.equal(mic.params.inModel, 1, 'a chain built for the instrument places its mic in the model');
  const e = new Map(inModelMicEntries(chain, inst));
  assert.equal(e.get(MF.ON), 1);
  assert.equal(e.get(MF.SPOT), 1);
  assert.equal(e.get(MF.DIST_A), mic.params.dist);
  assert.equal(e.get(MF.MIC_A), mic.params.micA);
  // Bypassed, set to the strip, or on an instrument without a geometry: the model's mics are off.
  assert.deepEqual(inModelMicEntries(chain.map((f) => (f.type === 'micsim' ? { ...f, on: false } : f)), inst), [[MF.ON, 0]]);
  assert.deepEqual(inModelMicEntries(buildChain('place:1', 1), inst), [[MF.ON, 0]]);
  assert.deepEqual(inModelMicEntries(chain, { type: 'onda', patch: {} }), [[MF.ON, 0]]);
  // A mic the user added by hand keeps its own setting.
  const own = { ...newInstance('micsim'), params: { ...newInstance('micsim').params, inModel: 0 } };
  assert.equal(markInModel([own])[0].params.inModel, 0);
});

test('the micsim descriptor has the In model param last, matching Rust', () => {
  const d = deviceByType('micsim')!;
  assert.equal(d.params[d.params.length - 1].key, 'inModel');
  const rs = readFileSync('rust/plajah-fx/src/studio.rs', 'utf8');
  assert.equal(Number(rs.match(/MICSIM_PARAMS: usize = (\d+)/)![1]), d.params.length);
  // The in-model param block lines up with plajah-audio's micfield.rs.
  const mf = readFileSync('rust/plajah-audio/src/micfield.rs', 'utf8');
  assert.equal(Number(mf.match(/MIC_BASE: u32 = (\d+)/)![1]), MF.ON);
  assert.equal(Number(mf.match(/MF_FLOOR: u32 = (\d+)/)![1]), MF.FLOOR - MF.ON);
});


// ── Presets and recording templates carry mic chains ─────────────────────────────────────────
const track = (type: string, patch: Record<string, unknown>, inserts: FxInstance[] = []) =>
  ({ id: `t${Math.random()}`, kind: 'instrument', name: type, instrument: { type, patch }, inserts } as unknown as ArrangeTrack);
const grand = () => track('clavis', { params: { 2601: 0, 2602: 0 } });
const mic = (t: ArrangeTrack) => (t.inserts ?? []).find((f) => f.type === 'micsim');

test('a preset picks its chain from its name first, then its category and description', () => {
  assert.equal(chainForPreset(['Midnight Jazz Club Grand', 'piano', 'for house and techno']), 'seat:calvin-boyd');
  assert.equal(chainForPreset(['Concert Tuba in C', undefined, 'velvety, for soul']), 'seat:ilse-marchetti');
  assert.equal(chainForPreset(['Warm Tuba', undefined, 'velvety, for soul']), 'seat:simone-achebe');
  assert.equal(chainForPreset(['Plain Piano']), 'place:1', 'no style named: the textbook near placement');
  assert.equal(chainForPreset(['Cold Metallic Shimmer']), 'place:1', 'metallic is not metal');
});

test('loading a preset fits its chain, placed in the instrument when it has a mic geometry', () => {
  const t = grand();
  assert.ok(applyPresetRecording(t, ['Midnight Jazz Club Grand']));
  const m = mic(t)!;
  assert.equal(m.data?.chain, 'seat:calvin-boyd');
  assert.equal(m.data?.by, 'preset');
  assert.equal(m.params.inModel, 1, 'the piano places the mic in the model');
  assert.equal(m.params.source, 3, 'grand-piano placements');
  // Another preset swaps the preset's chain.
  applyPresetRecording(t, ['Concert Grand']);
  assert.equal(mic(t)!.data?.chain, 'seat:ilse-marchetti');
  assert.equal(t.inserts!.filter((f) => f.type === 'micsim').length, 1);
});

test('a chain you picked yourself survives a preset change; your own devices always stay', () => {
  const mine: FxInstance = { id: 'fxmine', type: 'eq', on: true, params: {} };
  const t = grand();
  applyPresetRecording(t, ['Concert Grand']);
  // The user picks a chain from the Recording bar: it has no `by`, so it is theirs.
  t.inserts = [...t.inserts!.map((f) => ({ ...f, data: { chain: 'place:0' } })), mine];
  assert.equal(chainOwner(t.inserts), 'user');
  assert.equal(applyPresetRecording(t, ['Midnight Jazz Club Grand']), false);
  assert.equal(mic(t)!.data?.chain, 'place:0');
  assert.ok(t.inserts.includes(mine));
});

test('a synth preset takes a preset chain away; organs and synths are not recorded', () => {
  const t = grand();
  applyPresetRecording(t, ['Concert Grand']);
  (t.instrument!.patch as { params: Record<string, number> }).params[2601] = 2; // tonewheel organ
  assert.equal(recordingSource(t), null);
  assert.ok(applyPresetRecording(t, ['B3 Gospel']));
  assert.equal(mic(t), undefined);
  assert.equal(recordingSource(track('onda', {})), null);
  assert.equal(recordingSource(track('soma', { params: {} })), 12);
  assert.equal(recordingSource(track('vox', {})), 17, 'the voice is miked but has no geometry');
});

test('user presets save the strip chain and bring it back as yours', () => {
  const a = grand();
  applyPresetRecording(a, ['Concert Grand']);
  const saved = chainToSave(a)!;
  assert.equal(saved.length, a.inserts!.filter((f) => f.data?.chain).length);
  const b = grand();
  b.inserts = [{ id: 'fxkeep', type: 'eq', on: true, params: {} }];
  assert.ok(restoreSavedChain(b, saved));
  assert.equal(mic(b)!.data?.chain, 'seat:ilse-marchetti');
  assert.equal(chainOwner(b.inserts!), 'user', 'a saved preset is your choice: the next factory preset keeps it');
  assert.notEqual(mic(b)!.id, mic(a)!.id, 'fresh device ids');
  assert.ok(b.inserts!.some((f) => f.id === 'fxkeep'));
});

test('recording templates set up every recorded track and skip the rest', () => {
  const tracks = [grand(), track('soma', { params: {} }), track('arco', { instrument: 2, params: {} }), track('onda', {})];
  assert.equal(applyRecordingTemplate(tracks, 'best-seat'), 3);
  assert.equal(mic(tracks[0])!.data?.chain, 'seat:calvin-boyd', 'keys to the jazz room');
  assert.equal(mic(tracks[1])!.data?.chain, 'seat:amara-ndiaye', 'hand drums to the open field');
  assert.equal(mic(tracks[2])!.data?.chain, 'seat:ilse-marchetti', 'cello to the hall');
  assert.equal(mic(tracks[2])!.params.source, 6);
  assert.equal(mic(tracks[3]), undefined, 'synths are not miked');
  for (const t of tracks.slice(0, 3)) assert.equal(mic(t)!.data?.by, 'template');
  // "No mics" clears the chains and nothing else.
  tracks[0].inserts!.push({ id: 'fxkeep', type: 'eq', on: true, params: {} });
  applyRecordingTemplate(tracks, 'none');
  assert.equal(tracks[0].inserts!.length, 1);
  assert.equal(tracks[0].inserts![0].id, 'fxkeep');
  assert.ok(RECORDING_TEMPLATES.every((t) => !/[A-Z][a-z]+ [A-Z][a-z]+'s/.test(t.name)), 'template names name no one');
});
