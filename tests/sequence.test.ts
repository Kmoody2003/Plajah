import assert from 'node:assert/strict';
import test from 'node:test';
import { cuts, find, frames, gc, melt, parseText, pieces, place, readAb1, reverse, toFasta, translate } from '../services/museion/sequence';

test('FASTA, FASTQ, GenBank and bare letters', () => {
  const f = parseText('>one first gene\nacgt\nACGN\n>two\nMKVLATTLE*\n'); assert.deepEqual(f.map(x => [x.name, x.about, x.kind, x.text]), [['one', 'first gene', 'DNA', 'ACGTACGN'], ['two', undefined, 'PROTEIN', 'MKVLATTLE*']]); assert.equal(parseText(toFasta(f))[1].text, 'MKVLATTLE*');
  const q = parseText('@r1 x\nACGT\n+\nII5!\n')[0]; assert.deepEqual(q.quality, [40, 40, 20, 0]); assert.equal(parseText('acg uac gua')[0].kind, 'RNA'); assert.throws(() => parseText('{"a": 1}'), /No sequence/);
  const g = parseText(`LOCUS       pTest        30 bp    DNA     circular SYN 01-JAN-2026\nDEFINITION  A small ring\n            for tests.\nFEATURES             Location/Qualifiers\n     source          1..30\n     CDS             complement(join(4..9,\n                     15..20))\n                     /gene="abc"\n                     /product="A thing"\n     promoter        <1..3\n                     /label="P1"\nORIGIN\n        1 gaattcaaaa cccccggggg ttttgaattc\n//\n`)[0];
  assert.equal(g.text.length, 30); assert.equal(g.circular, true); assert.equal(g.about, 'A small ring for tests'); assert.deepEqual(g.features.map(x => [x.name, x.type, x.back, x.parts]), [['abc', 'CDS', true, [[4, 9], [15, 20]]], ['P1', 'promoter', false, [[1, 3]]]]); assert.deepEqual(place('J00194.1:100..202').parts, []);
});
test('strands, translation and reading frames', () => {
  assert.equal(reverse('AACGTN'), 'NACGTT'); assert.equal(translate('ATGGCCTAA'), 'MA*'); assert.equal(gc('GGCCAATT'), 0.5); const gene = `ATG${'GCT'.repeat(5)}TAA`;
  assert.deepEqual(frames(`CC${gene}C`, 5).map(x => [x.from, x.to, x.back, x.protein]), [[3, 23, false, 'MAAAAA']]); const r = reverse(`CC${gene}C`), b = frames(r, 5)[0]; assert.equal(b.back, true); assert.equal(translate(reverse(r.slice(b.from - 1, b.to))), 'MAAAAA*');
});
test('cutting, fragments, finding and primers', () => {
  const s = 'AAAGAATTCAAAAAAGAATTCAA'; assert.deepEqual(cuts(s).find(x => x.name === 'EcoRI')!.at, [4, 16]); assert.deepEqual(pieces(s.length, [4, 16]), [12, 7, 4]); assert.deepEqual(pieces(s.length, [4, 16], true), [12, 11]); assert.deepEqual(cuts('TTCAAAAGAA', true).find(x => x.name === 'EcoRI')!.at, [8]);
  assert.deepEqual(find('AAGGTTAACC', 'GGTT'), [{ at: 3, back: false }, { at: 7, back: true }]); assert.deepEqual(find('ACGTACGA', 'ACGW').map(x => [x.at, x.back]), [[1, false], [1, true], [5, false]]); assert.equal(melt('ATGC'), 12); assert.ok(Math.abs(melt('AGCGGATAACAATTTCACACAGGA') - 49.7) < 1.5);
});
test('an AB1 trace gives its letters, certainty and curves', () => {
  const tags: [string, number, number, number, number[]][] = [['PBAS', 2, 2, 1, [65, 67, 71, 84]], ['PCON', 2, 2, 1, [30, 40, 50, 9]], ['PLOC', 2, 4, 2, [2, 5, 8, 11]], ['FWO_', 1, 2, 1, [...'GATC'].map(c => c.charCodeAt(0))], ['SMPL', 1, 18, 1, [3, 97, 98, 49]], ...[9, 10, 11, 12].map(n => ['DATA', n, 4, 2, Array.from({ length: 14 }, (_, i) => n * 10 + i)] as [string, number, number, number, number[]])];
  const b = new ArrayBuffer(2000), v = new DataView(b), w = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0))); w(0, 'ABIF'); v.setInt16(4, 101); let data = 128; const dir = 1200; v.setInt32(18, tags.length); v.setInt32(26, dir);
  tags.forEach(([n, k, t, z, d], i) => { const e = dir + i * 28, bytes = d.length * z; w(e, n); v.setInt32(e + 4, k); v.setInt16(e + 8, t); v.setInt16(e + 10, z); v.setInt32(e + 12, d.length); v.setInt32(e + 16, bytes); const at = bytes <= 4 ? e + 20 : data; if (bytes > 4) { v.setInt32(e + 20, data); data += bytes; } d.forEach((x, j) => (z === 1 ? v.setUint8(at + j, x) : v.setInt16(at + j * 2, x))); });
  const s = readAb1(b); assert.equal(s.text, 'ACGT'); assert.equal(s.name, 'ab1'); assert.deepEqual(s.quality, [30, 40, 50, 9]); assert.deepEqual(s.trace!.peaks, [2, 5, 8, 11]); assert.equal(s.trace!.lines.G[0], 90); assert.equal(s.trace!.lines.C[0], 120); assert.throws(() => readAb1(new ArrayBuffer(200)), /not a sequencing/);
});
