// Which way of getting a playing clip onto a canvas keeps the decoder running? N copies, no Stage code.
import { chromium } from 'playwright';
const b = await chromium.launch({ channel: process.env.CH || 'chrome', headless: false, args: ['--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required', ...(process.env.ARGS ?? '--force_high_performance_gpu').split(' ').filter(Boolean)] });
const p = await b.newPage(); await p.goto('http://127.0.0.1:3212/labs/stage-output-smooth/probe.ts');
const rows = [], gpu = await p.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); return g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL); });
console.log(gpu);
for (const clip of (process.env.CLIP || 'hd60,uhd30').split(',')) for (const n of [1, 3]) for (const mode of (process.env.MODES || 'none,2d,2d-detached,gl,bitmap').split(',')) {
  rows.push({ clip, n, mode, ...await p.evaluate(async ([clip, n, mode]) => {
    const S = []; let raf = 0, on = true;
    for (let i = 0; i < n; i++) {
      const v = document.createElement('video'), c = document.createElement('canvas'); c.width = 1920; c.height = 1080; c.style.width = '300px';
      const s = { v, c, waits: 0, frames: 0, px: 0 }; v.muted = v.loop = true; v.onwaiting = () => s.waits++;
      if (mode === 'none') { v.style.width = '300px'; document.body.append(v); } else if (mode !== '2d-detached') document.body.append(c);
      if (mode === 'gl') { const g = s.g = c.getContext('webgl2', { alpha: false }); const t = g.createTexture(); g.bindTexture(g.TEXTURE_2D, t); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR); const f = g.createFramebuffer(); g.bindFramebuffer(g.READ_FRAMEBUFFER, f); s.t = t; }
      else if (mode !== 'none') s.x = c.getContext('2d');
      const cb = () => { s.frames++; v.requestVideoFrameCallback(cb); }; v.requestVideoFrameCallback(cb);
      v.src = `/clip/${clip}.mp4`; v.play(); S.push(s);
    }
    const tick = () => { if (!on) return; raf++; for (const s of S) { if (s.v.readyState < 2) continue;
      if (s.g) { const g = s.g; g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, s.v); g.framebufferTexture2D(g.READ_FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, s.t, 0); g.blitFramebuffer(0, 0, s.v.videoWidth, s.v.videoHeight, 0, 1080, 1920, 0, g.COLOR_BUFFER_BIT, g.LINEAR); }
      else if (mode === 'bitmap') { if (!s.busy) { s.busy = true; createImageBitmap(s.v).then(b => { s.x.drawImage(b, 0, 0, 1920, 1080); b.close(); s.busy = false; }); } }
      else if (s.x) s.x.drawImage(s.v, 0, 0, 1920, 1080); } requestAnimationFrame(tick); }; tick();
    await new Promise(r => setTimeout(r, 900));
    const t0 = performance.now(), a = S.map(s => [s.v.currentTime, s.frames, s.waits]), r0 = raf; await new Promise(r => setTimeout(r, 2000)); const d = (performance.now() - t0) / 1000;
    const r = { speed: S.map((s, i) => ((s.v.currentTime - a[i][0]) / d).toFixed(2)).join('/'), videoFps: S.map((s, i) => Math.round((s.frames - a[i][1]) / d)).join('/'), waits: S.map((s, i) => s.waits - a[i][2]).join('/'), rafFps: Math.round((raf - r0) / d) };
    on = false; S.forEach(s => { s.v.removeAttribute('src'); s.v.load(); s.v.remove(); s.c.remove(); s.g?.getExtension('WEBGL_lose_context')?.loseContext(); }); return r;
  }, [clip, n, mode]) });
}
console.table(rows); await b.close();
