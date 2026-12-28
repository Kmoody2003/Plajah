// node labs/stage-output-smooth/sharp.mjs [secs]  (stage-smooth-lab server running)  MODES=a,b  W= H=
import fs from 'node:fs';
import { chromium } from 'playwright';
const SECS = Number(process.argv[2] || 5), MODES = (process.env.MODES || 'STUDIO_AURORA,COSMIC_NEBULA,TUNNEL').split(','), W = process.env.W || 3840, H = process.env.H || 2160;
const b = await chromium.launch({ channel: 'chrome', headless: false, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--window-size=900,560', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion'] });
const rows = [];
for (const [name, extra] of [['held to 1280', 'sharp=0'], ['follows the screen', 'gpu=NVIDIA RTX A4000']]) {
  const p = await b.newPage({ viewport: null }); p.on('pageerror', e => console.log(e.message.slice(0, 200)));
  await p.goto(`http://127.0.0.1:${process.env.PORT || 3212}/labs/stage-output-smooth/sharp.html?w=${W}&h=${H}&crop=${process.env.SHOT ? 1 : ''}&${extra}`, { waitUntil: 'commit' }); await p.waitForFunction(() => window.ready, null, { timeout: 40000 });
  for (const m of MODES) { rows.push({ run: name, ...await p.evaluate(([a, s]) => window.look(a, s), [m, SECS]) }); if (process.env.SHOT) fs.writeFileSync(`${process.env.SHOT}/${name.replace(/ /g, '_')}-${m.replace(/\W/g, '_')}.png`, Buffer.from((await p.evaluate(() => window.crop)).split(',')[1], 'base64')); }
  await p.close();
}
console.table(rows); await b.close();
