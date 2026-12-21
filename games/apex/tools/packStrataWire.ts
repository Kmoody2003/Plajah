// games/apex/tools/packStrataWire.ts
//
// Writes the PJS2 wire pack (playkit/world/strata/packCodec.ts) next to the baked Strata pack and records where each tower sits in it.
// Run after every Strata bake (bakeStrataTowers.ts):
//   node node_modules/tsx/dist/cli.mjs games/apex/tools/packStrataWire.ts
// Each tower is checked by unpacking it again: the leaf clusters must match the bake byte for byte, or nothing is written.

import { readFileSync, writeFileSync } from 'node:fs';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { packTower, unpackTower, PJS2_ENCODING } from '../../../playkit/world/strata/packCodec';
import type { StrataManifest } from '../../../playkit/world/strata/types';

const dir = 'games/apex/src/';
const index = JSON.parse(readFileSync(dir + 'ironportStrata.json', 'utf8'));
const bin = readFileSync(dir + 'ironportStrata.bin');
const parts: Buffer[] = [];
let offset = 0;
for (const r of index.records) {
  const m = r.manifest as StrataManifest;
  const raw = new Uint8Array(bin.buffer, bin.byteOffset + r.offset, m.totalBytes);
  const wire = deflateRawSync(packTower(m, raw), { level: 9 });
  const back = unpackTower(m, inflateRawSync(wire));
  for (const c of m.clusters) {
    if (c.childCount) continue;
    if (Buffer.compare(Buffer.from(back.subarray(c.byteOffset, c.byteOffset + c.byteLength)), Buffer.from(raw.subarray(c.byteOffset, c.byteOffset + c.byteLength))) !== 0)
      throw Error(`${r.id}: cluster ${c.id} does not round-trip`);
  }
  r.wire = { offset, bytes: wire.length };
  parts.push(wire);
  offset += wire.length;
  console.log(r.id, m.totalBytes, '->', wire.length, (m.totalBytes / wire.length).toFixed(2) + 'x');
}
index.wire = { encoding: PJS2_ENCODING, totalBytes: offset };
writeFileSync(dir + 'ironportStrata.wire.bin', Buffer.concat(parts));
writeFileSync(dir + 'ironportStrata.json', JSON.stringify(index));
console.log('pack', bin.length, '->', offset, (bin.length / offset).toFixed(2) + 'x');
