import test from 'node:test';
import assert from 'node:assert/strict';
import { Live, sceneOf, startTurn, stillRead, SnowFall } from '../services/plans/site/live';
import { study } from '../services/plans/site/checks';
import { exampleFacts } from '../services/plans/site/example';

const near = (a: number, b: number, t: number, w = '') => assert.ok(Math.abs(a - b) <= t, `${w}: got ${a}, expected ${b}`), f = exampleFacts();
test('what is sent to the picture can cross between threads', () => { const s = sceneOf(study(f)), c = structuredClone(s); assert.equal(c.findings.length, s.findings.length); for (const m of ['heat', 'load', 'sun'] as const) for (const r of stillRead(c, startTurn(f.climate, m), { altitude: 20, azimuth: 180, up: 7.9, down: 17.1, rooms: [] })) assert.ok(!/NaN|undefined|Infinity/.test(r.value), r.value); });
test('live rain: the balance holds, and it comes in at the back door as the findings say it can', () => { const L = new Live(f), k = startTurn(f.climate, 'rain'); let t; for (let i = 0; i < 240; i++) t = L.step(0.05, k, 1e9); const w = t!.water!; near(w.minutes, 12, 1e-6); near(w.tally.rain, w.tally.lying + w.tally.soaked + w.tally.off + w.tally.indoors, 1e-7 * w.tally.rain); assert.ok(w.tally.indoors > 0 && w.above! > 0); const pond = L.s.flow!.ponds.find(q => q.wall)!; assert.ok(pond.level > L.s.placed.floor); assert.ok(L.s.placed.floor + w.above! < pond.level + 0.05, 'never far above the spill level'); });
test('live snow: it ends at the load the findings give, and none is made or lost when it slides', () => {
  const s = study(f), a = new SnowFall(s); let t = a.step(0.05, 1.2, false); for (let i = 0; i < 600; i++) t = a.step(0.05, 1.2, false); near(t.picture.drifts[0].total, s.snow!.drifts[0].total, 1e-9); near(t.tally.slid, 0, 0);
  const b = new SnowFall(s); let last = 0; for (let i = 0; i < 900; i++) { t = b.step(0.05, 1.2, true); near(t.tally.fallen, t.tally.roof + t.tally.slid + t.tally.blown, 1e-9); assert.ok(t.tally.slid >= last); last = t.tally.slid; } assert.ok(last > 0); near(t.piles.reduce((q, l, i) => q + l * s.snow!.slides[i].eave.len, 0), last, 1e-6, 'what slid is what lies below'); assert.ok(t.tally.slid + t.tally.roof <= t.tally.fallen + 1e-9, 'no more snow than fell');
});
test('live wind: the lean stays about the size the findings give', () => { const L = new Live(f), k = startTurn(f.climate, 'wind'), full = Math.max(...L.s.structure!.sway!.lean); let top = 0; for (let i = 0; i < 600; i++) top = Math.max(top, L.step(0.05, k).wind!.top); assert.ok(top > full * 0.3 && top < full * 1.6, `${top} against ${full}`); });
