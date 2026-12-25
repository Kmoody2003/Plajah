// The station kit as raw arrays for bake.py: npx tsx tools/subway/export.ts <out dir>
import { writeFileSync, mkdirSync } from 'node:fs';
import { buildSubwayKit, mirrored, type SubwayMat } from '../../src/structures/subwayKit';
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const kit = buildSubwayKit(), meta: { hash: string; rows: number; mats: { name: string; side: string; verts: number; tris: number }[] } = { hash: kit.hash, rows: kit.rows, mats: [] };
for (const name of Object.keys(kit.mats) as SubwayMat[]) for (const side of ['R', 'L']) {
  const m = side === 'R' ? kit.mats[name] : mirrored(name, kit.mats[name]);
  writeFileSync(`${out}/${name}-${side}.pos`, new Float32Array(m.pos)); writeFileSync(`${out}/${name}-${side}.luv`, new Float32Array(m.luv)); writeFileSync(`${out}/${name}-${side}.idx`, new Uint32Array(m.idx));
  meta.mats.push({ name, side, verts: m.pos.length / 3, tris: m.idx.length / 3 });
}
writeFileSync(`${out}/meta.json`, JSON.stringify(meta));
console.log('rows', kit.rows, 'hash', kit.hash, meta.mats.filter((m) => m.side === 'R').map((m) => `${m.name} ${m.verts}v ${m.tris}t`).join(', '));
