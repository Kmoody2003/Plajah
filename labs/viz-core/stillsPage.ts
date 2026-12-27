// Draws the gallery pictures. Driven by makeStills.mjs.
import { Compositor } from '../../components/plajahPixels/engine/core/compositor';
import { ShaderRenderer } from '../../components/plajahPixels/engine/core/shaderRenderer';
import { GeneratorRenderer, generatorModes } from '../../components/plajahPixels/engine/core/generators';
import { AudioTexture } from '../../components/plajahPixels/engine/core/audioTexture';
import { renderFlux } from '../../components/plajahPixels/engine/core/flux';
import { sourceKey } from '../../components/plajahPixels/engine/core/vizPace';
import { SHADER_LIBRARY } from '../../components/plajahPixels/components/ShaderPanel';
import { scenescapes } from '../../components/plajahPixels/engine/presets/scenescapes';
import { STILLNESS_SHADERS } from '../../components/plajahPixels/engine/presets/stillnessShaders';
import { MODE_TO_FLUX_SCENE } from '../../components/plajahPixels/types';
const W = 640, H = 360, c = document.createElement('canvas'), comp = new Compositor(c), gl = comp.gl; comp.resize(W, H);
const sh = new ShaderRenderer(gl), gen = new GeneratorRenderer(gl), at = new AudioTexture(gl), f = new Uint8Array(1024), w = new Uint8Array(2048);
const hear = (t: number) => { const k = Math.exp(-(t % .5) * 9); for (let i = 0; i < 1024; i++) f[i] = Math.min(255, 225 * Math.exp(-i / 60) * (.6 + .4 * k) + 70 * Math.exp(-i / 260) + 14); for (let i = 0; i < 2048; i++) w[i] = 128 + 60 * Math.sin(i * .05 + t * 9); at.updateFromArrays(f, w, 48000); };
const nap = (ms = 0) => new Promise(r => setTimeout(r, ms)), out = document.createElement('canvas'), o = out.getContext('2d', { willReadFrequently: true })!; out.width = 320; out.height = 180; o.imageSmoothingQuality = 'high';
const srcs = [...new Map([...SHADER_LIBRARY, ...scenescapes(), ...STILLNESS_SHADERS].map(s => [sourceKey(s.src), s.src])).entries()];
const jobs = [...srcs.map(([key, src]) => ({ key, ready: () => sh.warm(src), draw: (t: number) => sh.render('s', src, W, H, { time: t, audio: at, params: [.4, .4, .4, .4], fit: 1 }) })),
  ...generatorModes().map(m => ({ key: 'g-' + m, ready: () => gen.isReady(m), draw: (t: number) => gen.render('g', m, W, H, { time: t, audio: at, colors: [[.42, .3, 1], [1, .42, .5], [.2, .88, .8]], params: [.5, .5, .5, .5] }) }))];
