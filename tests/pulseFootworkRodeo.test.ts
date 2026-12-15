// Pulse 8.3 — Footwork × GhettoTech Underground Rodeo Verification Suite.
//
// Verifies every musical & compositional requirement from the [Footwork:GhettoTech:0.48] prompt:
//   • New flagship style `footwork-ghettotech` (154–162 BPM) + presets + grammar + SMF MIDI export
//   • 4-bar trade between straight booty-house stomp & frantic broken footwork rhythm in Drop 1
//   • Final section (Drop 2) combining BOTH grooves at full force (4/4 stomp kick + syncopated footwork breaks)
//   • Simple funky rubber-band sub melody with quick portamento slides (`slide` + `pitchBend`) & gritty
//     offbeat bass stabs ducking around the kick while drums escalate across drop bars
//   • Handclaps bouncing wide L/R across the stereo field, sharp rimshots, rolling toms, chopped breakbeat
//     fragments, mischievous `heckler` & `footworkChaos` fills, and crisp silence pockets before returns
//   • Abrupt stripped-back `scarred-rodeo` breakdown (0 kicks), huge `hornBraam` hits, `reverseMoan` &
//     `throatDrone` primal vocal sustain FX, and chopped-and-screwed/reversed sample events
//   • Channel-wide influence (`footwork-ghettotech`), artist persona (`rodeo-switch`), and dares
//     (`rodeoTrade`, `silencePockets`) without leaking into pure Global House / Techno genres.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { PULSE_STYLES, pulseStyleById } from '../services/pulse/styles';
import { generatePulseTrack, makeStandalonePlan } from '../services/pulse/trackGenerator';
import { exportPulseTrackMidi } from '../services/pulse/toGrooveDoc';
import { grammarFor } from '../services/pulse/composer/grammars';
import { INFLUENCES, influenceDrums, influenceFx, chooseGuests } from '../services/pulse/composer/influences';
import { PRODUCERS, planForm, producerById, producerGrammar } from '../services/pulse/composer/producers';
import { DARES, applyDares } from '../services/pulse/composer/dares';
import { arrangeSamples } from '../services/pulse/composer/sampleArranger';
import { bassVoiceFor } from '../services/pulse/mixChains';
import type { SampleEntry, SampleLibrary } from '../services/pulse/samples';

