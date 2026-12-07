import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createSession } from '../services/ora/stillness/emotionalEngine';
import { composeEndlessScore, type Daypart } from '../services/ora/stillness/scoreComposer';
import { CHANNEL_RIGS } from '../services/ora/stillness/channelInstruments';
import { SanctuaryBowlEngine } from '../services/ora/stillness/sanctuaryBowls';
import { ScoreRendererCore } from '../services/ora/stillness/scoreRendererCore';
import { VOCAL_STEMS, VOCAL_STEM_BY_ID, STEM_PCS, STEM_LENS, STEM_KINDS, pickStem, stemSungSec } from '../services/ora/stillness/vocalStems';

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

test('elevated states: a Velvet Groove lift and a Transcendence Session that climbs and comes back down', () => {
  for (const dp of ['day', 'dusk'] as Daypart[]) {
    const sess = createSession({ seed: 4242, durationSec: 3600, arrival: 3 });
    const score = composeEndlessScore({ seed: 4242, durationSec: 3600, stateAt: (t) => sess.at(t), daypart: dp });
    const velvet = score.movements.filter((m) => m.stage === 'velvet');
    const tr = score.movements.filter((m) => m.archetype === 'transcendence');
    assert.equal(velvet.length, 2, `${dp}: one two-step Velvet Groove`);
    assert.ok(velvet[1].bpm > velvet[0].bpm, 'the groove eases up a step');
    assert.deepEqual([...new Set(tr.map((m) => m.stage))], ['kindle', 'groove', 'transcend', 'descend']);
    // Tempo climbs step by step to the peak, then steps back down; the key holds through.
    const bpms = tr.map((m) => m.bpm);
    const peak = bpms.indexOf(Math.max(...bpms));
    for (let i = 1; i <= peak; i++) assert.ok(bpms[i] > bpms[i - 1], `${dp}: climb ${bpms}`);
    for (let i = peak + 1; i < bpms.length; i++) assert.ok(bpms[i] < bpms[i - 1], `${dp}: descent ${bpms}`);
    assert.equal(new Set(tr.map((m) => m.tonicPc)).size, 1);
    // The peak lands at the Turn, and nothing is EDM-fast.
    assert.equal(sess.at(tr.find((m) => m.stage === 'transcend')!.at + 5).phase, 'turn');
    assert.ok(Math.max(...bpms) <= 100);
    // The heartbeat beats more often as it climbs (once a bar kindling → every beat at the peak).
    const hitsPerSec = (stage: string) => { const ms = tr.filter((m) => m.stage === stage); const n = score.events.filter((e) => e.rig === 'somaHeartbeat' && ms.some((m) => e.at >= m.at && e.at < m.end)).length; return n / ms.reduce((a, m) => a + m.end - m.at, 0); };
    assert.ok(hitsPerSec('kindle') < hitsPerSec('groove') && hitsPerSec('groove') < hitsPerSec('transcend'));
    // The sax and the fretless are in, and the composer council heard every elevated movement.
    assert.ok(score.events.some((e) => e.rig === 'velvetSax') && score.events.some((e) => e.rig === 'fretlessBass'));
    assert.ok(score.talk.filter((l) => l.kind === 'council' && /Groove|Kindling|Transcendence|Descent|Heard|Fixed/.test(l.text)).length >= velvet.length + tr.length - 2);
  }
  // Deep night and sleep stay beatless: no elevated states at all.
  for (const [dp, intention] of [['deepNight', undefined], ['day', 'sleep']] as const) {
    const sess = createSession({ seed: 99, durationSec: 3600, arrival: 3 });
    const score = composeEndlessScore({ seed: 99, durationSec: 3600, stateAt: (t) => sess.at(t), daypart: dp, intention: intention as any });
    assert.ok(!score.movements.some((m) => m.stage), `${dp}/${intention}: no elevated movements`);
  }
});

test('monk tones are sung low, on the exhale', () => {
  const sess = createSession({ seed: 4242, durationSec: 3600, arrival: 3 });
  const score = composeEndlessScore({ seed: 4242, durationSec: 3600, stateAt: (t) => sess.at(t), daypart: 'dusk' });
  // monk tones are now sung by the vocal stems (CANTUS kept as each one's fallback); runs are melody
  const chant = score.events.filter((e) => e.rig === 'monkChant' || e.rig === 'overtoneChant' || (e.rig === 'vocalStem' && e.fallback));
  assert.ok(chant.length > 10);
  for (const e of chant) {
    assert.ok(e.note <= (e.rig === 'vocalStem' ? 53 : 45), 'monk tones only sit low');
    if (e.velocity > 0.4) { const ph = sess.at(e.at + 0.01).breathPhase; assert.ok(ph >= 0.39 && ph < 0.5, `chant should start on the exhale (phase ${ph.toFixed(2)})`); }
  }
});

