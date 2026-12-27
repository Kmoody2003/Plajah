import { open, page } from './open.mjs';
const b = await open(process.argv[2] || 'igpu'), p = await page(b, 'live.html');
for (const s of process.argv[3].split('|')) { console.log('== ' + s); console.log((await p.evaluate(([n, t]) => window.trace(n, t), [s.split('+'), +(process.argv[4] || 15)])).join('\n')); }
await b.close();
