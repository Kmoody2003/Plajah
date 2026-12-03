/**
 * buildHead.ts — DEVELOPMENT: lift the head off the kit body and build its detail levels (playkit/head).
 *
 *     npx tsx scripts/avatar/buildHead.ts [maxLevel=3]
 *
 * Reads  D:\Plajah Runtime\avatar\kit\neutral\body.glb
 * Writes D:\Plajah Runtime\avatar\head\head.L<k>.glb (rest shape, for looking at), head.json (counts, edge lengths,
 * what the face shapes cost per level) and jawOpen.L<k>.glb (one face shape brought up from the cage, as a check).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readGlb } from './glbRead';
import { buildHeadLevels, cageDeltas, extractHeadCage, levelStats, upsample, type HeadLevel } from '../../playkit/head/headMesh';
import { smoothNormals } from '../../playkit/head/subdiv';

const RUNTIME = process.env.PLAJAH_RUNTIME ?? 'D:/Plajah Runtime';
const OUT = join(RUNTIME, 'avatar/head');
const maxLevel = +(process.argv[2] ?? 3);

export function staticGlb(position: Float32Array, normal: Float32Array, uv: Float32Array, index: Uint32Array): Uint8Array {
  const parts = [position, normal, uv, index].map((a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  let off = 0; const views = parts.map((p, i) => { const v = { buffer: 0, byteOffset: off, byteLength: p.byteLength, target: i === 3 ? 34963 : 34962 }; off += p.byteLength; return v; });
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < position.length; i++) { mn[i % 3] = Math.min(mn[i % 3], position[i]); mx[i % 3] = Math.max(mx[i % 3], position[i]); }
  const json = { asset: { version: '2.0', generator: 'plajah head' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'head' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3 }] }], buffers: [{ byteLength: off }], bufferViews: views,
    accessors: [{ bufferView: 0, componentType: 5126, count: position.length / 3, type: 'VEC3', min: mn, max: mx }, { bufferView: 1, componentType: 5126, count: normal.length / 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: uv.length / 2, type: 'VEC2' }, { bufferView: 3, componentType: 5125, count: index.length, type: 'SCALAR' }] };
  let js = JSON.stringify(json); while (js.length % 4) js += ' ';
  const jb = new TextEncoder().encode(js), out = new Uint8Array(12 + 8 + jb.length + 8 + off), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, jb.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(jb, 20);
  dv.setUint32(20 + jb.length, off, true); dv.setUint32(24 + jb.length, 0x004e4942, true);
  let o = 28 + jb.length; for (const p of parts) { out.set(p, o); o += p.byteLength; }
  return out;
}

function main() {
const t0 = Date.now();
const glb = readGlb(join(RUNTIME, 'avatar/kit/neutral/body.glb'));
const mesh = glb.json.meshes.find((m: any) => m.primitives[0].attributes._REGION !== undefined), prim = mesh.primitives[0], A = prim.attributes;
const boneNames = glb.json.skins[0].joints.map((n: number) => glb.json.nodes[n].name as string);
const cage = extractHeadCage({
  position: glb.accessor(A.POSITION), index: Uint32Array.from(glb.accessor(prim.indices)), uv: glb.accessor(A.TEXCOORD_0), region: Uint8Array.from(glb.accessor(A._REGION)),
  skinIndex: Uint16Array.from(glb.accessor(A.JOINTS_0)), skinWeight: glb.accessor(A.WEIGHTS_0), boneNames,
});
const levels = buildHeadLevels(cage, maxLevel);
mkdirSync(OUT, { recursive: true });
const names: string[] = mesh.extras?.targetNames ?? [];
// every shape that moves the head, as cage deltas
const shapes = names.map((name, k) => ({ name, d: cageDeltas(cage, glb.accessor(prim.targets[k].POSITION)) }))
  .filter((s) => s.d.some((v) => Math.abs(v) > 1e-6));
const report: any = { source: 'kit/neutral/body.glb', cut: [...cage.pinned].filter(Boolean).length, shapes: shapes.length, levels: [] };
const jaw = shapes.find((s) => s.name === 'jawOpen');
for (const L of levels as HeadLevel[]) {
  const st = levelStats(L);
  writeFileSync(join(OUT, `head.L${L.level}.glb`), staticGlb(L.position, L.normal, L.uv, L.index));
  if (jaw) {
    const d = upsample(L, jaw.d), p = Float32Array.from(L.position, (v, i) => v + d[i]);
    writeFileSync(join(OUT, `jawOpen.L${L.level}.glb`), staticGlb(p, smoothNormals(p, L.index), L.uv, L.index));
  }
  // what a frame costs at this level: the stencil's size (one multiply-add per entry per axis)
  report.levels.push({ ...st, stencilEntries: L.fromCage?.col.length ?? 0, pinned: [...L.pinned].filter(Boolean).length });
  console.log(`L${L.level}: ${st.vertices} vertices, ${st.triangles} triangles, mean edge ${st.meanEdgeMm} mm, stencil ${L.fromCage?.col.length ?? 0} entries`);
}
// time one full-head shape frame at each level (blend on the cage, then one stencil pass)
for (const L of levels) if (L.fromCage) {
  const out = new Float32Array(L.position.length), t = performance.now();
  for (let k = 0; k < 10; k++) upsample(L, cage.position, 3, out);
  report.levels[L.level].upsampleMs = +((performance.now() - t) / 10).toFixed(2);
}
report.buildSeconds = +((Date.now() - t0) / 1000).toFixed(1);
writeFileSync(join(OUT, 'head.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report));
}
if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/avatar/buildHead.ts')) main();
