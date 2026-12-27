// Real clicks through the Pixels studio. node labs/viz-core/pixels/play.mjs <picture prefix>
import { open, page } from '../open.mjs'; const out = process.argv[2], b = await open('dgpu', '1440,950'), p = await page(b, 'pixels.html'), t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1), ...a);
const errs = new Set(); p.on('console', m => { if (m.type() === 'error') errs.add(m.text().slice(0, 260)); }); p.on('pageerror', e => errs.add('PAGE ' + e.message.slice(0, 260)));
const names = () => p.evaluate(() => [...document.querySelectorAll('.px-mon header b')].map(b => b.textContent).join(' | '));
await p.waitForSelector('.px-go', { timeout: 20000 }).catch(() => log('NO UI'));
await p.waitForTimeout(3500); log('open', await names()); await p.screenshot({ path: out + '1.png' });
await p.getByPlaceholder(/Search: lake/).fill('meadow'); await p.waitForTimeout(400); log('found', await p.locator('.px-look').count());
await p.locator('.px-look').first().click(); await p.waitForTimeout(1500); log('picked', await names());
await p.getByRole('button', { name: 'Take', exact: true }).click(); await p.waitForTimeout(500); await p.screenshot({ path: out + '2.png' }); await p.waitForTimeout(1500); log('taken', await names());
await p.getByPlaceholder(/Search: lake/).fill(''); await p.getByRole('button', { name: 'Words' }).click(); await p.locator('#px-words').fill('Good evening Detroit'); await p.waitForTimeout(1200); await p.screenshot({ path: out + '3.png' });
await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(1200); await p.screenshot({ path: out + '4.png' }); log('wide?', await p.evaluate(() => document.querySelector('.px').scrollWidth));
console.log([...errs].slice(0, 12).join('\n')); await b.close();
