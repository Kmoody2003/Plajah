// Dev-only: open :4340, end the Chronicle, check the side-by-side plays the Flow edit + pre-rendered engine clips.
import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', (e) => console.log('[page error]', e.message));
await page.goto('http://127.0.0.1:4340/', { timeout: 120000 });
console.log('buttons', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('button')].map(b => b.textContent?.trim()).filter(Boolean).slice(0, 20))));
await page.getByRole('button', { name: /Skip to Opening|Begin Opening/ }).first().click({ timeout: 180000 });
const probe = () => page.evaluate(() => {
  const r = document.getElementById('introCompare'); if (!r) return { overlay: false };
  const vs = [...r.querySelectorAll('video')].filter((v) => v.style.opacity === '1').map((v) => ({ src: v.src.split('/').slice(-2).join('/'), t: +v.currentTime.toFixed(2), muted: v.muted, paused: v.paused }));
  return { overlay: true, vs, note: (r.children[2] as HTMLElement)?.style.opacity };
});
for (const [s, name] of [[3, 'a'], [12, 'b'], [30, 'c']] as const) {
  await page.waitForTimeout(s === 3 ? 3000 : (s === 12 ? 9000 : 18000));
  console.log(s + 's', JSON.stringify(await probe()));
  await page.screenshot({ path: `C:/Users/Kenne/plajah/scripts/eraclash3d/characters/sayo/normalstart-${name}.jpg`, quality: 80, type: 'jpeg' });
}
await browser.close();
