import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CUE_STROKE, CueStroke, StickStroke, powerToSpeed, speedToPower } from '../playkit/input/cueStroke';

/** Pull back `back` metres, then push at `hand` m/s, sampled every `ms`. */
const swing = (back: number, hand: number, ms = 8): number | null => { const s = new CueStroke(); let t = 0; s.begin(t); for (let i = 0; i < 20; i++) s.move(back / 20, (t += 15)); for (let i = 0; i < 2000; i++) { const v = s.move((-hand * ms) / 1000, (t += ms)); if (v !== null) return v; } return null; };
test('the push sets the power', () => { for (const hand of [0.3, 1, 2]) { const v = swing(0.25, hand)!; assert.ok(Math.abs(v - hand * CUE_STROKE.gain) < 0.03 * v + 0.02, `${hand}: ${v}`); } assert.equal(swing(0.3, 9), CUE_STROKE.top); });
test('it feels the same on a slow or a fast mouse', () => { const a = swing(0.2, 1.5, 1)!, b = swing(0.2, 1.5, 8)!, c = swing(0.2, 1.5, 16)!; assert.ok(Math.abs(a - b) < 0.1 * b && Math.abs(c - b) < 0.1 * b, `${a} ${b} ${c}`); });
test('a short pull stays soft and a twitch does nothing', () => { assert.ok(swing(0.04, 4)! < 2); const s = new CueStroke(); s.begin(0); s.move(0.005, 10); assert.equal(s.move(-0.01, 20), null); assert.ok(s.active); });
test('a pause at the back does not weaken the shot', () => { const s = new CueStroke(); s.begin(0); s.move(0.2, 100); let t = 2000, v: number | null = null; s.move(0, t); while (v === null) v = s.move(-0.012, (t += 8)); assert.ok(Math.abs(v - 1.5 * CUE_STROKE.gain) < 0.25, `${v}`); });
test('power and speed match both ways', () => { for (const p of [0, 0.1, 0.5, 0.9, 1]) assert.ok(Math.abs(speedToPower(powerToSpeed(p)) - p) < 1e-9); });
test('the stick shoots on a flick and forgives easing back', () => { const s = new StickStroke(); s.feed(0.8, 0); s.feed(0.8, 50); assert.ok(s.feed(-0.9, 100)! > 0.5); s.feed(0.8, 200); assert.equal(s.feed(0, 260), null); assert.equal(s.feed(0, 900), null); assert.equal(s.feed(-0.9, 920), null); });
