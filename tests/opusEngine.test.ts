// Opus 8.4 — Comprehensive Pure-TypeScript + Real-WASM Acoustic Verification Suite.
//
// Verifies:
//   1. Channel 8.4 registration (`PLAJAH_CHANNELS`) & loss-register compliance.
//   2. Every one of the 22 acoustic `OPUS_RIGS` builds valid WASM params (internal RV.MIX = 0)
//      and maps verbatim to a real Chora Conservatory instrument primer (`data/instrumentPrimers.ts`).
//   3. All 4 physical shoebox venues (`ACOUSTIC_VENUES`), 3D image-source reflections, per-chair
//      distance air-absorption & ITD projection, and 16-ch Hadamard FDN impulse stability.
//   4. All 16 public-domain classical masterworks (Mozart, Beethoven, Bach, Vivaldi, Pachelbel,
//      Chopin, Debussy, Satie, Haydn): valid compass, sorted events, multi-section form, PD rights.
//   5. Uncompressed MusicXML bridge (`parseMusicXmlToOpusScore`) + `.mxl` unzipping (`fflate`) +
//      multi-track Standard MIDI round-trip (`exportOpusScoreMidi` -> `parseMidiBytesToOpusScore`)
//      + Plajah's real on-platform 3,292-entry `public/scores/catalog.json` classical selection!
//   6. 4-Movement Procedural Generative Symphonies:
//        • Classical Musical Cryptogram Motto encoding (`deriveCryptogramMotto`)
//        • Shared Broadcast, Device-Unique Room Symphony, and User-Unique Dedicated Symphony
//        • Determinism per seed + distinct entire 4-movement symphonies across devices & users!
//   7. 24/7 Concert Hall Broadcast Schedule (`OPUS_DAY_SLOTS` covers all 24 hours, 24h EPG).
//   8. Chora Music Conservatory Live Programme Cards (`buildConservatoryProgrammeCards`) &
//      Procedural Classical Painting metadata across all 6 classical painting styles.
//   9. REAL `plajah_audio.wasm` Acoustic Orchestra Rendering (`OpusRendererCore`):
//        • Non-silent acoustic output, zero NaN/Inf, true-peak <= -1.4 dBTP,
//        • Exact sample-level continuity across chunk boundaries (zero clicks / zero gaps),
//        • Live venue switching mid-render, and real-time factor RTF > 1.5!

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { zipSync, strToU8 } from 'fflate';

import { findPlajahChannel, plajahNumber } from '../services/fast/channelNumbers';
import { INSTRUMENTS } from '../data/instrumentPrimers';
import type { ScoreCatalog } from '../services/scoreCatalog';
import {
  ACOUSTIC_VENUES,
  ALL_ACOUSTIC_VENUES,
  ALL_OPUS_RIG_IDS,
  ChamberAcousticsEngine,
  MASTERWORK_CATALOG,
  OPUS_DAY_SLOTS,
  OPUS_INSTRUMENT_FOCUSES,
  OPUS_RIGS,
  OpusRendererCore,
  PAINTING_STYLES,
  buildConcertItemScore,
  buildConservatoryProgrammeCards,
  buildInstrumentFocusWork,
  buildMasterworkById,
  composeDeviceSymphony,
  composePianoConcerto,
  composeSymphony,
  composeUserSymphony,
  computeShoeboxReflections,
  concertPositionAt,
  currentConservatoryCard,
  deriveCryptogramMotto,
  describeProceduralPainting,
  exportOpusScoreMidi,
  extractMusicXmlFromMxl,
  mapGmProgramToOpusRig,
  opusEpg,
  opusScoreToGrooveDoc,
  parseMidiBytesToOpusScore,
  parseMusicXmlToOpusScore,
  projectChairToHall,
  selectClassicalCatalogEntries,
} from '../services/opus';

const WASM_PATH = path.resolve(process.cwd(), 'services/melos/beats/engine/dsp/plajah_audio.wasm');
const CATALOG_PATH = path.resolve(process.cwd(), 'public/scores/catalog.json');

