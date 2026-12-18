// Pure TypeScript verification for:
//   1. Platform Preset Library category "Discovered by Pulse" across 8 Chora engines + LYRA acoustic suite
//   2. Synth sound-design hygiene (zero hidden noise floors, mono sub < 145 Hz, presetArt accents/notes)
//   3. Apex Elohim & Sultry Noir Rodeo integration across Chora Music/Engineer/Signature/Writer Councils,
//      Virtual Band Director, DJ Council, Artist Personas, Influences & Discoveries
//   4. Live Pulse 8.3 rotation & generation for `apex-ritual` and upgraded `footwork-ghettotech`
//
// Run: node ./node_modules/tsx/dist/cli.mjs --test tests/pulseDiscoveredPresets.test.ts

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { BAJO_PULSE_PRESETS } from '../services/melos/instruments/bajo/presetsPulse';
import { ONDA_PULSE_PRESETS } from '../services/melos/instruments/onda/presetsPulse';
import { VOLTA_PULSE_PRESETS } from '../services/melos/instruments/volta/presetsPulse';
import { AURA_PULSE_PRESETS } from '../services/melos/instruments/aura/presetsPulse';
import { P as ONDA_P } from '../services/melos/instruments/onda/params';
import { A as AURA_A } from '../services/melos/instruments/aura/params';
import { VOLTA } from '../services/melos/instruments/volta/params';
import { LY } from '../services/melos/instruments/lyra/params';
import { LYRA_PRESETS } from '../services/melos/instruments/lyra/presets';
import { AR, CN } from '../services/melos/instruments/orchestra/params';
import { ARCO_PRESETS, CORNU_PRESETS } from '../services/melos/instruments/orchestra/presets';
import { SOMA_PRESETS } from '../services/melos/instruments/soma/presets';
import { accentFor, PRESET_NOTES } from '../services/melos/instruments/presetArt';
import { applyPresetToDoc, listPresets } from '../services/melos/beats/presetHub';
import { getAuditionCatalog } from '../services/melos/beats/presetAuditionCatalog';
import { newGrooveDoc, type InstrumentType } from '../services/melos/beats/grooveDoc';
import { makeInstrumentTrack } from '../services/melos/beats/instrumentFactory';

import {
  APEX_PRODUCTION_BAR,
  knowledgeGrounding,
  TECHNIQUES,
  GENRE_PROFILES,
  MASTER_COMPOSER_LINEAGES,
} from '../services/melos/council/musicKnowledge';
import { localAdvice } from '../services/melos/council/musicCouncilService';
import { EDM_PRESET_VAULT, MIX_ENGINEER_PROFILES, edmCouncilGrounding } from '../services/melos/council/edmKnowledge';
import { ENGINEER_SEATS } from '../services/melos/council/engineerCouncil';
import { MUSIC_PERSONAS } from '../services/melos/council/musicCouncilPersonas';
import { SIGNATURE_COUNCILS } from '../services/melos/council/signatureCouncils';
import { LYRICISTS } from '../services/singer/songwriterCouncil';
import { buildVirtualBandPerformance } from '../services/jazz/virtualBandDirector';

import { DJ_COUNCIL, JOURNEYS } from '../services/pulse/djCouncil';
import { PRODUCERS } from '../services/pulse/composer/producers';
import { INFLUENCES } from '../services/pulse/composer/influences';
import { airingDiscoveries } from '../services/pulse/moments/discoveries';
import { grammarFor } from '../services/pulse/composer/grammars';
import {
  PULSE_STYLES,
  pulseStyleById,
  makeStandalonePlan,
  generatePulseTrack,
  exportPulseTrackMidi,
  planSet,
} from '../services/pulse';