test('vocal stem catalogue: every kind × sung pitch class × length, names and ranges', () => {
  assert.equal(VOCAL_STEMS.length, STEM_KINDS.length * STEM_PCS.length * STEM_LENS.length);
  for (const st of VOCAL_STEMS) {
    assert.match(st.id, /^(om|hum|ah|runmaj|runmin)-(c|d|e|fs|gs|as)-(6|12)$/);
    assert.ok(stemSungSec(st) <= st.len - 0.2 + 0.01, `${st.id} fits its length`);
    const top = st.rootMidi + Math.max(...st.notes.map((n) => n.semi));
    assert.ok(top <= CHANNEL_RIGS.vocalStem.ceiling, `${st.id} under the rig ceiling`);
    if (st.voice === 'monk') assert.ok(st.rootMidi >= 42 && st.rootMidi <= 52, 'monk tones F#2–E3');
  }
  // every pitch class is reachable within ±1 semitone, landing on the right pitch class
  for (let pc = 0; pc < 12; pc++) for (const r of [() => 0.1, () => 0.9]) {
    const p = pickStem('om', pc, 1, r);
    assert.ok(Math.abs(p.semis) <= 1 && ((p.midi % 12) + 12) % 12 === pc && VOCAL_STEM_BY_ID.has(p.id));
  }
});

test('vocal stems: only on exhales, inside the rig, deterministic per seed, CANTUS fallback', () => {
  let stems = 0, runs = 0;
  for (const [seed, dp] of [[4242, 'dusk'], [1717, 'deepNight'], [9001, 'day'], [31337, 'dawn']] as const) {
    const sess = createSession({ seed, durationSec: 3600, arrival: 3 });
    const compose = () => composeEndlessScore({ seed, durationSec: 3600, stateAt: (t) => sess.at(t), daypart: dp });
    const a = compose(), b = compose();
    const pick = (s: typeof a) => s.events.filter((e) => e.rig === 'vocalStem').map((e) => [e.at.toFixed(3), e.stem, e.stemSemis, e.note]);
    assert.deepEqual(pick(a), pick(b), `${seed}: stems deterministic`);
    // turning stems off leaves the rest of the score untouched
    const off = composeEndlessScore({ seed, durationSec: 3600, stateAt: (t) => sess.at(t), daypart: dp, vocalStems: false });
    const rest = (s: typeof a) => s.events.filter((e) => e.rig !== 'vocalStem' && e.rig !== 'monkChant').length;
    assert.equal(rest(a), rest(off));
    for (const e of a.events.filter((x) => x.rig === 'vocalStem')) {
      stems++;
      const def = VOCAL_STEM_BY_ID.get(e.stem!);
      assert.ok(def, `known stem ${e.stem}`);
      assert.ok(e.note <= CHANNEL_RIGS.vocalStem.ceiling && e.note >= CHANNEL_RIGS.vocalStem.floor);
      assert.ok(Math.abs(e.stemSemis ?? 0) <= 2);
      assert.equal(e.note, def!.rootMidi + (e.stemSemis ?? 0), 'event pitch is the stem as heard');
      if (def!.kind.startsWith('run')) { runs++; assert.equal(sess.at(e.at).phase, 'turn', 'runs only in the Turn'); assert.equal(e.fallback, undefined); }
      else assert.equal(e.fallback, 'monkChant');
      if (e.velocity > 0.39) { const ph = sess.at(e.at + 0.01).breathPhase; assert.ok(ph >= 0.39 && ph < 0.5, `stem ${e.stem} starts on the exhale (phase ${ph.toFixed(2)})`); }
    }
    // never two sung stems at once
    const vs = a.events.filter((x) => x.rig === 'vocalStem').sort((x, y) => x.at - y.at);
    for (let i = 1; i < vs.length; i++) assert.ok(vs[i].at >= vs[i - 1].at + Math.min(vs[i - 1].holdSec, 5), 'one stem at a time');
  }
  assert.ok(stems > 20, `stems placed (${stems})`);
  assert.ok(runs <= 8, `runs stay sparing (${runs})`);
});

test('vocal stem playback: plays a loaded stem, falls back to CANTUS when missing', { skip: !fs.existsSync(WASM_PATH) }, async () => {
  const mod = await WebAssembly.compile(fs.readFileSync(WASM_PATH));
  const sess = createSession({ seed: 4242, durationSec: 3600, arrival: 3 });
  const score = composeEndlessScore({ seed: 4242, durationSec: 3600, stateAt: (t) => sess.at(t), daypart: 'dusk' });
  const ev = score.events.find((e) => e.rig === 'vocalStem' && e.fallback)!;
  assert.ok(ev, 'a monk stem event');
  const slice = { ...score, events: score.events.filter((e) => e === ev) };
  const render = (withStem: boolean) => {
    const core = new ScoreRendererCore(mod, slice, 24000, ev.at - 0.5);
    if (withStem) {
      // a synthetic "voice": a 6 s sine at the stem's root (stands in for the decoded MP3)
      const def = VOCAL_STEM_BY_ID.get(ev.stem!)!;
      const f = 440 * 2 ** ((def.rootMidi - 69) / 12);
      core.setStems([{ id: ev.stem!, sampleRate: 24000, data: Float32Array.from({ length: 24000 * 7 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * f * i) / 24000)) }]);
    }
    const c = core.renderChunk(4);
    core.dispose();
    let e = 0; for (let i = 0; i < c.frames; i++) e += c.left[i] ** 2;
    return { rms: Math.sqrt(e / c.frames), rigs: c.activeRigs };
  };
  const a = render(true), b = render(false);
  assert.ok(a.rigs.includes('vocalStem') && a.rms > 1e-4, 'stem sounds');
  assert.ok(!b.rigs.includes('vocalStem') && b.rigs.includes('monkChant') && b.rms > 1e-5, 'falls back to CANTUS');
});
