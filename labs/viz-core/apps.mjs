// The real Stage studio and the real Fabula editor: node labs/viz-core/apps.mjs stage|fabula outDir [look]
import { open, page } from './open.mjs';
const [app, out, look = 'Golden Meadow'] = process.argv.slice(2), b = await open('dgpu', '1600,1000'), shot = n => p.screenshot({ path: `${out}/${app}-app${n}.png` });
let p; const step = async (n, f) => { try { await f(); } catch (e) { console.log('step', n, e.message.split('\n')[0]); } };
if (app === 'stage') {
  p = await b.newPage({ viewport: null }); p.on('pageerror', e => console.log('ERR', e.message.slice(0, 200))); await p.goto('http://127.0.0.1:3246/stage-bus-lab.html?real=1', { waitUntil: 'commit' }); await p.waitForFunction(() => /PRV|TAKE/.test(document.body?.innerText || ''), null, { timeout: 60000 }); await p.waitForTimeout(2000);
  await step('tab', () => p.locator('button', { hasText: /^\s*Visualizers/ }).first().click({ timeout: 5000 })); await p.waitForTimeout(1500);
  await step('search', async () => { const i = p.locator('input:visible'); for (let k = 0; k < await i.count(); k++) { const h = await i.nth(k).getAttribute('placeholder'); if (/search|visual/i.test(h || '')) { console.log('typed into', h); await i.nth(k).fill(look); } } }); await p.waitForTimeout(3000); await shot(1);
  await step('card', () => p.getByText(look, { exact: true }).first().dblclick({ timeout: 5000 })); await p.waitForTimeout(5000); await shot(2);
} else {
  p = await page(b, 'hosts.html?host=fabula-app'); await p.waitForTimeout(2000);
  await step('new', () => p.getByText('NEW QUICK PROJECT').click({ timeout: 5000 })); await p.waitForTimeout(2500); await shot(1);
  console.log((await p.evaluate(() => [...document.querySelectorAll('button')].map(x => (x.innerText || x.title).trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 90).join(' | '))));
  await step('fx', () => p.locator('button', { hasText: /^\s*⚡ ?FX/ }).first().click({ timeout: 5000 })); await p.waitForTimeout(1200); await step('gens', () => p.locator('button', { hasText: /generators/i }).first().click({ timeout: 5000 })); await p.waitForTimeout(1500);
  const c = p.locator(`button[title*="${look}"]`).first(); await step('card', async () => { await c.scrollIntoViewIfNeeded({ timeout: 5000 }); await p.waitForTimeout(2500); await shot(2); await c.click(); }); await p.waitForTimeout(6000); await shot(3);
}
await b.close();
