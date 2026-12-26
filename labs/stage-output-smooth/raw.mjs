// Control: N plain <video> copies of a clip, no Stage code. Is it the data, the decoder or us?
import { chromium } from 'playwright';
const b = await chromium.launch({ channel: process.env.CH || 'chrome', headless: false, args: ['--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required', ...(process.env.ARGS || '--force_high_performance_gpu').split(' ')] });
const p = await b.newPage(); await p.goto('http://127.0.0.1:3212/labs/stage-output-smooth/probe.ts');
const rows = [];
for (const clip of ['hd60', 'uhd30']) for (const [n, mode] of [[1, 'same url'], [3, 'same url'], [3, 'own url'], [3, 'blob']]) {
  rows.push({ clip, n, mode, ...await p.evaluate(async ([clip, n, mode]) => {
    const u = `/clip/${clip}.mp4`; const blob = mode === 'blob' ? URL.createObjectURL(await (await fetch(u)).blob()) : '';
    const S = []; const t0 = performance.now();
    for (let i = 0; i < n; i++) { const v = document.createElement('video'); const s = { v, f: [], first: 0, waits: [] }; v.muted = true; v.loop = true;
      const cb = t => { s.f.push(t); s.first ||= t - t0; v.requestVideoFrameCallback(cb); }; v.requestVideoFrameCallback(cb);
      v.onwaiting = () => s.waits.push((v.buffered.length ? v.buffered.end(v.buffered.length - 1) - v.currentTime : 0).toFixed(1));
      v.src = blob || (mode === 'own url' ? `${u}?i=${i}` : u); v.style.width = '300px'; document.body.append(v); v.play(); S.push(s); }
    await new Promise(r => setTimeout(r, 4000));
    const r = { fps: S.map(s => Math.round(s.f.filter(t => t > t0 + 1000).length / 3)).join('/'), firstMs: S.map(s => Math.round(s.first)).join('/'), bufferedAtWait: S.map(s => s.waits.slice(0, 4).join(',') || '-').join(' / '), dropped: S.map(s => s.v.getVideoPlaybackQuality().droppedVideoFrames).join('/') };
    S.forEach(s => { s.v.removeAttribute('src'); s.v.load(); s.v.remove(); }); return r;
  }, [clip, n, mode]) });
}
console.table(rows); await b.close();
