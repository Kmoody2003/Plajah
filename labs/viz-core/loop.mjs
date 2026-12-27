// node labs/viz-core/loop.mjs [igpu|dgpu] "A+B+C+D+E"   the same stack live and as beat loops
import { open, page } from './open.mjs';
const [gpu = 'igpu', set = 'Kanagawa+COSMIC_NEBULA+Valley Wind+Ink Storm+Lily Water'] = process.argv.slice(2), b = await open(gpu), p = await page(b, 'live.html');
console.log('pack', JSON.stringify(await p.evaluate(() => window.packTest())));
console.log('live', JSON.stringify(await p.evaluate(n => window.play(n, 3, 2), set.split('+'))));
console.log('caught', JSON.stringify(await p.evaluate(() => window.loop(true))));
console.log('loops', JSON.stringify(await p.evaluate(n => window.play(n, 3), set.split('+'))));
await b.close();
