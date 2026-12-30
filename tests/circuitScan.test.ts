import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { DESIGNS } from '../services/elec/designs';
import { netlist, type Circuit } from '../services/elec/circuit';
import { circuitSvg } from '../services/elec/render';
import { compByKind } from '../services/elec/components';
import { labelParts, readCircuit, type Scan } from '../services/elec/scan/read';
import { drawCircuit } from '../services/elec/scan/draw';
import type { Mask } from '../services/drawings/ground';

/** A diagram as a scanner would see it: any size, a little crooked, soft, with specks. */
async function scanOf(svg: string, scale: number, turn = 0, specks = 0): Promise<Mask> {
  svg = svg.replace(/#(ff4d4d|ffd43b|51cf66|4dabf7|f8f9fa)/g, '#1d2433'); // print has no colours
  let img = sharp(Buffer.from(svg), { density: 72 * scale }).flatten({ background: '#fff' }); if (turn) img = sharp(await img.png().toBuffer()).rotate(turn, { background: '#fff' }); const { data, info } = await sharp(await img.png().toBuffer()).greyscale().blur(0.6).raw().toBuffer({ resolveWithObject: true });
  const m: Mask = { w: info.width, h: info.height, on: Uint8Array.from({ length: info.width * info.height }, (_, i) => (data[i * info.channels] < 190 ? 1 : 0)) }; let s = 5; for (let i = 0; i < specks; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; m.on[s % m.on.length] = 1; } return m;
}
/** Which pins are joined, whatever the parts are called: pins of a two-ended part drawn the same both ways may swap. */
const TWIN: Record<string, string> = { gspeaker: 'speaker' }, SAME = ['resistor', 'capacitor', 'inductor', 'switch', 'fuse'];
function compare(want: Circuit, scan: Scan, u: number): string[] {
  const bad: string[] = [], real = want.parts.filter(p => compByKind(p.kind)), b = { x: 0, y: 0 }; const pair = new Map<string, Scan['parts'][number]>(), left = new Set(scan.parts);
  // Lay one over the other where most parts agree.
  let most = -1; for (const p of real) for (const q of scan.parts) { const x = q.c[0] / u - p.x, y = q.c[1] / u - p.y, n = real.filter(r => scan.parts.some(s => s.kind === r.kind && Math.hypot(s.c[0] / u - x - r.x, s.c[1] / u - y - r.y) < 0.5)).length; if (n > most) { most = n; b.x = x; b.y = y; } }
  for (const p of real) { const l = [...left].map(q => ({ q, d: Math.hypot(q.c[0] / u - b.x - p.x, q.c[1] / u - b.y - p.y) })).sort((a, c) => a.d - c.d)[0]; if (!l || l.d > 1.2) { bad.push(`${p.ref || p.kind} not found`); continue; } left.delete(l.q); if (l.q.kind !== (TWIN[p.kind] ?? p.kind)) bad.push(`${p.ref} is a ${p.kind}, read as ${l.q.kind}`); else pair.set(p.id, l.q); }
  for (const q of left) bad.push(`extra ${q.kind} at ${(q.c[0] / u - b.x).toFixed(1)}, ${(q.c[1] / u - b.y).toFixed(1)}`);
  const nl = netlist(want), names = new Map<number, string>(), back = new Map<string, number>(), gnd = new Set(scan.parts.filter(p => p.kind === 'ground').flatMap(p => p.pins.map(x => x.net)).filter(n => n > 0)), key = (n: number) => (gnd.has(n) ? 'gnd' : String(n));
  for (const p of real) { const q = pair.get(p.id); if (!q || p.kind === 'ground') continue; const pins = Object.keys(nl.pinNet[p.id]), a = pins.map(n => nl.pinNet[p.id][n]), r = pins.map(n => { const x = q.pins.find(z => z.name === n)?.net ?? -1; return x < 0 ? `open ${p.ref} ${n}` : key(x); }); if (SAME.includes(p.kind)) { const fits = (o: string[]) => a.every((n, i) => (names.get(n) ?? o[i]) === o[i] && (back.get(o[i]) ?? n) === n); if (!fits(r) && fits([...r].reverse())) r.reverse(); }
    a.forEach((n, i) => { if (nl.members[n].length < 2 && r[i].startsWith('open')) return; if ((names.get(n) ?? r[i]) !== r[i] || (back.get(r[i]) ?? n) !== n) bad.push(`${p.ref} ${pins[i]}: wire ${n} read as ${r[i]}, had ${names.get(n)} / ${back.get(r[i])}`); names.set(n, r[i]); back.set(r[i], n); }); }
  return bad;
}
// The overdrive drawing has labels printed across its diodes, so a few misreadings are allowed there.
const ALLOW: Record<string, number> = { 'overdrive-pedal': 6 };
for (const d of DESIGNS.filter(x => !x.circuit.nets)) test(`scanned: ${d.id}`, async () => {
  const m = await scanOf(circuitSvg(d.circuit).svg, 1.5), t = Date.now(), scan = readCircuit(m), ms = Date.now() - t; const bad = compare(d.circuit, scan, 30); if (process.env.SHOW) console.log(d.id, `${m.w}x${m.h}`, `${ms} ms`, `unit ${scan.unit.toFixed(1)}`, `${scan.parts.length}/${d.circuit.parts.length}`, bad.join(' | '), '\n   ', scan.parts.map(p => `${p.kind}${p.rot}@${(p.c[0]/scan.unit).toFixed(1)},${(p.c[1]/scan.unit).toFixed(1)} u${p.unit.toFixed(1)} ${p.sure.toFixed(2)}`).join('  ')); if (ALLOW[d.id]) assert.ok(bad.length <= ALLOW[d.id], bad.join(' | ')); else assert.deepEqual(bad, []);
  const t2 = Date.now(), again = drawCircuit(scan, scan.parts, d.title); if (process.env.SHOW) console.log('drawn', again.exact, Date.now() - t2, 'ms unit'); assert.ok(again.exact, 'drawn again with the same connections');
});
for (const [how, scale, turn, specks] of [['small and crooked', 1.2, 1.3, 0], ['large, crooked the other way, with specks', 2.4, -2.1, 500]] as const) test(`scanned ${how}`, async () => {
  for (const id of ['555-led-blinker', 'germanium-fuzz']) { const d = DESIGNS.find(x => x.id === id)!, t = Date.now(), scan = readCircuit(await scanOf(circuitSvg(d.circuit).svg, scale, turn, specks)), bad = compare(d.circuit, scan, 20 * scale); if (process.env.SHOW) console.log(id, how, `${Date.now() - t} ms unit`, scan.turn.toFixed(2), bad.join(' | ')); assert.deepEqual(bad, []); }
});
test('names and values beside a part are given to it', async () => {
  const d = DESIGNS.find(x => x.id === 'rc-low-pass')!, scan = readCircuit(await scanOf(circuitSvg(d.circuit).svg, 1.5)), at = (kind: string) => scan.parts.find(p => p.kind === kind)!.box, by = (kind: string, text: string, dx = 0) => ({ text, x: at(kind)[0] + dx, y: at(kind)[1] - 25, w: 30, h: 14 });
  const parts = labelParts(scan.parts, [by('resistor', 'R7'), by('resistor', '4.7kQ', 40), by('capacitor', 'C2'), by('capacitor', '10n', 40), by('capacitor', 'THE', 80)], scan.unit), r = parts.find(p => p.kind === 'resistor')!, c = parts.find(p => p.kind === 'capacitor')!; assert.equal(r.ref, 'R7'); assert.equal(r.value, '4.7k'); assert.equal(c.ref, 'C2'); assert.equal(c.value, '10n');
  const { circuit } = drawCircuit(scan, parts, 'x'); assert.equal(circuit.parts.find(p => p.ref === 'R7')!.params.R, '4.7k'); assert.equal(circuit.parts.find(p => p.ref === 'C2')!.params.C, '10n');
});