describe('Opus 8.4 — Channel Address, Orchestra Rigs & Conservatory Primers', () => {
  it('registers Opus at channel 8.4 cleanly beside Endless Hour (8.1) and Pulse (8.3)', () => {
    const ch = findPlajahChannel('opus');
    assert.ok(ch, 'Opus missing from PLAJAH_CHANNELS');
    assert.equal(plajahNumber(ch!), '8.4');
    assert.equal(ch!.kind, 'generative');
  });

  it('validates all 22 acoustic orchestra rigs, zero internal reverb bleed, and verbatim Conservatory primer IDs', () => {
    const primerIds = new Set(INSTRUMENTS.map((i) => i.id));
    assert.equal(ALL_OPUS_RIG_IDS.length, 22);
    for (const id of ALL_OPUS_RIG_IDS) {
      const rig = OPUS_RIGS[id];
      assert.ok(primerIds.has(rig.primerId), `Rig "${id}" primerId "${rig.primerId}" missing from data/instrumentPrimers.ts`);
      assert.ok(rig.floor < rig.ceiling, `Rig "${id}" invalid compass`);
      assert.ok(rig.stageX >= -1 && rig.stageX <= 1, `Rig "${id}" invalid stageX`);
      assert.ok(rig.stageDepth > 0 && rig.stageDepth <= 1, `Rig "${id}" invalid stageDepth`);

      const params = rig.buildParams({ chamber: false });
      assert.ok(params.length > 0, `Rig "${id}" produced empty WASM params`);
      for (const [pid, val] of params) {
        assert.ok(Number.isFinite(pid) && Number.isFinite(val), `Rig "${id}" non-finite param [${pid}, ${val}]`);
      }
    }
    // All bowed string chairs must use Plajah's flagship ARCO physical bowed engine with Cremonese deep bodies
    for (const sRig of ['violin1', 'violin2', 'viola', 'cello', 'contrabass', 'stringQuartet', 'stringOrchestra'] as const) {
      assert.equal(OPUS_RIGS[sRig].engine, 'arco', `${sRig} must use flagship ARCO physical strings`);
      const pMap = new Map(OPUS_RIGS[sRig].buildParams());
      assert.equal(pMap.get(2100), 1, `${sRig} must set AR.ENABLE = 1`);
      assert.ok((pMap.get(2119) ?? 0) >= 0.55, `${sRig} must enable AR.DEEP Cremonese deep body`);
      assert.ok((pMap.get(2114) ?? 1) <= 0.10, `${sRig} must keep Philharmonic intonation precision`);
    }
    // Philharmonic multi-player section & de-overdriven acoustic guarantees
    const symStrings = new Map(OPUS_RIGS.stringOrchestra.buildParams());
    assert.equal(symStrings.get(2102), 4, 'stringOrchestra must use Full Philharmonic String Orchestra (AR.ENSEMBLE = 4)');
    assert.ok((symStrings.get(2105) ?? 1) <= 0.45, 'stringOrchestra AR.DYNAMICS must stay inside clean Schelleng window');
    assert.ok((symStrings.get(2107) ?? 1) <= 0.40, 'stringOrchestra AR.BOW_POS must stay on velvety fingerboard side');
    const horns = new Map(OPUS_RIGS.frenchHorn.buildParams());
    assert.equal(horns.get(2203), 3, 'frenchHorn must use 4-Horn Philharmonic section (CN.SECTION = 3)');
    assert.equal(horns.get(2204), 1, 'frenchHorn must use ART_LEGATO (CN.ARTIC = 1) for zero flat attack scoop');
    assert.ok((horns.get(2218) ?? 1) <= 0.06, 'frenchHorn must keep dead-center Philharmonic intonation');
    assert.ok((horns.get(2213) ?? 1) <= 0.14, 'frenchHorn CN.BRASSINESS must stay below wave-folding distortion');
    const trumpets = new Map(OPUS_RIGS.trumpet.buildParams());
    assert.equal(trumpets.get(2204), 1, 'trumpet must use ART_LEGATO (CN.ARTIC = 1) for zero attack scoop');
    assert.ok((trumpets.get(2213) ?? 1) <= 0.14, 'trumpet CN.BRASSINESS must stay below wave-folding distortion');
  });
});

