import { open, page } from './open.mjs'; import fs from 'node:fs';
const b = await open(process.argv[2] || 'igpu', '1400,900'), p = await page(b, 'gallery.html?set=' + (process.argv[4] || '')); console.log((await p.evaluate(s => window.tour(s), +(process.argv[3] || 12))).join('\n'));
if (process.argv[5]) { await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(2500); fs.writeFileSync(process.argv[5], await p.screenshot({ type: 'jpeg', quality: 80 })); } await b.close();