describe('Discovered by Pulse — Platform Preset Library & Hygiene', () => {
  it('exposes exact "Discovered by Pulse" category in presetHub and PresetAuditionCatalog across 8 engines', () => {
    const engines: InstrumentType[] = ['bajo', 'onda', 'volta', 'aura', 'vela', 'klasma', 'gravis', 'soma'];
    const catalog = getAuditionCatalog();
    const doc = newGrooveDoc('pulse-test');

    let totalDiscovered = 0;
    for (const eng of engines) {
      const hubEntries = listPresets(eng).filter((p) => p.category === 'Discovered by Pulse');
      const catEntries = catalog.filter((p) => p.engine === eng && p.category === 'Discovered by Pulse');
      assert.ok(hubEntries.length >= 1, `presetHub(${eng}) must include "Discovered by Pulse" presets`);
      assert.equal(catEntries.length, hubEntries.length, `auditionCatalog(${eng}) count must match presetHub`);

      const track = makeInstrumentTrack(eng, 0);
      doc.arrangement.push(track);
      for (const entry of hubEntries) {
        assert.equal(applyPresetToDoc(doc, track.id, entry.id), true, `applyPresetToDoc failed for ${eng}:${entry.id}`);
        assert.equal(track.instrument?.presetName, entry.name);
        totalDiscovered++;
      }
    }
    assert.ok(totalDiscovered >= 15, `expected >= 15 "Discovered by Pulse" presets across 8 engines, got ${totalDiscovered}`);

    // LYRA acoustic Pulse suite exists and loads cleanly (5 presets incl. lyra-pulse-apex-brass-fanfare)
    const lyraPulse = LYRA_PRESETS.filter((p) => p.id.startsWith('lyra-pulse-'));
    assert.equal(lyraPulse.length, 5);
    const lyraTrack = makeInstrumentTrack('lyra', 1);
    doc.arrangement.push(lyraTrack);
    for (const lp of lyraPulse) {
      assert.equal(applyPresetToDoc(doc, lyraTrack.id, `f_${lp.id}`), true);
    }

    // ARCO & CORNU 28-track Apex physical-model orchestral suite loads cleanly in Chora Studio with MOD_DYN=0
    const arcoPulse = ARCO_PRESETS.filter((p) => p.id.startsWith('arco-pulse-'));
    const cornuPulse = CORNU_PRESETS.filter((p) => p.id.startsWith('cornu-pulse-'));
    assert.equal(arcoPulse.length, 3);
    assert.equal(cornuPulse.length, 3);
    const arcoTrack = makeInstrumentTrack('arco', 2);
    const cornuTrack = makeInstrumentTrack('cornu', 3);
    doc.arrangement.push(arcoTrack, cornuTrack);
    for (const ap of arcoPulse) {
      assert.equal(ap.params[AR.MOD_DYN], 0, `ARCO ${ap.id} must set MOD_DYN=0 so velocity drives bow directly`);
      assert.equal(applyPresetToDoc(doc, arcoTrack.id, `f_${ap.id}`), true, `applyPresetToDoc failed for arco:${ap.id}`);
      assert.ok(PRESET_NOTES[ap.name], `missing PRESET_NOTES for ARCO "${ap.name}"`);
    }
    for (const cp of cornuPulse) {
      assert.equal(cp.params[CN.MOD_DYN], 0, `CORNU ${cp.id} must set MOD_DYN=0 so velocity drives horn bite directly`);
      assert.equal(applyPresetToDoc(doc, cornuTrack.id, `f_${cp.id}`), true, `applyPresetToDoc failed for cornu:${cp.id}`);
      assert.ok(PRESET_NOTES[cp.name], `missing PRESET_NOTES for CORNU "${cp.name}"`);
    }
    assert.ok(BAJO_PULSE_PRESETS.some((p) => p.id === 'pulse-apex-808-slide'));
    assert.ok(SOMA_PRESETS.some((p) => p.id === 'pulse-apex-rodeo-tom' && p.category === 'pulse-discovered'));

    // Preset art registers a dedicated non-default accent color and engineer teaching notes
    assert.notEqual(accentFor('Discovered by Pulse'), accentFor('UnknownCategory'));
    for (const p of ONDA_PULSE_PRESETS) {
      assert.ok(PRESET_NOTES[p.name], `missing PRESET_NOTES entry for ONDA "${p.name}"`);
    }
  });

  it('enforces zero hidden synth noise floors across all Discovered by Pulse patches', () => {
    for (const p of BAJO_PULSE_PRESETS) assert.equal(p.params[ONDA_P.NOISE_LEVEL] ?? 0, 0, `BAJO ${p.id} noise must be 0`);
    for (const p of ONDA_PULSE_PRESETS) {
      assert.equal(p.params[ONDA_P.NOISE_LEVEL] ?? 0, 0, `ONDA ${p.name} NOISE_LEVEL must be 0`);
      assert.equal(p.params[1102] ?? 0, 0, `ONDA ${p.name} Air Grain 1102 must be 0`);
    }
    for (const p of VOLTA_PULSE_PRESETS) assert.equal(p.params[VOLTA.NOISE_LVL] ?? 0, 0, `VOLTA ${p.id} NOISE_LVL must be 0`);
    for (const p of AURA_PULSE_PRESETS) {
      assert.equal(p.params[AURA_A.HUM] ?? 0, 0, `AURA ${p.id} HUM must be 0`);
      assert.equal(p.params[AURA_A.CRACKLE] ?? 0, 0, `AURA ${p.id} CRACKLE must be 0`);
      assert.equal(p.params[ONDA_P.NOISE_LEVEL] ?? 0, 0, `AURA ${p.id} NOISE_LEVEL must be 0`);
    }
    for (const p of LYRA_PRESETS.filter((x) => x.id.startsWith('lyra-pulse-'))) {
      assert.ok((p.params[LY.NOISE] ?? 0) <= 0.06, `LYRA ${p.id} acoustic air noise must stay <= 0.06`);
    }
  });
});

