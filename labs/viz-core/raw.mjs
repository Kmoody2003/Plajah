import { open, page } from './open.mjs';
const b = await open(process.argv[2] || 'igpu'), p = await page(b, 'live.html');
for (const n of ['Kanagawa', 'Composition', 'Ink Storm', 'Monolith']) for (const s of [1, .5]) console.log(JSON.stringify(await p.evaluate(([n, s]) => window.raw(n, s), [n, s])));
await b.close();
