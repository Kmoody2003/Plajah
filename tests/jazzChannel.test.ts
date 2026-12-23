// Channel 8.9 (services/jazz): charts, the hourly trip, the band's playing and the WASM render.
//   npm run test:jazz
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  A_FINAL, A_SECTIONS, ABAC, BLUES_BASIC, BLUES_INTROS, BLUES_JAZZ, BLUES_MINOR, BRIDGES, INTROS, RHYTHM_A, STRAINS, VERSES,
  HOUR_STOPS, JAZZ_STYLES, JAZZ_STYLE_IDS, NIGHT_STOPS, chordAt, chordPcs, composeTune, jazzOnAir, parseChart, pc, planHour,
  planTune, tuneToOpusScore, type JazzStyleId,
} from '../services/jazz';
import { ALL_JAZZ_RIG_IDS, ALL_OPUS_RIG_IDS, OPUS_RIGS } from '../services/opus/orchestraRigs';
import { OpusRendererCore } from '../services/opus/opusRendererCore';
import { voiceStrings } from '../services/jazz/strings';

const HOUR_DAY = 486_000 + 14; // an hour index at 14:00 UTC
const HOUR_NIGHT = 486_000 + 2; // 02:00 UTC

describe('harmony', () => {
  it('every chart parses in all twelve keys', () => {
    const charts = [...A_FINAL, ...A_SECTIONS, ...ABAC, ...BLUES_BASIC, ...BLUES_INTROS, ...BLUES_JAZZ, ...BLUES_MINOR, ...BRIDGES, ...INTROS, ...RHYTHM_A, ...STRAINS, ...VERSES];
    for (const c of charts) for (let k = 0; k < 12; k++) {
      const bars = parseChart(c, k);
      assert.ok(bars.length >= 4, c);
      for (const b of bars) assert.equal(b.chords.reduce((s, x) => s + x.beats, 0), 4, c);
    }
  });
  it('form lengths are standard', () => {
    for (const c of [...BLUES_BASIC, ...BLUES_JAZZ, ...BLUES_MINOR]) assert.equal(parseChart(c, 0).length, 12);
    for (const c of [...A_SECTIONS, ...A_FINAL, ...BRIDGES, ...RHYTHM_A]) assert.equal(parseChart(c, 0).length, 8);
    for (const c of STRAINS) assert.equal(parseChart(c, 0).length, 16);
    for (const c of ABAC) assert.equal(parseChart(c, 0).length, 32);
  });
});

describe('the hourly trip', () => {
  for (const [name, hour, stops] of [['day', HOUR_DAY, HOUR_STOPS], ['night', HOUR_NIGHT, NIGHT_STOPS]] as const) {
    it(`a ${name} hour fills 60 minutes and visits every stop in order`, () => {
      const tunes = planHour(hour);
      const last = tunes[tunes.length - 1];
      assert.ok(Math.abs(last.startSec + last.plan.durationSec - 3600) < 30, `hour ends at ${last.startSec + last.plan.durationSec}`);
      const order = tunes.map((t) => t.plan.style).filter((s) => s !== 'intermission');
      const firstSeen = stops.map((s) => order.indexOf(s.style));
      assert.ok(firstSeen.every((i) => i >= 0), `missing stops: ${stops.filter((_, k) => firstSeen[k] < 0).map((s) => s.style)}`);
      for (let k = 1; k < firstSeen.length; k++) assert.ok(firstSeen[k] > firstSeen[k - 1], 'stops in order');
      assert.equal(new Set(tunes.map((t) => t.plan.title)).size, tunes.length, 'no title twice in an hour');
      // the year goes forward through the hour
      const years = tunes.filter((t) => t.plan.year).map((t) => t.plan.year);
      assert.ok(years[0] <= 1925 && years[years.length - 1] >= 1949);
    });
  }
  it('joins mid-tune from the clock and is the same on every screen', () => {
    const ms = HOUR_DAY * 3_600_000 + 1234_567;
    const a = jazzOnAir(ms);
    const b = jazzOnAir(ms);
    assert.equal(a.tune.plan.id, b.tune.plan.id);
    assert.ok(a.offsetSec >= 0 && a.offsetSec <= a.tune.plan.durationSec + 3);
    assert.notEqual(a.next.plan.id, a.tune.plan.id);
  });
});

