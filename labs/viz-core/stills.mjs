// Same moment of a look at different paced sizes, side by side (a detail crop below each). node stills.mjs out.jpg "A|B" "1,.5,.24,.24/4"
import { open, page } from './open.mjs';
import fs from 'node:fs';
const [out, names, sizes = '1,.5,.24,.24/4'] = process.argv.slice(2), b = await open(process.env.GPU || 'dgpu'), p = await page(b, 'live.html');
const rows = []; for (const n of names.split('|')) { const r = []; for (const z of sizes.split(',')) { const [s, k = 1] = z.split('/'); r.push(await p.evaluate(a => window.stillAt(...a), [n, +s, +k])); } rows.push(r); }
const q = await b.newPage({ viewport: { width: 480 * rows[0].length, height: 540 * rows.length } });
await q.setContent(`<style>body{margin:0;background:#000}div{display:flex}i{display:block;width:480px;height:270px;background-size:480px}</style>` + rows.map(r => `<div>${r.map(u => `<i style="background-image:url(${u})"></i>`).join('')}</div><div>${r.map(u => `<i style="background-image:url(${u});background-size:1920px;background-position:-720px -400px"></i>`).join('')}</div>`).join(''));
await q.waitForTimeout(500); fs.writeFileSync(out, await q.screenshot({ type: 'jpeg', quality: 88 })); await b.close();
