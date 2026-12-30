import test from 'node:test'; import assert from 'node:assert/strict';
import { GroundMarks, pressAt, shapeOf, SLOTS, SQUARE, type MarkJob, type Stroke } from '../playkit/world/ground/marks';
import { bakeGround, half, mipsOf, sampleHeight, TILE_TEXELS } from '../playkit/world/ground/bake';
import { LandWindow, STEP, WINDOW } from '../playkit/world/ground/landWindow';
import { ringGrid } from '../playkit/world/ground/threeLayer';
import { packGrounds, unpackGrounds } from '../playkit/world/ground/tiles';
import { GROUND_TIERS, groundTierFor, MUD, SNOW } from '../playkit/world/ground/recipes';

const mark = (x: number, z: number, born = 0, o: Partial<Stroke> = {}): Stroke => ({ ax: x, az: z, bx: x + 0.2, bz: z, half: 0.05, depth: 0.1, rim: 0.03, wall: 0.03, kind: 2, phase: 0, born, ...o });
/** the sheet as the card would hold it at one point: keep, then the deepest stroke */
const paint = (held: Map<string, number>, jobs: MarkJob[], x: number, z: number): void => { for (const j of jobs) { if (j.cx !== Math.floor(x / SQUARE) || j.cz !== Math.floor(z / SQUARE)) continue; let d = (held.get('d') ?? 0) * j.keep; for (const { s, scale } of j.strokes) d = Math.max(d, pressAt(s, x, z)[0] * scale); held.set('d', d); } };

test('a mark is deepest in the middle, has a raised rim and ends', () => {
  const s = mark(0, 0); assert.ok(Math.abs(pressAt(s, 0.1, 0)[0] - 0.1) < 1e-9); const [p, r] = pressAt(s, 0.1, 0.085); assert.ok(p < 0.001 && r > 0.02); assert.deepEqual(pressAt(s, 0.1, 0.4), [0, 0]); assert.ok(shapeOf(0.1, 0.03) < -0.09 && shapeOf(0, 0.03) > 0.02);
});
test('a mark across an edge is in every square it touches', () => {
  const m = new GroundMarks(); m.stroke(mark(3.9, 1)); const jobs = m.jobs(4, 1, 0); assert.deepEqual(jobs.map((j) => j.cx).sort(), [0, 1]); assert.ok(m.at(3.95, 1, 0).press > 0.09 && m.at(4.05, 1, 0).press > 0.09);
});
test('fading what is drawn equals drawing what has faded', () => {
  const m = new GroundMarks(10), held = new Map<string, number>(); m.stroke(mark(1, 1, 0)); paint(held, m.jobs(1, 1, 0), 1.1, 1); m.stroke(mark(1, 1, 4, { depth: 0.05 })); paint(held, m.jobs(1, 1, 4), 1.1, 1);
  let now = 4; for (let i = 0; i < 600; i++) paint(held, m.jobs(1, 1, now += 0.02), 1.1, 1);
  const told = m.at(1.1, 1, now).press; assert.ok(told > 0.01 && told < 0.05); assert.ok(Math.abs(told - held.get('d')!) / told < 0.12, `${told} ${held.get('d')}`);   // a square catches up about once a second
});
test('marks fade away and give their square back', () => { const m = new GroundMarks(1); m.stroke(mark(1, 1)); m.jobs(1, 1, 0); let now = 0; for (let i = 0; i < 2000; i++) m.jobs(1, 1, now += 0.02); assert.equal(m.at(1.1, 1, now).press, 0); assert.equal(m.stats.squares, 0); });
test('a square given up far away comes back whole', () => {
  const m = new GroundMarks(); m.stroke(mark(1, 1)); m.stroke(mark(2, 2)); m.jobs(1, 1, 0, 999); for (let i = 0; i < SLOTS + 40; i++) m.stroke(mark(400 + (i % 20) * 4 + 1, Math.floor(i / 20) * 4 + 1));
  m.jobs(440, 24, 1, 999); assert.equal(m.slotOf(0, 0), -1); assert.ok(m.at(1.1, 1, 1).press > 0.09, 'the game still knows'); const back = m.jobs(1, 1, 2, 999).find((j) => j.cx === 0 && j.cz === 0); assert.equal(back?.strokes.length, 2); assert.equal(back?.keep, 0);
});
test('too many strokes for one frame wait, and none are lost', () => {
  const m = new GroundMarks(); for (let i = 0; i < 30; i++) for (let k = 0; k < 10; k++) m.stroke(mark(i * 4 + 1 + k * 0.1, 1)); let n = 0, frames = 0; for (; frames < 50; frames++) { const j = m.jobs(50, 1, frames, 999, 200, 50); const c = j.reduce((a, b) => a + b.strokes.length, 0); assert.ok(c <= 50); n += c; if (!c) break; } assert.equal(n, 300);
});
test('tiles repeat without a seam, and their small levels keep the average', () => {
  for (const r of [SNOW, MUD]) { const b = bakeGround(r).large, n = TILE_TEXELS; let inside = 0, seam = 0; for (let y = 0; y < n; y++) { seam = Math.max(seam, Math.abs(b.height[y * n] - b.height[y * n + n - 1])); inside = Math.max(inside, Math.abs(b.height[y * n + 200] - b.height[y * n + 201])); } assert.ok(seam < inside * 2.5 + 0.002, `${r.key} ${seam} ${inside}`);
    const m = mipsOf(b); assert.equal(m.at(-1)!.size, 1); assert.ok(Math.abs(m.at(-1)!.height[0]) < 1e-4); assert.ok(Math.abs(sampleHeight(b, 1, 2) - sampleHeight(b, 1 + b.metres, 2 - b.metres)) < 1e-5); }
});
test('half floats', () => { assert.equal(half(1), 0x3c00); assert.equal(half(-2), 0xc000); assert.equal(half(0), 0); assert.equal(half(0.5), 0x3800); });
test('every device class has a tier, and a ring always divides', () => { for (const s of ['desktop-discrete', 'desktop-igpu', 'mobile-mid', 'mobile-low', 'software', 'apple-silicon', 'console-xbox-one']) assert.ok(groundTierFor(s)); for (const t of Object.values(GROUND_TIERS)) assert.equal(t.cells % 32, 0); });
test('tiles come back from their file as they went in', () => { const g = bakeGround(SNOW), [b] = unpackGrounds(packGrounds([g])); for (const k of ['large', 'small'] as const) { let off = 0; for (let i = 0; i < g[k].height.length; i++) off = Math.max(off, Math.abs(g[k].height[i] - b[k].height[i])); assert.ok(off < g[k].half / 30000); assert.ok(Math.abs(g[k].steep - b[k].steep) < 1e-6); } assert.throws(() => unpackGrounds(new Uint8Array(20))); });

