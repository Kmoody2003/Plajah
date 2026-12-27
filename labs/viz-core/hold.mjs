import { open, page } from './open.mjs';
const b = await open(process.argv[2] || 'igpu'), p = await page(b, 'live.html'), three = ['Kanagawa', 'Composition', 'Valley Wind'];
for (const a of [[three, .24, true], [three, .24, false], [three, .5, false], [three, 1, false], [['Kanagawa'], .24, false], [['Composition'], .24, false], [['Valley Wind'], .24, false], [three, .24, false]]) console.log(await p.evaluate(a => window.hold(...a), a));
await b.close();