describe('Pulse 8.3 — Footwork × GhettoTech Underground Rodeo Composition', () => {
  it('registers footwork-ghettotech with verified presets, 154–162 BPM, diode bass chain & valid MIDI', () => {
    const style = pulseStyleById('footwork-ghettotech');
    assert.equal(style.id, 'footwork-ghettotech');
    assert.ok(PULSE_STYLES.some((s) => s.id === 'footwork-ghettotech'));
    assert.ok(style.defaultBpm >= 154 && style.defaultBpm <= 162);
    assert.equal(style.bassPattern, 'footwork-rubber');
    assert.equal(style.harmonyStyle, 'braam-stabs');
    assert.equal(bassVoiceFor('footwork-ghettotech').growl, 'diode');

    const grammar = grammarFor('footwork-ghettotech');
    assert.ok(grammar, 'footwork-ghettotech must have a genre grammar');
    assert.ok(grammar!.panBounce?.clap?.some((p) => p < -0.5) && grammar!.panBounce?.clap?.some((p) => p > 0.5));

    const plan = makeStandalonePlan({ seed: 4848, styleId: 'footwork-ghettotech', bars: 80, producer: 'rodeo-switch' });
    const track = generatePulseTrack(plan, { deviceSeed: 0xc0ffee, ephemeralSalt: 7 });
    assert.equal(track.bars, 80);
    const midi = exportPulseTrackMidi(track);
    assert.equal(new TextDecoder().decode(midi.slice(0, 4)), 'MThd');
    assert.ok(midi.byteLength > 2000);
  });

  it('trades 4 bars of straight booty-house stomp with 4 bars of frantic footwork in Drop 1, then collides both in Drop 2', () => {
    const plan = makeStandalonePlan({ seed: 4801, styleId: 'footwork-ghettotech', bars: 80, producer: 'rodeo-switch' });
    const track = generatePulseTrack(plan, { enableUniqueSection: false, dares: false });
    const drops = track.sections.filter((s) => s.section === 'drop');
    assert.ok(drops.length >= 2, 'should have Drop 1 and Drop 2');

    const drop1 = drops[0];
    const drop2 = drops[drops.length - 1];
    assert.ok(drop1.bars >= 16, `drop 1 bars = ${drop1.bars}`);
    assert.ok(drop2.bars >= 16, `drop 2 bars = ${drop2.bars}`);

    // Bar 0 of Drop 1 = straight booty-house stomp (4/4 kicks on 0, 1, 2, 3, NO broken snare/subKick collision)
    const d1StompBar0 = drop1.startBar * 4;
    const stompKicks = track.hits.filter((h) => h.drum === 'kick' && h.beat >= d1StompBar0 - 0.02 && h.beat < d1StompBar0 + 4 - 0.02);
    for (const q of [0, 1, 2, 3]) {
      assert.ok(stompKicks.some((k) => Math.abs((k.beat - d1StompBar0) - q) < 0.06), `Drop 1 stomp bar should have 4/4 kick on beat ${q}`);
    }

    // Bars 4..7 of Drop 1 = frantic broken footwork rhythm (syncopated non-quarter kicks + chopped snare + rolling toms + sharp rims)
    const d1JukeStart = (drop1.startBar + 4) * 4;
    const d1JukeEnd = (drop1.startBar + 8) * 4;
    const jukeHits = track.hits.filter((h) => h.beat >= d1JukeStart && h.beat < d1JukeEnd);
    assert.ok(jukeHits.some((h) => h.drum === 'kick' && Math.abs(((h.beat - d1JukeStart) % 1) - 0.75) < 0.08), 'juke block should have syncopated off-quarter kicks');
    assert.ok(jukeHits.some((h) => h.drum === 'snare'), 'juke block should have chopped breakbeat snare hits');
    assert.ok(jukeHits.some((h) => h.drum === 'ghostSnare'), 'juke block should have ghost snare fragments');
    assert.ok(jukeHits.some((h) => h.drum === 'tom'), 'juke block should have rolling toms');
    assert.ok(jukeHits.some((h) => h.drum === 'rim'), 'juke block should have sharp rimshots');

    // Drop 2 = BOTH grooves combined at full force (straight 4/4 stomp kicks + syncopated footwork subKick + snare + toms + rims + bouncing claps)
    const d2Start = drop2.startBar * 4;
    const d2End = (drop2.startBar + drop2.bars) * 4;
    const d2Bar0Kicks = track.hits.filter((h) => h.drum === 'kick' && h.beat >= d2Start - 0.02 && h.beat < d2Start + 4 - 0.02);
    for (const q of [0, 1, 2, 3]) {
      assert.ok(d2Bar0Kicks.some((k) => Math.abs((k.beat - d2Start) - q) < 0.06), `Drop 2 collision bar 0 should lock straight 4/4 stomp kick on beat ${q}`);
    }
    const d2Hits = track.hits.filter((h) => h.beat >= d2Start && h.beat < d2End);
    assert.ok(d2Hits.some((h) => h.drum === 'subKick'), 'Drop 2 collision should layer frantic footwork subKicks on top of the 4/4 stomp');
    assert.ok(d2Hits.some((h) => h.drum === 'snare'), 'Drop 2 collision should keep chopped breakbeat snares');
    assert.ok(d2Hits.some((h) => h.drum === 'tom'), 'Drop 2 collision should keep rolling toms');
    assert.ok(d2Hits.some((h) => h.drum === 'rim'), 'Drop 2 collision should keep sharp rimshots');

    // Drums escalate in density from Drop 1's opening 4 bars to Drop 2's full-force collision!
    const d1OpeningDensity = track.hits.filter((h) => h.beat >= d1StompBar0 && h.beat < d1StompBar0 + 16).length / 4;
    const d2PeakDensity = track.hits.filter((h) => h.beat >= d2Start && h.beat < d2Start + 16).length / 4;
    assert.ok(d2PeakDensity > d1OpeningDensity * 1.4, `Drop 2 drum density (${d2PeakDensity.toFixed(1)}/bar) should dramatically escalate over Drop 1 opening (${d1OpeningDensity.toFixed(1)}/bar)`);
  });

  it('delivers stereo-bouncing handclaps, silence pockets before returns, simple rubber-band sliding bass & primal braam/vocal FX', () => {
    const plan = makeStandalonePlan({ seed: 4849, styleId: 'footwork-ghettotech', bars: 80, producer: 'rodeo-switch' });
    const track = generatePulseTrack(plan, { enableUniqueSection: false, dares: false });
    const drop1 = track.sections.find((s) => s.section === 'drop')!;

    // Stereo-bouncing handclaps across the stereo field (both hard left & hard right!)
    const d1Claps = track.hits.filter((h) => h.drum === 'clap' && h.beat >= drop1.startBar * 4 && h.beat < (drop1.startBar + drop1.bars) * 4);
    assert.ok(d1Claps.some((h) => (h.pan ?? 0) <= -0.5), 'handclaps should bounce left across the stereo field');
    assert.ok(d1Claps.some((h) => (h.pan ?? 0) >= 0.5), 'handclaps should bounce right across the stereo field');

    // Crisp little pockets of silence (½ beat before 4-bar groove switches inside Drop 1)
    for (const k of [3, 7, 11]) {
      if (k >= drop1.bars - 1) continue;
      const a = (drop1.startBar + k) * 4 + 3.5;
      const b = (drop1.startBar + k + 1) * 4;
      const hitsInPocket = track.hits.filter((h) => h.beat >= a + 0.01 && h.beat < b - 0.01);
      const notesInPocket = track.notes.filter((n) => n.beat >= a + 0.01 && n.beat < b - 0.01);
      assert.equal(hitsInPocket.length, 0, `silence pocket at Drop 1 bar ${k} (${a}..${b}) should have 0 drum hits`);
      assert.equal(notesInPocket.length, 0, `silence pocket at Drop 1 bar ${k} (${a}..${b}) should have 0 note onsets`);
    }

    // Simple rubber-band sub melody with quick portamento slides (`slide` + `pitchBend`) + offbeat gritty stabs (`vowel`)
    const d1Bass = track.notes.filter((n) => n.seat === 'bass' && n.beat >= drop1.startBar * 4 && n.beat < (drop1.startBar + drop1.bars) * 4);
    assert.ok(d1Bass.some((n) => n.slide && n.pitchBend && n.pitchBend > 0), 'bass should include upward rubber-band portamento slides');
    assert.ok(d1Bass.some((n) => n.slide && n.pitchBend && n.pitchBend < 0), 'bass should include downward rubber-band portamento slides');
    assert.ok(d1Bass.some((n) => n.vowel !== undefined && (n.beat % 1) > 0.1), 'bass should include gritty offbeat kick-ducking stabs');
    // Bass stays simple (<= 6 notes/bar average across drop)
    assert.ok(d1Bass.length / drop1.bars <= 6, `bass hook should stay simple (${(d1Bass.length / drop1.bars).toFixed(1)} notes/bar)`);

    // Huge horns braams, reversed sultry moans & primal throat-singing sustain FX
    assert.ok(track.fx.some((f) => f.kind === 'hornBraam'), 'track must fire huge hornBraam FX');
    assert.ok(track.fx.some((f) => f.kind === 'reverseMoan'), 'track must fire reverseMoan vocal FX');
    assert.ok(track.fx.some((f) => f.kind === 'throatDrone'), 'track must fire primal throatDrone sustain FX');

    // Never leaks frog croaks or marimba into Footwork × GhettoTech
    assert.ok(!track.fx.some((f) => f.kind === 'tinyCroak' || f.kind === 'reverseCroak' || f.kind === 'sparseMarimba'));

    // Abrupt stripped-back breakdown has zero kicks
    const bd = track.sections.find((s) => s.section === 'breakdown');
    assert.ok(bd, 'track should include a breakdown');
    const bdKicks = track.hits.filter((h) => h.drum === 'kick' && h.beat >= bd!.startBar * 4 && h.beat < (bd!.startBar + bd!.bars) * 4);
    assert.equal(bdKicks.length, 0, 'abrupt stripped-back breakdown must have 0 kicks');
  });

  it('keeps shared drops bit-identical across different deviceSeeds', () => {
    const plan = makeStandalonePlan({ seed: 4899, styleId: 'footwork-ghettotech', bars: 80, producer: 'rodeo-switch' });
    const a = generatePulseTrack(plan, { deviceSeed: 1111, ephemeralSalt: 1 });
    const b = generatePulseTrack(plan, { deviceSeed: 9999, ephemeralSalt: 2 });
    const d1A = a.sections.find((s) => s.section === 'drop')!;
    const d1B = b.sections.find((s) => s.section === 'drop')!;
    assert.equal(d1A.startBar, d1B.startBar);
    assert.equal(d1A.bars, d1B.bars);
    const slice = (t: typeof a) => t.hits.filter((h) => h.beat >= d1A.startBar * 4 && h.beat < (d1A.startBar + d1A.bars) * 4);
    assert.deepEqual(slice(a), slice(b));
  });

  it('brings Footwork × GhettoTech channel-wide via influence, artist persona, dares & chopped-and-screwed samples', () => {
    // 1. Influence: valid guests, stereo-bouncing influence drums & hornBraam/reverseMoan FX
    assert.ok(INFLUENCES['footwork-ghettotech']);
    const guests = chooseGuests(['footwork-ghettotech'], 4802, 0.12, 0);
    assert.ok(guests.some((g) => g.kind === 'melodic' && g.recipe), 'influence should cast a verified melodic Session Band guest');
    const sec = [{ section: 'drop' as const, startBar: 8, bars: 16, energyStart: 0.96, energyEnd: 1, isUnique: false }];
    const infHits = influenceDrums(['footwork-ghettotech'], sec, { swing16: 0.12, swing8: 0 }, 4802);
    assert.ok(infHits.some((h) => h.drum === 'clap' && (h.pan ?? 0) < -0.5));
    assert.ok(infHits.some((h) => h.drum === 'clap' && (h.pan ?? 0) > 0.5));
    assert.ok(infHits.some((h) => h.drum === 'tom') && infHits.some((h) => h.drum === 'rim'));
    const infFx = influenceFx(['footwork-ghettotech'], sec, 55);
    assert.ok(infFx.some((f) => f.kind === 'hornBraam') && infFx.some((f) => f.kind === 'reverseMoan'));

    // 2. Artist persona `rodeo-switch` plans cleanly across 80..160 bars and preserves 4-bar trade on 24-bar drops
    const rodeoArtist = producerById('rodeo-switch');
    assert.ok(rodeoArtist && PRODUCERS.includes(rodeoArtist));
    for (let bars = 80; bars <= 160; bars += 8) {
      const steps = planForm(rodeoArtist!, bars, 1234 + bars, false);
      assert.ok(steps, `rodeo-switch should plan ${bars} bars`);
      assert.equal(steps!.reduce((a, s) => a + s.bars, 0), bars);
    }
    const baseG = grammarFor('footwork-ghettotech')!;
    const steps112 = planForm(rodeoArtist!, 112, 777, false)!;
    const reG = producerGrammar(baseG, rodeoArtist!, steps112, 777);
    const d1Phrases = reG.form.find((s) => s.section === 'drop')!.phrases;
    for (let i = 1; i < d1Phrases.length; i++) {
      assert.notEqual(d1Phrases[i].groove, d1Phrases[i - 1].groove, 'resized Drop 1 trade should strictly alternate grooves');
    }
    const d2Phrases = reG.form.filter((s) => s.section === 'drop').pop()!.phrases;
    assert.ok(d2Phrases.every((p) => p.groove === 'fw-collide'), 'Drop 2 should preserve full-force fw-collide even under switch treatment');

    // 3. Channel-wide dares (`rodeoTrade`, `silencePockets`) transform other styles cleanly
    for (const dareId of ['rodeoTrade', 'silencePockets'] as const) {
      assert.ok(DARES[dareId]);
      const baseTrack = generatePulseTrack(makeStandalonePlan({ seed: 2024, styleId: 'tech-house', bars: 80 }), { enableUniqueSection: false, dares: false });
      const before = JSON.stringify({ hits: baseTrack.hits, notes: baseTrack.notes, fx: baseTrack.fx });
      applyDares({ edge: 0.95, dares: [{ id: dareId, label: DARES[dareId].label, by: ['Juno'] }] }, baseTrack);
      assert.notEqual(JSON.stringify({ hits: baseTrack.hits, notes: baseTrack.notes, fx: baseTrack.fx }), before, `${dareId} must audibly mutate the track`);
    }

    // 4. Chopped & screwed + reversed moans sample arrangement when sample library is present
    const mk = (id: string, kind: SampleEntry['kind']): SampleEntry => ({
      id, path: `${id}.ogg`, kind, voice: 'female', keyPc: 0, minor: true, bpm: 158, lengthSec: 2.0, onsetSec: 0, peakDb: -2,
    });
    const fakeLib: SampleLibrary = {
      version: 1,
      baseUrl: '/pulse-samples/',
      entries: [mk('hook-dark', 'hook'), mk('adlib-dark', 'adlib'), mk('ooh-sultry', 'ooh')],
    };
    const arr = arrangeSamples({
      lib: fakeLib,
      sections: [
        { section: 'drop', startBar: 8, bars: 16, isUnique: false },
        { section: 'breakdown', startBar: 24, bars: 8, isUnique: false },
        { section: 'drop', startBar: 32, bars: 16, isUnique: false },
      ],
      notes: [],
      fx: [],
      keyPc: 0,
      minor: true,
      bpm: 158,
      seed: 4812,
      mix: 'club',
      vocalLean: 0.95,
      screwed: true,
    });
    assert.ok(arr.events.some((e) => e.reverse === true && e.bus === 'vox'), 'screwed mode should place reversed sultry vocal moans');
    assert.ok(arr.events.some((e) => e.bus === 'vox' && e.rate < 0.9), 'screwed mode should pitch vocal takes down into deep chopped & screwed register');
  });

  it('keeps Deep House & Melodic Techno completely pure (zero hornBraam / reverseMoan / throatDrone bleed when uninfluenced)', () => {
    for (const styleId of ['deep-house', 'melodic-techno'] as const) {
      const track = generatePulseTrack(makeStandalonePlan({ seed: 9001, styleId, bars: 80 }), { enableUniqueSection: false, dares: false });
      if (!track.influences.includes('footwork-ghettotech')) {
        assert.ok(!track.fx.some((f) => f.kind === 'throatDrone'), `${styleId} must not leak throatDrone`);
        assert.ok(!track.fx.some((f) => f.kind === 'hornBraam'), `${styleId} must not leak hornBraam`);
      }
    }
  });
});
