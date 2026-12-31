// Keeps one test browser open on a debugging port, with a fake camera and microphone.   node labs/playnet/browser.mjs <url> [port]
import { chromium } from 'playwright';
const [url, port = '9333'] = process.argv.slice(2);
const b = await chromium.launch({ args: [`--remote-debugging-port=${port}`, '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--disable-dawn-features=use_dxc', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--auto-select-desktop-capture-source=Entire'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, permissions: ['camera', 'microphone'] });
const p = await ctx.newPage(); const said = new Map();
p.on('console', m => { if (!['error', 'warning'].includes(m.type())) return; const t = m.text().slice(0, 400), n = (said.get(t.slice(0, 80)) ?? 0) + 1; said.set(t.slice(0, 80), n); if (n <= 2) console.log(m.type(), t); });
p.on('pageerror', e => console.log('pageerror', String(e.stack).slice(0, 400)));
 await p.goto(url, { waitUntil: 'commit' });
console.log('open'); setTimeout(() => b.close().then(() => process.exit(0)), 45 * 60_000);
