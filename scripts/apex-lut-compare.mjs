// Side-by-side of cinematic LUTs (services/color/cinematicLutLibrary through src/grade.ts) on the same frames: a country road at midday and at golden
// hour (the chase view), and downtown at night. usage: node scripts/apex-lut-compare.mjs outDir [amount]   (APEX_PORT, default 4333). ~9 GB RAM.
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const out = path.resolve(process.argv[2] || 'lut-compare'); fs.mkdirSync(out, {recursive: true});
const AMT = Number(process.argv[3] || 0.55);
const LUTS = ['none', 'arri_logc_rec709', 'kodak_2383_print', 'fuji_eterna_500t', 'deakins_warm_tungsten'];
const b = await chromium.launch({args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']});
const page = await b.newPage({viewport: {width: 1280, height: 720}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`http://127.0.0.1:${process.env.APEX_PORT || 4333}/region.html`, {timeout: 120000});
await page.waitForFunction(() => window.regionViewer && window.apexWorld && window.apexGrade, null, {timeout: 400000, polling: 1000});
await page.waitForTimeout(8000);
await page.evaluate(() => window.regionViewer.startDrive('free'));
for (let t = 0; t < 40 && ((await page.evaluate(() => window.regionViewer.drive()?.lock ?? 1)) > 0); t++) await page.waitForTimeout(1000);
// a clean frame: no HUD, no coach card
await page.addStyleTag({content: '.race-hud,.pt-root,#msg,#mapCards,[class*="hud"],[class*="Hud"]{visibility:hidden!important} body>div:not(:has(canvas)){visibility:hidden!important}'});
const scenes = [
  { name: 'midday', tod: 'clear', cam: null },
  { name: 'golden', tod: 'golden', cam: null },
  { name: 'night_city', tod: 'night', cam: 'city' },
];
const shots = {};
for (const sc of scenes) {
  await page.evaluate((tod) => { window.setTod?.(tod); window.regionViewer.wx.setWeather('clear', false, true); }, sc.tod);
  if (sc.cam === 'city') {
    // a street-level view downtown: the tallest building cluster, found from the city's own placement data
    await page.evaluate(() => {
      const R = window.regionViewer, d = R.debug?.(), items = d?.cityItems ?? [];
      let best = null; for (const it of items) { const h = it.h ?? it.height ?? 0; if (!best || h > best.h) best = { x: it.x ?? it.pos?.[0], z: it.z ?? it.pos?.[1], h }; }
      const c = best && Number.isFinite(best.x) ? best : { x: 4600, z: 2000 };
      const x = c.x - 140, z = c.z - 60, gy = R.groundH(x, z);
      R.cam(x, gy + 6, z, c.x, gy + 40, c.z);
    });
  } else await page.evaluate(() => window.regionViewer.cam());
  await page.waitForTimeout(7000);
  for (const lut of LUTS) {
    await page.evaluate(([l, a]) => window.apexGrade.set(l, 'none', l === 'none' ? 0 : a), [lut, AMT]);
    await page.waitForTimeout(1500);
    const f = path.join(out, `${sc.name}_${lut}.jpg`); await page.screenshot({path: f, quality: 90}); shots[`${sc.name}_${lut}`] = f;
  }
}
await page.evaluate(() => window.apexGrade.set('none', 'none', 0));
fs.writeFileSync(path.join(out, 'shots.json'), JSON.stringify({ luts: LUTS, scenes: scenes.map((s) => s.name), amount: AMT }, null, 1));
console.log(JSON.stringify({ n: Object.keys(shots).length, errors: errors.slice(0, 5) }));
await b.close();
