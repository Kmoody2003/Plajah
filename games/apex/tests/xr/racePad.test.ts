import test from 'node:test';
import assert from 'node:assert/strict';
import { HeldThrough, racePad } from '../../../../playkit/xr/racePad';

const hand = (handedness: string, on: Record<number, number> = {}, x = 0, y = 0) => ({ handedness, gamepad: { axes: [0, 0, x, y], buttons: Array.from({ length: 7 }, (_, i) => ({ pressed: (on[i] ?? 0) > 0.5, touched: false, value: on[i] ?? 0 })) } as unknown as Gamepad });
const down = (p: Gamepad | null) => p!.buttons.flatMap((b, i) => (b.pressed ? [i] : []));

test('triggers drive and brake with their full travel, sticks steer and look', () => {
  const p = racePad([hand('left', { 0: 0.3 }, -0.7, 0.1), hand('right', { 0: 0.8 }, 0.5, -0.4)], true)!;
  assert.equal(p.buttons[7].value, 0.8); assert.equal(p.buttons[6].value, 0.3);
  assert.deepEqual([...p.axes], [-0.7, 0.1, 0.5, -0.4]);
});

test('every grip, button and stick press has one racing job of its own', () => {
  const job = (h: string, i: number) => down(racePad([hand('left', h === 'left' ? { [i]: 1 } : {}), hand('right', h === 'right' ? { [i]: 1 } : {})], true));
  const all = [job('right', 1), job('left', 1), job('right', 4), job('right', 5), job('left', 4), job('left', 5), job('left', 3), job('right', 3)];
  assert.deepEqual(all, [[0], [1], [3], [2], [8], [9], [5], [11]]);     // handbrake, look back, camera, replay, reset, pause, radio, centre
});

test('in a menu A is yes, B is back and the grips step', () => {
  assert.deepEqual(down(racePad([hand('left', { 1: 1 }), hand('right', { 4: 1 })], false)), [0, 4]);
  assert.deepEqual(down(racePad([hand('left'), hand('right', { 5: 1, 1: 1 })], false)), [1, 5]);
});

test('Y opens the pause menu and closes it, once a press', () => {
  const over = new HeldThrough(), at = (y: number, racing: boolean) => down(racePad([hand('left', { 5: y }), hand('right')], racing, 0, undefined, over, !racing));
  assert.deepEqual(at(1, true), [9]); assert.deepEqual(at(1, false), []); assert.deepEqual(at(0, false), []); assert.deepEqual(at(1, false), [9]);
});

test('B opens the replay once: held through the change of layout it is not also "back"', () => {
  const over = new HeldThrough(), at = (b: number, racing: boolean) => down(racePad([hand('left'), hand('right', { 5: b })], racing, 0, undefined, over));
  assert.deepEqual(at(1, true), [2]); assert.deepEqual(at(1, false), []);     // the replay is open, B still down
  assert.deepEqual(at(0, false), []); assert.deepEqual(at(1, false), [1]);    // a new press is "back"
});

test('no controllers in hand is no pad; one alone still works', () => {
  assert.equal(racePad([{ handedness: 'left', gamepad: null }], true), null);
  assert.equal(racePad([hand('right', { 0: 1 })], true)!.buttons[7].value, 1);
});