describe('the band', () => {
  const plans = JAZZ_STYLE_IDS.map((id) => planTune(777, id));

  it('is deterministic', () => {
    const p = planTune(31337, 'kc');
    assert.deepEqual(composeTune(p).events.slice(0, 200), composeTune(p).events.slice(0, 200));
  });

  it('plays every note inside the instrument and inside the tune', () => {
    for (const p of plans) {
      const { events } = composeTune(p);
      assert.ok(events.length > 300, p.style);
      for (const e of events) {
        const r = OPUS_RIGS[e.rig];
        assert.ok(e.note >= r.floor && e.note <= r.ceiling, `${p.style} ${e.rig} ${e.note}`);
        assert.ok(Number.isFinite(e.at) && e.at >= 0 && e.at < p.durationSec, `${p.style} at ${e.at}`);
        assert.ok(e.holdSec > 0 && e.velocity > 0 && e.velocity <= 1);
      }
    }
  });

  it('puts each style on its own bandstand', () => {
    for (const p of plans) {
      const st = JAZZ_STYLES[p.style as JazzStyleId];
      const rigs = new Set(composeTune(p).events.map((e) => e.rig));
      assert.ok(rigs.has(st.bass.rig), `${p.style} bass`);
      assert.ok(rigs.has(st.comp.rig), `${p.style} comp`);
      if (st.sections) assert.ok(rigs.has('jzSaxes') && rigs.has('jzTrumpets') && rigs.has('jzTrombones'));
      else if (st.pit) assert.ok(rigs.has(st.pit.strings));
      else assert.ok(rigs.has(st.lead), `${p.style} lead ${st.lead}`);
      if (st.drums === 'twenties') assert.ok(rigs.has('jzSnare') && !rigs.has('jzRide'), 'no ride cymbal in the 1920s');
    }
  });

  it('swings: the ride cymbal offbeat lands where the style says', () => {
    const p = planTune(5, 'kc');
    const beat = 60 / p.bpm;
    const ride = composeTune(p).events.filter((e) => e.rig === 'jzRide').map((e) => (e.at / beat) % 1);
    const offbeats = ride.filter((f) => f > 0.3 && f < 0.9);
    const mean = offbeats.reduce((a, b) => a + b, 0) / offbeats.length;
    assert.ok(Math.abs(mean - p.swing) < 0.05, `offbeat at ${mean.toFixed(3)} vs swing ${p.swing.toFixed(3)}`);
  });

  it('walks: four bass notes a bar, roots on the downbeat', () => {
    const p = planTune(9, 'bebop');
    const beat = 60 / p.bpm;
    const { events } = composeTune(p);
    const solo = p.sections.find((s) => s.kind === 'solo')!;
    let roots = 0, bars = 0;
    for (let b = solo.startBar; b < solo.startBar + solo.bars; b++) {
      const inBar = events.filter((e) => e.rig === 'jzBass' && e.at >= (b * 4 - 0.1) * beat && e.at < (b * 4 + 3.9) * beat);
      assert.equal(inBar.length, 4, `bar ${b}`);
      const chart = p.chorus[(b - solo.startBar) % p.chorus.length];
      if (pc(inBar[0].note) === chart.chords[0].chord.root) roots++;
      bars++;
    }
    assert.ok(roots / bars > 0.95, `${roots}/${bars} roots`);
  });

  it('writes heads with chord tones on the strong beats', () => {
    for (const id of ['nola', 'bebop', 'cool', 'kc'] as JazzStyleId[]) {
      const p = planTune(21, id);
      const st = JAZZ_STYLES[id];
      const beat = 60 / p.bpm;
      const head = p.sections.find((s) => s.kind === 'head')!;
      const notes = composeTune(p).events.filter((e) => e.rig === st.lead && e.at >= head.startBar * 4 * beat && e.at < (head.startBar + p.chorus.length) * 4 * beat);
      let strong = 0, tones = 0;
      for (const n of notes) {
        const b = n.at / beat;
        const near = Math.round(b);
        if (Math.abs(b - near) > 0.2 || near % 2) continue; // horns lay the downbeat back a little
        const bar = Math.floor(near / 4) - head.startBar;
        const c = chordAt(p.chorus[bar % p.chorus.length], near % 4);
        strong++;
        // a riff on a blues may sit on the key's blues scale instead (the flat 3rd, 5th and 7th)
        const bluesOk = p.shape === 'blues' && [0, 3, 5, 6, 7, 10].includes(pc(n.note - p.keyPc));
        if (chordPcs(c).includes(pc(n.note)) || bluesOk) tones++;
      }
      assert.ok(strong >= 4 && tones / strong >= 0.8, `${id}: ${tones}/${strong}`);
    }
  });

  it('lifts Broadway’s last eight bars a half step', () => {
    const p = planTune(3, 'broadway');
    const last = p.sections.find((s) => s.kind === 'headOut')!;
    assert.equal(last.keyShift, 1);
    assert.ok(last.chartOffset > 0);
  });

  it('keeps the orchestra’s chairs as they were', () => {
    assert.equal(ALL_OPUS_RIG_IDS.length, 38);
    assert.ok(ALL_JAZZ_RIG_IDS.length >= 20);
    for (const id of ALL_JAZZ_RIG_IDS) assert.ok(OPUS_RIGS[id], id);
  });

  it('hands the Opus engine a groove score', () => {
    const p = plans[0];
    const s = tuneToOpusScore(p);
    assert.equal(s.groove, true);
    assert.equal(s.durationSec, p.durationSec);
    assert.ok(s.movements[0].sections.length === p.sections.length);
  });
});

