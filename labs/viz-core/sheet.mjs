import { open, page } from './open.mjs'; import fs from 'node:fs';
const [out, names, t = 40, cols = 3, w = 640] = process.argv.slice(2), b = await open('dgpu', '700,460'), p = await page(b, 'stillsPage.html');
if (out === 'broken') console.log((await p.evaluate(() => window.broken())).join('\n'));
else { const r = await p.evaluate(a => window.sheet(...a), [names.split('|'), +t, +cols, +w]); if (r.bad.length) console.log(r.bad.join('\n')); fs.writeFileSync(out, Buffer.from(r.url.split(',')[1], 'base64')); }
await b.close();