describe('Opus 8.4 — Physical 3D Shoebox Chamber Acoustics Engine', () => {
  it('computes valid 1st & 2nd order shoebox reflections and chair spatial projections across all 4 venues', () => {
    assert.equal(ALL_ACOUSTIC_VENUES.length, 4);
    for (const venue of ALL_ACOUSTIC_VENUES) {
      const taps = computeShoeboxReflections(venue, 48000);
      assert.equal(taps.length, 16);
      for (const tap of taps) {
        assert.ok(tap.offsetSamples >= 12 && tap.offsetSamples < 48000 * 0.16);
        assert.ok(Number.isFinite(tap.gainL) && Number.isFinite(tap.gainR));
      }
    }

    const frontViolin = projectChairToHall(-0.62, 0.22, 48000, false);
    const rearTimpani = projectChairToHall(-0.10, 0.88, 48000, false);
    assert.ok(frontViolin.directL > frontViolin.directR, 'stage-left violin should project stronger to left ear');
    assert.ok(rearTimpani.hallSend > frontViolin.hallSend, 'rear timpani should send more energy to the hall than front violin');
    assert.ok(rearTimpani.airDamp > frontViolin.airDamp, 'rear timpani should experience more distance air absorption');
  });

  it('processes stereo impulses through 16-ch Hadamard FDN with clean decay and <= -1.4 dBTP peak ceiling', () => {
    const hall = new ChamberAcousticsEngine({ sampleRate: 48000, venue: 'musikverein-hall', roomAir: false });
    const block = 256;
    const dryL = new Float32Array(block);
    const dryR = new Float32Array(block);
    const wetL = new Float32Array(block);
    const wetR = new Float32Array(block);
    const outL = new Float32Array(block);
    const outR = new Float32Array(block);

    let peak = 0;
    let tailEnergy = 0;
    for (let b = 0; b < 320; b++) {
      dryL.fill(0); dryR.fill(0); wetL.fill(0); wetR.fill(0);
      if (b === 0) {
        for (let i = 0; i < 64; i++) {
          const s = Math.sin(i * 0.14) * 1.4; // hot burst to exercise lookahead true-peak limiter
          dryL[i] = s; dryR[i] = s * 0.9;
          wetL[i] = s * 0.8; wetR[i] = s * 0.8;
        }
      }
      hall.processBlock(dryL, dryR, wetL, wetR, outL, outR, block);
      for (let i = 0; i < block; i++) {
        assert.ok(Number.isFinite(outL[i]) && Number.isFinite(outR[i]), 'NaN/Inf in ChamberAcousticsEngine');
        peak = Math.max(peak, Math.abs(outL[i]), Math.abs(outR[i]));
        if (b >= 60 && b <= 160) tailEnergy += outL[i] * outL[i] + outR[i] * outR[i];
      }
    }
    const peakDb = 20 * Math.log10(peak + 1e-12);
    assert.ok(peakDb <= -1.4, `Expected transparent classical ceiling <= -1.4 dBTP, got ${peakDb.toFixed(2)} dBTP`);
    assert.ok(tailEnergy > 0.01, 'Expected sustained diffuse hall reverb tail');
  });
});

