// Screenshot the sheet-built world vehicles (vehicle-review.html). usage: node scripts/apex-vehicle-shots.mjs out.png [ids]   (APEX_PORT, default 4332)
import {chromium} from 'playwright';
import fs from 'node:fs';
const b = await chromium.launch({args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']});
const page = await b.newPage({viewport: {width: 1520, height: 900}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
await page.goto(`http://127.0.0.1:${process.env.APEX_PORT || 4332}/vehicle-review.html?ids=${process.argv[3] || 'monster,derby03'}`);
await page.waitForFunction(() => window.vehicleShots, null, {timeout: 120000});
fs.writeFileSync(process.argv[2], Buffer.from((await page.evaluate(() => window.vehicleShots())).split(',')[1], 'base64'));
console.log('errors', JSON.stringify(errors.slice(0, 5)));
await b.close();
