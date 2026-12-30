import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as WebIFC from 'web-ifc';
import { along, buildRoute, leastRadius, newRoute, readRoute, routeModel, solveRoute, type RouteDesign } from '../services/cad/route';
import { writeRouteIfc } from '../services/cad/routeIfc';
import { modelStats } from '../services/cad/mesh';
import { emptyModel } from '../services/cad/model';
import { parseIfc } from '../services/cad/ifc';
const near = (a: number, b: number, t: number, s = '') => assert.ok(Math.abs(a - b) <= t, `${s} ${a} is not ${b}`);
const design = (kind: 'road' | 'rail'): RouteDesign => ({ ...newRoute(kind), id: 'a1', name: 'Mill Lane', plan: [{ x: 0, y: 0, r: 0, ease: 0 }, { x: 300, y: 0, r: 200, ease: 40 }, { x: 520, y: 260, r: 180, ease: 0 }, { x: 900, y: 240, r: 0, ease: 0 }], heights: [{ s: 0, z: 10, curve: 0 }, { s: 400, z: 18, curve: 120 }, { s: 900, z: 10, curve: 0 }], bridges: [{ from: 330, to: 420, spans: 3, ground: 6 }] });

test('a route: straights, spirals and arcs join in place, direction and curvature, and end where they should', () => {
  const r = solveRoute(design('road')); assert.deepEqual(r.h.map(g => g.type), ['LINE', 'CLOTHOID', 'CIRCULARARC', 'CLOTHOID', 'LINE', 'CIRCULARARC', 'LINE']);
  r.h.forEach((g, i) => { const n = r.h[i + 1], e = along(g, g.long); if (!n) { near(e.x, 900, 1e-6); near(e.y, 240, 1e-6); return; } near(e.x, n.x, 1e-7); near(e.y, n.y, 1e-7); near(Math.sin(e.dir - n.dir), 0, 1e-9); near(g.s + g.long, n.s, 1e-9); if (g.type === 'CLOTHOID' || n.type === 'CLOTHOID') near(g.k1, n.k0, 1e-12); });
  r.v.forEach((g, i) => { const n = r.v[i + 1]; if (n) { near(g.z + (g.g0 + g.g1) / 2 * g.long, n.z, 1e-9); near(g.g1, n.g0, 1e-12); } }); near(r.at(r.length).z, 10, 1e-9);
  // A 40 m spiral to 200 m: worked by hand from the series.
  const q = along({ type: 'CLOTHOID', s: 0, x: 0, y: 0, dir: 0, k0: 0, k1: 1 / 200, long: 40 }, 40); near(q.x, 40 * (1 - 0.1 ** 2 / 10), 1e-4); near(q.y, 40 * (0.1 / 3 - 0.1 ** 3 / 42), 1e-5);
});
test('the checks say what a design speed needs', () => {
  near(leastRadius('road', 60), 60 * 60 / (127 * 0.21), 1e-9); const say = (d: Partial<RouteDesign>) => solveRoute({ ...design('road'), ...d }).checks.map(c => c.text).join(' ');
  assert.match(say({ speed: 110 }), /needs at least \d+ m/); assert.match(say({ speed: 110 }), /crest at 400 m has a 120 m curve/); assert.match(say({ speed: 50 }), /Curves and grades suit 50 km\/h/); assert.match(say({ heights: [{ s: 0, z: 0, curve: 0 }, { s: 900, z: 95, curve: 0 }], bridges: [] }), /Keep it within 8%/);
  assert.match(say({ plan: [{ x: 0, y: 0, r: 0, ease: 0 }, { x: 60, y: 0, r: 200, ease: 0 }, { x: 60, y: 60, r: 0, ease: 0 }] }), /has room for a 60 m radius, not 200 m/); assert.match(say({ bridges: [{ from: 330, to: 420, spans: 1, ground: 6 }] }), /Spans of 90 m are long/); assert.throws(() => solveRoute({ ...design('road'), plan: [{ x: 0, y: 0, r: 0, ease: 0 }] }), /two points/);
});
for (const kind of ['road', 'rail'] as const) test(`${kind}: every piece is closed, has the right volume, and is read back from IFC 4.3 by another engine`, async () => {
  const r = solveRoute(design(kind)), pieces = buildRoute(r); for (const p of pieces) { const m = emptyModel('x', 'stl', 'x'); m.meshes.push({ id: 'a', name: 'a', positions: p.positions, indices: p.indices } as never); const s = modelStats(m); assert.ok(s.watertight, `${p.name} is open: ${s.openEdges} ${s.nonManifoldEdges}`); assert.ok(p.volume > 0, p.name); }
  if (kind === 'road') { const top = pieces.find(p => /Surface course/.test(p.name))!; near(top.volume, 8 * 0.04 * r.length, 8 * 0.04 * r.length * 0.003, 'surface'); assert.equal(pieces.filter(p => /Base,/.test(p.name)).length, 2); } else { const rail = pieces.filter(p => p.cls === 'IfcRail'); assert.equal(rail.length, 4); near(rail[0].volume / r.length, 0.0067, 0.0015); const sl = pieces.find(p => p.type === 'SLEEPER')!; near(sl.copies!.length, 2 * r.length / 0.6, 2); }
  assert.equal(pieces.filter(p => p.type === 'PIERCAP').length, 2); assert.equal(pieces.filter(p => p.type === 'RETAININGWALL').length, 2);
  const text = writeRouteIfc([r], { timestamp: '2026-01-01T00:00:00' }), api = new WebIFC.IfcAPI(); await api.Init(); const m = await parseIfc(api, new TextEncoder().encode(text), 'r.ifc'); assert.match(m.meta.schema, /^IFC4X3/); const n = (c: string) => m.elements.filter(e => e.cls.toLowerCase() === c.toLowerCase()).length;
  if (process.env.SHOW) console.log(text.length, m.warnings, [...new Set(m.elements.map(e => e.cls))].map(c => `${c} ${n(c)}`).join(', '));
  assert.equal(n('IfcBeam'), pieces.filter(p => p.cls === 'IfcBeam').length); assert.equal(n(kind === 'road' ? 'IfcRoad' : 'IfcRailway'), 1); assert.equal(n('IfcBridge'), 1); assert.equal(n('IfcTrackElement'), pieces.find(p => p.copies)?.copies?.length ?? 0);
  const vol = (cls: string) => { const one = { ...emptyModel('x', 'stl', 'x'), meshes: m.meshes.filter(q => m.elements.find(e => e.id === q.elementId)!.cls === cls) }; return modelStats(one).volume; }; near(vol('IfcBeam'), pieces.filter(p => p.cls === 'IfcBeam').reduce((s, p) => s + p.volume, 0), 0.5, 'beams');
  const line = m.elements.find(e => e.cls === 'IfcAlignment')!; near(Number(line.props.Alignment['Length (m)']), r.length, 0.002); assert.equal(m.elements.find(e => e.cls === 'IfcFooting')!.props.Plajah_Quantities.Length, 1);
  // The centre line lies on the road that web-ifc placed, in the same frame.
  const box = (id: string) => { const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (const q of m.meshes) if (q.elementId === id) for (let i = 0; i < q.positions.length; i++) { b[i % 3] = Math.min(b[i % 3], q.positions[i]); b[3 + i % 3] = Math.max(b[3 + i % 3], q.positions[i]); } return b; }, a = box(line.id), b = box(m.elements.find(e => /Surface course|left rail/.test(e.name))!.id); near(a[0], b[0], 0.8); near(a[4], b[4], 0.3); near(a[2], b[2], 5);
  assert.match(text, /IFCGRADIENTCURVE/); assert.match(text, /IFCCLOTHOID/); assert.equal(/[(,=]-?(NaN|undefined|Infinity)/.test(text), false); if (kind === 'rail') assert.match(text, /IFCALIGNMENTCANTSEGMENT.*LINEARTRANSITION/);
  const again = readRoute(m.meta.route)!; assert.deepEqual(again, r.design); assert.equal(readRoute('{"kind":"road"}'), undefined); assert.equal(readRoute(m.meta.route.replace('"lanes":2', '"lanes":1e9')), undefined);
  const back = routeModel(r, pieces); assert.ok(back.elements.some(e => e.cls === 'IfcBridgePart')); assert.ok(back.bounds.max[2] > 17);
});
