// Run against the standalone campaign dev server. Set ERA_URL for a packaged build.
// node scripts/eraclash3d/castleShots.mjs low
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';

const quality = process.argv[2] ?? 'low';
if (!['low', 'medium', 'high', 'ultra'].includes(quality)) throw Error('Unknown quality');
const out = (process.env.ERA_REVIEW ?? 'era-clash-review') + '/castle/' + quality;
await mkdir(out, { recursive: true });
const url = new URL(process.env.ERA_URL ?? 'http://127.0.0.1:4340/');
url.search = '?opening=0&hour=16&sky=clear&q=' + quality + '&fps&nosea';
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const failures = [];
  page.on('response', r => {
    if (r.status() >= 400) failures.push([r.status(), new URL(r.url()).pathname]);
  });
  page.on('pageerror', e => console.error(e.message));
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => document.querySelector('#loading')?.classList.contains('done')
    && !!window.eraclash3d?.actions, null, { timeout: 900000, polling: 2000 });
  await page.evaluate(() => window.eraclash3d.begin());
  await page.waitForFunction(() => window.eraclash3d.state.mode === 'play', null, { timeout: 300000 });
  const startup = await page.evaluate(() => ({
    playMs: performance.now(),
    stages: Object.fromEntries(performance.getEntriesByType('mark')
      .filter(m => m.name.startsWith('era:')).map(m => [m.name, m.startTime])),
  }));
  console.log('Startup', startup);
  await page.evaluate(() => {
    const g = window.eraclash3d;
    g.player.teleport(new g.THREE.Vector3(55, 47, 365), 0);
  });
  const results = [];
  for (const [name, eye, target] of [
    ['CastleApproach', [12, 62, 310], [62, 73, 400]],
    ['CastleEast', [88, 53, 307], [62, 72, 400]],
    ['WatchGate', [51, 48, 329], [56, 54, 355]],
    ['MerchantStreet', [1, 5, 4], [6, 5, 15]],
  ]) {
    const actualEye = await page.evaluate(({ name, eye, target }) => {
      const g = window.eraclash3d;
      if (name === 'MerchantStreet') {
        // Keep Haru behind the lens, clear of the street-view camera.
        g.player.teleport(new g.THREE.Vector3(0, g.world.heightAt(0, -4) + 1, -4), 0);
        eye[1] = g.world.heightAt(1, 4) + 3;
      }
      g.hold(() => { g.camera.position.set(...eye); g.camera.lookAt(...target); });
      return eye;
    }, { name, eye, target });
    await page.waitForTimeout(results.length ? 10000 : 24000);
    const metrics = await page.evaluate(async () => {
      const g = window.eraclash3d, times = [];
      // Include hitches. Browser callbacks and the game's smoothed FPS differ.
      for (let i = 0; i <= 120; i++) times.push(await new Promise(resolve => requestAnimationFrame(resolve)));
      const ms = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
      const { calls, triangles } = g.renderer.info.render;
      return { ...g.perf(), mode: g.state.mode, calls, triangles,
        callbackFps: 120000 / (times[120] - times[0]), medianMs: ms[59], p95Ms: ms[113] };
    });
    console.log(name, metrics);
    results.push({ name, eye: actualEye, target, ...metrics });
    await page.screenshot({ path: out + '/' + name + '.png', timeout: 60000 });
    await writeFile(out + '/metrics.json', JSON.stringify(results, null, 2));
    await writeFile(out + '/startup.json', JSON.stringify({ ...startup, failures }, null, 2));
  }
} finally {
  await browser.close();
}
