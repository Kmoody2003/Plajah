// Worship visualizer frame-cost bench: renders every visualizer at the bus size
// and reports ms/frame (CPU submit + GPU flush via a 1px readback), worst first.
// Open /labs/worship-viz-bench/index.html on the stage-presenter-lab server.
import { ALL_WORSHIP_VISUALIZERS, DEFAULT_WORSHIP_PARAMS, synthesizeWorshipAudioState, buildWorshipLyricFrame, SAMPLE_SCRIPTURES } from '../../services/ambo/worshipVisualizers';

const qs = new URLSearchParams(location.search);
const W = Number(qs.get('w') || 1920), H = Number(qs.get('h') || 1080);
const FRAMES = Number(qs.get('frames') || 40);
const only = qs.get('only');

const lines = [
  { time: 0, text: 'Great is Thy faithfulness, O God my Father' },
  { time: 4, text: 'There is no shadow of turning with Thee' },
  { time: 8, text: 'Thou changest not, Thy compassions they fail not' },
];

async function run() {
  const out = document.getElementById('out')!;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  canvas.style.width = '480px';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d')!;
  const sync = document.createElement('canvas'); sync.width = sync.height = 1;
  const syncCtx = sync.getContext('2d', { willReadFrequently: true })!;
  const rows: Array<{ id: string; ms: number; p95: number }> = [];
  const list = ALL_WORSHIP_VISUALIZERS.filter(v => !only || v.id.includes(only));
  for (const vis of list) {
    const times: number[] = [];
    for (let i = 0; i < FRAMES + 5; i++) {
      const t = 1 + i / 60;
      const audio = synthesizeWorshipAudioState(t, vis.category, 0.72);
      const t0 = performance.now();
      ctx.save();
      ctx.clearRect(0, 0, W, H);
      vis.render({
        ctx, w: W, h: H, t, audio, params: DEFAULT_WORSHIP_PARAMS,
        lyricFrame: buildWorshipLyricFrame(lines, t, W, H, { bpm: 72 }),
        scripture: SAMPLE_SCRIPTURES[0],
      } as any);
      ctx.restore();
      // Flush the GPU queue so the timing is honest — read back from a 1px side canvas:
      // reading the big one would make Chrome demote it to software raster.
      syncCtx.drawImage(canvas, 0, 0, 1, 1);
      syncCtx.getImageData(0, 0, 1, 1);
      const dt = performance.now() - t0;
      if (i >= 5) times.push(dt);
    }
    times.sort((a, b) => a - b);
    const ms = times.reduce((a, b) => a + b, 0) / times.length;
    rows.push({ id: vis.id, ms, p95: times[Math.floor(times.length * 0.95)] });
    out.textContent = `${rows.length}/${list.length} ${vis.id}`;
    await new Promise(r => setTimeout(r, 0));
  }
  rows.sort((a, b) => b.ms - a.ms);
  const total = rows.reduce((a, r) => a + r.ms, 0);
  (window as any).__bench = { W, H, rows, mean: total / rows.length };
  out.textContent = `${W}x${H}  mean ${(total / rows.length).toFixed(2)} ms  over16ms ${rows.filter(r => r.ms > 16).length}/${rows.length}\n` +
    rows.map(r => `${r.ms.toFixed(2).padStart(7)}  p95 ${r.p95.toFixed(2).padStart(7)}  ${r.id}`).join('\n');
}
void run();
