// North-star reference frames (docs/apex-elohim/north-star.md): muted headless grab of the trailer's frames, no file download.
// Opens the YouTube watch page in headless Chromium with --mute-audio, pauses, seeks, draws the <video> to a canvas and saves the frame.
// Frames go to an untracked folder (docs/apex-elohim/north-star-ref/ is in .git/info/exclude); they are a quality bar only.
// usage (repo root): node scripts/apex-northstar-frames.mjs docs/apex-elohim/north-star-ref png 5.0 15.5 36.5   (or: <dir> jpg --step 1.5 for a survey)
import {chromium} from 'playwright'; import fs from 'node:fs'; import path from 'node:path';
const [out, fmt, ...rest] = process.argv.slice(2); fs.mkdirSync(out, {recursive: true});
let times = rest.map(Number);
if (rest[0] === '--step') { times = []; for (let t = 0.5; t < 63.3; t += +rest[1]) times.push(+t.toFixed(2)); }
const browser = await chromium.launch({args: ['--mute-audio', '--autoplay-policy=user-gesture-required']});
const page = await browser.newPage({viewport: {width: 1920, height: 1080}});
await page.goto('https://www.youtube.com/watch?v=1pM1-WsXtVs', {timeout: 90000});
await page.waitForSelector('video', {timeout: 60000});
await page.evaluate(() => { const v = document.querySelector('video'); v.muted = true; v.volume = 0; v.pause(); const p = document.querySelector('#movie_player'); try { p.mute(); p.setVolume(0); p.pauseVideo(); p.setPlaybackQualityRange('hd1080', 'hd1080'); p.setPlaybackQuality('hd1080'); } catch {} });
await page.waitForTimeout(3000);
for (const t of times) {
  const data = await page.evaluate(async ([t, fmt]) => {
    const v = document.querySelector('video'); const p = document.querySelector('#movie_player');
    v.muted = true; v.pause();
    await new Promise(r => { v.addEventListener('seeked', r, {once: true}); v.currentTime = t; setTimeout(r, 15000); });
    for (let i = 0; i < 60 && v.readyState < 2; i++) await new Promise(r => setTimeout(r, 250));
    await new Promise(r => setTimeout(r, 300)); v.pause();
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
    return {url: c.toDataURL(fmt === 'png' ? 'image/png' : 'image/jpeg', 0.9), w: v.videoWidth, h: v.videoHeight, q: p.getPlaybackQuality?.(), t: v.currentTime, muted: v.muted};
  }, [t, fmt]);
  const name = `t${t.toFixed(1).padStart(4, '0')}.${fmt}`;
  fs.writeFileSync(path.join(out, name), Buffer.from(data.url.split(',')[1], 'base64'));
  console.log(name, data.w + 'x' + data.h, data.q, data.t.toFixed(2), 'muted', data.muted);
}
await browser.close();