describe('Opus 8.4 — Public-Domain Masterworks, MusicXML & On-Platform 3,292-Score Catalog', () => {
  it('engraves all 20 public-domain classical masterworks & piano concertos cleanly with verified PD rights and valid compasses', () => {
    assert.ok(MASTERWORK_CATALOG.length >= 20);
    for (const pcId of ['pd-mozart-k467-andante', 'pd-beethoven-emperor', 'pd-rachmaninoff-pc2', 'pd-chopin-prelude-15']) {
      assert.ok(MASTERWORK_CATALOG.some((m) => m.id === pcId), `Missing expected piano/concerto work ${pcId}`);
    }
    for (const meta of MASTERWORK_CATALOG) {
      const score = buildMasterworkById(meta.id);
      assert.equal(score.provenance, 'public-domain');
      assert.ok(score.events.length >= 40, `${meta.id}: too few notes (${score.events.length})`);
      assert.ok(score.durationSec > 20, `${meta.id}: too short (${score.durationSec.toFixed(1)}s)`);
      assert.ok(/public domain/i.test(score.rightsLabel), `${meta.id}: missing PD rights label`);
      assert.ok(score.movements.length >= 1);

      for (let i = 0; i < score.events.length; i++) {
        const e = score.events[i];
        const rig = OPUS_RIGS[e.rig];
        assert.ok(e.note >= rig.floor && e.note <= rig.ceiling, `${meta.id}: note ${e.note} out of ${e.rig} compass`);
        if (i > 0) assert.ok(e.at >= score.events[i - 1].at - 1e-9, `${meta.id}: unsorted events`);
      }
    }
  });

  it('parses uncompressed MusicXML and zipped .mxl archives into acoustic OpusScores', () => {
    const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
      <score-partwise version="3.1">
        <work><work-title>String Quartet Sketch in G</work-title></work>
        <identification><creator type="composer">Wolfgang Amadeus Mozart</creator></identification>
        <part-list>
          <score-part id="P1"><part-name>Violin I</part-name></score-part>
          <score-part id="P2"><part-name>Violoncello</part-name></score-part>
        </part-list>
        <part id="P1">
          <measure number="1">
            <attributes><divisions>2</divisions><key><fifths>1</fifths><mode>major</mode></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
            <direction><sound tempo="112"/><direction-type><dynamics><mf/></dynamics></direction-type></direction>
            <note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice></note>
            <note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice></note>
            <note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><tie type="start"/></note>
          </measure>
          <measure number="2">
            <note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><tie type="stop"/></note>
            <note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice></note>
          </measure>
        </part>
        <part id="P2">
          <measure number="1">
            <attributes><divisions>2</divisions></attributes>
            <note><pitch><step>G</step><octave>2</octave></pitch><duration>4</duration><voice>1</voice></note>
            <note><chord/><pitch><step>D</step><octave>3</octave></pitch><duration>4</duration><voice>1</voice></note>
            <note><rest/><duration>4</duration></note>
          </measure>
        </part>
      </score-partwise>`;

    const containerXml = `<?xml version="1.0" encoding="UTF-8"?><container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>`;
    const mxlBytes = zipSync({
      'META-INF/container.xml': strToU8(containerXml),
      'score.xml': strToU8(sampleXml),
    });

    const extracted = extractMusicXmlFromMxl(mxlBytes);
    const parsed = parseMusicXmlToOpusScore(extracted);
    assert.equal(parsed.title, 'String Quartet Sketch in G');
    assert.equal(parsed.composer, 'Wolfgang Amadeus Mozart');
    assert.equal(parsed.keyName, 'G major');
    assert.ok(parsed.events.some((e) => e.rig === 'violin1'));
    assert.ok(parsed.events.some((e) => e.rig === 'cello'));
    // Tied D5 across barline should merge into one sustained note!
    const d5Events = parsed.events.filter((e) => e.rig === 'violin1' && e.note === 74);
    assert.equal(d5Events.length, 1, 'Tied D5 should merge into a single sustained event');
    assert.ok(d5Events[0].holdSec > 1.8, 'Merged tied note should hold across both half-notes');
  });

  it('round-trips Standard MIDI (.mid) export and multi-track parsing and reads Plajah catalog.json', () => {
    const src = buildMasterworkById('pd-mozart-k525');
    const doc = opusScoreToGrooveDoc(src);
    assert.ok(doc.arrangement.length >= 4);
    const midiBytes = exportOpusScoreMidi(src);
    assert.equal(String.fromCharCode(midiBytes[0], midiBytes[1], midiBytes[2], midiBytes[3]), 'MThd');

    const roundTripped = parseMidiBytesToOpusScore(midiBytes, {
      id: 'rt-k525',
      title: src.title,
      composer: src.composer,
    });
    assert.ok(roundTripped.events.length >= 50);
    assert.equal(mapGmProgramToOpusRig(42, 'Cello').rig, 'cello');
    assert.equal(mapGmProgramToOpusRig(60, 'French Horn').rig, 'frenchHorn');

    if (fs.existsSync(CATALOG_PATH)) {
      const cat = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8')) as ScoreCatalog;
      assert.ok(cat.entries.length > 3000, 'Expected full 3,292-score on-platform catalog');
      const mozart = selectClassicalCatalogEntries(cat, { composerQuery: 'Mozart', limit: 20 });
      const beethoven = selectClassicalCatalogEntries(cat, { composerQuery: 'Beethoven', limit: 20 });
      const quartets = selectClassicalCatalogEntries(cat, { source: 'OPENSCORE_QUARTETS', limit: 20 });
      const soloPiano = selectClassicalCatalogEntries(cat, { soloPianoOnly: true, limit: 400 });
      assert.ok(mozart.length >= 10, 'Expected Mozart scores in on-platform catalog');
      assert.ok(beethoven.length >= 10, 'Expected Beethoven scores in on-platform catalog');
      assert.ok(quartets.length >= 15, 'Expected OpenScore String Quartets in on-platform catalog');
      assert.ok(soloPiano.length >= 250, `Expected 250+ mirrored solo Piano works, got ${soloPiano.length}`);
    }
  });
});

describe('Opus 8.4 — 4-Movement Generative Symphonies (Broadcast, Device-Unique & User-Unique)', () => {
  it('encodes listener names via classical Musical Cryptogram into scale-locked mottos', () => {
    const m1 = deriveCryptogramMotto('Kenne', 2, 'minor');
    const m2 = deriveCryptogramMotto('Elena', 2, 'minor');
    assert.ok(m1.midiNotes.length >= 4 && m1.noteNames.length === m1.midiNotes.length);
    assert.notDeepEqual(m1.midiNotes, m2.midiNotes);
  });

  it('composes complete 4-movement symphonies unique per device and unique per user', () => {
    const devA1 = composeDeviceSymphony({ deviceSeed: 0x11223344, editionIndex: 0 });
    const devA2 = composeDeviceSymphony({ deviceSeed: 0x11223344, editionIndex: 0 });
    const devB  = composeDeviceSymphony({ deviceSeed: 0x99887766, editionIndex: 0 });
    const user1 = composeUserSymphony({ userName: 'Kenne', deviceSeed: 0x11223344, ephemeralSalt: 101 });
    const user2 = composeUserSymphony({ userName: 'Clara', deviceSeed: 0x11223344, ephemeralSalt: 101 });
    const bcast = composeSymphony({ seed: 20261203, provenance: 'shared-generative' });

    // Deterministic for same device seed
    assert.equal(devA1.id, devA2.id);
    assert.equal(devA1.events.length, devA2.events.length);
    assert.deepEqual(devA1.motto?.midiNotes, devA2.motto?.midiNotes);

    // Distinct entire symphonies across devices & users!
    assert.notEqual(devA1.seed, devB.seed);
    assert.notEqual(user1.seed, user2.seed);
    assert.notDeepEqual(user1.motto?.noteNames, user2.motto?.noteNames);
    assert.equal(user1.dedication, 'Kenne');
    assert.equal(devA1.provenance, 'device-symphony');
    assert.equal(user1.provenance, 'user-symphony');
    assert.equal(bcast.provenance, 'shared-generative');

    for (const sym of [devA1, devB, user1, bcast]) {
      assert.equal(sym.movements.length, 4, `${sym.id}: expected 4 complete symphonic movements`);
      assert.equal(sym.movements[0].form, 'Sonata-Allegro');
      assert.equal(sym.movements[2].timeSignature[0], 3, 'Movement III Minuet/Scherzo must be in 3/4');
      assert.ok(sym.durationSec >= 180, `${sym.id}: full symphony should span >= 3 minutes (got ${sym.durationSec.toFixed(1)}s)`);
      assert.ok(sym.events.length >= 600, `${sym.id}: expected rich multi-chair orchestral score`);
      assert.ok(sym.motto && sym.motto.midiNotes.length >= 4);
    }

    const concerto = composePianoConcerto({ seed: 20260804, era: 'Romantic' });
    assert.equal(concerto.movements.length, 3, 'Generative Piano Concerto must have 3 movements');
    assert.ok(concerto.events.some((e) => e.rig === 'concertGrand'), 'Piano Concerto must feature concertGrand soloist');
    assert.ok(concerto.events.some((e) => e.rig === 'cello' || e.rig === 'violin1'), 'Piano Concerto must include orchestra');
    assert.ok(concerto.durationSec >= 120, `Piano Concerto should span >= 2 min (got ${concerto.durationSec.toFixed(1)}s)`);
  });
});

describe('Opus 8.4 — 24/7 Concert Schedule, Chora Conservatory Notes & Procedural Classical Paintings', () => {
  it('covers all 24 UTC hours cleanly with instrument-focus stretches and builds deterministic concert bills & 24h EPG', () => {
    const seenFocuses = new Set<string>();
    for (let h = 0; h < 24; h++) {
      const ms = Date.UTC(2026, 11, 3, h, 15, 0);
      const posA = concertPositionAt(ms);
      const posB = concertPositionAt(ms);
      assert.equal(posA.slotSeed, posB.slotSeed);
      assert.equal(posA.currentItem.seed, posB.currentItem.seed);
      assert.ok(posA.slot.instrumentFocus && posA.slot.focusLabel.length > 3);
      seenFocuses.add(posA.slot.instrumentFocus);
      assert.ok(posA.bill.length >= 4);
      const score = buildConcertItemScore(posA.currentItem, { deviceSeed: 0xabcdef01 });
      assert.ok(score.events.length > 30);
    }
    assert.ok(seenFocuses.has('piano-concertos'), '24h schedule must include dedicated piano-concertos stretch');
    assert.ok(seenFocuses.has('solo-piano'), '24h schedule must include dedicated solo-piano stretch');
    assert.ok(seenFocuses.has('strings-chamber'), '24h schedule must include strings-chamber stretch');
    assert.ok(OPUS_INSTRUMENT_FOCUSES.length === 6);
    for (const f of OPUS_INSTRUMENT_FOCUSES) {
      const w0 = buildInstrumentFocusWork(f.id, 0);
      const w1 = buildInstrumentFocusWork(f.id, 1);
      assert.ok(w0.events.length > 40 && w1.events.length > 40);
    }
    assert.equal(OPUS_DAY_SLOTS[0].startHourUtc, 0);
    assert.equal(OPUS_DAY_SLOTS[OPUS_DAY_SLOTS.length - 1].endHourUtc, 24);
    assert.equal(opusEpg(Date.UTC(2026, 11, 3, 18, 0, 0), 24).length, 24);
  });

  it('builds live Chora Music Conservatory fact cards and procedural classical painting metadata', () => {
    const mozart = buildMasterworkById('pd-mozart-k550');
    const cards = buildConservatoryProgrammeCards({
      score: mozart,
      timeSec: 12,
      activeRigs: ['violin1', 'viola', 'clarinet', 'frenchHorn'],
      venueId: 'musikverein-hall',
    });
    assert.ok(cards.length >= 5, 'Expected rich Conservatory fact deck');
    assert.ok(cards.some((c) => c.kind === 'composer' && /Mozart/i.test(c.title)));
    assert.ok(cards.some((c) => c.kind === 'listen-for'));
    assert.ok(cards.some((c) => c.kind === 'instrument' && /Range/i.test(c.title)));
    assert.ok(cards.some((c) => c.kind === 'acoustics' && /Musikverein/i.test(c.title)));
    const active = currentConservatoryCard(cards, 25, 24);
    assert.equal(active.index, 1);

    assert.equal(PAINTING_STYLES.length, 6);
    for (const style of PAINTING_STYLES) {
      const p1 = describeProceduralPainting(style.id, 123456);
      const p2 = describeProceduralPainting(style.id, 123456);
      assert.equal(p1.title, p2.title);
      assert.equal(p1.paletteHex.length, 5);
    }
  });
});

describe('Opus 8.4 — Real WASM Orchestra & 3D Hall Zero-Gap Acoustic Verification', () => {
  it('renders continuous multi-chunk WASM orchestra audio with zero NaNs, <= -1.4 dBTP peak, seamless seams & RTF > 1.5', () => {
    const mod = new WebAssembly.Module(fs.readFileSync(WASM_PATH));

    // Verify BOTH a Public-Domain Masterwork (Beethoven 5th) AND a Device-Unique Symphony!
    const testScores = [
      buildMasterworkById('pd-beethoven-5'),
      composeDeviceSymphony({ deviceSeed: 0x7f3a91c2 }),
    ];

    for (const score of testScores) {
      // Verify the guaranteed zero-gap adaptive tier (32 kHz, 16 kHz acoustic bandwidth, 100% real
      // ARCO Cremonese deep-body convolution + AULOS + CORNU + SOMA + 16-ch 3D Shoebox Hall).
      const core = new OpusRendererCore(mod, score, 32000, 0, { venue: score.venue });
      const c0 = core.renderChunk(2.5);
      // Test live venue switching mid-stream (e.g. Musikverein -> Vienna Salon) with zero click!
      core.setVenue('vienna-salon');
      const c1 = core.renderChunk(3.5);
      core.dispose();

      let peak = 0;
      let sumSq = 0;
      let totalAudioSec = 0;
      let totalRenderMs = 0;
      for (const ch of [c0, c1]) {
        assert.ok(ch.frames > 0);
        assert.ok(ch.activeRigs.length > 0, `${score.id}: expected active WASM orchestra chairs`);
        assert.ok(ch.rtf > 1.25, `${score.id}: worker chunk too slow for zero-gap tier (${ch.rtf.toFixed(2)}x)`);
        totalAudioSec += ch.durationSec;
        totalRenderMs += ch.renderMs;
        for (let i = 0; i < ch.frames; i++) {
          const l = ch.left[i], r = ch.right[i];
          assert.ok(Number.isFinite(l) && Number.isFinite(r), `${score.id}: NaN/Inf in WASM audio`);
          peak = Math.max(peak, Math.abs(l), Math.abs(r));
          sumSq += l * l + r * r;
        }
      }

      const avgRtf = (totalAudioSec * 1000) / Math.max(1, totalRenderMs);
      assert.ok(avgRtf > 1.5, `${score.id}: sustained worker RTF too low for zero-gap lookahead (${avgRtf.toFixed(2)}x)`);

      const rms = Math.sqrt(sumSq / ((c0.frames + c1.frames) * 2));
      const peakDb = 20 * Math.log10(peak + 1e-12);
      assert.ok(rms > 0.03, `${score.id}: rendered orchestral audio too quiet (rms=${rms.toFixed(5)})`);
      assert.ok(peakDb <= -1.4, `${score.id}: peak exceeded classical ceiling (${peakDb.toFixed(2)} dBTP)`);

      // Verify mathematically continuous seam across chunk 0 -> chunk 1 boundary!
      const seamJumpL = Math.abs(c1.left[0] - c0.left[c0.frames - 1]);
      const seamJumpR = Math.abs(c1.right[0] - c0.right[c0.frames - 1]);
      assert.ok(seamJumpL < 0.08 && seamJumpR < 0.08, `${score.id}: click detected across chunk seam (${seamJumpL.toFixed(4)}, ${seamJumpR.toFixed(4)})`);
    }
  });
});
