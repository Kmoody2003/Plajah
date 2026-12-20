// Stage frame-pacing bench: the studio's real render topology in one page —
//   Program bus 1920×1080 (role program, mirrored into multiview followers),
//   Preview monitor 960×540 (role monitor), 4 multiview tiles at 640×360,
// carrying a GL visualizer background + a worship lyric look, with a dissolve take every 2.5 s.
// Reports rAF interval stats and how often each monitor actually showed a NEW picture.
//   /labs/stage-fps-bench/index.html?secs=8&viz=TUNNEL&style=<worship id>
import { LayerRenderer } from '../../services/ambo/layerRenderer';
import { registerProgramBusCanvas, notifyProgramBusFrame, subscribeProgramBusFollower } from '../../services/ambo/programBus';
import { renderBudgetStats } from '../../services/ambo/renderBudget';
import { WORSHIP_LYRIC_STYLES } from '../../services/ambo/worshipVisualizers';
import type { LiveStack } from '../../services/ambo/showModel';

const qs = new URLSearchParams(location.search);
const SECS = Number(qs.get('secs') || 8);
const PROBE = qs.get('probe') !== '0';
const NOVIZ = qs.has('noviz'), NOPREV = qs.has('noprev'), NOTILES = qs.has('notiles'), NOTAKE = qs.has('notake');
const VIZ = qs.get('viz') || 'TUNNEL';
const STYLE = qs.get('style') || WORSHIP_LYRIC_STYLES[0]?.id;
const LOOK = qs.get('look') || undefined;
const out = document.getElementById('out')!;
const mons = document.getElementById('mons')!;

const lines = Array.from({ length: 40 }, (_, i) => ({ time: i * 2, text: ['Great is Thy faithfulness, O God my Father', 'There is no shadow of turning with Thee', 'Thou changest not, Thy compassions they fail not', 'As Thou hast been, Thou forever wilt be'][i % 4] }));
const stackA = (): LiveStack => ({
  ...(NOVIZ ? {} : { background: { content: { kind: 'GENERATOR', mode: VIZ } as any, since: 1 } }),
  lyrics: { content: { kind: 'LYRICS', lines, styleId: STYLE, bpm: 72, clock: { anchorMs: Date.now(), anchorPos: 0, rate: 1, playing: true } } as any, since: 1 },
});
const stackB = (): LiveStack => ({
  ...(NOVIZ ? {} : { background: { content: { kind: 'GENERATOR', mode: VIZ } as any, since: 1 } }),
  scripture: { content: { kind: 'SCRIPTURE', layoutId: LOOK, refId: 'jhn.3.16', reference: 'John 3:16', lines: ['For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.'] } as any, since: 2 },
});

function canvas(w: number, h: number, cssW: number) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.style.width = cssW + 'px';
  mons.appendChild(c); return c;
}

// Fingerprint: did this canvas change since last frame? (sample 1 px row via a tiny side canvas)
const probe = document.createElement('canvas'); probe.width = 8; probe.height = 1;
const pctx = probe.getContext('2d', { willReadFrequently: true })!;
function sig(c: HTMLCanvasElement) { pctx.drawImage(c, 0, 0, c.width, c.height, 0, 0, 8, 1); const d = pctx.getImageData(0, 0, 8, 1).data; let s = 0; for (let i = 0; i < d.length; i++) s = (s * 31 + d[i]) | 0; return s; }

