// extents of named meshes in a height band of the baked GLB: node glbslice.mjs file y0 y1 [nameRegex]
import fs from 'node:fs';
const [file, y0, y1, re] = [process.argv[2], +process.argv[3], +process.argv[4], new RegExp(process.argv[5] ?? '.')];
const b = fs.readFileSync(file); const len = b.readUInt32LE(12); const j = JSON.parse(b.slice(20, 20 + len).toString()); const bin = 20 + len + 8;
for (const n of j.nodes) {
  if (n.mesh === undefined || !re.test(n.name)) continue;
  const a = j.accessors[j.meshes[n.mesh].primitives[0].attributes.POSITION], v = j.bufferViews[a.bufferView];
  const f = new Float32Array(b.buffer.slice(b.byteOffset + bin + (v.byteOffset || 0) + (a.byteOffset || 0)).slice(0, a.count * 12));
  let xm = 0, zf = -9, zb = 9, k = 0;
  for (let i = 0; i < a.count; i++) { const y = f[i * 3 + 1]; if (y < y0 || y > y1) continue; k++; xm = Math.max(xm, Math.abs(f[i * 3])); zf = Math.max(zf, f[i * 3 + 2]); zb = Math.min(zb, f[i * 3 + 2]); }
  if (k) console.log(n.name.padEnd(30), 'n', k, 'x±', xm.toFixed(3), 'z', zb.toFixed(3), '..', zf.toFixed(3));
}
