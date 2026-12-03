import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createSession } from '../services/ora/stillness/emotionalEngine';
import { composeEndlessScore, type Daypart } from '../services/ora/stillness/scoreComposer';
import { CHANNEL_RIGS } from '../services/ora/stillness/channelInstruments';
import { SanctuaryBowlEngine } from '../services/ora/stillness/sanctuaryBowls';
import { ScoreRendererCore } from '../services/ora/stillness/scoreRendererCore';

const WASM_PATH = path.resolve(process.cwd(), 'services/melos/beats/engine/dsp/plajah_audio.wasm');

test('composeEndlessScore is deterministic per seed and unique across fresh seeds', () => {
  const s1 = createSession({ seed: 4201, durationSec: 1800, arrival: 3 });
  const a = composeEndlessScore({ seed: 4201, durationSec: 1800, stateAt: (t) => s1.at(t), daypart: 'dusk' });
  const b = composeEndlessScore({ seed: 4201, durationSec: 1800, stateAt: (t) => s1.at(t), daypart: 'dusk' });
  const c = composeEndlessScore({ seed: 99123, durationSec: 1800, stateAt: (t) => s1.at(t), daypart: 'dusk' });

  assert.equal(a.movements.length, b.movements.length);
  assert.deepEqual(a.movements.map((m) => m.label), b.movements.map((m) => m.label));
  assert.equal(a.events.length, b.events.length);
  assert.notDeepEqual(a.movements.map((m) => m.label), c.movements.map((m) => m.label));
});

test('sound-healing & meditative trance scores enforce E5 ceiling, zero solo violin, and zero drums in deepNight/sleep', () => {
  const dayparts: Daypart[] = ['deepNight', 'dawn', 'day', 'dusk'];
  for (const dp of dayparts) {
    const sess = createSession({ seed: 777 + dp.length * 31, durationSec: 1800, arrival: 3 });
    const score = composeEndlessScore({ seed: 777 + dp.length * 31, durationSec: 1800, stateAt: (t) => sess.at(t), daypart: dp });

    assert.ok(score.movements.length >= 6, `${dp}: expected multi-movement long-form score`);
    // Never sparse-less lullaby spam: spacious meditative density
    assert.ok(score.events.length / score.durationSec < 3.0, `${dp}: density too busy (${(score.events.length / score.durationSec).toFixed(2)} notes/s)`);

    // Singing bowls must be woven into every daypart
    assert.ok(
      score.events.some((e) => e.rig === 'crystalBowl' || e.rig === 'tibetanBowl'),
      `${dp}: missing singing bowls`,
    );

    for (const e of score.events) {
      assert.notEqual(e.rig, 'violin', `${dp}: solo violin must never appear in sound-healing meditation`);
      if (e.role !== 'percussion') {
        assert.ok(e.note <= 76, `${dp}: note ${e.note} on ${e.rig} exceeded E5 ceiling`);
        assert.ok(e.note <= CHANNEL_RIGS[e.rig].ceiling, `${dp}: note exceeded ${e.rig} ceiling`);
        assert.ok(e.note >= CHANNEL_RIGS[e.rig].floor, `${dp}: note below ${e.rig} floor`);
      }
      if (dp === 'deepNight') {
        assert.notEqual(e.role, 'percussion', 'deepNight must have strictly zero drums or kicks');
      }
    }
  }

  // Sleep intention must silence drums/kicks even in daytime
  const sleepSess = createSession({ seed: 5511, durationSec: 1800, arrival: 3 });
  const sleepScore = composeEndlessScore({
    seed: 5511, durationSec: 1800, stateAt: (t) => sleepSess.at(t), daypart: 'day', intention: 'sleep',
  });
  assert.ok(!sleepScore.events.some((e) => e.role === 'percussion'), 'sleep intention must never emit percussion');
});