describe('the sound', () => {
  it('renders on the WASM instruments without silence or broken samples', () => {
    const wasm = path.resolve('services/melos/beats/engine/dsp/plajah_audio.wasm');
    const mod = new WebAssembly.Module(fs.readFileSync(wasm));
    for (const id of ['nola', 'big-band'] as JazzStyleId[]) {
      const p = planTune(11, id);
      const score = tuneToOpusScore(p);
      const head = p.sections.find((s) => s.kind === 'head')!;
      const core = new OpusRendererCore(mod, score, 22050, head.startBar * 4 * 60 / p.bpm, { venue: score.venue });
      const c = core.renderChunk(3);
      let sum = 0, peak = 0;
      for (let k = 0; k < c.frames; k++) {
        assert.ok(Number.isFinite(c.left[k]) && Number.isFinite(c.right[k]));
        sum += c.left[k] ** 2;
        peak = Math.max(peak, Math.abs(c.left[k]), Math.abs(c.right[k]));
      }
      const rms = Math.sqrt(sum / c.frames);
      assert.ok(rms > 0.005, `${id} too quiet: ${rms}`);
      assert.ok(peak < 1, `${id} clips: ${peak}`);
    }
  });
});

describe('the recorded kit', () => {
  it('maps every sampled stroke to a pad that exists, and credits the kits', async () => {
    const { JAZZ_KIT_MAP, jazzKitPlan, jazzKitCredits, jazzTakeUrl } = await import('../services/jazz/kitSamples');
    const plan = jazzKitPlan();
    for (const [rig, notes] of Object.entries(JAZZ_KIT_MAP)) {
      const chair = plan.chairs.find((c) => c.rig === rig);
      assert.ok(chair, `${rig} has no recorded pads`);
      for (const note of Object.keys(notes!)) assert.ok(chair!.notes.some((n) => n.note === Number(note)), `${rig} note ${note} found no pad`);
    }
    // strokes a one-shot can't play stay physical
    const snare = plan.chairs.find((c) => c.rig === 'jzSnare')!;
    assert.ok(!snare.notes.some((n) => n.note === 59 || n.note === 63));
    assert.ok(!plan.chairs.some((c) => c.rig === 'jzHat' || c.rig === 'jzBass' || c.rig === 'jzVibes'));
    assert.ok(plan.hashes.length > 20 && plan.hashes.length <= 128);
    assert.match(jazzTakeUrl(plan.hashes[0]), /^https:\/\/firebasestorage\.googleapis\.com\/.+meka%2Fkits%2Fv1%2F[0-9a-f]{64}\.flac\?alt=media&token=/);
    const credits = jazzKitCredits();
    assert.ok(credits.length >= 1 && credits.every((c) => c.length > 10));
    for (const k of plan.kits) if (k.license !== 'CC0-1.0') assert.ok(credits.includes(k.credit), `${k.id} needs its credit`);
  });

  it('plays recorded takes on sampled chairs and leaves the other strokes physical', async () => {
    const { jazzKitPlan, buildChairs } = await import('../services/jazz/kitSamples');
    const mod = new WebAssembly.Module(fs.readFileSync(path.resolve('services/melos/beats/engine/dsp/plajah_audio.wasm')));
    const plan = jazzKitPlan();
    // stand-in takes: a decaying 120 Hz thump, so the test needs no network
    const fake = (sr: number) => {
      const n = Math.round(sr * 0.6);
      const c = new Float32Array(n);
      for (let i = 0; i < n; i++) c[i] = 0.8 * Math.sin((2 * Math.PI * 120 * i) / sr) * Math.exp(-i / (sr * 0.12));
      return { sampleRate: sr, channels: [c, c.slice()] };
    };
    const samples = buildChairs(plan, new Map(plan.hashes.map((h) => [h, fake(44100)])));
    assert.ok(samples.jzKick && samples.jzRide);
    const p = planTune(11, 'kc');
    const score = tuneToOpusScore(p);
    const head = p.sections.find((s) => s.kind === 'head')!;
    const at = head.startBar * 4 * 60 / p.bpm;
    const kickOnly = { ...score, events: score.events.filter((e) => e.rig === 'jzKick') };
    const level = (smp?: typeof samples) => {
      const c = new OpusRendererCore(mod, kickOnly, 22050, at, { venue: score.venue, samples: smp }).renderChunk(3);
      let sum = 0;
      for (let k = 0; k < c.frames; k++) { assert.ok(Number.isFinite(c.left[k])); sum += c.left[k] ** 2; }
      return Math.sqrt(sum / c.frames);
    };
    const physical = level(), sampled = level(samples);
    assert.ok(physical > 1e-4 && sampled > 1e-4, `silent: physical ${physical}, sampled ${sampled}`);
    assert.ok(Math.abs(20 * Math.log10(sampled / physical)) > 0.5, 'the sampled kick sounds the same as the physical one');
    // a brush sweep (59) is not a recorded pad, so it still sounds through BANDSTAND
    const sweep = { ...score, events: [{ ...score.events.find((e) => e.rig === 'jzKick')!, rig: 'jzSnare' as const, note: 59, holdSec: 2, at }] };
    const c = new OpusRendererCore(mod, sweep, 22050, at, { venue: score.venue, samples }).renderChunk(2);
    let s2 = 0;
    for (let k = 0; k < c.frames; k++) s2 += c.left[k] ** 2;
    assert.ok(Math.sqrt(s2 / c.frames) > 1e-4, 'the sweep went silent');
  });
});


describe('strings', () => {
  it('keeps the first violins at or below C6, where the bowed model still plays in tune', () => {
    for (const quality of ['maj7', 'm7', '7', '9', 'm7b5'] as const) {
      let prev: number[] | null = null;
      for (let step = 0; step < 24; step++) {
        const v = voiceStrings({ root: (step * 5) % 12, quality }, prev, 88, step % 2 === 0);
        assert.equal(v.length, 4, `${quality} step ${step} has no voicing`);
        assert.ok(v[3] <= 84, `${quality} step ${step}: 1st violins at ${v[3]}`);
        assert.ok(v[0] < v[1] && v[1] < v[2] && v[2] < v[3], `${quality} step ${step}: parts cross`);
        prev = v;
      }
    }
  });
});
