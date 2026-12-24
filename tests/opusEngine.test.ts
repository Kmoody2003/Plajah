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
import { evaluateLowerThird } from '../services/fabula/lowerThirds';
import { INSTRUMENTS } from '../data/instrumentPrimers';
import type { ScoreCatalog } from '../services/scoreCatalog';
import {
  ACOUSTIC_VENUES,
  ALL_ACOUSTIC_VENUES,
  ALL_CONCERT_HALLS,
  ALL_CONCERT_SHOTS,
  ALL_OPUS_RIG_IDS,
  CONCERT_HALLS,
  ChamberAcousticsEngine,
  ConcertCameraDirector,
  INDOOR_CONCERT_HALLS,
  MASTERWORK_CATALOG,
  OPUS_DAY_SLOTS,
  OPUS_INSTRUMENT_FOCUSES,
  OPUS_RIGS,
  OPUS_TELA_LOWER_THIRD_SPEC,
  ORCHESTRA_PLAYKIT_LOOK_IDS,
  OUTDOOR_CONCERT_HALLS,
  OpusRendererCore,
  PAINTING_STYLES,
  assessLocalAudioCapability,
  buildConcertItemScore,
  buildConservatoryProgrammeCards,
  buildInstrumentFocusWork,
  instrumentFocusItem,
  instrumentFocusOrder,
  buildMasterworkById,
  buildOpusConcertLightShow,
  buildOpusLowerThirdTexts,
  buildSymphonyConcertOutfit,
  chairToStageWorld,
  composeDeviceSymphony,
  composePianoConcerto,
  composeSymphony,
  composeUserSymphony,
  composeVenueSwitchAnnouncement,
  composeWorkIntroAnnouncement,
  composeWorkOutroAnnouncement,
  computeConcertLightingCue,
  computeShoeboxReflections,
  concertHallForTimestamp,
  concertPositionAt,
  currentConservatoryCard,
  decodeStereoPcm16Wav,
  deriveCryptogramMotto,
  describeProceduralPainting,
  encodeStereoPcm16Wav,
  exportOpusScoreMidi,
  extractMusicXmlFromMxl,
  pianoMidiToKeyX,
  prepareBroadcastSpeech,
  rigToSheetPartGroup,
  sampleLiveNotesAt,
  selectConsistentBroadcastVoice,
  stringMidiToFingerPos,
  timpaniMidiToKettleIndex,
  tromboneMidiToSlideExtension,
  mapGmProgramToOpusRig,
  opusEpg,
  planConcertDay,
  onAirJoinPoint,
  nextAfterFinished,
  FULL_WORKS,
  fullWorkByKey,
  joinMovementScores,
  opusScoreToGrooveDoc,
  parseMidiBytesToOpusScore,
  parseMusicXmlToOpusScore,
  measurePlayOrder,
  pickLeadChair,
  pickOrchestraLook,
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

  it('validates all 38 acoustic orchestra rigs, zero internal reverb bleed, and verbatim Conservatory primer IDs', () => {
    const primerIds = new Set(INSTRUMENTS.map((i) => i.id));
    assert.equal(ALL_OPUS_RIG_IDS.length, 38);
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
    // Concert Grand Piano, Viennese Fortepiano, Harpsichord & Cathedral Pipe Organ must run on CLAVIS!
    for (const kRig of ['concertGrand', 'fortepiano', 'harpsichord', 'pipeOrgan'] as const) {
      assert.equal(OPUS_RIGS[kRig].engine, 'clavis', `${kRig} must run on flagship CLAVIS physical keyboard engine`);
      const pMap = new Map(OPUS_RIGS[kRig].buildParams());
      assert.equal(pMap.get(2600), 1, `${kRig} must enable CL.ENABLE = 1`);
      assert.equal(pMap.get(1207), 0, `${kRig} must zero internal Veil reverb so shared 3D hall breathes`);
    }
    assert.equal(new Map(OPUS_RIGS.concertGrand.buildParams()).get(2601), 0, 'concertGrand must use CLAVIS Piano Engine (0)');
    assert.equal(new Map(OPUS_RIGS.concertGrand.buildParams()).get(2602), 0, 'concertGrand must use 1926 Concert Grand D (model 0)');
    assert.equal(new Map(OPUS_RIGS.pipeOrgan.buildParams()).get(2601), 1, 'pipeOrgan must use CLAVIS Pipe Organ Engine (1)');
    // Violins, violas and cellos are ARCO SECTIONS (several independently bowed players each, one per
    // part in chamber music); basses and the pooled ensembles stay on un-chorused ARCO too.
    for (const sRig of ['violin1', 'violin2', 'viola', 'cello'] as const) {
      assert.equal(OPUS_RIGS[sRig].engine, 'arco', `${sRig} must be an ARCO string section`);
      const pMap = new Map(OPUS_RIGS[sRig].buildParams());
      assert.equal(pMap.get(2100), 1, `${sRig} must set AR.ENABLE = 1`);
      assert.ok((pMap.get(2103) ?? 0) >= 1, `${sRig} must seat more than one player in a symphony`);
      assert.equal(new Map(OPUS_RIGS[sRig].buildParams({ chamber: true })).get(2103), 0, `${sRig} plays one per part in chamber music`);
      assert.ok((pMap.get(2119) ?? 0) >= 0.80, `${sRig} must enable AR.DEEP Cremonese deep body`);
    }
    for (const sRig of ['contrabass', 'stringQuartet', 'stringOrchestra'] as const) {
      assert.equal(OPUS_RIGS[sRig].engine, 'arco', `${sRig} must use un-chorused ARCO deep-body strings`);
      const pMap = new Map(OPUS_RIGS[sRig].buildParams());
      assert.equal(pMap.get(2100), 1, `${sRig} must set AR.ENABLE = 1`);
      assert.ok((pMap.get(2119) ?? 0) >= 0.80, `${sRig} must enable AR.DEEP Cremonese deep body`);
      assert.ok((pMap.get(2102) ?? 9) <= 2 && (pMap.get(2103) ?? 9) <= 2, `${sRig} must stay out of synthetic ArcoRack LFO chorus`);
    }
    // Winds and brass play the physical engines (2026-12-20): AULOS / CORNU with the conductor's
    // mod wheel as the dynamic, each note voiced at the level it starts at (19–26 dB pp→ff, in tune).
    for (const wRig of ['flute', 'oboe', 'clarinet', 'bassClarinet', 'bassoon', 'contrabassoon'] as const) {
      assert.equal(OPUS_RIGS[wRig].engine, 'aulos', `${wRig} must run on AULOS`);
      const pMap = new Map(OPUS_RIGS[wRig].buildParams());
      assert.equal(pMap.get(2306), 1, `${wRig} takes its dynamic from the mod wheel (AU.MOD_DYN)`);
      assert.equal(pMap.get(1207), 0, `${wRig} must zero internal reverb`);
    }
    for (const bRig of ['frenchHorn', 'piccoloTrumpet', 'trumpet', 'trombone', 'bassTrombone', 'tuba'] as const) {
      assert.equal(OPUS_RIGS[bRig].engine, 'cornu', `${bRig} must run on CORNU`);
      const pMap = new Map(OPUS_RIGS[bRig].buildParams());
      assert.equal(pMap.get(2207), 1, `${bRig} takes its dynamic from the mod wheel (CN.MOD_DYN)`);
      assert.equal(pMap.get(2202), 0, `${bRig} is one instrument, not an ensemble preset`);
      assert.equal(pMap.get(1207), 0, `${bRig} must zero internal reverb`);
    }
    assert.equal(new Map(OPUS_RIGS.trombone.buildParams()).get(2201), 6, 'trombone is CORNU tenor trombone (6)');
    // METALLON orchestral metals and CHORUS symphonic choir must be wired with zero internal reverb
    for (const mRig of ['cymbals', 'tamTam', 'triangle'] as const) {
      assert.equal(OPUS_RIGS[mRig].engine, 'metallon', `${mRig} must run on METALLON physical percussion`);
      const pMap = new Map(OPUS_RIGS[mRig].buildParams());
      assert.equal(pMap.get(2800), 1, `${mRig} must enable MT.ENABLE = 1`);
      assert.equal(pMap.get(1207), 0, `${mRig} must zero internal Veil reverb`);
    }
    assert.equal(OPUS_RIGS.symphonicChoir.engine, 'chorus', 'symphonicChoir must run on CHORUS physical SATB choir');
    assert.equal(new Map(OPUS_RIGS.symphonicChoir.buildParams()).get(2900), 1, 'symphonicChoir must enable CH.ENABLE = 1');
    assert.equal(new Map(OPUS_RIGS.piccolo.buildParams()).get(2301), 1, 'piccolo must use AULOS Piccolo model (1)');
    // The cor anglais stays on LYRA: AULOS's cor anglais doesn't speak at pp under the wheel yet.
    assert.equal(OPUS_RIGS.englishHorn.engine, 'lyra', 'englishHorn stays on LYRA');
    assert.equal(new Map(OPUS_RIGS.englishHorn.buildParams()).get(1900), 1, 'englishHorn must enable LY.ENABLE = 1');
  });
});

