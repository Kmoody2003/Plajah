// Real layers, composited live at 1080p: frame pace, sizes chosen, and stills. window.play([names], secs)
import { Compositor } from '../../components/plajahPixels/engine/core/compositor';
import { ShaderRenderer } from '../../components/plajahPixels/engine/core/shaderRenderer';
import { FLUX_SCENES } from '../../services/fabula/fluxNode';
import { GeneratorRenderer, generatorModes, hasGenerator } from '../../components/plajahPixels/engine/core/generators';
import { ShaderAudio } from '../../components/plajahPixels/engine/core/shaderAudio';
import { AudioTexture } from '../../components/plajahPixels/engine/core/audioTexture';
import { gpuTimerFor } from '../../components/plajahPixels/engine/core/gpuTimer';
import { vizPace } from '../../components/plajahPixels/engine/core/vizPace';
import { renderFluxLatest } from '../../components/plajahPixels/engine/core/flux';
import { LoopDeck, loopFrames, loopSize } from '../../components/plajahPixels/engine/core/loopDeck';
import { SHADER_LIBRARY } from '../../components/plajahPixels/components/ShaderPanel';
const q = new URLSearchParams(location.search), W = +(q.get('w') || 1920), H = +(q.get('h') || 1080), live = q.get('live') !== '0';
const c = document.createElement('canvas'); c.style.cssText = 'width:100vw;display:block'; document.body.append(c);
const comp = new Compositor(c), gl = comp.gl; comp.resize(W, H);
const sh = new ShaderRenderer(gl, { live }), gen = new GeneratorRenderer(gl, { live }), sa = new ShaderAudio(gl), at = new AudioTexture(gl);
const f = new Uint8Array(1024), w = new Uint8Array(2048);
// A pretend 120 bpm mix, so the looks work as hard as they would in a show.
const an = { frequencyBinCount: 1024, fftSize: 2048, context: { sampleRate: 48000, state: 'running' },
  getByteFrequencyData(d: Uint8Array) { const t = performance.now() / 1000, k = Math.exp(-(t % .5) * 9); for (let i = 0; i < d.length; i++) d[i] = Math.min(255, 235 * Math.exp(-i / 40) * (.35 + .65 * k) + 90 * Math.exp(-i / 260) + 12); },
  getByteTimeDomainData(d: Uint8Array) { const t = performance.now() / 1000; for (let i = 0; i < d.length; i++) d[i] = 128 + 60 * Math.sin(i * .05 + t * 9); } } as unknown as AnalyserNode;
