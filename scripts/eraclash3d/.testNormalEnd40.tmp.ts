// Dev-only: fresh start on the frozen :4341 server, run the side-by-side to its end, log page liveness each 5 s.
import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', (e) => console.log('[page error]', e.message));
page.on('console', (m) => { const t = m.text(); if (/eraclash3d|warm|error/i.test(t)) console.log('[console]', t.slice(0, 160)); });
await page.goto('http://127.0.0.1:4340/', { timeout: 120000 });
await page.getByRole('button', { name: /Skip to Opening|Begin Opening/ }).first().click({ timeout: 180000 });
const t0 = Date.now();
const s = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
while (Date.now() - t0 < 240000) {
  const r = await Promise.race([
    page.evaluate(() => new Promise((res) => { const a = performance.now(); requestAnimationFrame(() => requestAnimationFrame(() => res({ ov: document.querySelectorAll('#introCompare').length, frame: Math.round(performance.now() - a) }))); })),
    new Promise((res) => setTimeout(() => res('NO RESPONSE 8s'), 8000)),
  ]);
  console.log(s(), JSON.stringify(r));
  await page.waitForTimeout(5000);
}
await browser.close();
