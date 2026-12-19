// Dev-only: pre-render Sayo's in-engine opening (eraclash3d.renderOpening) in a Playwright Chromium against the frozen
// render server (:4341, vite.render.tmp.mjs). Clips land in public/games/era-clash/3d/assets/film/engine via the
// clip receiver (:4399). Args: optional beat list, e.g. "0" or "0,1,2".
import { chromium } from 'playwright';
const beats = process.argv[2] ? process.argv[2].split(',').map(Number) : undefined;
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('console', (m) => { const t = m.text(); if (/eraclash3d\]|error/i.test(t) && !/grime/.test(t)) console.log(new Date().toISOString().slice(11, 19), t.slice(0, 200)); });
page.on('pageerror', (e) => console.log('[page error]', e.message));
await page.goto('http://127.0.0.1:4341/?sayo=rig&opening=0&q=ultra&ssr', { timeout: 120000 });
await page.waitForFunction(() => !!(window as any).eraclash3d?.renderOpening, null, { timeout: 600000 });
console.log('game up; rendering', beats ?? 'all 13 beats');
const r = await page.evaluate((b) => (window as any).eraclash3d.renderOpening(b ? { beats: b } : {}), beats);
console.log('done', JSON.stringify(r));
await browser.close();
