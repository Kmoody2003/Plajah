// The new looks in each app's own drawing code: ?host=stage | chora | fabula | fabula-app | stage-app
//   window.show(kind, name)  kind: 'flux' | 'shader'
import React, { useEffect, useMemo, useState } from 'react'; import { createRoot } from 'react-dom/client';
import '../../index.css';
import { FLUX_LANDSCAPES } from '../../services/fabula/fluxLandscapeCatalog';
import { SHADER_LIBRARY } from '../../components/plajahPixels/components/ShaderPanel';
import { FLUX_PLATFORM_MODES } from '../../components/plajahPixels/engine/fluxPlatformCatalog';
const host = new URLSearchParams(location.search).get('host') || 'stage', root = createRoot(document.getElementById('root')!), W = window as any;
const modeOf = (n: string) => String(FLUX_PLATFORM_MODES.find(m => m.name === n)!.mode), srcOf = (n: string) => SHADER_LIBRARY.find(s => s.name === n)!;
W.lands = FLUX_LANDSCAPES.map(l => l.name);
// frame timing + brightness of the picture on screen
W.measure = (sec = 3) => new Promise(done => { const t: number[] = []; const f = (x: number) => { t.push(x); if (x - t[0] < sec * 1000) requestAnimationFrame(f); else { const g = t.slice(1).map((v, i) => v - t[i]); done({ fps: +(g.length / ((t[t.length - 1] - t[0]) / 1000)).toFixed(1), late: g.filter(v => v > 25).length, worst: Math.round(Math.max(...g)) }); } }; requestAnimationFrame(f); });
W.picture = () => [...document.querySelectorAll('canvas')].filter(c => c.clientWidth > 300).map(c => { const o = document.createElement('canvas'); o.width = 32; o.height = 18; const x = o.getContext('2d')!; try { x.drawImage(c, 0, 0, 32, 18); } catch { return 'unreadable'; } const d = x.getImageData(0, 0, 32, 18).data; let s = 0, m = 0; for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; s += v; m = Math.max(m, v); } return `${c.width}x${c.height} mean ${Math.round(s / 576)} max ${Math.round(m)}`; });
async function boot() {
  if (host === 'stage') {
    const { LayerRenderer } = await import('../../services/ambo/layerRenderer'), { setProgramEpochMs } = await import('../../services/ambo/programBus'); setProgramEpochMs(Date.now());
    const mk = (w: number, h: number, css: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; c.style.width = css + 'px'; document.body.prepend(c); return c; };
    const pre = new LayerRenderer(mk(960, 540, 400), { w: 960, h: 540 }), pgm = new LayerRenderer(mk(1920, 1080, 900), { w: 1920, h: 1080 }); pre.setOptions({ role: 'monitor' }); pgm.setOptions({ role: 'program' }); pre.start(); pgm.start();
    const stack = (kind: string, n: string): any => ({ background: { since: Date.now(), content: kind === 'flux' ? { kind: 'GENERATOR', mode: modeOf(n) } : { kind: 'SHADER', src: srcOf(n).src } }, slide: { since: Date.now(), content: { kind: 'TEXT', blocks: [{ text: 'Amazing grace, how sweet the sound', role: 'title' }] } } });
    W.show = (kind: string, n: string, next?: string) => { pgm.beginTransition({ kind: 'Cross Dissolve', durationSec: .8 }); pgm.setStack(stack(kind, n)); pre.setStack(stack(kind, next ?? n)); };
  } else if (host === 'chora') {
    const { GlobalPlayerProvider } = await import('../../contexts/GlobalPlayerContext'), { default: Fx, loadShaderNames, FX_ENGINE_PRESETS } = await import('../../components/FxStageVisualizers'); await loadShaderNames();
    const ac = new AudioContext(), an = ac.createAnalyser(), o = ac.createOscillator(), g = ac.createGain(); an.fftSize = 2048; o.frequency.value = 70; g.gain.value = .3; o.connect(g).connect(an); o.start(); setInterval(() => { g.gain.setValueAtTime(.6, ac.currentTime); g.gain.exponentialRampToValueAtTime(.02, ac.currentTime + .4); }, 476);
    const App = () => { const [v, set] = useState<any>({ engine: 'FLUX', i: 0 }); useEffect(() => { W.show = (kind: string, n: string) => { const e = kind === 'flux' ? 'FLUX' : 'SHADER', i = FX_ENGINE_PRESETS[e].indexOf(n); if (i < 0) throw new Error('not in Chora list: ' + n); set({ engine: e, i }); }; W.ready = true; }, []); return <div style={{ position: 'fixed', inset: 0 }}><Fx engine={v.engine} presetIndex={v.i} analyser={an} isPlaying onVisualError={r => console.log('VISUAL ERROR', r)} /></div>; };
    root.render(<GlobalPlayerProvider {...({} as any)}><App /></GlobalPlayerProvider>); return;
  } else if (host === 'fabula') {
    const { default: SceneView } = await import('../../components/plajahPixels/components/SceneView');
    const App = () => { const [s, set] = useState<any>(null), [t, setT] = useState<number | undefined>(); useEffect(() => { W.show = (kind: string, n: string, _x?: any, at?: number) => { set({ name: n, layers: [{ id: 'g1', blendMode: 'normal', opacity: 1, clip: kind === 'flux' ? { type: 'generator', sceneMode: modeOf(n), opacity: 1 } : { type: 'shader', shaderSource: srcOf(n).src, shaderSrc: srcOf(n).src, opacity: 1 } }] }); setT(at); }; W.ready = true; }, []); return <div style={{ position: 'fixed', inset: 0 }}>{s && <SceneView snapshot={s} playing time={t} style={{ width: '100%', height: '100%' }} />}</div>; };
    root.render(<App />); return;
  } else if (host === 'fabula-app') { const { GlobalPlayerProvider } = await import('../../contexts/GlobalPlayerContext'), F: any = (await import('../../components/Fabula/Fabula')).default; root.render(<GlobalPlayerProvider {...({} as any)}><F /></GlobalPlayerProvider>); }
  W.ready = true;
}
void boot();
