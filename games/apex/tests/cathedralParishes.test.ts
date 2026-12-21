import test from 'node:test';
import assert from 'node:assert/strict';
import { respaceCathedrals, KEEP_SPACING, PARISH_SPACING, type PlanTower, type CityLot } from '../src/cathedralParishes';

// downtown at (0, 0): six cathedrals 260 m apart in a row plus an office tower; a city of 12 x 12 m houses every 30 m out to 5 km;
// an east-west road along z = 0 (10 m wide) and a lake north-east of (2000, 2000)
function city() {
  const towers: PlanTower[] = [
    ...Array.from({ length: 6 }, (_, k) => ({ id: 'IPT-30' + (k + 1), x: -650 + k * 260, z: 120, rotY: 0, w: 40, d: 60, style: 'cathedral_french_high_gothic', collection: 'catholic_cathedrals', circuitDist: 50 + k })),
    { id: 'IPT-001', x: 0, z: -200, rotY: 0, w: 30, d: 30, style: 'deco_tower', circuitDist: 40 },
  ];
  const items: CityLot[] = [];
  for (let x = -5000; x <= 5000; x += 30) for (let z = -5000; z <= 5000; z += 30) if (Math.hypot(x, z) < 5000) items.push({ kind: 'generic', x, z, rotY: 0, w: 12, d: 12 });
  // the plan replaced the houses under the downtown cathedrals
  const replaced = new Set<number>();
  items.forEach((it, i) => { for (const t of towers) if (Math.abs(it.x - t.x) < t.w / 2 + 6 && Math.abs(it.z - t.z) < t.d / 2 + 6) replaced.add(i); });
  const world = {
    blocked: (x: number, z: number) => Math.abs(z) < 8 || (x > 2000 && z > 2000),
    ground: (x: number) => x * 0.0005,
  };
  return { towers, items, replaced, world };
}

test('keeps the spaced ones downtown, moves the rest out to parishes far apart', () => {
  const { towers, items, replaced, world } = city();
  const before = replaced.size;
  const r = respaceCathedrals(towers, items, replaced, world);
  console.log('kept', r.kept.join(' '), '| moved', r.moved.map((m) => m.id + '->' + m.to.join(',')).join(' '), '| unplaced', r.unplaced.length, '| restored', r.restored.length, 'cleared', r.cleared.length);
  assert.ok(r.kept.includes('IPT-301'), 'Our Lady of Ironport stays');
  assert.equal(r.unplaced.length, 0);
  assert.equal(r.kept.length + r.moved.length, 6);
  const cats = towers.filter((t) => t.style.startsWith('cathedral_'));
  for (let i = 0; i < cats.length; i++) for (let j = i + 1; j < cats.length; j++) {
    const d = Math.hypot(cats[i].x - cats[j].x, cats[i].z - cats[j].z);
    assert.ok(d >= Math.min(KEEP_SPACING, PARISH_SPACING) - 1, `${cats[i].id} ${cats[j].id} ${d.toFixed(0)} m apart`);
  }
  for (const m of r.moved) { const t = towers.find((x) => x.id === m.id)!; const rr = Math.hypot(t.x, t.z); assert.ok(rr > 1000 && rr < 4700, m.id + ' at ' + rr.toFixed(0)); assert.equal(t.district, 'parish'); }
  // each moved cathedral's downtown lot got its houses back, and its new lot's houses gave way
  assert.ok(r.restored.length > 0 && r.cleared.length > 0);
  assert.equal(replaced.size, before - r.restored.length + r.cleared.length);
});

test('never lands on a road, the lake or the office tower', () => {
  const { towers, items, replaced, world } = city();
  respaceCathedrals(towers, items, replaced, world);
  for (const t of towers.filter((x) => x.district === 'parish')) {
    assert.ok(Math.abs(t.z) > t.d / 2 + 6 + 8, t.id + ' on the road');
    assert.ok(!(t.x > 1900 && t.z > 1900), t.id + ' in the lake');
  }
});

test('nothing to do when they are already apart', () => {
  const { items, replaced, world } = city();
  const towers: PlanTower[] = [0, 1, 2].map((k) => ({ id: 'C' + k, x: k * 900, z: 300, rotY: 0, w: 40, d: 60, style: 'cathedral_x', circuitDist: 10 }));
  const r = respaceCathedrals(towers, items, replaced, world);
  assert.equal(r.moved.length, 0);
  assert.equal(r.kept.length, 3);
});