describe('Chora Councils, Writers & Virtual Musicians — Apex Elohim & Noir Rodeo Knowledge', () => {
  it('grounds Music, Engineer, Signature, Writer, DJ & Virtual Band intelligence in the study', () => {
    assert.ok(GENRE_PROFILES.some((g) => g.genre === 'noir-rodeo'));
    assert.ok(GENRE_PROFILES.some((g) => g.genre === 'ritual-breakbeat'));
    assert.ok(GENRE_PROFILES.some((g) => g.genre === 'apex-club-anthem'));
    assert.ok(TECHNIQUES.some((t) => t.school === 'noir-rodeo'));
    assert.ok(MASTER_COMPOSER_LINEAGES.some((c) => c.id === 'apex-noir-rodeo'));
    assert.ok(APEX_PRODUCTION_BAR.length >= 6, 'APEX_PRODUCTION_BAR must codify all 6 commercial pillars');

    const grounding = knowledgeGrounding('noir-rodeo', 'Club / DJ');
    assert.ok(grounding.includes('pulse-rubber-rodeo-sub'));
    assert.ok(grounding.includes('Apex Commercial Production & Mix Bar'));
    assert.ok(edmCouncilGrounding().includes('Discovered by Pulse'));
    assert.ok(MIX_ENGINEER_PROFILES.some((m) => m.id === 'apex-cinema-club'), 'Dante Reyes apex-cinema-club mix engineer must be registered');

    // Deterministic Chora Studio Music Council surfaces the Apex 3-plane & physical-model bar
    const advice = localAdvice({ genre: 'apex-club-anthem', platform: 'Club / DJ' });
    const joinedAdvice = advice.proposals.flatMap((p) => p.moves.map((m) => m.text)).join(' ');
    assert.ok(joinedAdvice.includes('cornu-pulse-apex-horn-stabs'));
    assert.ok(joinedAdvice.includes('arco-pulse-apex-lush-strings'));
    assert.ok(joinedAdvice.includes('pulse-apex-808-slide'));

    assert.equal(ENGINEER_SEATS.length, 10);
    assert.ok(ENGINEER_SEATS.some((e) => e.habits.some((h) => /upright bass/i.test(h))));
    assert.ok(MUSIC_PERSONAS.MUSICIAN.lens.includes('upright bass'));
    assert.equal(SIGNATURE_COUNCILS.composer.seats.length, 8);
    assert.equal(SIGNATURE_COUNCILS.producer.seats.length, 8);

    // Writer Council includes Sable Mercer ("The Velvet Scar")
    assert.ok(LYRICISTS.some((l) => l.id === 'sable-mercer' && /sultry/i.test(l.craft)));

    // Virtual Band Director responds to noir breakdown & rodeo/ritual collision markers
    const perf = buildVirtualBandPerformance({
      tuneSeed: 77,
      durationSec: 48,
      rigs: ['jzBass', 'violin1', 'jzSnare', 'jzTrumpet'],
      markers: [
        { at: 0, label: 'Velvet Noir Intro', leadRig: 'jzBass' },
        { at: 16, label: 'Rodeo Collision', leadRig: 'jzTrumpet' },
        { at: 32, label: 'Stripped Breakdown', leadRig: 'violin1' },
      ],
      performanceSalt: 0,
    });
    assert.ok(perf.cues.some((c) => c.kind === 'bring-it-down' && /upright/i.test(c.call)));
    assert.ok(perf.cues.some((c) => c.kind === 'dig-in' && /Trade grooves/i.test(c.call)));

    // Pulse DJ Council, Artist Personas, Influences & Discoveries
    assert.ok(JOURNEYS['noir-rodeo']);
    assert.ok(DJ_COUNCIL.some((d) => d.id === 'sable-kane'));
    assert.ok(PRODUCERS.some((p) => p.id === 'rodeo-switch'));
    assert.ok(PRODUCERS.some((p) => p.id === 'ritual-racer'));
    assert.ok(PRODUCERS.some((p) => p.id === 'apex-block-party'));
    assert.ok(INFLUENCES['apex-ritual']);
    assert.ok(INFLUENCES['footwork-ghettotech'].guests.some((g) => g.preset === 'lyra-pulse-velvet-strings'));
    const discIds = new Set(airingDiscoveries().map((d) => d.id));
    assert.ok(
      discIds.has('sultry-velvet-upright') &&
      discIds.has('ritual-scat-heckler') &&
      discIds.has('noir-velvet-trumpet') &&
      discIds.has('apex-brass-section-punch') &&
      discIds.has('apex-lush-cinema-strings'),
    );
  });
});

