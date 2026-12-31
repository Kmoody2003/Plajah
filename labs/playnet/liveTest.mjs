// Streams the live lab for a few seconds: does it start, at what rate, how much does the game lose?   node labs/playnet/liveTest.mjs [load ms] [secs] [shot.jpg]
import { chromium } from 'playwright';
const [load = '0', secs = '12', shot] = process.argv.slice(2);
const b = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, permissions: ['camera', 'microphone'] })).newPage();
p.on('console', m => { if (m.type() !== 'debug' && !/vite/.test(m.text())) console.log(m.type(), m.text().slice(0, 300)); }); p.on('pageerror', e => console.log('pageerror', String(e.stack).slice(0, 400)));
await p.goto(`http://127.0.0.1:4341/live-lab.html?load=${load}`); await p.waitForFunction(() => window.frames[0]?.dock); const f = p.frames()[1];
const rate = s => f.evaluate(s => new Promise(r => { const a = []; let l = performance.now(); const t0 = l; const k = n => { a.push(n - l); l = n; if (n - t0 < s * 1000) requestAnimationFrame(k); else { a.sort((x, y) => x - y); r({ fps: +(a.length / s).toFixed(1), p95: +a[Math.floor(a.length * .95)].toFixed(1), worst: +a.at(-1).toFixed(1) }); } }; requestAnimationFrame(k); }), s);
console.log('sound', await f.evaluate(() => beep())); await p.waitForTimeout(1500); console.log('before', JSON.stringify(await rate(3)));
await f.click('text=STREAM'); if (shot) await p.screenshot({ path: shot.replace('.jpg', '-setup.jpg'), type: 'jpeg' });
const t0 = Date.now(); await f.click('.pjl-p .go'); await f.waitForFunction(() => dock.status === 'live', null, { timeout: 20000 }); console.log('live after', Date.now() - t0, 'ms');
console.log('during', JSON.stringify(await rate(Math.max(3, secs - 3))));
console.log(JSON.stringify(await f.evaluate(() => ({ stats: dock.program.stats, step: dock.program.governor.step, tracks: dock.program.stream.getTracks().map(t => t.kind + ':' + t.readyState) }))));
if (shot) { await f.evaluate(() => { const v = document.createElement('video'); v.id = 'see'; v.muted = true; v.srcObject = dock.program.stream; v.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:99'; document.body.append(v); return v.play(); }); await p.waitForTimeout(1200); await p.screenshot({ path: shot, type: 'jpeg' }); await f.evaluate(() => document.getElementById('see').remove()); }
// how loud is each part: the game's 440 Hz must be in the stream
console.log('440 Hz in the stream (dB):', await f.evaluate(async () => { const c = new AudioContext(), a = c.createAnalyser(); a.fftSize = 8192; a.smoothingTimeConstant = 0; c.createMediaStreamSource(new MediaStream(dock.program.stream.getAudioTracks())).connect(a); await new Promise(r => setTimeout(r, 900)); const d = new Float32Array(a.frequencyBinCount); a.getFloatFrequencyData(d); const k = Math.round(440 / (c.sampleRate / 8192)); return Math.round(Math.max(...d.slice(k - 2, k + 3))); }));
await f.evaluate(() => dock.end()); await p.waitForTimeout(900); console.log('host told of the end:', await p.evaluate(() => !!window.ended)); await b.close(); process.exit(0);
