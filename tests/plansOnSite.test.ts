import test from 'node:test';
import assert from 'node:assert/strict';
import { exampleSheets } from '../services/plans/example';
import { footOf, onSheet, settle, shiftTo } from '../services/plans/onSite';
import { siteFromSheet } from '../services/plans/site/read';
import { siteFrom } from '../services/plans/review';
import { newDrawing, wallsFrom } from '../services/cad/draft';
const FT = 0.3048, rect = (w: number, d: number): Array<[number, number]> => [[0, 0], [w * FT, 0], [w * FT, d * FT], [0, d * FT]];
/** Four walls and nothing else, in feet, outside faces at w by d. */
const emptyModel = (w: number, d: number) => { const m = newDrawing('t.dxf', 'mm'), k = 304.8, t = 150; m.entities.push(...wallsFrom([[t / 2, t / 2], [w * k - t / 2, t / 2], [w * k - t / 2, d * k - t / 2], [t / 2, d * k - t / 2]], t, 2400, 'A-WALL', 1, true)); return m; };
const all = exampleSheets(), C = all.find(s => s.number === 'C-101')!, read = (s: typeof C) => { const r = siteFromSheet(s); return 'data' in r ? r.data : null; }, size = (o: Array<[number, number]>) => [Math.max(...o.map(p => p[0])) - Math.min(...o.map(p => p[0])), Math.max(...o.map(p => p[1])) - Math.min(...o.map(p => p[1]))].map(v => v / FT);
test('the grading plan gives the building and its floor, and the floor is not taken for ground', () => {
  const m = emptyModel(36, 24); assert.ok(footOf(m)); const t = siteFrom(all, [], m), z = t.site!.points.map(p => p.z / FT); assert.ok(Math.abs(t.site!.floor!.value / FT - 652) < 1e-6); assert.equal(t.issue, undefined); const [w, d] = size(t.site!.building!); assert.ok(Math.abs(w - 36) < 1.1 && Math.abs(d - 24) < 1.1, `${w} by ${d}`); assert.equal(t.site!.points.length, 12); assert.ok(!z.some(v => Math.abs(v - 652) < 1e-6));
});
test('a survey in its own coordinates is lined up by the heights it shares with the sheet', () => {
  const s = read(C)!, far = { ...s, points: s.points.filter(p => Math.abs(p.z / FT - 652) > 1e-6).map(p => ({ x: p.x + 5000, y: p.y + 900, z: p.z })), floor: undefined }, d = shiftTo(s, far)!; assert.ok(Math.abs(d[0] - 5000) < 0.01 && Math.abs(d[1] - 900) < 0.01);
  const t = settle(far, null, [C], read, emptyModel(36, 24)); assert.equal(t.issue, undefined); assert.ok(t.site.building!.every(p => p[0] > 5000 && p[1] > 900)); assert.ok(Math.abs(t.site.floor!.value / FT - 652) < 1e-6);
});
test('with nothing to go by, the middle is used and the person is told', () => {
  const site = { points: [[0, 0, 5], [40, 0, 5.2], [40, 30, 5.6], [0, 30, 5.4]].map(([x, y, z]) => ({ x, y, z })), lines: [] }, t = settle(site, null, [], read, emptyModel(36, 24)); assert.equal(t.issue?.id, 'site-where'); assert.ok(Math.abs(t.site.building!.reduce((n, p) => n + p[0], 0) / t.site.building!.length - 20) < 0.01); assert.ok(!onSheet(C, rect(90, 70)).building, 'a building of another size is not matched');
});
