// renderBudget.test.ts — Stage render-budget governor (frame-rate tiers for the procedural looks).
// Run with: npx tsx --test tests/renderBudget.test.ts

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  reportFrame, currentRenderTier, heavyFrameDivisor, proceduralScale, isLowFillGpu,
  __resetRenderBudget, RENDER_TIERS, visualizerTier, VISUALIZER_TIERS, beginVsync, compositeStride,
} from '../services/ambo/renderBudget';

/** Feed `count` frames `dt` ms apart starting at `t0`; returns the end time. */
function feed(t0: number, dt: number, count: number): number {
  let t = t0;
  for (let i = 0; i < count; i++) { t += dt; reportFrame(t); }
  return t;
}

describe('renderBudget governor', () => {
  beforeEach(() => __resetRenderBudget(0));

  test('stays at full quality while frames hold vsync', () => {
    feed(1000, 16.7, 600);
    assert.equal(currentRenderTier(), RENDER_TIERS[0]);
    assert.equal(heavyFrameDivisor('program'), 1);
  });

  test('several renderers reporting the same rAF timestamp count as ONE frame (multiview)', () => {
    // Program bus + Preview + four multiview tiles all call reportFrame with the frame's timestamp.
    let t = 1000;
    for (let i = 0; i < 900; i++) { t += 16.7; for (let r = 0; r < 6; r++) reportFrame(t); }
    assert.equal(currentRenderTier(), RENDER_TIERS[0], 'a 60 Hz studio with many monitors stays at full quality');
    assert.equal(heavyFrameDivisor('program'), 1);
  });

  test('visualizers drop resolution before frame rate as the GPU falls behind', () => {
    assert.deepEqual(visualizerTier(), { scale: 1, every: 1 });
    let t = feed(1000, 16.7, 120);
    t = feed(t, 33, 60);
    assert.ok(visualizerTier().scale < 1, 'first drop is resolution');
    assert.equal(visualizerTier().every, 1, 'still every frame');
    assert.ok(VISUALIZER_TIERS.every(v => v.every === 1), 'visualizers never skip frames — that reads as stutter');
  });

  test('drops a tier after ~1 s of slow frames, and keeps dropping while it struggles', () => {
    let t = feed(1000, 16.7, 120);          // learn vsync
    t = feed(t, 33, 60);                    // ~2 s at 30 fps
    assert.ok(proceduralScale() < 1, 'looks drop resolution first');
    assert.equal(heavyFrameDivisor('program'), 1, 'never frame rate');
    t = feed(t, 50, 200);                   // 10 s at 20 fps
    assert.equal(currentRenderTier(), RENDER_TIERS[RENDER_TIERS.length - 1]);
    assert.ok(proceduralScale() < 1);
  });

  test('a periodic dropped frame (mean looks fine) still lowers resolution', () => {
    let t = feed(1000, 16.7, 120);
    // One missed vsync every 12 frames: ~55 fps, mean ~18 ms — under the mean threshold, but it
    // is a visible stutter, so the governor must act on it.
    for (let i = 0; i < 240; i++) { t += i % 12 === 11 ? 33.4 : 16.7; reportFrame(t); }
    assert.ok(RENDER_TIERS.indexOf(currentRenderTier()) > 0, 'stepped down');
    assert.equal(heavyFrameDivisor('program'), 1);
  });

  test('a rare dropped frame does not cost resolution', () => {
    let t = feed(1000, 16.7, 120);
    for (let i = 0; i < 1200; i++) { t += i % 200 === 199 ? 33.4 : 16.7; reportFrame(t); }
    assert.equal(currentRenderTier(), RENDER_TIERS[0]);
  });

  test('climbs back only after sustained headroom', () => {
    let t = feed(1000, 16.7, 120);
    t = feed(t, 33, 60);
    t = feed(t, 16.7, 60);                  // the lower tier takes hold
    const dropped = RENDER_TIERS.indexOf(currentRenderTier());
    assert.ok(dropped > 0);
    t = feed(t, 16.7, 120);                 // 2 s more of good frames: not enough
    assert.equal(RENDER_TIERS.indexOf(currentRenderTier()), dropped);
    feed(t, 16.7, 700);                     // ~12 s
    assert.ok(RENDER_TIERS.indexOf(currentRenderTier()) < dropped);
  });

  test('a tab switch / stall is not a verdict', () => {
    let t = feed(1000, 16.7, 120);
    t = feed(t, 2000, 5);
    assert.equal(currentRenderTier(), RENDER_TIERS[0]);
  });

  test('works on a 30 Hz display without treating 33 ms as slow', () => {
    feed(1000, 33.3, 600);
    assert.equal(currentRenderTier(), RENDER_TIERS[0]);
  });

  test('still catches a GPU that falls to 30 fps on a 60 Hz display', () => {
    let t = feed(1000, 16.7, 60);
    t = feed(t, 33.4, 90);
    assert.ok(RENDER_TIERS.indexOf(currentRenderTier()) > 0);
  });

  test('no tier and no role ever skips frames (text, transitions and previews stay fluid)', () => {
    for (let t = 0; t < RENDER_TIERS.length; t++) {
      __resetRenderBudget(t);
      assert.equal(heavyFrameDivisor('program'), 1);
      assert.equal(heavyFrameDivisor('monitor'), 1);
    }
  });

  test('slow start-up frames do not teach it a 60 Hz screen is 30 Hz', () => {
    // Warm-up overlaps shader compiles and first look loads: most frames late, a few on time.
    let t = 1000;
    for (let i = 0; i < 45; i++) { t += i % 4 === 0 ? 16.7 : 33.4; reportFrame(t); }
    t = feed(t, 16.7, 600);
    assert.equal(currentRenderTier(), RENDER_TIERS[0]);
    t = feed(t, 33.4, 90);
    assert.ok(RENDER_TIERS.indexOf(currentRenderTier()) > 0, 'still sees a real fall to 30 fps');
  });

  test('a 144 Hz studio display paces Stage at an even 72 fps and stays at full quality', () => {
    let t = 1000;
    let drawn = 0;
    for (let i = 0; i < 2000; i++) {
      t += 1000 / 144;
      // Six renderers (Program, Preview, tiles) ask about the same vsync: one answer.
      const answers = new Set<boolean>();
      for (let r = 0; r < 6; r++) answers.add(beginVsync(t));
      assert.equal(answers.size, 1);
      if (i > 100 && [...answers][0]) drawn++;
    }
    assert.equal(compositeStride(), 2);
    assert.ok(Math.abs(drawn - 950) <= 2, `every other vsync composites (${drawn})`);
    assert.equal(currentRenderTier(), RENDER_TIERS[0], 'not punished for missing 144 fps');
  });

  test('60 Hz composites every vsync', () => {
    let t = 1000, drawn = 0;
    for (let i = 0; i < 300; i++) { t += 16.67; if (beginVsync(t)) drawn++; }
    assert.equal(compositeStride(), 1);
    assert.equal(drawn, 300);
  });
});

describe('isLowFillGpu', () => {
  test('flags entry workstation and software renderers', () => {
    for (const n of [
      'ANGLE (NVIDIA, NVIDIA Quadro P620 Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (NVIDIA, NVIDIA Quadro P400 Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (NVIDIA, Quadro K620 Direct3D11 vs_5_0 ps_5_0)',
      'ANGLE (NVIDIA, NVIDIA T600 Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (NVIDIA, NVIDIA Quadro T1000 Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (NVIDIA, NVIDIA NVS 510 Direct3D11 vs_5_0 ps_5_0)',
      'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))',
      'ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    ]) assert.equal(isLowFillGpu(n), true, n);
  });
  test('leaves capable cards alone', () => {
    for (const n of [
      'ANGLE (NVIDIA, NVIDIA RTX A4000 Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (NVIDIA, NVIDIA Quadro RTX 5000 Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (NVIDIA, NVIDIA Quadro P4000 Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    ]) assert.equal(isLowFillGpu(n), false, n);
  });
});
