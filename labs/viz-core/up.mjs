import { open, page } from './open.mjs';
const b = await open(process.argv[2] || 'igpu'), p = await page(b, 'live.html');
for (const n of [0, 1, 3, 5]) console.log(JSON.stringify(await p.evaluate(n => window.upCost(n), n)));
await b.close();
