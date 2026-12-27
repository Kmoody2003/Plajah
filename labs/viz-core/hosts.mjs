// node labs/viz-core/hosts.mjs stage|chora|fabula igpu|dgpu outDir [first] [count]
import { open, page } from './open.mjs';
const [host = 'stage', gpu = 'igpu', out = '.', from = 0, count = 99] = process.argv.slice(2), b = await open(gpu, '1500,950'), p = await page(b, 'hosts.html?host=' + host);
const looks = [...(await p.evaluate(() => window.lands)).map(n => ['flux', n]), ...['Folded Silk', 'Last Light', 'Mother of Pearl', 'Hearth'].map(n => ['shader', n])].slice(+from, +from + +count);
await p.mouse.click(700, 500);
for (const [i, [k, n]] of looks.entries()) {
  const load = p.evaluate(s => window.measure(s), +(process.env.LOAD || 3)); await p.evaluate(([k, n]) => window.show(k, n), [k, n]); const l = await load, r = await p.evaluate(() => window.measure(2));
  console.log(n.padEnd(20), 'playing', r.fps, 'late', r.late, 'worst', r.worst, '| loading worst', l.worst, 'late', l.late, '|', (await p.evaluate(() => window.picture())).join(' ; '));
  await p.screenshot({ path: `${out}/${host}-${String(+from + i).padStart(2, '0')}.jpg`, type: 'jpeg', quality: 70 });
}
await b.close();
