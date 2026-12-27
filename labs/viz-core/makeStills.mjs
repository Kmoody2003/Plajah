// The gallery pictures: node labs/viz-core/makeStills.mjs still|flux [from] [count]   then: ... list
import fs from 'node:fs';
const DIR = 'public/viz-stills', [what, from = 0, count = 1e9] = process.argv.slice(2); fs.mkdirSync(DIR, { recursive: true });
if (what !== 'list') {
  const { open, page } = await import('./open.mjs'), b = await open('dgpu', '700,460'), step = what === 'flux' ? 6 : 30, t0 = Date.now(); let p = await page(b, 'stillsPage.html');
  const total = (await p.evaluate(() => window.count))[what], end = Math.min(total, +from + +count);
  // MISSING=1: only looks without a picture yet.
  const keys = await p.evaluate(w => window.keys[w], what), todo = [...keys.keys()].slice(+from, end).filter(i => !process.env.MISSING || !fs.existsSync(`${DIR}/${keys[i].replace(':', '_')}.webp`));
  for (let i = 0; i < todo.length; i += step) {
    const { r, bad } = await p.evaluate(([f, a]) => window[f](a), [what === 'flux' ? 'strips' : 'stills', todo.slice(i, i + step)]);
    for (const [k, u] of r) fs.writeFileSync(`${DIR}/${k.replace(':', '_')}.webp`, Buffer.from(u.split(',')[1], 'base64'));
    console.log(`${i}+${r.length} of ${todo.length}${bad.length ? '  no picture: ' + bad.join(', ') : ''}  ${Math.round((Date.now() - t0) / 1000)}s`);
    await p.close(); if (i + step < todo.length) p = await page(b, 'stillsPage.html');
  }
  await b.close();
} else {
  const { default: sharp } = await import('sharp');
  const all = fs.readdirSync(DIR).filter(f => f.endsWith('.webp') && !f.startsWith('sheet')).map(f => f.slice(0, -5)).sort(), q = v => JSON.stringify(v.join(' '));
  fs.writeFileSync('components/plajahPixels/ui/vizStillsList.ts', `// Written by labs/viz-core/makeStills.mjs list\nexport const STILLS = ${q(all.filter(k => !k.startsWith('f-')))};\nexport const STRIPS = ${q(all.filter(k => k.startsWith('f-')))};\n`);
  console.log(all.length, 'pictures', Math.round(all.reduce((a, k) => a + fs.statSync(`${DIR}/${k}.webp`).size, 0) / 1024), 'KB');
  // The galleries draw from sheets of 100 (tile size), in list order: a handful of loads fills the whole library.
  const stills = all.filter(k => !k.startsWith('f-')); let kb = 0;
  for (const f of fs.readdirSync(DIR)) if (f.startsWith('sheet')) fs.unlinkSync(`${DIR}/${f}`);
  for (let s = 0; s * 100 < stills.length; s++) {
    const cells = await Promise.all(stills.slice(s * 100, s * 100 + 100).map(async (k, i) => ({ input: await sharp(`${DIR}/${k}.webp`).resize(192, 108).toBuffer(), left: (i % 10) * 192, top: Math.floor(i / 10) * 108 })));
    kb += (await sharp({ create: { width: 1920, height: 1080, channels: 3, background: '#000' } }).composite(cells).webp({ quality: 84 }).toFile(`${DIR}/sheet${s}.webp`)).size / 1024;
  }
  const { createHash } = await import('node:crypto'), h = createHash('sha1'); for (const f of fs.readdirSync(DIR).sort()) if (f.startsWith('sheet')) h.update(fs.readFileSync(`${DIR}/${f}`));
  fs.appendFileSync('components/plajahPixels/ui/vizStillsList.ts', `export const SHEETS = '${h.digest('hex').slice(0, 8)}';\n`);
  console.log('sheets', Math.round(kb), 'KB');
}
