import test from 'node:test';
import assert from 'node:assert/strict';
import { HeldThrough, racePad } from '../../../../playkit/xr/racePad';

const hand = (handedness: string, on: Record<number, number> = {}, x = 0, y = 0) => ({ handedness, gamepad: { axes: [0, 0, x, y], buttons: Array.from({ length: 8 }, (_, i) => ({ pressed: (on[i] ?? 0) > 0.5, touched: false, value: on[i] ?? 0 })) } as unknown as Gamepad });
const down = (p: Gamepad | null) => p!.buttons.flatMap((b, i) => (b.pressed ? [i] : []));

test('triggers drive and brake with their full travel, sticks steer and look', () => {
  const p = racePad([hand('left', { 0: 0.3 }, -0.7, 0.1), hand('right', { 0: 0.8 }, 0.5, -0.4)], true)!;
  assert.equal(p.buttons[7].value, 0.8); assert.equal(p.buttons[6].value, 0.3);
  assert.deepEqual([...p.axes], [-0.7, 0.1, 0.5, -0.4]);
});

test('every grip, button and stick press has one racing job of its own', () => {
  const job = (h: string, i: number) => down(racePad([hand('left', h === 'left' ? { [i]: 1 } : {}), hand('right', h === 'right' ? { [i]: 1 } : {})], true));
  const all = [job('right', 1), job('left', 1), job('right', 4), job('right', 5), job('left', 4), job('left', 5), job('left', 7), job('left', 3), job('right', 3)];
  assert.deepEqual(all, [[0], [1], [14], [3], [8], [2], [9], [5], [11]]);     // handbrake, look back, action, camera, reset, replay, pause, radio, centre
});

test('in a menu A is yes, B is back and the grips step', () => {
  assert.deepEqual(down(racePad([hand('left', { 1: 1 }), hand('right', { 4: 1 })], false)), [0, 4]);
  assert.deepEqual(down(racePad([hand('left'), hand('right', { 5: 1, 1: 1 })], false)), [1, 5]);
});

test('the left menu button opens the pause menu and closes it; a browser that keeps it leaves the left stick press', () => {
  const at = (racing: boolean) => down(racePad([hand('left', { 7: 1 }), hand('right')], racing));
  assert.deepEqual(at(true), [9]); assert.deepEqual(at(false), [9]);
  const old = hand('left', { 3: 1 }); old.gamepad.buttons.length = 7;
  assert.deepEqual(down(racePad([old, hand('right')], true)), [9]);
});

test('a Quest 3S reports 13 buttons left and 12 right: finger sensors never pause, the last one on the left does', () => {
  const wide = (h: string, n: number, on: Record<number, number>) => { const s = hand(h, on); s.gamepad.buttons = Array.from({ length: n }, (_, i) => ({ pressed: (on[i] ?? 0) > 0.5, touched: false, value: on[i] ?? 0 })); return s; };
  const at = (on: Record<number, number>, right = true) => down(racePad([wide('left', 13, on), ...(right ? [wide('right', 12, { 7: 1, 8: 1, 9: 1, 10: 1 })] : [])], true));
  assert.deepEqual(at({ 7: 1, 8: 1, 9: 1, 10: 1, 11: 1 }), []); assert.deepEqual(at({ 12: 1 }), [9]); assert.deepEqual(at({ 12: 1 }, false), [9]); assert.deepEqual(at({ 7: 1 }, false), []);
});

test('on foot A uses, B changes the view, X gets in, Y jumps', () => {
  const job = (h: string, i: number) => down(racePad([hand('left', h === 'left' ? { [i]: 1 } : {}), hand('right', h === 'right' ? { [i]: 1 } : {})], false, 0, undefined, undefined, true));
  assert.deepEqual([job('right', 4), job('right', 5), job('left', 4), job('left', 5)], [[2], [3], [14], [0]]);
});

test('Y opens the replay once: held through the change of layout it is not also "back"', () => {
  const over = new HeldThrough(), at = (b: number, racing: boolean) => down(racePad([hand('left', { 5: b }), hand('right')], racing, 0, undefined, over));
  assert.deepEqual(at(1, true), [2]); assert.deepEqual(at(1, false), []);     // the replay is open, Y still down
  assert.deepEqual(at(0, false), []); assert.deepEqual(at(1, false), [3]);    // a new press is a press of its own
});

test('no controllers in hand is no pad; one alone still works', () => {
  assert.equal(racePad([{ handedness: 'left', gamepad: null }], true), null);
  assert.equal(racePad([hand('right', { 0: 1 })], true)!.buttons[7].value, 1);
});
