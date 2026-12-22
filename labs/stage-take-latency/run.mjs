// node labs/stage-take-latency/run.mjs   (with the lab server running)
import { chromium } from 'playwright';
const b = await chromium.launch({ channel: process.env.CH || 'msedge', headless: false, args: ['--use-angle=d3d11', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
const p = await b.newPage({ viewport: { width: 1300, height: 760 } });
p.on('pageerror', e => console.log('pageerror', e.message));
p.on('console', m => { if (/ambo/.test(m.text())) console.log(m.text().slice(0, 200)); });
await p.goto('http://127.0.0.1:3211/labs/stage-take-latency/index.html', { waitUntil: 'commit' });
await p.waitForFunction(() => window.takeLab && document.querySelector('#o')?.contentDocument?.querySelector('canvas'), null, { timeout: 60000 });
await p.waitForTimeout(1500);
console.table(await p.evaluate(() => window.takeLab.run()));
await b.close();