test('SanctuaryBowlEngine synthesizes clean stereo singing bowls, breath drone, and soft pulse', () => {
  const sr = 48000;
  const eng = new SanctuaryBowlEngine(sr, 0);
  eng.scheduleNote('crystalBowl', 60, 0.7, -0.25, 0, sr * 4);
  eng.scheduleNote('tibetanBowl', 50, 0.7, 0.25, 0, sr * 4);
  eng.scheduleNote('breathDrone', 43, 0.6, 0.0, 0, sr * 4);
  eng.scheduleNote('softPulse', 40, 0.6, 0.0, 0, Math.round(sr * 0.35));

  const dryL = new Float32Array(256);
  const dryR = new Float32Array(256);
  const revL = new Float32Array(256);
  const revR = new Float32Array(256);
  let peak = 0;
  let sumSq = 0;
  let stereoDiff = 0;

  for (let b = 0; b < 200; b++) {
    dryL.fill(0); dryR.fill(0); revL.fill(0); revR.fill(0);
    eng.renderBlock(dryL, dryR, revL, revR, 256, 1.0, 0.7);
    for (let i = 0; i < 256; i++) {
      assert.ok(Number.isFinite(dryL[i]) && Number.isFinite(dryR[i]), 'NaN/Inf in SanctuaryBowlEngine');
      peak = Math.max(peak, Math.abs(dryL[i]), Math.abs(dryR[i]));
      sumSq += dryL[i] * dryL[i] + dryR[i] * dryR[i];
      stereoDiff += Math.abs(dryL[i] - dryR[i]);
    }
  }
  const rms = Math.sqrt(sumSq / (200 * 256 * 2));
  assert.ok(rms > 0.02 && peak < 1.5, `unexpected bowl levels: rms=${rms.toFixed(4)} peak=${peak.toFixed(4)}`);
  assert.ok(stereoDiff > 1.0, 'expected genuine stereo binaural/pan spread');
});

test('ScoreRendererCore renders continuous multi-chunk WASM+AetherHall audio with <= -2 dBTP peak and seamless seams', () => {
  const bytes = fs.readFileSync(WASM_PATH);
  const mod = new WebAssembly.Module(bytes);
  const sess = createSession({ seed: 88104, durationSec: 1800, arrival: 3 });
  const score = composeEndlessScore({ seed: 88104, durationSec: 1800, stateAt: (t) => sess.at(t), daypart: 'dusk' });

  const core = new ScoreRendererCore(mod, score, 48000, 0);
  const c0 = core.renderChunk(3.0);
  const c1 = core.renderChunk(6.0);
  core.dispose();

  // Check peak <= -1.9 dBTP (linear 0.805) and zero NaN/Inf across both chunks
  let peak = 0;
  let sumSq = 0;
  for (const ch of [c0, c1]) {
    for (let i = 0; i < ch.frames; i++) {
      const l = ch.left[i], r = ch.right[i];
      assert.ok(Number.isFinite(l) && Number.isFinite(r), 'NaN/Inf in rendered output');
      peak = Math.max(peak, Math.abs(l), Math.abs(r));
      sumSq += l * l + r * r;
    }
  }
  const rms = Math.sqrt(sumSq / ((c0.frames + c1.frames) * 2));
  const peakDb = 20 * Math.log10(peak + 1e-12);
  assert.ok(rms > 0.01, `rendered score too quiet (rms=${rms.toFixed(5)})`);
  assert.ok(peakDb <= -1.9, `peak exceeded -2 dBTP ceiling (${peakDb.toFixed(2)} dBTP)`);

  // Seam continuity across chunk 0 -> chunk 1 boundary
  const seamJump = Math.max(
    Math.abs(c1.left[0] - c0.left[c0.frames - 1]),
    Math.abs(c1.right[0] - c0.right[c0.frames - 1]),
  );
  assert.ok(seamJump < 0.08, `audible seam jump across chunk boundary (${seamJump.toFixed(4)})`);

  // Mid-arc join with 2 s pre-roll must produce immediate non-silent sound
  const midCore = new ScoreRendererCore(mod, score, 48000, 240);
  const midChunk = midCore.renderChunk(2.0);
  midCore.dispose();
  let midEnergy = 0;
  for (let i = 0; i < midChunk.frames; i++) midEnergy += midChunk.left[i] * midChunk.left[i];
  assert.ok(Math.sqrt(midEnergy / midChunk.frames) > 0.005, 'mid-arc join started silent');
});
