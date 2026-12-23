// Quick looks at the building kit on its bench (games/era-clash-3d/arch-lab.html, :4340), seconds a view.
// node scripts/eraclash3d/archLab.mjs <label> [query] ["name:ex,ey,ez:lx,ly,lz:fov" …]
import { chromium } from 'playwright';
import { browserTurn } from './browserTurn.mjs';
import { mkdir } from 'node:fs/promises';
const [label = 'lab', query = '', ...views] = process.argv.slice(2);
const V = views.length ? views : ['front:-62,22,96:0,14,0:42', 'gate:-14,6,72:-6,3,46:50', 'yard:-24,1.7,24:4,12,8:62', 'back:70,30,-86:0,10,0:42'];
const out = `${process.env.ERA_REVIEW ?? 'era-clash-review'}/lab/${label}`; await mkdir(out, { recursive: true });
await browserTurn();
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-unsafe-webgpu'] });
try {
  const p = await b.newPage({ viewport: { width: 1500, height: 900 } });
  p.on('pageerror', (e) => console.error('pageerror', e.message)); p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.error(m.type(), m.text().slice(0, 400)); });
  await p.goto(`${process.env.ERA_URL ?? 'http://127.0.0.1:4340'}/arch-lab.html?${query}`, { timeout: 120000 });
  await p.waitForFunction(() => window.lab?.frames > 5, null, { timeout: 120000 }); await p.waitForTimeout(2500);
  for (const v of V) {
    const [n, e, l, f] = v.split(':'); await p.evaluate(([e, l, f]) => window.view(e.split(',').map(Number), l.split(',').map(Number), Number(f ?? 42)), [e, l, f]);
    await p.waitForTimeout(900); await p.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 86 });
  }
  console.log(JSON.stringify(await p.evaluate(() => window.lab)));
} finally { await b.close(); }
