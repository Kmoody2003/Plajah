// node labs/viz-core/live.mjs [igpu|dgpu] ["A+B+C|D|..."] [secs]   LIVE=0 = without pacing
import { open, page } from './open.mjs';
const [gpu = 'igpu', sets = 'Kanagawa|Composition|Shatter Lattice|Monolith|Kanagawa+Composition+Valley Wind|Kanagawa+COSMIC_NEBULA+Valley Wind+Ink Storm+Lily Water|field|deco-morph', secs = 3] = process.argv.slice(2);
const b = await open(gpu), p = await page(b, 'live.html?live=' + (process.env.LIVE ?? 1));
for (const s of sets.split('|')) { const r = await p.evaluate(([n, t, u]) => window.play(n, t, u), [s ? s.split('+') : [], +secs, +(process.env.SETTLE || 0)]); console.log(`${String(r.fps).padStart(5)} fps  late ${r.late}  worst ${r.worst}  first second ${r.startWorst} ms | ${s} | ${r.pace} | ${r.comp}`); }
await b.close();