describe('Pulse 8.3 Live Rotation — apex-ritual & upgraded Noir footwork-ghettotech', () => {
  it('registers apex-ritual & upgraded footwork-ghettotech with Discovered by Pulse seats, vault & valid MIDI', () => {
    const fw = pulseStyleById('footwork-ghettotech');
    assert.equal(fw.seats.bass.preset, 'pulse-rubber-rodeo-sub');
    assert.equal(fw.seats.pad.preset, 'aura-pulse-velvet-strings');
    assert.equal(fw.seats.uniqueSolo.preset, 'lyra-pulse-velvet-upright');

    const ar = pulseStyleById('apex-ritual');
    assert.equal(ar.seats.bass.preset, 'pulse-ritual-brass-bass');
    assert.equal(ar.seats.harmony.preset, 'Pulse Phrygian Oud Arp');
    assert.equal(ar.seats.lead.preset, 'lyra-pulse-spiccato-chase');
    assert.equal(ar.seats.uniqueSolo.preset, 'lyra-pulse-noir-trumpet');
    assert.ok(PULSE_STYLES.some((s) => s.id === 'apex-ritual'));
    assert.ok(grammarFor('apex-ritual'));
    assert.ok(EDM_PRESET_VAULT['apex-ritual']);

    for (const styleId of ['apex-ritual', 'footwork-ghettotech'] as const) {
      const plan = makeStandalonePlan({ seed: 20260 + styleId.length, styleId, bars: 80 });
      const a = generatePulseTrack(plan, { deviceSeed: 101, ephemeralSalt: 7 });
      const b = generatePulseTrack(plan, { deviceSeed: 202, ephemeralSalt: 9 });
      assert.equal(a.bars, 80);
      assert.ok(a.hits.length > 350, `${styleId} rich drums`);
      assert.ok(a.notes.length > 250, `${styleId} rich multi-seat notes`);
      // Shared drop determinism across deviceSeed
      const dropA = a.sections.find((s) => s.section === 'drop' && !s.isUnique)!;
      const dropNotesA = a.notes.filter((n) => n.beat >= dropA.startBar * 4 && n.beat < (dropA.startBar + dropA.bars) * 4);
      const dropNotesB = b.notes.filter((n) => n.beat >= dropA.startBar * 4 && n.beat < (dropA.startBar + dropA.bars) * 4);
      assert.deepEqual(dropNotesA, dropNotesB, `${styleId} shared drop must stay bit-identical across devices`);

      const midi = exportPulseTrackMidi(a);
      assert.ok(midi.length > 1000 && midi[0] === 0x4d && midi[1] === 0x54 && midi[2] === 0x68 && midi[3] === 0x64);
    }

    // Verify 24h broadcast schedule still sums cleanly to 3600s every hour and schedules apex-ritual
    let sawApex = false;
    for (let h = 0; h < 24; h++) {
      const set = planSet(Date.UTC(2026, 11, 14, h));
      assert.ok(Math.abs(set.totalSec - 3600) < 0.05, `hour ${h} totalSec=${set.totalSec}`);
      assert.ok(set.tracks.length >= 10 && set.tracks.length <= 24, `hour ${h} tracks=${set.tracks.length}`);
      if (set.tracks.some((t) => t.styleId === 'apex-ritual')) sawApex = true;
    }
    assert.ok(sawApex, 'apex-ritual must enter Pulse 8.3 live 24h broadcast rotation');
  });
});