async function run() {
  const pgmCanvas = document.createElement('canvas');
  const program = new LayerRenderer(pgmCanvas, { w: 1920, h: 1080 });
  program.setOptions({ onFrame: () => notifyProgramBusFrame(), role: 'program' });
  registerProgramBusCanvas(pgmCanvas);
  const pgmView = canvas(960, 540, 480); subscribeProgramBusFollower(pgmView);
  const preview = new LayerRenderer(canvas(960, 540, 480), { w: 960, h: 540 });
  preview.setOptions({ role: 'monitor' });
  const tiles = (NOTILES ? [0] : [0, 1, 2, 3]).map(() => { const c = canvas(640, 360, 230); subscribeProgramBusFollower(c); return c; });
  if (qs.get('onair') === 'b') { program.setStack(stackB()); preview.setStack(stackA()); } else { program.setStack(stackA()); preview.setStack(stackB()); }
  const slow: any[] = (window as any).__slow = [];
  for (const [name, r] of [['program', program], ['preview', preview]] as const) {
    const orig = r.drawFrame.bind(r);
    (r as any).drawFrame = (t: number) => { const a = performance.now(); orig(t); const d = performance.now() - a; if (d > 50) slow.push({ name, ms: Math.round(d), at: Math.round(a) }); };
  }
  program.start(); if (!NOPREV) preview.start();

  out.textContent = 'warming up…';
  await new Promise(r => setTimeout(r, 4000));

  const watch = [['program', pgmCanvas], ['preview', preview.element], ['tile', tiles[0]]] as const;
  const last = watch.map(([, c]) => sig(c as HTMLCanvasElement));
  const fresh = watch.map(() => 0);
  const gaps: number[] = []; const work: number[] = []; const hitches: Array<{ at: number; ms: number; take: number }> = []; let takes = 0;
  let prev = 0, frames = 0, flip = false, nextTake = 0;
  const t0 = performance.now();
  await new Promise<void>(done => {
    const f = (ts: number) => {
      if (prev) { gaps.push(ts - prev); if (ts - prev > 100) hitches.push({ at: Math.round(ts - t0), ms: Math.round(ts - prev), take: takes }); } prev = ts; frames++;
      if (!NOTAKE && ts - t0 > nextTake) { nextTake += 2500; flip = !flip; takes++; const ta = performance.now(); program.beginTransition({ kind: 'Cross Dissolve', durationSec: 0.8 }); program.setStack(flip ? stackB() : stackA()); const td = performance.now() - ta; if (td > 30) hitches.push({ at: Math.round(ts - t0), ms: -Math.round(td), take: takes }); }
      if (PROBE) watch.forEach(([, c], i) => { const s = sig(c as HTMLCanvasElement); if (s !== last[i]) { fresh[i]++; last[i] = s; } });
      if (ts - t0 < SECS * 1000) requestAnimationFrame(f); else done();
    };
    requestAnimationFrame(f);
  });
  // Main-thread cost of one composite per renderer, measured directly.
  for (let i = 0; i < 30; i++) { const a = performance.now(); program.drawFrame(10 + i / 60); preview.drawFrame(10 + i / 60); work.push(performance.now() - a); }
  gaps.sort((a, b) => a - b); work.sort((a, b) => a - b);
  const q = (arr: number[], p: number) => +arr[Math.min(arr.length - 1, Math.floor(arr.length * p))].toFixed(1);
  const res = {
    viz: VIZ, style: STYLE, frames, fps: +(frames / SECS).toFixed(1),
    gapP50: q(gaps, .5), gapP95: q(gaps, .95), gapP99: q(gaps, .99), gapMax: q(gaps, 1), janks: gaps.filter(g => g > 25).length,
    freshFps: Object.fromEntries(watch.map(([n], i) => [n, +(fresh[i] / SECS).toFixed(1)])),
    hitches, slow: (window as any).__slow.slice(0, 12), drawMsP50: q(work, .5), drawMsP95: q(work, .95),
    budget: (({ tier, scale, every, vsyncMs, gpu }) => ({ tier, scale, every, vsyncMs: +vsyncMs.toFixed(2), gpu }))(renderBudgetStats()),
  };
  (window as any).__bench = res;
  out.textContent = JSON.stringify(res);
}
run().catch(e => { out.textContent = 'ERR ' + (e?.stack || e); (window as any).__bench = { error: String(e) }; });
