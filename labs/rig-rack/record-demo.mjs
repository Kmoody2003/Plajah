// Rig Rack demo video, step 1: record the rack UI stepping through every rig (headless, muted),
// then render the soundtrack OFFLINE through the engine (labs/rig-rack/tour.ts) for exactly the
// on-screen times, and the end card's audio tail.
//   PLAYWRIGHT_BROWSERS_PATH=D:/plajah-tmp/ms-playwright node labs/rig-rack/record-demo.mjs <outDir> [url]
import { chromium } from 'playwright';
import { writeFileSync, renameSync, copyFileSync } from 'node:fs';

const [outDir, url = 'http://127.0.0.1:3207/'] = process.argv.slice(2);
const KIT = 'C:/Users/Kenne/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/side-session-notes/local_535f1180-ee2c-4869-b2bf-dc65426af089/demo-video-kit';
const W = 1600, H = 900, DUR = 6;
const args = ['--autoplay-policy=no-user-gesture-required', '--mute-audio'];
const browser = await chromium.launch({ args });

const openLab = async (ctx) => {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.warn('[page]', e.message));
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.rigLab && window.rigTour, null, { timeout: 120_000 });
  return page;
};

// ── 1. the UI ──
{
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, recordVideo: { dir: outDir, size: { width: W, height: H } } });
  const t0 = Date.now();
  const page = await openLab(ctx);
  // the lab's own toolbar is for developers: the film shows the rack
  await page.addStyleTag({ content: `#root > div > div:first-child{display:none!important} vite-error-overlay{display:none!important}
#tourCap{position:fixed;right:28px;bottom:24px;z-index:9999;font:600 24px system-ui,"Segoe UI",sans-serif;color:#fff;background:rgba(7,9,13,.84);border:1px solid rgba(242,181,68,.55);border-radius:12px;padding:10px 18px;box-shadow:0 8px 30px rgba(0,0,0,.5)}
#tourCap small{display:block;font:700 11px system-ui,"Segoe UI",sans-serif;letter-spacing:.2em;color:#F2B544;text-transform:uppercase;margin-bottom:3px}` });
  // wait for FULGUR's DI loop, then play it (muted) so the rack's meters move
  await page.waitForFunction(() => !document.body.textContent.includes('rendering FULGUR'), null, { timeout: 120_000 });
  await page.evaluate(() => window.rigLab.play());
  const tour = await page.evaluate((d) => window.rigTour.plan(d), DUR);
  const timeline = [];
  for (const seg of tour) {
    await page.evaluate(([id, shelf, name]) => {
      window.rigLab.load(id);
      let el = document.getElementById('tourCap');
      if (!el) { el = document.createElement('div'); el.id = 'tourCap'; document.body.appendChild(el); }
      el.innerHTML = `<small>${shelf}</small>${name}`;
    }, [seg.id, seg.shelf, seg.name]);
    timeline.push({ ...seg, t: (Date.now() - t0) / 1000 });
    await page.waitForTimeout(seg.dur * 1000);
  }
  timeline.push({ end: true, t: (Date.now() - t0) / 1000 });
  await page.evaluate(() => window.rigLab.stop());
  const video = page.video();
  await ctx.close();
  renameSync(await video.path(), `${outDir}/ui.webm`);
  writeFileSync(`${outDir}/timeline.json`, JSON.stringify(timeline, null, 1));
  console.log('recorded', timeline.length - 1, 'rigs,', timeline.at(-1).t.toFixed(1), 's; first at', timeline[0].t.toFixed(1), 's');

  // ── 2. the soundtrack, rendered offline ──
  const rctx = await browser.newContext();
  const rp = await openLab(rctx);
  const save = async (file) => {
    const { chunks } = await rp.evaluate(() => ({ chunks: window.__wavChunks }));
    const parts = [];
    for (let i = 0; i < chunks; i++) parts.push(Buffer.from(await rp.evaluate((k) => window.rigTour.read(k), i), 'base64'));
    writeFileSync(file, Buffer.concat(parts));
  };
  const main = await rp.evaluate(async (tl) => { const r = await window.rigTour.render(tl); window.__wavChunks = r.chunks; return r; }, timeline);
  await save(`${outDir}/soundtrack.wav`);
  console.log('soundtrack', main.seconds.toFixed(1), 's, peak', main.peakDb.toFixed(1), 'dBFS');
  const end = await rp.evaluate(async (g) => {
    const r = await window.rigTour.render([{ id: 'ambient-swell', t: 0 }, { end: true, t: 5.8 }], { ring: true, fadeFrom: 3.8, gain: g });
    window.__wavChunks = r.chunks; return r;
  }, main.gain);
  await save(`${outDir}/endcard.wav`);
  console.log('end tail', end.seconds.toFixed(1), 's, peak', end.peakDb.toFixed(1), 'dBFS');
  await rctx.close();
}

// ── 3. the end card ──
{
  copyFileSync(`${KIT}/endcard.html`, `${outDir}/endcard.html`);
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: outDir, size: { width: W, height: H } } });
  const p = await ctx.newPage();
  await p.goto('file:///' + outDir.replace(/\\/g, '/') + '/endcard.html');
  await p.waitForTimeout(5800);
  const v = p.video(); await ctx.close();
  renameSync(await v.path(), `${outDir}/endcard.webm`);
}
await browser.close();
console.log('done');