/** How much there is to see: spread of light, without rewarding a white-out. */
const worth = () => { const d = o.getImageData(0, 0, 320, 180).data; let s = 0, q = 0, n = 0; for (let i = 0; i < d.length; i += 64) { const l = d[i] * .3 + d[i + 1] * .6 + d[i + 2] * .1; s += l; q += l * l; n++; } s /= n; return Math.sqrt(Math.max(0, q / n - s * s)) + (s < 1.2 ? -50 : 0) - Math.max(0, s - 190); };
const scenes = [...new Set(Object.values(MODE_TO_FLUX_SCENE as Record<string, string>))];
Object.assign(window, { ready: true, count: { still: jobs.length, flux: scenes.length }, keys: { still: jobs.map(j => j.key), flux: scenes.map(s => 'f-' + s) },
  async stills(which: number[]) {
    const r: [string, string][] = [], bad: string[] = [], set = which.map(i => jobs[i]); set.forEach(j => j.ready());
    for (const j of set) {
      const t0 = performance.now(); while (!j.ready() && performance.now() - t0 < 25000) await nap(15);
      let best = -1e9, url = '';
      try { for (const t of [12.45, 7.1, 26.05]) { for (let i = 14; i >= 0; i--) { if (i % 7 && i > 0) continue; hear(t - i / 30); comp.render([{ texture: j.draw(t - i / 30), opacity: 1, blendMode: 'normal' } as any]); } o.drawImage(c, 0, 0, 320, 180); const v = worth(); if (v > best) { best = v; url = out.toDataURL('image/webp', .74); } } } catch { best = -99; }
      if (gl.isContextLost()) return { r, bad: [...bad, 'LOST ' + j.key] };
      if (best < -20) bad.push(j.key); else r.push([j.key, url]); await nap();
    }
    return { r, bad };
  },
  async strips(which: number[]) {
    const r: [string, string][] = [], bad: string[] = [], FW = 160, FH = 90, N = 24, X = 6, s = document.createElement('canvas'), g = s.getContext('2d')!; s.width = FW * 6; s.height = FH * 4; g.imageSmoothingQuality = 'high';
    for (const scene of which.map(i => scenes[i])) {
      const au = (t: number) => { const k = Math.exp(-(t % .5) * 7); return { bass: .25 + .5 * k, mid: .4, treble: .3, level: .4 + .15 * k, beat: k } as any; }, T = 9;
      let ok = true; for (let i = 0; i < 40 && ok; i++) ok = !!await renderFlux({ scene } as any, 384, 216, T - (40 - i) / 60, au(T - (40 - i) / 60));
      if (!ok) { bad.push(scene); continue; }
      await nap(300);
      // The last frames melt into the run-up to the first, so the loop has no seam.
      for (let i = 0; i < N + X; i++) { const cv = (await renderFlux({ scene } as any, 384, 216, T + i / 8, au(T + i / 8)))!; const k = i % N; g.globalAlpha = i < N ? 1 : 1 - (i - N + 1) / (X + 1); g.drawImage(cv, (k % 6) * FW, Math.floor(k / 6) * FH, FW, FH); }
      g.globalAlpha = 1; o.drawImage(s, 0, 0, 320, 180); if (worth() < -40) bad.push('dark ' + scene); r.push(['f-' + scene, s.toDataURL('image/webp', .52)]); await nap();
    }
    return { r, bad };
  } });
(window as any).sheet = async (names: string[], t: number, cols: number, tw: number) => {
  const s = document.createElement('canvas'), g = s.getContext('2d')!, th = Math.round(tw * 9 / 16); s.width = cols * tw; s.height = Math.ceil(names.length / cols) * th; g.imageSmoothingQuality = 'high'; const bad: string[] = [];
  comp.resize(1280, 720);
  for (const [i, n] of names.entries()) { const src = SHADER_LIBRARY.find(x => x.name === n)!.src; while (!sh.warm(src)) await nap(10); if (sh.errorOf(src)) bad.push(n + ': ' + sh.errorOf(src)!.slice(0, 300)); hear(t); comp.render([{ texture: sh.render('s', src, 1280, 720, { time: t, audio: at, params: [.4, .4, .4, .4], fit: 1 }), opacity: 1, blendMode: 'normal' } as any]); g.drawImage(c, (i % cols) * tw, Math.floor(i / cols) * th, tw, th); }
  return { url: s.toDataURL('image/jpeg', .92), bad };
};
(window as any).broken = async () => { const all = [...SHADER_LIBRARY.map(s => [s.name, s.src]), ...scenescapes().map(s => ['scenescape ' + s.id, s.src]), ...STILLNESS_SHADERS.map(s => ['stillness ' + s.id, s.src])]; all.forEach(([, s]) => sh.warm(s)); const r = []; for (const [n, s] of all) { const t0 = performance.now(); while (!sh.warm(s) && performance.now() - t0 < 20000) await nap(10); if (sh.errorOf(s)) r.push(n + ' ' + sh.errorOf(s)!.slice(0, 160)); } return r; };
