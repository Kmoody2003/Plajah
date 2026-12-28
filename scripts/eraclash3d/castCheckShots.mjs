// Pictures of the rig cast's heads, as the game draws them: node scripts/eraclash3d/castCheckShots.mjs <outDir> [ids,…] [query]
import { createServer } from 'vite'; import { chromium } from 'playwright'; import fs from 'node:fs';
const [out, ids = 'haru,knight,monk,chieftain,raider,daimyo,captain,fisherman,magistrate,sayo,tf-woman,tf-carpenter,tf-boy,tf-acolyte,tf-labourer,tf-ashigaru', query = ''] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const port = Number(process.env.PORT ?? 4463), views = JSON.parse(process.env.VIEWS ?? '[{"yaw":0.45}]');
const server = await createServer({ configFile: 'games/era-clash-3d/vite.config.mjs', server: { port, strictPort: true, hmr: false }, logLevel: 'error' }); await server.listen();
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--mute-audio'] });
try {
  const p = await b.newPage({ viewport: { width: 640, height: 720 } }); p.setDefaultTimeout(90000);
  p.on('console', (m) => { if (m.type() === 'error' || /TSL|WGSL|pipeline/i.test(m.text())) console.log(m.type(), m.text().slice(0, 400)); }); p.on('pageerror', (e) => console.log('page error', e.message));
  await p.goto(`http://127.0.0.1:${port}/cast-check.html${query}`); await p.waitForFunction(() => window.castCheck);
  for (const id of ids.split(',')) for (const [i, v] of views.entries()) { const t = Date.now(), calls = await p.evaluate(([id, v]) => window.castCheck.show(id, v), [id, v]); await p.screenshot({ path: `${out}/${id}-${i}.png` }); console.log(id, i, `${calls} draws`, Date.now() - t, 'ms'); }
} finally { await b.close(); await server.close(); }
