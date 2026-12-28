// Every kind of change on an output, checked after each frame: is a picture on screen, or a black flash?
import { chromium } from 'playwright';
const SHOT = process.env.SHOT || '.';
const b = await chromium.launch({ channel: 'chrome', headless: false, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--autoplay-policy=no-user-gesture-required', '--disable-backgrounding-occluded-windows', '--disable-popup-blocking'] });
const ctx = await b.newContext({ viewport: null }); const s = await ctx.newPage();
await s.goto('http://127.0.0.1:3212/labs/stage-output-smooth/index.html', { waitUntil: 'commit' }); await s.waitForFunction(() => window.smooth);
const [o] = await Promise.all([ctx.waitForEvent('page'), s.evaluate(() => { window.smooth.open(true); })]);
for (const p of [s, o]) p.on('pageerror', e => console.log('error', e.message.slice(0, 200)));
await o.waitForFunction(() => document.querySelector('canvas')); await s.waitForTimeout(1500);
await o.evaluate(() => {
  const R = window.__sw = { black: 0, frames: 0, direct: 0, canvas: 0, bare: 0, at: [] }, t = document.createElement('canvas'); t.width = 4; t.height = 1;
  const x = t.getContext('2d', { willReadFrequently: true }), ch = new MessageChannel();
  ch.port1.onmessage = () => {
    const c = document.querySelector('canvas'), v = c.previousElementSibling?.querySelector('video');
    const hidden = c.style.visibility === 'hidden'; x.clearRect(0, 0, 4, 1); x.drawImage(c, c.width / 2, c.height / 5, 4, 1, 0, 0, 4, 1);
    const d = x.getImageData(0, 0, 1, 1).data, solid = !hidden && d[3] > 250, vid = !!v && v.readyState >= 2;
    R.frames++; if (hidden) R.bare++; if (solid) R.canvas++; else R.direct++;
    if ((solid && d[0] + d[1] + d[2] < 12) || (!solid && !vid)) { R.black++; if (R.at.length < 6) R.at.push([solid, vid, hidden, [...d]].join()); }
  };
  const f = () => { ch.port2.postMessage(0); requestAnimationFrame(f); }; requestAnimationFrame(f);
});
const V = n => ({ content: { kind: 'VIDEO', src: `/clip/${n}.mp4`, loop: true }, since: 1 });
const T = { content: { kind: 'TEXT', blocks: [{ text: 'Great is Thy faithfulness', role: 'title' }] }, since: 1 };
const LY = { content: { kind: 'LYRICS', lines: [{ time: 0, text: 'Great is Thy faithfulness' }], styleId: 'sanctuary', clock: { anchorMs: Date.now(), anchorPos: 0, rate: 1, playing: true } }, since: 1 };
const G = { content: { kind: 'GENERATOR', mode: 'TUNNEL', params: {} }, since: 1 };
const steps = [['clip', { background: V('hd60') }, 0], ['words over clip', { background: V('hd60'), slide: T }, .5], ['lyrics over clip', { background: V('hd60'), lyrics: LY }, .5], ['words off', { background: V('hd60') }, .5], ['dissolve to 2nd clip', { background: V('uhd30') }, .8], ['cut to 1st clip', { background: V('hd60') }, 0], ['blended words', { background: V('hd60'), slide: { ...T, transform: { blend: 'screen' } } }, 0], ['visualizer', { background: G }, .5], ['clip after visualizer', { background: V('hd60') }, .5]];
const rows = [];
for (const [name, st, sec] of steps) {
  await o.evaluate(() => Object.assign(window.__sw, { black: 0, frames: 0, direct: 0, canvas: 0, bare: 0, at: [] }));
  await s.evaluate(([st, sec]) => window.smooth.take(st, sec), [st, sec]); await s.waitForTimeout(2200);
  const r = await o.evaluate(() => ({ ...window.__sw, playing: [...document.querySelectorAll('video')].map(v => !v.paused).join() }));
  await o.screenshot({ path: `${SHOT}/${rows.length}.jpg`, type: 'jpeg', quality: 60 });
  rows.push({ step: name, frames: r.frames, 'black frames': r.black, 'straight to screen': r.direct, 'on canvas': r.canvas, videosOnPage: r.playing, detail: r.at.slice(0, 2).join(' | ') });
}
await o.keyboard.press('i'); await s.waitForTimeout(4500); const r1 = await o.evaluate(() => document.body.innerText); await o.keyboard.press('d'); await o.keyboard.press('d'); await s.waitForTimeout(4500); console.log('NEVER:', (await o.evaluate(() => document.body.innerText)).match(/Picture\n.*\nDirect video\n.*/)?.[0], '| was:', r1.match(/Picture\n.*/)?.[0]); console.log(await o.evaluate(() => document.body.innerText)); await o.screenshot({ path: `${SHOT}/readout.jpg`, type: 'jpeg', quality: 70 });
console.table(rows); await b.close();
