// Fair comparison on a busy machine: held at full size, held small, and paced, taken in turn. node ab.mjs igpu "A+B|C" rounds
import { open, page } from './open.mjs';
const [gpu = 'igpu', sets, rounds = 3] = process.argv.slice(2), b = await open(gpu), p = await page(b, 'live.html');
for (const s of sets.split('|')) {
  const n = s.split('+'), out = { full: [], small: [], paced: [] }; let pace;
  await p.evaluate(n => window.play(n, 7, 0), n);
  for (let i = 0; i < +rounds; i++) {
    out.full.push((await p.evaluate(n => window.holdRaw(n, 1), n)).fps); out.small.push((await p.evaluate(n => window.holdRaw(n, .35), n)).fps);
    const r = await p.evaluate(n => window.play(n, 3), n); out.paced.push(r.fps); pace = r.pace;
  }
  console.log(`${s}\n   full ${out.full.join(' ')} | small ${out.small.join(' ')} | PACED ${out.paced.join(' ')} | ${pace}`);
}
await b.close();
