// Shots of the 3D asset lab on the RTX (real WebGPU through Playwright channel 'chromium'), for the pipeline doc §7.
// usage (repo root): LAB_URL=http://127.0.0.1:4395 [WHAT=block,materials,trees,sheets] node scripts/asset-lab-shots.mjs outDir
import {chromium} from 'playwright';
import fs from 'node:fs';
const out = process.argv[2]; fs.mkdirSync(out, {recursive: true});
const L = (...a) => { const s = new Date().toISOString().slice(11, 19) + ' ' + a.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' '); console.log(s); fs.appendFileSync(out + '/run.log', s + '\n'); };
const ctx = await chromium.launchPersistentContext(process.env.PROFILE_DIR || 'D:/plajah-tmp/assetgen/profile-lab', {channel: 'chromium', viewport: {width: 1920, height: 1080}, args: ['--mute-audio', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance']});
const page = ctx.pages()[0] || await ctx.newPage();
page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || /warn/i.test(m.type())) L('console', m.type(), t.slice(0, 300)); });
page.on('pageerror', (e) => L('pageerror', String(e).slice(0, 400)));
const what = (process.env.WHAT || 'block,materials,trees,sheets').split(',');
await page.goto((process.env.LAB_URL || 'http://127.0.0.1:4395') + '/asset-lab.html?mode=' + (what[0] === 'sheets' ? 'building' : what[0]), {timeout: 180000});
await page.waitForFunction(() => window.assetLab?.ready, null, {timeout: 600000, polling: 500});
L('backend', await page.evaluate(() => window.assetLab.backend()));
const settle = (ms = 2500) => page.waitForTimeout(ms);
const shot = async (name, ui = false) => { await page.evaluate((ui) => { document.querySelectorAll('vite-error-overlay').forEach((e) => e.remove()); window.assetLab.shot(!ui); }, ui); await settle(1200); await page.screenshot({path: `${out}/${name}.jpg`, quality: 90}); L('shot', name); };
for (const w of what) {
  if (w === 'block') {
    await page.evaluate(() => window.assetLab.mode('block')); await settle(4000);
    L('stats', await page.evaluate(() => window.assetLab.stats()));
    await shot('block-street');
    await page.evaluate(() => window.assetLab.cam(-30, 1.7, 3.2, 10, 4, 0.5)); await shot('block-street-low');
    await page.evaluate(() => window.assetLab.cam(-12, 2.2, -4.5, -2, 5, -12)); await shot('block-shopfronts-south');
    await page.evaluate(() => window.assetLab.cam(-40, 2.2, 3.8, -30, 6, 14)); await shot('block-shopfronts-north');
    await page.evaluate(() => window.assetLab.cam(-160, 55, -120, -20, 10, 0)); await shot('block-aerial');
    // rooflines and street corners from across the street (gables, mansards, chamfered and rounded corners)
    await page.evaluate(() => window.assetLab.cam(-80, 12, -16, -40, 15, 14)); await shot('block-roofs-north');
    await page.evaluate(() => window.assetLab.cam(-80, 12, 16, -40, 15, -14)); await shot('block-roofs-south');
    await page.evaluate(() => window.assetLab.cam(-92, 6, 4, -68, 10, -12)); await shot('block-corner-west');
    await page.evaluate(() => window.assetLab.cam(70, 6, -4, 40, 12, 12)); await shot('block-corner-east');
    // street furniture on the sidewalks: kerb zone (meters, bins, hydrants) and frontage (benches, racks, shelters)
    await page.evaluate(() => window.assetLab.cam(-30, 1.6, -4.5, -10, 0.8, -9)); await shot('block-furniture-south');
    await page.evaluate(() => window.assetLab.cam(-5, 1.6, 4.5, 15, 0.8, 9)); await shot('block-furniture-north');
    await page.evaluate(() => window.assetLab.cam(-520, 60, -300, -20, 10, 0)); await shot('block-far-impostors');
  }
  if (w === 'materials') { await page.evaluate(() => window.assetLab.mode('materials')); await settle(3000); L('stats', await page.evaluate(() => window.assetLab.stats().text)); await shot('materials', true); }
  if (w === 'trees') {
    await page.evaluate(() => window.assetLab.mode('trees')); await settle(5000);
    L('stats', await page.evaluate(() => window.assetLab.stats().text));
    await shot('trees-near');
    await page.evaluate(() => window.assetLab.cam(0, 25, 120, 0, 8, -150)); await shot('trees-far');
  }
  if (w === 'sheets') {
    for (const id of await page.evaluate(() => window.assetLab.sheets)) {
      await page.evaluate((id) => window.assetLab.mode('building', id), id); await settle(3000);
      L('score', await page.evaluate(() => window.assetLab.score()));
      await shot('sheet-' + id, true);
      await page.evaluate(() => window.assetLab.lod(3)); await shot('impostor-' + id);
    }
  }
}
L('done'); await ctx.close();