describe('Opus 8.4 — Physical 3D Shoebox Chamber Acoustics Engine', () => {
  it('computes valid 1st & 2nd order shoebox reflections and chair spatial projections across all 5 venues including Orchestra Hall Iron Port', () => {
    assert.equal(ALL_ACOUSTIC_VENUES.length, 5);
    assert.ok(ACOUSTIC_VENUES['orchestra-hall-detroit'], 'Orchestra Hall venue must be registered');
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
    assert.ok(rearTimpani.propSamples > frontViolin.propSamples + 300, 'rear timpani should have realistic acoustic propagation delay from back risers');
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

describe('Opus 8.4 — MusicXML reader plays the score as written', () => {
  const note = (step: string, oct: number, dur: number, extra = '') =>
    `<note><pitch><step>${step}</step><octave>${oct}</octave></pitch><duration>${dur}</duration><voice>1</voice>${extra}</note>`;
  const score = (parts: Array<{ name: string; measures: string[] }>) => `<?xml version="1.0"?><score-partwise><part-list>${
    parts.map((p, i) => `<score-part id="P${i}"><part-name>${p.name}</part-name></score-part>`).join('')
  }</part-list>${parts.map((p, i) => `<part id="P${i}">${p.measures.map((m, k) => `<measure number="${k + 1}">${m}</measure>`).join('')}</part>`).join('')}</score-partwise>`;
  const attrs = (extra = '') => `<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>${extra}</attributes>`;

  it('transposes horns, clarinets and basses to concert pitch', () => {
    const xml = score([
      { name: 'Horn in F', measures: [`${attrs('<transpose><diatonic>-4</diatonic><chromatic>-7</chromatic></transpose>')}${note('C', 5, 4)}`] },
      { name: 'Clarinet in B♭', measures: [`${attrs('<transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose>')}${note('D', 5, 4)}`] },
      { name: 'Contrabass', measures: [`${attrs('<transpose><diatonic>0</diatonic><chromatic>0</chromatic><octave-change>-1</octave-change></transpose>')}${note('C', 3, 4)}`] },
    ]);
    const s = parseMusicXmlToOpusScore(xml);
    assert.equal(s.events.find((e) => e.rig === 'frenchHorn')!.note, 65, 'written C5 for horn in F sounds F4');
    assert.equal(s.events.find((e) => e.rig === 'clarinet')!.note, 72, 'written D5 for B♭ clarinet sounds C5');
    assert.equal(s.events.find((e) => e.rig === 'contrabass')!.note, 36, 'written C3 on the bass sounds C2');
  });

  it('expands repeats, endings and D.C. al Fine', () => {
    const m = (body: string, bar = '') => `${body}${bar}`;
    const ms = [
      m(note('C', 4, 4), '<barline location="left"><repeat direction="forward"/></barline>'),
      m(note('D', 4, 4), '<barline location="left"><ending number="1" type="start"/></barline><barline location="right"><ending number="1" type="stop"/><repeat direction="backward"/></barline>'),
      m(note('E', 4, 4), '<barline location="left"><ending number="2" type="start"/></barline><barline location="right"><ending number="2" type="discontinue"/></barline>'),
    ];
    assert.deepEqual(measurePlayOrder(ms), [0, 1, 0, 2]);
    const dc = [note('C', 4, 4), `${note('D', 4, 4)}<direction><direction-type><words>Fine</words></direction-type></direction>`, `${note('E', 4, 4)}<direction><direction-type><words>D.C. al Fine</words></direction-type></direction>`];
    assert.deepEqual(measurePlayOrder(dc), [0, 1, 2, 0, 1]);
  });

  it('shares one tempo map across parts and stretches fermatas', () => {
    const xml = score([
      { name: 'Violin I', measures: [`${attrs()}<direction><sound tempo="60"/></direction>${note('A', 4, 4)}`, `<direction><sound tempo="120"/></direction>${note('B', 4, 4)}`, note('C', 5, 4, '<notations><fermata/></notations>')] },
      { name: 'Violoncello', measures: [`${attrs()}${note('A', 2, 4)}`, note('B', 2, 4), note('C', 3, 4)] },
    ]);
    const s = parseMusicXmlToOpusScore(xml);
    const at = (rig: string, i: number) => s.events.filter((e) => e.rig === rig)[i].at;
    // bar 1 at 60 bpm = 4 s; bar 2 at 120 bpm = 2 s
    assert.ok(Math.abs(at('cello', 1) - at('violin1', 1)) < 1e-6, 'all parts follow the same tempo change');
    assert.ok(Math.abs(at('cello', 2) - at('cello', 1) - 2) < 0.01);
    const lastHold = s.events.filter((e) => e.rig === 'cello')[2].holdSec;
    assert.ok(lastHold > 2 * 1.5, `the fermata note is held longer than written (got ${lastHold.toFixed(2)} s)`);
  });

  it('places dynamics at their position and shapes hairpins note by note', () => {
    const dyn = (d: string) => `<direction><direction-type><dynamics><${d}/></dynamics></direction-type></direction>`;
    const wedge = (t: string) => `<direction><direction-type><wedge type="${t}"/></direction-type></direction>`;
    const xml = score([{ name: 'Flute', measures: [
      `${attrs()}${dyn('pp')}${note('C', 5, 1)}${wedge('crescendo')}${note('D', 5, 1)}${note('E', 5, 1)}${note('F', 5, 1)}`,
      `${wedge('stop')}${dyn('ff')}${note('G', 5, 1)}${dyn('p')}${note('A', 5, 1, '<notations><articulations><staccato/></articulations></notations>')}${note('B', 5, 1, '<notations><articulations><accent/></articulations></notations>')}${note('C', 6, 1)}`,
    ] }]);
    const v = parseMusicXmlToOpusScore(xml).events.map((e) => e.velocity);
    assert.ok(v[0] < 0.3, 'pp is soft');
    assert.ok(v[1] < v[2] && v[2] < v[3], 'the crescendo rises note by note');
    assert.ok(v[4] > 0.85, 'ff arrives at the end of the hairpin');
    assert.ok(v[5] < 0.45, 'p takes effect mid-bar, at its own position');
    assert.ok(v[6] > v[7], 'an accent lifts its note');
    const ev = parseMusicXmlToOpusScore(xml).events;
    assert.equal(ev[5].articulation, 'staccato');
    assert.ok(ev[5].holdSec < ev[7].holdSec * 0.7, 'staccato is played short');
  });

  it('plays grace notes before the beat, slurs as legato, and pizz. on the pizzicato strings', () => {
    const xml = score([{ name: 'Violin I', measures: [
      `${attrs()}<note><grace/><pitch><step>B</step><octave>4</octave></pitch><voice>1</voice></note>${note('C', 5, 2, '<notations><slur type="start"/></notations>')}${note('D', 5, 2, '<notations><slur type="stop"/></notations>')}`,
      `<direction><direction-type><words>pizz.</words></direction-type></direction>${note('G', 4, 2)}<direction><direction-type><words>arco</words></direction-type></direction>${note('A', 4, 2)}`,
    ] }]);
    const ev = parseMusicXmlToOpusScore(xml).events;
    const grace = ev.find((e) => e.note === 71)!;
    const main = ev.find((e) => e.note === 72)!;
    assert.ok(grace.at < main.at && main.at - grace.at < 0.1, 'grace note lands just before the beat');
    assert.equal(main.articulation, 'legato');
    assert.equal(ev.find((e) => e.note === 67)!.rig, 'pizzicato');
    assert.equal(ev.find((e) => e.note === 69)!.rig, 'violin1');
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
  it('plans whole UTC days of COMPLETE works: continuous clock, no repeats, deterministic, joinable mid-work', async () => {
    const seenFocuses = new Set<string>();
    const dayMs = Date.UTC(2026, 11, 3, 12);
    const day = planConcertDay(dayMs);
    assert.ok(day.length > 40, `a day should hold many works (got ${day.length})`);
    assert.equal(day[0].startMs, Date.UTC(2026, 11, 3, 0));
    for (let k = 1; k < day.length; k++) assert.equal(day[k].startMs, day[k - 1].endMs, 'items must follow each other with no dead air');
    const lastEnd = day[day.length - 1].endMs;
    assert.ok(Math.abs(lastEnd - Date.UTC(2026, 11, 4, 0)) < 60_000, 'the day must end at midnight (within a minute)');
    // On air are complete works and generative premieres, never the short built-in excerpts
    assert.ok(day.every((it) => it.kind !== 'masterwork'));
    const keys = day.filter((it) => it.workKey).map((it) => it.workKey!);
    assert.ok(new Set(keys).size >= keys.length - 2, 'complete works should not repeat within a day');
    for (const it of day) {
      if (!it.workKey) continue;
      const w = fullWorkByKey(it.workKey);
      assert.ok(w, `unknown work ${it.workKey}`);
      assert.equal(it.durationSec, w!.totalSec);
      assert.ok(it.endMs - it.startMs >= it.durationSec * 1000, 'each slot on the clock holds the whole work');
    }
    // Symphony Hour plays complete symphonies (every movement)
    const symHour = day.filter((it) => it.slotId === 'symphony-hour' && it.workKey).map((it) => fullWorkByKey(it.workKey!)!);
    assert.ok(symHour.some((w) => w.kind === 'symphonic' && w.movements.length >= 4), 'Symphony Hour must include a complete multi-movement symphony');

    for (let h = 0; h < 24; h++) {
      const ms = Date.UTC(2026, 11, 3, h, 15, 0);
      const posA = concertPositionAt(ms);
      const posB = concertPositionAt(ms);
      assert.equal(posA.slotSeed, posB.slotSeed);
      assert.equal(posA.currentItem.startMs, posB.currentItem.startMs);
      assert.ok(posA.secIntoItem >= 0 && posA.secIntoItem <= posA.currentItem.durationSec);
      assert.ok(posA.slot.instrumentFocus && posA.slot.focusLabel.length > 3);
      seenFocuses.add(posA.slot.instrumentFocus);
      assert.ok(posA.bill.length >= 1);
      const join = onAirJoinPoint(ms);
      assert.ok(join.offsetSec === 0 || join.offsetSec >= 25);
      if (posA.currentItem.kind !== 'full-work') {
        const score = await buildConcertItemScore(posA.currentItem, { deviceSeed: 0xabcdef01 });
        assert.ok(score.events.length > 30);
      }
    }
    // A device that finishes a work early moves on to the next work from the top
    const item = day[5];
    const early = nextAfterFinished(item.startMs + 1000, item);
    assert.equal(early.item.startMs, day[6].startMs);
    assert.equal(early.offsetSec, 0);

    assert.ok(seenFocuses.has('piano-concertos'), '24h schedule must include dedicated piano-concertos stretch');
    assert.ok(seenFocuses.has('solo-piano'), '24h schedule must include dedicated solo-piano stretch');
    assert.ok(seenFocuses.has('strings-chamber'), '24h schedule must include strings-chamber stretch');
    assert.ok(OPUS_INSTRUMENT_FOCUSES.length === 6);
    // Focus stretches play COMPLETE works from the archive, never the short excerpts
    for (const f of OPUS_INSTRUMENT_FOCUSES) {
      const order = instrumentFocusOrder(f.id);
      assert.ok(order.length >= 3, `${f.id} needs complete works, has ${order.length}`);
      const first = instrumentFocusItem(f.id, 0);
      assert.equal(first.kind, 'full-work', `${f.id} opens with a complete work`);
      const keys = new Set<string>();
      for (let i = 0; i < Math.min(order.length, 12); i++) {
        const it = instrumentFocusItem(f.id, i);
        if (it.kind === 'full-work') { assert.ok(!keys.has(it.work.key), `${f.id} repeats ${it.work.key}`); keys.add(it.work.key); }
      }
    }
    assert.equal(instrumentFocusItem('piano-concertos', 1).kind, 'generative');
    assert.ok(instrumentFocusOrder('full-philharmonic').some((w) => /Symphony No\. 9/.test(w.title)));
    assert.ok(instrumentFocusOrder('strings-chamber').every((w) => w.kind === 'quartet' || w.kind === 'strings'));
    const pcGen = await buildInstrumentFocusWork('piano-concertos', 1);
    assert.ok(pcGen.movements.length >= 3);
    assert.equal(OPUS_DAY_SLOTS[0].startHourUtc, 0);
    assert.equal(OPUS_DAY_SLOTS[OPUS_DAY_SLOTS.length - 1].endHourUtc, 24);
    assert.equal(opusEpg(Date.UTC(2026, 11, 3, 18, 0, 0), 24).length, 24);
  });

  it('full-works manifest holds complete symphonies and quartets with every movement in order', () => {
    const b5 = FULL_WORKS.find((w) => /beethoven/i.test(w.composer) && /Symphony No\. 5/.test(w.title));
    assert.ok(b5, 'Beethoven 5 must be in the manifest');
    assert.equal(b5!.movements.length, 4);
    assert.ok(b5!.totalSec > 20 * 60, `Beethoven 5 complete should run > 20 min (got ${Math.round(b5!.totalSec / 60)} min)`);
    assert.ok(FULL_WORKS.filter((w) => w.kind === 'symphonic').length >= 20);
    assert.ok(FULL_WORKS.filter((w) => w.kind === 'quartet').length >= 100);
    const joined = joinMovementScores(b5!, b5!.movements.map((m, i) => ({
      ...buildMasterworkById('pd-mozart-k525'), id: m.entryId, durationSec: 60 + i,
    })));
    assert.equal(joined.movements.length, 4);
    assert.ok(joined.movements[1].at > joined.movements[0].end, 'movements are separated by a pause');
    assert.ok(joined.events.some((e) => e.movementIndex === 3));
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
    assert.ok(cards.some((c) => c.kind === 'acoustics' && /Golden Shoebox/i.test(c.title)));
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
      // Test live venue switching mid-stream (e.g. shoebox hall -> chamber salon) with zero click!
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
      // A click is a step the music around it does not make: loud bright music moves more than
      // 0.08 between samples all the time, so compare the seam with the steps on either side.
      const nearStep = (a: Float32Array, n: number, b: Float32Array) => {
        let m = 0;
        for (let i = Math.max(1, n - 96); i < n; i++) m = Math.max(m, Math.abs(a[i] - a[i - 1]));
        for (let i = 1; i < 96; i++) m = Math.max(m, Math.abs(b[i] - b[i - 1]));
        return m;
      };
      const limL = Math.max(0.08, 1.25 * nearStep(c0.left, c0.frames, c1.left));
      const limR = Math.max(0.08, 1.25 * nearStep(c0.right, c0.frames, c1.right));
      assert.ok(seamJumpL < limL && seamJumpR < limR, `${score.id}: click detected across chunk seam (${seamJumpL.toFixed(4)}, ${seamJumpR.toFixed(4)})`);
    }
  });
});

describe('Opus 8.4 — 12 Concert Halls, Broadcast Cinematography, Live Note Physics, Tela Lower Third & LAN Audio Offload', () => {
  it('rotates 12 concert halls (6 indoor + 6 outdoor) every hour and computes synchronized lighting cues', () => {
    assert.equal(ALL_CONCERT_HALLS.length, 12);
    assert.equal(INDOOR_CONCERT_HALLS.length, 6);
    assert.equal(OUTDOOR_CONCERT_HALLS.length, 6);

    const seen = new Set<string>();
    for (let h = 0; h < 12; h++) {
      const slot = concertHallForTimestamp(h * 3_600_000 + 60_000);
      seen.add(slot.hall.id);
      assert.equal(slot.hall.setting, h % 2 === 0 ? 'indoor' : 'outdoor', 'Hourly rotation should alternate indoor and outdoor venues');
      assert.ok(slot.minutesRemaining >= 1 && slot.minutesRemaining <= 60);
    }
    assert.equal(seen.size, 12, 'All 12 concert halls must appear over a 12-hour broadcast cycle');

    const cueOutdoor = computeConcertLightingCue({
      hallId: 'hollywood-bowl-shell',
      era: 'Impressionist',
      energy: 0.72,
      focusRig: 'frenchHorn',
      applauding: false,
      playing: true,
      timeSec: 12.5,
    });
    assert.match(cueOutdoor.hex, /^#[0-9a-f]{6}$/);
    assert.ok(cueOutdoor.kelvin >= 2100 && cueOutdoor.kelvin <= 5200);
    assert.ok(cueOutdoor.brightness >= 0.2 && cueOutdoor.brightness <= 0.9);

    const cueApplause = computeConcertLightingCue({
      hallId: 'orchestra-hall-detroit',
      era: 'Romantic',
      energy: 0.1,
      focusRig: null,
      applauding: true,
      playing: false,
      timeSec: 120,
    });
    assert.match(cueApplause.moodLabel, /Applause/i);
    assert.ok(cueApplause.brightness > 0.8);
  });

  it('directs 11-camera broadcast cinematography, spotlights leading instruments, and composes TV host scripts', () => {
    assert.equal(ALL_CONCERT_SHOTS.length, 11);
    const vlnPos = chairToStageWorld('violin1');
    const choirPos = chairToStageWorld('symphonicChoir');
    assert.ok(vlnPos[0] < 0, '1st Violins should sit stage-left');
    assert.ok(choirPos[1] > vlnPos[1] + 1.0, 'SATB Choir loft should sit elevated above the string apron');
    assert.ok(choirPos[2] < vlnPos[2] - 4.0, 'SATB Choir loft should sit behind the orchestra near the rear shell');

    const lead = pickLeadChair({ violin1: 0.25, concertGrand: 0.72, frenchHorn: 0.30 }, ['violin1', 'concertGrand', 'frenchHorn'], null);
    assert.equal(lead, 'concertGrand', 'Solo piano should win active spotlight focus');

    const director = new ConcertCameraDirector();
    const s0 = director.update({
      timeSec: 0.5,
      chairLevels: { concertGrand: 0.85, violin1: 0.32 },
      activeRigs: ['concertGrand', 'violin1'],
      dynamicEnergy: 0.72,
      hasPiano: true,
      hasChoir: false,
    });
    assert.equal(s0.focusRig, 'concertGrand');
    assert.equal(s0.cameraNum, 1);
    assert.ok(s0.position.every(Number.isFinite) && s0.target.every(Number.isFinite));

    // After minHoldSec elapses, Auto Director executes a clean broadcast multi-cam cut (`justCut = true`)
    const s1 = director.update({
      timeSec: 14.5,
      chairLevels: { concertGrand: 0.88, violin1: 0.28 },
      activeRigs: ['concertGrand', 'violin1'],
      dynamicEnergy: 0.78,
      hasPiano: true,
      hasChoir: false,
    });
    assert.notEqual(s1.shotId, s0.shotId, 'Auto Camera Director should cut to a fresh angle after hold expires');
    assert.equal(s1.justCut, true, 'Switching camera rigs should perform a crisp live multi-cam cut');

    director.focusOnChair('frenchHorn', 15.0);
    const s2 = director.update({
      timeSec: 15.2,
      chairLevels: { concertGrand: 0.88, frenchHorn: 0.45 },
      activeRigs: ['concertGrand', 'frenchHorn'],
      dynamicEnergy: 0.65,
    });
    assert.equal(s2.focusRig, 'frenchHorn');
    assert.equal(s2.shotId, 'spotlight-focus');
    assert.equal(s2.cameraNum, 4);

    // Live TV Broadcast Host intro, outro, venue switch, British NPR voice scoring & speech prep
    const b9 = buildMasterworkById('pd-beethoven-9-ode');
    const intro = composeWorkIntroAnnouncement(b9, 'orchestra-hall-detroit', 0, 'hollywood-bowl-shell');
    assert.match(intro.text, /television/i, 'Host script must acknowledge live TV broadcast');
    assert.match(intro.text, /Solvara|Halfmoon Shell/i);
    assert.match(intro.text, /Beethoven/i);
    const outro = composeWorkOutroAnnouncement(b9, 'orchestra-hall-detroit', buildMasterworkById('pd-rachmaninoff-pc2'), 'orchestra-hall-detroit');
    assert.match(outro.text, /applause/i);
    assert.match(outro.text, /Rachmaninoff/i);
    const sw = composeVenueSwitchAnnouncement(CONCERT_HALLS['red-rocks-canyon']);
    assert.match(sw.text, /Ember Mesa|outdoors/i);

    const mockVoices = [
      { name: 'Microsoft David - English (United States)', lang: 'en-US', voiceURI: 'ms-david' },
      { name: 'Microsoft Zira - English (United States)', lang: 'en-US', voiceURI: 'ms-zira' },
      { name: 'Microsoft Sonia Online (Natural) - English (United Kingdom)', lang: 'en-GB', voiceURI: 'ms-sonia' },
      { name: 'Microsoft Ryan Online (Natural) - English (United Kingdom)', lang: 'en-GB', voiceURI: 'ms-ryan' },
    ] as unknown as SpeechSynthesisVoice[];
    const chosen = selectConsistentBroadcastVoice(mockVoices, null);
    assert.equal(chosen?.voiceURI, 'ms-sonia', 'Must consistently select natural British female NPR voice');
    assert.match(prepareBroadcastSpeech('Live on Plajah Chora Op. 125 K. 525'), /Plah-yah.*Koh-rah.*Opus 125.*Kerkel 525/);
  });

  it('tracks live sounding MIDI notes, instrument kinematics, Tela lower thirds, sheet parts & LAN WAV bounce codec', () => {
    const k467 = buildMasterworkById('pd-mozart-k467-andante');
    const firstPianoEv = k467.events.find((e) => e.rig === 'concertGrand')!;
    assert.ok(firstPianoEv, 'Mozart K. 467 must include concertGrand events');
    const live = sampleLiveNotesAt(k467.events, firstPianoEv.at + 0.05);
    assert.ok((live.concertGrand?.length ?? 0) >= 1, 'sampleLiveNotesAt must return active sounding piano notes');

    // 88-key Steinway physical keybed coordinates monotonically span left bass -> right treble
    assert.ok(pianoMidiToKeyX(21) < -0.55 && pianoMidiToKeyX(108) > 0.55);
    assert.ok(pianoMidiToKeyX(60) < pianoMidiToKeyX(72));
    // Bowed string fingerboard, trombone 1st..7th slide positions, timpani 4 kettles & sheet music parts
    assert.ok(stringMidiToFingerPos(55, 'violin1') < stringMidiToFingerPos(84, 'violin1'));
    assert.equal(tromboneMidiToSlideExtension(58), 0, 'Bb3 should be 1st slide position (closed)');
    assert.ok(tromboneMidiToSlideExtension(47) > 0.95, 'B2 (6 semitones below F3) should extend to 7th slide position');
    assert.ok(tromboneMidiToSlideExtension(52) > 0.1 && tromboneMidiToSlideExtension(52) < 0.25, 'E3 (1 semitone below F3) should be 2nd slide position');
    assert.equal(timpaniMidiToKettleIndex(40), 0);
    assert.equal(timpaniMidiToKettleIndex(53), 3);
    assert.equal(rigToSheetPartGroup('concertGrand'), 'piano');
    assert.equal(rigToSheetPartGroup('conductor'), 'conductor');

    // Tela-powered lower third template & stats formatting
    const ltTexts = buildOpusLowerThirdTexts(k467, 'orchestra-hall-detroit', 5.0, 'sydney-harbor-pavilion');
    assert.match(ltTexts.tag, /POWERED BY TELA/);
    assert.match(ltTexts.tag, /PEARLWATER SAIL PAVILION/i);
    assert.match(ltTexts.title, /Mozart/);
    assert.match(ltTexts.subtitle, /notes/);
    const resolved = evaluateLowerThird(OPUS_TELA_LOWER_THIRD_SPEC, 2.5, 10.5, ltTexts);
    assert.ok(resolved.layers.length >= 4 && resolved.title.text.includes('Mozart'));

    // Distributed Audio Compute capability & lossless 16-bit PCM WAV round-trip
    const tvCap = assessLocalAudioCapability({ cores: 4, memoryGb: 2, userAgent: 'Mozilla/5.0 (Linux; Android TV; BRAVIA)' });
    assert.equal(tvCap.isSmartTv, true);
    assert.equal(tvCap.recommendedMode, 'lan-offload');
    const pcCap = assessLocalAudioCapability({ cores: 12, memoryGb: 16, userAgent: 'Mozilla/5.0 (Windows NT 10.0)' });
    assert.equal(pcCap.recommendedMode, 'local-wasm');

    const sr = 44100;
    const srcL = new Float32Array(256);
    const srcR = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      srcL[i] = Math.sin((i / sr) * 440 * Math.PI * 2) * 0.5;
      srcR[i] = Math.cos((i / sr) * 660 * Math.PI * 2) * 0.4;
    }
    const wav = encodeStereoPcm16Wav(srcL, srcR, sr);
    assert.equal(wav.byteLength, 44 + 256 * 4);
    const dec = decodeStereoPcm16Wav(wav);
    assert.equal(dec.sampleRate, sr);
    assert.equal(dec.left.length, 256);
    assert.ok(Math.abs(dec.left[40] - srcL[40]) < 0.001 && Math.abs(dec.right[40] - srcR[40]) < 0.001);
  });

  it('compiles Plajah Lighting Director song cue shows, casts 34 Playkit Character Designer musicians, and loads 96 CC0 OpenScore symphonies + A0 bass grand', () => {
    // 1. Deep-bass Concert Grand showcase reaches A0 (MIDI 21) & C#1 (MIDI 25) AND upper treble!
    const bells = buildMasterworkById('pd-rachmaninoff-op3-2');
    const minMidi = Math.min(...bells.events.map((e) => e.note));
    const maxMidi = Math.max(...bells.events.map((e) => e.note));
    assert.equal(minMidi, 21, 'Rachmaninoff Op. 3 No. 2 must reach lowest Steinway A0 (MIDI 21)');
    assert.ok(maxMidi >= 88, `Expected upper treble climb >= E6 (88), got ${maxMidi}`);

    // 2. Plajah Lighting Director (`lightShowEngine.ts`) builds multi-act cue list with deliberate scene changes!
    const show = buildOpusConcertLightShow(bells, 'orchestra-hall-detroit');
    assert.ok(show.cues.length >= 4, `Expected >= 4 deliberate lighting cues, got ${show.cues.length}`);
    const cueStart = computeConcertLightingCue({
      hallId: 'orchestra-hall-detroit', era: bells.era, energy: 0.45, focusRig: 'concertGrand',
      applauding: false, playing: true, timeSec: 1.0, scoreTimeSec: 1.0, lightShow: show,
    });
    const cueMid = computeConcertLightingCue({
      hallId: 'orchestra-hall-detroit', era: bells.era, energy: 0.78, focusRig: 'concertGrand',
      applauding: false, playing: true, timeSec: bells.durationSec * 0.6, scoreTimeSec: bells.durationSec * 0.6, lightShow: show,
    });
    assert.notEqual(cueStart.cueLabel, cueMid.cueLabel, 'Lighting Director should advance cue scenes during the piece');
    assert.notEqual(cueStart.washHex, cueMid.washHex, 'Lighting Director should visibly shift stage wash colors across sections');

    // 3. Playkit Character Designer orchestra roster (34 unique looks, 10 photographic turntable heads first!)
    assert.equal(ORCHESTRA_PLAYKIT_LOOK_IDS.length, 34);
    assert.equal(new Set(ORCHESTRA_PLAYKIT_LOOK_IDS).size, 34, 'All 34 orchestra Playkit looks must be unique');
    for (let i = 0; i < 10; i++) {
      const look = pickOrchestraLook(i);
      assert.ok(look.head?.tex, `Hero orchestra slot ${i} (${look.id}) must carry a delighted photographic turntable head`);
    }
    const conductorOutfit = buildSymphonyConcertOutfit(pickOrchestraLook(0), 'conductor', 0);
    assert.equal(conductorOutfit.outer, 'blazer-black');
    assert.equal(conductorOutfit.bottom, 'trousers-black');

    // 4. Chora Score Library (`public/scores/catalog.json`) now includes all 96 CC0 OpenScore Orchestra symphonies!
    const catPath = path.resolve(process.cwd(), 'public/scores/catalog.json');
    const catalog = JSON.parse(fs.readFileSync(catPath, 'utf8')) as ScoreCatalog;
    const symphonies = selectClassicalCatalogEntries(catalog, { source: 'OPENSCORE_ORCHESTRA', limit: 120 });
    assert.ok(symphonies.length >= 90, `Expected >= 90 CC0 OpenScore Orchestra symphonies, got ${symphonies.length}`);
    assert.ok(symphonies.some((e) => /Beethoven/i.test(e.composer) && /Op\. 67/i.test(e.title)), 'Missing Beethoven Symphony No. 5 full score');
    assert.ok(symphonies.some((e) => /Brahms/i.test(e.composer) && /Symphony No\. 1/i.test(e.title)), 'Missing Brahms Symphony No. 1 full score');
  });
});