test('the land window holds the same land after walking as when filled afresh', () => {
  (globalThis as any).GPUTextureUsage ??= { TEXTURE_BINDING: 4, COPY_DST: 2, COPY_SRC: 1, RENDER_ATTACHMENT: 16 };
  const made: Uint16Array[] = [], device: any = { createTexture: () => { const t: any = { data: new Uint16Array(WINDOW * WINDOW * 4), destroy() {} }; made.push(t.data); return t; },
    queue: { writeTexture: (to: any, d: Uint16Array, l: any, [w, h]: number[]) => { const [u, v] = to.origin; assert.ok(u + w <= WINDOW && v + h <= WINDOW); for (let j = 0; j < h; j++) for (let i = 0; i < w * 4; i++) to.texture.data[((v + j) * WINDOW + u) * 4 + i] = d[(l.offset + j * l.bytesPerRow) / 2 + i]; } } };
  const under = (x: number, z: number, o: Float32Array): void => { o.fill(0); o[0] = Math.sin(x * 0.3) * 3 + z * 0.05; o[3] = Math.abs(Math.sin(x)); o[4] = Math.abs(Math.cos(z)); o[5] = -0.01; };
  const walked = new LandWindow(device, under), fresh = new LandWindow(device, under); for (let i = 0; i < 40; i++) walked.update(-3, 5, 0.1); assert.equal(walked.ready, 1);
  for (let i = 0; i < 90; i++) walked.update(-3 + i * 0.31, 5 - i * 0.47, 0.02); const x = -3 + 89 * 0.31, z = 5 - 89 * 0.47; for (let i = 0; i < 40; i++) fresh.update(x, z, 0.1);
  assert.deepEqual(made[0], made[2]); assert.deepEqual(made[1], made[3]); walked.update(x + 500, z, 0.02); assert.equal(walked.ready, 0); assert.ok(STEP > 0);
});
test('rings of the grid close without a gap once their edges have slid', () => {
  const g = ringGrid(0.12), c = g.attributes.corner.array, r = g.attributes.ring.array, ix = g.index!.array, seen = new Map<string, number>(); let area = 0;
  const at = (i: number): [number, number] => { const x = c[i * 4], z = c[i * 4 + 1], k = Math.max(Math.abs(x), Math.abs(z)) >= r[i * 2] - 1e-6 ? 1 : 0; return [x - c[i * 4 + 2] * k, z - c[i * 4 + 3] * k]; };
  for (let i = 0; i < ix.length; i += 3) { const [a, b, d] = [at(ix[i]), at(ix[i + 1]), at(ix[i + 2])], s = ((d[0] - a[0]) * (b[1] - a[1]) - (d[1] - a[1]) * (b[0] - a[0])) / 2; assert.ok(s >= -1e-6, 'faces up ' + s); area += s; for (const [p, q] of [[a, b], [b, d], [d, a]]) { const P = p.map((v) => v.toFixed(3)).join(), Q = q.map((v) => v.toFixed(3)).join(); if (P !== Q) { seen.set(P + '|' + Q, (seen.get(P + '|' + Q) ?? 0) + 1); } } }
  let open = 0; for (const [k] of seen) { const [p, q] = k.split('|'), [x, z] = p.split(',').map(Number); if (!seen.has(q + '|' + p) && Math.hypot(x, z) < 28) open++; } assert.equal(open, 0); assert.ok(area > 2500);
});
