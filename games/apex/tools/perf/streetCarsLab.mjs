// photographs street-cars-lab.html front and back: node games/apex/tools/perf/streetCarsLab.mjs
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => execFileSync(process.execPath, [LOCK, c, 'street-cars-lab'], { stdio: 'inherit' });
lock('acquire'); let b;
try { b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] });
  for (const back of ['', 'back=1', 'near=-9', 'near=9']) { const p = await b.newPage({ viewport: { width: 1920, height: 1080 } }); p.on('console', (m) => /error|warn/.test(m.type()) && console.log(m.text().slice(0, 300))); p.on('pageerror', (e) => console.log('ERR', e.message));
    await p.goto('http://127.0.0.1:4333/street-cars-lab.html?' + back); await p.waitForFunction(() => window.lab, null, { timeout: 60000 }); await p.screenshot({ path: `D:/plajah-tmp/perf/street-cars${back && '-' + back.replace('=', '')}.png` }); if (!back) console.log(JSON.stringify(await p.evaluate(() => window.lab))); await p.close(); }
} finally { await b?.close(); lock('release'); }
