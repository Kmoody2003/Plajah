// Save the code-built aircraft views from aircraft-review.html (colour and silhouette, per aircraft and view) for scripts/apex-aircraft-score.py.
// usage (repo root, an Apex dev server running): node scripts/apex-aircraft-views.mjs outDir   (APEX_PORT, default 4332)
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const out = path.resolve(process.argv[2] || 'aircraft-views'); fs.mkdirSync(out, {recursive: true});
const browser = await chromium.launch({args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']});
const page = await browser.newPage({viewport: {width: 1000, height: 800}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`http://127.0.0.1:${process.env.APEX_PORT || 4332}/aircraft-review.html`, {timeout: 120000});
await page.waitForFunction(() => window.aircraftViews, null, {timeout: 120000});
const views = await page.evaluate(() => window.aircraftViews());
for (const [id, r] of Object.entries(views)) for (const [v, url] of Object.entries(r)) fs.writeFileSync(path.join(out, `${id}_${v}.png`), Buffer.from(url.split(',')[1], 'base64'));
console.log('saved', Object.keys(views).join(', '), errors.length ? 'errors: ' + errors.join(' | ') : '');
await browser.close();
