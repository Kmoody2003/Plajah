import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPalette } from '../services/fast/deviceSignature';
import { channelFieldFor, scenescapes, SCENE_IDS } from '../components/plajahPixels/engine/presets/scenescapes';
import { STILLNESS_SHADERS } from '../components/plajahPixels/engine/presets/stillnessShaders';
import { composeProducer, voiceLead } from '../services/ora/stillness/autonomousProducer';
import type { SessionState } from '../services/ora/stillness/emotionalEngine';

const sig = (seed: number) => ({ seed, ...buildPalette(seed), lightX: 0.2, horizon: 0.5, aspect: 16 / 9, variant: 0.4, detail: 1 as const });

test('palettes are deterministic, distinct per device, and low-light', () => {
  assert.deepEqual(buildPalette(42), buildPalette(42));
  const seen = new Set<string>();
  for (let s = 1; s < 200; s++) {
    const p = buildPalette(s * 2654435761);
    seen.add(p.palette.map((c) => c.map((x) => x.toFixed(3)).join()).join('|'));
    // Deep stays deep and glow stays the brightest step.
    const lum = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    assert.ok(lum(p.palette[0]) < 0.08, 'deep step too bright');
    assert.ok(lum(p.palette[4]) > lum(p.palette[2]), 'glow must outshine mid');
    for (const c of p.palette) for (const x of c) assert.ok(x >= 0 && x <= 1);
  }
  assert.ok(seen.size > 190, `only ${seen.size} distinct palettes from 199 devices`);
});

test('every scene obeys the shared safety gates', () => {
  for (const s of scenescapes(sig(7))) {
    assert.match(s.src, /safe\(col, calm, depth\)/, `${s.id} skips safe()`);
    assert.match(s.src, /pace\(depth\)/, `${s.id} ignores the motion budget`);
    // The no-zoom rule: uv is never scaled by the breath.
    assert.doesNotMatch(s.src, /uv\s*[*/]=\s*[^;]*breath/, `${s.id} zooms with the breath`);
  }
});

test('forests follow the viewer\'s local clock', () => {
  const ids = new Set<string>();
  for (let seed = 0; seed < 400; seed++) {
    ids.add(channelFieldFor('depth', seed * 7919, sig(3), STILLNESS_SHADERS, 'rest', 13).id);
    const night = channelFieldFor('depth', seed * 7919, sig(3), STILLNESS_SHADERS, 'sleep', 23).id;
    assert.notEqual(night, 'scene-wood-day');
    assert.notEqual(channelFieldFor('settling', seed, sig(3), STILLNESS_SHADERS, null, 12).id, 'scene-wood-night');
  }
  assert.ok(ids.has('scene-wood-day'));
  assert.ok(SCENE_IDS.includes('scene-wood-night'));
});

test('the shared place is the same on every device; only the dressing differs', () => {
  const a = channelFieldFor('settling', 12345, sig(1), STILLNESS_SHADERS, null, 12);
  const b = channelFieldFor('settling', 12345, sig(99999), STILLNESS_SHADERS, null, 12);
  assert.equal(a.id, b.id);
  if (a.id.startsWith('scene-')) assert.notEqual(a.src, b.src);
});

const stateAt = (t: number): SessionState => ({
  t, phase: t < 60 ? 'arrival' : t < 200 ? 'settling' : 'depth', phaseProgress: 0.5, depth: t < 200 ? 0.3 : 0.8,
  breathPhase: 0, breathRate: 10, arousal: 0.9, openness: 0.5, bloom: 0, bloomPan: 0, turned: false, pacing: true,
});

test('the producer breathes: slow pulse, slow harmony, small voice motion, never driving', () => {
  const score = composeProducer(11, 600, stateAt);
  assert.notEqual(score.progressionId, 'forward-light');
  const kicks = score.events.filter((e) => e.part === 'kick');
  for (let i = 1; i < kicks.length; i++) assert.ok(kicks[i].at - kicks[i - 1].at >= 6, 'pulse faster than one per breath');
  assert.ok(!kicks.some((e) => e.at >= 200), 'no pulse in Depth');
  const chords = score.events.filter((e) => e.part === 'chord');
  for (let i = 1; i < chords.length; i++) {
    assert.ok(chords[i].at - chords[i - 1].at >= 12, 'chord changed in under two breaths');
    const prev = chords[i - 1].notes, cur = chords[i].notes;
    const motion = cur.reduce((m, n) => m + Math.min(...prev.map((p) => Math.abs(p - n))), 0) / cur.length;
    assert.ok(motion <= 3, `average voice motion ${motion} semitones`);
  }
});

test('voice leading keeps common tones in place', () => {
  assert.deepEqual(voiceLead([48, 52, 55], [53, 57, 60]).includes(48 + 12) || voiceLead([48, 52, 55], [53, 57, 60]).includes(48), true);
  const v = voiceLead([60, 64, 67], [55, 59, 62, 67]);
  assert.ok(v.includes(67), 'shared G should not move');
});
