// How soon the first video leaves after going live.   node labs/playnet/liveFirst.mjs <layout> [nomic]
import { chromium } from 'playwright';
const [layout = 'game', nomic] = process.argv.slice(2);
const b = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const p = await (await b.newContext({ permissions: ['camera', 'microphone'] })).newPage(); await p.goto('http://127.0.0.1:4341/live-lab.html'); await p.waitForFunction(() => window.frames[0]?.dock); const f = p.frames()[1]; await p.waitForTimeout(1500);
console.log(layout, nomic ?? '', JSON.stringify(await f.evaluate(async ([layout, nomic]) => {
  dock.setup.layout = layout; const R = MediaRecorder, log = {}; const t0 = performance.now(), at = () => Math.round(performance.now() - t0);
  const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async c => { if (c.audio && nomic) throw new Error('no'); const s = await gum(c); log[c.audio ? 'mic' : 'cam'] = at(); return s; };
  const st = R.prototype.start; R.prototype.start = function (ms) { log.start = at(); this.addEventListener('dataavailable', e => { if (e.data.size > 2000) log.first ??= at(); }); this.addEventListener('start', () => { log.started = at(); }); return st.call(this, ms); };
  dock.setup.seen = true; const c0 = performance.now(); void dock.press(); while (!dock.program) await new Promise(r => setTimeout(r, 10)); log.liveAt = at(); const s = setInterval(() => { if (dock.program?.stats.fps) log.frames ??= at(); }, 50); for (let i = 0; i < 140 && !log.first; i++) await new Promise(r => setTimeout(r, 50)); clearInterval(s); dock.end(); return log; }, [layout, nomic]))); await b.close(); process.exit(0);
