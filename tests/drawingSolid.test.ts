import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areas, distance, mask, outlines, roundOf, tidy, type Mask } from '../services/drawings/ground';
import { findWalls, wallSizes } from '../services/drawings/findWalls';
import { flatPart, readView, roundPart, viewLoops, viewsPart } from '../services/drawings/views';
import { modelStats } from '../services/cad/mesh';
const near = (a: number, b: number, t: number, what = '') => assert.ok(Math.abs(a - b) <= t, `${what} ${a} is not ${b}`);
/** A pen for test drawings. */
const pen = (m: Mask, wide = 3) => { const dot = (x: number, y: number) => { for (let j = 0; j < m.h; j++) if (Math.abs(j + 0.5 - y) <= wide / 2 + 1) for (let i = Math.max(0, Math.floor(x - wide)); i < Math.min(m.w, x + wide); i++) if (Math.hypot(i + 0.5 - x, j + 0.5 - y) <= wide / 2) m.on[j * m.w + i] = 1; }; const line = (a: number, b: number, c: number, d: number) => { const n = Math.ceil(Math.hypot(c - a, d - b) * 2); for (let i = 0; i <= n; i++) dot(a + (c - a) * i / n, b + (d - b) * i / n); }; return { line, box: (a: number, b: number, c: number, d: number) => { line(a, b, c, b); line(c, b, c, d); line(c, d, a, d); line(a, d, a, b); }, ring: (x: number, y: number, r: number) => { const n = Math.ceil(r * 13); for (let i = 0; i < n; i++) dot(x + r * Math.cos(i / n * 2 * Math.PI), y + r * Math.sin(i / n * 2 * Math.PI)); }, fill: (a: number, b: number, c: number, d: number) => { for (let j = b; j < d; j++) for (let i = a; i < c; i++) m.on[j * m.w + i] = 1; } }; };
const sizeOf = (m: ReturnType<typeof flatPart>) => [0, 1, 2].map(i => m.bounds.max[i] - m.bounds.min[i]);

