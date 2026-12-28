// The World Compiler's blocks and Playkit's level loader (playkit/world/compiler).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodeBlock, encodeBlock, tableOf } from '../playkit/world/compiler/blockCodec';
import { compileLevel } from '../playkit/world/compiler/compileLevel';
import { LevelLoader, limitsFor, openLevel, type LevelSource } from '../playkit/world/compiler/levelLoader';
import { placeInstances } from '../playkit/world/compiler/placeInstances';
import { buildStreamPack } from '../scripts/games/buildStreamPack';
import { StreamPack } from '../playkit/stream/streamPack';
import { worldKey } from '../scripts/games/worldKey.mjs';

const rows = Array.from({ length: 4000 }, (_, i) => [Math.round(Math.sin(i * 12.9) * 60000) / 10, Math.round(Math.cos(i * 7.7) * 60000) / 10, i % 2, Math.sin(i) * 0.5 + 0.5, i]);
const names = ['x', 'z', 'conifer', 'k', 'id'];
const level = () => compileLevel({ gameId: 'g', level: 'l', key: 'k1', inputs: [], cellSize: 1000 }, { woods: { tables: { trees: { names, rows } }, info: { kinds: ['a'] } } });
const source = (files: Map<string, Uint8Array>, log: string[] = [], bad = ''): LevelSource => ({ get: async (p) => { log.push(p); const f = files.get(p); if (!f || p.includes(bad || '\0')) throw new Error('gone'); return f; } });
const settle = async (l: LevelLoader, until: () => boolean, ms = 1) => { for (let i = 0; i < 5000 && !until(); i++) { l.step(ms); await new Promise((r) => setImmediate(r)); } assert.ok(until(), 'never settled'); };

