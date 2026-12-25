// Keeps one Apex page open in headless Chromium on the real GPU, so checks and screenshots need no reload each time. Prints the game's console.
// usage: APEX_URL=http://127.0.0.1:4339 node scripts/apex-hold.mjs <jobDir> [query]     then: node scripts/apex-view.mjs <jobDir> ...
import {chromium} from 'playwright';
import fs from 'node:fs';
const jobs = process.argv[2]; fs.mkdirSync(jobs, {recursive: true});
const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0).padStart(4), ...a);
const ctx = await chromium.launchPersistentContext(process.env.PROFILE_DIR || 'D:/plajah-tmp/apex-hold-profile', {channel: 'chromium', viewport: {width: 1600, height: 900}, args: ['--mute-audio', '--enable-unsafe-webgpu', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist',
  '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance']});
const page = ctx.pages()[0] || await ctx.newPage();
page.on('pageerror', (e) => log('PAGEERROR', String(e.stack || e).slice(0, 900)));
page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || /failed|district|belle|track |riverfront|civic|lumina|boot|scenic/i.test(t)) log(m.type(), t.slice(0, 600)); });
// a page that stops answering for 12 s is paused and the place it is stuck in printed
const cdp = await page.context().newCDPSession(page); await cdp.send('Debugger.enable');
cdp.on('Debugger.paused', (e) => { log('STUCK', e.callFrames.slice(0, 9).map((f) => `${f.functionName || '?'} ${f.url.split('/').pop().split('?')[0]}:${f.location.lineNumber + 1}`).join(' < ')); cdp.send('Debugger.resume').catch(() => 0); });
let beat = Date.now(), asked = 0, streamed = 0; setInterval(() => { if (streamed) return; if (!asked) { asked = 1; page.evaluate(() => 1).catch(() => 0).then(() => { beat = Date.now(); asked = 0; }); } else if (Date.now() - beat > 12000) { beat = Date.now(); cdp.send('Debugger.pause').catch(() => 0); } }, 2000);
page.on('crash', () => { log('CRASH'); process.exit(1); });
await page.routeWebSocket(/^wss?:\/\/(127\.0\.0\.1|localhost):\d+\/\?token=/, () => {});   // no live reload: an edit to any game file would throw the loaded page away (use a job with reload)
await page.goto((process.env.APEX_URL || 'http://127.0.0.1:4339') + '/region.html' + (process.argv[3] || '?renderer=webgpu&tier=high&telemetry=off'), {timeout: 180000});
await page.waitForFunction(() => window.regionViewer && window.countryShots, null, {timeout: 400000, polling: 1000}); log('READY');
page.waitForFunction(() => performance.getEntriesByName('apex-step:end').length, null, {timeout: 1800000, polling: 2000}).then(async () => { streamed = 1; await cdp.send('Debugger.disable'); log('STREAMED', await page.evaluate(() => performance.getEntriesByType('mark').filter((m) => m.name.startsWith('apex-step')).map((m) => m.name.slice(10) + '@' + (m.startTime / 1000).toFixed(0)).join(' '))); }).catch(() => 0);
for (;;) {                                                            // jobs: <name>.job.json {shots?, eval?, tod, settle, out} -> <name>.done.json
  const f = fs.readdirSync(jobs).find((q) => q.endsWith('.job.json')); if (!f) { await new Promise((r) => setTimeout(r, 200)); continue; }
  const J = JSON.parse(fs.readFileSync(`${jobs}/${f}`, 'utf8')); if (J.reload) { await page.reload({timeout: 180000}); } fs.unlinkSync(`${jobs}/${f}`); let res = [];
  try {
    if (J.eval) res = await page.evaluate(J.eval);
    else {
      await page.evaluate((tod) => {
        if (!window.__held) { window.__held = 1; window.cineJump?.(0); const c = window.regionViewer.renderer.domElement;
          for (const el of document.body.querySelectorAll('body > *')) if (!el.contains(c)) el.style.visibility = 'hidden';
          for (let p = c.parentElement; p && p !== document.body; p = p.parentElement) for (const s of p.children) if (!s.contains(c)) s.style.visibility = 'hidden'; }
        window.setTod?.(tod); window.regionViewer.wx.setWeather('clear', false, true);
      }, J.tod);
      for (const [name, p, q] of J.shots) {
        await page.evaluate(([p, q, tod]) => { const R = window.regionViewer, g = (x, z) => Math.max(0, R.groundH(x, z)); R.cam(p[0], g(p[0], p[2]) + p[1], p[2], q[0], g(q[0], q[2]) + q[1], q[2]); window.setTod?.(tod); window.__fr = 0; const f = () => { window.__fr++; requestAnimationFrame(f); }; if (!window.__frOn) { window.__frOn = 1; f(); } }, [p, q, J.tod]);
        await page.waitForTimeout(J.settle * 1000); await page.waitForFunction(() => window.__fr > 25, null, {timeout: 90000}); // read the canvas in the frame it was drawn (a page screenshot can return an older frame)
        const url = await page.evaluate(() => new Promise((ok, no) => { const c = window.regionViewer.renderer.domElement; const drawn = () => window.regionViewer.renderer.info.frame, f0 = drawn(); let n = 0; setTimeout(() => no(new Error('no frame')), 60000);
          const f = () => { if (drawn() < f0 + 12 || n++ < 3) requestAnimationFrame(f); else ok(c.toDataURL('image/jpeg', 0.85)); }; requestAnimationFrame(f); }));
        fs.writeFileSync(`${J.out}/${name}.jpg`, Buffer.from(url.split(',')[1], 'base64')); res.push(name);
      }
    }
  } catch (e) { res = {error: String(e).slice(0, 800), done: res}; }
  fs.writeFileSync(`${jobs}/${f.replace('.job.json', '.tmp')}`, JSON.stringify(res ?? null)); fs.renameSync(`${jobs}/${f.replace('.job.json', '.tmp')}`, `${jobs}/${f.replace('.job.json', '.done.json')}`);
}
