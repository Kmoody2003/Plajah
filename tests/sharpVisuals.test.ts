import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
// The card is read once, when the module loads.
(globalThis as any).window = { __PLAJAH_HW_PROFILE__: { gpuName: 'NVIDIA RTX A4000' } };
const { allowSharpVisuals, beginVsync, currentRenderTier, sharpestVizStep, vizStepForGpu, __resetRenderBudget } = await import('../services/ambo/renderBudget');
const { SharedVisualSource, sharedVisualStats } = await import('../services/ambo/sharedVisualSource');

const sizes: number[][] = [];
const make = (_c: any, w: number, h: number): any => { sizes.push([w, h]); let W = w, H = h;
  return { kind: 'GENERATOR', frame: () => ({}), ready: () => true, size: () => ({ w: W, h: H }), resize: (a: number, b: number) => { W = a; H = b; sizes.push([a, b]); }, dispose() {} }; };
const look = (mode: string, w: number, h: number) => new SharedVisualSource({ kind: 'GENERATOR', mode }, w, h, make);
const last = () => sizes[sizes.length - 1];
let t = 0;
const run = (n: number, dt: number) => { for (let i = 0; i < n; i++) { t += dt; beginVsync(t); } };
beforeEach(() => { __resetRenderBudget(); sizes.length = 0; t = 1000; });

test('which cards may go above 1280', () => {
  for (const n of ['NVIDIA RTX A4000', 'ANGLE (NVIDIA, NVIDIA Quadro RTX 5000 Direct3D11)', 'NVIDIA RTX 4000 Ada Generation', 'NVIDIA GeForce RTX 4070']) assert.equal(vizStepForGpu(n), 2, n);
  for (const n of ['NVIDIA RTX A2000', 'NVIDIA Quadro P4000', 'NVIDIA GeForce RTX 3060']) assert.equal(vizStepForGpu(n), 1, n);
  for (const n of ['', 'NVIDIA Quadro P620', 'Intel(R) Arc(TM) Graphics', 'NVIDIA T1000', 'NVIDIA RTX A1000 Laptop GPU']) assert.equal(vizStepForGpu(n), 0, n);
});
test('the operator window stays at 1280', () => {
  const s = look('A', 3840, 2160); assert.deepEqual(last(), [1280, 720]); s.dispose();
});
test('an output window follows its screen, up to 2560, and keeps the shape', () => {
  allowSharpVisuals(true); assert.equal(sharpestVizStep(), 2);
  for (const [w, h, ow, oh] of [[3840, 2160, 2560, 1440], [1920, 1080, 1920, 1080], [5760, 1080, 2560, 480], [1080, 1920, 1080, 1920]]) {
    const s = look(`B${w}x${h}`, w, h); assert.deepEqual(last(), [ow, oh]); s.dispose();
  }
});
test('a resized output resizes the running look, without a new one', () => {
  allowSharpVisuals(true); const s = look('C', 1920, 1080); s.resize(3840, 2160);
  assert.deepEqual(last(), [2560, 1440]); assert.equal(sharedVisualStats()[0].instances, 1); s.dispose();
});
test('missed frames bring the look down first, the show only after, and it does not climb back', () => {
  allowSharpVisuals(true); const s = look('D', 3840, 2160);
  run(60, 16.67); assert.deepEqual(last(), [2560, 1440]);
  run(30, 33); assert.deepEqual(last(), [1920, 1080]); assert.equal(currentRenderTier().scale, 1);
  run(30, 33); assert.deepEqual(last(), [1280, 720]); assert.equal(currentRenderTier().scale, 1);
  run(60, 33); assert.ok(currentRenderTier().scale < 1);
  run(6000, 16.67); assert.ok(last()[0] <= 1280);
  s.dispose(); const again = look('D', 3840, 2160); assert.ok(last()[0] <= 1280, 'remembered for this look'); again.dispose();
  const other = look('E', 3840, 2160); assert.equal(sharedVisualStats()[0].w, 2560); other.dispose();
});
test('a 1920 screen goes straight to 1280 when it struggles', () => {
  allowSharpVisuals(true); const s = look('F', 1920, 1080); run(60, 16.67); run(30, 33);
  assert.deepEqual(last(), [1280, 720]); s.dispose();
});
