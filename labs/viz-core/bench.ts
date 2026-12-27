// GPU cost of every visualizer at one size: draw N frames, wait for the GPU, divide.
import { createGL } from '../../components/plajahPixels/engine/core/glUtil';
import { ShaderRenderer } from '../../components/plajahPixels/engine/core/shaderRenderer';
import { GeneratorRenderer, generatorModes } from '../../components/plajahPixels/engine/core/generators';
import { AudioTexture } from '../../components/plajahPixels/engine/core/audioTexture';
import { renderFlux } from '../../components/plajahPixels/engine/core/flux';
import { SHADER_LIBRARY } from '../../components/plajahPixels/components/ShaderPanel';
import { scenescapes } from '../../components/plajahPixels/engine/presets/scenescapes';
import { STILLNESS_SHADERS } from '../../components/plajahPixels/engine/presets/stillnessShaders';
import { FLUX_PLATFORM_MODES } from '../../components/plajahPixels/engine/fluxPlatformCatalog';
import { MODE_TO_FLUX_SCENE } from '../../components/plajahPixels/types';

const c = document.createElement('canvas'); const gl = createGL(c)!;
const dbg = gl.getExtension('WEBGL_debug_renderer_info');
const audio = new AudioTexture(gl), sh = new ShaderRenderer(gl), gen = new GeneratorRenderer(gl);
const f = new Uint8Array(1024), w = new Uint8Array(2048);
function hear(t: number) {
  for (let i = 0; i < 1024; i++) f[i] = Math.min(255, 215 * Math.exp(-i / 90) * (0.7 + 0.3 * Math.sin(t * 6 - i * .02)) + 18);
  for (let i = 0; i < 2048; i++) w[i] = 128 + 70 * Math.sin(i * .05 + t * 9);
  audio.updateFromArrays(f, w, 48000);
}
const px = new Uint8Array(4);
const wait = (g: WebGL2RenderingContext) => g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px);
const nap = (ms = 0) => new Promise(r => setTimeout(r, ms));
const colors = [[.4, .3, 1], [1, .4, .5], [.2, .9, .8]];

const shaders = [
  ...SHADER_LIBRARY.map(s => ({ set: 'shader', id: s.name, src: s.src })),
  ...scenescapes().map(s => ({ set: 'scenescape', id: s.id, src: s.src })),
  ...STILLNESS_SHADERS.map(s => ({ set: 'stillness', id: s.id, src: s.src })),
];

function cost(draw: (t: number) => void, g: WebGL2RenderingContext = gl) {
  draw(12); wait(g);
  let t0 = performance.now(); draw(12.1); draw(12.2); wait(g);
  const one = (performance.now() - t0) / 2, n = Math.max(3, Math.min(20, Math.round(50 / Math.max(one, .5))));
  t0 = performance.now(); for (let i = 0; i < n; i++) draw(13 + i / 60); wait(g);
  return (performance.now() - t0) / n;
}
type Row = { set: string; id: string; ms: number; build: number };
const isDirector = (m: string) => generatorModes().some(b => b !== m && m.startsWith(b) && m.length > b.length && /DIRECT/i.test(m.slice(b.length)));
const looks: Record<string, { id: string; set: string; ready?: () => boolean; draw: (t: number, W: number, H: number) => void }[]> = {
  shader: shaders.map(s => ({ id: s.id, set: s.set, ready: () => sh.warm(s.src), draw: (t, W, H) => { sh.render('b', s.src, W, H, { time: t, audio, params: [.4, .4, .4, .4] }); } })),
  // Director versions share their base look's cost, so they are left out.
  gen: generatorModes().filter(m => !isDirector(m)).map(m => ({ id: m, set: 'gen', ready: () => gen.isReady(m), draw: (t, W, H) => { gen.render('b', m, W, H, { time: t, audio, colors, params: [.5, .5, .5, .5] }); } })),
};
const lost = (g = gl) => g.isContextLost();
/** One slice of a set on this page's fresh context. A lost context ends the slice and says where. */
(window as any).run = async (set: string, from: number, count: number, W = 1920, H = 1080, limitMs = 20000) => {
  const rows: Row[] = [], t0 = performance.now(); let died = '';
  hear(1);
  if (set === 'flux') {
    for (const s of FLUX_PLATFORM_MODES.slice(from, from + count)) {
      if (performance.now() - t0 > limitMs) break;
      const a = { bass: .5, mid: .4, treble: .3, level: .5 } as any, scene = (MODE_TO_FLUX_SCENE as any)[s.mode], b0 = performance.now();
      const cv = await renderFlux({ scene }, W, H, 1, a); if (!cv) { rows.push({ set, id: scene, ms: -1, build: 0 }); continue; }
      const g = cv.getContext('webgl2') as WebGL2RenderingContext; wait(g); const build = performance.now() - b0;
      await renderFlux({ scene }, W, H, 2, a); wait(g);
      const n = 6, t1 = performance.now(); for (let i = 0; i < n; i++) await renderFlux({ scene }, W, H, 3 + i / 60, a); wait(g);
      if (lost(g)) { died = scene; break; }
      rows.push({ set, id: scene, ms: (performance.now() - t1) / n, build }); await nap();
    }
  } else {
    const list = looks[set].slice(from, from + count), built = new Map<string, number>();
    while (built.size < list.length && performance.now() - t0 < limitMs) { for (const l of list) if (!built.has(l.id) && l.ready!()) built.set(l.id, performance.now() - t0); await nap(4); }
    for (const l of list) {
      if (!built.has(l.id)) { rows.push({ set: l.set, id: l.id, ms: -1, build: -1 }); continue; }
      let ms = -1; try { ms = cost(t => l.draw(t, W, H)); } catch (e) { died = l.id; }
      if (lost()) { died = l.id; break; }
      rows.push({ set: l.set, id: l.id, ms, build: built.get(l.id)! }); gen.releaseLayer('b'); await nap();
    }
  }
  return { gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '?', rows, died, took: performance.now() - t0 };
};
(window as any).catalog = { shader: looks.shader.length, gen: looks.gen.length, flux: FLUX_PLATFORM_MODES.length }; (window as any).ready = true;
