import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('PulsePlayer declares gl2 before showFor and station.start() (no TDZ crash)', () => {
  const src = fs.readFileSync('components/tv/PulsePlayer.tsx', 'utf8');
  const gl2Decl = src.indexOf('const gl2 =');
  const showForDecl = src.indexOf('const showFor =');
  const startCall = src.indexOf('void station.start()');
  assert.ok(gl2Decl > 0 && showForDecl > 0 && startCall > 0);
  assert.ok(gl2Decl < showForDecl, 'gl2 must be initialized before showFor reads it');
  assert.ok(gl2Decl < startCall, 'gl2 must be initialized before station.start() fires onTrack');
});

test('Opus OrchestraHallStage3D avoids startup DoF stall on iGPUs, static venue re-sync, and governor poisoning', () => {
  const src = fs.readFileSync('services/opus/orchestraHallStage.ts', 'utf8');
  assert.ok(src.includes('detectOpusGpuTier'), 'should tier DPR & DoF composer by GPU');
  assert.ok(src.includes("this.dofEnabled = this.gpuTier === 'high'"), 'DoF composer should default on only for discrete GPUs');
  assert.ok(src.includes('if (raw < frameIv * 3)'), 'governFrameBudget must ignore isolated loading/hydration stalls');
  assert.ok(!src.includes('this.venueBatcher.sync();'), 'static venue batcher should not re-sync every frame');
  assert.ok(src.includes('pumpOneSheetFolio'), 'sheet music folios should stagger 1 per frame');
});

test('Blue Lantern JazzPlayer warms 3D club in parallel and avoids 5s kitLoad startup stall', () => {
  const src = fs.readFileSync('components/tv/JazzPlayer.tsx', 'utf8');
  assert.ok(src.includes('earlyClubTune'), '3D club should start building opening room immediately in parallel with audio');
  assert.ok(!src.includes('setTimeout(r, 5000)'), 'must not block initial tune for 5 full seconds waiting for kitLoad');
});
