// Every look in one gallery, scrolled end to end: frame pace, and how long a tile is blank.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ShaderPreviewTile, GeneratorPreviewTile } from '../../components/plajahPixels/components/ShaderPreviewTile';
import { SHADER_LIBRARY } from '../../components/plajahPixels/components/ShaderPanel';
import { generatorModes } from '../../components/plajahPixels/engine/core/generators';
import { FLUX_PLATFORM_MODES } from '../../components/plajahPixels/engine/fluxPlatformCatalog';
import { fxPreview } from '../../components/plajahPixels/engine/fx/fxPreview';
const only = new URLSearchParams(location.search).get('set');
const all = [...FLUX_PLATFORM_MODES.map(m => <GeneratorPreviewTile key={'f' + m.mode} mode={m.mode} />), ...SHADER_LIBRARY.map(s => <ShaderPreviewTile key={'s' + s.name} id={s.name} src={s.src} />), ...generatorModes().map(m => <GeneratorPreviewTile key={'g' + m} mode={m} />)];
const list = only === 'shader' ? all.slice(65, 304) : only === 'gen' ? all.slice(304) : all;
const q = new URLSearchParams(location.search);   // ?nolive: pictures only; ?nopic: live only
if (q.has('nolive')) (fxPreview as any).built = () => false;
if (q.has('nopic')) (fxPreview as any).setNear = () => {};
const t0 = performance.now(); createRoot(document.getElementById('g')!).render(<>{list.map(x => <div key={x.key}>{x}</div>)}</>);
const nap = (ms: number) => new Promise(r => setTimeout(r, ms));
let gaps: number[] = [], last = 0; const tick = (t: number) => { requestAnimationFrame(tick); if (last) gaps.push(t - last); last = t; }; requestAnimationFrame(tick);
const long: number[] = []; new PerformanceObserver(l => l.getEntries().forEach(e => long.push(Math.round(e.duration)))).observe({ entryTypes: ['longtask'] });
const seen = () => [...document.querySelectorAll('canvas')].filter(c => { const r = c.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
const noread = new URLSearchParams(location.search).has('noread');         // reading pixels back stalls the page: leave it out when timing
const blank = () => noread ? 0 : seen().filter(c => { const d = c.getContext('2d')!.getImageData(96, 54, 1, 1).data; return d[3] === 0 && !c.style.backgroundImage; }).length;
const sum = () => { const g = gaps; gaps = []; const m = g.reduce((a, b) => a + b, 0) / g.length; return `${(1000 / m).toFixed(1)} fps, late ${g.filter(x => x > 25).length} of ${g.length}, worst ${Math.round(Math.max(...g))}`; };
Object.assign(window, { ready: true, async tour(secs: number) {
  const r: string[] = [`${list.length} tiles`]; while (blank() && performance.now() - t0 < 5000) await nap(20); r.push(`first screen filled ${Math.round(performance.now() - t0)} ms after start, ${blank()} blank`); r.push('opening: ' + sum()); long.length = 0;
  await nap(4000); r.push('resting: ' + sum()); const E = fxPreview as any; r.push(`live tiles ${E.ready.size}, dead ${[...E.dead]}, budget ${E.budget.toFixed(1)} ms`);
  let blanks = 0, checks = 0; const end = document.documentElement.scrollHeight - innerHeight, s0 = performance.now(); let k = 0;
  while (k < 1) { k = Math.min(1, (performance.now() - s0) / secs / 1000); scrollTo(0, end * k); await new Promise(requestAnimationFrame); if (++checks % 40 === 0) blanks += blank(); }
  r.push(`scrolling everything in ${secs} s: ${sum()}, blank tiles seen ${blanks}, long tasks ${long.length ? long.join(' ') : 'none'}`); return r;
} });
