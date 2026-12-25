import test from 'node:test';
import assert from 'node:assert/strict';
import { ReplayPacer } from '../src/replayPacer';
import { RaceEvents } from '../src/raceEvents';
import { LensRain } from '../src/lensRain';
import { widestLens } from '../src/speedFeel';
import { cascadeWidth, nearCascadeReach, steadyExtent } from '../../../playkit/render/csmShadows';

/** a screen refreshing every `hz`, a game whose frames take `cost` ms: the gaps between the frames it shows */
function play(hz: number, cost: (i: number) => number, seconds: number): { gaps: number[]; pacer: ReplayPacer } {
  const p = new ReplayPacer(), step = 1000 / hz, gaps: number[] = [];
  let tick = 1, last = 0, i = 0;
  while (tick * step < seconds * 1000) {
    const now = tick * step;
    if (p.frame(now)) {
      if (last) gaps.push(now - last);
      last = now;
      const ms = cost(i++); p.busy(ms);
      tick += Math.max(1, Math.ceil(ms / step - 1e-6));
    } else tick++;
  }
  return { gaps, pacer: p };
}
const tail = (g: number[]) => g.slice(Math.floor(g.length / 2));

test('a replay runs at the full rate of the screen when the machine holds it', () => {
  const { gaps } = play(60, () => 9, 10);
  assert.ok(tail(gaps).every((g) => Math.abs(g - 1000 / 60) < 0.5));
});

test('a replay that cannot hold the full rate is shown at an even slower one', () => {
  const { gaps } = play(60, (i) => (i % 2 ? 22 : 12), 20);             // alternates one and two refreshes when unpaced
  const t = tail(gaps);
  assert.ok(Math.max(...t) - Math.min(...t) < 1, `uneven: ${Math.min(...t)}..${Math.max(...t)}`);
  assert.ok(Math.max(...t) < 34);
});

test('a replay goes back to the full rate when there is room again', () => {
  const { gaps } = play(60, (i) => (i < 300 ? 20 : 5), 60);
  assert.ok(tail(gaps).slice(-60).every((g) => g < 18));
});

test('damage: a swapped shell gets every dent up to the playhead, and rewinding leaves the car whole', () => {
  const ev = new RaceEvents(), car = { dents: 0 }, hit = () => { car.dents++; }, mend = () => { car.dents = 0; };
  for (const t of [1, 2, 5]) { hit(); ev.add(t, car, mend, hit); }
  ev.seek(3); assert.equal(car.dents, 2);
  ev.rewind(); assert.equal(car.dents, 0); assert.ok(ev.stale);
  ev.seek(3); assert.equal(car.dents, 2);
  ev.seek(Infinity); assert.equal(car.dents, 3); assert.ok(!ev.stale);
  ev.rewind(); ev.clear(); assert.equal(car.dents, 0); assert.ok(!ev.stale);
});

test('shadow boxes hold their size through a small zoom and follow a large one', () => {
  const held = steadyExtent(100, 0);
  assert.ok(held >= 100);
  assert.equal(steadyExtent(101, held), held);
  assert.equal(steadyExtent(99, held), held);
  assert.ok(steadyExtent(200, held) >= 200);
  assert.ok(steadyExtent(40, held) < held);
});

test('the sharp shadow cascade reaches the car a long lens is looking at', () => {
  const near = nearCascadeReach(20, 60, 60), far = nearCascadeReach(200, 60, 60);
  assert.ok(near >= 20 && far > 200, `${near} ${far}`);
});

test('rain on the lens runs, clears at speed, and dries when the rain stops', () => {
  const ctx: unknown = new Proxy({}, { get: (_t, k) => k === 'createImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) })
    : k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
  const g = globalThis as { document?: unknown }, before = g.document;
  g.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try {
    let s = 7;
    const lens = new LensRain(() => (s = (s * 16807) % 2147483647) / 2147483647, 'mid');
    const drops = () => (lens as unknown as { drops: { vx: number; vy: number; age: number }[] }).drops;
    const o = { dt: 1 / 60, rain: 0.8, speed: 28, crossWind: 2, headWind: 0, gust: 0, exposed: true, mode: 'lens' as const, aspect: 16 / 9 };
    for (let i = 0; i < 60 * 20; i++) lens.update(o);
    const d = drops(), ages = d.map((x) => x.age).sort((a, b) => a - b);
    assert.ok(d.length > 10);
    assert.ok(d.filter((x) => Math.hypot(x.vx, x.vy) > 0.02).length > d.length * 0.2, 'drops are running');
    assert.ok(ages[ages.length >> 1] < 4, 'half the drops are gone within 4 s');
    o.rain = 0;
    for (let i = 0; i < 60 * 8; i++) lens.update(o);
    assert.ok(drops().length <= 3, `${drops().length} left 8 s after the rain`);
  } finally { g.document = before; }
});

test('shadow boxes sized for the widest lens keep one size while the view widens with speed', () => {
  const widest = widestLens(0), box = cascadeWidth(1, 47, widest, 16 / 9) * 1.02;
  let held = steadyExtent(box, 0); const first = held;
  for (let fov = 54; fov <= widest; fov++) { held = steadyExtent(Math.max(box, cascadeWidth(1, 47, fov, 16 / 9)), held); assert.equal(held, first); }
});
