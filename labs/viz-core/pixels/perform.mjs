// Real clicks through the Pixels studio. node labs/viz-core/pixels/perform.mjs <picture prefix>
import { open, page } from '../open.mjs'; const out = process.argv[2], b = await open('dgpu', '1440,950'), p = await page(b, 'pixels.html'), t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1), ...a);
const click = n => p.getByRole('button', { name: n, exact: true }).first().click(), names = () => p.evaluate(() => [...document.querySelectorAll('.px-mon header b')].map(b => b.textContent).join(' | '));
await p.waitForTimeout(2000); await click('Perform'); await p.waitForTimeout(1500); await p.screenshot({ path: out + '1.png' }); log('live tiles', await p.evaluate(() => document.querySelectorAll('.px-pic canvas').length), 'canvases', await p.evaluate(() => document.querySelectorAll('canvas').length)); log('cells', await p.locator('.pxg-cell').count());
await p.locator('.pxg-scene').nth(1).click(); await p.waitForTimeout(1800); log('scene 2', await names()); await p.screenshot({ path: out + '2.png' });
await p.locator('.pxg-cell[aria-label^="Empty"]').first().click(); await p.waitForTimeout(800); await p.screenshot({ path: out + '3.png' }); await p.locator('.px-pickbox input[type=search]').fill('dunes'); await p.locator('.px-pickbox .px-look').first().click(); await p.waitForTimeout(500); log('put in cell', await p.locator('.pxg-cell[aria-label^="Silk Dunes"]').count());
await click('Take'); await p.waitForTimeout(1200); log('taken', await names());
await b.close();