const srcOf = (n: string) => SHADER_LIBRARY.find(s => s.name === n)?.src;
const ct = gpuTimerFor(gl); let n0 = 0, cg: number[] = [], cl: number[] = [], cc: number[] = []; const med = (v: number[]) => +([...v].sort((a, b) => a - b)[v.length >> 1] ?? 0).toFixed(1);
let now: string[] = [], gaps: number[] = [], last = 0, clock: number | null = null, shot: string | null = null;
const tick = (t: number) => {
  requestAnimationFrame(tick); if (last) gaps.push(t - last); last = t;
  const c0 = performance.now(); sa.update(an, t, 1 / 60); at.update(an);
  const time = clock ?? t / 1000, blends = ['normal', 'screen', 'add', 'overlay', 'lighten'];
  const beat = t / 500, list = now.map((n, i) => {
    if (loops) { const lt = deck.play('l' + i, n, 4, beat, W, H); if (lt) return { texture: lt, opacity: i ? .6 : 1, blendMode: blends[i % 5] }; }
    const src = srcOf(n), o = { opacity: i ? .6 : 1, blendMode: blends[i % 5] };
    if (src) return { texture: sh.render('l' + i, src, W, H, { time, audio: sa, params: [.4, .4, .4, .4], fit: 1 }), ...o };
    if (hasGenerator(n)) return { texture: gen.render('l' + i, n, W, H, { time, audio: at, colors: [[.4, .3, 1], [1, .4, .5], [.2, .9, .8]], params: [.5, .5, .5, .5] }), ...o };
    return { element: renderFluxLatest({ scene: n as any }, W, H, time, { bass: .5, mid: .4, treble: .3, level: .5, beat: 0 }), ...o };
  }).filter((l: any) => l.texture || l.element) as any;
  if (loops) list.forEach((l: any, i: number) => { if (!deck.isReady('l' + i)) deck.feed('l' + i, now[i], 4, beat, 120, l.texture ?? l.element, W, H); });
  const c1 = performance.now(), ok = n0++ % 3 === 0 && ct.begin(x => cg.push(x)); comp.render(list); if (ok) ct.end();
  cl.push(c1 - c0); cc.push(performance.now() - c1);
  if (shot === '') { shot = c.toDataURL('image/jpeg', .9); }
};
requestAnimationFrame(tick);
let loops = false; const deck = new LoopDeck(gl);
/** Beat loops: how long they take to catch, what they hold, and how close a kept frame is to the live one. */
(window as any).loop = async (on: boolean) => { loops = on; const t0 = performance.now(); if (on) while (!now.every((_, i) => deck.isReady('l' + i)) && performance.now() - t0 < 20000) await nap(50); return { secs: +((performance.now() - t0) / 1000).toFixed(1), mb: Math.round(deck.bytes() / 1e6), packed: deck.packed, err: gl.getError() }; };
(window as any).packTest = async () => {
  const d = new LoopDeck(gl), S = 256, px = new Uint8Array(S * S * 4), src = gl.createTexture()!; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const k = (y * S + x) * 4, e = x > 128 && y > 128 && ((x >> 3) + (y >> 3)) % 2; px[k] = e ? 240 : x; px[k + 1] = e ? 60 : y; px[k + 2] = e ? 20 : 255 - x; px[k + 3] = 255; }
  gl.bindTexture(gl.TEXTURE_2D, src); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, S, S, 0, gl.RGBA, gl.UNSIGNED_BYTE, px); let b = 0; while (!d.isReady('t') && b < 40) { d.feed('t', 'k', 4, b, 120, src, S, S); b += .03; await nap(4); }
  const out = d.play('t', 'k', 4, b, S, S); if (!out) return 'not ready'; const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0); const got = new Uint8Array(S * S * 4); gl.readPixels(0, 0, S, S, gl.RGBA, gl.UNSIGNED_BYTE, got); gl.bindFramebuffer(gl.FRAMEBUFFER, null); let sum = 0, worst = 0; for (let i = 0; i < got.length; i++) { const e = Math.abs(got[i] - px[i]); sum += e; worst = Math.max(worst, e); } d.dispose(); return { packed: d.packed, mean: +(sum / got.length).toFixed(2), worst };
};
void loopFrames; void loopSize;
const nap = (ms: number) => new Promise(r => setTimeout(r, ms));
Object.assign(window, { ready: true, everyLook: [...new Set([...SHADER_LIBRARY.map(s => s.name), ...generatorModes(), ...FLUX_SCENES.filter(s => s.built).map(s => s.id)])],
  async play(names: string[], secs = 3, settle = 0) {
    now = []; const t0 = performance.now(); while (names.some(n => (srcOf(n) ? !sh.warm(srcOf(n)!) : hasGenerator(n) && !gen.isReady(n))) && performance.now() - t0 < 20000) await nap(20);
    const built = performance.now() - t0; now = names; gaps = []; await nap(1200); if (settle) await nap(settle * 1000); const start = gaps; gaps = []; cg = []; cl = []; cc = []; await nap(secs * 1000);
    const g = gaps, mean = g.reduce((a, b) => a + b, 0) / g.length;
    return { comp: `composite ${med(cg)} ms GPU, CPU looks ${med(cl)} + composite ${med(cc)} ms`, fps: +(1000 / mean).toFixed(1), late: g.filter(x => x > 25).length, worst: Math.round(Math.max(...g)), startWorst: Math.round(Math.max(...start)), built: Math.round(built), pace: vizPace.stats(100).map(s => `${s.scale}${s.bands > 1 ? '/' + s.bands : ''} (${s.fullMs}→${s.ms}ms)`).join(', ') };
  },
  async still(names: string[], t: number) { now = names; clock = t; await nap(2500); shot = ''; while (shot === '') await nap(20); clock = null; return shot; },
});
/** Raw GPU timings of one look at one size, against real frame pace. */
(window as any).raw = async (n: string, scale: number) => {
  const { GpuTimer } = await import('../../components/plajahPixels/engine/core/gpuTimer');
  const r = new ShaderRenderer(gl), T = new GpuTimer(gl), src = srcOf(n)!; now = []; const ms: number[] = []; let on = true; const w0 = Math.round(W * scale), h0 = Math.round(H * scale);
  while (!r.warm(src)) await nap(20);
  const d = () => { if (!on) return; requestAnimationFrame(d); const ok = T.begin(x => ms.push(+x.toFixed(1))); r.render('raw', src, w0, h0, { time: performance.now() / 1000, audio: sa, params: [.4, .4, .4, .4], fit: 1 }); if (ok) T.end(); };
  d(); gaps = []; await nap(2500); on = false; const g = gaps.slice(-90), s = ms.slice(20).sort((a, b) => a - b);
  // The same look back to back, waiting for the GPU: what the bench does.
  const px = new Uint8Array(4), t0 = performance.now(); for (let i = 0; i < 10; i++) r.render('raw', src, w0, h0, { time: i / 60, audio: sa, params: [.4, .4, .4, .4], fit: 1 }); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const flush = (performance.now() - t0) / 10;
  r.dispose();
  return { n, scale, first: ms.slice(0, 6), median: s[s.length >> 1], p90: s[Math.floor(s.length * .9)], fps: +(1000 / (g.reduce((a, b) => a + b, 0) / g.length)).toFixed(1), flush: +flush.toFixed(1), gpu: gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')!.UNMASKED_RENDERER_WEBGL).slice(0, 45) };
};
/** What the upscale costs at full HD, from a quarter-area picture. */
(window as any).upCost = async (n: number, scale = .5) => {
  const { VizUpscale } = await import('../../components/plajahPixels/engine/core/vizUpscale'), { makeTarget, createFullscreenQuad } = await import('../../components/plajahPixels/engine/core/glUtil');
  now = []; const up = new VizUpscale(gl, createFullscreenQuad(gl)), t = makeTarget(gl, W * scale, H * scale), ms: number[] = []; let on = true;
  const d = () => { if (!on) return; requestAnimationFrame(d); const ok = ct.begin(x => ms.push(x)); for (let i = 0; i < n; i++) up.run('u' + i, t, W, H); if (ok) ct.end(); };
  d(); gaps = []; await nap(2500); on = false; return { n, ms: med(ms.slice(10)), late: gaps.filter(g => g > 25).length, frames: gaps.length };
};
/** Which part makes frames late: hold every look at one size, with or without GPU timing. */
(window as any).hold = async (names: string[], s: number, timing: boolean) => {
  const { GpuTimer } = await import('../../components/plajahPixels/engine/core/gpuTimer');
  const P = vizPace as any, T = GpuTimer.prototype as any, sc = P.scale, bd = P.bands, bg = T.begin;
  P.scale = () => s; P.bands = () => 1; if (!timing) T.begin = () => false;
  const r = await (window as any).play(names, 3); P.scale = sc; P.bands = bd; T.begin = bg;
  return `${names.length} looks at ${s} timing ${timing}: ${r.fps} fps, late ${r.late}, worst ${r.worst} | ${r.comp}`;
};
/** Every size change and every late frame, in order. */
(window as any).trace = async (names: string[], secs: number) => {
  const P = vizPace as any, log: string[] = [], t0 = performance.now(), at = () => ((performance.now() - t0) / 1000).toFixed(2), to = P.to, bl = P.block;
  P.to = function (l: any, s: number, n: number) { log.push(`${at()} ${names[+[...this.looks].find(([, v]: any) => v === l)[0].slice(-1)]} ${l.step}->${s} ms ${this.cur(l).toFixed(1)} late ${this.late()} gaps ${this.gaps.filter((g: number) => g > 25).length} ceil ${this.ceiling.toFixed(1)} trial ${!!this.trial}`); return to.call(this, l, s, n); };
  const p = (window as any).play(names, .1, 0); await p; gaps = []; let seen = 0; const end = performance.now() + secs * 1000;
  while (performance.now() < end) { await nap(100); const n = gaps.slice(seen).filter(g => g > 25); if (n.length) log.push(`   ${at()} late: ${n.map(Math.round as any).join(' ')}`); seen = gaps.length; }
  P.to = to; P.block = bl; return log;
};
(window as any).holdRaw = async (names: string[], s: number) => { const P = vizPace as any, sc = P.scale, bd = P.bands; P.scale = () => s; P.bands = () => 1; const r = await (window as any).play(names, 2); P.scale = sc; P.bands = bd; return r; };
(window as any).stillAt = async (n: string, s: number, bands = 1) => { const P = vizPace as any, sc = P.scale, bd = P.bands; P.scale = () => s; P.bands = () => bands; const r = await (window as any).still([n], 12); P.scale = sc; P.bands = bd; return r; };
