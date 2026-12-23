// perfLog.ts — with ?fps: a rolling record of how the game ran, for a player to copy and send.
// Per second: fps (mean and worst frame), CPU work and GPU time per frame, draw calls, internal resolution and the
// frame lock. Every hitch (a frame over 100 ms): when, how long, what the game was doing, and which scripts held the
// main thread if it was them (long-animation-frame; no scripts means the wait was on the GPU / driver).
// F9 or the "Copy perf log" button puts the report on the clipboard (and in localStorage 'ec3d.perfLog').

type Sec = { t: number; frames: number; worst: number; work: number; gpu: number; draws: number; res: number; lock: string; what: string };
type Hitch = { t: number; ms: number; what: string; scripts: string[] };

export interface PerfSample {
  dtMs: number; workMs: number; gpuMs: number | null; draws: number; res: number; lock30: boolean; what: string;
}

export function startPerfLog(info: () => { gpu: string; tier: string; quality: string }) {
  const secs: Sec[] = [];
  const hitches: Hitch[] = [];
  const t0 = performance.now();
  let cur: Sec | null = null;
  const loaf: { t: number; d: number; s: string[] }[] = [];
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries() as PerformanceEntry[] & { scripts?: { duration: number; invoker: string; sourceURL: string; sourceFunctionName: string }[] }[]) {
        const x = e as PerformanceEntry & { scripts?: { duration: number; invoker: string; sourceURL: string; sourceFunctionName: string }[]; blockingDuration?: number };
        if (x.duration < 100) continue;
        loaf.push({ t: x.startTime, d: x.duration, s: (x.scripts ?? []).filter((s) => s.duration > 20).slice(0, 3).map((s) => `${Math.round(s.duration)}ms ${s.invoker} ${(s.sourceURL ?? '').replace(/.*\//, '').replace(/\?.*/, '')}${s.sourceFunctionName ? ':' + s.sourceFunctionName : ''}`) });
        if (loaf.length > 200) loaf.shift();
      }
    }).observe({ type: 'long-animation-frame', buffered: false });
  } catch { /* not in this browser: hitches are logged without script names */ }

  const report = () => {
    const i = info();
    const sec = (s: Sec) => `${((s.t - t0) / 1000).toFixed(0).padStart(4)}s ${String(s.frames).padStart(3)} fps  worst ${String(Math.round(s.worst)).padStart(4)} ms  cpu ${(s.work / s.frames).toFixed(1).padStart(5)}  gpu ${(s.gpu / s.frames).toFixed(1).padStart(5)}  draws ${String(Math.round(s.draws / s.frames)).padStart(5)}  ${s.res}p ${s.lock}  ${s.what}`;
    const now = performance.now();
    for (const h of hitches) if (!h.scripts.length) {
      const l = loaf.find((e) => Math.abs(e.t + e.d - h.t) < 200);
      if (l) h.scripts = l.s.length ? l.s : ['(no script: GPU / driver wait)'];
    }
    return [
      `Era Clash perf log · ${new Date().toISOString()} · ${navigator.userAgent.replace(/.*(Chrome\/[\d.]+).*/, '$1')}`,
      `GPU ${i.gpu} · tier ${i.tier} · quality ${i.quality} · ${innerWidth}×${innerHeight} @${devicePixelRatio}x · up ${((now - t0) / 1000).toFixed(0)} s`,
      '', 'Per second (last 90 s):', ...secs.slice(-90).map(sec),
      '', `Hitches over 100 ms (last ${Math.min(40, hitches.length)} of ${hitches.length}):`,
      ...hitches.slice(-40).map((h) => `${((h.t - t0) / 1000).toFixed(1).padStart(6)}s ${String(Math.round(h.ms)).padStart(5)} ms  ${h.what}  ${h.scripts.join(' | ')}`),
    ].join('\n');
  };
  const copy = async () => {
    const r = report();
    try { localStorage.setItem('ec3d.perfLog', r); } catch { /* full */ }
    try { await navigator.clipboard.writeText(r); btn.textContent = 'Copied ✓ — paste it to Claude'; }
    catch { btn.textContent = 'Saved (clipboard blocked)'; console.info(r); }
    setTimeout(() => { btn.textContent = 'Copy perf log (F9)'; }, 2500);
  };
  const btn = document.createElement('button');
  btn.textContent = 'Copy perf log (F9)';
  btn.style.cssText = 'position:fixed;right:10px;bottom:26px;z-index:60;font:11px ui-monospace,Consolas,monospace;padding:4px 8px;background:#000a;color:#cfe;border:1px solid #cfe6;border-radius:4px;cursor:pointer';
  btn.addEventListener('click', (e) => { e.stopPropagation(); void copy(); });
  document.body.appendChild(btn);
  addEventListener('keydown', (e) => { if (e.code === 'F9') { e.preventDefault(); void copy(); } }, true);
  (globalThis as unknown as { eraPerfLog: () => string }).eraPerfLog = report;

  return {
    frame(s: PerfSample) {
      const now = performance.now();
      if (!cur || now - cur.t >= 1000) {
        if (cur) { secs.push(cur); if (secs.length > 600) secs.shift(); }
        cur = { t: now, frames: 0, worst: 0, work: 0, gpu: 0, draws: 0, res: s.res, lock: s.lock30 ? '30' : '60', what: s.what };
      }
      cur.frames++; cur.worst = Math.max(cur.worst, s.dtMs); cur.work += s.workMs; cur.gpu += s.gpuMs ?? 0; cur.draws += s.draws;
      if (s.what !== cur.what && !cur.what.includes(s.what)) cur.what += ` → ${s.what}`;
      if (s.dtMs > 100) { hitches.push({ t: now, ms: s.dtMs, what: s.what, scripts: [] }); if (hitches.length > 300) hitches.shift(); }
    },
  };
}