test('every value comes back bit for bit, whatever kind of number it is', () => {
  const cols = { tenth: [2718.4, -2699.1, 0, 0.1], whole: [5, -7, 1e8, 3], odd: [Math.PI, 1 / 3, -1e-300, 1e300], single: [Math.fround(0.3), Math.fround(-9.87), 0, 1e30].map(Math.fround), minusZero: [-0, 1, 2, 3], notNumbers: [NaN, Infinity, -Infinity, 1] };
  const back = decodeBlock(encodeBlock({ t: { count: 4, columns: cols }, none: { count: 0, columns: { a: [] } } }));
  for (const [n, c] of Object.entries(cols)) c.forEach((v, i) => assert.ok(Object.is(back.t.columns[n][i], v), `${n}[${i}] ${v} came back ${back.t.columns[n][i]}`));
  assert.equal(back.none.count, 0);
});
test('a block that is cut short or is something else is refused', () => {
  const b = encodeBlock({ t: tableOf(rows, names) }); assert.throws(() => decodeBlock(b.subarray(0, b.length - 5)), /cut short/); assert.throws(() => decodeBlock(new Uint8Array(40)), /not a world block/);
});
test('the pack holds every row exactly once, through the real stream pack', async () => {
  const { pointer, pack } = buildStreamPack({ gameId: 'g', files: level().files, bootGlobs: ['world/**/level.json'] });
  const sp = new StreamPack(pointer, 'https://x/stream.json', { background: false, fetch: async (_u, init) => { const m = /bytes=(\d+)-(\d+)/.exec(new Headers(init?.headers).get('range') ?? '')!; return new Response(pack.slice(Number(m[1]), Number(m[2]) + 1), { status: 206, headers: { 'Content-Range': `bytes ${m[1]}-${m[2]}/${pack.length}` } }); } });
  const m = (await openLevel(sp, { gameId: 'g', level: 'l', key: 'k1' }))!; const seen = new Set<number>();
  const l = new LevelLoader(sp, m, [{ name: 'woods', apply: (_c, o) => { const c = o.block.trees.columns; for (let i = 0; i < o.block.trees.count; i++) { const r = rows[c.id[i]]; assert.ok(!seen.has(c.id[i])); seen.add(c.id[i]); names.forEach((n, k) => assert.equal(c[n][i], r[k])); } } }], undefined, { worker: false });
  l.update(0, 0); await settle(l, () => l.idle); assert.equal(seen.size, rows.length); assert.equal(l.failed.length, 0);
});
test('a level made from other data is refused', async () => { assert.equal(await openLevel(source(level().files), { gameId: 'g', level: 'l', key: 'other' }), null); assert.equal(await openLevel(null, { gameId: 'g', level: 'l', key: 'k1' }), null); });
test('nearest cells come first, and only those a small device can hold', async () => {
  const { manifest, files } = level(), order: number[] = [], l = new LevelLoader(source(files), manifest, [{ name: 'woods', apply: (c) => { order.push(Math.hypot(Math.max(0, Math.abs(c.x - 3000) - 500), Math.max(0, Math.abs(c.z) - 500))); } }], { ...limitsFor({ headset: true }), ahead: 1 }, { worker: false });
  l.update(3000, 0); await settle(l, () => l.idle); assert.ok(order.length > 4 && order.length < Object.keys(manifest.layers.woods.cells).length); assert.ok(Math.max(...order) <= 1600); order.slice(1).forEach((d, i) => assert.ok(d >= order[i], order.join()));
});
test('work stops inside the frame and goes on in the next one', async () => {
  const { manifest, files } = level(); let steps = 0; const l = new LevelLoader(source(files), manifest, [{ name: 'woods', *apply() { for (let i = 0; i < 5; i++) { steps++; const t = performance.now(); while (performance.now() - t < 2) { /* a step of 2 ms */ } yield; } } }], undefined, { worker: false });
  l.update(0, 0); await new Promise((r) => setTimeout(r, 20)); const before = steps; l.step(1); assert.equal(steps - before, 1); l.step(5); assert.ok(steps - before <= 5); l.dispose();
});
test('near() waits for the place asked for, wherever the player is, and a lost cell does not hold it', async () => {
  const { manifest, files } = level(), l = new LevelLoader(source(files, [], '/4,4.pjwb'), manifest, [{ name: 'woods', apply: () => undefined }], { reach: 500, keep: Infinity, ahead: 2 }, { worker: false });
  l.update(-5000, -5000); let there = false; void l.near(4500, 4500, 600).then(() => { there = true; }); const warn = console.warn; console.warn = () => undefined; await settle(l, () => there); console.warn = warn; assert.equal(l.failed.length, 1);
});
test('cells far behind are taken down and come back', async () => {
  const { manifest, files } = level(), up = new Set<string>(), l = new LevelLoader(source(files), manifest, [{ name: 'woods', apply: (c) => { assert.ok(!up.has(c.id)); up.add(c.id); }, drop: (c) => { up.delete(c.id); } }], { reach: 1000, keep: 2000, ahead: 4 }, { worker: false });
  l.update(0, 0, 0); await settle(l, () => l.idle); const first = [...up]; l.update(5500, 5500, 9e6); await settle(l, () => l.idle && !up.has('0,0')); l.update(0, 0, 18e6); await settle(l, () => l.idle && first.every((c) => up.has(c)));
});
test('copies stand where the table says, inside their sphere', () => {
  const t = tableOf([[10, 20, 5, 8, 0], [-30, 4, 6, 12, 1], [1, 2, 3, 4, 0]], ['x', 'z', 'y', 'h', 'kind']), p = placeInstances(t, { table: 't', aspect: [0.5, 1], yScale: 1, sink: 0.04, turn: { a: 7.3, b: 3.1, m: 6.283 }, tone: { a: 13.1, b: 5.7, m: 1, low: 0.8, span: 0.3 } });
  assert.deepEqual(p.map((g) => g.count), [2, 1]); const m = p[0].matrices; assert.equal(m[12], 10); assert.equal(m[14], 20); assert.ok(Math.abs(m[13] - (5 - 0.32)) < 1e-6); assert.ok(Math.abs(Math.hypot(m[0], m[2]) - 4) < 1e-5); assert.equal(m[5], 8);
  for (const g of p) for (let i = 0; i < g.count; i++) assert.ok(Math.hypot(...[0, 1, 2].map((d) => g.matrices[i * 16 + 12 + d] - g.centre[d])) <= g.radius);
});
test("Apex's compiled level fits the map data beside it", { skip: !fs.existsSync('public/games/apex/world/level.json') }, () => {
  const m = JSON.parse(fs.readFileSync('public/games/apex/world/level.json', 'utf8')); assert.equal(m.key, worldKey('public', m.inputs), 'the map data changed: run npm run compile:apex-world'); assert.ok(fs.existsSync('public/games/apex/world/' + JSON.parse(fs.readFileSync('public/games/apex/world/stream.json', 'utf8')).pack));
});
