import test from 'node:test';
import assert from 'node:assert/strict';
import { SIM_IDS, startSettings } from '../services/build/sims/catalog';
import { makeLive } from '../services/build/sims/live';
import { bridgeCheck, makeBridge } from '../services/build/sims/structures';

const num = (r: { value: string }) => parseFloat(r.value), find = (t: any, l: string) => t.read.find((r: any) => r.label.startsWith(l));
for (const id of SIM_IDS) test(`${id} runs and gives finite numbers`, () => {
  const s = startSettings(id), l = makeLive(id, s); let t = l.step(1 / 60, s); for (let i = 0; i < 90; i++) t = l.step(1 / 60, s);
  for (const a of [t.move, t.use, t.nets, t.amps]) if (a) assert.ok(a.every(Number.isFinite)); assert.ok(t.read.length >= 4 && t.read.every(r => !/NaN|Infinity/.test(r.value)));
});
test('a slow lorry on the live bridge sags as the static check says', () => {
  const s = startSettings('bridge', { speed: 10 }), l = makeLive('bridge', s); let peak = 0; for (let i = 0; i < 60 * 24; i++) peak = Math.max(peak, num(find(l.step(1 / 60, s), 'Sag')));
  const want = bridgeCheck(makeBridge({ span: 48, size: 260, height: 6, wall: 10 }), 40).sag; assert.ok(Math.abs(peak - want) / want < 0.05, `${peak} vs ${want}`);
});
test('the blinker blinks at the data-sheet rate', () => { const s = startSettings('circuit'), t = makeLive('circuit', s).step(0.01, s); const a = num(find(t, 'Blinks, m')), b = num(find(t, 'Blinks, by')); assert.ok(Math.abs(a - b) / b < 0.05, `${a} vs ${b}`); });
test('shaking at the tower’s own rhythm moves it most, and bracing changes that rhythm', () => {
  const far = (rhythm: number) => { const s = startSettings('tower', { rhythm, storeys: 8 }), l = makeLive('tower', s); let t = l.step(1 / 50, s); for (let i = 0; i < 1300; i++) t = l.step(1 / 50, s); return num(find(t, 'Furthest')); };
  assert.ok(far(0.9) > 2.5 * far(0.4) && far(0.9) > 2.5 * far(2.2)); const b = startSettings('tower', { storeys: 8, braced: 'yes' }); assert.ok(num(find(makeLive('tower', b).step(0.01, b), 'Its')) > 1.3);
});
test('settings outside the range are brought back into it', () => { assert.equal(startSettings('bridge', { load: 9999 }).load, 160); assert.equal(startSettings('fabric', { fabric: 'chainmail' }).fabric, 'silk'); });
