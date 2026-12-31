import assert from 'node:assert/strict';
import test from 'node:test';
import { planStreetObjects, buildStreetObjects, type StreetObject } from '../src/streetObjects';

const runAll = <T>(g: Generator<void, T>): T => { let s = g.next(); while (!s.done) s = g.next(); return s.value; };
const line = (x0: number, z0: number, x1: number, z1: number): number[][] => [[x0, z0], [x1, z1]];
const runs = [{ c: 'arterial', p: line(0, 0, 900, 0) }, { c: 'street', p: line(300, -400, 300, 400) }, { c: 'freeway', p: line(0, 900, 900, 900) }];
const half: Record<string, number> = { arterial: 7, street: 4.25 };
const nearOther = (ri: number, x: number, z: number, d: number): boolean => (ri === 0 ? Math.abs(x - 300) < d : ri === 1 ? Math.abs(z) < d : false);
const plan = (over: Partial<Parameters<typeof planStreetObjects>[1]> = {}): StreetObject[] => runAll(planStreetObjects(runs, { half, nearOther, front: () => true, free: () => true, ...over }));

test('street objects keep off the carriageways, the crossing and each other', () => {
  const all = plan(); assert.ok(all.length > 60, String(all.length));
  for (const t of all) {
    assert.ok(Math.abs(t.z) > 7.3 || Math.abs(t.x - 300) > 4.5, 'not in the crossing');
    if (Math.abs(t.z) < 11) assert.ok(Math.abs(t.z) >= 7.5, `${t.kind} in the avenue at ${t.z}`);
    assert.ok(t.z < 800, 'nothing on a freeway');
  }
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) assert.ok(Math.hypot(all[i].x - all[j].x, all[i].z - all[j].z) > 0.9);
});

test('no shop front, no furniture; a blocked spot stays empty; the plan is the same every time', () => {
  assert.equal(plan({ front: () => false }).length, 0);
  assert.equal(plan({ free: (x) => x > 450 }).filter((t) => t.x <= 450).length, 0);
  assert.deepEqual(plan(), plan());
});

test('shelters stand on avenues only, a good way apart, open to the road', () => {
  const s = plan().filter((t) => t.kind === 'shelter' && t.z > 0); assert.ok(s.length >= 1);
  for (const t of plan().filter((q) => q.kind === 'shelter')) { assert.ok(Math.abs(Math.abs(t.z) - 9.5) < 0.01); assert.ok(Math.cos(t.rot) * Math.sign(t.z) < 0); }
  for (let i = 1; i < s.length; i++) assert.ok(Math.abs(s[i].x - s[i - 1].x) > 300);
});

test('every kind is one light mesh with colours, standing on the ground', () => {
  const g = runAll(buildStreetObjects(plan(), () => 5));
  const kinds = new Set<string>();
  for (const o of g.children) {
    const m = o as unknown as { name: string; geometry: { getAttribute(n: string): { count: number; itemSize: number }; boundingBox: { min: { y: number } } | null; computeBoundingBox(): void } };
    kinds.add(m.name); m.geometry.computeBoundingBox();
    assert.ok(m.geometry.boundingBox!.min.y > -0.02 && m.geometry.boundingBox!.min.y < 0.03, m.name + ' floats or sinks ' + m.geometry.boundingBox!.min.y);
    assert.equal(m.geometry.getAttribute('color').itemSize, 3); assert.ok(m.geometry.getAttribute('position').count < 1300, `${m.name} ${m.geometry.getAttribute('position').count}`);
  }
  assert.ok(kinds.size >= 7, [...kinds].join());
});