test('distance, areas and outlines', () => {
  const m = mask(40, 30); pen(m).fill(10, 5, 30, 25); for (let y = 12; y < 18; y++) for (let x = 15; x < 20; x++) m.on[y * 40 + x] = 0;
  const d = distance(m, 1); near(d[0], Math.hypot(10, 5), 1e-4); assert.equal(areas(m, 0).size.length, 3); const o = outlines(m).map(l => tidy(l, 0.5)); assert.deepEqual(o.map(l => l.length).sort(), [4, 4]);
  const c = mask(80, 80); for (let y = 0; y < 80; y++) for (let x = 0; x < 80; x++) if (Math.hypot(x + 0.5 - 40, y + 0.5 - 40) < 25) c.on[y * 80 + x] = 1; near(roundOf(outlines(c)[0])!.r, 25, 0.6); assert.equal(roundOf(outlines(m)[0]), null);
});
test('a plate with two holes, read past its dimension lines and lettering', () => {
  const m = mask(500, 360), p = pen(m); p.box(100, 80, 400, 260); p.ring(160, 170, 30); p.ring(340, 170, 30);
  p.line(100, 300, 400, 300); p.line(100, 270, 100, 312); p.line(400, 270, 400, 312); p.line(240, 320, 260, 340); p.line(100, 80, 60, 40); p.line(160, 130, 160, 210); p.line(120, 170, 200, 170); // centre marks cut the circle in four
  const v = readView(m)!; assert.ok(v); near(v.box[2] - v.box[0], 300, 2); near(v.box[3] - v.box[1], 180, 2);
  const rooms = v.rooms.filter(r => r.round); assert.equal(rooms.length, 1, 'the clean circle'); const quarter = v.rooms.filter(r => !r.round && r.size < 2000).map(r => r.id); assert.equal(quarter.length, 4);
  const per = 150 / (v.box[2] - v.box[0]), part = flatPart(viewLoops(v, [rooms[0].id, ...quarter], per), 12, 'Plate'), s = modelStats(part); assert.ok(s.watertight); near(sizeOf(part)[0], 150, 0.01); near(sizeOf(part)[2], 12, 1e-6);
  near(s.volume, (150 * 90 - 2 * Math.PI * 15 ** 2) * 12, 150 * 90 * 12 * 0.03, 'volume');
});
test('a turned part comes out round and closed', () => {
  const m = mask(200, 300), p = pen(m, 2); p.line(60, 40, 140, 40); p.line(140, 40, 140, 160); p.line(140, 160, 170, 160); p.line(170, 160, 170, 260); p.line(170, 260, 30, 260); p.line(30, 260, 30, 160); p.line(30, 160, 60, 160); p.line(60, 160, 60, 40);
  const v = readView(m)!, part = roundPart(viewLoops(v, [], 1), 'Post'), s = modelStats(part); assert.ok(s.watertight); near(s.volume, Math.PI * (40 ** 2 * 120 + 70 ** 2 * 100), Math.PI * 71 ** 2 * 220 * 0.03); near(sizeOf(part)[0], 140, 2);
});
test('three views cut together give the bracket they draw', () => {
  // An L bracket 60 wide, 40 deep, 50 high, 10 thick, with an 16 mm hole through the upright.
  const front: any = [[[0, 0], [60, 0], [60, 50], [0, 50]], Array.from({ length: 48 }, (_, i) => [30 + 8 * Math.cos(-i / 24 * Math.PI), 32 + 8 * Math.sin(-i / 24 * Math.PI)])], side: any = [[[0, 0], [40, 0], [40, 50], [30, 50], [30, 10], [0, 10]]];
  const t = Date.now(), part = viewsPart({ front, side, size: [60, 40, 50] }, 'Bracket'), s = modelStats(part); assert.ok(Date.now() - t < 8000, `${Date.now() - t} ms`);
  assert.ok(s.watertight); near(s.volume, 60 * (40 * 10 + 10 * 40) - Math.PI * 64 * 10, 60 * 800 * 0.005, 'volume'); sizeOf(part).forEach((x, i) => near(x, [60, 40, 50][i], 0.02));
  assert.throws(() => viewsPart({ front: [[[0, 0], [10, 0], [10, 10], [0, 10]]], side: [[[0, 20], [10, 20], [10, 30], [0, 30]]], size: [10, 10, 30] }, 'x'), /share any space/);
});
for (const style of ['solid', 'hatched', 'two lines'] as const) test(`walls drawn ${style} are found with their doors and windows`, () => {
  // A 10 x 7 m house at 20 mm a pixel: outer walls 300 mm, a partition 160 mm, one door and one window.
  const m = mask(620, 460), p = pen(m, 2), wall = (a: number, b: number, c: number, d: number) => { if (style === 'solid') p.fill(a, b, c, d); else { p.box(a, b, c, d); if (style === 'hatched') for (let k = a - (d - b); k < c; k += 7) { const x0 = Math.max(a, k), x1 = Math.min(c, k + d - b); if (x1 > x0) p.line(x0, d - (x0 - k), x1, d - (x1 - k)); } } };
  wall(50, 50, 250, 65); wall(300, 50, 565, 65); wall(50, 400, 200, 415); wall(245, 400, 565, 415); wall(50, 65, 65, 400); wall(550, 65, 565, 400); wall(300, 65, 308, 400);
  p.line(250, 53, 300, 53); p.line(250, 61, 300, 61); /* window */ p.line(200, 400, 200, 355); /* door leaf */
  p.box(100, 120, 180, 160); p.line(80, 440, 560, 440); p.line(400, 200, 420, 220); p.box(420, 300, 440, 315); // a table, a dimension, a letter, a sink
  const w = findWalls(m, wallSizes(20)); assert.equal(w.length, 5, JSON.stringify(w)); const o = w.flatMap(x => x.openings); assert.deepEqual(o.map(x => x.kind).sort(), ['door', 'window']); near(o.find(x => x.kind === 'window')!.width, 50, 4); near(o.find(x => x.kind === 'door')!.width, 45, 4);
  const top = w.find(x => Math.abs(x.a[1] - 57.5) < 2 && Math.abs(x.b[1] - 57.5) < 2)!; near(top.thick, 15, 2); near(top.a[0], 57.5, 1.5); near(top.b[0], 557.5, 1.5); near(w.reduce((s, x) => Math.min(s, x.thick), 99), 8, 2);
});
test('a page of lettering has no walls in it', () => { const m = mask(400, 300), p = pen(m, 2); for (let y = 30; y < 280; y += 22) for (let x = 20; x < 380; x += 14) { p.line(x, y, x + 7, y + 11); p.line(x, y + 11, x + 7, y); } assert.equal(findWalls(m, wallSizes(20)).length, 0); });
import { asWalls, cutBox, inkOf, partFrom, viewIn, wallsIn, type Box } from '../services/drawings/build3d';
import { shrink, type Sheet } from '../services/drawings/tiff';
const sheetOf = (m: Mask): Sheet => { const stride = (m.w + 7) >> 3, bits = new Uint8Array(stride * m.h); m.on.forEach((v, i) => { if (v) bits[(i / m.w | 0) * stride + ((i % m.w) >> 3)] |= 128 >> (i % m.w & 7); }); const s = { w: m.w, h: m.h, stride, bits } as Sheet; shrink(s); return s; };
test('a box on a crooked sheet is read straight, and walls land where they are drawn', () => {
  const m = mask(900, 700), a = 1.5 * Math.PI / 180, cx = 450, cy = 350; for (let y = 0; y < 700; y++) for (let x = 0; x < 900; x++) { const u = (x + 0.5 - cx) * Math.cos(a) + (y + 0.5 - cy) * Math.sin(a), v = -(x + 0.5 - cx) * Math.sin(a) + (y + 0.5 - cy) * Math.cos(a), out = Math.abs(u) < 300 && Math.abs(v) < 200, inn = Math.abs(u) < 285 && Math.abs(v) < 185; if (out && !inn) m.on[y * 900 + x] = 1; }
  const w = wallsIn(sheetOf(m), [100, 80, 800, 620], 20, 1.5); assert.equal(w.length, 4); for (const q of w) { const l = Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]); near(Math.min(Math.abs(l - 585), Math.abs(l - 385)), 0, 4); near(q.thick, 15, 1.5); }
  const u: any = { px: [900, 700], at: [0, 14000], perPx: 20, turn: 1.5 }, e = asWalls(w, u, 'mm', 2700, 'A-WALL', () => 'x') as any[]; for (const q of e) { assert.ok(Math.min(Math.abs(q.a[0] - q.b[0]), Math.abs(q.a[1] - q.b[1])) < 1, 'level or plumb once the sheet is straight'); near(q.thickness, 300, 20); }
});
test('a part comes off a sheet at its real size, and views that disagree are pointed out', () => {
  const m = mask(1000, 800), p = pen(m); p.box(100, 500, 400, 700); p.box(100, 200, 400, 350); p.box(550, 500, 700, 700); const s = sheetOf(m), v = (b: Box) => viewIn(s, b)!, front = v([60, 460, 440, 740]), top = v([60, 160, 440, 390]), side = v([510, 460, 740, 740]);
  const ask = { way: 'views' as const, holes: {}, width: 60, thick: 0, name: 'Block' }, r = partFrom({ front, top, side }, ask); assert.deepEqual(r.notes, []); near(modelStats(r.model).volume, 60 * 30 * 40, 60 * 30 * 40 * 0.02, 'volume'); sizeOf(r.model).forEach((x, i) => near(x, [60, 30, 40][i], 0.6)); assert.ok(modelStats(r.model).watertight);
  assert.match(partFrom({ front, top: side, side }, ask).notes.join(), /widths of the front and top views differ/); assert.throws(() => partFrom({ front }, ask), /top or a side/); assert.throws(() => partFrom({}, ask), /front view/);
});
test('photos of drawings become ink, whichever way round and under a shadow', () => {
  for (const blue of [false, true]) { const w = 300, h = 200, px = new Uint8ClampedArray(w * h * 4), m = mask(w, h); pen(m, 3).box(50, 40, 250, 160); for (let i = 0; i < w * h; i++) { const shade = 1 - (i % w) / w * 0.45, c = blue ? (m.on[i] ? [225, 232, 240] : [30, 60, 120]) : (m.on[i] ? [40, 40, 44] : [240, 236, 224]); for (let k = 0; k < 3; k++) px[i * 4 + k] = c[k] * shade; px[i * 4 + 3] = 255; }
    const s = inkOf(px, w, h); shrink(s); const c = cutBox(s, [0, 0, w, h], 1); let wrong = 0; c.ink.on.forEach((v, i) => { if (v !== m.on[i]) wrong++; }); assert.ok(wrong < w * h * 0.01, `${blue} ${wrong}`); }
});
import { lineUp, slideWalls } from '../services/drawings/build3d';
test('an upper floor drawn beside the lower one is set on top of it', () => {
  const wall = (a: number, b: number, c: number, d: number, t = 300): any => ({ type: 'wall', layer: 'A-WALL', a: [a, b, 0], b: [c, d, 0], thickness: t, height: 2700, openings: [], unitsPerMm: 1 }), box = (x: number, y: number, w: number, h: number) => [wall(x, y, x + w, y), wall(x + w, y, x + w, y + h), wall(x + w, y + h, x, y + h), wall(x, y + h, x, y)];
  const low = [...box(0, 0, 16000, 16000), ...box(4000, 16000, 7000, 9000), wall(8000, 0, 8000, 16000)], up = [...box(25020, 990, 16000, 16010), wall(25000, 6000, 41000, 6000, 160)], by = lineUp(up, low)!; near(by[0], -25020, 40); near(by[1], -995, 40); near((slideWalls(up, by)[0] as any).a[0], 0, 40); assert.equal(lineUp(up, []), null);
});
import { arcOf, findAllWalls, lengthOf } from '../services/drawings/allWalls';
import { readHeights } from '../services/drawings/heights';
import { straighten } from '../services/drawings/build3d';
/** Fill wherever a rule says so. */
const where = (m: Mask, f: (x: number, y: number) => boolean) => { for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (f(x + 0.5, y + 0.5)) m.on[y * m.w + x] = 1; };
const strip = (a: number, b: number, c: number, d: number, t: number) => (x: number, y: number) => { const l = Math.hypot(c - a, d - b), u = [(c - a) / l, (d - b) / l], s = (x - a) * u[0] + (y - b) * u[1], o = -(x - a) * u[1] + (y - b) * u[0]; return s >= -t / 2 && s <= l + t / 2 && Math.abs(o) <= t / 2; };
for (const style of ['solid', 'two lines'] as const) test(`slanted and curved walls drawn ${style} are found, with a window in the curve and a door in the slant`, () => {
  // A house whose right end is a half circle, and whose left end is two slanted walls. 20 mm a pixel, walls 300 mm.
  const m = mask(760, 460), T = 15, put = (f: (x: number, y: number) => boolean) => where(m, f), R = 160, C = [500, 230];
  const walls = [strip(180, 70, 500, 70, T), strip(180, 390, 500, 390, T), strip(180, 70, 60, 230, T), strip(60, 230, 180, 390, T)], ring = (x: number, y: number) => x > 500 && Math.abs(Math.hypot(x - C[0], y - C[1]) - R) <= T / 2, all = (x: number, y: number) => walls.some(f => f(x, y)) || ring(x, y);
  // window: 60 px at the far right of the curve; door: 45 px in the upper slant
  const win = (x: number, y: number) => x > 600 && Math.abs(y - 230) < 30, u = [-0.6, 0.8], door = (x: number, y: number) => { const s = (x - 180) * u[0] + (y - 70) * u[1]; return s > 80 && s < 125 && x < 175 && y < 230; };
  const solid = (x: number, y: number) => all(x, y) && !win(x, y) && !door(x, y); if (style === 'solid') put(solid); else put((x, y) => solid(x, y) && ![[2, 0], [-2, 0], [0, 2], [0, -2], [1.5, 1.5], [-1.5, 1.5], [1.5, -1.5], [-1.5, -1.5]].every(([i, j]) => solid(x + i, y + j)));
  put((x, y) => win(x, y) && [-4, 4].some(k => Math.abs(Math.hypot(x - C[0], y - C[1]) - R - k) < 1.1)); // two panes
  // the leaf stands out from the wall, with its swing
  const hinge = [180 + u[0] * 80, 70 + u[1] * 80], n = [-0.8, -0.6]; put((x, y) => { const s = (x - hinge[0]) * u[0] + (y - hinge[1]) * u[1], o = (x - hinge[0]) * n[0] + (y - hinge[1]) * n[1] - T / 2; return (Math.abs(s) < 1.2 && o > 0 && o < 45) || (s > 0 && o > 0 && Math.abs(Math.hypot(s, o) - 45) < 1.1); });
  const w = findAllWalls(m, wallSizes(20)), say = JSON.stringify(w.map(q => ({ a: q.a.map(Math.round), b: q.b.map(Math.round), via: q.via?.map(Math.round), t: +q.thick.toFixed(1), o: q.openings }))); assert.equal(w.length, 5, say);
  const bend = w.filter(q => q.via); assert.equal(bend.length, 1, say); const k = arcOf(bend[0])!; near(k.r, 160, 3, 'radius'); near(k.c[0], 500, 3); near(k.c[1], 230, 3); near(Math.abs(k.sweep), Math.PI, 0.12, 'half round'); near(bend[0].thick, 15, 2);
  assert.deepEqual(bend[0].openings.map(o => o.kind), ['window'], say); near(bend[0].openings[0].at, lengthOf(bend[0]) / 2, 5); near(bend[0].openings[0].width, 60, 5);
  const lean = w.filter(q => !q.via && Math.abs(q.a[0] - q.b[0]) > 20 && Math.abs(q.a[1] - q.b[1]) > 20); assert.equal(lean.length, 2, say); assert.deepEqual(lean.flatMap(q => q.openings).map(o => [o.kind, o.sure]), [['door', true]], say); for (const q of lean) { near(lengthOf(q), 200, 5); near(q.thick, 15, 2); } near(lean.flatMap(q => q.openings)[0].width, 45, 4);
  // every end meets another wall
  const ends = w.flatMap(q => [q.a, q.b]); for (const e of ends) assert.ok(ends.filter(o => Math.hypot(o[0] - e[0], o[1] - e[1]) < 1).length === 2, `loose end ${e} ${say}`);
  const e = asWalls(w, { px: [760, 460], at: [0, 9200], perPx: 20, turn: 0 } as any, 'mm', 2700, 'A-WALL', () => 'x', { sill: 800, head: 2200, door: 2050 }) as any[]; assert.ok(e.length > 20); assert.equal(e.flatMap(q => q.openings).find((o: any) => o.kind === 'window').sill, 800); assert.equal(e.flatMap(q => q.openings).find((o: any) => o.kind === 'door').head, 2050);
  const pieces = straighten(bend[0], 20); for (let i = 1; i < pieces.length; i++) near(Math.hypot(pieces[i].a[0] - pieces[i - 1].b[0], pieces[i].a[1] - pieces[i - 1].b[1]), 0, 1e-6);
});
test('a bay window with splayed sides, and a round tower', () => {
  const m = mask(700, 420), T = 14, f = [strip(60, 60, 440, 60, T), strip(60, 60, 60, 360, T), strip(440, 60, 440, 360, T), strip(60, 360, 180, 360, T), strip(320, 360, 440, 360, T), strip(180, 360, 215, 395, T), strip(215, 395, 285, 395, T), strip(285, 395, 320, 360, T)]; where(m, (x, y) => f.some(g => g(x, y)) || Math.abs(Math.hypot(x - 590, y - 200) - 70) < T / 2);
  const w = findAllWalls(m, wallSizes(20)), say = JSON.stringify(w.map(q => [q.a.map(Math.round), q.b.map(Math.round), q.via?.map(Math.round)])); assert.equal(w.filter(q => q.via).length, 2, `the tower is two halves ${say}`); near(w.filter(q => q.via).reduce((s, q) => s + lengthOf(q), 0), 2 * Math.PI * 70, 8);
  const lean = w.filter(q => !q.via && Math.abs(q.a[0] - q.b[0]) > 15 && Math.abs(q.a[1] - q.b[1]) > 15); assert.equal(lean.length, 2, say); for (const q of lean) near(lengthOf(q), 49.5, 6, say);
});
test('doors, windows and plain gaps are told apart by what is drawn in them', () => {
  const m = mask(700, 200), p = pen(m, 2); p.fill(20, 90, 680, 104); const clear = (a: number, b: number) => { for (let y = 85; y < 110; y++) for (let x = a; x < b; x++) m.on[y * 700 + x] = 0; }, swing = (x: number, r: number, way: number, up: number) => { const y = up > 0 ? 104 : 90; p.line(x, y, x, y + up * r); for (let i = 0; i <= 60; i++) { const a = i / 60 * Math.PI / 2, b = (i + 1) / 60 * Math.PI / 2; if (i < 60) p.line(x + way * Math.cos(a) * r, y + up * Math.sin(a) * r, x + way * Math.cos(b) * r, y + up * Math.sin(b) * r); } };
  clear(80, 125); swing(80, 45, 1, -1); clear(200, 250); p.line(200, 93, 250, 93); p.line(200, 101, 250, 101); clear(320, 365); swing(365, 45, -1, 1); p.line(320, 91, 365, 91); p.line(320, 103, 365, 103); /* a door with its sill drawn */ clear(440, 500); clear(560, 640); swing(560, 40, 1, 1); swing(640, 40, -1, 1);
  p.line(20, 60, 20, 90); const o = findAllWalls(m, wallSizes(20)).flatMap(w => w.openings).sort((a, b) => a.at - b.at); assert.deepEqual(o.map(x => x.kind), ['door', 'window', 'door', 'opening', 'door'], JSON.stringify(o)); assert.deepEqual(o.map(x => x.sure), [true, true, true, false, true]);
});
test('heights come off an elevation: floor, sill, window head, door head and eaves', () => {
  const m = mask(900, 520), p = pen(m, 2), y = (mm: number) => 440 - mm / 12; p.line(20, 440, 880, 440); p.line(100, 440, 100, y(3000)); p.line(800, 440, 800, y(3000)); p.line(80, y(3000), 820, y(3000)); p.line(80, y(3000), 450, 40); p.line(820, y(3000), 450, 40);
  for (const x of [150, 300, 620]) { p.box(x, y(2250), x + 80, y(850)); p.line(x + 40, y(2250), x + 40, y(850)); p.line(x, y(1550), x + 80, y(1550)); } p.box(460, y(2100), 540, y(0)); for (let k = 300; k < 3000; k += 420) for (let x = 105; x < 145; x += 20) p.line(x, y(k), x + 12, y(k));
  const h = readHeights(m, 12)!; assert.ok(h); near(h.sill!, 850, 40, 'sill'); near(h.head!, 2250, 40, 'head'); near(h.door!, 2100, 40, 'door'); near(h.top!, 3000, 40, 'eaves'); assert.equal(readHeights(mask(50, 50), 12), null);
});
/** A dashed line. */
const dash = (p: ReturnType<typeof pen>, a: number, b: number, c: number, d: number, on = 12, off = 7) => { const l = Math.hypot(c - a, d - b), x = (c - a) / l, y = (d - b) / l; for (let s = 5; s < l - 4; s += on + off) { const e = Math.min(l - 4, s + on); if (e - s > 4) p.line(a + x * s, b + y * s, a + x * e, b + y * e); } };
const dashRing = (p: ReturnType<typeof pen>, x: number, y: number, r: number) => { const n = Math.round(2 * Math.PI * r / 19); for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI, b = a + 12 / r, m = (a + b) / 2, q = (t: number) => [x + r * Math.cos(t), y + r * Math.sin(t)]; p.line(q(a)[0], q(a)[1], q(m)[0], q(m)[1]); p.line(q(m)[0], q(m)[1], q(b)[0], q(b)[1]); } };
test('hidden hollows: a blind hole, a stepped hole and a hole from below, read from dashed lines', () => {
  // A 100 x 60 x 50 mm block at 4 px a mm. Blind hole 20 across and 30 deep; stepped hole 24 then 12; a hole 16 across from below, dashed in both views.
  const m = mask(1000, 700), p = pen(m, 3), X = (x: number) => 100 + x * 4, Z = (z: number) => 600 - z * 4, Y = (y: number) => 340 - y * 4;
  p.box(X(0), Z(50), X(100), Z(0)); p.box(X(0), Y(60), X(100), Y(0));
  const pair = (c: number, r: number, a: number, b: number) => { dash(p, X(c - r), Z(b), X(c - r), Z(a)); dash(p, X(c + r), Z(b), X(c + r), Z(a)); };
  pair(20, 10, 20, 50); dash(p, X(10), Z(20), X(30), Z(20)); p.ring(X(20), Y(30), 40);
  pair(50, 12, 35, 50); dash(p, X(38), Z(35), X(62), Z(35)); pair(50, 6, 0, 35); p.ring(X(50), Y(30), 48); p.ring(X(50), Y(30), 24);
  pair(80, 8, 0, 25); dash(p, X(72), Z(25), X(88), Z(25)); dashRing(p, X(80), Y(40), 32);
  for (const c of [20, 80]) { let z = Z(54); for (let i = 0; z < Z(-4); i++) { const l = i % 2 ? 5 : 34; p.line(X(c), z, X(c), z + l); z += l + 7; } } // centre lines
  const s = sheetOf(m), v = (b: Box) => viewIn(s, b)!, front = v([70, 370, 530, 630]), top = v([70, 70, 530, 365]); assert.equal(front.hidden.hollows.length, 4, JSON.stringify(front.hidden.hollows.map(h => h.box))); assert.equal(top.hidden.rings.length, 1);
  const ask = { way: 'views' as const, holes: { top: top.view.rooms.filter(r => r.round).map(r => r.id) }, width: 100, thick: 0, name: 'Block' }, r = partFrom({ front, top }, ask), want = Math.PI * (100 * 30 + 144 * 15 + 36 * 35 + 64 * 25), got = modelStats(r.model);
  assert.ok(got.watertight); assert.deepEqual(r.notes, ['4 hidden hollows cut.']);
  const less = partFrom({ front, top }, { ...ask, skip: { front: front.hidden.hollows.map(h => h.id) }, holes: {} }); const whole = modelStats(less.model).volume; near(whole, 300000, 3000); near(whole - got.volume, want, want * 0.06, 'cut away');
  const blank = { ...top, hidden: { ...top.hidden, rings: [] } }; assert.match(partFrom({ front, top: blank }, ask).notes.join(' '), /1 hidden hollow not cut: no other view shows the shape/);
});
test('a section with hatching gives a turned part its bore and its shut-in hollow', () => {
  // A 80 mm sleeve, 100 high, bored 40 to half way, with a shut-in ring-free cavity 30 across lower down. 4 px a mm.
  const m = mask(500, 560), p = pen(m, 2), X = (x: number) => 250 + x * 4, Z = (z: number) => 480 - z * 4, solid = (x: number, y: number) => { const r = Math.abs(x - 250) / 4, z = (480 - y) / 4; return r < 40 && z > 0 && z < 100 && !(r < 20 && z > 50) && !(r < 15 && z > 15 && z < 35); };
  for (let c = -800; c < 900; c += 14) { let from: number[] | null = null; for (let x = 60; x < 440; x += 0.5) { const y = x + c, on = solid(x, y); if (on && !from) from = [x, y]; if (!on && from) { p.line(from[0], from[1], x, y); from = null; } } }
  p.box(X(-40), Z(100), X(40), Z(0)); p.line(X(-20), Z(100), X(-20), Z(50)); p.line(X(20), Z(100), X(20), Z(50)); p.line(X(-20), Z(50), X(20), Z(50)); p.box(X(-15), Z(35), X(15), Z(15));
  const front = viewIn(sheetOf(m), [50, 40, 450, 520])!; assert.ok(front.hidden.section); assert.equal(front.hidden.hollows.length, 2, JSON.stringify(front.hidden.hollows.map(h => h.box)));
  const r = partFrom({ front }, { way: 'round', holes: {}, width: 80, thick: 0, name: 'Sleeve' }), got = modelStats(r.model); assert.ok(got.watertight); near(got.volume, Math.PI * (1600 * 100 - 400 * 50 - 225 * 20), Math.PI * 135500 * 0.03, 'volume');
});
test('a dashed outline drawn in one go, its dashes bent round the corners', async () => {
  const { default: sharp } = await import('sharp'), d = 'stroke-dasharray="14 7"', svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1300" height="900"><rect width="1300" height="900" fill="#fff"/><g fill="none" stroke="#000" stroke-width="4"><rect x="120" y="480" width="480" height="240"/><circle cx="240" cy="600" r="60"/><path d="M420 480V600H520V480" ${d}/><rect x="120" y="120" width="480" height="200"/><path d="M180 120V320M300 120V320" ${d}/><rect x="420" y="170" width="100" height="100"/><rect x="800" y="480" width="200" height="240"/><path d="M800 540H1000M800 660H1000" ${d}/><path d="M850 480V600H950V480" ${d}/></g></svg>`;
  const { data, info } = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), s = inkOf(new Uint8ClampedArray(data), info.width, info.height), front = viewIn(s, [98, 450, 628, 746])!, top = viewIn(s, [98, 94, 628, 343])!, side = viewIn(s, [776, 450, 1025, 746])!;
  if (process.env.SHOW) console.log(JSON.stringify([front, top, side].map(v => [v.view.line, v.hidden.hollows.map(h => h.box.map(Math.round))])));
  assert.equal(front.hidden.hollows.length, 1); assert.equal(side.hidden.hollows.length, 2);
  // 120 x 50 x 60 mm, a 30 mm hole right through and a 25 mm square pocket 30 mm deep. The outline is 4 px thick, which is 2% of the volume.
  for (const views of [{ front, top, side }, { front, top }]) { const r = partFrom(views, { way: 'views', holes: { front: front.view.rooms.filter(q => q.round).map(q => q.id) }, width: 120, thick: 0, name: 'Block' }), got = modelStats(r.model); assert.ok(got.watertight); near(got.volume, 360000 - Math.PI * 225 * 50 - 25 * 25 * 30, 7000, r.notes.join(' ')); }
});
