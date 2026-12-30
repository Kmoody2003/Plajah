import test from 'node:test';
import assert from 'node:assert/strict';
import { contours, cutFill, inCircle, makeGround, section, triangulate, type V3 } from '../services/plans/site/ground';
import { METRES, readLandXml, readPoints, siteFromCad, siteFromSheet } from '../services/plans/site/read';
import { emptyModel } from '../services/cad/model';
import type { PlanSheet } from '../services/plans/types';

const near = (a: number | null, b: number, t: number, w = '') => assert.ok(a !== null && Math.abs(a - b) <= t, `${w}: got ${a}, expected ${b}`);
let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const hullArea = (X: number[], Y: number[]) => { const p = X.map((x, i) => [x, Y[i]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (q: number[][]) => { const h: number[][] = []; for (const c of q) { while (h.length > 1) { const [a, b] = h.slice(-2); if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) <= 0) h.pop(); else break; } h.push(c); } return h.slice(0, -1); }, h = [...half(p), ...half([...p].reverse())]; return h.reduce((s, a, i) => { const b = h[(i + 1) % h.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2; };
const triArea = (t: number[], X: number[], Y: number[]) => { let s = 0; for (let i = 0; i < t.length; i += 3) { const [a, b, c] = [t[i], t[i + 1], t[i + 2]], d = (X[b] - X[a]) * (Y[c] - Y[a]) - (Y[b] - Y[a]) * (X[c] - X[a]); assert.ok(d > 0, 'every triangle turns anticlockwise'); s += d / 2; } return s; };

test('triangles cover the whole outline and no point lies inside another triangle\'s circle', () => {
  for (const n of [3, 4, 30, 400]) { const m = new Map<string, [number, number]>(); while (m.size < n) { const p: [number, number] = [Math.floor(rnd() * 1e6), Math.floor(rnd() * 1e6)]; m.set(p.join(), p); } const X = [...m.values()].map(p => p[0]), Y = [...m.values()].map(p => p[1]), { tri } = triangulate(X, Y); near(triArea(tri, X, Y), hullArea(X, Y), 1, 'area');
    if (n <= 100) for (let t = 0; t < tri.length; t += 3) for (let k = 0; k < n; k++) { const [a, b, c] = [tri[t], tri[t + 1], tri[t + 2]]; assert.ok(inCircle(X[a], Y[a], X[b], Y[b], X[c], Y[c], X[k], Y[k]) <= 0); } }
});
test('a perfect grid, where every test is a tie, still works', () => { const X: number[] = [], Y: number[] = []; for (let j = 0; j < 20; j++) for (let i = 0; i < 20; i++) { X.push(i * 10000); Y.push(j * 10000); } const { tri } = triangulate(X, Y); assert.equal(tri.length / 3, 19 * 19 * 2); near(triArea(tri, X, Y), (19e4) ** 2, 1); });
test('breaklines become edges, even through many triangles, along other points and in lattices', () => {
  for (let round = 0; round < 25; round++) { const X: number[] = [], Y: number[] = [], seen = new Set<string>(), put = (x: number, y: number) => { if (!seen.has(`${x},${y}`)) { seen.add(`${x},${y}`); X.push(x); Y.push(y); } }; put(0, 500); put(1000, 500); put(0, 300); put(1000, 260); for (let i = 0; i < 120; i++) put(Math.floor(rnd() * (round % 2 ? 1000 : 20)) * (round % 2 ? 1 : 50), Math.floor(rnd() * (round % 2 ? 1000 : 20)) * (round % 2 ? 1 : 50));
    const { tri, lost } = triangulate(X, Y, [[0, 1], [2, 3]]); assert.equal(lost.length, 0); near(triArea(tri, X, Y), hullArea(X, Y), 1); // no triangle may straddle either line
    for (const [a, b] of [[0, 1], [2, 3]]) for (let t = 0; t < tri.length; t += 3) { const s = [0, 1, 2].map(k => { const v = tri[t + k]; return Math.sign((X[b] - X[a]) * (Y[v] - Y[a]) - (Y[b] - Y[a]) * (X[v] - X[a])); }); assert.ok(!(s.includes(1) && s.includes(-1)), 'a triangle crosses a breakline'); } }
});
test('a sloping plane gives its own heights, slope, contours and section back', () => {
  const pts = Array.from({ length: 200 }, () => { const x = 600000 + rnd() * 60, y = 200000 + rnd() * 40; return { x, y, z: 100 + 0.03 * (x - 600000) - 0.04 * (y - 200000) }; }), g = makeGround(pts)!; near(g.at(600030, 200020), 100.1, 1e-4); const s = g.slope(600030, 200020)!; near(s.grade, 0.05, 1e-4); near(s.down[0], -0.6, 2e-3); near(s.down[1], 0.8, 2e-3); assert.equal(g.at(600200, 200020), null);
  for (const c of contours(g, 0.5)) for (const p of c.pts) near(100 + 0.03 * (p[0] - 600000) - 0.04 * (p[1] - 200000), c.z, 1e-3); const q = section(g, [600010, 200010], [600040, 200010]); near(q[0].z, 99.9, 1e-4); near(q.at(-1)!.z, 100.8, 1e-4);
});
test('a ridge breakline holds the ridge that plain triangles would cut through', () => { const pts = [[0, -5, 0], [20, -5, 0], [0, 5, 0], [20, 5, 0]].map(([x, y, z]) => ({ x, y, z })), g = makeGround(pts, [{ pts: [[0, 0, 2], [20, 0, 2]] }])!; near(g.at(10, 0), 2, 1e-9); near(g.at(3, 2.5), 1, 1e-9); });
test('crossing breaklines are joined, and a disagreement is reported', () => { const g = makeGround([[0, 0], [10, 0], [10, 10], [0, 10]].map(([x, y]) => ({ x, y, z: 1 })), [{ pts: [[0, 0, 1], [10, 10, 1]] }, { pts: [[0, 10, 3], [10, 0, 3]] }])!; near(g.at(5, 5), 1, 1e-6); assert.ok(g.warnings.some(w => /disagree|two different/.test(w))); });
test('cut and fill match a wedge worked by hand', () => { const sq = (z: (x: number) => number) => makeGround([[0, 0], [20, 0], [20, 10], [0, 10], [10, 5]].map(([x, y]) => ({ x, y, z: z(x) })))!, r = cutFill(sq(() => 5), sq(x => 4 + x / 10)); near(r.cut, 50, 0.3); near(r.fill, 50, 0.3); near(r.deepest, 1, 0.02); }); // two wedges, each 10 x 10 x 1 / 2

test('a point file that names its columns and units is read, in either order', () => {
  const a = readPoints('Point,Northing (US Survey Feet),Easting,Elevation,Description\n1,1000,2000,100,EG\n2,1010,2000,101,"FG"\n'); assert.ok(a.ok); near(a.data.points[0].x, 2000 * 1200 / 3937, 1e-9); near(a.data.points[0].y, 1000 * METRES.usft, 1e-9); assert.equal(a.data.points[1].code, 'FG');
  const b = readPoints('Pt,Easting_m,Northing_m,Elev_m,Desc\n1,2000,1000,30,EG\n'); assert.ok(b.ok); assert.deepEqual([b.data.points[0].x, b.data.points[0].y], [2000, 1000]);
});
test('a point file that does not say asks, and never guesses', () => {
  const t = '1,5000.00,5000.00,100.00,EG\n2,5100.00,5000.00,101.50,EG', r = readPoints(t); assert.ok(!r.ok); assert.deepEqual(('ask' in r ? r.ask : []).map(a => a.about), ['units', 'order']); const f = readPoints('# PNEZD feet\n' + t); assert.ok('ask' in f && f.ask.length === 1 && /which/.test(f.ask[0].why)); const s = readPoints(t, { units: 'ft', order: 'PNEZD' }); assert.ok(s.ok); near(s.data.points[1].y, 5100 * 0.3048, 1e-9);
  const n = readPoints('1 300000 600000 12 GS', { units: 'm', near: [600010, 300005] }); assert.ok(n.ok); assert.equal(n.data.points[0].x, 600000);
});
test('LandXML surfaces, breaklines, hidden faces and curved parcels', () => {
  const x = `<?xml version="1.0"?><LandXML version="1.2"><Units><Imperial linearUnit="USSurveyFoot" areaUnit="squareFoot"/></Units><Surfaces><Surface name="Existing"><SourceData><Breaklines><Breakline brkType="standard"><PntList3D>0 0 10 100 0 12</PntList3D></Breakline></Breaklines></SourceData><Definition surfType="TIN"><Pnts><P id="7">0 0 10</P><P id="8">100 0 12</P><P id="9">0 100 14</P><P id="10">100 100 10</P></Pnts><Faces><F>7 8 9</F><F i="1">8 9 10</F></Faces></Definition></Surface></Surfaces><Parcels><Parcel name="Lot 4"><CoordGeom><Line><Start>0 0</Start><End>0 100</End></Line><Curve rot="ccw"><Start>0 100</Start><Center>50 100</Center><End>100 100</End></Curve><Line><Start>100 100</Start><End>100 0</End></Line><Line><Start>100 0</Start><End>0 0</End></Line></CoordGeom></Parcel></Parcels></LandXML>`;
  const r = readLandXml(x); assert.ok(r.ok); const s = r.data.surfaces[0]; assert.equal(s.faces.length, 1); near(s.points[1][1], 100 * METRES.usft, 1e-9); assert.equal(s.lines.length, 1); const p = r.data.parcels[0].pts, k = METRES.usft; const A = Math.abs(p.reduce((q, a, i) => { const b = p[(i + 1) % p.length]; return q + a[0] * b[1] - b[0] * a[1]; }, 0) / 2); near(A, (10000 + Math.PI * 2500 / 2) * k * k, 6); assert.ok(!readLandXml(x.replace('linearUnit="USSurveyFoot"', '')).ok);
});
test('contours drawn flat take the height printed on them; a drawing with no unit asks', () => {
  const m = emptyModel('t.dxf', 'dxf', 't'); m.entities.push({ type: 'polyline', layer: 'C-TOPO', points: [[0, 0, 0], [50, 0, 0]], closed: false }, { type: 'text', layer: 'C-TOPO', at: [25, 0.4, 0], height: 1, rotation: 0, text: '102' }, { type: 'polyline', layer: 'C-TOPO', points: [[0, 30, 0], [50, 30, 0]], closed: false }, { type: 'point', layer: 'V-SPOT', at: [10, 10, 0] }, { type: 'text', layer: 'V-SPOT', at: [11, 10, 0], height: 1, rotation: 0, text: 'FFE 104.50' });
  assert.ok(!siteFromCad(m).ok); m.units = 'ft'; const r = siteFromCad(m); assert.ok(r.ok); assert.equal(r.data.lines.length, 1); near(r.data.lines[0].pts[0][2], 102 * 0.3048, 1e-9); near(r.data.floor!.value, 104.5 * 0.3048, 1e-9); assert.ok(r.warnings.some(w => /1 lines/.test(w)));
});
test('heights printed on a sheet are placed by its scale, and lot lengths are left out', () => {
  const w = (t: string, x: number, y: number) => ({ t, x, y, w: 30, h: 8 }), p: PlanSheet = { id: 's', file: 'f', page: 1, kind: 'drawing', paper: [2592, 1728], discipline: 'civil', views: ['grading plan'], scales: [{ label: '1" = 20\'', ratio: 240, at: [0, 0, 1, 1] }], words: [w('FG', 90, 100), w('101.50', 122, 100), w('EG 100.20', 400, 100), w('99.80', 500, 300), w('150.00', 700, 300), w('FFE 103.00', 300, 300)], text: '', how: 'file' };
  const r = siteFromSheet(p); assert.ok(r.ok); assert.equal(r.data.points.length, 3); near(r.data.floor!.value, 103 * 0.3048, 1e-9); const k = 240 * 0.0254 / 72; near(r.data.points[0].x, 137 * k, 1e-9); assert.equal(r.data.points[0].code, 'FG'); near(r.data.points[1].x - r.data.points[0].x, 278 * k, 1e-9); assert.ok(!siteFromSheet({ ...p, scales: [] }).ok);
});
