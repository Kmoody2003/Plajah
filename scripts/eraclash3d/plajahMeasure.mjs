// The numbers of plajahCompare.mjs again from pictures already saved: node scripts/eraclash3d/plajahMeasure.mjs <outDir>
import sharp from 'sharp'; import fs from 'node:fs';
const dir = process.argv[2], raw = (i, h) => sharp(`${dir}/${i}-${h}.png`).removeAlpha().raw().toBuffer();
for (let i = 0; fs.existsSync(`${dir}/${i}-three.png`); i++) {
  const [A, B, C, H] = await Promise.all(['three', 'plajah', 'again', 'without'].map((h) => raw(i, h)));
  let n = 0, ab = 0, ac = 0, big = 0; const s = [0, 0, 0], d = (X, Y, p) => (Math.abs(X[p] - Y[p]) + Math.abs(X[p + 1] - Y[p + 1]) + Math.abs(X[p + 2] - Y[p + 2])) / 3, all = [];
  for (let p = 0; p < A.length; p += 3) { if (d(A, H, p) < 8 || d(A, C, p) > 3) continue; const e = d(A, B, p); n++; ab += e; ac += d(A, C, p); all.push(e); if (e > 12) big++; for (let k = 0; k < 3; k++) s[k] += B[p + k] - A[p + k]; }
  all.sort((x, y) => x - y);
  console.log(`view ${i}: ${n} pixels · mean ${(ab / n).toFixed(2)}/255 (three from itself ${(ac / n).toFixed(2)}) · median ${all[n >> 1]?.toFixed(2)} · 95% under ${all[Math.floor(n * 0.95)]?.toFixed(2)} · over 12: ${(100 * big / n).toFixed(2)}% · signed ${s.map((x) => (x / n).toFixed(2))}`);
}
