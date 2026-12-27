// The landscape trees: node labs/viz-core/makeTrees.mjs -> public/visualizers/landscapes/tree-<name>-{c,n}.webp
import sharp from 'sharp'; import { open, page } from './open.mjs';
const b = await open('dgpu', '700,460'), p = await page(b, 'trees.html');
const bleed = async (png) => {                 // colour runs out under the clear pixels, so smaller copies keep clean edges
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), { width: w, height: h } = info;
  let rgb = sharp(data, { raw: info }); const pre = Buffer.alloc(w * h * 4); for (let i = 0; i < w * h; i++) { const a = data[i * 4 + 3]; for (let c = 0; c < 3; c++) pre[i * 4 + c] = data[i * 4 + c] * a / 255; pre[i * 4 + 3] = a; } void rgb;
  const out = Buffer.from(data); for (const s of [2, 6, 20, 80]) { const q = await Promise.all([sharp(pre, { raw: info }).removeAlpha().blur(s).raw().toBuffer(), sharp(pre, { raw: info }).extractChannel(3).blur(s).raw().toBuffer()]); for (let i = 0; i < w * h; i++) { const a = q[1][i]; if (data[i * 4 + 3] < 128 && a > 3 && !out[i * 4 + 3 + 0 * s]) { for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.min(255, q[0][i * 3 + c] * 255 / a); out[i * 4 + 3] = 1; } } }
  for (let i = 0; i < w * h; i++) out[i * 4 + 3] = data[i * 4 + 3]; return { out, info };
};
for (const n of process.argv[2]?.split(',') ?? ['fir', 'spruce', 'birch', 'oak']) {
  const { note, sheets } = await p.evaluate(x => window.tree(x), n); console.log(note);
  const [c, m] = await Promise.all(sheets.map(s => bleed(Buffer.from(s.split(',')[1], 'base64'))));
  await sharp(c.out, { raw: c.info }).webp({ quality: 86, alphaQuality: 90, exact: true }).toFile(`public/visualizers/landscapes/tree-${n}-c.webp`);
  await sharp(m.out, { raw: m.info }).removeAlpha().webp({ quality: 82 }).toFile(`public/visualizers/landscapes/tree-${n}-n.webp`);
  if (process.argv[3]) await sharp(`public/visualizers/landscapes/tree-${n}-c.webp`).flatten({ background: '#9ab' }).resize(1024).jpeg().toFile(`${process.argv[3]}/tree-${n}.jpg`);
}
await b.close();
